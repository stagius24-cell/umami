import type { DishPhoto } from '@shared/types/domain';
import type {
  ApiUsageSummary,
  AppSettings,
  DiscoveryMode,
  Dish,
  ExplicitPreferences,
  FeedbackTagCode,
  MealRatingRecord,
  MenuScanRecord,
  NormalizedDishAttributes,
  ProfileWithPreferences,
  RecommendationMode,
  RecommendationResponse,
  ResearchBundle,
  Reservation,
  ReservationStatus,
  Restaurant,
  ScoringWeights,
  UserAccount,
} from '@shared/types/domain';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }
  if (!res.ok) {
    const trimmed = text.trim();
    const fallbackMsg =
      trimmed.length > 0 && trimmed.length <= 160 && !trimmed.startsWith('<')
        ? trimmed
        : `Request failed (${res.status})`;
    throw new ApiError(
      typeof json.error === 'string' ? json.error : fallbackMsg,
      res.status,
      typeof json.code === 'string' ? json.code : undefined,
      json,
    );
  }
  return json as T;
}

export interface SettingsPayload {
  settings: AppSettings;
  usage: ApiUsageSummary;
  providers: {
    geminiConfigured: boolean;
    placesConfigured: boolean;
    cfAccessConfigured: boolean;
    models: { lite: string; default: string; pro: string };
    globalCaps: { dailyUsd: number; monthlyUsd: number };
  };
}

export interface DiscoveryPlace {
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
  distanceMeters: number | null;
  walkingMinutes?: number | null;
  walkingCluster?: 'under_5_min' | 'walk_5_15_min' | 'over_15_min' | 'distance_unknown';
  isUnvisited?: boolean;
  compatibilityScore: number;
  compatibilityReason: string;
}

export interface PlacePhotoMeta {
  name: string;
  widthPx: number | null;
  heightPx: number | null;
  authorAttributions: Array<{ displayName: string; uri: string | null }>;
  proxyUrl: string;
}

export interface MenuListItem {
  id: string;
  restaurantId: string | null;
  title: string;
  detectedLanguage: string | null;
  targetLanguage: string;
  currency: string;
  pageCount: number;
  extractionConfidence: number | null;
  isDevFixture: boolean;
  dishCount: number;
  createdAt: string;
}

export interface CreateMealPayload {
  id?: string;
  mutationId?: string;
  profileId: string;
  restaurantId?: string | null;
  dishId?: string | null;
  canonicalDishKey?: string | null;
  dishName: string;
  nativeDishName?: string | null;
  restaurantName?: string | null;
  cuisine?: string | null;
  city?: string | null;
  countryCode?: string | null;
  price?: number | null;
  currency?: string;
  eatenAt?: string;
  notes?: string | null;
  photoBase64?: string;
  photoMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  attributesSnapshot?: NormalizedDishAttributes;
  rating: number;
  wouldOrderAgain: boolean;
  serviceOnlyIssue: boolean;
  tags: FeedbackTagCode[];
}

export interface UpdateMealPayload {
  mutationId?: string;
  expectedRevision: number;
  rating: number;
  wouldOrderAgain: boolean;
  serviceOnlyIssue: boolean;
  tags: FeedbackTagCode[];
  notes?: string | null;
}

export const api = {
  auth: {
    me: () => apiRequest<{ user: UserAccount | null }>('/api/auth/me'),
    register: (body: { email: string; password: string; displayName: string }) =>
      apiRequest<{ user: UserAccount }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
    login: (body: { email: string; password: string }) =>
      apiRequest<{ user: UserAccount }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    deleteAccount: () => apiRequest<{ deleted: boolean }>('/api/auth/account', { method: 'DELETE' }),
  },
  profiles: {
    list: () => apiRequest<{ profiles: ProfileWithPreferences[] }>('/api/profiles'),
    create: (body: { name: string; role: string; avatarColor: string; notes?: string | null }) =>
      apiRequest<{ profile: ProfileWithPreferences }>('/api/profiles', { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: string) => apiRequest<{ deleted: boolean }>(`/api/profiles/${id}`, { method: 'DELETE' }),
    savePreferences: (id: string, prefs: Partial<ExplicitPreferences>) =>
      apiRequest<{ profile: ProfileWithPreferences }>(`/api/profiles/${id}/preferences`, {
        method: 'PUT',
        body: JSON.stringify(prefs),
      }),
    parseOnboarding: (id: string, body: { description: string; targetLanguage: 'en' | 'vi' }) =>
      apiRequest<{ preferences: ExplicitPreferences; summary: string; model: string }>(
        `/api/profiles/${id}/parse-onboarding`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    overrideLearned: (
      id: string,
      body: { attributeType: string; attributeValue: string; weight: number; isOverridden: boolean },
    ) =>
      apiRequest<{ profile: ProfileWithPreferences }>(`/api/profiles/${id}/learned`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    resetLearned: (id: string) =>
      apiRequest<{ profile: ProfileWithPreferences }>(`/api/profiles/${id}/learned`, { method: 'DELETE' }),
    rebuildTaste: (id: string) =>
      apiRequest<{ profile: ProfileWithPreferences; activeRatingsCount: number }>(
        `/api/profiles/${id}/rebuild-taste`,
        { method: 'POST' },
      ),
  },
  menus: {
    list: () => apiRequest<{ menus: MenuListItem[] }>('/api/menus'),
    get: (id: string) =>
      apiRequest<{ menu: MenuScanRecord; restaurant: Restaurant | null; research: ResearchBundle | null }>(
        `/api/menus/${id}`,
      ),
    scan: (
      body: {
        images: Array<{
          dataUrlOrBase64: string;
          mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
          sha256: string;
          width?: number;
          height?: number;
        }>;
        targetLanguage: 'en' | 'vi';
        restaurantId?: string | null;
        forceRescan?: boolean;
        highAccuracy?: boolean;
      },
      signal?: AbortSignal,
    ) =>
      apiRequest<{
        menu: MenuScanRecord;
        restaurant: Restaurant | null;
        research: ResearchBundle | null;
        detectedRestaurantName?: string | null;
        cacheHit?: boolean;
      }>('/api/menus/scan', { method: 'POST', body: JSON.stringify(body), signal }),
    loadDevFixture: (targetLanguage: 'en' | 'vi', preset: 'jp_izakaya' | 'kr_seoul' = 'jp_izakaya') =>
      apiRequest<{ menu: MenuScanRecord; restaurant: Restaurant | null; research: ResearchBundle | null }>(
        '/api/menus/dev-fixture',
        { method: 'POST', body: JSON.stringify({ targetLanguage, preset }) },
      ),
    linkRestaurant: (menuId: string, restaurantId: string) =>
      apiRequest<{ menu: MenuScanRecord; restaurant: Restaurant | null; research: ResearchBundle | null }>(
        `/api/menus/${menuId}/link-restaurant`,
        { method: 'PATCH', body: JSON.stringify({ restaurantId }) },
      ),
    updateDish: (dishId: string, patch: Partial<Dish>) =>
      apiRequest<{ dish: Dish }>(`/api/menus/dishes/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    delete: (menuId: string) =>
      apiRequest<{ ok: boolean; deletedId: string }>(`/api/menus/${menuId}`, {
        method: 'DELETE',
      }),
  },
  restaurants: {
    list: () => apiRequest<{ restaurants: Restaurant[] }>('/api/restaurants'),
    search: (params: {
      q?: string;
      lat?: number;
      lng?: number;
      radius?: number;
      openNow?: boolean;
      mode?: DiscoveryMode;
      priceLevel?: string;
      familyFriendly?: boolean;
    }) => {
      const qs = new URLSearchParams();
      if (params.q) qs.set('q', params.q);
      if (params.lat !== undefined) qs.set('lat', String(params.lat));
      if (params.lng !== undefined) qs.set('lng', String(params.lng));
      if (params.radius) qs.set('radius', String(params.radius));
      if (params.openNow) qs.set('openNow', 'true');
      if (params.mode) qs.set('mode', params.mode);
      if (params.priceLevel) qs.set('priceLevel', params.priceLevel);
      if (params.familyFriendly) qs.set('familyFriendly', 'true');
      return apiRequest<{ results: DiscoveryPlace[]; mode: DiscoveryMode }>(`/api/restaurants/search?${qs.toString()}`);
    },
    parseMapsUrl: (url: string) =>
      apiRequest<{
        parsed: {
          valid: boolean;
          provider: 'google_maps' | 'naver_map' | 'kakao_map' | 'unknown';
          countryHint: string | null;
          externalPlaceId: string | null;
          shareUrl: string | null;
          isShortLink: boolean;
          query: string | null;
          reason?: string;
        };
        candidates: DiscoveryPlace[];
        notice?: string;
      }>('/api/restaurants/parse-maps-url', { method: 'POST', body: JSON.stringify({ url }) }),
    identifyStorefront: (imageBase64: string, mimeType: 'image/jpeg' | 'image/png' | 'image/webp') =>
      apiRequest<{
        detection: { restaurantName?: string | null; nativeName?: string | null; branchHint?: string | null; confidence: number };
      }>('/api/restaurants/identify-storefront', {
        method: 'POST',
        body: JSON.stringify({ imageBase64, mimeType }),
      }),
    confirmBranch: (body: {
      googlePlaceId?: string | null;
      externalMapProvider?: 'google_maps' | 'naver_map' | 'kakao_map' | 'manual' | 'storefront' | null;
      externalPlaceId?: string | null;
      externalMapUri?: string | null;
      name: string;
      nativeName?: string | null;
      branchLabel?: string | null;
      formattedAddress?: string | null;
      city?: string | null;
      countryCode?: string | null;
      primaryCuisine?: string | null;
      priceLevel?: string | null;
      googleMapsUri?: string | null;
      websiteUri?: string | null;
      verifiedBranch?: boolean;
    }) =>
      apiRequest<{ restaurant: Restaurant }>('/api/restaurants', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    research: (
      restaurantId: string,
      body: { targetLanguage: 'en' | 'vi'; dishNamesHint?: string[] },
      signal?: AbortSignal,
    ) =>
      apiRequest<{
        research: ResearchBundle;
        photos: Array<{ dish: string; photo: DishPhoto }> | null;
        placePhotos?: PlacePhotoMeta[];
        ephemeral: boolean;
      }>(
        `/api/restaurants/${restaurantId}/research`,
        { method: 'POST', body: JSON.stringify(body), signal },
      ),
    getPhotos: (restaurantId: string) =>
      apiRequest<{
        photos: PlacePhotoMeta[];
        ephemeral: boolean;
        reason?: string;
      }>(`/api/restaurants/${restaurantId}/photos`),
    matchPhotos: (
      restaurantId: string,
      body: {
        dishes: Array<{
          id: string;
          originalName: string;
          translatedName: string;
          menuCategory?: string | null;
          protein?: string | null;
          cookingMethod?: string | null;
        }>;
        photoNames?: string[];
      },
    ) =>
      apiRequest<{
        photos: Array<{
          name: string;
          widthPx: number | null;
          heightPx: number | null;
          authorAttributions: Array<{ displayName: string; uri: string | null }>;
          proxyUrl: string;
        }>;
        matches: Array<{
          dishId: string;
          photoName: string;
          confidence: number;
          reason: string;
        }>;
        ephemeral: boolean;
        reason?: string;
      }>(`/api/restaurants/${restaurantId}/match-photos`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      patch: Partial<{
        name: string;
        nativeName: string | null;
        city: string | null;
        formattedAddress: string | null;
        countryCode: string;
        primaryCuisine: string | null;
      }>,
    ) =>
      apiRequest<{ restaurant: Restaurant }>(`/api/restaurants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    remove: (id: string) =>
      apiRequest<{ ok: boolean }>(`/api/restaurants/${id}`, {
        method: 'DELETE',
      }),
  },
  recommendations: {
    rank: (body: {
      menuId: string;
      profileIds: string[];
      mode: RecommendationMode;
      weights?: ScoringWeights;
      research?: ResearchBundle | null;
      provisional?: boolean;
    }) =>
      apiRequest<RecommendationResponse>('/api/recommendations/rank', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  },
  ask: (body: {
    question: string;
    menuId?: string | null;
    restaurantId?: string | null;
    profileIds: string[];
    researchSummary?: string | null;
  }) =>
    apiRequest<{ answer: string; model: string; contextUsed: string[] }>('/api/ask', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  diary: {
    list: (filters?: Record<string, string | undefined>) => {
      const qs = new URLSearchParams();
      if (filters) {
        for (const [k, v] of Object.entries(filters)) {
          if (v) qs.set(k, v);
        }
      }
      const query = qs.toString();
      return apiRequest<{ entries: MealRatingRecord[] }>(`/api/diary${query ? `?${query}` : ''}`);
    },
    create: (body: CreateMealPayload) =>
      apiRequest<{ id: string; serverRevision: number; entry: MealRatingRecord; idempotentReplay?: boolean }>(
        '/api/diary',
        { method: 'POST', body: JSON.stringify(body) },
      ),
    update: (id: string, body: UpdateMealPayload) =>
      apiRequest<{ id: string; serverRevision: number; entry: MealRatingRecord }>(
        `/api/diary/${id}`,
        { method: 'PUT', body: JSON.stringify(body) },
      ),
    remove: (id: string, body: { mutationId?: string; expectedRevision?: number }) =>
      apiRequest<{ deleted: boolean; serverRevision: number }>(
        `/api/diary/${id}`,
        { method: 'DELETE', body: JSON.stringify(body) },
      ),
  },
  settings: {
    get: () => apiRequest<SettingsPayload>('/api/settings'),
    update: (patch: Partial<AppSettings>) =>
      apiRequest<{ settings: AppSettings; usage: ApiUsageSummary }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
  },
  reservations: {
    list: () => apiRequest<{ reservations: Reservation[] }>('/api/reservations'),
    create: (body: {
      restaurantId?: string | null;
      restaurantName: string;
      nativeName?: string | null;
      address?: string | null;
      city?: string | null;
      countryCode: string;
      reservationAt: string;
      partySize: number;
      confirmationCode?: string | null;
      notes?: string | null;
    }) =>
      apiRequest<{ reservation: Reservation; restaurant: Restaurant | null }>('/api/reservations', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      patch: Partial<{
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
      }>,
    ) =>
      apiRequest<{ reservation: Reservation }>(`/api/reservations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    remove: (id: string) =>
      apiRequest<{ ok: boolean }>(`/api/reservations/${id}`, {
        method: 'DELETE',
      }),
  },
};
