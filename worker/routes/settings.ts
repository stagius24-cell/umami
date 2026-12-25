import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import { currencySchema, languageSchema, themeSchema } from '../../shared/schemas/preferences';
import { getUserSettings, saveUserSettings } from '../services/db';
import { getUsageSummary } from '../services/usage';

const updateSettingsSchema = z.object({
  uiLanguage: languageSchema.optional(),
  translationLanguage: languageSchema.optional(),
  displayCurrency: currencySchema.optional(),
  theme: themeSchema.optional(),
  enableRestaurantResearch: z.boolean().optional(),
  storeMenuImagesR2: z.boolean().optional(),
  menuScanProvider: z.enum(['workers_ai', 'gemini']).optional(),
  weights: z
    .object({
      taste: z.number().min(0).max(1),
      reviews: z.number().min(0).max(1),
      popularity: z.number().min(0).max(1),
      value: z.number().min(0).max(1),
    })
    .optional(),
  dailyBudgetUsd: z.number().min(0.05).max(500).optional(),
  monthlyBudgetUsd: z.number().min(0.5).max(5000).optional(),
});

export const settingsRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

settingsRoutes.get('/', async (c) => {
  const user = c.get('user');
  const [settings, usage] = await Promise.all([
    getUserSettings(c.env.DB, user.id, c.env),
    getUsageSummary(c.env, user.id),
  ]);
  return c.json({
    settings,
    usage,
    providers: {
      geminiConfigured: Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length >= 8),
      placesConfigured: Boolean(c.env.GOOGLE_PLACES_API_KEY && c.env.GOOGLE_PLACES_API_KEY.trim().length >= 8),
      cfAccessConfigured: Boolean(c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD),
      models: {
        lite: c.env.GEMINI_MODEL_LITE || 'gemini-3.5-flash-lite',
        default: c.env.GEMINI_MODEL_DEFAULT || 'gemini-helium',
        pro: c.env.GEMINI_MODEL_PRO || 'gemini-helium',
      },
      globalCaps: {
        dailyUsd: Number(c.env.GLOBAL_DAILY_BUDGET_USD || '5.00'),
        monthlyUsd: Number(c.env.GLOBAL_MONTHLY_BUDGET_USD || '50.00'),
      },
    },
  });
});

settingsRoutes.put('/', async (c) => {
  const user = c.get('user');
  const parsed = updateSettingsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid settings', issues: parsed.error.issues }, 400);
  }
  const current = await getUserSettings(c.env.DB, user.id, c.env);
  const d = parsed.data;

  const w = d.weights ?? current.weights;
  const wSum = w.taste + w.reviews + w.popularity + w.value;
  // Preserve explicit zero weights so UI can test/warn on zero-weight states per v3 Section 9!
  const nextWeights =
    wSum > 0
      ? {
          taste: Math.round((w.taste / wSum) * 100) / 100,
          reviews: Math.round((w.reviews / wSum) * 100) / 100,
          popularity: Math.round((w.popularity / wSum) * 100) / 100,
          value: Math.round((w.value / wSum) * 100) / 100,
        }
      : { taste: 0, reviews: 0, popularity: 0, value: 0 };

  const updated = {
    uiLanguage: d.uiLanguage ?? current.uiLanguage,
    translationLanguage: d.translationLanguage ?? current.translationLanguage,
    displayCurrency: d.displayCurrency ?? current.displayCurrency,
    theme: d.theme ?? current.theme,
    enableRestaurantResearch: d.enableRestaurantResearch ?? current.enableRestaurantResearch,
    storeMenuImagesR2: d.storeMenuImagesR2 ?? current.storeMenuImagesR2,
    menuScanProvider: d.menuScanProvider ?? current.menuScanProvider ?? 'workers_ai',
    weights: nextWeights,
    dailyBudgetUsd: d.dailyBudgetUsd ?? current.dailyBudgetUsd,
    monthlyBudgetUsd: d.monthlyBudgetUsd ?? current.monthlyBudgetUsd,
  };

  await saveUserSettings(c.env.DB, user.id, updated);
  const usage = await getUsageSummary(c.env, user.id);
  return c.json({ settings: updated, usage });
});
