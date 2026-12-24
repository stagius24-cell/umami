import { describe, expect, it, vi } from 'vitest';
import type { Dish, ExplicitPreferences, Profile } from '../../shared/types/domain';
import { rankDishes } from '../../shared/engine/recommendations';
import {
  classifyWalkingCluster,
  estimateWalkingMinutes,
  scoreDiscoveryCandidate,
  sortDiscoveryCandidates,
  type DiscoveryPlaceInput,
} from '../../shared/engine/discovery';
import { ApiError } from '../../src/lib/api';
import {
  processMutationQueue,
  type QueuedMutation,
} from '../../src/lib/offlineDb';

function emptyExplicit(profileId: string, overrides: Partial<ExplicitPreferences> = {}): ExplicitPreferences {
  return {
    profileId,
    favoriteCuisines: [],
    favoriteDishes: [],
    preferredProteins: [],
    preferredVegetables: [],
    preferredCookingMethods: [],
    flavorPreferences: [],
    texturePreferences: [],
    spiceTolerance: 2,
    sweetnessTolerance: 2,
    saltinessTolerance: 2,
    richnessTolerance: 2,
    budgetMin: null,
    budgetMax: null,
    budgetCurrency: 'JPY',
    adventurousness: 3,
    dislikedIngredients: [],
    strictlyAvoided: [],
    allergies: [],
    dietaryRestrictions: [],
    rawOnboardingText: null,
    source: 'explicit',
    ...overrides,
  };
}

function makeDish(overrides: Partial<Dish> & { id: string; originalName: string; translatedName: string }): Dish {
  return {
    menuScanId: 'm1',
    originalDescription: null,
    translatedDescription: null,
    price: 1000,
    currency: 'JPY',
    menuCategory: 'Mains',
    portionInfo: null,
    confirmedIngredients: [],
    inferredIngredients: [],
    protein: null,
    cookingMethod: null,
    flavorAttributes: [],
    textureAttributes: [],
    possibleAllergens: [],
    dietaryCompatibility: [],
    extractionConfidence: 0.9,
    sourceImageRef: null,
    canonicalDishKey: null,
    aliases: [],
    userCorrected: false,
    ...overrides,
  };
}

describe('Complete Family Meal Planner (v3 Section 16)', () => {
  const adult: Profile = { id: 'p-adult', name: 'Parent', role: 'primary', avatarColor: '#244234', isDefault: true, mealCount: 0, tasteConfidence: 0.4, createdAt: '', updatedAt: '' };
  const child: Profile = { id: 'p-child', name: 'Leo', role: 'child', avatarColor: '#b35437', isDefault: false, mealCount: 0, tasteConfidence: 0.2, createdAt: '', updatedAt: '' };

  const menuDishes: Dish[] = [
    makeDish({ id: 'd-shrimp', originalName: '海老天ぷら盛合せ', translatedName: 'Shrimp Tempura Platter', menuCategory: 'Mains', portionInfo: 'sharing platter', price: 1800, protein: 'shellfish', confirmedIngredients: ['shrimp'], possibleAllergens: ['shellfish'] }),
    makeDish({ id: 'd-chicken', originalName: '焼き鳥盛合せ', translatedName: 'Grilled Chicken Assortment', menuCategory: 'Mains', portionInfo: 'for sharing', price: 1500, protein: 'chicken', cookingMethod: 'grilled', confirmedIngredients: ['chicken'] }),
    makeDish({ id: 'd-cod', originalName: '銀鱈の西京焼き', translatedName: 'Grilled Black Cod', menuCategory: 'Mains', price: 1600, protein: 'fish', cookingMethod: 'grilled', confirmedIngredients: ['black cod'] }),
    makeDish({ id: 'd-edamame', originalName: '枝豆', translatedName: 'Steamed Edamame', menuCategory: 'Small Plates', price: 480, protein: 'tofu', cookingMethod: 'steamed', confirmedIngredients: ['edamame'] }),
    makeDish({ id: 'd-soup', originalName: '味噌汁', translatedName: 'Miso Soup', menuCategory: 'Soup', price: null, confirmedIngredients: ['miso'] }),
    makeDish({ id: 'd-tea', originalName: '緑茶', translatedName: 'Green Tea', menuCategory: 'Drinks', price: 350, confirmedIngredients: ['green tea'] }),
  ];

  it('builds balanced course coverage, isolates child allergies, tracks unknown prices, and avoids set-menu claims', () => {
    const res = rankDishes({
      dishes: menuDishes,
      profiles: [adult, child],
      explicitMap: {
        'p-adult': emptyExplicit('p-adult', { budgetMax: 3000, budgetCurrency: 'JPY' }),
        'p-child': emptyExplicit('p-child', { allergies: ['shellfish'], budgetMax: 1500, budgetCurrency: 'JPY' }),
      },
      learnedMap: { 'p-adult': [], 'p-child': [] },
      research: null,
      mode: 'family_match',
      displayCurrency: 'JPY',
    });

    const pm = res.familyBundle?.plannedMeal;
    expect(pm).toBeDefined();
    expect(pm!.items.length).toBeGreaterThanOrEqual(3);

    // Child shellfish allergy MUST strictly exclude Shrimp Tempura Platter from plannedMeal
    expect(pm!.items.some((i) => i.dish.dish.id === 'd-shrimp')).toBe(false);
    expect(pm!.courseCoverage).toContain('shared_plate');
    expect(pm!.courseCoverage).toContain('side');
    expect(pm!.courseCoverage).toContain('soup');
    expect(pm!.courseCoverage).toContain('drink');

    // Miso soup has null price -> tracked explicitly, never fabricated as 0
    expect(pm!.unknownPriceCount).toBe(1);
    expect(pm!.knownSubtotalLocal).toBe(1500 + 1600 + 480 + 350);
    expect(pm!.withinBudget).toBe(true);
    expect(pm!.budgetTargetLocal).toBe(4500);
    expect(pm!.note.toLowerCase()).toContain('not a verified set menu');
  });

  it('marks overBudget accurately when known prices exceed combined household budget', () => {
    const res = rankDishes({
      dishes: menuDishes,
      profiles: [adult, child],
      explicitMap: {
        'p-adult': emptyExplicit('p-adult', { budgetMax: 1000, budgetCurrency: 'JPY' }),
        'p-child': emptyExplicit('p-child', { allergies: ['shellfish'], budgetMax: 500, budgetCurrency: 'JPY' }),
      },
      learnedMap: { 'p-adult': [], 'p-child': [] },
      research: null,
      mode: 'family_match',
      displayCurrency: 'JPY',
    });
    expect(res.familyBundle?.plannedMeal.withinBudget).toBe(false);
  });
});

describe('Discover regional scoring & walking-distance clustering (v3 Section 12)', () => {
  const basePlace = (overrides: Partial<DiscoveryPlaceInput>): DiscoveryPlaceInput => ({
    googlePlaceId: 'place-1',
    name: 'Test Place',
    formattedAddress: 'Seoul, South Korea',
    shortAddress: 'Myeongdong, Seoul',
    countryCode: 'KR',
    latitude: 37.5636,
    longitude: 126.9826,
    primaryCuisine: 'korean_restaurant',
    priceLevel: 'PRICE_LEVEL_MODERATE',
    rating: 4.4,
    userRatingCount: 120,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?q=test',
    websiteUri: null,
    goodForChildren: true,
    ...overrides,
  });

  it('classifies walking clusters and walking minutes cleanly', () => {
    expect(classifyWalkingCluster(250)).toBe('under_5_min');
    expect(classifyWalkingCluster(400)).toBe('under_5_min');
    expect(classifyWalkingCluster(800)).toBe('walk_5_15_min');
    expect(classifyWalkingCluster(1200)).toBe('walk_5_15_min');
    expect(classifyWalkingCluster(1600)).toBe('over_15_min');
    expect(classifyWalkingCluster(null)).toBe('distance_unknown');
    expect(estimateWalkingMinutes(400)).toBe(5);
    expect(estimateWalkingMinutes(null)).toBeNull();
  });

  it('boosts regional specialties, hidden gems, and unvisited surprise_me spots', () => {
    const regional = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'kr-1', name: 'Myeongdong Kalguksu House', primaryCuisine: 'noodle_shop' }),
      { favoriteCuisines: [], mode: 'must_try_regional', queryHint: 'Seoul' },
    );
    const generic = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'kr-2', name: 'Pasta Corner', primaryCuisine: 'italian_restaurant' }),
      { favoriteCuisines: [], mode: 'must_try_regional', queryHint: 'Seoul' },
    );
    expect(regional.compatibilityScore).toBeGreaterThan(generic.compatibilityScore);
    expect(regional.compatibilityReason).toContain('Seoul regional specialty');

    const gem = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'gem', rating: 4.5, userRatingCount: 85 }),
      { favoriteCuisines: [], mode: 'hidden_gems' },
    );
    const tourist = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'tourist', rating: 4.5, userRatingCount: 4200 }),
      { favoriteCuisines: [], mode: 'hidden_gems' },
    );
    expect(gem.compatibilityScore).toBeGreaterThan(tourist.compatibilityScore);

    const visited = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'v1', name: 'Old Spot' }),
      { favoriteCuisines: [], mode: 'surprise_me', visitedPlaceIds: new Set(['v1']) },
    );
    const fresh = scoreDiscoveryCandidate(
      basePlace({ googlePlaceId: 'v2', name: 'New Spot' }),
      { favoriteCuisines: [], mode: 'surprise_me', visitedPlaceIds: new Set(['v1']) },
    );
    const sorted = sortDiscoveryCandidates([visited, fresh], 'surprise_me');
    expect(sorted[0]?.googlePlaceId).toBe('v2');
  });
});

describe('Offline mutation queue processor (v3 Section 17)', () => {
  it('captures 409 conflicts with serverRevision and serverEntry and skips backed-off items unless forced', async () => {
    const removed: string[] = [];
    const updated: QueuedMutation[] = [];

    const conflictMut: QueuedMutation = {
      mutationId: 'm-conflict',
      kind: 'update',
      id: 'meal-1',
      payload: { expectedRevision: 1, rating: 5, wouldOrderAgain: true, serviceOnlyIssue: false, tags: ['great_flavor'], notes: 'Loved it' },
      createdAt: '2026-12-24T10:00:00Z',
      attempts: 0,
    };
    const backedOffMut: QueuedMutation = {
      mutationId: 'm-backoff',
      kind: 'delete',
      id: 'meal-2',
      expectedRevision: 1,
      createdAt: '2026-12-24T10:01:00Z',
      attempts: 2,
      nextRetryAt: 20_000,
    };

    const deps = {
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => {
        throw new ApiError('Conflict', 409, 'revision_conflict', {
          serverRevision: 2,
          serverEntry: { id: 'meal-1', rating: 3, serverRevision: 2 },
        });
      }),
      remove: vi.fn(async () => ({ deleted: true })),
      removeFromQueue: vi.fn(async (id: string) => {
        removed.push(id);
      }),
      updateInQueue: vi.fn(async (mut: QueuedMutation) => {
        updated.push(mut);
      }),
      now: () => 10_000,
    };

    // Normal run: conflict removed & surfaced; backed-off delete skipped
    const res1 = await processMutationQueue([conflictMut, backedOffMut], deps, { force: false });
    expect(res1.synced).toBe(0);
    expect(res1.remaining).toBe(1);
    expect(res1.conflicts).toHaveLength(1);
    expect(res1.conflicts[0]?.serverRevision).toBe(2);
    expect(res1.conflicts[0]?.serverEntry?.rating).toBe(3);
    expect(removed).toEqual(['m-conflict']);
    expect(deps.remove).not.toHaveBeenCalled();

    // Force run: backed-off delete executes cleanly
    const res2 = await processMutationQueue([backedOffMut], deps, { force: true });
    expect(res2.synced).toBe(1);
    expect(res2.remaining).toBe(0);
    expect(deps.remove).toHaveBeenCalledTimes(1);
  });

  it('drops non-retryable 400 errors without blocking later items and backs off on 503', async () => {
    const updated: QueuedMutation[] = [];
    const badMut: QueuedMutation = {
      mutationId: 'm-bad',
      kind: 'create',
      payload: { profileId: 'p1', dishName: 'Bad', rating: 4, tags: [], wouldOrderAgain: false, serviceOnlyIssue: false },
      createdAt: '2026-12-24T10:00:00Z',
      attempts: 0,
    };
    const retryableMut: QueuedMutation = {
      mutationId: 'm-503',
      kind: 'create',
      payload: { profileId: 'p1', dishName: 'Retry', rating: 5, tags: [], wouldOrderAgain: true, serviceOnlyIssue: false },
      createdAt: '2026-12-24T10:01:00Z',
      attempts: 0,
    };

    const res = await processMutationQueue([badMut, retryableMut], {
      create: vi.fn(async (p) => {
        if (p.mutationId === 'm-bad') throw new ApiError('Bad payload', 400);
        throw new ApiError('Temporarily unavailable', 503);
      }),
      update: vi.fn(async () => ({})),
      remove: vi.fn(async () => ({})),
      removeFromQueue: vi.fn(async () => undefined),
      updateInQueue: vi.fn(async (mut) => {
        updated.push(mut);
      }),
      now: () => 1_000,
    });

    expect(res.synced).toBe(0);
    expect(res.remaining).toBe(1);
    expect(updated).toHaveLength(1);
    expect(updated[0]?.mutationId).toBe('m-503');
    expect(updated[0]?.attempts).toBe(1);
    expect(updated[0]?.nextRetryAt).toBe(5_000);
  });
});

import {
  DEV_FIXTURE_KR_DISHES,
  DEV_FIXTURE_KR_RESTAURANT,
  buildDevFixtureResearch,
} from '../../shared/data/sampleFixtures';
import { buildDirectionLinks } from '../../shared/data/mapLinks';
import { resolveWaiterLanguage } from '../../shared/data/orderingPhrases';
import { normalizeDishAttributes } from '../../shared/engine/normalization';

describe('South Korea (Seoul) Dev Fixture', () => {
  it('wires Naver/Kakao links, Korean waiter card, Korean dev research, and family allergy isolation', () => {
    const links = buildDirectionLinks(DEV_FIXTURE_KR_RESTAURANT);
    expect(links.map((l) => l.label)).toEqual(['Open in Naver Map', 'Open in KakaoMap']);

    expect(
      resolveWaiterLanguage({
        menuLanguage: 'ko',
        dishOriginalName: '명동 손칼국수',
        countryCode: 'KR',
      }),
    ).toBe('ko');

    const research = buildDevFixtureResearch('r-kr', 'kr_seoul');
    expect(research.language).toBe('ko');
    expect(research.isDevFixture).toBe(true);
    expect(research.queriesExecuted.join(' ')).toContain('추천 메뉴');
    expect(research.queriesExecuted.join(' ')).toContain('대표 메뉴');
    expect(research.queriesExecuted.join(' ')).toContain('후기');
    expect(research.queriesExecuted.join(' ')).toContain('메뉴 가격');

    const dishes: Dish[] = DEV_FIXTURE_KR_DISHES.map((seed, idx) => {
      const base: Dish = {
        id: `kr-${idx}`,
        menuScanId: 'm-kr',
        canonicalDishKey: null,
        aliases: [],
        sourceImageRef: 'dev-fixture',
        originalName: seed.originalName,
        translatedName: seed.translatedName,
        originalDescription: seed.originalDescription,
        translatedDescription: seed.translatedDescription,
        price: seed.price,
        currency: seed.currency,
        menuCategory: seed.menuCategory,
        portionInfo: seed.portionInfo,
        confirmedIngredients: seed.confirmedIngredients,
        inferredIngredients: seed.inferredIngredients,
        protein: seed.protein,
        cookingMethod: seed.cookingMethod,
        flavorAttributes: seed.flavorAttributes,
        textureAttributes: seed.textureAttributes,
        possibleAllergens: seed.possibleAllergens,
        dietaryCompatibility: seed.dietaryCompatibility,
        extractionConfidence: seed.extractionConfidence,
        userCorrected: false,
      };
      return { ...base, normalizedAttributes: normalizeDishAttributes(base, 'korean') };
    });

    const adult: Profile = { id: 'a', name: 'Parent', role: 'primary', avatarColor: '#244234', isDefault: true, mealCount: 0, tasteConfidence: 0.3, createdAt: '', updatedAt: '' };
    const child: Profile = { id: 'c', name: 'Min', role: 'child', avatarColor: '#b35437', isDefault: false, mealCount: 0, tasteConfidence: 0.2, createdAt: '', updatedAt: '' };

    const res = rankDishes({
      dishes,
      profiles: [adult, child],
      explicitMap: {
        a: emptyExplicit('a'),
        c: emptyExplicit('c', { allergies: ['shellfish'] }),
      },
      learnedMap: { a: [], c: [] },
      research,
      mode: 'family_match',
      displayCurrency: 'USD',
    });

    const pm = res.familyBundle!.plannedMeal;
    expect(pm.items.length).toBeGreaterThanOrEqual(4);
    expect(pm.items.some((i) => i.dish.dish.originalName === '해물파전')).toBe(false);
    expect(pm.items.some((i) => i.dish.dish.originalName === '묵은지 김치찌개')).toBe(false);
    expect(pm.courseCoverage).toContain('side');
    expect(pm.courseCoverage).toContain('soup');
    expect(pm.courseCoverage).toContain('drink');
    expect(pm.unknownPriceCount).toBeGreaterThanOrEqual(0);
    if (pm.items.some((i) => i.dish.dish.originalName === '오늘의 계절 반찬')) {
      expect(pm.unknownPriceCount).toBe(1);
    }
  });
});
