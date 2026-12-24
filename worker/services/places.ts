import type { WorkerEnv } from '../env';
import {
  estimatePlacesCostUsd,
  markReservationUncertain,
  reserveBudget,
  settleBudgetReservation,
} from './usage';
import { BudgetExceededError, ProviderNotConfiguredError } from './gemini';

const PLACES_BASE = 'https://places.googleapis.com/v1';

// Tiered field masks for strict Places API (New) cost control.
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
  'goodForChildren',
  'goodForGroups',
  'servesVegetarianFood',
].join(',');

export interface PlaceCandidate {
  googlePlaceId: string;
  name: string;
  formattedAddress: string | null;
  shortAddress: string | null;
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
  reviewSample: Array<{
    authorName?: string;
    rating?: number;
    text: string;
    relativePublishTimeDescription?: string;
    languageCode?: string;
  }>;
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

    if (!res.ok) throw new Error(`Google Places nearby search failed (${res.status})`);
    const data = (await res.json()) as { places?: RawPlace[] };
    return (data.places ?? []).map(mapRawPlace).filter((p) => p.googlePlaceId);
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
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

    if (!res.ok) throw new Error(`Google Places text search failed (${res.status})`);
    const data = (await res.json()) as { places?: RawPlace[] };
    return (data.places ?? []).map(mapRawPlace).filter((p) => p.googlePlaceId);
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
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

    if (!res.ok) throw new Error(`Google Places details failed (${res.status})`);
    const data = (await res.json()) as RawPlace;
    return mapRawPlace(data);
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      await markReservationUncertain(env.DB, reservationRes.reservation, Date.now() - started);
    }
    throw err;
  }
}

const ALLOWED_MAPS_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'maps.google.com',
  'maps.google.co.jp',
  'www.google.co.jp',
  'maps.app.goo.gl',
  'goo.gl',
]);

export interface ParsedMapsUrl {
  valid: boolean;
  isShortLink: boolean;
  query: string | null;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  reason?: string;
}

/** Pure local Google Maps URL parser — zero arbitrary HTTP fetching (zero SSRF). */
export function parseGoogleMapsUrl(rawUrl: string): ParsedMapsUrl {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, isShortLink: false, query: null, placeId: null, lat: null, lng: null, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, isShortLink: false, query: null, placeId: null, lat: null, lng: null, reason: 'Only http/https URLs are accepted' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_MAPS_HOSTS.has(host)) {
    return { valid: false, isShortLink: false, query: null, placeId: null, lat: null, lng: null, reason: 'Not a recognized Google Maps domain' };
  }

  if (host === 'maps.app.goo.gl' || host === 'goo.gl') {
    return {
      valid: true,
      isShortLink: true,
      query: null,
      placeId: null,
      lat: null,
      lng: null,
      reason: 'Short maps.app.goo.gl links cannot be expanded server-side for security (SSRF protection). Paste the full Google Maps URL or type the restaurant name.',
    };
  }

  const path = decodeURIComponent(parsed.pathname);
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
    isShortLink: false,
    query: query ? query.trim() : null,
    placeId: placeId ? placeId.trim() : null,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}
