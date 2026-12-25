export type ProfileRole = 'primary' | 'spouse' | 'child' | 'companion';
export type UiLanguage = 'en' | 'vi';
export type ThemeMode = 'system' | 'light' | 'dark';
export type CurrencyCode = 'JPY' | 'USD' | 'VND' | 'EUR' | 'GBP' | 'KRW' | 'THB';

export type PreferenceSource = 'explicit' | 'ai_inferred' | 'learned' | 'user_override';
export type ResearchConfidence = 'high' | 'medium' | 'low' | 'insufficient';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type EvidenceSourceType =
  | 'detailed_independent_review'
  | 'independent_publication'
  | 'detailed_travel_blog'
  | 'vague_mention'
  | 'official_claim';

export type RecommendationMode =
  | 'best_match'
  | 'most_popular'
  | 'eat_like_local'
  | 'best_value'
  | 'try_something_new'
  | 'light_meal'
  | 'quick_meal'
  | 'family_match';

export type DiscoveryMode =
  | 'best_for_me'
  | 'local_favorites'
  | 'hidden_gems'
  | 'family_friendly'
  | 'best_value'
  | 'must_try_regional'
  | 'surprise_me';

export type FeedbackTagCode =
  | 'great_flavor'
  | 'perfect_texture'
  | 'too_salty'
  | 'too_sweet'
  | 'too_spicy'
  | 'too_fatty'
  | 'too_oily'
  | 'too_fishy'
  | 'too_bland'
  | 'too_chewy'
  | 'too_expensive'
  | 'excellent_value'
  | 'would_order_again'
  | 'service_issue';

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  authProvider: 'local' | 'cf_access';
  uiLanguage: UiLanguage;
  preferredCurrency: CurrencyCode;
  createdAt: string;
}

export interface Profile {
  id: string;
  userId: string;
  name: string;
  role: ProfileRole;
  avatarColor: string;
  isDefault: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExplicitPreferences {
  profileId: string;
  favoriteCuisines: string[];
  favoriteDishes: string[];
  preferredProteins: string[];
  preferredVegetables: string[];
  preferredCookingMethods: string[];
  flavorPreferences: string[];
  texturePreferences: string[];
  spiceTolerance: number;
  sweetnessTolerance: number;
  saltinessTolerance: number;
  richnessTolerance: number;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: CurrencyCode;
  adventurousness: number;
  dislikedIngredients: string[];
  strictlyAvoided: string[];
  allergies: string[];
  dietaryRestrictions: string[];
  rawOnboardingText: string | null;
  updatedAt: string;
}

export interface LearnedPreference {
  id: string;
  profileId: string;
  attributeType: string;
  attributeValue: string;
  /** Signed preference in [-1, 1], neutral at 0: clamp(sum(w*s)/(2+sum(w)), -1, 1) */
  weight: number;
  /** Optional 0–100 UI display scale: round(50 + 50 * weight) */
  displayScore: number;
  totalWeight: number;
  weightedSignalSum: number;
  /** 0 (consistent) to 1 (conflicting feedback) */
  disagreement: number;
  confidence: number;
  evidenceCount: number;
  source: PreferenceSource;
  isOverridden: boolean;
  algorithmVersion: string;
  lastEvidenceAt: string | null;
  updatedAt: string;
}

export interface ProfileWithPreferences extends Profile {
  explicit: ExplicitPreferences;
  learned: LearnedPreference[];
  totalMealsRated: number;
  tasteConfidence: number;
}

export interface ScoringWeights {
  taste: number;
  reviews: number;
  popularity: number;
  value: number;
}

export interface SourceQualityWeights {
  detailed_independent_review: number;
  independent_publication: number;
  detailed_travel_blog: number;
  vague_mention: number;
  official_claim: number;
}

export interface AppSettings {
  uiLanguage: UiLanguage;
  translationLanguage: UiLanguage;
  displayCurrency: CurrencyCode;
  theme: ThemeMode;
  enableRestaurantResearch: boolean;
  storeMenuImagesR2: boolean;
  menuScanProvider?: 'workers_ai' | 'gemini';
  weights: ScoringWeights;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
}

export interface NormalizedDishAttributes {
  cuisine?: string;
  category?: string;
  protein?: string;
  cookingMethod?: string;
  ingredients: string[];
  confirmedIngredients: string[];
  inferredIngredients: string[];
  flavors: string[];
  textures: string[];
  servingTemp?: string;
  spiceLevel?: 'low' | 'medium' | 'high';
  sweetnessLevel?: 'low' | 'medium' | 'high';
  saltinessLevel?: 'low' | 'medium' | 'high';
  richnessLevel?: 'low' | 'medium' | 'high';
  extractionConfidence?: number;
}

export interface Dish {
  id: string;
  menuScanId: string;
  canonicalDishKey: string | null;
  aliases: string[];
  sourceImageRef: string | null;
  /** Fresh scans only. [top, left, bottom, right] in thousandths of the source page. */
  imageRegion?: [number, number, number, number];
  originalName: string;
  translatedName: string;
  originalDescription: string | null;
  translatedDescription: string | null;
  price: number | null;
  currency: string;
  menuCategory: string | null;
  portionInfo: string | null;
  confirmedIngredients: string[];
  inferredIngredients: string[];
  protein: string | null;
  cookingMethod: string | null;
  flavorAttributes: string[];
  textureAttributes: string[];
  possibleAllergens: string[];
  dietaryCompatibility: string[];
  normalizedAttributes?: NormalizedDishAttributes;
  extractionConfidence: number;
  userCorrected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuScanRecord {
  id: string;
  restaurantId: string | null;
  title: string;
  detectedLanguage: string | null;
  targetLanguage: string;
  currency: string;
  pageCount: number;
  imageSetHash: string | null;
  imageRefs: string[];
  extractionModel: string | null;
  extractionConfidence: number | null;
  isDevFixture: boolean;
  rawNotes: string | null;
  createdAt: string;
  updatedAt: string;
  dishes: Dish[];
}

export type ExternalMapProvider = 'google_maps' | 'naver_map' | 'kakao_map' | 'manual' | 'storefront';

export interface Restaurant {
  id: string;
  googlePlaceId: string | null;
  externalMapProvider?: ExternalMapProvider | null;
  externalPlaceId?: string | null;
  externalMapUri?: string | null;
  name: string;
  nativeName: string | null;
  branchLabel: string | null;
  formattedAddress: string | null;
  city: string | null;
  countryCode: string | null;
  primaryCuisine: string | null;
  priceLevel: string | null;
  googleMapsUri: string | null;
  websiteUri: string | null;
  verifiedBranch: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchSource {
  sourceType: 'google_places' | 'web_grounding' | 'official_site';
  title: string;
  url: string;
  language: string | null;
  snippet: string | null;
  retrievedAt: string;
}

export interface ResearchClaim {
  dishName: string;
  branchConfirmed: boolean;
  sourceType: EvidenceSourceType;
  /** Sentiment mapped to [0, 100]; ignored for official_claim */
  sentiment: number;
  summary: string;
  sourceUrl?: string;
  sourceTitle?: string;
  isOfficialClaim: boolean;
  isExactDishMatch: boolean;
}

/**
 * Ephemeral request-memory research bundle — NOT persisted in D1 by default
 * until provider TOS retention policies are explicitly approved.
 */
export interface ResearchBundle {
  restaurantId: string;
  verifiedBranch: boolean;
  language: string;
  queriesExecuted: string[];
  specialties: string[];
  recommendedDishes: string[];
  signatureDishes: string[];
  localSpecialties: string[];
  claims: ResearchClaim[];
  valueObservations: string | null;
  portionObservations: string | null;
  placesReviewSampleNote: string | null;
  researchConfidence: ResearchConfidence;
  evidenceLimitations: string | null;
  searchSuggestionsHtml: string | null;
  fetchedAt: string;
  sources: ResearchSource[];
  isDevFixture?: boolean;
}

/** Never label a dish "safe" solely from AI inference. */
export type RestrictionStatus = 'no_detected_conflict' | 'warning' | 'blocked';

export interface ProfileRestrictionResult {
  profileId: string;
  profileName: string;
  status: RestrictionStatus;
  reasons: string[];
  warnings: string[];
}

export interface DimensionScores {
  taste: number;
  reviews: number | null;
  popularity: number | null;
  value: number | null;
}

export interface RankedDish {
  dish: Dish;
  /** Heuristic combined score across available dimensions; null if unranked */
  overallScore: number | null;
  /** Personal taste compatibility score (0–100), distinct from overallScore */
  personalTasteScore: number;
  /** Evidence-weighted dish-review score (0–100), null when unavailable */
  dishReviewScore: number | null;
  /** Separate confidence combining weighted dimension coverage & source quality (NOT a probability) */
  evidenceConfidence: number;
  evidenceConfidenceLevel: ConfidenceLevel;
  /** Separate confidence in the taste score based on explicit + learned evidence */
  tasteConfidence: number;
  unranked: boolean;
  dimensions: DimensionScores;
  effectiveWeights: ScoringWeights;
  shortReason: string;
  detailedReasons: string[];
  isSignature: boolean;
  isLocalSpecialty: boolean;
  supportingClaims: ResearchClaim[];
  conflictingClaims: ResearchClaim[];
  sourceLinks: ResearchSource[];
  restrictionStatus: RestrictionStatus;
  restrictionReasons: string[];
  restrictionWarnings: string[];
  perProfileRestrictions: ProfileRestrictionResult[];
  convertedPrice: { amount: number; currency: CurrencyCode; formatted: string } | null;
  localPriceFormatted: string;
  isChildFriendly: boolean;
}

export type MealCourseRole = 'main' | 'shared_plate' | 'side' | 'soup' | 'drink' | 'dessert';

export interface PlannedMealItem {
  dish: RankedDish;
  course: MealCourseRole;
  intendedFor: string;
  quantity: number;
  unitPriceLocal: number | null;
  subtotalLocal: number | null;
  priceUnknown: boolean;
}

export interface PlannedFamilyMeal {
  items: PlannedMealItem[];
  knownSubtotalLocal: number | null;
  knownSubtotalDisplay: { amount: number; currency: CurrencyCode; formatted: string } | null;
  unknownPriceCount: number;
  budgetTargetLocal: number | null;
  withinBudget: boolean | null;
  courseCoverage: MealCourseRole[];
  note: string;
}

export interface FamilyRecommendationBundle {
  perProfileTopPicks: Array<{
    profileId: string;
    profileName: string;
    role: ProfileRole;
    topDishes: RankedDish[];
  }>;
  sharedNoConflictDishes: RankedDish[];
  childFriendlyDishes: RankedDish[];
  suggestedCombo: RankedDish[];
  plannedMeal: PlannedFamilyMeal;
  estimatedTotalLocal: number | null;
  localCurrency: string;
  estimatedTotalDisplay: { amount: number; currency: CurrencyCode; formatted: string } | null;
  allergenNotes: string[];
}

export interface RecommendationResponse {
  mode: RecommendationMode;
  weights: ScoringWeights;
  provisional: boolean;
  unranked: boolean;
  zeroWeightWarning?: string;
  rankedDishes: RankedDish[];
  topRecommendations: RankedDish[];
  familyBundle?: FamilyRecommendationBundle;
  hasResearchEvidence: boolean;
  researchConfidence: ResearchConfidence | null;
  disclaimer: string;
}

export interface MealRatingRecord {
  id: string;
  profileId: string;
  profileName?: string;
  restaurantId: string | null;
  dishId: string | null;
  canonicalDishKey: string | null;
  dishName: string;
  nativeDishName: string | null;
  restaurantName: string | null;
  cuisine: string | null;
  city: string | null;
  countryCode: string | null;
  price: number | null;
  currency: string;
  photoR2Key: string | null;
  eatenAt: string;
  rating: number;
  wouldOrderAgain: boolean;
  serviceOnlyIssue: boolean;
  tags: FeedbackTagCode[];
  notes: string | null;
  dishAttributeSnapshot: NormalizedDishAttributes;
  algorithmVersion: string;
  serverRevision: number;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ReservationStatus = 'upcoming' | 'completed' | 'cancelled';

export interface Reservation {
  id: string;
  userId: string;
  restaurantId: string | null;
  restaurantName: string;
  nativeName: string | null;
  address: string | null;
  city: string | null;
  countryCode: string;
  reservationAt: string;
  partySize: number;
  confirmationCode: string | null;
  notes: string | null;
  status: ReservationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ApiUsageSummary {
  dailySettledUsd: number;
  dailyReservedUsd: number;
  monthlySettledUsd: number;
  monthlyReservedUsd: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  dailyRemainingUsd: number;
  monthlyRemainingUsd: number;
  byProvider: Array<{
    provider: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    searchQueries: number;
    settledUsd: number;
    reservedUsd: number;
  }>;
  recentLogs: Array<{
    id: string;
    reservationId: string;
    provider: string;
    endpoint: string;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    searchQueries: number;
    reservedCostUsd: number;
    actualCostUsd: number | null;
    latencyMs: number;
    status: string;
    createdAt: string;
  }>;
}

export interface DishPhoto {
  src: string;
  source: string;
  author: string;
  license: string;
  link: string;
}
