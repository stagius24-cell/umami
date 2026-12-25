import type { DiscoveryMode } from '../types/domain';
import { normalizeToken } from '../data/allergens';

export type WalkingClusterId =
  | 'under_5_min'
  | 'walk_5_15_min'
  | 'over_15_min'
  | 'distance_unknown';

export interface DiscoveryPlaceInput {
  googlePlaceId: string;
  name: string;
  formattedAddress: string | null;
  shortAddress: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  primaryCuisine: string | null;
  priceLevel: string | null;
  rating: number | null;
  userRatingCount: number | null;
  openNow: boolean | null;
  googleMapsUri: string | null;
  websiteUri: string | null;
  goodForChildren: boolean | null;
}

export interface DiscoveryScoringContext {
  favoriteCuisines: string[];
  favoriteDishes?: string[];
  positiveLearnedTerms?: string[];
  mode: DiscoveryMode;
  refLat?: number;
  refLng?: number;
  queryHint?: string;
  visitedPlaceIds?: Set<string>;
  visitedRestaurantNames?: Set<string>;
}

export interface ScoredDiscoveryPlace extends DiscoveryPlaceInput {
  distanceMeters: number | null;
  walkingMinutes: number | null;
  walkingCluster: WalkingClusterId;
  compatibilityScore: number;
  compatibilityReason: string;
  isUnvisited?: boolean;
}

interface RegionalSpecialtyRule {
  country: string;
  regions: string[];
  terms: string[];
  label: string;
}

const REGIONAL_SPECIALTY_RULES: RegionalSpecialtyRule[] = [
  {
    country: 'JP',
    regions: ['tokyo', '東京', 'shinjuku', 'shibuya', 'ginza', 'asakusa', 'ueno'],
    terms: ['monja', 'soba', 'edo', 'sushi', 'tempura', 'ramen', 'izakaya', 'yakitori', 'unagi', 'tonkatsu', 'chanko'],
    label: 'Tokyo regional specialty',
  },
  {
    country: 'JP',
    regions: ['osaka', '大阪', 'namba', 'umeda', 'dotonbori'],
    terms: ['takoyaki', 'okonomiyaki', 'kushikatsu', 'udon', 'kitsune', 'horumon', 'teppanyaki'],
    label: 'Osaka regional specialty',
  },
  {
    country: 'JP',
    regions: ['kyoto', '京都', 'gion', 'arashiyama'],
    terms: ['kaiseki', 'obanzai', 'tofu', 'yudofu', 'matcha', 'soba', 'yuba', 'kamo'],
    label: 'Kyoto regional specialty',
  },
  {
    country: 'JP',
    regions: ['sapporo', 'hokkaido', '札幌', '北海道'],
    terms: ['miso ramen', 'soup curry', 'jingisukan', 'seafood', 'uni', 'crab', 'kani', 'kaisendon', 'lamb'],
    label: 'Hokkaido regional specialty',
  },
  {
    country: 'JP',
    regions: ['fukuoka', 'hakata', '福岡', '博多'],
    terms: ['tonkotsu', 'hakata', 'motsunabe', 'mizutaki', 'mentai', 'ramen', 'yatai', 'gyoza'],
    label: 'Fukuoka/Hakata regional specialty',
  },
  {
    country: 'JP',
    regions: ['sendai', '仙台'],
    terms: ['gyutan', 'beef tongue', '牛タン', 'zunda', 'seafood'],
    label: 'Sendai regional specialty',
  },
  {
    country: 'JP',
    regions: ['hiroshima', '広島'],
    terms: ['okonomiyaki', 'oyster', 'kaki', 'tsukemen', 'anago'],
    label: 'Hiroshima regional specialty',
  },
  {
    country: 'JP',
    regions: ['nagoya', '名古屋'],
    terms: ['hitsumabushi', 'miso katsu', 'tebasaki', 'kishimen', 'unagi', 'miso'],
    label: 'Nagoya regional specialty',
  },
  {
    country: 'KR',
    regions: ['seoul', '서울', 'myeongdong', 'hongdae', 'gangnam', 'insadong', 'jongno'],
    terms: ['kalguksu', 'seolleongtang', 'samgyetang', 'galbi', 'bbq', 'samgyeopsal', 'mandu', 'naengmyeon', 'kimchi', 'jjigae', '칼국수', '설렁탕', '삼겹살', '갈비', '만두', '냉면'],
    label: 'Seoul regional specialty',
  },
  {
    country: 'KR',
    regions: ['busan', '부산', 'haeundae', 'jagalchi'],
    terms: ['dwaeji gukbap', 'gukbap', 'milmyeon', 'hoe', 'seafood', 'sashimi', 'fish cake', 'eomuk', '국밥', '밀면', '회', '어묵'],
    label: 'Busan regional specialty',
  },
  {
    country: 'KR',
    regions: ['jeju', '제주'],
    terms: ['black pork', 'heukdwaeji', 'gogi guksu', 'abalone', 'hairtail', 'galchi', '흑돼지', '고기국수', '전복', '갈치'],
    label: 'Jeju regional specialty',
  },
  {
    country: 'KR',
    regions: ['jeonju', '전주'],
    terms: ['bibimbap', 'kongnamul', 'makgeolli', '비빔밥', '콩나물국밥'],
    label: 'Jeonju regional specialty',
  },
  {
    country: 'VN',
    regions: ['hanoi', 'hà nội'],
    terms: ['pho', 'phở', 'bun cha', 'bún chả', 'cha ca', 'egg coffee', 'banh cuon', 'bún thang'],
    label: 'Hanoi regional specialty',
  },
  {
    country: 'VN',
    regions: ['ho chi minh', 'saigon', 'hồ chí minh', 'sài gòn'],
    terms: ['com tam', 'cơm tấm', 'hu tieu', 'hủ tiếu', 'banh mi', 'bánh mì', 'banh xeo', 'bánh xèo'],
    label: 'Saigon regional specialty',
  },
  {
    country: 'VN',
    regions: ['hue', 'huế'],
    terms: ['bun bo hue', 'bún bò huế', 'com hen', 'banh beo', 'banh nam'],
    label: 'Hue regional specialty',
  },
];

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function classifyWalkingCluster(distanceMeters: number | null): WalkingClusterId {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) return 'distance_unknown';
  if (distanceMeters <= 400) return 'under_5_min';
  if (distanceMeters <= 1200) return 'walk_5_15_min';
  return 'over_15_min';
}

export function estimateWalkingMinutes(distanceMeters: number | null): number | null {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) return null;
  return Math.max(1, Math.round(distanceMeters / 80));
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function matchRegionalSpecialty(
  candidate: DiscoveryPlaceInput,
  queryHint?: string,
): string | null {
  const regionHay = normalizeToken(
    `${candidate.formattedAddress ?? ''} ${candidate.shortAddress ?? ''} ${queryHint ?? ''}`,
  );
  const dishHay = normalizeToken(`${candidate.name} ${candidate.primaryCuisine ?? ''}`);
  const cc = (candidate.countryCode ?? '').toUpperCase();

  for (const rule of REGIONAL_SPECIALTY_RULES) {
    if (cc && cc !== rule.country) continue;
    const regionHit = rule.regions.some((r) => regionHay.includes(normalizeToken(r)));
    if (!regionHit) continue;
    if (rule.terms.some((t) => dishHay.includes(normalizeToken(t)))) {
      return rule.label;
    }
  }
  return null;
}

export function scoreDiscoveryCandidate(
  candidate: DiscoveryPlaceInput,
  ctx: DiscoveryScoringContext,
): ScoredDiscoveryPlace {
  let score = 55;
  const reasons: string[] = [];
  const cuisineText = normalizeToken(
    `${candidate.primaryCuisine ?? ''} ${candidate.name} ${candidate.shortAddress ?? ''}`,
  );

  const CUISINE_ALIASES: Record<string, string[]> = {
    japanese: ['ramen', 'sushi', 'izakaya', 'udon', 'soba', 'yakitori', 'tonkatsu', 'tempura', 'bento', 'matcha', 'teppanyaki', 'donburi', 'gyoza', 'yakiniku', 'shabu'],
    korean: ['korean bbq', 'kbbq', 'bibimbap', 'kimchi', 'tofu house', 'soondubu', 'samgyeopsal', 'bulgogi', 'kalbi', 'galbi', 'pojangmacha'],
    vietnamese: ['pho', 'banh mi', 'bun bo', 'vermicelli', 'spring roll'],
    chinese: ['dim sum', 'dumpling', 'hot pot', 'hotpot', 'sichuan', 'cantonese', 'szechuan', 'noodle', 'bao', 'peking'],
    taiwanese: ['boba', 'beef noodle', 'dim sum', 'dumpling', 'taiwanese'],
    thai: ['pad thai', 'curry', 'thai'],
    italian: ['pizza', 'pizzeria', 'pasta', 'trattoria', 'osteria'],
    mexican: ['taco', 'taqueria', 'burrito', 'mexican', 'cantina'],
    indian: ['curry', 'tandoori', 'biryani', 'masala', 'indian'],
  };

  const matchedCuisine = ctx.favoriteCuisines.find((c) => {
    const norm = normalizeToken(c);
    if (!norm) return false;
    if (cuisineText.includes(norm)) return true;
    const aliases = CUISINE_ALIASES[norm];
    return aliases ? aliases.some((alias) => cuisineText.includes(alias)) : false;
  });
  if (matchedCuisine) {
    score += 18;
    reasons.push(`Matches cuisine preference (${matchedCuisine})`);
  }

  const matchedDish = (ctx.favoriteDishes ?? []).find(
    (d) => d.trim().length > 0 && cuisineText.includes(normalizeToken(d)),
  );
  if (matchedDish) {
    score += 10;
    reasons.push(`Matches favorite dish (${matchedDish})`);
  }

  const matchedLearned = (ctx.positiveLearnedTerms ?? []).find(
    (term) => term.trim().length >= 3 && cuisineText.includes(normalizeToken(term)),
  );
  if (matchedLearned && !matchedCuisine && !matchedDish) {
    score += 8;
    reasons.push(`Aligns with learned taste (${matchedLearned})`);
  }

  const hasTastePrefs =
    ctx.favoriteCuisines.some((c) => c.trim().length > 0) ||
    (ctx.favoriteDishes ?? []).some((d) => d.trim().length > 0) ||
    (ctx.positiveLearnedTerms ?? []).some((term) => term.trim().length >= 3);
  if (hasTastePrefs && !matchedCuisine && !matchedDish && !matchedLearned) {
    score -= 18;
    reasons.push('Outside your saved taste preferences');
  }

  if (candidate.rating !== null) {
    score += Math.round((candidate.rating - 3.5) * 12);
  }

  const visitedById = ctx.visitedPlaceIds?.has(candidate.googlePlaceId) ?? false;
  const visitedByName = ctx.visitedRestaurantNames?.has(normalizeToken(candidate.name)) ?? false;
  const isUnvisited = !(visitedById || visitedByName);

  if (ctx.mode === 'family_friendly') {
    if (candidate.goodForChildren) {
      score += 18;
      reasons.unshift('Marked good for children on Google Places');
    }
    if (
      candidate.priceLevel === 'PRICE_LEVEL_INEXPENSIVE' ||
      candidate.priceLevel === 'PRICE_LEVEL_MODERATE'
    ) {
      score += 6;
    }
  } else if (ctx.mode === 'best_value') {
    if (
      (candidate.priceLevel === 'PRICE_LEVEL_INEXPENSIVE' ||
        candidate.priceLevel === 'PRICE_LEVEL_MODERATE') &&
      (candidate.rating === null || candidate.rating >= 4.0)
    ) {
      score += 16;
      reasons.unshift(
        candidate.rating !== null && candidate.rating >= 4.0
          ? 'Strong rating at a budget/moderate price tier'
          : 'Moderate or budget-friendly price tier',
      );
    } else if (
      candidate.priceLevel === 'PRICE_LEVEL_EXPENSIVE' ||
      candidate.priceLevel === 'PRICE_LEVEL_VERY_EXPENSIVE'
    ) {
      score -= 8;
    }
  } else if (ctx.mode === 'hidden_gems') {
    const count = candidate.userRatingCount ?? 0;
    if (candidate.rating !== null && candidate.rating >= 4.2 && count >= 10 && count < 250) {
      score += 20;
      reasons.unshift('High rating with a smaller local review footprint');
    } else if (count > 1500) {
      score -= 8;
    }
  } else if (ctx.mode === 'local_favorites') {
    if ((candidate.userRatingCount ?? 0) >= 200 && (candidate.rating ?? 0) >= 4.0) {
      score += 15;
      reasons.unshift('Well-reviewed local favorite');
    }
  } else if (ctx.mode === 'must_try_regional') {
    const regionalLabel = matchRegionalSpecialty(candidate, ctx.queryHint);
    if (regionalLabel) {
      score += 22;
      reasons.unshift(regionalLabel);
    }
  } else if (ctx.mode === 'surprise_me') {
    if (isUnvisited && score >= 55) {
      score += 12;
      reasons.unshift('Unvisited spot matched to your taste');
    }
  }

  const distanceMeters =
    ctx.refLat !== undefined &&
    ctx.refLng !== undefined &&
    candidate.latitude !== null &&
    candidate.longitude !== null
      ? haversineMeters(ctx.refLat, ctx.refLng, candidate.latitude, candidate.longitude)
      : null;

  return {
    ...candidate,
    distanceMeters,
    walkingMinutes: estimateWalkingMinutes(distanceMeters),
    walkingCluster: classifyWalkingCluster(distanceMeters),
    compatibilityScore: Math.max(20, Math.min(98, score)),
    compatibilityReason:
      reasons[0] ??
      (candidate.primaryCuisine
        ? `${candidate.primaryCuisine.replaceAll('_', ' ')} option`
        : 'Nearby restaurant match'),
    isUnvisited,
  };
}

export function sortDiscoveryCandidates(
  items: ScoredDiscoveryPlace[],
  mode: DiscoveryMode,
): ScoredDiscoveryPlace[] {
  const copy = [...items];
  if (mode === 'surprise_me') {
    copy.sort((a, b) => {
      const aUnv = a.isUnvisited ? 1 : 0;
      const bUnv = b.isUnvisited ? 1 : 0;
      if (bUnv !== aUnv) return bUnv - aUnv;
      const aHigh = a.compatibilityScore >= 60 ? 1 : 0;
      const bHigh = b.compatibilityScore >= 60 ? 1 : 0;
      if (bHigh !== aHigh) return bHigh - aHigh;
      return stableHash(a.googlePlaceId) - stableHash(b.googlePlaceId);
    });
    return copy;
  }

  copy.sort((a, b) => {
    if (b.compatibilityScore !== a.compatibilityScore) {
      return b.compatibilityScore - a.compatibilityScore;
    }
    const aDist = a.distanceMeters ?? Number.POSITIVE_INFINITY;
    const bDist = b.distanceMeters ?? Number.POSITIVE_INFINITY;
    if (aDist !== bDist) return aDist - bDist;
    return a.googlePlaceId.localeCompare(b.googlePlaceId);
  });
  return copy;
}
