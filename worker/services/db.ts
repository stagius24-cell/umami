import type {
  AppSettings,
  CurrencyCode,
  Dish,
  ExplicitPreferences,
  FeedbackTagCode,
  LearnedPreference,
  MealRatingRecord,
  NormalizedDishAttributes,
  Profile,
  Restaurant,
} from '../../shared/types/domain';
import { rebuildLearnedPreferences, type RatingObservationEvent } from '../../shared/engine/tasteLearning';
import type { WorkerEnv } from '../env';

export function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function parseJsonObject<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapProfileRow(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    name: String(r.name),
    role: r.role as Profile['role'],
    avatarColor: String(r.avatar_color ?? '#284638'),
    isDefault: Boolean(r.is_default),
    notes: r.notes ? String(r.notes) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function defaultExplicitPreferences(profileId: string): ExplicitPreferences {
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
    updatedAt: new Date().toISOString(),
  };
}

export function mapExplicitPrefRow(r: Record<string, unknown> | null, profileId: string): ExplicitPreferences {
  if (!r || !r.value_json) return defaultExplicitPreferences(profileId);
  const base = defaultExplicitPreferences(profileId);
  const parsed = parseJsonObject<Partial<ExplicitPreferences>>(String(r.value_json), {});
  return {
    ...base,
    ...parsed,
    profileId,
    budgetCurrency: (parsed.budgetCurrency ?? 'JPY') as CurrencyCode,
    updatedAt: String(r.updated_at ?? base.updatedAt),
  };
}

export function mapLearnedPrefRow(r: Record<string, unknown>): LearnedPreference {
  const weight = Number(r.weight ?? 0);
  return {
    id: String(r.id),
    profileId: String(r.profile_id),
    attributeType: String(r.attribute_type),
    attributeValue: String(r.attribute_value),
    weight,
    displayScore: Math.round(50 + 50 * weight),
    totalWeight: Number(r.total_weight ?? 0),
    weightedSignalSum: Number(r.weighted_signal_sum ?? 0),
    disagreement: Number(r.disagreement ?? 0),
    confidence: Number(r.confidence ?? 0),
    evidenceCount: Number(r.evidence_count ?? 0),
    source: r.source as LearnedPreference['source'],
    isOverridden: Boolean(r.is_overridden),
    algorithmVersion: String(r.algorithm_version ?? 'v3.0'),
    lastEvidenceAt: r.last_evidence_at ? String(r.last_evidence_at) : null,
    updatedAt: String(r.updated_at),
  };
}

export function mapDishRow(r: Record<string, unknown>): Dish {
  return {
    id: String(r.id),
    menuScanId: String(r.menu_scan_id),
    canonicalDishKey: r.canonical_dish_key ? String(r.canonical_dish_key) : null,
    aliases: parseJsonArray(r.aliases_json as string),
    sourceImageRef: r.source_image_ref ? String(r.source_image_ref) : null,
    originalName: String(r.original_name),
    translatedName: String(r.translated_name),
    originalDescription: r.original_description ? String(r.original_description) : null,
    translatedDescription: r.translated_description ? String(r.translated_description) : null,
    price: r.price === null || r.price === undefined ? null : Number(r.price),
    currency: String(r.currency ?? 'JPY'),
    menuCategory: r.menu_category ? String(r.menu_category) : null,
    portionInfo: r.portion_info ? String(r.portion_info) : null,
    confirmedIngredients: parseJsonArray(r.confirmed_ingredients_json as string),
    inferredIngredients: parseJsonArray(r.inferred_ingredients_json as string),
    protein: r.protein ? String(r.protein) : null,
    cookingMethod: r.cooking_method ? String(r.cooking_method) : null,
    flavorAttributes: parseJsonArray(r.flavor_attributes_json as string),
    textureAttributes: parseJsonArray(r.texture_attributes_json as string),
    possibleAllergens: parseJsonArray(r.possible_allergens_json as string),
    dietaryCompatibility: parseJsonArray(r.dietary_compatibility_json as string),
    normalizedAttributes: parseJsonObject<NormalizedDishAttributes | undefined>(
      r.normalized_attributes_json as string,
      undefined,
    ),
    extractionConfidence: Number(r.extraction_confidence ?? 0.5),
    userCorrected: Boolean(r.user_corrected),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapRestaurantRow(r: Record<string, unknown>): Restaurant {
  return {
    id: String(r.id),
    googlePlaceId: r.google_place_id ? String(r.google_place_id) : null,
    externalMapProvider: r.external_map_provider
      ? (String(r.external_map_provider) as Restaurant['externalMapProvider'])
      : null,
    externalPlaceId: r.external_place_id ? String(r.external_place_id) : null,
    externalMapUri: r.external_map_uri ? String(r.external_map_uri) : null,
    name: String(r.name),
    nativeName: r.native_name ? String(r.native_name) : null,
    branchLabel: r.branch_label ? String(r.branch_label) : null,
    formattedAddress: r.formatted_address ? String(r.formatted_address) : null,
    city: r.city ? String(r.city) : null,
    countryCode: r.country_code ? String(r.country_code) : null,
    primaryCuisine: r.primary_cuisine ? String(r.primary_cuisine) : null,
    priceLevel: r.price_level ? String(r.price_level) : null,
    googleMapsUri: r.google_maps_uri ? String(r.google_maps_uri) : null,
    websiteUri: r.website_uri ? String(r.website_uri) : null,
    verifiedBranch: Boolean(r.verified_branch),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapMealRatingRow(r: Record<string, unknown>): MealRatingRecord {
  return {
    id: String(r.id),
    profileId: String(r.profile_id),
    profileName: r.profile_name ? String(r.profile_name) : undefined,
    restaurantId: r.restaurant_id ? String(r.restaurant_id) : null,
    dishId: r.dish_id ? String(r.dish_id) : null,
    canonicalDishKey: r.canonical_dish_key ? String(r.canonical_dish_key) : null,
    dishName: String(r.dish_name),
    nativeDishName: r.native_dish_name ? String(r.native_dish_name) : null,
    restaurantName: r.restaurant_name ? String(r.restaurant_name) : null,
    cuisine: r.cuisine ? String(r.cuisine) : null,
    city: r.city ? String(r.city) : null,
    countryCode: r.country_code ? String(r.country_code) : null,
    price: r.price === null || r.price === undefined ? null : Number(r.price),
    currency: String(r.currency ?? 'JPY'),
    photoR2Key: r.photo_r2_key ? String(r.photo_r2_key) : null,
    eatenAt: String(r.eaten_at),
    rating: Number(r.rating),
    wouldOrderAgain: Boolean(r.would_order_again),
    serviceOnlyIssue: Boolean(r.service_only_issue),
    tags: parseJsonArray(r.tags_json as string) as FeedbackTagCode[],
    notes: r.notes ? String(r.notes) : null,
    dishAttributeSnapshot: parseJsonObject<NormalizedDishAttributes>(
      r.dish_attribute_snapshot_json as string,
      { ingredients: [], confirmedIngredients: [], inferredIngredients: [], flavors: [], textures: [] },
    ),
    algorithmVersion: String(r.algorithm_version ?? 'v3.0'),
    serverRevision: Number(r.server_revision ?? 1),
    isDeleted: Boolean(r.is_deleted),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function getUserSettings(
  db: D1Database,
  userId: string,
  env?: WorkerEnv,
): Promise<AppSettings> {
  const row = await db
    .prepare('SELECT settings_json FROM users WHERE id = ?')
    .bind(userId)
    .first<{ settings_json: string | null }>();

  const defaults: AppSettings = {
    uiLanguage: 'en',
    translationLanguage: 'en',
    displayCurrency: 'USD',
    theme: 'system',
    enableRestaurantResearch: true,
    storeMenuImagesR2: false,
    weights: { taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 },
    dailyBudgetUsd: Number(env?.DEFAULT_DAILY_BUDGET_USD || '0.75'),
    monthlyBudgetUsd: Number(env?.DEFAULT_MONTHLY_BUDGET_USD || '8.00'),
  };

  if (!row?.settings_json) return defaults;
  const parsed = parseJsonObject<Partial<AppSettings>>(row.settings_json, {});
  return {
    ...defaults,
    ...parsed,
    weights: parsed.weights ?? defaults.weights,
  };
}

export async function saveUserSettings(
  db: D1Database,
  userId: string,
  settings: AppSettings,
): Promise<void> {
  await db
    .prepare(
      `UPDATE users
       SET settings_json = ?,
           ui_language = ?,
           preferred_currency = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    )
    .bind(JSON.stringify(settings), settings.uiLanguage, settings.displayCurrency, userId)
    .run();
}

export async function loadProfileExplicitAndLearned(
  db: D1Database,
  profileId: string,
): Promise<{ explicit: ExplicitPreferences; learned: LearnedPreference[] }> {
  const res = await db
    .prepare('SELECT * FROM preferences WHERE profile_id = ?')
    .bind(profileId)
    .all<Record<string, unknown>>();

  let explicitRow: Record<string, unknown> | null = null;
  const learned: LearnedPreference[] = [];

  for (const r of res.results ?? []) {
    if (r.kind === 'explicit' && r.attribute_type === 'profile') {
      explicitRow = r;
    } else if (r.kind === 'learned') {
      learned.push(mapLearnedPrefRow(r));
    }
  }

  learned.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  return {
    explicit: mapExplicitPrefRow(explicitRow, profileId),
    learned,
  };
}

/**
 * Rebuilds a profile's learned preferences deterministically from ALL active (is_deleted = 0)
 * meal_ratings rows. Guarantees full reversibility after rating edits or deletions.
 */
export async function rebuildAndPersistProfileTaste(
  db: D1Database,
  userId: string,
  profileId: string,
): Promise<{ learned: LearnedPreference[]; activeRatingsCount: number }> {
  const [{ explicit, learned: existingLearned }, ratingsRes] = await Promise.all([
    loadProfileExplicitAndLearned(db, profileId),
    db
      .prepare(
        `SELECT id, rating, would_order_again, service_only_issue, tags_json, dish_attribute_snapshot_json, eaten_at
         FROM meal_ratings
         WHERE user_id = ? AND profile_id = ? AND is_deleted = 0
         ORDER BY eaten_at ASC, created_at ASC`,
      )
      .bind(userId, profileId)
      .all<Record<string, unknown>>(),
  ]);

  const events: RatingObservationEvent[] = (ratingsRes.results ?? []).map((r) => ({
    ratingId: String(r.id),
    rating: Number(r.rating),
    wouldOrderAgain: Boolean(r.would_order_again),
    serviceOnlyIssue: Boolean(r.service_only_issue),
    tags: parseJsonArray(r.tags_json as string) as FeedbackTagCode[],
    attributes: parseJsonObject<NormalizedDishAttributes>(
      r.dish_attribute_snapshot_json as string,
      { ingredients: [], confirmedIngredients: [], inferredIngredients: [], flavors: [], textures: [] },
    ),
    createdAt: String(r.eaten_at),
  }));

  const overrides = existingLearned.filter((l) => l.isOverridden || l.source === 'user_override');
  const rebuilt = rebuildLearnedPreferences(profileId, overrides, explicit, events);

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        "DELETE FROM preferences WHERE profile_id = ? AND kind = 'learned' AND is_overridden = 0 AND source != 'user_override'",
      )
      .bind(profileId),
  ];

  for (const lp of rebuilt) {
    if (lp.isOverridden || lp.source === 'user_override') continue;
    stmts.push(
      db
        .prepare(
          `INSERT INTO preferences (
            id, profile_id, kind, attribute_type, attribute_value, source,
            weight, total_weight, weighted_signal_sum, disagreement,
            evidence_count, confidence, is_overridden, algorithm_version, last_evidence_at, updated_at
          ) VALUES (?, ?, 'learned', ?, ?, 'learned', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
          ON CONFLICT(profile_id, kind, attribute_type, attribute_value) DO UPDATE SET
            weight = excluded.weight,
            total_weight = excluded.total_weight,
            weighted_signal_sum = excluded.weighted_signal_sum,
            disagreement = excluded.disagreement,
            evidence_count = excluded.evidence_count,
            confidence = excluded.confidence,
            algorithm_version = excluded.algorithm_version,
            last_evidence_at = excluded.last_evidence_at,
            updated_at = excluded.updated_at`,
        )
        .bind(
          lp.id,
          profileId,
          lp.attributeType,
          lp.attributeValue,
          lp.weight,
          lp.totalWeight,
          lp.weightedSignalSum,
          lp.disagreement,
          lp.evidenceCount,
          lp.confidence,
          lp.algorithmVersion,
          lp.lastEvidenceAt,
          lp.updatedAt,
        ),
    );
  }

  await db.batch(stmts);
  return { learned: rebuilt, activeRatingsCount: events.length };
}
