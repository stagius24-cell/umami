import type {
  Dish,
  ExplicitPreferences,
  Profile,
  ProfileRestrictionResult,
  RestrictionStatus,
} from '../types/domain';
import {
  CANONICAL_ALLERGENS,
  DIETARY_RULES,
  findMatchingAllergenDefinition,
  normalizeToken,
} from '../data/allergens';

function containsTerm(haystack: string, term: string): boolean {
  const normTerm = normalizeToken(term);
  if (!normTerm) return false;
  const isShortAscii = /^[a-z0-9 ]+$/.test(normTerm) && normTerm.length <= 5;
  if (isShortAscii) {
    const escaped = normTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
  }
  return haystack.includes(normTerm);
}

function buildConfirmedText(dish: Dish): string {
  return normalizeToken(
    [
      dish.originalName,
      dish.translatedName,
      dish.originalDescription ?? '',
      dish.translatedDescription ?? '',
      dish.protein ?? '',
      ...dish.confirmedIngredients,
    ].join(' '),
  );
}

function buildInferredText(dish: Dish): string {
  return normalizeToken([...dish.inferredIngredients, ...dish.possibleAllergens].join(' '));
}

function checkAllergenPresence(
  restrictionTerm: string,
  confirmedText: string,
  inferredText: string,
  dish: Dish,
): { level: RestrictionStatus; detail?: string } {
  const def = findMatchingAllergenDefinition(restrictionTerm);
  const terms = def ? [def.code, def.labelEn, ...def.synonyms] : [restrictionTerm];
  const label = def ? def.labelEn : restrictionTerm;

  for (const t of terms) {
    if (containsTerm(confirmedText, t)) {
      return {
        level: 'blocked',
        detail: `Contains confirmed ${label} (${t})`,
      };
    }
  }

  for (const t of terms) {
    if (
      containsTerm(inferredText, t) ||
      dish.possibleAllergens.some((a) => normalizeToken(a) === normalizeToken(t))
    ) {
      return {
        level: 'warning',
        detail: `Possible / inferred ${label} — confirm with restaurant staff before ordering`,
      };
    }
  }

  if (def?.hiddenInJapaneseDishes) {
    for (const hiddenDish of def.hiddenInJapaneseDishes) {
      if (containsTerm(confirmedText, hiddenDish)) {
        return {
          level: 'warning',
          detail: `${label} is commonly hidden in Japanese "${hiddenDish}" bases/sauces — ask staff to verify`,
        };
      }
    }
  }

  return { level: 'no_detected_conflict' };
}

export function evaluateRestrictions(
  dish: Dish,
  profile: Profile,
  prefs: ExplicitPreferences,
): ProfileRestrictionResult {
  const confirmedText = buildConfirmedText(dish);
  const inferredText = buildInferredText(dish);
  const reasons: string[] = [];
  const warnings: string[] = [];

  const strictItems = [...prefs.allergies, ...prefs.strictlyAvoided];

  for (const item of strictItems) {
    const res = checkAllergenPresence(item, confirmedText, inferredText, dish);
    if (res.level === 'blocked' && res.detail) {
      reasons.push(res.detail);
    } else if (res.level === 'warning' && res.detail) {
      warnings.push(res.detail);
    }
  }

  for (const dietRaw of prefs.dietaryRestrictions) {
    const dietNorm = normalizeToken(dietRaw).replace(/\s+/g, '_');
    const rule = DIETARY_RULES.find(
      (r) => r.code === dietNorm || normalizeToken(r.labelEn) === normalizeToken(dietRaw),
    );
    if (!rule) {
      const res = checkAllergenPresence(dietRaw, confirmedText, inferredText, dish);
      if (res.level === 'blocked' && res.detail) reasons.push(res.detail);
      if (res.level === 'warning' && res.detail) warnings.push(res.detail);
      continue;
    }

    for (const allergenCode of rule.blockedAllergens) {
      const res = checkAllergenPresence(allergenCode, confirmedText, inferredText, dish);
      if (res.level === 'blocked' && res.detail) {
        reasons.push(`${rule.labelEn}: ${res.detail}`);
      } else if (res.level === 'warning' && res.detail) {
        warnings.push(`${rule.labelEn}: ${res.detail}`);
      }
    }

    for (const term of rule.blockedTerms) {
      if (containsTerm(confirmedText, term)) {
        reasons.push(`${rule.labelEn}: conflicts with confirmed "${term}"`);
        break;
      }
      if (containsTerm(inferredText, term)) {
        warnings.push(`${rule.labelEn}: possible "${term}" — confirm with staff`);
        break;
      }
    }

    if (
      dish.extractionConfidence < 0.75 &&
      !dish.dietaryCompatibility.some((c) => normalizeToken(c).replace(/\s+/g, '_') === rule.code)
    ) {
      warnings.push(`Cannot verify ${rule.labelEn} solely from menu scan — confirm with staff`);
    }
  }

  // v3 rule: Never imply a dish is allergy-safe solely from AI inference.
  if (prefs.allergies.length > 0 && reasons.length === 0) {
    if (dish.extractionConfidence < 0.75) {
      warnings.push(
        `Menu extraction confidence is ${Math.round(dish.extractionConfidence * 100)}% — verify allergies (${prefs.allergies.join(', ')}) directly with staff`,
      );
    } else if (warnings.length === 0 && dish.inferredIngredients.length > 0) {
      warnings.push(
        `Menu does not list every sauce/seasoning — confirm ${prefs.allergies.join(', ')} with staff`,
      );
    }
  }

  for (const allergen of dish.possibleAllergens) {
    const aDef = CANONICAL_ALLERGENS.find((d) => d.code === normalizeToken(allergen).replace(/\s+/g, '_'));
    if (!aDef) continue;
    for (const strict of strictItems) {
      const sDef = findMatchingAllergenDefinition(strict);
      if (sDef && sDef.code === aDef.code) {
        const msg = `Possible ${aDef.labelEn} flagged on menu — confirm with restaurant`;
        if (!warnings.includes(msg) && reasons.length === 0) {
          warnings.push(msg);
        }
      }
    }
  }

  const dedupReasons = [...new Set(reasons)];
  const dedupWarnings = [...new Set(warnings)];

  const status: RestrictionStatus =
    dedupReasons.length > 0 ? 'blocked' : dedupWarnings.length > 0 ? 'warning' : 'no_detected_conflict';

  return {
    profileId: profile.id,
    profileName: profile.name,
    status,
    reasons: dedupReasons,
    warnings: dedupWarnings,
  };
}
