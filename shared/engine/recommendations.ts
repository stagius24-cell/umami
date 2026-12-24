import type {
  ConfidenceLevel,
  CurrencyCode,
  DimensionScores,
  Dish,
  ExplicitPreferences,
  FamilyRecommendationBundle,
  LearnedPreference,
  Profile,
  ProfileRestrictionResult,
  RankedDish,
  RecommendationMode,
  RecommendationResponse,
  ResearchBundle,
  ScoringWeights,
  SourceQualityWeights,
} from '../types/domain';
import { normalizeToken } from '../data/allergens';
import { convertCurrency, formatCurrency } from '../data/currency';
import { normalizeDishAttributes, resolveCanonicalDish } from './normalization';
import { evaluateRestrictions } from './restrictions';
import {
  DEFAULT_SOURCE_QUALITY_WEIGHTS,
  matchesDishName,
  scoreDishReviewEvidence,
} from './evidence';

export const DEFAULT_WEIGHTS: ScoringWeights = {
  taste: 0.5,
  reviews: 0.25,
  popularity: 0.15,
  value: 0.1,
};

/** Exact v3 Section 9 mode weight presets */
export const MODE_WEIGHT_PRESETS: Record<RecommendationMode, ScoringWeights> = {
  best_match: { taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 },
  most_popular: { taste: 0.15, reviews: 0.35, popularity: 0.45, value: 0.05 },
  eat_like_local: { taste: 0.2, reviews: 0.3, popularity: 0.4, value: 0.1 },
  best_value: { taste: 0.25, reviews: 0.2, popularity: 0.1, value: 0.45 },
  try_something_new: { taste: 0.3, reviews: 0.25, popularity: 0.35, value: 0.1 },
  family_match: { taste: 0.45, reviews: 0.25, popularity: 0.15, value: 0.15 },
  light_meal: { taste: 0.5, reviews: 0.2, popularity: 0.15, value: 0.15 },
  quick_meal: { taste: 0.5, reviews: 0.2, popularity: 0.15, value: 0.15 },
};

const DISCOVERY_BASELINE_THRESHOLD = 60;
const DISCOVERY_MAX_NOVELTY_BOOST = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveModeWeights(base: ScoringWeights, mode: RecommendationMode): ScoringWeights {
  if (mode === 'best_match') {
    return base;
  }
  return MODE_WEIGHT_PRESETS[mode];
}

function isExplicitlySet(
  prefs: ExplicitPreferences,
  attrType: string,
  attrValue: string,
): boolean {
  const v = normalizeToken(attrValue);
  const has = (arr: string[]) => arr.some((item) => normalizeToken(item) === v);
  switch (attrType) {
    case 'cuisine':
      return has(prefs.favoriteCuisines);
    case 'protein':
      return has(prefs.preferredProteins);
    case 'cooking_method':
      return has(prefs.preferredCookingMethods);
    case 'flavor':
      return has(prefs.flavorPreferences);
    case 'texture':
      return has(prefs.texturePreferences);
    case 'ingredient':
      return has(prefs.dislikedIngredients) || has(prefs.strictlyAvoided) || has(prefs.allergies);
    default:
      return false;
  }
}

function scoreTasteForProfile(
  dish: Dish,
  prefs: ExplicitPreferences | undefined,
  learned: LearnedPreference[],
  mode: RecommendationMode,
  cuisine: string,
  ratedCanonicalKeys: Set<string>,
): { score: number; reasons: string[]; tasteConfidence: number } {
  if (!prefs && learned.length === 0) {
    return { score: 50, reasons: ['Neutral baseline (no profile preferences yet)'], tasteConfidence: 0.15 };
  }

  const attrs = dish.normalizedAttributes ?? normalizeDishAttributes(dish, cuisine);
  let score = 50;
  let hasDisliked = false;
  const reasons: string[] = [];
  const fullText = normalizeToken(
    [
      dish.originalName,
      dish.translatedName,
      dish.translatedDescription ?? '',
      ...dish.confirmedIngredients,
      ...dish.inferredIngredients,
      ...dish.flavorAttributes,
      ...dish.textureAttributes,
    ].join(' '),
  );

  let explicitSignalCount = 0;

  if (prefs) {
    explicitSignalCount =
      prefs.favoriteCuisines.length +
      prefs.favoriteDishes.length +
      prefs.preferredProteins.length +
      prefs.preferredVegetables.length +
      prefs.preferredCookingMethods.length +
      prefs.flavorPreferences.length +
      prefs.texturePreferences.length +
      prefs.dislikedIngredients.length;

    if (prefs.favoriteCuisines.some((c) => normalizeToken(cuisine).includes(normalizeToken(c)) || normalizeToken(c).includes(normalizeToken(cuisine)))) {
      score += 12;
      reasons.push(`Matches favorite cuisine (${cuisine})`);
    }

    for (const favDish of prefs.favoriteDishes) {
      if (fullText.includes(normalizeToken(favDish))) {
        score += 16;
        reasons.push(`Matches favorite dish (${favDish})`);
        break;
      }
    }

    if (
      attrs.protein &&
      prefs.preferredProteins.some((p) => normalizeToken(p) === attrs.protein || attrs.protein?.includes(normalizeToken(p)))
    ) {
      score += 15;
      reasons.push(`Preferred protein: ${attrs.protein}`);
    }

    for (const veg of prefs.preferredVegetables) {
      if (fullText.includes(normalizeToken(veg))) {
        score += 8;
        reasons.push(`Includes preferred vegetable (${veg})`);
        break;
      }
    }

    if (
      attrs.cookingMethod &&
      prefs.preferredCookingMethods.some((m) => normalizeToken(m) === attrs.cookingMethod || normalizeToken(m).includes(attrs.cookingMethod ?? ''))
    ) {
      score += 12;
      reasons.push(`Preferred cooking style: ${attrs.cookingMethod}`);
    }

    const matchedFlavors = attrs.flavors.filter((f) =>
      prefs.flavorPreferences.some((pf) => normalizeToken(pf) === f),
    );
    if (matchedFlavors.length > 0) {
      score += Math.min(18, matchedFlavors.length * 8);
      reasons.push(`Flavor match: ${matchedFlavors.slice(0, 3).join(', ')}`);
    }

    const matchedTextures = attrs.textures.filter((t) =>
      prefs.texturePreferences.some((pt) => normalizeToken(pt) === t),
    );
    if (matchedTextures.length > 0) {
      score += Math.min(16, matchedTextures.length * 8);
      reasons.push(`Texture match: ${matchedTextures.slice(0, 2).join(', ')}`);
    }

    for (const disliked of prefs.dislikedIngredients) {
      if (fullText.includes(normalizeToken(disliked))) {
        score -= 22;
        hasDisliked = true;
        reasons.push(`Contains disliked ingredient (${disliked})`);
      }
    }

    if (attrs.spiceLevel === 'high') {
      if (prefs.spiceTolerance >= 4) {
        score += 10;
        reasons.push('Matches your spice tolerance');
      } else if (prefs.spiceTolerance <= 1) {
        score -= 22;
        hasDisliked = true;
        reasons.push('Likely too spicy for your tolerance');
      } else if (prefs.spiceTolerance === 2) {
        score -= 10;
      }
    }

    if (attrs.sweetnessLevel === 'high') {
      if (prefs.sweetnessTolerance <= 1) {
        score -= 16;
        hasDisliked = true;
        reasons.push('Sweeter than your preference');
      } else if (prefs.sweetnessTolerance >= 4) {
        score += 6;
      }
    }

    if (attrs.richnessLevel === 'high') {
      if (prefs.richnessTolerance <= 1) {
        score -= 20;
        hasDisliked = true;
        reasons.push('Richer/fattier than your preference');
      } else if (prefs.richnessTolerance === 2) {
        score -= 10;
        reasons.push('Slightly rich for your profile');
      } else if (prefs.richnessTolerance >= 4) {
        score += 6;
      }
    } else if (attrs.richnessLevel === 'low' && prefs.richnessTolerance <= 2) {
      score += 8;
      reasons.push('Lighter profile fits your taste');
    }

    if (attrs.saltinessLevel === 'high' && prefs.saltinessTolerance <= 1) {
      score -= 16;
      hasDisliked = true;
      reasons.push('Saltier than your preference');
    }
  }

  // Learned adaptive preference adjustments — explicit preferences always win!
  let learnedEvidenceSum = 0;
  for (const lp of learned) {
    learnedEvidenceSum += lp.totalWeight;
    if (Math.abs(lp.weight) < 0.02) continue;
    if (prefs && !lp.isOverridden && isExplicitlySet(prefs, lp.attributeType, lp.attributeValue)) {
      continue;
    }
    const v = normalizeToken(lp.attributeValue);
    let matches = false;
    if (lp.attributeType === 'richness' && attrs.richnessLevel === v) matches = true;
    else if (lp.attributeType === 'sweetness' && attrs.sweetnessLevel === v) matches = true;
    else if (lp.attributeType === 'saltiness' && attrs.saltinessLevel === v) matches = true;
    else if (lp.attributeType === 'spiciness' && attrs.spiceLevel === v) matches = true;
    else if (lp.attributeType === 'protein' && attrs.protein === v) matches = true;
    else if (lp.attributeType === 'cooking_method' && attrs.cookingMethod === v) matches = true;
    else if (lp.attributeType === 'category' && attrs.category === v) matches = true;
    else if (lp.attributeType === 'cuisine' && attrs.cuisine === v) matches = true;
    else if (lp.attributeType === 'flavor' && attrs.flavors.includes(v)) matches = true;
    else if (lp.attributeType === 'texture' && attrs.textures.includes(v)) matches = true;
    else if (lp.attributeType === 'ingredient' && attrs.ingredients.some((i) => i.includes(v))) matches = true;

    if (matches) {
      // Bounded signed weight in [-1, 1] scaled smoothly onto taste points
      const impact = Math.round(lp.weight * 32);
      if (impact !== 0) {
        score += impact;
        const label = lp.source === 'user_override' ? 'your override' : 'past ratings';
        reasons.push(
          impact > 0
            ? `Boosted by ${label} (${lp.attributeType}: ${lp.attributeValue})`
            : `Lowered by ${label} (${lp.attributeType}: ${lp.attributeValue})`,
        );
      }
    }
  }

  // Light / Quick mode penalties
  if (mode === 'light_meal') {
    if (attrs.richnessLevel === 'low' || ['steamed', 'raw', 'grilled'].includes(attrs.cookingMethod ?? '')) {
      score += 12;
      reasons.push('Fits Light Meal mode');
    }
    if (attrs.richnessLevel === 'high' || attrs.cookingMethod === 'fried') {
      score -= 18;
      reasons.push('Heavier/fried dish penalized in Light Meal mode');
    }
  } else if (mode === 'quick_meal') {
    if (['ramen', 'noodles', 'rice', 'sushi_sashimi', 'small_plates'].includes(attrs.category ?? '')) {
      score += 12;
      reasons.push('Quick-serve dish category');
    } else if (attrs.cookingMethod === 'braised') {
      score -= 10;
    }
  }

  const clampedBase = clamp(Math.round(score), 0, 100);

  // v3 Discovery mode rule: add at most +10 points ONLY for unfamiliar dishes meeting baseline >= 60,
  // cap at 100, and NEVER reward disliked attributes.
  let finalTaste = clampedBase;
  const canonicalKey =
    dish.canonicalDishKey ?? resolveCanonicalDish(dish.originalName, dish.translatedName).canonicalDishKey;
  const isUnfamiliar = !canonicalKey || !ratedCanonicalKeys.has(canonicalKey);
  if (
    mode === 'try_something_new' &&
    isUnfamiliar &&
    !hasDisliked &&
    clampedBase >= DISCOVERY_BASELINE_THRESHOLD
  ) {
    finalTaste = Math.min(100, clampedBase + DISCOVERY_MAX_NOVELTY_BOOST);
    reasons.push(`Discovery boost (+${finalTaste - clampedBase}) for unfamiliar high-compatibility dish`);
  }

  const totalSignal = explicitSignalCount * 0.4 + learnedEvidenceSum;
  const tasteConfidence = Math.round(clamp(totalSignal / (3 + totalSignal), 0.1, 0.98) * 100) / 100;

  return { score: finalTaste, reasons, tasteConfidence };
}

function scorePopularity(
  dish: Dish,
  research: ResearchBundle | null,
  mode: RecommendationMode,
): { score: number | null; isSignature: boolean; isLocalSpecialty: boolean } {
  if (!research || !research.verifiedBranch) {
    return { score: null, isSignature: false, isLocalSpecialty: false };
  }
  const officialClaimed = research.claims.some(
    (c) => (c.isOfficialClaim || c.sourceType === 'official_claim') && c.isExactDishMatch && matchesDishName(dish, c.dishName),
  );
  const isSignature = officialClaimed || research.signatureDishes.some((s) => matchesDishName(dish, s));
  const isRecommended = research.recommendedDishes.some((r) => matchesDishName(dish, r));
  const isLocalSpecialty = research.localSpecialties.some((l) => matchesDishName(dish, l));
  const isSpecialty = research.specialties.some((s) => matchesDishName(dish, s));

  if (!isSignature && !isRecommended && !isLocalSpecialty && !isSpecialty) {
    return { score: null, isSignature: false, isLocalSpecialty: false };
  }

  let score = 50;
  if (isSignature) score = 92;
  else if (isLocalSpecialty) score = mode === 'eat_like_local' ? 96 : 86;
  else if (isRecommended) score = 82;
  else if (isSpecialty) score = 76;

  return { score, isSignature, isLocalSpecialty };
}

/**
 * v3 Section 9 rule: Value requires credible price + comparative basis (budget range,
 * portion info, or research value observation). Price alone is NOT proof of value.
 */
function scoreValue(
  dish: Dish,
  prefs: ExplicitPreferences | undefined,
  research: ResearchBundle | null,
  displayCurrency: CurrencyCode,
): number | null {
  if (dish.price === null || dish.price === undefined) return null;

  const hasBudgetBasis = prefs !== undefined && (prefs.budgetMax !== null || prefs.budgetMin !== null);
  const hasPortionOrValueNote =
    Boolean(dish.portionInfo && dish.portionInfo.trim().length > 0) ||
    Boolean(research?.valueObservations && research.valueObservations.trim().length > 0);

  if (!hasBudgetBasis && !hasPortionOrValueNote) {
    return null;
  }

  const targetCurrency = prefs?.budgetCurrency ?? displayCurrency;
  const priceInTarget = convertCurrency(dish.price, dish.currency, targetCurrency);
  const maxBudget = prefs?.budgetMax ?? convertCurrency(2000, 'JPY', targetCurrency);
  const minBudget = prefs?.budgetMin ?? 0;

  if (maxBudget <= 0) return null;
  let score: number;
  if (priceInTarget <= minBudget) score = 88;
  else if (priceInTarget <= maxBudget) {
    const ratio = (priceInTarget - minBudget) / Math.max(1, maxBudget - minBudget);
    score = Math.round(92 - ratio * 24);
  } else {
    const overRatio = (priceInTarget - maxBudget) / maxBudget;
    score = clamp(Math.round(62 - overRatio * 45), 15, 62);
  }

  if (dish.portionInfo && /share|large|2 servings|platter/i.test(dish.portionInfo)) {
    score = Math.min(100, score + 6);
  }
  return score;
}

function combineDimensions(
  dims: DimensionScores,
  modeWeights: ScoringWeights,
): {
  overallScore: number | null;
  effectiveWeights: ScoringWeights;
  availableWeightSum: number;
  totalConfiguredWeight: number;
  unranked: boolean;
  zeroWeight: boolean;
} {
  const entries: Array<[keyof DimensionScores, number]> = [
    ['taste', dims.taste],
    ...(dims.reviews !== null ? ([['reviews', dims.reviews]] as Array<[keyof DimensionScores, number]>) : []),
    ...(dims.popularity !== null ? ([['popularity', dims.popularity]] as Array<[keyof DimensionScores, number]>) : []),
    ...(dims.value !== null ? ([['value', dims.value]] as Array<[keyof DimensionScores, number]>) : []),
  ];

  const totalConfiguredWeight =
    modeWeights.taste + modeWeights.reviews + modeWeights.popularity + modeWeights.value;

  if (entries.length === 0) {
    return {
      overallScore: null,
      effectiveWeights: { taste: 0, reviews: 0, popularity: 0, value: 0 },
      availableWeightSum: 0,
      totalConfiguredWeight,
      unranked: true,
      zeroWeight: false,
    };
  }

  const weightSum = entries.reduce((acc, [key]) => acc + modeWeights[key], 0);
  if (weightSum <= 0) {
    return {
      overallScore: null,
      effectiveWeights: { taste: 0, reviews: 0, popularity: 0, value: 0 },
      availableWeightSum: 0,
      totalConfiguredWeight,
      unranked: true,
      zeroWeight: true,
    };
  }

  const eff: ScoringWeights = { taste: 0, reviews: 0, popularity: 0, value: 0 };
  let total = 0;

  for (const [key, val] of entries) {
    const normalized = modeWeights[key] / weightSum;
    eff[key] = Math.round(normalized * 100) / 100;
    total += val * normalized;
  }

  return {
    overallScore: clamp(Math.round(total), 0, 100),
    effectiveWeights: eff,
    availableWeightSum: weightSum,
    totalConfiguredWeight,
    unranked: false,
    zeroWeight: false,
  };
}

function computeEvidenceConfidence(
  dish: Dish,
  availableWeightRatio: number,
  sourceQualityFactor: number,
): { confidence: number; level: ConfidenceLevel } {
  const raw =
    availableWeightRatio * 0.55 +
    dish.extractionConfidence * 0.25 +
    sourceQualityFactor * 0.2;
  const confidence = Math.round(clamp(raw, 0.1, 0.98) * 100) / 100;
  const level: ConfidenceLevel = confidence >= 0.72 ? 'high' : confidence >= 0.45 ? 'medium' : 'low';
  return { confidence, level };
}

function isDishChildFriendly(dish: Dish, childResults: ProfileRestrictionResult[]): boolean {
  if (childResults.some((r) => r.status === 'blocked')) return false;
  const text = normalizeToken(`${dish.originalName} ${dish.translatedName} ${dish.portionInfo ?? ''} ${dish.flavorAttributes.join(' ')}`);
  if (text.includes('spicy') || text.includes('sichuan') || text.includes('chili') || text.includes('raw') || text.includes('sashimi') || text.includes('alcohol') || text.includes('ピリ辛')) {
    return false;
  }
  return (
    text.includes('mild') ||
    text.includes('kid') ||
    text.includes('お子様') ||
    text.includes('omelette') ||
    text.includes('rice ball') ||
    text.includes('salmon') ||
    text.includes('edamame') ||
    text.includes('sweet') ||
    text.includes('tender')
  );
}

export interface RankDishesInput {
  dishes: Dish[];
  profiles: Profile[];
  explicitMap: Record<string, ExplicitPreferences>;
  learnedMap: Record<string, LearnedPreference[]>;
  research: ResearchBundle | null;
  mode: RecommendationMode;
  weights?: ScoringWeights;
  sourceQualityWeights?: SourceQualityWeights;
  ratedCanonicalKeys?: string[];
  displayCurrency: CurrencyCode;
  cuisine?: string;
  provisional?: boolean;
}

export function rankDishes(input: RankDishesInput): RecommendationResponse {
  const {
    dishes,
    profiles,
    explicitMap,
    learnedMap,
    research,
    mode,
    displayCurrency,
    cuisine = 'japanese',
    sourceQualityWeights = DEFAULT_SOURCE_QUALITY_WEIGHTS,
    provisional = research === null,
  } = input;

  const baseWeights = input.weights ?? DEFAULT_WEIGHTS;
  const modeWeights = resolveModeWeights(baseWeights, mode);
  const childProfiles = profiles.filter((p) => p.role === 'child');
  const ratedKeys = new Set(input.ratedCanonicalKeys ?? []);
  const isFamily = mode === 'family_match' || profiles.length > 1;

  let anyZeroWeight = false;

  const rankedDishes: RankedDish[] = dishes.map((dish) => {
    const perProfileRestrictions = profiles.map((p) =>
      evaluateRestrictions(dish, p, explicitMap[p.id]),
    );

    const anyBlocked = perProfileRestrictions.some((r) => r.status === 'blocked');
    const anyWarning = perProfileRestrictions.some((r) => r.status === 'warning');
    const restrictionStatus = anyBlocked ? 'blocked' : anyWarning ? 'warning' : 'no_detected_conflict';

    const restrictionReasons = perProfileRestrictions.flatMap((r) =>
      r.reasons.map((reason) => (profiles.length > 1 ? `${r.profileName}: ${reason}` : reason)),
    );
    const restrictionWarnings = perProfileRestrictions.flatMap((r) =>
      r.warnings.map((warn) => (profiles.length > 1 ? `${r.profileName}: ${warn}` : warn)),
    );

    const profileTasteResults = profiles.map((p) =>
      scoreTasteForProfile(dish, explicitMap[p.id], learnedMap[p.id] ?? [], mode, cuisine, ratedKeys),
    );

    // v3 Section 9: Family mode uses the MINIMUM individual taste score (never averaged away).
    const combinedTasteScore = isFamily
      ? Math.min(...profileTasteResults.map((r) => r.score))
      : Math.round(
          profileTasteResults.reduce((acc, r) => acc + r.score, 0) / Math.max(1, profileTasteResults.length),
        );
    const combinedTasteConfidence = Math.min(...profileTasteResults.map((r) => r.tasteConfidence));

    const evidence = scoreDishReviewEvidence(
      dish,
      research?.claims ?? [],
      Boolean(research?.verifiedBranch),
      sourceQualityWeights,
    );
    const pop = scorePopularity(dish, research, mode);
    const primaryPrefs = explicitMap[profiles[0]?.id];
    const valueScore = scoreValue(dish, primaryPrefs, research, displayCurrency);

    const dimensions: DimensionScores = {
      taste: combinedTasteScore,
      reviews: evidence.score,
      popularity: pop.score,
      value: valueScore,
    };

    const combined = combineDimensions(dimensions, modeWeights);
    if (combined.zeroWeight) anyZeroWeight = true;

    const availableWeightRatio =
      combined.totalConfiguredWeight > 0
        ? combined.availableWeightSum / combined.totalConfiguredWeight
        : 0;
    const evConf = computeEvidenceConfidence(dish, availableWeightRatio, evidence.sourceQualityFactor);

    const overallScore = anyBlocked ? 0 : combined.overallScore;

    const detailedReasons = [
      ...new Set([
        ...profileTasteResults.flatMap((r) => r.reasons),
        ...(pop.isSignature ? ['Verified signature dish'] : []),
        ...(pop.isLocalSpecialty ? ['Regional / local specialty'] : []),
        ...(evidence.supporting.length > 0 ? [`Supporting independent sources: ${evidence.supporting.length}`] : []),
        ...(evidence.conflicting.length > 0 ? [`Conflicting independent sources: ${evidence.conflicting.length}`] : []),
      ]),
    ].slice(0, 6);

    const shortReason = anyBlocked
      ? restrictionReasons[0] ?? 'Blocked by strict dietary restriction'
      : detailedReasons[0] ??
        (pop.isSignature
          ? 'House signature specialty'
          : anyWarning
            ? 'Check ingredient warning before ordering'
            : 'Balanced heuristic match');

    const childRes = perProfileRestrictions.filter((r) =>
      childProfiles.some((cp) => cp.id === r.profileId),
    );

    const convertedAmount =
      dish.price !== null ? convertCurrency(dish.price, dish.currency, displayCurrency) : null;

    return {
      dish,
      overallScore,
      personalTasteScore: combinedTasteScore,
      dishReviewScore: evidence.score,
      evidenceConfidence: evConf.confidence,
      evidenceConfidenceLevel: evConf.level,
      tasteConfidence: combinedTasteConfidence,
      unranked: combined.unranked && !anyBlocked,
      dimensions,
      effectiveWeights: combined.effectiveWeights,
      shortReason,
      detailedReasons,
      isSignature: pop.isSignature,
      isLocalSpecialty: pop.isLocalSpecialty,
      supportingClaims: evidence.supporting,
      conflictingClaims: evidence.conflicting,
      sourceLinks: research?.sources.slice(0, 4) ?? [],
      restrictionStatus,
      restrictionReasons,
      restrictionWarnings,
      perProfileRestrictions,
      convertedPrice:
        convertedAmount !== null && dish.currency.toUpperCase() !== displayCurrency
          ? {
              amount: convertedAmount,
              currency: displayCurrency,
              formatted: formatCurrency(convertedAmount, displayCurrency),
            }
          : null,
      localPriceFormatted:
        dish.price !== null ? formatCurrency(dish.price, dish.currency) : 'Price unavailable',
      isChildFriendly: isDishChildFriendly(dish, childRes),
    };
  });

  // Exact v3 Section 9 tie-breaker order:
  // (non-blocked first), overallScore desc, (1) taste compatibility desc,
  // (2) evidenceConfidence desc, (3) lower known price asc, (4) stable dish.id asc.
  rankedDishes.sort((a, b) => {
    if (a.restrictionStatus === 'blocked' && b.restrictionStatus !== 'blocked') return 1;
    if (b.restrictionStatus === 'blocked' && a.restrictionStatus !== 'blocked') return -1;

    const aScore = a.overallScore ?? -1;
    const bScore = b.overallScore ?? -1;
    if (bScore !== aScore) return bScore - aScore;

    if (b.personalTasteScore !== a.personalTasteScore) {
      return b.personalTasteScore - a.personalTasteScore;
    }

    if (b.evidenceConfidence !== a.evidenceConfidence) {
      return b.evidenceConfidence - a.evidenceConfidence;
    }

    const aPrice = a.dish.price ?? Number.POSITIVE_INFINITY;
    const bPrice = b.dish.price ?? Number.POSITIVE_INFINITY;
    if (aPrice !== bPrice) return aPrice - bPrice;

    return a.dish.id.localeCompare(b.dish.id);
  });

  const allUnranked = rankedDishes.length > 0 && rankedDishes.every((d) => d.unranked || d.restrictionStatus === 'blocked');

  const topRecommendations = rankedDishes
    .filter((d) => d.restrictionStatus !== 'blocked' && !d.unranked)
    .slice(0, 3);

  let familyBundle: FamilyRecommendationBundle | undefined;
  if (isFamily) {
    const perProfileTopPicks = profiles.map((p) => {
      const solo = rankDishes({
        dishes,
        profiles: [p],
        explicitMap,
        learnedMap,
        research,
        mode: 'best_match',
        weights: baseWeights,
        sourceQualityWeights,
        ratedCanonicalKeys: input.ratedCanonicalKeys,
        displayCurrency,
        cuisine,
        provisional,
      });
      return {
        profileId: p.id,
        profileName: p.name,
        role: p.role,
        topDishes: solo.topRecommendations,
      };
    });

    const sharedNoConflictDishes = rankedDishes.filter(
      (d) =>
        d.restrictionStatus !== 'blocked' &&
        d.perProfileRestrictions.every((r) => r.status !== 'blocked'),
    );

    const childFriendlyDishes = sharedNoConflictDishes.filter((d) => d.isChildFriendly);
    const suggestedCombo: RankedDish[] = [];
    for (const d of sharedNoConflictDishes) {
      if (suggestedCombo.length >= Math.min(4, Math.max(2, profiles.length + 1))) break;
      suggestedCombo.push(d);
    }

    const priced = suggestedCombo.filter((d) => d.dish.price !== null);
    const localCurrency = dishes[0]?.currency ?? 'JPY';
    const estimatedTotalLocal =
      priced.length > 0 ? priced.reduce((acc, d) => acc + (d.dish.price ?? 0), 0) : null;
    const totalDispAmount =
      estimatedTotalLocal !== null
        ? convertCurrency(estimatedTotalLocal, localCurrency, displayCurrency)
        : null;

    const allergenNotes = [
      ...new Set(
        profiles
          .filter(
            (p) =>
              (explicitMap[p.id]?.allergies.length ?? 0) > 0 ||
              (explicitMap[p.id]?.strictlyAvoided.length ?? 0) > 0,
          )
          .map(
            (p) =>
              `${p.name}: strict checks for ${[
                ...(explicitMap[p.id]?.allergies ?? []),
                ...(explicitMap[p.id]?.strictlyAvoided ?? []),
              ].join(', ')}`,
          ),
      ),
    ];

    familyBundle = {
      perProfileTopPicks,
      sharedNoConflictDishes: sharedNoConflictDishes.slice(0, 5),
      childFriendlyDishes: childFriendlyDishes.slice(0, 3),
      suggestedCombo,
      estimatedTotalLocal,
      localCurrency,
      estimatedTotalDisplay:
        totalDispAmount !== null
          ? {
              amount: totalDispAmount,
              currency: displayCurrency,
              formatted: formatCurrency(totalDispAmount, displayCurrency),
            }
          : null,
      allergenNotes,
    };
  }

  return {
    mode,
    weights: modeWeights,
    provisional,
    unranked: allUnranked,
    zeroWeightWarning: anyZeroWeight
      ? 'All weights for available dimensions are zero. Restore at least one non-zero weight in My Taste to rank dishes.'
      : undefined,
    rankedDishes,
    topRecommendations,
    familyBundle,
    hasResearchEvidence: research !== null && research.verifiedBranch && research.researchConfidence !== 'insufficient',
    researchConfidence: research?.researchConfidence ?? null,
    disclaimer:
      'Scores are deterministic heuristic rankings — not probabilities. Never rely on AI inference alone for allergy safety; always confirm directly with restaurant staff.',
  };
}
