import { z } from 'zod';

export const evidenceSourceTypeSchema = z.enum([
  'detailed_independent_review',
  'independent_publication',
  'detailed_travel_blog',
  'vague_mention',
  'official_claim',
]);

const cleanStringList = z.preprocess(
  (value) => {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().slice(0, 160))
      .filter((item) => item.length > 0)
      .slice(0, 20);
  },
  z.array(z.string().min(1).max(160)).max(20).default([]),
);

const nullableNote = (maxLen: number) =>
  z
    .string()
    .nullish()
    .transform((v) => {
      const t = v?.trim();
      return t ? t.slice(0, maxLen) : null;
    });

export const researchClaimSchema = z.object({
  dishName: z.string().trim().min(1).transform((s) => s.slice(0, 160)),
  branchConfirmed: z.boolean().nullish().transform((v) => v ?? true),
  sourceType: evidenceSourceTypeSchema.catch('vague_mention'),
  sentiment: z.number().min(0).max(100).catch(50),
  summary: z.string().trim().min(1).transform((s) => s.slice(0, 400)),
  sourceUrl: z.preprocess(
    (v) => (typeof v === 'string' && /^https?:\/\//i.test(v.trim()) ? v.trim() : undefined),
    z.string().url().optional(),
  ),
  sourceTitle: z
    .string()
    .nullish()
    .transform((v) => {
      const t = v?.trim();
      return t ? t.slice(0, 160) : undefined;
    }),
  isOfficialClaim: z.boolean().nullish().transform((v) => v ?? false),
  isExactDishMatch: z.boolean().nullish().transform((v) => v ?? true),
});

export const researchSourceSchema = z.object({
  sourceType: z.enum(['google_places', 'web_grounding', 'official_site']),
  title: z.string().max(200),
  url: z.string().url(),
  language: z.string().max(20).nullable().default(null),
  snippet: z.string().max(400).nullable().default(null),
  retrievedAt: z.string(),
});

export const structuredResearchSchema = z.object({
  specialties: cleanStringList,
  recommendedDishes: cleanStringList,
  signatureDishes: cleanStringList,
  localSpecialties: cleanStringList,
  claims: z.preprocess(
    (value) => (Array.isArray(value) ? value.slice(0, 40) : []),
    z.array(researchClaimSchema).max(40).default([]),
  ),
  valueObservations: nullableNote(500),
  portionObservations: nullableNote(500),
  researchConfidence: z.enum(['high', 'medium', 'low', 'insufficient']).catch('insufficient'),
  evidenceLimitations: nullableNote(500),
});

export const ephemeralResearchBundleSchema = structuredResearchSchema.extend({
  restaurantId: z.string().max(120),
  verifiedBranch: z.boolean().default(false),
  language: z.string().max(20).default('ja'),
  queriesExecuted: z.array(z.string()).max(20).default([]),
  placesReviewSampleNote: z.string().max(400).nullable().default(null),
  searchSuggestionsHtml: z.string().max(16000).nullable().default(null),
  fetchedAt: z.string(),
  sources: z.array(researchSourceSchema).max(40).default([]),
  isDevFixture: z.boolean().optional(),
});

export const structuredResearchJsonSchema = {
  type: 'object',
  properties: {
    specialties: { type: 'array', items: { type: 'string' } },
    recommendedDishes: { type: 'array', items: { type: 'string' } },
    signatureDishes: { type: 'array', items: { type: 'string' } },
    localSpecialties: { type: 'array', items: { type: 'string' } },
    claims: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dishName: { type: 'string' },
          branchConfirmed: { type: 'boolean' },
          sourceType: {
            type: 'string',
            enum: [
              'detailed_independent_review',
              'independent_publication',
              'detailed_travel_blog',
              'vague_mention',
              'official_claim',
            ],
          },
          sentiment: { type: 'number', description: '0 (very negative) to 100 (very positive), 50 neutral' },
          summary: { type: 'string' },
          sourceTitle: { type: ['string', 'null'] },
          isOfficialClaim: { type: 'boolean' },
          isExactDishMatch: { type: 'boolean' },
        },
        required: ['dishName', 'sourceType', 'sentiment', 'summary', 'isOfficialClaim', 'isExactDishMatch'],
      },
    },
    valueObservations: { type: ['string', 'null'] },
    portionObservations: { type: ['string', 'null'] },
    researchConfidence: {
      type: 'string',
      enum: ['high', 'medium', 'low', 'insufficient'],
    },
    evidenceLimitations: { type: ['string', 'null'] },
  },
  required: [
    'specialties',
    'recommendedDishes',
    'signatureDishes',
    'localSpecialties',
    'claims',
    'researchConfidence',
  ],
} as const;
