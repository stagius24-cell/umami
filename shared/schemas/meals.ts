import { z } from 'zod';

export const feedbackTagSchema = z.enum([
  'great_flavor',
  'perfect_texture',
  'too_salty',
  'too_sweet',
  'too_spicy',
  'too_fatty',
  'too_oily',
  'too_fishy',
  'too_bland',
  'too_chewy',
  'too_expensive',
  'excellent_value',
  'would_order_again',
  'service_issue',
]);

export const attributesSnapshotSchema = z.object({
  cuisine: z.string().max(80).optional(),
  category: z.string().max(80).optional(),
  protein: z.string().max(60).optional(),
  cookingMethod: z.string().max(60).optional(),
  ingredients: z.array(z.string().max(60)).max(30).default([]),
  confirmedIngredients: z.array(z.string().max(60)).max(30).default([]),
  inferredIngredients: z.array(z.string().max(60)).max(30).default([]),
  flavors: z.array(z.string().max(40)).max(15).default([]),
  textures: z.array(z.string().max(40)).max(15).default([]),
  servingTemp: z.string().max(30).optional(),
  spiceLevel: z.enum(['low', 'medium', 'high']).optional(),
  sweetnessLevel: z.enum(['low', 'medium', 'high']).optional(),
  saltinessLevel: z.enum(['low', 'medium', 'high']).optional(),
  richnessLevel: z.enum(['low', 'medium', 'high']).optional(),
  extractionConfidence: z.number().min(0).max(1).optional(),
});

export const createMealRatingSchema = z.object({
  /** Stable client-generated ID for offline creation idempotency */
  id: z.string().min(4).max(100).optional(),
  /** Unique client mutation ID preventing duplicate writes or double-teaching */
  mutationId: z.string().min(4).max(120).optional(),
  profileId: z.string().min(1).max(80),
  restaurantId: z.string().max(80).nullable().optional(),
  dishId: z.string().max(80).nullable().optional(),
  canonicalDishKey: z.string().max(120).nullable().optional(),
  dishName: z.string().trim().min(1).max(200),
  nativeDishName: z.string().max(200).nullable().optional(),
  restaurantName: z.string().max(160).nullable().optional(),
  cuisine: z.string().max(80).nullable().optional(),
  city: z.string().max(80).nullable().optional(),
  countryCode: z.string().max(8).nullable().optional(),
  price: z.number().nonnegative().max(10000000).nullable().optional(),
  currency: z.string().trim().min(1).max(10).default('JPY'),
  eatenAt: z.string().datetime().optional(),
  notes: z.string().max(1200).nullable().optional(),
  photoBase64: z.string().max(6_000_000).optional(),
  photoMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  attributesSnapshot: attributesSnapshotSchema.optional(),
  rating: z.number().int().min(1).max(5),
  wouldOrderAgain: z.boolean().default(false),
  serviceOnlyIssue: z.boolean().default(false),
  tags: z.array(feedbackTagSchema).max(14).default([]),
});

export const updateMealRatingSchema = z.object({
  mutationId: z.string().min(4).max(120).optional(),
  expectedRevision: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  wouldOrderAgain: z.boolean().default(false),
  serviceOnlyIssue: z.boolean().default(false),
  tags: z.array(feedbackTagSchema).max(14).default([]),
  notes: z.string().max(1200).nullable().optional(),
});

export const deleteMealRatingSchema = z.object({
  mutationId: z.string().min(4).max(120).optional(),
  expectedRevision: z.number().int().positive().optional(),
});
