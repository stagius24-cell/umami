import type { WorkerEnv } from '../env';

const TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

interface AiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

function getAiBinding(env: WorkerEnv): AiBinding | null {
  const ai = (env as unknown as { AI?: AiBinding }).AI;
  return ai && typeof ai.run === 'function' ? ai : null;
}

export function isWorkersAiConfigured(env: WorkerEnv): boolean {
  return getAiBinding(env) !== null;
}

/**
 * Runs Ask AI chat using Cloudflare Workers AI free daily neuron tier.
 */
export async function askFoodConciergeWorkersAi(
  env: WorkerEnv,
  question: string,
  contextText: string,
): Promise<{ answer: string; model: string }> {
  const ai = getAiBinding(env);
  if (!ai) {
    throw new Error('Workers AI binding is not configured.');
  }

  const systemPrompt = [
    'You are Umami, a concise, helpful personal food concierge.',
    'Answer the user question using ONLY the provided restaurant, menu, and taste profile context.',
    'Never fabricate ingredients, prices, or restaurant claims. Be honest if information is missing.',
    'Keep answers short (2-5 sentences) and practical for ordering at a restaurant.',
  ].join(' ');

  const res = await ai.run(TEXT_MODEL, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `${contextText}\n\nUSER QUESTION: ${question}` },
    ],
    max_tokens: 450,
    temperature: 0.3,
  });

  const choices = Array.isArray(res?.choices) ? res.choices : [];
  const firstChoice = choices[0] as { message?: { content?: unknown } } | undefined;
  const answer =
    typeof res?.response === 'string'
      ? res.response.trim()
      : typeof firstChoice?.message?.content === 'string'
        ? firstChoice.message.content.trim()
        : 'Sorry, I could not generate a response right now.';
  return { answer, model: TEXT_MODEL };
}

export interface WorkersAiExtractedDish {
  originalName: string;
  translatedName: string;
  originalDescription: string | null;
  translatedDescription: string | null;
  price: number | null;
  currency: string;
  menuCategory: string | null;
  confirmedIngredients: string[];
  inferredIngredients: string[];
  protein: string | null;
  cookingMethod: string | null;
  flavorAttributes: string[];
  textureAttributes: string[];
  possibleAllergens: string[];
  extractionConfidence: number;
}

/**
 * Lightweight menu extraction via Cloudflare Workers AI vision model (free daily neuron tier).
 * Returns dishes in Umami's normalized schema; defaults gracefully on parse hiccups.
 */
export async function extractMenuWithWorkersAi(
  env: WorkerEnv,
  images: Array<{ base64: string; mimeType: string }>,
  targetLanguage: 'en' | 'vi',
): Promise<{
  title: string;
  detectedLanguage: string;
  currency: string;
  dishes: WorkersAiExtractedDish[];
  model: string;
  rawPreview?: string;
}> {
  const ai = getAiBinding(env);
  if (!ai) {
    throw new Error('Workers AI binding is not configured.');
  }

  const first = images[0];
  if (!first) {
    return { title: 'Scanned Menu', detectedLanguage: 'ja', currency: 'JPY', dishes: [], model: VISION_MODEL };
  }

  const rawBase64 = first.base64
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const paddedBase64 = rawBase64.padEnd(Math.ceil(rawBase64.length / 4) * 4, '=');
  const binary = atob(paddedBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const prompt = [
    `Read this restaurant menu photo and list every dish you can see, translated into ${targetLanguage === 'vi' ? 'Vietnamese' : 'English'}.`,
    'Always translate menuCategory into concise English (e.g., "Soups", "Rice", "Noodles", "Meat", "Drinks").',
    'Output ONLY a single JSON object (no markdown, no explanation):',
    '{"title":"Menu","detectedLanguage":"ja|ko|en|other","currency":"JPY|KRW|USD|VND","dishes":[{"originalName":"...","translatedName":"...","price":null,"currency":"KRW","menuCategory":"..."}]}',
  ].join(' ');

  const res = await ai.run(VISION_MODEL, {
    image: Array.from(bytes),
    prompt,
    max_tokens: 1800,
    temperature: 0.1,
  });

function extractWorkersAiText(res: Record<string, unknown> | undefined): string {
  if (!res) return '';
  if (typeof res.description === 'string') return res.description;
  if (typeof res.response === 'string') return res.response;
  const choices = Array.isArray(res.choices) ? res.choices : [];
  const firstChoice = choices[0] as { message?: { content?: unknown } } | undefined;
  if (typeof firstChoice?.message?.content === 'string') {
    return firstChoice.message.content;
  }
  return '';
}

  const rawText = extractWorkersAiText(res);

  const stripped = rawText.replace(/```(?:json)?/gi, '').trim();
  const objMatch = stripped.match(/\{[\s\S]*\}/);
  const arrMatch = !objMatch ? stripped.match(/\[[\s\S]*\]/) : null;
  let parsed: Record<string, unknown> = {};
  if (objMatch) {
    try {
      parsed = JSON.parse(objMatch[0]) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  } else if (arrMatch) {
    try {
      const arr = JSON.parse(arrMatch[0]);
      if (Array.isArray(arr)) parsed = { dishes: arr };
    } catch {
      parsed = {};
    }
  }

  const rawDishes = Array.isArray(parsed.dishes)
    ? parsed.dishes
    : Array.isArray(parsed.items)
      ? parsed.items
      : [];
  const defaultCurrency = typeof parsed.currency === 'string' ? parsed.currency : 'JPY';
  const dishes: WorkersAiExtractedDish[] = rawDishes
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .map((d) => ({
      originalName: String(d.originalName ?? d.name ?? d.translatedName ?? 'Dish'),
      translatedName: String(d.translatedName ?? d.englishName ?? d.originalName ?? d.name ?? 'Dish'),
      originalDescription: d.originalDescription ? String(d.originalDescription) : null,
      translatedDescription: d.translatedDescription ? String(d.translatedDescription) : null,
      price: typeof d.price === 'number' && Number.isFinite(d.price) ? d.price : null,
      currency: typeof d.currency === 'string' ? d.currency : defaultCurrency,
      menuCategory: d.menuCategory ? String(d.menuCategory) : null,
      confirmedIngredients: Array.isArray(d.confirmedIngredients) ? d.confirmedIngredients.map(String) : [],
      inferredIngredients: Array.isArray(d.inferredIngredients) ? d.inferredIngredients.map(String) : [],
      protein: d.protein ? String(d.protein) : null,
      cookingMethod: d.cookingMethod ? String(d.cookingMethod) : null,
      flavorAttributes: Array.isArray(d.flavorAttributes) ? d.flavorAttributes.map(String) : [],
      textureAttributes: Array.isArray(d.textureAttributes) ? d.textureAttributes.map(String) : [],
      possibleAllergens: Array.isArray(d.possibleAllergens) ? d.possibleAllergens.map(String) : [],
      extractionConfidence: typeof d.extractionConfidence === 'number' ? d.extractionConfidence : 0.7,
    }));

  if (dishes.length === 0) {
    console.warn('Workers AI raw output preview (0 dishes parsed):', rawText.slice(0, 300));
  }

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Scanned Menu',
    detectedLanguage: typeof parsed.detectedLanguage === 'string' ? parsed.detectedLanguage : 'ja',
    currency: defaultCurrency,
    dishes,
    model: VISION_MODEL,
    rawPreview: dishes.length === 0 ? (rawText.trim().slice(0, 180) || JSON.stringify(res ?? {}).slice(0, 180)) : undefined,
  };
}
