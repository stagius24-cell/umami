import { Hono } from 'hono';
import type { WorkerEnv, AppVariables } from '../env';
import {
  createMealRatingSchema,
  deleteMealRatingSchema,
  updateMealRatingSchema,
} from '../../shared/schemas/meals';
import type { MealRatingRecord, NormalizedDishAttributes } from '../../shared/types/domain';
import { normalizeDishAttributes, resolveCanonicalDish } from '../../shared/engine/normalization';
import { LEARNING_ALGORITHM_VERSION } from '../../shared/engine/tasteLearning';
import {
  mapDishRow,
  mapMealRatingRow,
  rebuildAndPersistProfileTaste,
} from '../services/db';
import { decodeBase64ToBytes, storeUserImage, validateImageMagicBytes } from '../services/media';
import { csvCell } from '../middleware/security';

export const diaryRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

async function checkMutationIdempotency(
  db: D1Database,
  userId: string,
  mutationId: string | undefined,
): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (!mutationId) return null;
  const existing = await db
    .prepare('SELECT response_json FROM mutation_idempotency WHERE user_id = ? AND mutation_id = ?')
    .bind(userId, mutationId)
    .first<{ response_json: string }>();
  if (!existing) return null;
  try {
    return { status: 200, body: { ...JSON.parse(existing.response_json), idempotentReplay: true } };
  } catch {
    return null;
  }
}

async function storeMutationIdempotency(
  db: D1Database,
  userId: string,
  mutationId: string | undefined,
  endpoint: string,
  resourceId: string,
  serverRevision: number,
  body: Record<string, unknown>,
): Promise<void> {
  if (!mutationId) return;
  await db
    .prepare(
      `INSERT OR IGNORE INTO mutation_idempotency (
        user_id, mutation_id, endpoint, resource_id, server_revision, response_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(userId, mutationId, endpoint, resourceId, serverRevision, JSON.stringify(body))
    .run();
}

async function fetchMealRatings(
  db: D1Database,
  userId: string,
  filters: URLSearchParams,
): Promise<MealRatingRecord[]> {
  const clauses = ['m.user_id = ?', 'm.is_deleted = 0'];
  const binds: unknown[] = [userId];

  const profileId = filters.get('profileId');
  if (profileId) {
    clauses.push('m.profile_id = ?');
    binds.push(profileId);
  }
  const country = filters.get('country');
  if (country) {
    clauses.push('UPPER(m.country_code) = UPPER(?)');
    binds.push(country);
  }
  const city = filters.get('city');
  if (city) {
    clauses.push('LOWER(m.city) LIKE LOWER(?)');
    binds.push(`%${city}%`);
  }
  const cuisine = filters.get('cuisine');
  if (cuisine) {
    clauses.push('LOWER(m.cuisine) LIKE LOWER(?)');
    binds.push(`%${cuisine}%`);
  }
  const restaurant = filters.get('restaurant');
  if (restaurant) {
    clauses.push('LOWER(m.restaurant_name) LIKE LOWER(?)');
    binds.push(`%${restaurant}%`);
  }
  const minRating = filters.get('minRating');
  if (minRating && Number(minRating) >= 1) {
    clauses.push('m.rating >= ?');
    binds.push(Number(minRating));
  }
  if (filters.get('wouldOrderAgain') === 'true') {
    clauses.push('m.would_order_again = 1');
  }
  if (filters.get('favorites') === 'true') {
    clauses.push('m.rating >= 4');
  }
  const fromDate = filters.get('from');
  if (fromDate) {
    clauses.push('m.eaten_at >= ?');
    binds.push(fromDate);
  }
  const toDate = filters.get('to');
  if (toDate) {
    clauses.push('m.eaten_at <= ?');
    binds.push(toDate);
  }

  const sql = `
    SELECT m.*, p.name AS profile_name
    FROM meal_ratings m
    LEFT JOIN profiles p ON p.id = m.profile_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY m.eaten_at DESC, m.created_at DESC
    LIMIT 100
  `;

  const res = await db.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  return (res.results ?? []).map(mapMealRatingRow);
}

diaryRoutes.get('/', async (c) => {
  const user = c.get('user');
  const entries = await fetchMealRatings(c.env.DB, user.id, new URL(c.req.url).searchParams);
  return c.json({ entries });
});

diaryRoutes.get('/export', async (c) => {
  const user = c.get('user');
  const url = new URL(c.req.url);
  const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'json';
  const entries = await fetchMealRatings(c.env.DB, user.id, url.searchParams);

  if (format === 'csv') {
    const header = [
      'Date', 'Dish', 'Native Name', 'Canonical Key', 'Restaurant', 'Cuisine', 'City', 'Country',
      'Price', 'Currency', 'Profile', 'Rating', 'Would Order Again', 'Tags', 'Notes', 'Revision',
    ].join(',');
    const rows = entries.map((e) =>
      [
        e.eatenAt,
        e.dishName,
        e.nativeDishName ?? '',
        e.canonicalDishKey ?? '',
        e.restaurantName ?? '',
        e.cuisine ?? '',
        e.city ?? '',
        e.countryCode ?? '',
        e.price ?? '',
        e.currency,
        e.profileName ?? '',
        e.rating,
        e.wouldOrderAgain ? 'yes' : 'no',
        e.tags.join('; '),
        e.notes ?? '',
        e.serverRevision,
      ]
        .map(csvCell)
        .join(','),
    );
    return new Response([header, ...rows].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="umami-food-diary.csv"',
      },
    });
  }

  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), entries }, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="umami-food-diary.json"',
    },
  });
});

diaryRoutes.post('/', async (c) => {
  const user = c.get('user');
  const parsed = createMealRatingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid meal rating payload', issues: parsed.error.issues }, 400);
  }
  const d = parsed.data;

  // Idempotency check prevents double-counting or double-teaching on sync retry.
  const replay = await checkMutationIdempotency(c.env.DB, user.id, d.mutationId);
  if (replay) return c.json(replay.body, 200);

  const ownsProfile = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(d.profileId, user.id)
    .first();
  if (!ownsProfile) return c.json({ error: 'Profile not found' }, 404);

  if (d.restaurantId) {
    const ownsRest = await c.env.DB.prepare('SELECT id FROM restaurants WHERE id = ? AND user_id = ?')
      .bind(d.restaurantId, user.id)
      .first();
    if (!ownsRest) return c.json({ error: 'Restaurant not found' }, 404);
  }

  let photoR2Key: string | null = null;
  if (d.photoBase64 && d.photoMimeType) {
    const bytes = decodeBase64ToBytes(d.photoBase64);
    if (!validateImageMagicBytes(bytes, d.photoMimeType)) {
      return c.json({ error: 'Invalid or oversized meal photo' }, 400);
    }
    try {
      photoR2Key = await storeUserImage(c.env.MEDIA_BUCKET, user.id, 'meals', bytes, d.photoMimeType);
    } catch (err) {
      console.error(JSON.stringify({ message: 'meal photo upload failed', err: String(err) }));
    }
  }

  let attributes: NormalizedDishAttributes = d.attributesSnapshot ?? {
    cuisine: d.cuisine ?? 'japanese',
    ingredients: [],
    confirmedIngredients: [],
    inferredIngredients: [],
    flavors: [],
    textures: [],
  };
  let canonicalKey =
    d.canonicalDishKey ?? resolveCanonicalDish(d.nativeDishName ?? '', d.dishName).canonicalDishKey;

  if (d.dishId) {
    const dRow = await c.env.DB.prepare('SELECT * FROM dishes WHERE id = ? AND user_id = ?')
      .bind(d.dishId, user.id)
      .first<Record<string, unknown>>();
    if (dRow) {
      const mapped = mapDishRow(dRow);
      attributes = mapped.normalizedAttributes ?? normalizeDishAttributes(mapped, d.cuisine ?? 'japanese');
      canonicalKey = mapped.canonicalDishKey ?? canonicalKey;
    }
  }

  const mealId = d.id ?? crypto.randomUUID();
  const serverTimestamp = new Date().toISOString();

  // Handle stable client ID collision cleanly (idempotent retry even without mutationId)
  const existingById = await c.env.DB.prepare(
    'SELECT id, server_revision, user_id FROM meal_ratings WHERE id = ?',
  )
    .bind(mealId)
    .first<{ id: string; server_revision: number; user_id: string }>();

  if (existingById) {
    if (existingById.user_id !== user.id) {
      return c.json({ error: 'Resource ID conflict' }, 409);
    }
    const row = await c.env.DB.prepare(
      'SELECT m.*, p.name AS profile_name FROM meal_ratings m LEFT JOIN profiles p ON p.id = m.profile_id WHERE m.id = ? AND m.user_id = ?',
    )
      .bind(mealId, user.id)
      .first<Record<string, unknown>>();
    const body = { id: mealId, serverRevision: existingById.server_revision, entry: row ? mapMealRatingRow(row) : null, idempotentReplay: true };
    return c.json(body, 200);
  }

  await c.env.DB.prepare(
    `INSERT INTO meal_ratings (
      id, user_id, profile_id, restaurant_id, dish_id, canonical_dish_key,
      dish_name, native_dish_name, restaurant_name, cuisine, city, country_code,
      price, currency, photo_r2_key, eaten_at, rating, would_order_again,
      service_only_issue, tags_json, notes, dish_attribute_snapshot_json,
      algorithm_version, server_revision, is_deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
  )
    .bind(
      mealId,
      user.id,
      d.profileId,
      d.restaurantId ?? null,
      d.dishId ?? null,
      canonicalKey ?? null,
      d.dishName,
      d.nativeDishName ?? null,
      d.restaurantName ?? null,
      d.cuisine ?? attributes.cuisine ?? null,
      d.city ?? null,
      d.countryCode ?? 'JP',
      d.price ?? null,
      d.currency,
      photoR2Key,
      serverTimestamp,
      d.rating,
      d.wouldOrderAgain ? 1 : 0,
      d.serviceOnlyIssue ? 1 : 0,
      JSON.stringify(d.tags),
      d.notes ?? null,
      JSON.stringify(attributes),
      LEARNING_ALGORITHM_VERSION,
      serverTimestamp,
      serverTimestamp,
    )
    .run();

  const rebuilt = await rebuildAndPersistProfileTaste(c.env.DB, user.id, d.profileId);
  const createdRow = await c.env.DB.prepare(
    'SELECT m.*, p.name AS profile_name FROM meal_ratings m LEFT JOIN profiles p ON p.id = m.profile_id WHERE m.id = ? AND m.user_id = ?',
  )
    .bind(mealId, user.id)
    .first<Record<string, unknown>>();

  const responseBody = {
    id: mealId,
    serverRevision: 1,
    activeRatingsCount: rebuilt.activeRatingsCount,
    learnedCount: rebuilt.learned.length,
    entry: createdRow ? mapMealRatingRow(createdRow) : null,
  };

  await storeMutationIdempotency(c.env.DB, user.id, d.mutationId, 'POST /api/diary', mealId, 1, responseBody);
  return c.json(responseBody, 201);
});

diaryRoutes.put('/:id', async (c) => {
  const user = c.get('user');
  const mealId = c.req.param('id');
  const parsed = updateMealRatingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid rating update', issues: parsed.error.issues }, 400);
  }
  const d = parsed.data;

  const replay = await checkMutationIdempotency(c.env.DB, user.id, d.mutationId);
  if (replay) return c.json(replay.body, 200);

  const existing = await c.env.DB.prepare(
    'SELECT m.*, p.name AS profile_name FROM meal_ratings m LEFT JOIN profiles p ON p.id = m.profile_id WHERE m.id = ? AND m.user_id = ?',
  )
    .bind(mealId, user.id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Meal rating not found' }, 404);

  const currentRev = Number(existing.server_revision ?? 1);
  if (currentRev !== d.expectedRevision) {
    return c.json(
      {
        error: 'Conflict: this rating was updated elsewhere. Review the server revision before retrying.',
        code: 'revision_conflict',
        serverRevision: currentRev,
        serverEntry: mapMealRatingRow(existing),
      },
      409,
    );
  }

  const nextRev = currentRev + 1;
  const now = new Date().toISOString();
  const updateRes = await c.env.DB.prepare(
    `UPDATE meal_ratings
     SET rating = ?,
         would_order_again = ?,
         service_only_issue = ?,
         tags_json = ?,
         notes = ?,
         algorithm_version = ?,
         server_revision = ?,
         updated_at = ?
     WHERE id = ? AND user_id = ? AND server_revision = ?`,
  )
    .bind(
      d.rating,
      d.wouldOrderAgain ? 1 : 0,
      d.serviceOnlyIssue ? 1 : 0,
      JSON.stringify(d.tags),
      d.notes !== undefined ? d.notes : (existing.notes ?? null),
      LEARNING_ALGORITHM_VERSION,
      nextRev,
      now,
      mealId,
      user.id,
      currentRev,
    )
    .run();

  if ((updateRes.meta?.changes ?? 0) !== 1) {
    return c.json({ error: 'Concurrent edit conflict', code: 'revision_conflict' }, 409);
  }

  // Recompute learned preferences deterministically from active ratings (100% reversible!).
  const rebuilt = await rebuildAndPersistProfileTaste(c.env.DB, user.id, String(existing.profile_id));
  const updatedRow = await c.env.DB.prepare(
    'SELECT m.*, p.name AS profile_name FROM meal_ratings m LEFT JOIN profiles p ON p.id = m.profile_id WHERE m.id = ? AND m.user_id = ?',
  )
    .bind(mealId, user.id)
    .first<Record<string, unknown>>();

  const responseBody = {
    id: mealId,
    serverRevision: nextRev,
    activeRatingsCount: rebuilt.activeRatingsCount,
    learnedCount: rebuilt.learned.length,
    entry: updatedRow ? mapMealRatingRow(updatedRow) : null,
  };

  await storeMutationIdempotency(c.env.DB, user.id, d.mutationId, 'PUT /api/diary/:id', mealId, nextRev, responseBody);
  return c.json(responseBody);
});

diaryRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const mealId = c.req.param('id');
  const parsed = deleteMealRatingSchema.safeParse(await c.req.json().catch(() => ({})));
  const mutationId = parsed.success ? parsed.data.mutationId : undefined;
  const expectedRevision = parsed.success ? parsed.data.expectedRevision : undefined;

  const replay = await checkMutationIdempotency(c.env.DB, user.id, mutationId);
  if (replay) return c.json(replay.body, 200);

  const existing = await c.env.DB.prepare(
    'SELECT * FROM meal_ratings WHERE id = ? AND user_id = ?',
  )
    .bind(mealId, user.id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Meal rating not found' }, 404);

  const currentRev = Number(existing.server_revision ?? 1);
  if (expectedRevision !== undefined && currentRev !== expectedRevision) {
    return c.json(
      {
        error: 'Conflict: rating revision has changed.',
        code: 'revision_conflict',
        serverRevision: currentRev,
        serverEntry: mapMealRatingRow(existing),
      },
      409,
    );
  }

  if (existing.photo_r2_key) {
    await c.env.MEDIA_BUCKET.delete(String(existing.photo_r2_key)).catch(() => undefined);
  }

  const nextRev = currentRev + 1;
  await c.env.DB.prepare(
    `UPDATE meal_ratings
     SET is_deleted = 1, photo_r2_key = NULL, server_revision = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(nextRev, new Date().toISOString(), mealId, user.id)
    .run();

  // Recompute learned preferences after deletion so deleted ratings leave ZERO trace!
  const rebuilt = await rebuildAndPersistProfileTaste(c.env.DB, user.id, String(existing.profile_id));
  const responseBody = {
    deleted: true,
    id: mealId,
    serverRevision: nextRev,
    activeRatingsCount: rebuilt.activeRatingsCount,
    learnedCount: rebuilt.learned.length,
  };
  await storeMutationIdempotency(c.env.DB, user.id, mutationId, 'DELETE /api/diary/:id', mealId, nextRev, responseBody);
  return c.json(responseBody);
});

diaryRoutes.get('/photo/:mealId', async (c) => {
  const user = c.get('user');
  const meal = await c.env.DB.prepare(
    'SELECT photo_r2_key FROM meal_ratings WHERE id = ? AND user_id = ? AND is_deleted = 0',
  )
    .bind(c.req.param('mealId'), user.id)
    .first<{ photo_r2_key: string | null }>();
  if (!meal?.photo_r2_key) return c.json({ error: 'Not found' }, 404);
  const obj = await c.env.MEDIA_BUCKET.get(meal.photo_r2_key);
  if (!obj) return c.json({ error: 'Not found' }, 404);
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'image/jpeg',
      'Cache-Control': 'private, max-age=86400',
    },
  });
});
