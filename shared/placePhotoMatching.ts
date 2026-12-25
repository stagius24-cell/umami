import { z } from 'zod';

export const PLACE_PHOTO_MATCH_MIN_CONFIDENCE = 0.8;

export const matchPhotoDishSchema = z.object({
  id: z.string().min(1).max(120),
  originalName: z.string().min(1).max(200),
  translatedName: z.string().min(1).max(200),
  menuCategory: z.string().max(120).nullable().optional(),
  protein: z.string().max(80).nullable().optional(),
  cookingMethod: z.string().max(80).nullable().optional(),
});

export type MatchPhotoDishInput = z.infer<typeof matchPhotoDishSchema>;

export const matchPlacePhotosRequestSchema = z.object({
  dishes: z.array(matchPhotoDishSchema).min(1).max(10),
  photoNames: z.array(z.string().min(10).max(2200)).max(8).optional(),
});

export const placePhotoMatchItemSchema = z.object({
  dishId: z.string().min(1).max(120),
  photoIndex: z.number().int().min(0),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(180).default(''),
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
        required: ['dishId', 'photoIndex', 'confidence', 'reason'],
        properties: {
          dishId: { type: 'string' },
          photoIndex: { type: 'integer' },
          confidence: { type: 'number' },
          reason: { type: 'string' },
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
        m.confidence >= minConfidence,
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
