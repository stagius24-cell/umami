import { z } from 'zod';

export const evidenceSourceTypeSchema = z.enum([
  'detailed_independent_review',
  'independent_publication',
  'detailed_travel_blog',
  'vague_mention',
  'official_claim',
]);

export const researchClaimSchema = z.object({
  dishName: z.string().trim().min(1).max(160),
  branchConfirmed: z.boolean().default(true),
  sourceType: evidenceSourceTypeSchema.default('vague_mention'),
  sentiment: z.number().min(0).max(100).default(50),
  summary: z.string().trim().min(1).max(400),
  sourceUrl: z.string().url().optional(),
  sourceTitle: z.string().max(160).optional(),
  isOfficialClaim: z.boolean().default(false),
  isExactDishMatch: z.boolean().default(true),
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
  specialties: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  recommendedDishes: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  signatureDishes: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  localSpecialties: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  claims: z.array(researchClaimSchema).max(40).default([]),
  valueObservations: z.string().max(500).nullable().default(null),
  portionObservations: z.string().max(500).nullable().default(null),
  researchConfidence: z.enum(['high', 'medium', 'low', 'insufficient']).default('insufficient'),
  evidenceLimitations: z.string().max(500).nullable().default(null),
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
