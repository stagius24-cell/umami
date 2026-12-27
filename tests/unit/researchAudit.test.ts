import { describe, expect, it } from 'vitest';
import {
  extractGroundingArtifacts,
  hasMeaningfulResearchContent,
  parseStructuredResearchOutput,
} from '@worker/services/gemini';
import {
  inferCityFromAddress,
  inferCountryCodeFromAddress,
} from '@shared/data/mapLinks';
import { rankResearchedDishes } from '@shared/engine/researchPersonalization';
import type { ProfileWithPreferences, ResearchBundle } from '@shared/types/domain';

function makeProfile(overrides: Partial<ProfileWithPreferences> & { id: string; name: string }): ProfileWithPreferences {
  return {
    userId: 'u1',
    role: 'primary',
    avatarColor: '#244234',
    isDefault: true,
    notes: null,
    createdAt: '',
    updatedAt: '',
    learned: [],
    totalMealsRated: 0,
    tasteConfidence: 0.4,
    explicit: {
      profileId: overrides.id,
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
      budgetCurrency: 'USD',
      adventurousness: 3,
      dislikedIngredients: [],
      strictlyAvoided: [],
      allergies: [],
      dietaryRestrictions: [],
      rawOnboardingText: null,
      updatedAt: '',
    },
    ...overrides,
  };
}

describe('Research output parsing and grounding extraction', () => {
  it('throws on missing, blank, incomplete, or failed interactions instead of silently returning empty defaults', () => {
    expect(() => parseStructuredResearchOutput(undefined, 'completed')).toThrow(/empty/i);
    expect(() => parseStructuredResearchOutput('', 'completed')).toThrow(/empty/i);
    expect(() => parseStructuredResearchOutput('   ', 'completed')).toThrow(/empty/i);
    expect(() => parseStructuredResearchOutput('{"signatureDishes":["Pho"]}', 'incomplete')).toThrow(/incomplete/i);
    expect(() => parseStructuredResearchOutput('{"signatureDishes":["Pho"]}', 'failed')).toThrow(/failed/i);
  });

  it('parses fenced/wrapped JSON and tolerates null sourceTitle, invalid sourceUrl, and oversized summaries', () => {
    const longSummary = 'Rich Cajun butter garlic sauce '.repeat(25);
    const raw = [
      'Here are the results:',
      '```json',
      JSON.stringify({
        signatureDishes: ['Whole Shabang Shrimp', '  ', 'Dungeness Crab'],
        recommendedDishes: [],
        specialties: [],
        localSpecialties: [],
        claims: [
          {
            dishName: 'Whole Shabang Shrimp',
            branchConfirmed: null,
            sourceType: 'detailed_independent_review',
            sentiment: 88,
            summary: longSummary,
            sourceUrl: 'not-a-valid-url',
            sourceTitle: null,
            isOfficialClaim: null,
            isExactDishMatch: null,
          },
        ],
        valueObservations: '   ',
        portionObservations: null,
        researchConfidence: 'medium',
        evidenceLimitations: null,
      }),
      '```',
    ].join('\n');

    const parsed = parseStructuredResearchOutput(raw, 'completed');
    expect(parsed.signatureDishes).toEqual(['Whole Shabang Shrimp', 'Dungeness Crab']);
    expect(parsed.claims).toHaveLength(1);
    expect(parsed.claims[0].sourceTitle).toBeUndefined();
    expect(parsed.claims[0].sourceUrl).toBeUndefined();
    expect(parsed.claims[0].branchConfirmed).toBe(true);
    expect(parsed.claims[0].isOfficialClaim).toBe(false);
    expect(parsed.claims[0].summary.length).toBeLessThanOrEqual(400);
    expect(parsed.valueObservations).toBeNull();
    expect(hasMeaningfulResearchContent(parsed)).toBe(true);

    const empty = parseStructuredResearchOutput(
      JSON.stringify({
        specialties: [],
        recommendedDishes: [],
        signatureDishes: [],
        localSpecialties: [],
        claims: [],
        researchConfidence: 'insufficient',
      }),
      'completed',
    );
    expect(hasMeaningfulResearchContent(empty)).toBe(false);
  });

  it('extracts queries, search suggestions, url_citation annotations, and google_search_result URLs while blocking unsafe schemes', () => {
    const artifacts = extractGroundingArtifacts({
      steps: [
        {
          type: 'google_search_call',
          arguments: { queries: ['The Boiling Crab San Jose signature dishes'] },
        },
        {
          type: 'google_search_result',
          result: [
            { search_suggestions: '<div>chips</div>' },
            { url: 'https://www.yelp.com/biz/the-boiling-crab-san-jose', title: 'Yelp', snippet: 'Whole Shabang shrimp' },
            { url: 'javascript:alert(1)', title: 'Evil' },
          ],
        },
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Whole Shabang shrimp is praised on Reddit.',
              annotations: [
                {
                  type: 'url_citation',
                  url: 'https://www.reddit.com/r/SanJose/comments/abc',
                  title: 'Reddit',
                  start_index: 0,
                  end_index: 42,
                },
                {
                  type: 'url_citation',
                  url: 'https://www.yelp.com/biz/the-boiling-crab-san-jose',
                  title: 'Yelp dup',
                },
              ],
            },
          ],
        },
      ],
    });

    expect(artifacts.queries).toEqual(['The Boiling Crab San Jose signature dishes']);
    expect(artifacts.searchSuggestionsHtml).toBe('<div>chips</div>');
    expect(artifacts.sources.map((s) => s.url)).toEqual([
      'https://www.yelp.com/biz/the-boiling-crab-san-jose',
      'https://www.reddit.com/r/SanJose/comments/abc',
    ]);
  });
});

describe('Global country and city inference', () => {
  it('infers US, CA, KR, JP, VN, FR, GB and cities without false-matching bare city names', () => {
    expect(inferCountryCodeFromAddress('1631 E Capitol Expy, San Jose, CA 95121, USA')).toBe('US');
    expect(inferCityFromAddress('1631 E Capitol Expy, San Jose, CA 95121, USA')).toBe('San Jose');

    expect(inferCountryCodeFromAddress('1610 E Capitol Expy, San Jose, CA 95121')).toBe('US');
    expect(inferCityFromAddress('1610 E Capitol Expy, San Jose, CA 95121')).toBe('San Jose');

    expect(inferCountryCodeFromAddress('100 Queen St W, Toronto, ON M5H 2N2, Canada')).toBe('CA');
    expect(inferCityFromAddress('100 Queen St W, Toronto, ON M5H 2N2, Canada')).toBe('Toronto');

    expect(inferCountryCodeFromAddress('29 Myeongdong 10-gil, Jung-gu, Seoul, South Korea')).toBe('KR');
    expect(inferCountryCodeFromAddress('東京都中央区銀座4-2-15, Japan')).toBe('JP');
    expect(inferCountryCodeFromAddress('123 Le Loi, District 1, Ho Chi Minh City, Vietnam')).toBe('VN');
    expect(inferCountryCodeFromAddress('10 Rue de Rivoli, 75004 Paris, France')).toBe('FR');
    expect(inferCityFromAddress('10 Rue de Rivoli, 75004 Paris, France')).toBe('Paris');
    expect(inferCountryCodeFromAddress('10 Downing St, London, United Kingdom')).toBe('GB');

    // Bare city name alone must return null so explicit countryCode is preserved in tests
    expect(inferCountryCodeFromAddress('Seoul')).toBeNull();
  });
});

describe('Deterministic taste personalization for researched dishes', () => {
  it('demotes allergy conflicts to bottom with blocked warning, ignores official_claim sentiment, and highlights taste matches', () => {
    const parent = makeProfile({
      id: 'p1',
      name: 'Alex',
      explicit: {
        ...makeProfile({ id: 'p1', name: 'Alex' }).explicit,
        preferredProteins: ['chicken'],
        flavorPreferences: ['spicy'],
        spiceTolerance: 4,
      },
    });
    const child = makeProfile({
      id: 'p2',
      name: 'Leo',
      role: 'child',
      isDefault: false,
      explicit: {
        ...makeProfile({ id: 'p2', name: 'Leo' }).explicit,
        allergies: ['shellfish'],
      },
    });

    const research: ResearchBundle = {
      restaurantId: 'r1',
      verifiedBranch: true,
      language: 'en',
      queriesExecuted: [],
      specialties: [],
      recommendedDishes: ['Spicy Chicken Wings', 'House Salad'],
      signatureDishes: ['Whole Shabang Shrimp'],
      localSpecialties: [],
      claims: [
        {
          dishName: 'Whole Shabang Shrimp',
          branchConfirmed: true,
          sourceType: 'detailed_independent_review',
          sentiment: 95,
          summary: 'Garlicky Cajun shrimp boiled in spicy butter.',
          isOfficialClaim: false,
          isExactDishMatch: true,
        },
        {
          dishName: 'Spicy Chicken Wings',
          branchConfirmed: true,
          sourceType: 'detailed_independent_review',
          sentiment: 85,
          summary: 'Crispy spicy wings tossed in Cajun seasoning.',
          isOfficialClaim: false,
          isExactDishMatch: true,
        },
        {
          dishName: 'House Salad',
          branchConfirmed: true,
          sourceType: 'official_claim',
          sentiment: 100,
          summary: 'Our famous crisp salad.',
          isOfficialClaim: true,
          isExactDishMatch: true,
        },
      ],
      valueObservations: null,
      portionObservations: null,
      placesReviewSampleNote: null,
      researchConfidence: 'medium',
      evidenceLimitations: null,
      searchSuggestionsHtml: null,
      fetchedAt: '',
      sources: [],
    };

    const ranked = rankResearchedDishes(research, [parent, child], 'Seafood');
    expect(ranked[0].name).toBe('Spicy Chicken Wings');
    expect(ranked[0].sentimentLabel).toBe('praised');
    expect(ranked[0].tasteMatches.some((m) => m.toLowerCase().includes('chicken'))).toBe(true);

    const salad = ranked.find((d) => d.name === 'House Salad')!;
    expect(salad.sentimentLabel).toBeNull(); // official_claim never drives sentiment

    const shrimp = ranked[ranked.length - 1];
    expect(shrimp.name).toBe('Whole Shabang Shrimp');
    expect(shrimp.warnings.some((w) => w.level === 'blocked' && w.label.includes('Leo'))).toBe(true);

    // Must never emit a "safe" label anywhere
    const allLabels = ranked.flatMap((d) => [...d.tasteMatches, ...d.warnings.map((w) => w.label)]).join(' ').toLowerCase();
    expect(allLabels).not.toContain('safe');
  });
});
