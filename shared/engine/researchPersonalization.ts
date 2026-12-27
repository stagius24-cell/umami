import type {
  ProfileWithPreferences,
  ResearchBundle,
  ResearchClaim,
} from '../types/domain';
import {
  CANONICAL_ALLERGENS,
  DIETARY_RULES,
  findMatchingAllergenDefinition,
  normalizeToken,
} from '../data/allergens';

export interface PersonalizedResearchDish {
  name: string;
  isSignature: boolean;
  isLocalSpecialty: boolean;
  claims: ResearchClaim[];
  summary: string | null;
  sentimentLabel: 'praised' | 'mixed' | 'caution' | null;
  tasteMatches: string[];
  warnings: Array<{ level: 'blocked' | 'warning'; label: string }>;
  relevanceScore: number;
}

function isAsciiWord(term: string): boolean {
  return /^[a-z0-9 ]+$/i.test(term);
}

function textContainsTerm(haystack: string, rawTerm: string): boolean {
  const term = normalizeToken(rawTerm);
  if (!term || !haystack) return false;
  if (isAsciiWord(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    return re.test(haystack);
  }
  return haystack.includes(term);
}

function matchesAllergenCode(haystack: string, code: string): boolean {
  const def = CANONICAL_ALLERGENS.find((a) => a.code === code);
  if (!def) return false;
  return def.synonyms.some((syn) => textContainsTerm(haystack, syn));
}

function dishNamesMatch(aRaw: string, bRaw: string): boolean {
  const a = normalizeToken(aRaw);
  const b = normalizeToken(bRaw);
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.length >= 3 && a.includes(b)) return true;
  if (a.length >= 3 && b.includes(a)) return true;
  return false;
}

function computeIndependentSentiment(
  claims: ResearchClaim[],
): { label: 'praised' | 'mixed' | 'caution' | null; delta: number } {
  const independent = claims.filter(
    (c) => !c.isOfficialClaim && c.sourceType !== 'official_claim',
  );
  if (independent.length === 0) {
    return { label: null, delta: 0 };
  }
  const avg =
    independent.reduce((sum, c) => sum + Math.max(0, Math.min(100, c.sentiment)), 0) /
    independent.length;
  const hasHigh = independent.some((c) => c.sentiment >= 60);
  const hasLow = independent.some((c) => c.sentiment <= 45);
  if (hasHigh && hasLow) return { label: 'mixed', delta: 0 };
  if (avg >= 70 && !hasLow) return { label: 'praised', delta: 12 };
  if (avg < 50 || hasLow) return { label: 'caution', delta: -12 };
  return { label: 'mixed', delta: 2 };
}

function capitalize(str: string): string {
  return str.length > 0 ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

export function rankResearchedDishes(
  research: ResearchBundle,
  profiles: ProfileWithPreferences[],
  restaurantCuisine?: string | null,
): PersonalizedResearchDish[] {
  interface DraftDish {
    name: string;
    isSignature: boolean;
    isLocalSpecialty: boolean;
  }

  const byKey = new Map<string, DraftDish>();
  const register = (rawName: string, flags: { signature?: boolean; local?: boolean }) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const key = normalizeToken(trimmed);
    if (!key) return;
    const existing = byKey.get(key);
    if (existing) {
      if (flags.signature) existing.isSignature = true;
      if (flags.local) existing.isLocalSpecialty = true;
      return;
    }
    byKey.set(key, {
      name: trimmed,
      isSignature: Boolean(flags.signature),
      isLocalSpecialty: Boolean(flags.local),
    });
  };

  for (const d of research.signatureDishes) register(d, { signature: true });
  for (const d of research.localSpecialties) register(d, { local: true });
  for (const d of research.recommendedDishes) register(d, {});
  for (const d of research.specialties) register(d, {});
  for (const c of research.claims) register(c.dishName, {});

  const cuisineNorm = normalizeToken(restaurantCuisine ?? '');
  const multiProfile = profiles.length > 1;

  const ranked: PersonalizedResearchDish[] = [...byKey.values()].map((draft) => {
    const matchedClaims = research.claims.filter((c) => dishNamesMatch(draft.name, c.dishName));
    const bestClaim =
      matchedClaims.find((c) => !c.isOfficialClaim && c.sourceType !== 'official_claim') ??
      matchedClaims[0] ??
      null;
    const summary = bestClaim?.summary ?? null;
    const sentiment = computeIndependentSentiment(matchedClaims);

    const haystack = normalizeToken(
      [draft.name, ...matchedClaims.map((c) => c.summary)].join(' '),
    );

    const tasteMatches: string[] = [];
    const seenMatch = new Set<string>();
    const addMatch = (label: string) => {
      const k = label.toLowerCase();
      if (seenMatch.has(k) || tasteMatches.length >= 3) return;
      seenMatch.add(k);
      tasteMatches.push(label);
    };

    const warnings: Array<{ level: 'blocked' | 'warning'; label: string }> = [];
    const seenWarning = new Set<string>();
    const addWarning = (level: 'blocked' | 'warning', label: string) => {
      const k = `${level}:${label.toLowerCase()}`;
      if (seenWarning.has(k)) return;
      seenWarning.add(k);
      warnings.push({ level, label });
    };

    let score = 50;
    if (draft.isSignature) score += 14;
    if (draft.isLocalSpecialty) score += 8;
    score += sentiment.delta;

    // Evaluate each profile independently so hard allergies ALWAYS override scores.
    for (const profile of profiles) {
      const suffix = multiProfile ? ` (${profile.name})` : '';
      const ex = profile.explicit;

      for (const allergy of ex.allergies) {
        const def = findMatchingAllergenDefinition(allergy);
        const hit = def
          ? def.synonyms.some((syn) => textContainsTerm(haystack, syn))
          : textContainsTerm(haystack, allergy);
        if (hit) {
          addWarning('blocked', `Allergy: ${def ? def.labelEn : capitalize(allergy)}${suffix}`);
        }
      }

      for (const avoided of ex.strictlyAvoided) {
        const def = findMatchingAllergenDefinition(avoided);
        const hit = def
          ? def.synonyms.some((syn) => textContainsTerm(haystack, syn))
          : textContainsTerm(haystack, avoided);
        if (hit) {
          addWarning('blocked', `Avoid: ${capitalize(avoided)}${suffix}`);
        }
      }

      for (const restriction of ex.dietaryRestrictions) {
        const rule = DIETARY_RULES.find(
          (r) =>
            normalizeToken(r.code) === normalizeToken(restriction) ||
            normalizeToken(r.labelEn) === normalizeToken(restriction),
        );
        if (!rule) continue;
        const allergenHit = rule.blockedAllergens.some((code) => matchesAllergenCode(haystack, code));
        const termHit = rule.blockedTerms.some((term) => textContainsTerm(haystack, term));
        if (allergenHit || termHit) {
          addWarning('blocked', `${rule.labelEn} conflict${suffix}`);
        }
      }

      for (const dislike of ex.dislikedIngredients) {
        if (textContainsTerm(haystack, dislike)) {
          addWarning('warning', `Contains ${dislike}${suffix}`);
          score -= 10;
        }
      }

      for (const lp of profile.learned) {
        if (lp.weight <= -0.25 && textContainsTerm(haystack, lp.attributeValue)) {
          addWarning('warning', `Usually skip ${lp.attributeValue}${suffix}`);
          score -= 8;
        } else if (lp.weight >= 0.25 && textContainsTerm(haystack, lp.attributeValue)) {
          score += 8;
          addMatch(`Liked: ${lp.attributeValue}`);
        }
      }

      if (
        cuisineNorm &&
        ex.favoriteCuisines.some(
          (c) => cuisineNorm.includes(normalizeToken(c)) || normalizeToken(c).includes(cuisineNorm),
        )
      ) {
        score += 4;
      }

      for (const favDish of ex.favoriteDishes) {
        if (textContainsTerm(haystack, favDish)) {
          score += 14;
          addMatch(`Favorite: ${favDish}`);
        }
      }

      for (const protein of ex.preferredProteins) {
        if (textContainsTerm(haystack, protein)) {
          score += 10;
          addMatch(`Preferred: ${protein}`);
        }
      }

      for (const veg of ex.preferredVegetables) {
        if (textContainsTerm(haystack, veg)) {
          score += 6;
          addMatch(`Includes ${veg}`);
        }
      }

      for (const method of ex.preferredCookingMethods) {
        if (textContainsTerm(haystack, method)) {
          score += 6;
          addMatch(`${capitalize(method)}`);
        }
      }

      for (const flavor of ex.flavorPreferences) {
        if (textContainsTerm(haystack, flavor)) {
          score += 6;
          addMatch(`Matches ${flavor}`);
        }
      }

      for (const texture of ex.texturePreferences) {
        if (textContainsTerm(haystack, texture)) {
          score += 5;
          addMatch(`${capitalize(texture)}`);
        }
      }

      const mentionsSpicy = /\b(spicy|chili|chile|cajun|mala|gochujang|jalapeno|habanero|fiery)\b/i.test(haystack);
      if (mentionsSpicy) {
        if (ex.spiceTolerance >= 4) {
          score += 5;
          addMatch('Matches spice');
        } else if (ex.spiceTolerance <= 1) {
          addWarning('warning', `May be spicy${suffix}`);
          score -= 8;
        }
      }
    }

    const hasBlocked = warnings.some((w) => w.level === 'blocked');
    return {
      name: draft.name,
      isSignature: draft.isSignature,
      isLocalSpecialty: draft.isLocalSpecialty,
      claims: matchedClaims,
      summary,
      sentimentLabel: sentiment.label,
      tasteMatches,
      warnings,
      relevanceScore: hasBlocked ? -1000 + score : score,
    };
  });

  ranked.sort((a, b) => {
    const aBlocked = a.warnings.some((w) => w.level === 'blocked');
    const bBlocked = b.warnings.some((w) => w.level === 'blocked');
    if (aBlocked !== bBlocked) return aBlocked ? 1 : -1;
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    return a.name.localeCompare(b.name);
  });

  return ranked;
}
