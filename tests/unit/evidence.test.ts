import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SOURCE_QUALITY_WEIGHTS,
  deduplicateClaims,
  scoreDishReviewEvidence,
} from '@shared/engine/evidence';
import type { Dish, ResearchClaim } from '@shared/types/domain';

const sampleDish: Dish = {
  id: 'dish-cod',
  menuScanId: 'scan-1',
  canonicalDishKey: 'saikyo_black_cod',
  aliases: ['銀鱈の西京焼き', 'Grilled Black Cod with Saikyo Miso'],
  sourceImageRef: 'page-1',
  originalName: '銀鱈の西京焼き',
  translatedName: 'Grilled Black Cod with Saikyo Miso',
  originalDescription: null,
  translatedDescription: null,
  price: 1280,
  currency: 'JPY',
  menuCategory: 'Grill',
  portionInfo: '1 fillet',
  confirmedIngredients: ['black cod', 'white miso'],
  inferredIngredients: ['mirin'],
  protein: 'fish',
  cookingMethod: 'grilled',
  flavorAttributes: ['savory', 'umami'],
  textureAttributes: ['tender'],
  possibleAllergens: ['fish', 'soy'],
  dietaryCompatibility: ['pescatarian'],
  extractionConfidence: 0.94,
  userCorrected: false,
  createdAt: '2026-12-24T00:00:00Z',
  updatedAt: '2026-12-24T00:00:00Z',
};

describe('evidence-weighted source scoring (v3 Section 8)', () => {
  it('uses expected default source quality weights and excludes official claims from sentiment', () => {
    expect(DEFAULT_SOURCE_QUALITY_WEIGHTS).toEqual({
      detailed_independent_review: 1.0,
      independent_publication: 0.9,
      detailed_travel_blog: 0.7,
      vague_mention: 0.3,
      official_claim: 0.0,
    });

    const claims: ResearchClaim[] = [
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'official_claim',
        sentiment: 100,
        summary: 'Official house signature',
        isOfficialClaim: true,
        isExactDishMatch: true,
      },
    ];

    const res = scoreDishReviewEvidence(sampleDish, claims, true);
    expect(res.score).toBeNull();
    expect(res.officialClaims).toHaveLength(1);
    expect(res.independentClaimCount).toBe(0);
  });

  it('shrinks quality-weighted mean toward neutral 50 using two neutral observations', () => {
    const claims: ResearchClaim[] = [
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'detailed_independent_review', // q = 1.0
        sentiment: 90,
        summary: 'Crisp glaze and flaky fish',
        sourceUrl: 'https://tabelog.example/review/1',
        isOfficialClaim: false,
        isExactDishMatch: true,
      },
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'vague_mention', // q = 0.3
        sentiment: 30,
        summary: 'A bit sweet for me',
        sourceUrl: 'https://reddit.example/post/2',
        isOfficialClaim: false,
        isExactDishMatch: true,
      },
    ];

    // Expected: (1.0*90 + 0.3*30 + 2*50) / (1.0 + 0.3 + 2) = 199 / 3.3 = 60.30 -> 60
    const res = scoreDishReviewEvidence(sampleDish, claims, true);
    expect(res.score).toBe(60);
    expect(res.supporting).toHaveLength(1);
    expect(res.conflicting).toHaveLength(1);
  });

  it('deduplicates repeated URL hits keeping the highest-quality classification', () => {
    const claims: ResearchClaim[] = [
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'vague_mention',
        sentiment: 80,
        summary: 'Good cod',
        sourceUrl: 'https://blog.example/post?utm_source=x',
        isOfficialClaim: false,
        isExactDishMatch: true,
      },
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'independent_publication',
        sentiment: 95,
        summary: 'Outstanding charcoal black cod',
        sourceUrl: 'https://blog.example/post?utm_source=y#top',
        isOfficialClaim: false,
        isExactDishMatch: true,
      },
    ];

    const deduped = deduplicateClaims(claims);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].sourceType).toBe('independent_publication');
  });

  it('excludes unverified branches and uncertain dish matches', () => {
    const claims: ResearchClaim[] = [
      {
        dishName: '銀鱈の西京焼き',
        branchConfirmed: true,
        sourceType: 'detailed_independent_review',
        sentiment: 95,
        summary: 'Uncertain match',
        isOfficialClaim: false,
        isExactDishMatch: false,
      },
    ];
    expect(scoreDishReviewEvidence(sampleDish, claims, true).score).toBeNull();
    expect(
      scoreDishReviewEvidence(sampleDish, [{ ...claims[0], isExactDishMatch: true }], false).score,
    ).toBeNull();
  });
});
