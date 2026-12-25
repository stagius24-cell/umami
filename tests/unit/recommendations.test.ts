import { describe, it, expect } from 'vitest';
import { MODE_WEIGHT_PRESETS, rankDishes } from '@shared/engine/recommendations';
import type { Dish, ExplicitPreferences, Profile, ResearchBundle } from '@shared/types/domain';

function makeProfile(id: string, name: string, role: Profile['role'] = 'primary'): Profile {
  return {
    id,
    userId: 'user-1',
    name,
    role,
    avatarColor: '#284638',
    isDefault: role === 'primary',
    notes: null,
    createdAt: '2026-12-24T00:00:00Z',
    updatedAt: '2026-12-24T00:00:00Z',
  };
}

function makePrefs(profileId: string, overrides: Partial<ExplicitPreferences> = {}): ExplicitPreferences {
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
    sweetnessTolerance: 3,
    saltinessTolerance: 3,
    richnessTolerance: 3,
    budgetMin: null,
    budgetMax: null,
    budgetCurrency: 'JPY',
    adventurousness: 3,
    dislikedIngredients: [],
    strictlyAvoided: [],
    allergies: [],
    dietaryRestrictions: [],
    rawOnboardingText: null,
    updatedAt: '2026-12-24T00:00:00Z',
    ...overrides,
  };
}

function makeDish(overrides: Partial<Dish>): Dish {
  return {
    id: 'd1',
    menuScanId: 'm1',
    canonicalDishKey: null,
    aliases: [],
    sourceImageRef: 'page-1',
    originalName: '焼き鳥',
    translatedName: 'Grilled Chicken Skewers',
    originalDescription: null,
    translatedDescription: null,
    price: 800,
    currency: 'JPY',
    menuCategory: 'Grill',
    portionInfo: null,
    confirmedIngredients: ['chicken', 'salt'],
    inferredIngredients: [],
    protein: 'chicken',
    cookingMethod: 'grilled',
    flavorAttributes: ['savory'],
    textureAttributes: ['juicy'],
    possibleAllergens: [],
    dietaryCompatibility: [],
    extractionConfidence: 0.9,
    userCorrected: false,
    createdAt: '2026-12-24T00:00:00Z',
    updatedAt: '2026-12-24T00:00:00Z',
    ...overrides,
  };
}

describe('deterministic recommendation engine (v3 Section 9)', () => {
  it('matches exact v3 mode weight presets', () => {
    expect(MODE_WEIGHT_PRESETS.best_match).toEqual({ taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 });
    expect(MODE_WEIGHT_PRESETS.most_popular).toEqual({ taste: 0.15, reviews: 0.35, popularity: 0.45, value: 0.05 });
    expect(MODE_WEIGHT_PRESETS.eat_like_local).toEqual({ taste: 0.2, reviews: 0.3, popularity: 0.4, value: 0.1 });
    expect(MODE_WEIGHT_PRESETS.best_value).toEqual({ taste: 0.25, reviews: 0.2, popularity: 0.1, value: 0.45 });
    expect(MODE_WEIGHT_PRESETS.try_something_new).toEqual({ taste: 0.3, reviews: 0.25, popularity: 0.35, value: 0.1 });
    expect(MODE_WEIGHT_PRESETS.family_match).toEqual({ taste: 0.45, reviews: 0.25, popularity: 0.15, value: 0.15 });
  });

  it('normalizes missing dimensions without penalizing and returns null value for price alone', () => {
    const profile = makeProfile('p1', 'Alex');
    const prefs = makePrefs('p1', { preferredProteins: ['chicken'], preferredCookingMethods: ['grilled'] });
    const dish = makeDish({ id: 'd-solo', price: 900, portionInfo: null });

    const res = rankDishes({
      dishes: [dish],
      profiles: [profile],
      explicitMap: { p1: prefs },
      learnedMap: { p1: [] },
      research: null,
      mode: 'best_match',
      displayCurrency: 'JPY',
    });

    const item = res.rankedDishes[0];
    // Price alone without budget range/portion/value notes must NOT invent a value score
    expect(item.dimensions.value).toBeNull();
    expect(item.dimensions.reviews).toBeNull();
    expect(item.dimensions.popularity).toBeNull();
    expect(item.effectiveWeights).toEqual({ taste: 1, reviews: 0, popularity: 0, value: 0 });
    expect(item.overallScore).toBe(item.personalTasteScore);
    expect(res.provisional).toBe(true);
  });

  it('returns unranked and zeroWeightWarning when active dimension weights sum to zero', () => {
    const profile = makeProfile('p1', 'Alex');
    const res = rankDishes({
      dishes: [makeDish({ id: 'd1' })],
      profiles: [profile],
      explicitMap: { p1: makePrefs('p1') },
      learnedMap: { p1: [] },
      research: null,
      mode: 'best_match',
      weights: { taste: 0, reviews: 0.5, popularity: 0.5, value: 0 },
      displayCurrency: 'JPY',
    });

    expect(res.unranked).toBe(true);
    expect(res.zeroWeightWarning).toMatch(/zero/i);
    expect(res.rankedDishes[0].overallScore).toBeNull();
  });

  it('applies tie-breakers: taste -> evidenceConfidence -> lower known price -> stable dish id', () => {
    const profile = makeProfile('p1', 'Alex');
    const expensive = makeDish({ id: 'b-dish', price: 1500, extractionConfidence: 0.9 });
    const cheap = makeDish({ id: 'c-dish', price: 700, extractionConfidence: 0.9 });
    const cheapA = makeDish({ id: 'a-dish', price: 700, extractionConfidence: 0.9 });

    const res = rankDishes({
      dishes: [expensive, cheap, cheapA],
      profiles: [profile],
      explicitMap: { p1: makePrefs('p1') },
      learnedMap: { p1: [] },
      research: null,
      mode: 'best_match',
      displayCurrency: 'JPY',
    });

    expect(res.rankedDishes.map((d) => d.dish.id)).toEqual(['a-dish', 'c-dish', 'b-dish']);
  });

  it('caps discovery novelty boost at +10 only when baseline >= 60 and never boosts disliked dishes', () => {
    const profile = makeProfile('p1', 'Alex');
    const prefs = makePrefs('p1', {
      preferredProteins: ['fish'],
      dislikedIngredients: ['shiso'],
    });
    const highBase = makeDish({
      id: 'd-high',
      canonicalDishKey: 'saikyo_black_cod',
      protein: 'fish',
      confirmedIngredients: ['black cod'],
    });
    const lowBase = makeDish({
      id: 'd-low',
      canonicalDishKey: 'mapo_tofu',
      protein: 'tofu',
      confirmedIngredients: ['tofu'],
    });
    const disliked = makeDish({
      id: 'd-dislike',
      protein: 'fish',
      confirmedIngredients: ['fish', 'shiso'],
    });

    const baselineRes = rankDishes({
      dishes: [highBase, lowBase, disliked],
      profiles: [profile],
      explicitMap: { p1: prefs },
      learnedMap: { p1: [] },
      research: null,
      mode: 'best_match',
      displayCurrency: 'JPY',
    });
    const discoveryRes = rankDishes({
      dishes: [highBase, lowBase, disliked],
      profiles: [profile],
      explicitMap: { p1: prefs },
      learnedMap: { p1: [] },
      research: null,
      mode: 'try_something_new',
      ratedCanonicalKeys: [],
      displayCurrency: 'JPY',
    });

    const bHigh = baselineRes.rankedDishes.find((d) => d.dish.id === 'd-high')!.personalTasteScore;
    const dHigh = discoveryRes.rankedDishes.find((d) => d.dish.id === 'd-high')!.personalTasteScore;
    expect(bHigh).toBeGreaterThanOrEqual(60);
    expect(dHigh - bHigh).toBeLessThanOrEqual(10);
    expect(dHigh).toBeGreaterThan(bHigh);

    const bLow = baselineRes.rankedDishes.find((d) => d.dish.id === 'd-low')!.personalTasteScore;
    const dLow = discoveryRes.rankedDishes.find((d) => d.dish.id === 'd-low')!.personalTasteScore;
    expect(dLow).toBe(bLow);

    const bDis = baselineRes.rankedDishes.find((d) => d.dish.id === 'd-dislike')!.personalTasteScore;
    const dDis = discoveryRes.rankedDishes.find((d) => d.dish.id === 'd-dislike')!.personalTasteScore;
    expect(dDis).toBe(bDis);
  });

  it('uses minimum taste score across profiles and blocks any member allergy independently in family mode', () => {
    const parent = makeProfile('parent', 'Parent', 'primary');
    const child = makeProfile('child', 'Kid', 'child');

    const shrimpDish = makeDish({
      id: 'd-shrimp',
      translatedName: 'Grilled Shrimp Tempura',
      originalName: '海老天ぷら',
      protein: 'shellfish',
      confirmedIngredients: ['shrimp', 'wheat flour'],
      possibleAllergens: ['shellfish'],
    });
    const chickenDish = makeDish({
      id: 'd-chicken',
      translatedName: 'Mild Grilled Chicken',
      protein: 'chicken',
      flavorAttributes: ['mild', 'savory'],
      confirmedIngredients: ['chicken', 'salt'],
      inferredIngredients: ['soy sauce'],
    });

    const research: ResearchBundle = {
      restaurantId: 'r1',
      verifiedBranch: true,
      language: 'ja',
      queriesExecuted: [],
      specialties: [],
      recommendedDishes: ['海老天ぷら'],
      signatureDishes: ['海老天ぷら'],
      localSpecialties: [],
      claims: [],
      valueObservations: null,
      portionObservations: null,
      placesReviewSampleNote: null,
      researchConfidence: 'medium',
      evidenceLimitations: null,
      searchSuggestionsHtml: null,
      fetchedAt: '2026-12-24T00:00:00Z',
      sources: [],
    };

    const res = rankDishes({
      dishes: [shrimpDish, chickenDish],
      profiles: [parent, child],
      explicitMap: {
        parent: makePrefs('parent', { preferredProteins: ['shellfish', 'chicken'] }),
        child: makePrefs('child', { allergies: ['shellfish'] }),
      },
      learnedMap: { parent: [], child: [] },
      research,
      mode: 'family_match',
      displayCurrency: 'JPY',
    });

    const rankedShrimp = res.rankedDishes.find((d) => d.dish.id === 'd-shrimp')!;
    const rankedChicken = res.rankedDishes.find((d) => d.dish.id === 'd-chicken')!;
    expect(rankedShrimp.restrictionStatus).toBe('blocked');
    expect(rankedShrimp.overallScore).toBe(0);
    // AI inference with inferredIngredients + allergy must surface a warning, never "safe"
    expect(rankedChicken.restrictionStatus).toBe('warning');
    expect(rankedChicken.personalTasteScore).toBe(50); // min(parent ~65, child 50) = 50
    expect(res.familyBundle?.sharedNoConflictDishes.map((d) => d.dish.id)).toEqual(['d-chicken']);
  });
});

it('keeps toppings and refills in the menu but out of solo and family meal picks', () => {
  const dishes = [
    makeDish({ id: 'meat', originalName: '肉増し', translatedName: 'Extra Meat (Topping) - Nikumashi', price: 200 }),
    makeDish({ id: 'refill', originalName: '替え玉', translatedName: 'Second serving', price: 150 }),
    makeDish({ id: 'egg', originalName: '味玉', translatedName: 'Egg', menuCategory: 'トッピング', price: 100 }),
    makeDish({ id: 'bowl', originalName: '塩そば', translatedName: 'Salt soba with extra meat', price: 750 }),
  ];
  for (const mode of ['best_match', 'family_match'] as const) {
    const result = rankDishes({
      dishes, profiles: mode === 'family_match' ? [makeProfile('a', 'A'), makeProfile('b', 'B', 'child')] : [makeProfile('a', 'A')],
      explicitMap: { a: makePrefs('a'), b: makePrefs('b') }, learnedMap: { a: [], b: [] },
      research: null, mode, displayCurrency: 'JPY',
    });
    expect(result.rankedDishes).toHaveLength(4);
    expect(result.topRecommendations.map(d => d.dish.id)).toEqual(['bowl']);
    if (mode === 'family_match') {
      expect(result.familyBundle?.sharedNoConflictDishes.map(d => d.dish.id)).toEqual(['bowl']);
    }
  }
});
