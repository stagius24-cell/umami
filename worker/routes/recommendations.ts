import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import type {
  ExplicitPreferences,
  LearnedPreference,
  Profile,
  RecommendationMode,
  ResearchBundle,
} from '../../shared/types/domain';
import { ephemeralResearchBundleSchema } from '../../shared/schemas/research';
import { rankDishes } from '../../shared/engine/recommendations';
import {
  getUserSettings,
  loadProfileExplicitAndLearned,
  mapDishRow,
  mapProfileRow,
} from '../services/db';

const rankRequestSchema = z.object({
  menuId: z.string().min(1).max(80),
  profileIds: z.array(z.string().min(1).max(80)).min(1).max(8),
  mode: z
    .enum([
      'best_match',
      'most_popular',
      'eat_like_local',
      'best_value',
      'try_something_new',
      'light_meal',
      'quick_meal',
      'family_match',
    ])
    .default('best_match'),
  weights: z
    .object({
      taste: z.number().min(0).max(1),
      reviews: z.number().min(0).max(1),
      popularity: z.number().min(0).max(1),
      value: z.number().min(0).max(1),
    })
    .optional(),
  /** Optional ephemeral research bundle supplied by client after parallel research call. */
  research: ephemeralResearchBundleSchema.nullable().optional(),
  provisional: z.boolean().optional(),
});

export const recommendationRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

// 100% deterministic ranking — ZERO AI API calls, ZERO third-party data persisted to D1.
recommendationRoutes.post('/rank', async (c) => {
  const user = c.get('user');
  const parsed = rankRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid recommendation request', issues: parsed.error.issues }, 400);
  }
  const { menuId, profileIds, mode, weights, research, provisional } = parsed.data;

  const menu = await c.env.DB.prepare('SELECT * FROM menu_scans WHERE id = ? AND user_id = ?')
    .bind(menuId, user.id)
    .first<Record<string, unknown>>();
  if (!menu) return c.json({ error: 'Menu scan not found' }, 404);

  const dishRes = await c.env.DB.prepare('SELECT * FROM dishes WHERE menu_scan_id = ? AND user_id = ?')
    .bind(menuId, user.id)
    .all<Record<string, unknown>>();
  const dishes = (dishRes.results ?? []).map(mapDishRow);

  const profiles: Profile[] = [];
  const explicitMap: Record<string, ExplicitPreferences> = {};
  const learnedMap: Record<string, LearnedPreference[]> = {};

  for (const pid of profileIds) {
    const pRow = await c.env.DB.prepare('SELECT * FROM profiles WHERE id = ? AND user_id = ?')
      .bind(pid, user.id)
      .first<Record<string, unknown>>();
    if (!pRow) continue;
    const prof = mapProfileRow(pRow);
    profiles.push(prof);

    const { explicit, learned } = await loadProfileExplicitAndLearned(c.env.DB, pid);
    explicitMap[pid] = explicit;
    learnedMap[pid] = learned;
  }

  if (profiles.length === 0) {
    return c.json({ error: 'No matching profiles found' }, 404);
  }

  const [settings, ratedRes] = await Promise.all([
    getUserSettings(c.env.DB, user.id, c.env),
    c.env.DB.prepare(
      `SELECT DISTINCT canonical_dish_key FROM meal_ratings
       WHERE user_id = ? AND is_deleted = 0 AND canonical_dish_key IS NOT NULL`,
    )
      .bind(user.id)
      .all<{ canonical_dish_key: string }>(),
  ]);

  let cuisine = 'other';
  if (menu.restaurant_id) {
    const rRow = await c.env.DB.prepare('SELECT primary_cuisine, country_code FROM restaurants WHERE id = ? AND user_id = ?')
      .bind(String(menu.restaurant_id), user.id)
      .first<{ primary_cuisine: string | null; country_code: string | null }>();
    if (rRow?.primary_cuisine) cuisine = rRow.primary_cuisine;
    else if (rRow?.country_code === 'KR') cuisine = 'korean';
    else if (rRow?.country_code === 'JP') cuisine = 'japanese';
    else if (rRow?.country_code === 'VN') cuisine = 'vietnamese';
    else if (rRow?.country_code === 'TH') cuisine = 'thai';
  }
  if (cuisine === 'other') {
    const langLower = String(menu.detected_language ?? '').toLowerCase();
    const currUpper = String(menu.currency ?? '').toUpperCase();
    const allText = dishes.map((d) => `${d.originalName} ${d.translatedName}`).join(' ');
    const hasHangul = /[\uac00-\ud7af]/.test(allText);
    const hasKana = /[\u3040-\u30ff]/.test(allText);
    const hasRomanizedKorean = /\b(sundubu|soondubu|jjigae|jiga|doenjang|dinjang|bulgogi|galbi|bibimbap|naengmyeon|samgyeopsal|moksal|gukbap|seolleongtang|bokkeum|tteokbokki|kimchi|haemul|sogogi|yukgaejang|gamjatang|bossam|kalguksu|pajeon|dakdoritang|gonggibap)\b/i.test(allText);
    const hasRomanizedJapanese = /\b(ramen|udon|soba|tonkatsu|karaage|tempura|gyoza|yakitori|takoyaki|okonomiyaki|donburi|sushi|sashimi|teriyaki|shogayaki|chahan|katsudon|oyakodon)\b/i.test(allText);

    if (langLower.startsWith('ko') || currUpper === 'KRW' || hasHangul || hasRomanizedKorean) {
      cuisine = 'korean';
    } else if (langLower.startsWith('vi') || currUpper === 'VND') {
      cuisine = 'vietnamese';
    } else if (langLower.startsWith('th') || currUpper === 'THB') {
      cuisine = 'thai';
    } else if (langLower.startsWith('ja') || currUpper === 'JPY' || hasKana || hasRomanizedJapanese) {
      cuisine = 'japanese';
    }
  }

  const researchBundle: ResearchBundle | null = research
    ? {
        ...research,
        sources: research.sources.map((s) => ({ ...s })),
        claims: research.claims.map((cl) => ({ ...cl })),
      }
    : null;

  const result = rankDishes({
    dishes,
    profiles,
    explicitMap,
    learnedMap,
    research: researchBundle,
    mode: mode as RecommendationMode,
    weights: weights ?? settings.weights,
    ratedCanonicalKeys: (ratedRes.results ?? []).map((r) => r.canonical_dish_key),
    displayCurrency: settings.displayCurrency,
    cuisine,
    provisional: provisional ?? researchBundle === null,
  });

  return c.json(result);
});
