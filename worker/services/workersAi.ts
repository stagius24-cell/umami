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

function parsePriceValue(raw: unknown, currency: string): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^0-9.,]/g, '');
  if (!cleaned) return null;
  // For KRW/JPY/VND (zero-decimal currencies), dots/commas are thousands separators (e.g., "10.000" or "9,000")
  const upper = currency.toUpperCase();
  let normalized = cleaned;
  if (upper === 'KRW' || upper === 'JPY' || upper === 'VND') {
    normalized = cleaned.replace(/[.,]/g, '');
  } else {
    normalized = cleaned.replace(/,/g, '');
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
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

  const imageArray = Array.from(bytes);
  const langName = targetLanguage === 'vi' ? 'Vietnamese' : 'English';

  const prompts = [
    [
      `Extract all dishes and exact numeric prices from this menu image into JSON (translate to ${langName}).`,
      'Keep originalName in the menu script. Translate menuCategory to English.',
      'Start immediately with { and end with }. No prose, no markdown:',
      '{"title":"Menu","detectedLanguage":"ko","currency":"KRW","dishes":[{"originalName":"","translatedName":"","price":9000,"currency":"KRW","menuCategory":"BBQ","protein":"pork","cookingMethod":"grilled"}]}',
    ].join(' '),
    `Return ONLY valid JSON listing every menu item and price (no prose). Format: {"currency":"KRW","dishes":[{"originalName":"name","translatedName":"${langName} name","price":9000,"menuCategory":"Main"}]}`,
  ];

  let res: Record<string, unknown> | undefined;
  let rawText = '';
  let parsed: Record<string, unknown> = {};

  for (const p of prompts) {
    res = await ai.run(VISION_MODEL, {
      image: imageArray,
      prompt: p,
      max_tokens: 1800,
      temperature: 0.05,
    });
    rawText = extractWorkersAiText(res);
    const stripped = rawText.replace(/```(?:json)?/gi, '').trim();
    const objMatch = stripped.match(/\{[\s\S]*\}/);
    const arrMatch = !objMatch ? stripped.match(/\[[\s\S]*\]/) : null;
    parsed = {};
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
    const checkDishes = Array.isArray(parsed.dishes)
      ? parsed.dishes
      : Array.isArray(parsed.items)
        ? parsed.items
        : [];
    if (checkDishes.length > 0) break;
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
      price: parsePriceValue(d.price, defaultCurrency),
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

  // Global 2nd-stage enrichment using free text model (far stronger at JSON, translation & cuisine detection than 11B vision).
  // Works for any cuisine/language without hardcoded dish lists.
  let enrichedDishes = dishes;
  let enrichedLanguage: string | null = null;
  if (dishes.length > 0) {
    try {
      const enrichRes = await enrichDishesWithWorkersAi(ai, dishes, targetLanguage);
      if (enrichRes) {
        enrichedDishes = enrichRes.dishes;
        enrichedLanguage = enrichRes.detectedLanguage;
      }
    } catch (enrichErr) {
      console.warn(
        'Workers AI text enrichment skipped:',
        enrichErr instanceof Error ? enrichErr.message : String(enrichErr),
      );
    }
  }

  const combinedText = enrichedDishes.map((d) => `${d.originalName} ${d.translatedName}`).join(' ');
  const inferredLanguage =
    enrichedLanguage ||
    (typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
      ? parsed.detectedLanguage.trim().toLowerCase()
      : defaultCurrency.toUpperCase() === 'KRW' || /[\uac00-\ud7af]/.test(combinedText)
        ? 'ko'
        : defaultCurrency.toUpperCase() === 'VND'
          ? 'vi'
          : /[\u3040-\u30ff]/.test(combinedText) || defaultCurrency.toUpperCase() === 'JPY'
            ? 'ja'
            : 'en');

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Scanned Menu',
    detectedLanguage: inferredLanguage,
    currency: defaultCurrency,
    dishes: enrichedDishes,
    model: VISION_MODEL,
    rawPreview: enrichedDishes.length === 0 ? (rawText.trim().slice(0, 180) || JSON.stringify(res ?? {}).slice(0, 180)) : undefined,
  };
}

async function enrichDishesWithWorkersAi(
  ai: AiBinding,
  dishes: WorkersAiExtractedDish[],
  targetLanguage: 'en' | 'vi',
): Promise<{ dishes: WorkersAiExtractedDish[]; detectedLanguage: string | null } | null> {
  const langName = targetLanguage === 'vi' ? 'Vietnamese' : 'English';
  const inputList = dishes.map((d, i) => ({
    i,
    originalName: d.originalName,
    translatedName: d.translatedName,
  }));

  const systemPrompt = [
    `You are a culinary menu translator specializing in global cuisines. Translate and describe each menu item into ${langName}.`,
    'Correct misspelled romanizations when obvious (e.g., "Selrengtang" -> "Ox Bone Soup (Seolleongtang)", "Congbijji" -> "Ground Soybean Stew (Kongbiji-jjigae)", "Bukikuk" -> "Dried Pollock Soup").',
    'Write a natural, specific 1-sentence translatedDescription describing what the dish typically is, its cooking style, and key flavor/texture notes. Never just repeat the category name.',
    'Identify the menu detectedLanguage as a 2-letter ISO code (e.g., "ko", "ja", "vi", "th", "zh", "fr", "it", "es", "en").',
    'Put typical/expected ingredients in inferredIngredients (NOT confirmedIngredients, since the menu text does not explicitly list ingredients).',
    'Return ONLY valid JSON with no markdown or prose:',
    '{"detectedLanguage":"ko","dishes":[{"i":0,"translatedName":"...","translatedDescription":"...","menuCategory":"Soups & Stews","protein":"beef","cookingMethod":"boiled","flavorAttributes":["savory"],"textureAttributes":["tender"],"inferredIngredients":["beef bone broth","scallions"]}]}',
  ].join(' ');

  const res = await ai.run(TEXT_MODEL, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(inputList) },
    ],
    max_tokens: 1800,
    temperature: 0.15,
  });

  const rawText = extractWorkersAiText(res);
  const stripped = rawText.replace(/```(?:json)?/gi, '').trim();
  const objMatch = stripped.match(/\{[\s\S]*\}/);
  if (!objMatch) return null;

  const parsed = JSON.parse(objMatch[0]) as {
    detectedLanguage?: unknown;
    dishes?: Array<Record<string, unknown>>;
  };
  if (!Array.isArray(parsed.dishes) || parsed.dishes.length === 0) return null;

  const byIndex = new Map<number, Record<string, unknown>>();
  for (const item of parsed.dishes) {
    if (item && typeof item === 'object' && typeof item.i === 'number') {
      byIndex.set(item.i, item);
    }
  }

  const merged = dishes.map((d, i) => {
    const e = byIndex.get(i);
    if (!e) return d;
    return {
      ...d,
      translatedName:
        typeof e.translatedName === 'string' && e.translatedName.trim()
          ? e.translatedName.trim()
          : d.translatedName,
      translatedDescription:
        typeof e.translatedDescription === 'string' && e.translatedDescription.trim()
          ? e.translatedDescription.trim()
          : d.translatedDescription,
      menuCategory:
        typeof e.menuCategory === 'string' && e.menuCategory.trim()
          ? e.menuCategory.trim()
          : d.menuCategory,
      protein:
        typeof e.protein === 'string' && e.protein.trim()
          ? e.protein.trim().toLowerCase()
          : d.protein,
      cookingMethod:
        typeof e.cookingMethod === 'string' && e.cookingMethod.trim()
          ? e.cookingMethod.trim().toLowerCase()
          : d.cookingMethod,
      flavorAttributes: Array.isArray(e.flavorAttributes) && e.flavorAttributes.length > 0
        ? e.flavorAttributes.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
        : d.flavorAttributes,
      textureAttributes: Array.isArray(e.textureAttributes) && e.textureAttributes.length > 0
        ? e.textureAttributes.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
        : d.textureAttributes,
      inferredIngredients: Array.isArray(e.inferredIngredients) && e.inferredIngredients.length > 0
        ? e.inferredIngredients.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
        : d.inferredIngredients,
    };
  });

  const detectedLanguage =
    typeof parsed.detectedLanguage === 'string' && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(parsed.detectedLanguage.trim())
      ? parsed.detectedLanguage.trim().toLowerCase()
      : null;

  return { dishes: merged, detectedLanguage };
}
