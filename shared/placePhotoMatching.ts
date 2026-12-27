import { z } from 'zod';

export const PLACE_PHOTO_MATCH_MIN_CONFIDENCE = 0.8;
export const PLACE_PHOTO_STRICT_MIN_CONFIDENCE = 0.85;

export const placePhotoCategorySchema = z.enum([
  'single_dish',
  'multi_dish_spread',
  'interior_or_exterior',
  'menu_or_sign',
  'drink',
  'other',
]);

export type PlacePhotoCategory = z.infer<typeof placePhotoCategorySchema>;

export const matchPhotoDishSchema = z.object({
  id: z.string().min(1).max(120),
  originalName: z.string().min(1).max(200),
  translatedName: z.string().min(1).max(200),
  menuCategory: z.string().max(120).nullable().optional(),
  protein: z.string().max(80).nullable().optional(),
  cookingMethod: z.string().max(80).nullable().optional(),
  translatedDescription: z.string().max(240).nullable().optional(),
  confirmedIngredients: z.array(z.string().max(80)).max(8).optional(),
});

export type MatchPhotoDishInput = z.infer<typeof matchPhotoDishSchema>;

export const matchPlacePhotosRequestSchema = z.object({
  dishes: z.array(matchPhotoDishSchema).min(1).max(30),
  photoNames: z.array(z.string().min(10).max(2200)).max(10).optional(),
});

export const placePhotoMatchItemSchema = z.object({
  dishId: z.string().min(1).max(120),
  photoIndex: z.number().int().min(0),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(180).default(''),
  photoCategory: placePhotoCategorySchema.optional(),
});

export const placePhotoMatchOutputSchema = z.object({
  matches: z.array(placePhotoMatchItemSchema).max(10).default([]),
});

export type ValidatedPlacePhotoMatch = z.infer<typeof placePhotoMatchItemSchema>;

export const placePhotoMatchJsonSchema = {
  type: 'object',
  required: ['matches'],
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        required: ['dishId', 'photoIndex', 'confidence', 'reason', 'photoCategory'],
        properties: {
          dishId: { type: 'string' },
          photoIndex: { type: 'integer' },
          confidence: { type: 'number' },
          reason: { type: 'string' },
          photoCategory: {
            type: 'string',
            enum: [
              'single_dish',
              'multi_dish_spread',
              'interior_or_exterior',
              'menu_or_sign',
              'drink',
              'other',
            ],
          },
        },
      },
    },
  },
} as const;

/**
 * Keeps only high-confidence, valid, strictly 1-to-1 dish <-> photo matches.
 */
export function selectValidatedPlacePhotoMatches(
  rawMatches: readonly ValidatedPlacePhotoMatch[],
  validDishIds: ReadonlySet<string>,
  photoCount: number,
  minConfidence = PLACE_PHOTO_MATCH_MIN_CONFIDENCE,
): ValidatedPlacePhotoMatch[] {
  if (photoCount <= 0 || validDishIds.size === 0 || rawMatches.length === 0) return [];

  const eligible = rawMatches
    .filter(
      (m) =>
        validDishIds.has(m.dishId) &&
        Number.isInteger(m.photoIndex) &&
        m.photoIndex >= 0 &&
        m.photoIndex < photoCount &&
        Number.isFinite(m.confidence) &&
        m.confidence >= minConfidence &&
        (m.photoCategory === undefined ||
          m.photoCategory === 'single_dish' ||
          m.photoCategory === 'drink'),
    )
    .sort((a, b) => b.confidence - a.confidence || a.photoIndex - b.photoIndex);

  const usedDishes = new Set<string>();
  const usedPhotos = new Set<number>();
  const selected: ValidatedPlacePhotoMatch[] = [];

  for (const match of eligible) {
    if (usedDishes.has(match.dishId) || usedPhotos.has(match.photoIndex)) continue;
    usedDishes.add(match.dishId);
    usedPhotos.add(match.photoIndex);
    selected.push({
      dishId: match.dishId,
      photoIndex: match.photoIndex,
      confidence: Math.round(match.confidence * 100) / 100,
      reason: match.reason.trim().slice(0, 180),
    });
  }

  return selected;
}
