import { branchPhotos, matchBranchPlacesPhotos } from '../services/dishPhotos';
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
  fetchPlacePhotoMedia,
  getPlacePhotos,
  isValidPlacePhotoForPlace,
  parseRestaurantMapUrl,
  searchNearbyPlaces,
  searchTextPlaces,
  type PlaceCandidate,
} from '../services/places';
import { matchPlacePhotosRequestSchema } from '../../shared/placePhotoMatching';
import {
  scoreDiscoveryCandidate,
  sortDiscoveryCandidates,
} from '../../shared/engine/discovery';
import { normalizeToken } from '../../shared/data/allergens';
import {
  BudgetExceededError,
  ProviderNotConfiguredError,
  identifyStorefrontFromImage,
} from '../services/gemini';
import { executeRestaurantResearch } from '../services/research';
import { inferCityFromAddress, inferCountryCodeFromAddress } from '../../shared/data/mapLinks';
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

    const [defaultProf, savedRows, visitedMealRows] = await Promise.all([
      c.env.DB.prepare('SELECT id FROM profiles WHERE user_id = ? AND is_default = 1 LIMIT 1')
        .bind(user.id)
        .first<{ id: string }>(),
      c.env.DB.prepare('SELECT google_place_id, name FROM restaurants WHERE user_id = ?')
        .bind(user.id)
        .all<{ google_place_id: string | null; name: string }>(),
      c.env.DB.prepare(
        'SELECT DISTINCT restaurant_name FROM meal_ratings WHERE user_id = ? AND is_deleted = 0 AND restaurant_name IS NOT NULL',
      )
        .bind(user.id)
        .all<{ restaurant_name: string }>(),
    ]);

    const profilePrefs = defaultProf
      ? await loadProfileExplicitAndLearned(c.env.DB, defaultProf.id)
      : null;

    const favoriteCuisines = profilePrefs?.explicit.favoriteCuisines ?? [];
    const favoriteDishes = profilePrefs?.explicit.favoriteDishes ?? [];
    const positiveLearnedTerms = (profilePrefs?.learned ?? [])
      .filter((lp) => lp.weight >= 0.2 && ['cuisine', 'category', 'protein', 'cooking_method'].includes(lp.attributeType))
      .map((lp) => lp.attributeValue);

    const visitedPlaceIds = new Set(
      (savedRows.results ?? []).map((r) => r.google_place_id).filter((id): id is string => Boolean(id)),
    );
    const visitedRestaurantNames = new Set(
      [
        ...(savedRows.results ?? []).map((r) => r.name),
        ...(visitedMealRows.results ?? []).map((r) => r.restaurant_name),
      ].map(normalizeToken),
    );

    const NON_DINING_TYPES = [
      'movie_theater',
      'movie theater',
      'cinema',
      'theater',
      'bowling_alley',
      'bowling alley',
      'amusement_park',
      'hotel',
      'lodging',
      'gas_station',
      'grocery_store',
      'supermarket',
      'convenience_store',
      'department_store',
      'shopping_mall',
      'gym',
      'spa',
      'casino',
      'museum',
      'stadium',
      'event_venue',
      'concert_hall',
    ];
    const filteredPlaces = rawPlaces.filter((p) => {
      const cuisine = (p.primaryCuisine ?? '').toLowerCase().replaceAll('_', ' ');
      return !NON_DINING_TYPES.some((term) => cuisine.includes(term.replaceAll('_', ' ')));
    });

    let results = filteredPlaces.map((p) =>
      scoreDiscoveryCandidate(p, {
        favoriteCuisines,
        favoriteDishes,
        positiveLearnedTerms,
        mode,
        refLat: Number.isFinite(lat) ? lat : undefined,
        refLng: Number.isFinite(lng) ? lng : undefined,
        queryHint: q,
        visitedPlaceIds,
        visitedRestaurantNames,
      }),
    );
    if (priceFilter) results = results.filter((r) => r.priceLevel === priceFilter);
    if (familyOnly) results = results.filter((r) => r.goodForChildren !== false);
    results = sortDiscoveryCandidates(results, mode);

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
  const resolvedCountry = inferCountryCodeFromAddress(d.formattedAddress) ?? d.countryCode ?? null;
  const resolvedCity = d.city?.trim() || inferCityFromAddress(d.formattedAddress) || null;
  const healExistingIfNeeded = async (existing: Record<string, unknown>) => {
    const nextCountry =
      resolvedCountry && existing.country_code !== resolvedCountry
        ? resolvedCountry
        : (existing.country_code as string | null);
    const nextCity = resolvedCity && !existing.city ? resolvedCity : (existing.city as string | null);
    const nextAddress =
      d.formattedAddress && !existing.formatted_address
        ? d.formattedAddress
        : (existing.formatted_address as string | null);
    if (
      nextCountry !== existing.country_code ||
      nextCity !== existing.city ||
      nextAddress !== existing.formatted_address
    ) {
      await c.env.DB.prepare(
        `UPDATE restaurants
         SET country_code = ?, city = ?, formatted_address = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(nextCountry, nextCity, nextAddress, new Date().toISOString(), existing.id, user.id)
        .run();
      const refreshed = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
        .bind(existing.id, user.id)
        .first<Record<string, unknown>>();
      if (refreshed) return mapRestaurantRow(refreshed);
    }
    return mapRestaurantRow(existing);
  };

  if (d.googlePlaceId) {
    const existing = await c.env.DB.prepare(
      'SELECT * FROM restaurants WHERE user_id = ? AND google_place_id = ? LIMIT 1',
    )
      .bind(user.id, d.googlePlaceId)
      .first<Record<string, unknown>>();
    if (existing) {
      return c.json({ restaurant: await healExistingIfNeeded(existing) });
    }
  } else if (d.externalPlaceId) {
    const existingExt = await c.env.DB.prepare(
      'SELECT * FROM restaurants WHERE user_id = ? AND external_place_id = ? LIMIT 1',
    )
      .bind(user.id, d.externalPlaceId)
      .first<Record<string, unknown>>();
    if (existingExt) {
      return c.json({ restaurant: await healExistingIfNeeded(existingExt) });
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
      resolvedCity,
      resolvedCountry,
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
    const inferredCountry = inferCountryCodeFromAddress(restaurant.formattedAddress);
    const inferredCity = !restaurant.city ? inferCityFromAddress(restaurant.formattedAddress) : null;
    if ((inferredCountry && inferredCountry !== restaurant.countryCode) || inferredCity) {
      if (inferredCountry) restaurant.countryCode = inferredCountry;
      if (inferredCity) restaurant.city = inferredCity;
      await c.env.DB.prepare(
        'UPDATE restaurants SET country_code = ?, city = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      )
        .bind(restaurant.countryCode, restaurant.city, new Date().toISOString(), restaurant.id, user.id)
        .run();
    }

    // Ephemeral request-memory ResearchBundle — zero third-party D1 persistence by default.
    const researchPromise = executeRestaurantResearch(c.env, user.id, restaurant, {
      targetLanguage: body.targetLanguage ?? settings.translationLanguage,
      dishNamesHint: body.dishNamesHint,
    });
    try {
      c.executionCtx.waitUntil(researchPromise.catch(() => undefined));
    } catch {
      // non-worker test environment without executionCtx
    }
    const { research, placePhotos } = await researchPromise;
    const photos = await branchPhotos(c.env, user.id, restaurant, body.dishNamesHint)
      .catch(() => null);
    return c.json({ research, photos, placePhotos, ephemeral: true });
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

restaurantRoutes.get('/photo-media', async (c) => {
  const user = c.get('user');
  const allowed = await checkRateLimit(c, 'photo_media', user.id, 60, 60);
  if (!allowed) return c.json({ error: 'Too many photo requests. Please wait a minute.' }, 429);

  const photoName = c.req.query('name') ?? '';
  if (!/^places\/[A-Za-z0-9_-]{4,180}\/photos\/[A-Za-z0-9_-]{4,2048}$/.test(photoName)) {
    return c.json({ error: 'Invalid Places photo reference' }, 400);
  }

  try {
    const { body, contentType } = await fetchPlacePhotoMedia(c.env, user.id, photoName, 640);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) return c.json({ error: err.message, code: err.code }, 429);
    return c.json({ error: 'Could not load restaurant photo' }, 502);
  }
});

restaurantRoutes.get('/:id/photos', async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('id');
  const rRow = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(restaurantId, user.id)
    .first<Record<string, unknown>>();
  if (!rRow) return c.json({ error: 'Restaurant not found' }, 404);

  const restaurant = mapRestaurantRow(rRow);
  if (!restaurant.googlePlaceId) {
    return c.json({ photos: [], ephemeral: true, reason: 'no_google_place_id' });
  }

  const allowed = await checkRateLimit(c, 'photo_meta', user.id, 12, 60);
  if (!allowed) return c.json({ error: 'Too many photo requests. Please wait a minute.' }, 429);

  try {
    const photos = await getPlacePhotos(c.env, user.id, restaurant.googlePlaceId, 10);
    return c.json({ photos, ephemeral: true });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    return c.json({ error: 'Could not fetch restaurant photos' }, 502);
  }
});

restaurantRoutes.post('/:id/match-photos', async (c) => {
  const user = c.get('user');
  const restaurantId = c.req.param('id');
  const rRow = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(restaurantId, user.id)
    .first<Record<string, unknown>>();
  if (!rRow) return c.json({ error: 'Restaurant not found' }, 404);

  const settings = await getUserSettings(c.env.DB, user.id, c.env);
  if (!settings.enableRestaurantResearch) {
    return c.json(
      {
        error: 'Restaurant web research is disabled in My Taste > Settings.',
        code: 'research_disabled',
      },
      403,
    );
  }

  const parsed = matchPlacePhotosRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid photo matching request', issues: parsed.error.issues }, 400);
  }

  const restaurant = mapRestaurantRow(rRow);
  if (!restaurant.googlePlaceId) {
    return c.json({ photos: [], matches: [], ephemeral: true, reason: 'no_google_place_id' });
  }

  if (parsed.data.photoNames) {
    for (const name of parsed.data.photoNames) {
      if (!isValidPlacePhotoForPlace(name, restaurant.googlePlaceId)) {
        return c.json({ error: 'Invalid or mismatched Places photo reference for this branch' }, 400);
      }
    }
  }

  const allowed = await checkRateLimit(c, 'match_dish_photos', user.id, 6, 60);
  if (!allowed) return c.json({ error: 'Too many photo matching requests. Please wait a minute.' }, 429);

  try {
    const result = await matchBranchPlacesPhotos(
      c.env,
      user.id,
      restaurant,
      parsed.data.dishes,
      parsed.data.photoNames,
    );
    return c.json({ ...result, ephemeral: true });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    console.error(JSON.stringify({ message: 'match dish photos failed', err: err instanceof Error ? err.message : String(err) }));
    return c.json({ error: 'Could not match branch photos to dishes.' }, 502);
  }
});

const updateRestaurantSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  nativeName: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  formattedAddress: z.string().trim().max(400).nullable().optional(),
  countryCode: z.string().trim().min(2).max(10).optional(),
  primaryCuisine: z.string().trim().max(100).nullable().optional(),
});

restaurantRoutes.patch('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first();
  if (!existing) {
    return c.json({ error: 'Saved place not found' }, 404);
  }
  const parsed = updateRestaurantSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid place update', issues: parsed.error.issues }, 400);
  }
  const current = mapRestaurantRow(existing);
  const input = parsed.data;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE restaurants SET
      name = ?, native_name = ?, city = ?, formatted_address = ?,
      country_code = ?, primary_cuisine = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      input.name ?? current.name,
      input.nativeName === undefined ? current.nativeName : input.nativeName,
      input.city === undefined ? current.city : input.city,
      input.formattedAddress === undefined ? current.formattedAddress : input.formattedAddress,
      (input.countryCode ?? current.countryCode ?? 'US').toUpperCase(),
      input.primaryCuisine === undefined ? current.primaryCuisine : input.primaryCuisine,
      now,
      id,
      user.id,
    )
    .run();
  const updated = await c.env.DB.prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first();
  return c.json({ restaurant: mapRestaurantRow(updated!) });
});

restaurantRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('DELETE FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  if (!res.meta.changes) {
    return c.json({ error: 'Saved place not found' }, 404);
  }
  return c.json({ ok: true });
});


