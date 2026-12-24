import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import type { DiscoveryMode } from '../../shared/types/domain';
import {
  getUserSettings,
  loadProfileExplicitAndLearned,
  mapRestaurantRow,
} from '../services/db';
import {
  parseRestaurantMapUrl,
  searchNearbyPlaces,
  searchTextPlaces,
  type PlaceCandidate,
} from '../services/places';
import {
  BudgetExceededError,
  ProviderNotConfiguredError,
  identifyStorefrontFromImage,
} from '../services/gemini';
import { executeRestaurantResearch } from '../services/research';
import { decodeBase64ToBytes, validateImageMagicBytes } from '../services/media';
import { sanitizeExternalUrl } from '../middleware/security';
import { checkRateLimit } from '../middleware/rateLimit';

// v3 Section 18: Do NOT persist Google-provided coordinates or raw reviews by default.
const confirmBranchSchema = z.object({
  googlePlaceId: z.string().max(180).nullable().optional(),
  externalMapProvider: z.enum(['google_maps', 'naver_map', 'kakao_map', 'manual', 'storefront']).nullable().optional(),
  externalPlaceId: z.string().max(180).nullable().optional(),
  externalMapUri: z.string().max(600).nullable().optional(),
  name: z.string().trim().min(1).max(180),
  nativeName: z.string().max(180).nullable().optional(),
  branchLabel: z.string().max(120).nullable().optional(),
  formattedAddress: z.string().max(300).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  countryCode: z.string().max(8).nullable().optional(),
  primaryCuisine: z.string().max(100).nullable().optional(),
  priceLevel: z.string().max(60).nullable().optional(),
  googleMapsUri: z.string().max(600).nullable().optional(),
  websiteUri: z.string().max(600).nullable().optional(),
  verifiedBranch: z.boolean().default(true),
});

export const restaurantRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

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

function scoreDiscoveryCandidate(
  candidate: PlaceCandidate,
  cuisines: string[],
  mode: DiscoveryMode,
  refLat?: number,
  refLng?: number,
) {
  let score = 55;
  const reasons: string[] = [];
  const cuisineText = `${candidate.primaryCuisine ?? ''} ${candidate.name}`.toLowerCase();

  if (cuisines.some((c) => cuisineText.includes(c.toLowerCase()))) {
    score += 18;
    reasons.push(`Matches cuisine preference (${candidate.primaryCuisine ?? 'cuisine'})`);
  }
  if (candidate.rating !== null) {
    score += Math.round((candidate.rating - 3.5) * 12);
  }
  if (mode === 'family_friendly' && candidate.goodForChildren) {
    score += 16;
    reasons.push('Marked good for children on Google Places');
  }
  if (
    mode === 'best_value' &&
    (candidate.priceLevel === 'PRICE_LEVEL_INEXPENSIVE' || candidate.priceLevel === 'PRICE_LEVEL_MODERATE')
  ) {
    score += 14;
    reasons.push('Moderate or budget-friendly price tier');
  }
  if (
    mode === 'hidden_gems' &&
    candidate.rating !== null &&
    candidate.rating >= 4.2 &&
    (candidate.userRatingCount ?? 0) < 250
  ) {
    score += 16;
    reasons.push('High rating with smaller review footprint');
  }
  if (mode === 'local_favorites' && (candidate.userRatingCount ?? 0) >= 200) {
    score += 12;
    reasons.push('Well-reviewed local favorite');
  }

  const distanceMeters =
    refLat !== undefined && refLng !== undefined && candidate.latitude !== null && candidate.longitude !== null
      ? haversineMeters(refLat, refLng, candidate.latitude, candidate.longitude)
      : null;

  return {
    ...candidate,
    distanceMeters,
    compatibilityScore: Math.max(20, Math.min(98, score)),
    compatibilityReason:
      reasons[0] ?? (candidate.primaryCuisine ? `${candidate.primaryCuisine} option` : 'Nearby restaurant match'),
  };
}

restaurantRoutes.get('/search', async (c) => {
  const user = c.get('user');
  const q = c.req.query('q')?.trim() ?? '';
  const latStr = c.req.query('lat');
  const lngStr = c.req.query('lng');
  const radius = Math.min(50000, Math.max(100, Number(c.req.query('radius') || 1500)));
  const openNow = c.req.query('openNow') === 'true';
  const mode = (c.req.query('mode') || 'best_for_me') as DiscoveryMode;
  const priceFilter = c.req.query('priceLevel');
  const familyOnly = c.req.query('familyFriendly') === 'true';

  const lat = latStr ? Number(latStr) : undefined;
  const lng = lngStr ? Number(lngStr) : undefined;

  try {
    const rawPlaces = q
      ? await searchTextPlaces(c.env, user.id, {
          textQuery: q,
          lat: Number.isFinite(lat) ? lat : undefined,
          lng: Number.isFinite(lng) ? lng : undefined,
          radiusMeters: radius,
          openNow,
          maxResults: 15,
        })
      : Number.isFinite(lat) && Number.isFinite(lng)
        ? await searchNearbyPlaces(c.env, user.id, {
            lat: lat!,
            lng: lng!,
            radiusMeters: radius,
            maxResults: 15,
          })
        : [];

    if (!q && (!Number.isFinite(lat) || !Number.isFinite(lng))) {
      return c.json({ error: 'Provide a search query (`q`) or GPS coordinates (`lat`, `lng`).' }, 400);
    }

    const defaultProf = await c.env.DB.prepare(
      'SELECT id FROM profiles WHERE user_id = ? AND is_default = 1 LIMIT 1',
    )
      .bind(user.id)
      .first<{ id: string }>();
    const cuisines = defaultProf
      ? (await loadProfileExplicitAndLearned(c.env.DB, defaultProf.id)).explicit.favoriteCuisines
      : [];

    let results = rawPlaces.map((p) => scoreDiscoveryCandidate(p, cuisines, mode, lat, lng));
    if (priceFilter) results = results.filter((r) => r.priceLevel === priceFilter);
    if (familyOnly) results = results.filter((r) => r.goodForChildren !== false);
    if (mode === 'surprise_me') {
      results.sort((a, b) => a.googlePlaceId.localeCompare(b.googlePlaceId));
    } else {
      results.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
    }

    return c.json({ results, mode });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    console.error(JSON.stringify({ message: 'restaurant search failed', err: err instanceof Error ? err.message : String(err) }));
    return c.json({ error: 'Restaurant search failed. Please try again.' }, 502);
  }
});

restaurantRoutes.post('/parse-maps-url', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => null)) as { url?: string } | null;
  if (!body?.url) return c.json({ error: 'URL is required' }, 400);

  const parsed = parseRestaurantMapUrl(body.url);
  if (!parsed.valid) {
    return c.json({ parsed, candidates: [] }, 400);
  }
  if (parsed.provider === 'naver_map' || parsed.provider === 'kakao_map' || parsed.isShortLink) {
    return c.json({ parsed, candidates: [] }, 200);
  }

  let candidates: PlaceCandidate[] = [];
  if (parsed.query) {
    try {
      candidates = await searchTextPlaces(c.env, user.id, {
        textQuery: parsed.query,
        lat: parsed.lat ?? undefined,
        lng: parsed.lng ?? undefined,
        maxResults: 6,
      });
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        return c.json({ parsed, candidates: [], notice: err.message, code: err.code });
      }
      if (err instanceof BudgetExceededError) {
        return c.json({ error: err.message, code: err.code }, 429);
      }
    }
  }

  return c.json({ parsed, candidates });
});

restaurantRoutes.post('/identify-storefront', async (c) => {
  const user = c.get('user');
  const allowed = await checkRateLimit(c, 'storefront', user.id, 10, 60);
  if (!allowed) return c.json({ error: 'Too many requests. Please wait a minute.' }, 429);

  const body = (await c.req.json().catch(() => null)) as {
    imageBase64?: string;
    mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null;

  if (!body?.imageBase64 || !body?.mimeType) {
    return c.json({ error: 'imageBase64 and mimeType are required' }, 400);
  }
  const bytes = decodeBase64ToBytes(body.imageBase64);
  if (!validateImageMagicBytes(bytes, body.mimeType)) {
    return c.json({ error: 'Invalid or oversized storefront image' }, 400);
  }

  try {
    const detection = await identifyStorefrontFromImage(c.env, user.id, body.imageBase64, body.mimeType);
    return c.json({ detection });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    return c.json({ error: 'Could not read storefront signage' }, 502);
  }
});

restaurantRoutes.get('/', async (c) => {
  const user = c.get('user');
  const res = await c.env.DB.prepare(
    'SELECT * FROM restaurants WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30',
  )
    .bind(user.id)
    .all<Record<string, unknown>>();
  return c.json({ restaurants: (res.results ?? []).map(mapRestaurantRow) });
});

restaurantRoutes.post('/', async (c) => {
  const user = c.get('user');
  const parsed = confirmBranchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid restaurant data', issues: parsed.error.issues }, 400);
  }
  const d = parsed.data;

  if (d.googlePlaceId) {
    const existing = await c.env.DB.prepare(
      'SELECT * FROM restaurants WHERE user_id = ? AND google_place_id = ? LIMIT 1',
    )
      .bind(user.id, d.googlePlaceId)
      .first<Record<string, unknown>>();
    if (existing) {
      return c.json({ restaurant: mapRestaurantRow(existing) });
    }
  } else if (d.externalPlaceId) {
    const existingExt = await c.env.DB.prepare(
      'SELECT * FROM restaurants WHERE user_id = ? AND external_place_id = ? LIMIT 1',
    )
      .bind(user.id, d.externalPlaceId)
      .first<Record<string, unknown>>();
    if (existingExt) {
      return c.json({ restaurant: mapRestaurantRow(existingExt) });
    }
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO restaurants (
      id, user_id, google_place_id, external_map_provider, external_place_id, external_map_uri,
      name, native_name, branch_label, formatted_address,
      city, country_code, primary_cuisine, price_level,
      google_maps_uri, website_uri, verified_branch
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      d.googlePlaceId ?? null,
      d.externalMapProvider ?? null,
      d.externalPlaceId ?? null,
      sanitizeExternalUrl(d.externalMapUri),
      d.name,
      d.nativeName ?? null,
      d.branchLabel ?? null,
      d.formattedAddress ?? null,
      d.city ?? null,
      d.countryCode ?? 'JP',
      d.primaryCuisine ?? null,
      d.priceLevel ?? null,
      sanitizeExternalUrl(d.googleMapsUri),
      sanitizeExternalUrl(d.websiteUri),
      d.verifiedBranch ? 1 : 0,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<Record<string, unknown>>();
  return c.json({ restaurant: row ? mapRestaurantRow(row) : null }, 201);
});

restaurantRoutes.post('/:id/research', async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as {
    targetLanguage?: 'en' | 'vi';
    dishNamesHint?: string[];
  };

  const rRow = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(restaurantId, user.id)
    .first<Record<string, unknown>>();
  if (!rRow) return c.json({ error: 'Restaurant not found' }, 404);

  const settings = await getUserSettings(c.env.DB, user.id, c.env);
  if (!settings.enableRestaurantResearch) {
    return c.json(
      {
        error: 'Restaurant web research is disabled in My Taste > Settings. Menu-only recommendations remain active.',
        code: 'research_disabled',
      },
      403,
    );
  }

  const allowed = await checkRateLimit(c, 'research', user.id, 8, 60);
  if (!allowed) return c.json({ error: 'Too many research requests. Please wait a minute.' }, 429);

  try {
    const restaurant = mapRestaurantRow(rRow);
    // Ephemeral request-memory ResearchBundle — zero third-party D1 persistence by default.
    const research = await executeRestaurantResearch(c.env, user.id, restaurant, {
      targetLanguage: body.targetLanguage ?? settings.translationLanguage,
      dishNamesHint: body.dishNamesHint,
    });
    return c.json({ research, ephemeral: true });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    console.error(JSON.stringify({ message: 'research failed', err: err instanceof Error ? err.message : String(err) }));
    return c.json({ error: 'External research failed; menu-only recommendations remain available.' }, 502);
  }
});
