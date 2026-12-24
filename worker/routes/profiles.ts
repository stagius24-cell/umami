import { Hono } from 'hono';
import type { WorkerEnv, AppVariables } from '../env';
import {
  createProfileSchema,
  explicitPreferencesSchema,
  naturalLanguageOnboardingSchema,
  overrideLearnedPreferenceSchema,
  updateProfileSchema,
} from '../../shared/schemas/preferences';
import type { ProfileWithPreferences } from '../../shared/types/domain';
import { normalizeToken } from '../../shared/data/allergens';
import { LEARNING_ALGORITHM_VERSION } from '../../shared/engine/tasteLearning';
import {
  loadProfileExplicitAndLearned,
  mapProfileRow,
  rebuildAndPersistProfileTaste,
} from '../services/db';
import {
  BudgetExceededError,
  ProviderNotConfiguredError,
  parseNaturalLanguagePreferences,
} from '../services/gemini';
import { checkRateLimit } from '../middleware/rateLimit';
import { buildDefaultExplicitJson } from '../middleware/auth';

export const profileRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

async function loadProfileFull(
  db: D1Database,
  userId: string,
  profileId: string,
): Promise<ProfileWithPreferences | null> {
  const pRow = await db
    .prepare('SELECT * FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, userId)
    .first<Record<string, unknown>>();
  if (!pRow) return null;

  const [{ explicit, learned }, countRow] = await Promise.all([
    loadProfileExplicitAndLearned(db, profileId),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM meal_ratings WHERE profile_id = ? AND user_id = ? AND is_deleted = 0')
      .bind(profileId, userId)
      .first<{ cnt: number }>(),
  ]);

  const totalMealsRated = Number(countRow?.cnt ?? 0);
  const explicitCount =
    explicit.favoriteCuisines.length +
    explicit.preferredProteins.length +
    explicit.preferredCookingMethods.length +
    explicit.flavorPreferences.length +
    explicit.texturePreferences.length +
    explicit.dislikedIngredients.length +
    explicit.allergies.length;
  const learnedEvidence = learned.reduce((acc, l) => acc + l.totalWeight, 0);
  const signalTotal = explicitCount * 0.4 + learnedEvidence;
  const tasteConfidence = Math.round(Math.min(0.98, signalTotal / (3 + signalTotal)) * 100) / 100;

  return {
    ...mapProfileRow(pRow),
    explicit,
    learned,
    totalMealsRated,
    tasteConfidence,
  };
}

profileRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    'SELECT id FROM profiles WHERE user_id = ? ORDER BY is_default DESC, created_at ASC',
  )
    .bind(user.id)
    .all<{ id: string }>();

  const profiles = (
    await Promise.all((rows.results ?? []).map((r) => loadProfileFull(c.env.DB, user.id, r.id)))
  ).filter((p): p is ProfileWithPreferences => p !== null);

  return c.json({ profiles });
});

profileRoutes.post('/', async (c) => {
  const user = c.get('user');
  const parsed = createProfileSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid profile details', issues: parsed.error.issues }, 400);
  }

  const profileId = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO profiles (id, user_id, name, role, avatar_color, is_default, notes) VALUES (?, ?, ?, ?, ?, 0, ?)',
    ).bind(
      profileId,
      user.id,
      parsed.data.name,
      parsed.data.role,
      parsed.data.avatarColor,
      parsed.data.notes ?? null,
    ),
    c.env.DB.prepare(
      `INSERT INTO preferences (id, profile_id, kind, attribute_type, attribute_value, source, value_json)
       VALUES (?, ?, 'explicit', 'profile', 'explicit', 'explicit', ?)`,
    ).bind(crypto.randomUUID(), profileId, buildDefaultExplicitJson()),
  ]);

  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({ profile }, 201);
});

profileRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const profile = await loadProfileFull(c.env.DB, user.id, c.req.param('id'));
  if (!profile) return c.json({ error: 'Profile not found' }, 404);
  return c.json({ profile });
});

profileRoutes.patch('/:id', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!existing) return c.json({ error: 'Profile not found' }, 404);

  const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid profile update', issues: parsed.error.issues }, 400);

  await c.env.DB.prepare(
    `UPDATE profiles
     SET name = COALESCE(?, name),
         role = COALESCE(?, role),
         avatar_color = COALESCE(?, avatar_color),
         notes = COALESCE(?, notes),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      parsed.data.name ?? null,
      parsed.data.role ?? null,
      parsed.data.avatarColor ?? null,
      parsed.data.notes ?? null,
      profileId,
      user.id,
    )
    .run();

  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({ profile });
});

profileRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, is_default FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first<{ id: string; is_default: number }>();
  if (!existing) return c.json({ error: 'Profile not found' }, 404);
  if (existing.is_default) {
    return c.json({ error: 'Cannot delete the default primary profile' }, 400);
  }
  await c.env.DB.prepare('DELETE FROM profiles WHERE id = ? AND user_id = ?').bind(profileId, user.id).run();
  return c.json({ deleted: true });
});

profileRoutes.put('/:id/preferences', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const owns = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!owns) return c.json({ error: 'Profile not found' }, 404);

  const parsed = explicitPreferencesSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid preferences payload', issues: parsed.error.issues }, 400);
  }

  await c.env.DB.prepare(
    `INSERT INTO preferences (
      id, profile_id, kind, attribute_type, attribute_value, source, value_json, algorithm_version, updated_at
    ) VALUES (?, ?, 'explicit', 'profile', 'explicit', 'explicit', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(profile_id, kind, attribute_type, attribute_value) DO UPDATE SET
      value_json = excluded.value_json,
      source = 'explicit',
      updated_at = excluded.updated_at`,
  )
    .bind(crypto.randomUUID(), profileId, JSON.stringify(parsed.data), LEARNING_ALGORITHM_VERSION)
    .run();

  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({ profile });
});

profileRoutes.post('/:id/parse-onboarding', async (c) => {
  const user = c.get('user');
  const allowed = await checkRateLimit(c, 'ai_parse', user.id, 15, 60);
  if (!allowed) return c.json({ error: 'Rate limit reached. Please wait a minute.' }, 429);

  const profileId = c.req.param('id');
  const owns = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!owns) return c.json({ error: 'Profile not found' }, 404);

  const parsed = naturalLanguageOnboardingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Please describe your food preferences in at least 5 characters.' }, 400);
  }

  try {
    const result = await parseNaturalLanguagePreferences(
      c.env,
      user.id,
      parsed.data.description,
      parsed.data.targetLanguage,
    );
    return c.json(result);
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    console.error(JSON.stringify({ message: 'parse-onboarding error', err: err instanceof Error ? err.message : String(err) }));
    return c.json({ error: 'Failed to parse taste description. You can also fill preferences manually.' }, 502);
  }
});

profileRoutes.put('/:id/learned', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const owns = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!owns) return c.json({ error: 'Profile not found' }, 404);

  const parsed = overrideLearnedPreferenceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid override payload' }, 400);

  const attrVal = normalizeToken(parsed.data.attributeValue);
  await c.env.DB.prepare(
    `INSERT INTO preferences (
      id, profile_id, kind, attribute_type, attribute_value, source,
      weight, total_weight, weighted_signal_sum, disagreement, evidence_count, confidence,
      is_overridden, algorithm_version, updated_at
    ) VALUES (?, ?, 'learned', ?, ?, 'user_override', ?, 0, 0, 0, 1, 1.0, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(profile_id, kind, attribute_type, attribute_value) DO UPDATE SET
      weight = excluded.weight,
      confidence = 1.0,
      source = 'user_override',
      is_overridden = excluded.is_overridden,
      updated_at = excluded.updated_at`,
  )
    .bind(
      crypto.randomUUID(),
      profileId,
      parsed.data.attributeType,
      attrVal,
      parsed.data.weight,
      parsed.data.isOverridden ? 1 : 0,
      LEARNING_ALGORITHM_VERSION,
    )
    .run();

  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({ profile });
});

profileRoutes.delete('/:id/learned', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const owns = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!owns) return c.json({ error: 'Profile not found' }, 404);

  await c.env.DB.prepare("DELETE FROM preferences WHERE profile_id = ? AND kind = 'learned'")
    .bind(profileId)
    .run();

  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({ profile });
});

profileRoutes.post('/:id/rebuild-taste', async (c) => {
  const user = c.get('user');
  const profileId = c.req.param('id');
  const owns = await c.env.DB.prepare('SELECT id FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, user.id)
    .first();
  if (!owns) return c.json({ error: 'Profile not found' }, 404);

  const rebuilt = await rebuildAndPersistProfileTaste(c.env.DB, user.id, profileId);
  const profile = await loadProfileFull(c.env.DB, user.id, profileId);
  return c.json({
    profile,
    activeRatingsCount: rebuilt.activeRatingsCount,
    algorithmVersion: LEARNING_ALGORITHM_VERSION,
  });
});
