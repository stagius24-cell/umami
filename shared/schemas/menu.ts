import { z } from 'zod';

const coordinate = z.number().int().min(0).max(1000);
export const imageRegionSchema = z.tuple([coordinate, coordinate, coordinate, coordinate])
  .refine(([top, left, bottom, right]) => top < bottom && left < right);

export const extractedDishSchema = z.object({
  originalName: z.string().trim().min(1).max(200),
  translatedName: z.string().trim().min(1).max(200),
  originalDescription: z.string().max(600).nullable().default(null),
  translatedDescription: z.string().max(600).nullable().default(null),
  price: z.number().nonnegative().max(10000000).nullable().default(null),
  currency: z.string().trim().min(1).max(10).default('JPY'),
  menuCategory: z.string().max(100).nullable().default(null),
  portionInfo: z.string().max(120).nullable().default(null),
  confirmedIngredients: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  inferredIngredients: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  protein: z.string().max(60).nullable().default(null),
  cookingMethod: z.string().max(60).nullable().default(null),
  flavorAttributes: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  textureAttributes: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  possibleAllergens: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  dietaryCompatibility: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  extractionConfidence: z.number().min(0).max(1).default(0.5),
  sourceImageRef: z.string().max(120).nullable().catch(null),
  // Invalid optional photo metadata must never discard a readable dish.
  imageRegion: imageRegionSchema.nullable().catch(null),
});

export const extractedMenuResultSchema = z.object({
  detectedRestaurantName: z.string().max(160).nullable().default(null),
  detectedLanguage: z.string().max(32).default('ja'),
  detectedCurrency: z.string().max(10).default('JPY'),
  menuTitle: z.string().max(160).nullable().default(null),
  overallConfidence: z.number().min(0).max(1).default(0.5),
  notes: z.string().max(500).nullable().default(null),
  dishes: z.array(extractedDishSchema).max(150).default([]),
});

export const updateDishSchema = z.object({
  originalName: z.string().trim().min(1).max(200).optional(),
  translatedName: z.string().trim().min(1).max(200).optional(),
  translatedDescription: z.string().max(600).nullable().optional(),
  price: z.number().nonnegative().max(10000000).nullable().optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  menuCategory: z.string().max(100).nullable().optional(),
  portionInfo: z.string().max(120).nullable().optional(),
  confirmedIngredients: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  inferredIngredients: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  protein: z.string().max(60).nullable().optional(),
  cookingMethod: z.string().max(60).nullable().optional(),
  flavorAttributes: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  textureAttributes: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  possibleAllergens: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});

// v3 Section 6 MVP limit: max 4 pages per scan to control token costs.
export const scanMenuRequestSchema = z.object({
  images: z
    .array(
      z.object({
        dataUrlOrBase64: z.string().min(20).max(8_000_000),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        width: z.number().int().positive().max(10000).optional(),
        height: z.number().int().positive().max(10000).optional(),
      }),
    )
    .min(1)
    .max(4),
  targetLanguage: z.enum(['en', 'vi']).default('en'),
  restaurantId: z.string().max(80).nullable().optional(),
  forceRescan: z.boolean().default(false),
  highAccuracy: z.boolean().default(false),
});

export const extractedMenuJsonSchema = {
  type: 'object',
  properties: {
    detectedRestaurantName: { type: ['string', 'null'] },
    detectedLanguage: { type: 'string' },
    detectedCurrency: { type: 'string' },
    menuTitle: { type: ['string', 'null'] },
    overallConfidence: { type: 'number', minimum: 0, maximum: 1 },
    notes: { type: ['string', 'null'] },
    dishes: {
      type: 'array',
      minItems: 1,
      maxItems: 150,
      items: {
        type: 'object',
        properties: {
          originalName: { type: 'string' },
          translatedName: { type: 'string' },
          originalDescription: { type: ['string', 'null'] },
          translatedDescription: { type: ['string', 'null'] },
          price: { type: ['number', 'null'], minimum: 0, maximum: 10000000 },
          currency: { type: 'string' },
          menuCategory: { type: ['string', 'null'] },
          portionInfo: { type: ['string', 'null'] },
          confirmedIngredients: { type: 'array', items: { type: 'string' } },
          inferredIngredients: { type: 'array', items: { type: 'string' } },
          protein: { type: ['string', 'null'] },
          cookingMethod: { type: ['string', 'null'] },
          flavorAttributes: { type: 'array', items: { type: 'string' } },
          textureAttributes: { type: 'array', items: { type: 'string' } },
          possibleAllergens: { type: 'array', items: { type: 'string' } },
          dietaryCompatibility: { type: 'array', items: { type: 'string' } },
          extractionConfidence: { type: 'number', minimum: 0, maximum: 1 },
          imageRegion: {
            type: ['array', 'null'],
            items: { type: 'integer', minimum: 0, maximum: 1000 },
            minItems: 4,
            maxItems: 4,
          },
          sourceImageRef: { type: ['string', 'null'] },
        },
        required: [
          'originalName',
          'translatedName',
          'price',
          'currency',
          'confirmedIngredients',
          'inferredIngredients',
          'flavorAttributes',
          'textureAttributes',
          'possibleAllergens',
          'dietaryCompatibility',
          'extractionConfidence',
        ],
      },
    },
  },
  required: ['detectedLanguage', 'detectedCurrency', 'overallConfidence', 'dishes'],
} as const;
