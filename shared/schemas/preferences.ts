import { z } from 'zod';

export const stringArrayField = z.array(z.string().trim().min(1).max(80)).max(50).default([]);

export const currencySchema = z.enum(['JPY', 'USD', 'VND', 'EUR', 'GBP', 'KRW', 'THB']);
export const languageSchema = z.enum(['en', 'vi']);
export const themeSchema = z.enum(['system', 'light', 'dark']);
export const profileRoleSchema = z.enum(['primary', 'spouse', 'child', 'companion']);

export const explicitPreferencesSchema = z.object({
  favoriteCuisines: stringArrayField,
  favoriteDishes: stringArrayField,
  preferredProteins: stringArrayField,
  preferredVegetables: stringArrayField,
  preferredCookingMethods: stringArrayField,
  flavorPreferences: stringArrayField,
  texturePreferences: stringArrayField,
  spiceTolerance: z.number().int().min(0).max(5).default(2),
  sweetnessTolerance: z.number().int().min(0).max(5).default(3),
  saltinessTolerance: z.number().int().min(0).max(5).default(3),
  richnessTolerance: z.number().int().min(0).max(5).default(3),
  budgetMin: z.number().nonnegative().max(10000000).nullable().default(null),
  budgetMax: z.number().nonnegative().max(10000000).nullable().default(null),
  budgetCurrency: currencySchema.default('JPY'),
  adventurousness: z.number().int().min(0).max(5).default(3),
  dislikedIngredients: stringArrayField,
  strictlyAvoided: stringArrayField,
  allergies: stringArrayField,
  dietaryRestrictions: stringArrayField,
  rawOnboardingText: z.string().max(2000).nullable().default(null),
});

export const createProfileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  role: profileRoleSchema.default('companion'),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#284638'),
  notes: z.string().max(400).nullable().optional(),
});

export const updateProfileSchema = createProfileSchema.partial();

export const naturalLanguageOnboardingSchema = z.object({
  description: z.string().trim().min(5).max(2000),
  targetLanguage: languageSchema.default('en'),
});

export const overrideLearnedPreferenceSchema = z.object({
  attributeType: z.string().trim().min(1).max(40),
  attributeValue: z.string().trim().min(1).max(80),
  weight: z.number().min(-1).max(1),
  isOverridden: z.boolean().default(true),
});

export const aiParsedPreferencesJsonSchema = {
  type: 'object',
  properties: {
    favoriteCuisines: { type: 'array', items: { type: 'string' } },
    favoriteDishes: { type: 'array', items: { type: 'string' } },
    preferredProteins: { type: 'array', items: { type: 'string' } },
    preferredVegetables: { type: 'array', items: { type: 'string' } },
    preferredCookingMethods: { type: 'array', items: { type: 'string' } },
    flavorPreferences: { type: 'array', items: { type: 'string' } },
    texturePreferences: { type: 'array', items: { type: 'string' } },
    spiceTolerance: { type: 'integer', description: '0 (none) to 5 (very spicy)' },
    sweetnessTolerance: { type: 'integer', description: '0 (dislikes sweet) to 5 (loves sweet)' },
    saltinessTolerance: { type: 'integer', description: '0 (low salt) to 5 (loves salty)' },
    richnessTolerance: { type: 'integer', description: '0 (prefers very light) to 5 (loves rich/fatty)' },
    adventurousness: { type: 'integer', description: '0 (familiar only) to 5 (very adventurous)' },
    dislikedIngredients: { type: 'array', items: { type: 'string' } },
    strictlyAvoided: { type: 'array', items: { type: 'string' } },
    allergies: { type: 'array', items: { type: 'string' } },
    dietaryRestrictions: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
  },
  required: [
    'favoriteCuisines',
    'preferredProteins',
    'preferredCookingMethods',
    'flavorPreferences',
    'texturePreferences',
    'spiceTolerance',
    'sweetnessTolerance',
    'saltinessTolerance',
    'richnessTolerance',
    'adventurousness',
    'dislikedIngredients',
    'strictlyAvoided',
    'allergies',
    'dietaryRestrictions',
  ],
} as const;
