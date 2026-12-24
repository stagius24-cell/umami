import { describe, it, expect } from 'vitest';
import {
  LEARNING_ALGORITHM_VERSION,
  extractObservations,
  rebuildLearnedPreferences,
  type RatingObservationEvent,
} from '@shared/engine/tasteLearning';
import { resolveCanonicalDish } from '@shared/engine/normalization';
import type { NormalizedDishAttributes } from '@shared/types/domain';

const porkRamenAttrs: NormalizedDishAttributes = {
  cuisine: 'japanese',
  category: 'ramen',
  protein: 'pork',
  cookingMethod: 'boiled',
  ingredients: ['pork bone broth', 'pork back fat', 'wheat noodles'],
  confirmedIngredients: ['pork bone broth', 'pork back fat', 'wheat noodles'],
  inferredIngredients: ['soy sauce'],
  flavors: ['rich', 'fatty', 'savory'],
  textures: ['creamy', 'chewy'],
  richnessLevel: 'high',
  extractionConfidence: 0.92,
};

describe('adaptive taste learning engine (v3 Section 11)', () => {
  it('applies exact bounded formula clamp(sum(w*s)/(2+sum(w)), -1, 1) and suppresses unrelated penalties on targeted negative tags', () => {
    const event: RatingObservationEvent = {
      ratingId: 'r1',
      rating: 2,
      wouldOrderAgain: false,
      serviceOnlyIssue: false,
      tags: ['too_fatty'],
      attributes: porkRamenAttrs,
    };

    const obs = extractObservations(event);
    const richness = obs.find((o) => o.attributeType === 'richness' && o.attributeValue === 'high');
    expect(richness).toEqual({
      attributeType: 'richness',
      attributeValue: 'high',
      weight: 1.0,
      signal: -1.0,
      isDirect: true,
    });
    // Must NOT penalize pork, ramen, or japanese cuisine!
    expect(obs.find((o) => o.attributeType === 'protein')).toBeUndefined();
    expect(obs.find((o) => o.attributeType === 'category')).toBeUndefined();
    expect(obs.find((o) => o.attributeType === 'cuisine')).toBeUndefined();

    const learned = rebuildLearnedPreferences('p1', [], undefined, [event]);
    const richPref = learned.find((l) => l.attributeType === 'richness' && l.attributeValue === 'high')!;
    // Expected: (-1.0 * 1.0) / (2 + 1.0) = -0.333
    expect(richPref.weight).toBe(-0.333);
    expect(richPref.displayScore).toBe(33);
    expect(richPref.algorithmVersion).toBe(LEARNING_ALGORITHM_VERSION);
    expect(learned.find((l) => l.attributeType === 'protein')).toBeUndefined();
  });

  it('replaces generic star signal with direct tag without double-counting', () => {
    const event: RatingObservationEvent = {
      ratingId: 'r2',
      rating: 5,
      wouldOrderAgain: true,
      serviceOnlyIssue: false,
      tags: ['would_order_again'],
      attributes: porkRamenAttrs,
    };
    const obs = extractObservations(event);
    const porkObs = obs.filter((o) => o.attributeType === 'protein' && o.attributeValue === 'pork');
    expect(porkObs).toHaveLength(1);
    expect(porkObs[0].weight).toBe(1.0);
    expect(porkObs[0].signal).toBe(0.8);
  });

  it('ignores service-only ratings and keeps value tags separate from taste', () => {
    const serviceEvent: RatingObservationEvent = {
      ratingId: 'r-svc',
      rating: 1,
      wouldOrderAgain: false,
      serviceOnlyIssue: true,
      tags: ['service_issue'],
      attributes: porkRamenAttrs,
    };
    const valueEvent: RatingObservationEvent = {
      ratingId: 'r-val',
      rating: 2,
      wouldOrderAgain: false,
      serviceOnlyIssue: false,
      tags: ['too_expensive'],
      attributes: porkRamenAttrs,
    };

    expect(extractObservations(serviceEvent)).toHaveLength(0);
    expect(extractObservations(valueEvent)).toHaveLength(0);
  });

  it('tracks disagreement on conflicting feedback and is 100% reversible when ratings are removed', () => {
    const e1: RatingObservationEvent = {
      ratingId: 'e1',
      rating: 2,
      wouldOrderAgain: false,
      serviceOnlyIssue: false,
      tags: ['too_fatty'],
      attributes: porkRamenAttrs,
    };
    const e2: RatingObservationEvent = {
      ratingId: 'e2',
      rating: 5,
      wouldOrderAgain: false,
      serviceOnlyIssue: false,
      tags: ['great_flavor'],
      attributes: porkRamenAttrs,
    };

    const withBoth = rebuildLearnedPreferences('p1', [], undefined, [e1, e2]);
    const rich = withBoth.find((l) => l.attributeType === 'flavor' && l.attributeValue === 'rich')!;
    // e1: w=1, s=-0.9; e2: w=1, s=+1.0 => sum(w*s)=0.1, sum(w*|s|)=1.9 => disagreement = 1 - 0.1/1.9 ≈ 0.947
    expect(rich.disagreement).toBeGreaterThan(0.9);
    expect(rich.evidenceCount).toBe(2);

    // Deleting e1 cleanly reverses the richness:high penalty
    const afterDelete = rebuildLearnedPreferences('p1', [], undefined, [e2]);
    expect(afterDelete.find((l) => l.attributeType === 'richness' && l.attributeValue === 'high')).toBeUndefined();
  });

  it('resolves canonical dish aliases across Japanese and English without merging unrelated dishes', () => {
    expect(resolveCanonicalDish('牛タン', 'Beef Tongue').canonicalDishKey).toBe('beef_tongue');
    expect(resolveCanonicalDish('牛タン焼き', 'Grilled Beef Tongue').canonicalDishKey).toBe('beef_tongue');
    expect(resolveCanonicalDish('オリジナル創作サラダ', 'Chef Mystery Salad').canonicalDishKey).toBeNull();
  });
});
