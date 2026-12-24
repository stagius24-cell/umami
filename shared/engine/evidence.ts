import type {
  Dish,
  ResearchClaim,
  SourceQualityWeights,
} from '../types/domain';
import { normalizeToken } from '../data/allergens';

/** Initial configurable heuristic quality weights (v3 Section 8). */
export const DEFAULT_SOURCE_QUALITY_WEIGHTS: SourceQualityWeights = {
  detailed_independent_review: 1.0,
  independent_publication: 0.9,
  detailed_travel_blog: 0.7,
  vague_mention: 0.3,
  // Official menu/restaurant claims inform signature status ONLY, never customer sentiment.
  official_claim: 0.0,
};

const NEUTRAL_PRIOR_OBSERVATIONS = 2;
const NEUTRAL_BASELINE = 50;

export function matchesDishName(dish: Dish, candidate: string): boolean {
  const c = normalizeToken(candidate);
  if (!c) return false;
  const orig = normalizeToken(dish.originalName);
  const trans = normalizeToken(dish.translatedName);
  if (orig === c || trans === c) return true;
  if (orig.includes(c) || (orig.length >= 2 && c.includes(orig))) return true;
  if (trans.includes(c) || (trans.length >= 4 && c.includes(trans))) return true;
  return dish.aliases.some((alias) => {
    const a = normalizeToken(alias);
    return a.length >= 2 && (a === c || c.includes(a) || a.includes(c));
  });
}

function canonicalSourceKey(claim: ResearchClaim): string {
  const dishNorm = normalizeToken(claim.dishName);
  if (claim.sourceUrl) {
    try {
      const u = new URL(claim.sourceUrl);
      u.hash = '';
      u.search = '';
      return `${dishNorm}::url::${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
    } catch {
      // fall through to summary signature
    }
  }
  const sourceSig = normalizeToken(claim.sourceTitle ?? claim.summary.slice(0, 60));
  return `${dishNorm}::${claim.sourceType}::${sourceSig}`;
}

/**
 * Deduplicates syndicated or repeated claims so we count independent sources,
 * not raw search result hits. Keeps the highest-quality claim per source key.
 */
export function deduplicateClaims(
  claims: ResearchClaim[],
  weights: SourceQualityWeights = DEFAULT_SOURCE_QUALITY_WEIGHTS,
): ResearchClaim[] {
  const bestByKey = new Map<string, ResearchClaim>();
  for (const claim of claims) {
    const key = canonicalSourceKey(claim);
    const existing = bestByKey.get(key);
    if (!existing || weights[claim.sourceType] > weights[existing.sourceType]) {
      bestByKey.set(key, claim);
    }
  }
  return [...bestByKey.values()];
}

export interface DishEvidenceResult {
  /** Quality-weighted mean shrunk toward neutral 50 with 2 neutral observations; null if unavailable */
  score: number | null;
  /** Aggregate independent source quality weight (used for evidenceConfidence) */
  totalQualityWeight: number;
  /** Normalized source quality score in [0, 1] */
  sourceQualityFactor: number;
  independentClaimCount: number;
  supporting: ResearchClaim[];
  conflicting: ResearchClaim[];
  officialClaims: ResearchClaim[];
}

export function scoreDishReviewEvidence(
  dish: Dish,
  rawClaims: ResearchClaim[],
  branchVerified: boolean,
  weights: SourceQualityWeights = DEFAULT_SOURCE_QUALITY_WEIGHTS,
): DishEvidenceResult {
  const empty: DishEvidenceResult = {
    score: null,
    totalQualityWeight: 0,
    sourceQualityFactor: 0,
    independentClaimCount: 0,
    supporting: [],
    conflicting: [],
    officialClaims: [],
  };

  if (!branchVerified || rawClaims.length === 0) return empty;

  const deduped = deduplicateClaims(rawClaims, weights);
  const matching = deduped.filter(
    (c) =>
      c.branchConfirmed &&
      c.isExactDishMatch &&
      matchesDishName(dish, c.dishName),
  );

  if (matching.length === 0) return empty;

  const officialClaims = matching.filter((c) => c.isOfficialClaim || c.sourceType === 'official_claim');
  const independent = matching.filter(
    (c) => !c.isOfficialClaim && c.sourceType !== 'official_claim' && weights[c.sourceType] > 0,
  );

  if (independent.length === 0) {
    return {
      ...empty,
      officialClaims,
    };
  }

  let weightedSentiment = 0;
  let totalWeight = 0;

  for (const c of independent) {
    const q = weights[c.sourceType];
    const s = Math.max(0, Math.min(100, c.sentiment));
    weightedSentiment += q * s;
    totalWeight += q;
  }

  // Shrink toward neutral 50 using two equivalent neutral observations (v3 Section 8)
  const shrunk =
    (weightedSentiment + NEUTRAL_PRIOR_OBSERVATIONS * NEUTRAL_BASELINE) /
    (totalWeight + NEUTRAL_PRIOR_OBSERVATIONS);

  const supporting = independent.filter((c) => c.sentiment >= 60);
  const conflicting = independent.filter((c) => c.sentiment <= 45);
  const sourceQualityFactor = Math.min(1, totalWeight / (totalWeight + 1.5));

  return {
    score: Math.round(Math.max(0, Math.min(100, shrunk))),
    totalQualityWeight: Math.round(totalWeight * 100) / 100,
    sourceQualityFactor: Math.round(sourceQualityFactor * 100) / 100,
    independentClaimCount: independent.length,
    supporting,
    conflicting,
    officialClaims,
  };
}
