import type { WorkerEnv } from '../env';
import {
  estimatePlacesCostUsd,
  markReservationUncertain,
  reserveBudget,
  settleBudgetReservation,
} from './usage';
import { BudgetExceededError, ProviderNotConfiguredError } from './gemini';
import { inferCountryCodeFromAddress } from '../../shared/data/mapLinks';

const PLACES_BASE = 'https://places.googleapis.com/v1';

// Tiered field masks for strict Places API (New) cost control.
async function placesSearchError(response: Response) {
  const data = await response.json().catch(() => null) as {
    error?: { details?: Array<{ reason?: string }> };
  } | null;
  const reason = data?.error?.details?.find(d => d.reason)?.reason;
  const code = reason && /^[A-Z_]{1,64}$/.test(reason) ? reason : 'UNKNOWN';
  return new Error(`Google Places search failed (${response.status}, ${code})`);
}

const DISCOVERY_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.types',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.priceLevel',
  'places.rating',
  'places.userRatingCount',
  'places.regularOpeningHours.openNow',
  'places.googleMapsUri',
  'places.goodForChildren',
  'places.websiteUri',
].join(',');

// Request-memory ONLY: never persist raw Google reviews or coordinates by default.
const DETAILS_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'shortFormattedAddress',
  'location',
  'types',
  'primaryType',
  'primaryTypeDisplayName',
  'priceLevel',
  'rating',
  'userRatingCount',
  'regularOpeningHours',
  'googleMapsUri',
  'websiteUri',
  'editorialSummary',
  'reviews',
  'photos',
  'goodForChildren',
  'goodForGroups',
  'servesVegetarianFood',
].join(',');

export interface PlaceCandidate {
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
  goodForGroups: boolean | null;
  servesVegetarianFood: boolean | null;
  editorialSummary: string | null;
  photos?: PlacePhotoMeta[];
  reviewSample: Array<{
    authorName?: string;
    rating?: number;
    text: string;
    relativePublishTimeDescription?: string;
    languageCode?: string;
  }>;
}

interface RawPlacePhoto {
  name?: string;
  widthPx?: number;
  heightPx?: number;
  authorAttributions?: Array<{ displayName?: string; uri?: string }>;
}

const PLACES_PHOTO_NAME_RE = /^places\/[A-Za-z0-9_-]{4,180}\/photos\/[A-Za-z0-9_-]{4,2048}$/;

function mapRawPlacePhotos(rawPhotos: RawPlacePhoto[] | undefined, maxPhotos = 8): PlacePhotoMeta[] {
  return (rawPhotos ?? [])
    .filter((p): p is RawPlacePhoto & { name: string } => Boolean(p.name && PLACES_PHOTO_NAME_RE.test(p.name)))
    .slice(0, Math.min(10, Math.max(1, maxPhotos)))
    .map((p) => ({
      name: p.name,
      widthPx: typeof p.widthPx === 'number' ? p.widthPx : null,
      heightPx: typeof p.heightPx === 'number' ? p.heightPx : null,
      authorAttributions: (p.authorAttributions ?? [])
        .filter((a) => typeof a.displayName === 'string' && a.displayName.trim().length > 0)
        .map((a) => ({
          displayName: a.displayName!.trim(),
          uri: typeof a.uri === 'string' && a.uri.startsWith('https://') ? a.uri : null,
        })),
      proxyUrl: `/api/restaurants/photo-media?name=${encodeURIComponent(p.name)}`,
    }));
}

interface RawPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  priceLevel?: string;
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { openNow?: boolean };
  googleMapsUri?: string;
  websiteUri?: string;
  goodForChildren?: boolean;
  goodForGroups?: boolean;
  servesVegetarianFood?: boolean;
  editorialSummary?: { text?: string };
  photos?: RawPlacePhoto[];
  reviews?: Array<{
    authorAttribution?: { displayName?: string };
    rating?: number;
    text?: { text?: string; languageCode?: string };
    relativePublishTimeDescription?: string;
  }>;
}

function mapRawPlace(p: RawPlace): PlaceCandidate {
  return {
    googlePlaceId: p.id ?? '',
    name: p.displayName?.text ?? 'Unnamed restaurant',
    formattedAddress: p.formattedAddress ?? null,
    shortAddress: p.shortFormattedAddress ?? null,
    countryCode: inferCountryCodeFromAddress(p.formattedAddress),
    latitude: p.location?.latitude ?? null,
    longitude: p.location?.longitude ?? null,
    primaryCuisine: p.primaryTypeDisplayName?.text ?? p.primaryType ?? null,
    priceLevel: p.priceLevel ?? null,
    rating: typeof p.rating === 'number' ? p.rating : null,
    userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
    openNow: typeof p.regularOpeningHours?.openNow === 'boolean' ? p.regularOpeningHours.openNow : null,
    googleMapsUri: p.googleMapsUri ?? null,
    websiteUri: p.websiteUri ?? null,
    goodForChildren: typeof p.goodForChildren === 'boolean' ? p.goodForChildren : null,
    goodForGroups: typeof p.goodForGroups === 'boolean' ? p.goodForGroups : null,
    servesVegetarianFood: typeof p.servesVegetarianFood === 'boolean' ? p.servesVegetarianFood : null,
    editorialSummary: p.editorialSummary?.text ?? null,
    photos: p.photos ? mapRawPlacePhotos(p.photos, 10) : undefined,
    reviewSample: (p.reviews ?? [])
      .map((rev) => ({
        authorName: rev.authorAttribution?.displayName,
        rating: rev.rating,
        text: rev.text?.text ?? '',
        relativePublishTimeDescription: rev.relativePublishTimeDescription,
        languageCode: rev.text?.languageCode,
      }))
      .filter((r) => r.text.length > 0),
  };
}

function requirePlacesKey(env: WorkerEnv): string {
  if (!env.GOOGLE_PLACES_API_KEY || env.GOOGLE_PLACES_API_KEY.trim().length < 8) {
    throw new ProviderNotConfiguredError(
      'GOOGLE_PLACES_API_KEY is not configured on this server. Add it to .dev.vars locally or via `wrangler secret put GOOGLE_PLACES_API_KEY` for production.',
    );
  }
  return env.GOOGLE_PLACES_API_KEY;
}

export async function searchNearbyPlaces(
  env: WorkerEnv,
  userId: string,
  params: { lat: number; lng: number; radiusMeters?: number; maxResults?: number; languageCode?: string },
): Promise<PlaceCandidate[]> {
  const apiKey = requirePlacesKey(env);
  const estCost = estimatePlacesCostUsd('search_pro');
  const reservationRes = await reserveBudget(env, {
    userId,
    provider: 'google_places',
    endpoint: 'places:searchNearby',
    reservedCostUsd: estCost,
  });
  if (!reservationRes.allowed) throw new BudgetExceededError(reservationRes.reason);

  const started = Date.now();
  let settled = false;
  try {
    const res = await fetch(`${PLACES_BASE}/places:searchNearby`, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': DISCOVERY_FIELD_MASK,
      },
      body: JSON.stringify({
        includedTypes: ['restaurant'],
        maxResultCount: Math.min(20, Math.max(1, params.maxResults ?? 12)),
        languageCode: params.languageCode ?? 'en',
        locationRestriction: {
          circle: {
            center: { latitude: params.lat, longitude: params.lng },
            radius: Math.min(50000, Math.max(50, params.radiusMeters ?? 1000)),
          },
        },
      }),
    });

    await settleBudgetReservation(env.DB, reservationRes.reservation, {
      actualCostUsd: res.ok ? estCost : 0,
      latencyMs: Date.now() - started,
      status: res.ok ? 'settled' : 'error',
    });
    settled = true;

    if (!res.ok) throw await placesSearchError(res);
    const data = (await res.json()) as { places?: RawPlace[] };
    return (data.places ?? []).map(mapRawPlace).filter((p) => p.googlePlaceId);
  } catch (err) {
    if (!settled) {
      await markReservationUncertain(env.DB, reservationRes.reservation, Date.now() - started);
    }
    throw err;
  }
}

export async function searchTextPlaces(
  env: WorkerEnv,
  userId: string,
  params: {
    textQuery: string;
    lat?: number;
    lng?: number;
    radiusMeters?: number;
    openNow?: boolean;
    maxResults?: number;
    languageCode?: string;
  },
): Promise<PlaceCandidate[]> {
  const apiKey = requirePlacesKey(env);
  const estCost = estimatePlacesCostUsd('search_pro');
  const reservationRes = await reserveBudget(env, {
    userId,
    provider: 'google_places',
    endpoint: 'places:searchText',
    reservedCostUsd: estCost,
  });
  if (!reservationRes.allowed) throw new BudgetExceededError(reservationRes.reason);

  const body: Record<string, unknown> = {
    textQuery: params.textQuery,
    pageSize: Math.min(20, Math.max(1, params.maxResults ?? 12)),
    languageCode: params.languageCode ?? 'en',
  };
  if (params.openNow) body.openNow = true;
  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    body.locationBias = {
      circle: {
        center: { latitude: params.lat, longitude: params.lng },
        radius: Math.min(50000, Math.max(50, params.radiusMeters ?? 2500)),
      },
    };
  }

  const started = Date.now();
  let settled = false;
  try {
    const res = await fetch(`${PLACES_BASE}/places:searchText`, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': DISCOVERY_FIELD_MASK,
      },
      body: JSON.stringify(body),
    });

    await settleBudgetReservation(env.DB, reservationRes.reservation, {
      actualCostUsd: res.ok ? estCost : 0,
      latencyMs: Date.now() - started,
      status: res.ok ? 'settled' : 'error',
    });
    settled = true;

    if (!res.ok) throw await placesSearchError(res);
    const data = (await res.json()) as { places?: RawPlace[] };
    return (data.places ?? []).map(mapRawPlace).filter((p) => p.googlePlaceId);
  } catch (err) {
    if (!settled) {
      await markReservationUncertain(env.DB, reservationRes.reservation, Date.now() - started);
    }
    throw err;
  }
}

export async function getPlaceDetails(
  env: WorkerEnv,
  userId: string,
  placeId: string,
  languageCode = 'en',
): Promise<PlaceCandidate> {
  const apiKey = requirePlacesKey(env);
  const estCost = estimatePlacesCostUsd('details_atmosphere');
  const reservationRes = await reserveBudget(env, {
    userId,
    provider: 'google_places',
    endpoint: 'places:details',
    reservedCostUsd: estCost,
  });
  if (!reservationRes.allowed) throw new BudgetExceededError(reservationRes.reason);

  const safeId = encodeURIComponent(placeId.replace(/^places\//, ''));
  const started = Date.now();
  let settled = false;
  try {
    const res = await fetch(
      `${PLACES_BASE}/places/${safeId}?languageCode=${encodeURIComponent(languageCode)}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(12_000),
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': DETAILS_FIELD_MASK,
        },
      },
    );

    await settleBudgetReservation(env.DB, reservationRes.reservation, {
      actualCostUsd: res.ok ? estCost : 0,
      latencyMs: Date.now() - started,
      status: res.ok ? 'settled' : 'error',
    });
    settled = true;

    if (!res.ok) throw new Error(`Google Places details failed (${res.status})`);
    const data = (await res.json()) as RawPlace;
    return mapRawPlace(data);
  } catch (err) {
    if (!settled) {
      await markReservationUncertain(env.DB, reservationRes.reservation, Date.now() - started);
    }
    throw err;
  }
}

const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'maps.google.com',
  'maps.google.co.jp',
  'www.google.co.jp',
  'maps.google.co.kr',
  'www.google.co.kr',
  'maps.app.goo.gl',
  'goo.gl',
]);

const ALLOWED_NAVER_MAP_HOSTS = new Set([
  'map.naver.com',
  'm.map.naver.com',
  'm.place.naver.com',
  'pcmap.place.naver.com',
  'naver.me',
]);

const ALLOWED_KAKAO_MAP_HOSTS = new Set([
  'map.kakao.com',
  'm.map.kakao.com',
  'place.map.kakao.com',
  'kko.to',
  'kko.kakao.com',
]);

export interface ParsedMapsUrl {
  valid: boolean;
  provider: 'google_maps' | 'naver_map' | 'kakao_map' | 'unknown';
  countryHint: string | null;
  externalPlaceId: string | null;
  shareUrl: string | null;
  isShortLink: boolean;
  query: string | null;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  reason?: string;
}

/** Pure local Google Maps / Naver Map / KakaoMap URL parser — zero arbitrary HTTP fetching (zero SSRF). */
export function parseGoogleMapsUrl(rawUrl: string): ParsedMapsUrl {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      valid: false,
      provider: 'unknown',
      countryHint: null,
      externalPlaceId: null,
      shareUrl: null,
      isShortLink: false,
      query: null,
      placeId: null,
      lat: null,
      lng: null,
      reason: 'Invalid URL format',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      provider: 'unknown',
      countryHint: null,
      externalPlaceId: null,
      shareUrl: null,
      isShortLink: false,
      query: null,
      placeId: null,
      lat: null,
      lng: null,
      reason: 'Only http/https URLs are accepted',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const safeHref = parsed.toString();
  const path = (() => {
    try {
      return decodeURIComponent(parsed.pathname);
    } catch {
      return parsed.pathname;
    }
  })();

  if (ALLOWED_NAVER_MAP_HOSTS.has(host)) {
    if (host === 'naver.me') {
      return {
        valid: true,
        provider: 'naver_map',
        countryHint: 'KR',
        externalPlaceId: null,
        shareUrl: safeHref,
        isShortLink: true,
        query: null,
        placeId: null,
        lat: null,
        lng: null,
        reason: 'Short naver.me link saved as a Naver Map identifier without server-side expansion (SSRF protection). Enter the restaurant name to finish confirming this branch.',
      };
    }

    const naverIdMatch = path.match(/\/(?:place|restaurant)\/(\d+)/);
    const naverSearchMatch = path.match(/\/search\/([^/]+)/);
    const query =
      (naverSearchMatch ? naverSearchMatch[1].replace(/\+/g, ' ') : null) ??
      parsed.searchParams.get('query') ??
      parsed.searchParams.get('q');

    return {
      valid: true,
      provider: 'naver_map',
      countryHint: 'KR',
      externalPlaceId: naverIdMatch ? `naver:${naverIdMatch[1]}` : null,
      shareUrl: safeHref,
      isShortLink: false,
      query: query ? query.trim() : null,
      placeId: null,
      lat: null,
      lng: null,
    };
  }

  if (ALLOWED_KAKAO_MAP_HOSTS.has(host)) {
    if (host === 'kko.to' || host === 'kko.kakao.com') {
      return {
        valid: true,
        provider: 'kakao_map',
        countryHint: 'KR',
        externalPlaceId: null,
        shareUrl: safeHref,
        isShortLink: true,
        query: null,
        placeId: null,
        lat: null,
        lng: null,
        reason: 'Short KakaoMap link saved as a KakaoMap identifier without server-side expansion (SSRF protection). Enter the restaurant name to finish confirming this branch.',
      };
    }

    const placeHostId = host === 'place.map.kakao.com' ? path.match(/^\/(?:m\/)?(\d+)/) : null;
    const itemId = parsed.searchParams.get('itemId');
    const numericId = placeHostId?.[1] ?? (itemId && /^\d+$/.test(itemId) ? itemId : null);

    const linkCoordMatch = path.match(/\/link\/(?:map|to)\/([^,/]+),(-?\d+\.\d+),(-?\d+\.\d+)/);
    const linkNameOnlyMatch = !linkCoordMatch ? path.match(/\/link\/(?:map|to|search)\/([^,/]+)/) : null;
    const query =
      (linkCoordMatch ? linkCoordMatch[1] : null) ??
      (linkNameOnlyMatch ? linkNameOnlyMatch[1] : null) ??
      parsed.searchParams.get('q') ??
      parsed.searchParams.get('name');
    const lat = linkCoordMatch ? Number(linkCoordMatch[2]) : null;
    const lng = linkCoordMatch ? Number(linkCoordMatch[3]) : null;

    return {
      valid: true,
      provider: 'kakao_map',
      countryHint: 'KR',
      externalPlaceId: numericId ? `kakao:${numericId}` : null,
      shareUrl: safeHref,
      isShortLink: false,
      query: query ? query.trim() : null,
      placeId: null,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
    };
  }

  if (!ALLOWED_GOOGLE_MAPS_HOSTS.has(host)) {
    return {
      valid: false,
      provider: 'unknown',
      countryHint: null,
      externalPlaceId: null,
      shareUrl: null,
      isShortLink: false,
      query: null,
      placeId: null,
      lat: null,
      lng: null,
      reason: 'Not a recognized Google Maps, Naver Map, or KakaoMap domain',
    };
  }

  const countryHint = host.endsWith('.co.kr') ? 'KR' : host.endsWith('.co.jp') ? 'JP' : null;

  if (host === 'maps.app.goo.gl' || host === 'goo.gl') {
    return {
      valid: true,
      provider: 'google_maps',
      countryHint,
      externalPlaceId: null,
      shareUrl: safeHref,
      isShortLink: true,
      query: null,
      placeId: null,
      lat: null,
      lng: null,
      reason: 'Short maps.app.goo.gl links cannot be expanded server-side for security (SSRF protection). Paste the full Google Maps URL or type the restaurant name.',
    };
  }

  const placeMatch = path.match(/\/maps\/place\/([^/]+)/);
  const query =
    (placeMatch ? placeMatch[1].replace(/\+/g, ' ') : null) ??
    parsed.searchParams.get('q') ??
    parsed.searchParams.get('query');

  const placeId = parsed.searchParams.get('query_place_id') ?? parsed.searchParams.get('place_id');
  const coordMatch = path.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  const lat = coordMatch ? Number(coordMatch[1]) : null;
  const lng = coordMatch ? Number(coordMatch[2]) : null;

  return {
    valid: true,
    provider: 'google_maps',
    countryHint,
    externalPlaceId: null,
    shareUrl: safeHref,
    isShortLink: false,
    query: query ? query.trim() : null,
    placeId: placeId ? placeId.trim() : null,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

export const parseRestaurantMapUrl = parseGoogleMapsUrl;

export interface PlacePhotoMeta {
  name: string;
  widthPx: number | null;
  heightPx: number | null;
  authorAttributions: Array<{
    displayName: string;
    uri: string | null;
  }>;
  proxyUrl: string;
}

export function isValidPlacePhotoName(photoName: string): boolean {
  return PLACES_PHOTO_NAME_RE.test(photoName);
}

export function isValidPlacePhotoForPlace(photoName: string, googlePlaceId: string): boolean {
  if (!googlePlaceId || !PLACES_PHOTO_NAME_RE.test(photoName)) return false;
  return photoName.startsWith(`places/${googlePlaceId}/photos/`);
}

/**
 * Fetches ephemeral restaurant-level photo metadata from Places API (New) v1.
 * Never persisted in D1 or R2; caller must display author attributions.
 */
export async function getPlacePhotos(
  env: WorkerEnv,
  userId: string,
  googlePlaceId: string,
  maxPhotos = 10,
): Promise<PlacePhotoMeta[]> {
  const apiKey = requirePlacesKey(env);
  const estCost = estimatePlacesCostUsd('details_atmosphere');
  const reservationRes = await reserveBudget(env, {
    userId,
    provider: 'google_places',
    endpoint: 'places:details:photos',
    reservedCostUsd: estCost,
  });
  if (!reservationRes.allowed) throw new BudgetExceededError(reservationRes.reason);

  const started = Date.now();
  let settled = false;
  try {
    const res = await fetch(`${PLACES_BASE}/places/${encodeURIComponent(googlePlaceId)}`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'photos',
      },
    });

    await settleBudgetReservation(env.DB, reservationRes.reservation, {
      actualCostUsd: res.ok ? estCost : 0,
      latencyMs: Date.now() - started,
      status: res.ok ? 'settled' : 'error',
    });
    settled = true;

    if (!res.ok) throw new Error(`Google Places photos lookup failed (${res.status})`);
    const data = (await res.json()) as { photos?: RawPlacePhoto[] };
    return mapRawPlacePhotos(data.photos, maxPhotos);
  } catch (err) {
    if (!settled) {
      await markReservationUncertain(env.DB, reservationRes.reservation, Date.now() - started);
    }
    throw err;
  }
}

/**
 * Proxies a single Places API (New) v1 photo media stream without exposing the API key
 * or persisting third-party image bytes in D1/R2.
 */
export async function fetchPlacePhotoMedia(
  env: WorkerEnv,
  userId: string,
  photoName: string,
  maxWidthPx = 640,
): Promise<{ body: ReadableStream | ArrayBuffer; contentType: string }> {
  const apiKey = requirePlacesKey(env);
  if (!PLACES_PHOTO_NAME_RE.test(photoName)) {
    throw new Error('Invalid Places photo reference');
  }
  const safeWidth = Math.min(1200, Math.max(200, Math.round(maxWidthPx)));
  const url = `${PLACES_BASE}/${photoName}/media?maxWidthPx=${safeWidth}`;
  const cost = 0.007; // Google Places photo media, USD per request
  const budget = await reserveBudget(env, {
    userId, provider: 'google_places', endpoint: 'places:photoMedia', reservedCostUsd: cost,
  });
  if (!budget.allowed) throw new BudgetExceededError(budget.reason);
  const started = Date.now();
  const res = await fetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(10_000),
    headers: { 'X-Goog-Api-Key': apiKey },
  }).catch(async (error: unknown) => {
    await markReservationUncertain(env.DB, budget.reservation, Date.now() - started);
    throw error;
  });
  const latencyMs = Date.now() - started;
  if (res.status >= 500) {
    await markReservationUncertain(env.DB, budget.reservation, latencyMs);
  } else {
    await settleBudgetReservation(env.DB, budget.reservation, {
      latencyMs, status: res.ok ? 'settled' : 'error', actualCostUsd: res.ok ? cost : 0,
    });
  }
  if (!res.ok) {
    throw new Error(`Google Places photo media failed (${res.status})`);
  }
  const contentType = res.headers.get('Content-Type') || 'image/jpeg';
  return {
    body: res.body ?? (await res.arrayBuffer()),
    contentType,
  };
}

