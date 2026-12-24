import type {
  ExplicitPreferences,
  FeedbackTagCode,
  LearnedPreference,
  NormalizedDishAttributes,
} from '../types/domain';
import { normalizeToken } from '../data/allergens';

export const LEARNING_ALGORITHM_VERSION = 'v3.0';
const GENERIC_WEIGHT = 0.25;
const INFERRED_GENERIC_WEIGHT = 0.1;
const DIRECT_TAG_WEIGHT = 1.0;
const NEUTRAL_PRIOR = 2;

export interface RatingObservationEvent {
  ratingId: string;
  rating: number;
  wouldOrderAgain: boolean;
  serviceOnlyIssue: boolean;
  tags: FeedbackTagCode[];
  attributes: NormalizedDishAttributes;
  createdAt?: string;
}

interface AttributeObservation {
  attributeType: string;
  attributeValue: string;
  weight: number;
  signal: number;
  isDirect: boolean;
}

const TARGETED_NEGATIVE_TAGS = new Set<FeedbackTagCode>([
  'too_fatty',
  'too_oily',
  'too_salty',
  'too_sweet',
  'too_spicy',
  'too_fishy',
  'too_bland',
  'too_chewy',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function keyOf(attributeType: string, attributeValue: string): string {
  return `${attributeType}::${normalizeToken(attributeValue)}`;
}

function isExplicitlyLocked(
  prefs: ExplicitPreferences | undefined,
  attributeType: string,
  attributeValue: string,
): boolean {
  if (!prefs) return false;
  const v = normalizeToken(attributeValue);
  const inArr = (arr: string[]) => arr.some((item) => normalizeToken(item) === v);
  if (attributeType === 'ingredient') {
    return inArr(prefs.allergies) || inArr(prefs.strictlyAvoided);
  }
  return false;
}

/**
 * Extracts bounded weighted observations for ONE active rating event.
 * - Direct tags replace generic star signals on the same attribute (no double-counting).
 * - Targeted negative tags suppress generic negative updates on unrelated attributes.
 * - Service-only feedback & value tags emit zero taste observations.
 */
export function extractObservations(event: RatingObservationEvent): AttributeObservation[] {
  const { rating, wouldOrderAgain, serviceOnlyIssue, tags, attributes } = event;
  const foodTags = tags.filter((t) => t !== 'service_issue');

  if (serviceOnlyIssue || (tags.includes('service_issue') && foodTags.length === 0)) {
    return [];
  }

  const obsMap = new Map<string, AttributeObservation>();
  const addDirect = (attributeType: string, attributeValue: string, signal: number, weight = DIRECT_TAG_WEIGHT) => {
    const cleanVal = normalizeToken(attributeValue);
    if (!cleanVal) return;
    obsMap.set(keyOf(attributeType, cleanVal), {
      attributeType,
      attributeValue: cleanVal,
      weight,
      signal: clamp(signal, -1, 1),
      isDirect: true,
    });
  };

  const addGeneric = (attributeType: string, attributeValue: string, signal: number, weight: number) => {
    const cleanVal = normalizeToken(attributeValue);
    if (!cleanVal || signal === 0) return;
    const k = keyOf(attributeType, cleanVal);
    // Direct tags always replace generic signals for the same attribute (no double-counting).
    if (obsMap.get(k)?.isDirect) return;
    obsMap.set(k, {
      attributeType,
      attributeValue: cleanVal,
      weight,
      signal: clamp(signal, -1, 1),
      isDirect: false,
    });
  };

  // Direct attribute feedback tags (weight = 1.0)
  for (const tag of foodTags) {
    switch (tag) {
      case 'too_fatty':
        addDirect('richness', 'high', -1.0);
        addDirect('flavor', 'fatty', -1.0);
        addDirect('flavor', 'rich', -0.9);
        break;
      case 'too_oily':
        addDirect('richness', 'high', -0.9);
        addDirect('flavor', 'oily', -1.0);
        break;
      case 'too_salty':
        addDirect('saltiness', 'high', -1.0);
        addDirect('flavor', 'salty', -0.9);
        break;
      case 'too_sweet':
        addDirect('sweetness', 'high', -1.0);
        addDirect('flavor', 'sweet', -0.9);
        break;
      case 'too_spicy':
        addDirect('spiciness', 'high', -1.0);
        addDirect('flavor', 'spicy', -0.9);
        break;
      case 'too_fishy':
        addDirect('flavor', 'fishy', -1.0);
        break;
      case 'too_bland':
        addDirect('flavor', 'mild', -0.9);
        addDirect('flavor', 'bland', -1.0);
        addDirect('flavor', 'savory', 0.4);
        break;
      case 'too_chewy':
        addDirect('texture', 'chewy', -1.0);
        break;
      case 'great_flavor':
        for (const f of attributes.flavors) addDirect('flavor', f, 1.0);
        if (attributes.cookingMethod) addDirect('cooking_method', attributes.cookingMethod, 0.8);
        break;
      case 'perfect_texture':
        for (const t of attributes.textures) addDirect('texture', t, 1.0);
        if (attributes.cookingMethod) addDirect('cooking_method', attributes.cookingMethod, 0.8);
        break;
      case 'would_order_again':
        if (attributes.protein) addDirect('protein', attributes.protein, 0.8);
        if (attributes.cookingMethod) addDirect('cooking_method', attributes.cookingMethod, 0.8);
        if (attributes.category) addDirect('category', attributes.category, 0.7);
        break;
      case 'too_expensive':
      case 'excellent_value':
        // Value signals are kept separate from taste preferences (v3 Section 11).
        break;
    }
  }

  if (wouldOrderAgain && !foodTags.includes('would_order_again')) {
    if (attributes.protein) addDirect('protein', attributes.protein, 0.7, 0.8);
    if (attributes.cookingMethod) addDirect('cooking_method', attributes.cookingMethod, 0.7, 0.8);
  }

  // Generic star signal: (stars - 3) / 2 in [-1, 1], weight = 0.25 (confirmed) or 0.10 (uncertain/inferred)
  const starSignal = (rating - 3) / 2;
  const hasTargetedNegative = foodTags.some((t) => TARGETED_NEGATIVE_TAGS.has(t));
  const onlyValueTags =
    foodTags.length > 0 && foodTags.every((t) => t === 'too_expensive' || t === 'excellent_value');

  // Suppress generic negative updates on unrelated attributes when targeted negative tags explain a low rating.
  const suppressGeneric = starSignal < 0 && hasTargetedNegative;
  const conf = attributes.extractionConfidence ?? 0.9;

  if (starSignal !== 0 && !onlyValueTags && !suppressGeneric) {
    const baseW = conf >= 0.65 ? GENERIC_WEIGHT : INFERRED_GENERIC_WEIGHT;
    if (attributes.protein) addGeneric('protein', attributes.protein, starSignal, baseW);
    if (attributes.category) addGeneric('category', attributes.category, starSignal, baseW);
    if (attributes.cookingMethod) addGeneric('cooking_method', attributes.cookingMethod, starSignal, baseW);
    if (attributes.cuisine) addGeneric('cuisine', attributes.cuisine, starSignal, baseW * 0.6);
  }

  return [...obsMap.values()];
}

/**
 * Pure, bounded, completely reversible v3 aggregation across ALL active ratings.
 * Formula: learned = clamp(sum(weight * signal) / (2 + sum(weight)), -1, 1)
 * Preserves explicit `user_override` rows untouched.
 */
export function rebuildLearnedPreferences(
  profileId: string,
  existingOverrides: LearnedPreference[],
  explicitPrefs: ExplicitPreferences | undefined,
  activeEvents: RatingObservationEvent[],
): LearnedPreference[] {
  const overrideMap = new Map<string, LearnedPreference>();
  for (const ov of existingOverrides) {
    if (ov.isOverridden || ov.source === 'user_override') {
      overrideMap.set(keyOf(ov.attributeType, ov.attributeValue), ov);
    }
  }

  interface Acc {
    attributeType: string;
    attributeValue: string;
    totalWeight: number;
    weightedSignalSum: number;
    absWeightedSum: number;
    evidenceCount: number;
    lastEvidenceAt: string | null;
  }

  const accMap = new Map<string, Acc>();
  const now = new Date().toISOString();

  for (const event of activeEvents) {
    const observations = extractObservations(event);
    for (const obs of observations) {
      if (isExplicitlyLocked(explicitPrefs, obs.attributeType, obs.attributeValue)) continue;
      const k = keyOf(obs.attributeType, obs.attributeValue);
      if (overrideMap.has(k)) continue;

      const prev = accMap.get(k);
      if (!prev) {
        accMap.set(k, {
          attributeType: obs.attributeType,
          attributeValue: obs.attributeValue,
          totalWeight: obs.weight,
          weightedSignalSum: obs.weight * obs.signal,
          absWeightedSum: obs.weight * Math.abs(obs.signal),
          evidenceCount: 1,
          lastEvidenceAt: event.createdAt ?? now,
        });
      } else {
        prev.totalWeight += obs.weight;
        prev.weightedSignalSum += obs.weight * obs.signal;
        prev.absWeightedSum += obs.weight * Math.abs(obs.signal);
        prev.evidenceCount += 1;
        if ((event.createdAt ?? now) > (prev.lastEvidenceAt ?? '')) {
          prev.lastEvidenceAt = event.createdAt ?? now;
        }
      }
    }
  }

  const learned: LearnedPreference[] = [];
  for (const acc of accMap.values()) {
    const weight = Math.round(clamp(acc.weightedSignalSum / (NEUTRAL_PRIOR + acc.totalWeight), -1, 1) * 1000) / 1000;
    const disagreement =
      acc.absWeightedSum > 0
        ? Math.round(clamp(1 - Math.abs(acc.weightedSignalSum) / acc.absWeightedSum, 0, 1) * 1000) / 1000
        : 0;
    const rawConf = (acc.totalWeight / (NEUTRAL_PRIOR + acc.totalWeight)) * (1 - 0.5 * disagreement);
    const confidence = Math.round(clamp(rawConf, 0, 0.98) * 100) / 100;

    learned.push({
      id: `${profileId}:${acc.attributeType}:${acc.attributeValue}`,
      profileId,
      attributeType: acc.attributeType,
      attributeValue: acc.attributeValue,
      weight,
      displayScore: Math.round(50 + 50 * weight),
      totalWeight: Math.round(acc.totalWeight * 1000) / 1000,
      weightedSignalSum: Math.round(acc.weightedSignalSum * 1000) / 1000,
      disagreement,
      confidence,
      evidenceCount: acc.evidenceCount,
      source: 'learned',
      isOverridden: false,
      algorithmVersion: LEARNING_ALGORITHM_VERSION,
      lastEvidenceAt: acc.lastEvidenceAt,
      updatedAt: now,
    });
  }

  return [...overrideMap.values(), ...learned];
}
