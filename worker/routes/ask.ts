import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import {
  getUserSettings,
  loadProfileExplicitAndLearned,
  mapDishRow,
} from '../services/db';
import {
  BudgetExceededError,
  ProviderNotConfiguredError,
  askFoodConcierge,
} from '../services/gemini';
import { checkRateLimit } from '../middleware/rateLimit';

const askSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  menuId: z.string().max(80).nullable().optional(),
  restaurantId: z.string().max(80).nullable().optional(),
  profileIds: z.array(z.string().max(80)).max(6).default([]),
  researchSummary: z.string().max(1200).nullable().optional(),
});

export const askRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

askRoutes.post('/', async (c) => {
  const user = c.get('user');
  const allowed = await checkRateLimit(c, 'ask_ai', user.id, 20, 60);
  if (!allowed) return c.json({ error: 'Too many questions in a minute. Please pause briefly.' }, 429);

  const parsed = askSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Please enter a valid question.' }, 400);
  }

  const settings = await getUserSettings(c.env.DB, user.id, c.env);
  const contextSections: string[] = [];
  const contextSummary: string[] = [];

  const profileIds = parsed.data.profileIds;
  const profQuery =
    profileIds.length > 0
      ? c.env.DB.prepare(
          `SELECT id, name, role FROM profiles WHERE user_id = ? AND id IN (${profileIds.map(() => '?').join(',')})`,
        ).bind(user.id, ...profileIds)
      : c.env.DB.prepare('SELECT id, name, role FROM profiles WHERE user_id = ? AND is_default = 1 LIMIT 1').bind(user.id);

  const profRes = await profQuery.all<{ id: string; name: string; role: string }>();
  for (const p of profRes.results ?? []) {
    const { explicit: exp, learned } = await loadProfileExplicitAndLearned(c.env.DB, p.id);
    contextSummary.push(`${p.name} (${p.role})`);
    contextSections.push(
      [
        `PROFILE ${p.name} (${p.role}):`,
        `Likes proteins=${exp.preferredProteins.join(',') || 'any'}, methods=${exp.preferredCookingMethods.join(',') || 'any'}, flavors=${exp.flavorPreferences.join(',') || 'any'}, textures=${exp.texturePreferences.join(',') || 'any'}`,
        `Tolerances(0-5): spice=${exp.spiceTolerance}, sweet=${exp.sweetnessTolerance}, salty=${exp.saltinessTolerance}, rich=${exp.richnessTolerance}`,
        `Dislikes=${exp.dislikedIngredients.join(',') || 'none'}`,
        `STRICT ALLERGIES/AVOID=${[...exp.allergies, ...exp.strictlyAvoided, ...exp.dietaryRestrictions].join(',') || 'none'}`,
        learned.length > 0
          ? `Learned=${learned.slice(0, 6).map((l) => `${l.attributeType}:${l.attributeValue}(${l.weight > 0 ? '+' : ''}${l.weight})`).join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  let restaurantId = parsed.data.restaurantId ?? null;
  if (parsed.data.menuId) {
    const m = await c.env.DB.prepare(
      'SELECT title, restaurant_id, currency, is_dev_fixture FROM menu_scans WHERE id = ? AND user_id = ?',
    )
      .bind(parsed.data.menuId, user.id)
      .first<{ title: string; restaurant_id: string | null; currency: string; is_dev_fixture: number }>();
    if (m) {
      if (!restaurantId && m.restaurant_id) restaurantId = m.restaurant_id;
      const dishRes = await c.env.DB.prepare(
        'SELECT * FROM dishes WHERE menu_scan_id = ? AND user_id = ? LIMIT 25',
      )
        .bind(parsed.data.menuId, user.id)
        .all<Record<string, unknown>>();
      const dishes = (dishRes.results ?? []).map(mapDishRow);
      contextSummary.push(`${dishes.length} menu dishes${m.is_dev_fixture ? ' (Dev Fixture)' : ''}`);
      contextSections.push(
        `ACTIVE MENU (${m.title}):\n` +
          dishes
            .map(
              (d) =>
                `- ${d.originalName} / ${d.translatedName} | ${d.price ?? 'no price'} ${d.currency} | confirmed:[${d.confirmedIngredients.join(',')}] inferred:[${d.inferredIngredients.join(',')}] flavors:[${d.flavorAttributes.join(',')}] allergens:[${d.possibleAllergens.join(',')}]`,
            )
            .join('\n'),
      );
    }
  }

  if (restaurantId) {
    const r = await c.env.DB.prepare(
      'SELECT name, native_name, formatted_address, primary_cuisine FROM restaurants WHERE id = ? AND user_id = ?',
    )
      .bind(restaurantId, user.id)
      .first<{ name: string; native_name: string | null; formatted_address: string | null; primary_cuisine: string | null }>();
    if (r) {
      contextSummary.push(r.name);
      contextSections.push(
        `RESTAURANT: ${r.name}${r.native_name ? ` (${r.native_name})` : ''} | ${r.formatted_address ?? ''} | ${r.primary_cuisine ?? ''}`,
      );
    }
  }

  if (parsed.data.researchSummary) {
    contextSummary.push('ephemeral research summary');
    contextSections.push(`RESEARCH SUMMARY (ephemeral):\n${parsed.data.researchSummary}`);
  }

  // At most 3 recent active meals — never send full diary!
  const mealsRes = await c.env.DB.prepare(
    `SELECT dish_name, rating, would_order_again
     FROM meal_ratings
     WHERE user_id = ? AND is_deleted = 0
     ORDER BY eaten_at DESC LIMIT 3`,
  )
    .bind(user.id)
    .all<{ dish_name: string; rating: number; would_order_again: number }>();

  if ((mealsRes.results ?? []).length > 0) {
    contextSections.push(
      `RECENT MEALS (top 3): ${(mealsRes.results ?? []).map((m) => `${m.dish_name} (${m.rating}/5)`).join('; ')}`,
    );
  }

  try {
    const contextText = contextSections.join('\n\n');
    const { askFoodConciergeWorkersAi, isWorkersAiConfigured } = await import('../services/workersAi');
    if (isWorkersAiConfigured(c.env)) {
      try {
        const freeReply = await askFoodConciergeWorkersAi(c.env, parsed.data.question, contextText);
        return c.json({
          answer: freeReply.answer,
          model: freeReply.model,
          contextUsed: contextSummary,
        });
      } catch (aiErr) {
        const msg = aiErr instanceof Error ? aiErr.message : String(aiErr);
        if (!msg.includes('needs to be run remotely')) {
          throw aiErr;
        }
        // Local dev / test environment without remote Workers AI proxy — fall through to Gemini (or 503 if unconfigured).
      }
    }
    const reply = await askFoodConcierge(
      c.env,
      user.id,
      parsed.data.question,
      contextText,
      settings.uiLanguage,
    );
    return c.json({
      answer: reply.answer,
      model: reply.model,
      contextUsed: contextSummary,
    });
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    console.error(JSON.stringify({ message: 'ask error', err: err instanceof Error ? err.message : String(err) }));
    return c.json({ error: 'Ask AI is temporarily unavailable. Please try again.' }, 502);
  }
});
