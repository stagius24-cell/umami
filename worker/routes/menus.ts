import { findExample } from '../../shared/commonsPhotos';
import { Hono } from 'hono';
import type { WorkerEnv, AppVariables } from '../env';
import { scanMenuRequestSchema, updateDishSchema } from '../../shared/schemas/menu';
import {
  DEV_FIXTURE_DISHES,
  DEV_FIXTURE_KR_DISHES,
  DEV_FIXTURE_KR_RESTAURANT,
  DEV_FIXTURE_RESTAURANT,
  buildDevFixtureResearch,
  type DevFixturePreset,
} from '../../shared/data/sampleFixtures';
import { normalizeDishAttributes, resolveCanonicalDish } from '../../shared/engine/normalization';
import { getUserSettings, mapDishRow, mapRestaurantRow } from '../services/db';
import { decodeBase64ToBytes, storeUserImage, validateImageMagicBytes } from '../services/media';
import {
  BudgetExceededError,
  ProviderNotConfiguredError,
  extractMenuFromImages,
  IncompleteMenuError,
} from '../services/gemini';
import { sha256Hex } from '../middleware/security';
import { checkRateLimit } from '../middleware/rateLimit';

export const menuRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

async function loadMenuWithDishes(db: D1Database, userId: string, menuScanId: string) {
  const m = await db
    .prepare('SELECT * FROM menu_scans WHERE id = ? AND user_id = ?')
    .bind(menuScanId, userId)
    .first<Record<string, unknown>>();
  if (!m) return null;

  const dishRes = await db
    .prepare('SELECT * FROM dishes WHERE menu_scan_id = ? AND user_id = ? ORDER BY created_at ASC')
    .bind(menuScanId, userId)
    .all<Record<string, unknown>>();

  let restaurant = null;
  if (m.restaurant_id) {
    const rRow = await db
      .prepare('SELECT * FROM restaurants WHERE id = ? AND user_id = ?')
      .bind(String(m.restaurant_id), userId)
      .first<Record<string, unknown>>();
    if (rRow) restaurant = mapRestaurantRow(rRow);
  }

  let imageRefs: string[] = [];
  try {
    const parsed = JSON.parse(String(m.image_refs_json ?? '[]'));
    if (Array.isArray(parsed)) imageRefs = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    imageRefs = [];
  }

  return {
    menu: {
      id: String(m.id),
      restaurantId: m.restaurant_id ? String(m.restaurant_id) : null,
      title: String(m.title),
      detectedLanguage: m.detected_language ? String(m.detected_language) : null,
      targetLanguage: String(m.target_language ?? 'en'),
      currency: String(m.currency ?? 'JPY'),
      pageCount: Number(m.page_count ?? 1),
      imageSetHash: m.image_set_hash ? String(m.image_set_hash) : null,
      imageRefs,
      extractionModel: m.extraction_model ? String(m.extraction_model) : null,
      extractionConfidence: m.extraction_confidence === null ? null : Number(m.extraction_confidence),
      isDevFixture: Boolean(m.is_dev_fixture),
      rawNotes: m.raw_notes ? String(m.raw_notes) : null,
      createdAt: String(m.created_at),
      updatedAt: String(m.updated_at),
      dishes: (dishRes.results ?? []).map(mapDishRow),
    },
    restaurant,
    // Third-party research is strictly ephemeral request-memory (never persisted in D1 by default).
    research:
      Boolean(m.is_dev_fixture) && restaurant
        ? buildDevFixtureResearch(
            restaurant.id,
            restaurant.countryCode === 'KR' ? 'kr_seoul' : 'jp_izakaya',
          )
        : null,
  };
}

menuRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT m.*, (SELECT COUNT(*) FROM dishes d WHERE d.menu_scan_id = m.id) AS dish_count
     FROM menu_scans m WHERE m.user_id = ? ORDER BY m.created_at DESC LIMIT 30`,
  )
    .bind(user.id)
    .all<Record<string, unknown>>();

  return c.json({
    menus: (rows.results ?? []).map((m) => ({
      id: String(m.id),
      restaurantId: m.restaurant_id ? String(m.restaurant_id) : null,
      title: String(m.title),
      detectedLanguage: m.detected_language ? String(m.detected_language) : null,
      targetLanguage: String(m.target_language ?? 'en'),
      currency: String(m.currency ?? 'JPY'),
      pageCount: Number(m.page_count ?? 1),
      extractionConfidence: m.extraction_confidence === null ? null : Number(m.extraction_confidence),
      isDevFixture: Boolean(m.is_dev_fixture),
      dishCount: Number(m.dish_count ?? 0),
      createdAt: String(m.created_at),
    })),
  });
});

menuRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const loaded = await loadMenuWithDishes(c.env.DB, user.id, c.req.param('id'));
  if (!loaded) return c.json({ error: 'Menu scan not found' }, 404);
  return c.json(loaded);
});

menuRoutes.post('/scan', async (c) => {
  const user = c.get('user');
  const allowed = await checkRateLimit(c, 'menu_scan', user.id, 10, 60);
  if (!allowed) return c.json({ error: 'Too many scans in a short window. Please wait a minute.' }, 429);

  const parsed = scanMenuRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid menu scan payload (MVP limit: 1 to 4 pages per scan).', issues: parsed.error.issues },
      400,
    );
  }

  const { images, targetLanguage, restaurantId, forceRescan, highAccuracy } = parsed.data;

  if (restaurantId) {
    const ownsRest = await c.env.DB.prepare('SELECT id FROM restaurants WHERE id = ? AND user_id = ?')
      .bind(restaurantId, user.id)
      .first();
    if (!ownsRest) return c.json({ error: 'Restaurant not found' }, 404);
  }

  const validatedImages: Array<{
    bytes: Uint8Array;
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    sha256: string;
  }> = [];

  for (const img of images) {
    const bytes = decodeBase64ToBytes(img.dataUrlOrBase64);
    if (!validateImageMagicBytes(bytes, img.mimeType)) {
      return c.json({ error: 'One or more uploaded images are invalid or exceed the 4 MB limit.' }, 400);
    }
    validatedImages.push({
      bytes,
      base64: img.dataUrlOrBase64,
      mimeType: img.mimeType,
      sha256: await sha256Hex(bytes),
    });
  }

  const combinedHash = await sha256Hex(
    `${targetLanguage}:${validatedImages.map((i) => i.sha256).sort().join('|')}`,
  );

  if (!forceRescan) {
    const cached = await c.env.DB.prepare(
      'SELECT id FROM menu_scans WHERE user_id = ? AND image_set_hash = ? ORDER BY created_at DESC LIMIT 1',
    )
      .bind(user.id, combinedHash)
      .first<{ id: string }>();
    if (cached) {
      const loaded = await loadMenuWithDishes(c.env.DB, user.id, cached.id);
      if (loaded) return c.json({ ...loaded, cacheHit: true });
    }
  }

  const scanSettings = await getUserSettings(c.env.DB, user.id, c.env);
  let extraction;
  try {
    const preferredProvider = scanSettings.menuScanProvider ?? 'workers_ai';
    const { extractMenuWithWorkersAi, isWorkersAiConfigured } = await import('../services/workersAi');
    let workersAiError: string | null = null;
    if (preferredProvider === 'workers_ai' && isWorkersAiConfigured(c.env)) {
      try {
        const freeRes = await extractMenuWithWorkersAi(
          c.env,
          validatedImages.map((img) => ({ base64: img.base64, mimeType: img.mimeType })),
          targetLanguage,
        );
        if (freeRes.dishes.length > 0) {
          extraction = {
            data: {
              detectedLanguage: freeRes.detectedLanguage,
              detectedRestaurantName: freeRes.title,
              detectedCurrency: freeRes.currency,
              overallConfidence: 0.7,
              notes: null,
              dishes: freeRes.dishes.map((d) => ({
                originalName: d.originalName,
                translatedName: d.translatedName,
                originalDescription: d.originalDescription,
                translatedDescription: d.translatedDescription,
                price: d.price,
                currency: d.currency,
                menuCategory: d.menuCategory,
                portionInfo: null,
                confirmedIngredients: d.confirmedIngredients,
                inferredIngredients: d.inferredIngredients,
                protein: d.protein,
                cookingMethod: d.cookingMethod,
                flavorAttributes: d.flavorAttributes,
                textureAttributes: d.textureAttributes,
                possibleAllergens: d.possibleAllergens,
                dietaryCompatibility: [],
                extractionConfidence: d.extractionConfidence,
                sourceImageRef: 'page-1',
                imageRegion: null,
              })),
            },
            model: freeRes.model,
            escalated: false,
          };
        } else {
          workersAiError = freeRes.rawPreview
            ? `Free Workers AI returned 0 dishes. Raw: ${freeRes.rawPreview}`
            : 'Free Workers AI returned 0 dishes for this image.';
          console.warn(workersAiError, 'Falling back to Gemini.');
        }
      } catch (aiErr) {
        workersAiError = aiErr instanceof Error ? aiErr.message : String(aiErr);
        console.warn('Workers AI menu scan failed; falling back to Gemini:', workersAiError);
      }
    }
    if (!extraction) {
      try {
        extraction = await extractMenuFromImages(
          c.env,
          user.id,
          validatedImages.map((img, i) => ({
            base64: img.base64,
            mimeType: img.mimeType,
            ref: `page-${i + 1}`,
          })),
          targetLanguage,
          highAccuracy,
        );
      } catch (geminiErr) {
        if (geminiErr instanceof BudgetExceededError && workersAiError) {
          return c.json(
            {
              error: `Free Workers AI failed (${workersAiError}). Gemini fallback blocked: ${geminiErr.message}`,
              code: geminiErr.code,
            },
            429,
          );
        }
        throw geminiErr;
      }
    }
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return c.json({ error: err.message, code: err.code }, 503);
    }
    if (err instanceof BudgetExceededError) {
      return c.json({ error: err.message, code: err.code }, 429);
    }
    if (err instanceof IncompleteMenuError) {
      return c.json({ code: 'menu_incomplete', error: 'Incomplete menu response. Scan a smaller section at a time.' }, 502);
    }
    console.error('Menu scan failed', err instanceof Error ? err.name : 'unknown');
    return c.json({ error: 'The menu service could not finish the scan. Please try again later.' }, 502);
  }

  const settings = await getUserSettings(c.env.DB, user.id, c.env);
  const imageRefs: string[] = [];
  if (settings.storeMenuImagesR2) {
    for (const img of validatedImages) {
      try {
        const key = await storeUserImage(c.env.MEDIA_BUCKET, user.id, 'menus', img.bytes, img.mimeType);
        imageRefs.push(key);
      } catch (err) {
        console.error(JSON.stringify({ message: 'optional r2 upload failed', err: String(err) }));
      }
    }
  }

  const menuScanId = crypto.randomUUID();
  const now = new Date().toISOString();
  const title =
    extraction.data.menuTitle ||
    extraction.data.detectedRestaurantName ||
    `Scanned Menu (${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO menu_scans (
        id, user_id, restaurant_id, title, detected_language, target_language,
        currency, page_count, image_set_hash, image_refs_json,
        extraction_model, extraction_confidence, is_dev_fixture, raw_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).bind(
      menuScanId,
      user.id,
      restaurantId ?? null,
      title,
      extraction.data.detectedLanguage,
      targetLanguage,
      extraction.data.detectedCurrency,
      validatedImages.length,
      combinedHash,
      JSON.stringify(imageRefs),
      extraction.model,
      extraction.data.overallConfidence,
      extraction.data.notes ?? null,
    ),
  ];

  let defaultCuisine = 'other';
  const langLower = (extraction.data.detectedLanguage ?? '').toLowerCase();
  const currUpper = (extraction.data.detectedCurrency ?? '').toUpperCase();
  const allDishText = extraction.data.dishes.map((d) => `${d.originalName} ${d.translatedName}`).join(' ');
  const hasHangul = /[\uac00-\ud7af]/.test(allDishText);
  const hasKana = /[\u3040-\u30ff]/.test(allDishText);
  const hasRomanizedKorean = /\b(sundubu|soondubu|jjigae|jiga|doenjang|dinjang|bulgogi|galbi|bibimbap|naengmyeon|samgyeopsal|moksal|gukbap|seolleongtang|bokkeum|tteokbokki|kimchi|haemul|sogogi|yukgaejang|gamjatang|bossam|kalguksu|pajeon|dakdoritang|gonggibap)\b/i.test(allDishText);
  const hasRomanizedJapanese = /\b(ramen|udon|soba|tonkatsu|karaage|tempura|gyoza|yakitori|takoyaki|okonomiyaki|donburi|sushi|sashimi|teriyaki|shogayaki|chahan|katsudon|oyakodon)\b/i.test(allDishText);

  if (restaurantId) {
    const rMeta = await c.env.DB.prepare('SELECT primary_cuisine, country_code FROM restaurants WHERE id = ? AND user_id = ?')
      .bind(restaurantId, user.id)
      .first<{ primary_cuisine: string | null; country_code: string | null }>();
    if (rMeta?.primary_cuisine) defaultCuisine = rMeta.primary_cuisine;
    else if (rMeta?.country_code === 'KR') defaultCuisine = 'korean';
    else if (rMeta?.country_code === 'JP') defaultCuisine = 'japanese';
    else if (rMeta?.country_code === 'VN') defaultCuisine = 'vietnamese';
    else if (rMeta?.country_code === 'TH') defaultCuisine = 'thai';
  } else if (langLower.startsWith('ko') || currUpper === 'KRW' || hasHangul || hasRomanizedKorean) {
    defaultCuisine = 'korean';
  } else if (langLower.startsWith('vi') || currUpper === 'VND') {
    defaultCuisine = 'vietnamese';
  } else if (langLower.startsWith('th') || currUpper === 'THB') {
    defaultCuisine = 'thai';
  } else if (langLower.startsWith('ja') || currUpper === 'JPY' || hasKana || hasRomanizedJapanese) {
    defaultCuisine = 'japanese';
  }

  // Return coordinates only with the original upload. Cache keys ignore page order.
  const regions = new Map<string, [number, number, number, number]>();
  for (const dish of extraction.data.dishes) {
    const dishId = crypto.randomUUID();
    if (dish.imageRegion && validatedImages.some((_, i) => dish.sourceImageRef === `page-${i + 1}`)) {
      regions.set(dishId, dish.imageRegion);
    }
    const canonical = resolveCanonicalDish(dish.originalName, dish.translatedName);
    const norm = normalizeDishAttributes(
      {
        id: dishId,
        menuScanId,
        canonicalDishKey: canonical.canonicalDishKey,
        aliases: canonical.aliases,
        sourceImageRef: dish.sourceImageRef ?? 'page-1',
        originalName: dish.originalName,
        translatedName: dish.translatedName,
        originalDescription: dish.originalDescription,
        translatedDescription: dish.translatedDescription,
        price: dish.price,
        currency: dish.currency || extraction.data.detectedCurrency,
        menuCategory: dish.menuCategory,
        portionInfo: dish.portionInfo,
        confirmedIngredients: dish.confirmedIngredients,
        inferredIngredients: dish.inferredIngredients,
        protein: dish.protein,
        cookingMethod: dish.cookingMethod,
        flavorAttributes: dish.flavorAttributes,
        textureAttributes: dish.textureAttributes,
        possibleAllergens: dish.possibleAllergens,
        dietaryCompatibility: dish.dietaryCompatibility,
        extractionConfidence: dish.extractionConfidence,
        userCorrected: false,
        createdAt: now,
        updatedAt: now,
      },
      defaultCuisine,
    );

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO dishes (
          id, menu_scan_id, user_id, canonical_dish_key, aliases_json, source_image_ref,
          original_name, translated_name, original_description, translated_description,
          price, currency, menu_category, portion_info,
          confirmed_ingredients_json, inferred_ingredients_json, protein, cooking_method,
          flavor_attributes_json, texture_attributes_json, possible_allergens_json,
          dietary_compatibility_json, normalized_attributes_json, extraction_confidence
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        dishId,
        menuScanId,
        user.id,
        canonical.canonicalDishKey,
        JSON.stringify(canonical.aliases),
        dish.sourceImageRef ?? 'page-1',
        dish.originalName,
        dish.translatedName,
        dish.originalDescription,
        dish.translatedDescription,
        dish.price,
        dish.currency || extraction.data.detectedCurrency,
        dish.menuCategory,
        dish.portionInfo,
        JSON.stringify(dish.confirmedIngredients),
        JSON.stringify(dish.inferredIngredients),
        dish.protein,
        dish.cookingMethod,
        JSON.stringify(dish.flavorAttributes),
        JSON.stringify(dish.textureAttributes),
        JSON.stringify(dish.possibleAllergens),
        JSON.stringify(dish.dietaryCompatibility),
        JSON.stringify(norm),
        dish.extractionConfidence,
      ),
    );
  }

  await c.env.DB.batch(stmts);
  const loaded = await loadMenuWithDishes(c.env.DB, user.id, menuScanId);
  for (const dish of loaded?.menu.dishes ?? []) {
    const region = regions.get(dish.id);
    if (region) dish.imageRegion = region;
  }
  return c.json(
    {
      ...loaded,
      detectedRestaurantName: extraction.data.detectedRestaurantName,
      cacheHit: false,
    },
    201,
  );
});

menuRoutes.post('/dev-fixture', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    targetLanguage?: 'en' | 'vi';
    preset?: DevFixturePreset;
  };
  const targetLang = body.targetLanguage === 'vi' ? 'vi' : 'en';
  const preset: DevFixturePreset = body.preset === 'kr_seoul' ? 'kr_seoul' : 'jp_izakaya';
  const isKr = preset === 'kr_seoul';
  const restSeed = isKr ? DEV_FIXTURE_KR_RESTAURANT : DEV_FIXTURE_RESTAURANT;
  const dishSeeds = isKr ? DEV_FIXTURE_KR_DISHES : DEV_FIXTURE_DISHES;
  const detectedLang = isKr ? 'ko' : 'ja';
  const currency = isKr ? 'KRW' : 'JPY';
  const defaultCuisine = isKr ? 'korean' : 'japanese';
  const menuTitle = isKr
    ? 'Seoul Kalguksu & BBQ Sample Menu (Dev Fixture)'
    : 'Tokyo Izakaya Sample Menu (Dev Fixture)';

  const restaurantId = crypto.randomUUID();
  const menuScanId = crypto.randomUUID();
  const now = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO restaurants (
        id, user_id, google_place_id, external_map_provider, external_place_id, external_map_uri,
        name, native_name, branch_label, formatted_address, city, country_code,
        primary_cuisine, price_level, verified_branch
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).bind(
      restaurantId,
      user.id,
      isKr ? DEV_FIXTURE_KR_RESTAURANT.externalMapProvider : null,
      isKr ? DEV_FIXTURE_KR_RESTAURANT.externalPlaceId : null,
      isKr ? DEV_FIXTURE_KR_RESTAURANT.externalMapUri : null,
      restSeed.name,
      restSeed.nativeName,
      restSeed.branchLabel,
      restSeed.formattedAddress,
      restSeed.city,
      restSeed.countryCode,
      restSeed.primaryCuisine,
      restSeed.priceLevel,
    ),
    c.env.DB.prepare(
      `INSERT INTO menu_scans (
        id, user_id, restaurant_id, title, detected_language, target_language, currency,
        page_count, extraction_model, extraction_confidence, is_dev_fixture, raw_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'dev-fixture', 0.9, 1, ?)`,
    ).bind(
      menuScanId,
      user.id,
      restaurantId,
      menuTitle,
      detectedLang,
      targetLang,
      currency,
      isKr
        ? 'Explicitly loaded South Korea development fixture for offline testing of Hangul menus, KRW pricing, Naver/Kakao map links, Korean waiter cards, and taste learning.'
        : 'Explicitly loaded development fixture for offline evaluation of ranking, restrictions, waiter cards, and taste learning.',
    ),
  ];

  for (const d of dishSeeds) {
    const dishId = crypto.randomUUID();
    const translatedName = targetLang === 'vi' ? d.translatedNameVi : d.translatedName;
    const canonical = resolveCanonicalDish(d.originalName, translatedName);
    const norm = normalizeDishAttributes(
      {
        id: dishId,
        menuScanId,
        canonicalDishKey: canonical.canonicalDishKey,
        aliases: canonical.aliases,
        sourceImageRef: 'dev-fixture',
        originalName: d.originalName,
        translatedName,
        originalDescription: d.originalDescription,
        translatedDescription: d.translatedDescription,
        price: d.price,
        currency: d.currency,
        menuCategory: d.menuCategory,
        portionInfo: d.portionInfo,
        confirmedIngredients: d.confirmedIngredients,
        inferredIngredients: d.inferredIngredients,
        protein: d.protein,
        cookingMethod: d.cookingMethod,
        flavorAttributes: d.flavorAttributes,
        textureAttributes: d.textureAttributes,
        possibleAllergens: d.possibleAllergens,
        dietaryCompatibility: d.dietaryCompatibility,
        extractionConfidence: d.extractionConfidence,
        userCorrected: false,
        createdAt: now,
        updatedAt: now,
      },
      defaultCuisine,
    );

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO dishes (
          id, menu_scan_id, user_id, canonical_dish_key, aliases_json, source_image_ref,
          original_name, translated_name, original_description, translated_description,
          price, currency, menu_category, portion_info,
          confirmed_ingredients_json, inferred_ingredients_json, protein, cooking_method,
          flavor_attributes_json, texture_attributes_json, possible_allergens_json,
          dietary_compatibility_json, normalized_attributes_json, extraction_confidence
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        dishId,
        menuScanId,
        user.id,
        canonical.canonicalDishKey,
        JSON.stringify(canonical.aliases),
        'dev-fixture',
        d.originalName,
        translatedName,
        d.originalDescription,
        d.translatedDescription,
        d.price,
        d.currency,
        d.menuCategory,
        d.portionInfo,
        JSON.stringify(d.confirmedIngredients),
        JSON.stringify(d.inferredIngredients),
        d.protein,
        d.cookingMethod,
        JSON.stringify(d.flavorAttributes),
        JSON.stringify(d.textureAttributes),
        JSON.stringify(d.possibleAllergens),
        JSON.stringify(d.dietaryCompatibility),
        JSON.stringify(norm),
        d.extractionConfidence,
      ),
    );
  }

  await c.env.DB.batch(stmts);
  const loaded = await loadMenuWithDishes(c.env.DB, user.id, menuScanId);
  return c.json(loaded, 201);
});

menuRoutes.patch('/:menuId/link-restaurant', async (c) => {
  const user = c.get('user');
  const menuId = c.req.param('menuId');
  const body = (await c.req.json().catch(() => null)) as { restaurantId?: string } | null;
  if (!body?.restaurantId) return c.json({ error: 'restaurantId is required' }, 400);

  const ownsRest = await c.env.DB.prepare('SELECT id FROM restaurants WHERE id = ? AND user_id = ?')
    .bind(body.restaurantId, user.id)
    .first();
  if (!ownsRest) return c.json({ error: 'Restaurant not found' }, 404);

  await c.env.DB.prepare(
    "UPDATE menu_scans SET restaurant_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ?",
  )
    .bind(body.restaurantId, menuId, user.id)
    .run();

  const loaded = await loadMenuWithDishes(c.env.DB, user.id, menuId);
  if (!loaded) return c.json({ error: 'Menu scan not found' }, 404);
  return c.json(loaded);
});

menuRoutes.patch('/dishes/:dishId', async (c) => {
  const user = c.get('user');
  const dishId = c.req.param('dishId');
  const existing = await c.env.DB.prepare('SELECT * FROM dishes WHERE id = ? AND user_id = ?')
    .bind(dishId, user.id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Dish not found' }, 404);

  const parsed = updateDishSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid dish update', issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const currentDish = mapDishRow(existing);
  const nextOrig = d.originalName ?? currentDish.originalName;
  const nextTrans = d.translatedName ?? currentDish.translatedName;
  const canonical = resolveCanonicalDish(nextOrig, nextTrans);
  const merged = {
    ...currentDish,
    ...d,
    originalName: nextOrig,
    translatedName: nextTrans,
    price: d.price === undefined ? currentDish.price : d.price,
    canonicalDishKey: canonical.canonicalDishKey,
    aliases: canonical.aliases,
  };
  const norm = normalizeDishAttributes(merged, 'japanese');

  await c.env.DB.prepare(
    `UPDATE dishes
     SET original_name = ?,
         translated_name = ?,
         translated_description = ?,
         price = ?,
         currency = ?,
         menu_category = ?,
         portion_info = ?,
         confirmed_ingredients_json = ?,
         inferred_ingredients_json = ?,
         protein = ?,
         cooking_method = ?,
         flavor_attributes_json = ?,
         texture_attributes_json = ?,
         possible_allergens_json = ?,
         canonical_dish_key = ?,
         aliases_json = ?,
         normalized_attributes_json = ?,
         user_corrected = 1,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      merged.originalName,
      merged.translatedName,
      merged.translatedDescription ?? null,
      merged.price,
      merged.currency,
      merged.menuCategory ?? null,
      merged.portionInfo ?? null,
      JSON.stringify(merged.confirmedIngredients),
      JSON.stringify(merged.inferredIngredients),
      merged.protein ?? null,
      merged.cookingMethod ?? null,
      JSON.stringify(merged.flavorAttributes),
      JSON.stringify(merged.textureAttributes),
      JSON.stringify(merged.possibleAllergens),
      canonical.canonicalDishKey,
      JSON.stringify(canonical.aliases),
      JSON.stringify(norm),
      dishId,
      user.id,
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM dishes WHERE id = ? AND user_id = ?')
    .bind(dishId, user.id)
    .first<Record<string, unknown>>();
  return c.json({ dish: updated ? mapDishRow(updated) : null });
});

menuRoutes.get('/dishes/:dishId/photo', async (c) => {
  const user = c.get('user');
  const dish = await c.env.DB.prepare('SELECT original_name, translated_name FROM dishes WHERE id = ? AND user_id = ?')
    .bind(c.req.param('dishId'), user.id).first<{ original_name: string; translated_name: string }>();
  if (!dish) return c.json({ error: 'Dish not found' }, 404);
  const settings = await getUserSettings(c.env.DB, user.id, c.env);
  if (!settings.enableRestaurantResearch) return c.json({ error: 'Research disabled' }, 403);
  if (!await checkRateLimit(c, 'dish_photo', user.id, 24, 60)) return c.json({ error: 'Too many lookups' }, 429);
  try {
    return c.json({ photo: await findExample(dish.original_name, dish.translated_name) });
  } catch (err) {
    // A transport failure in the Worker can be retried directly against Commons.
    if (err instanceof TypeError || (err instanceof Error && err.message === 'Network connection lost.')) {
      return c.json({ error: 'Photo connection failed', code: 'photo_transport_error' }, 502);
    }
    return c.json({ error: 'Photo search unavailable' }, 502);
  }
});

menuRoutes.delete('/:menuId', async (c) => {
  const user = c.get('user');
  const menuId = c.req.param('menuId');
  const existing = await c.env.DB.prepare(
    'SELECT id, image_refs_json FROM menu_scans WHERE id = ? AND user_id = ?',
  )
    .bind(menuId, user.id)
    .first<{ id: string; image_refs_json: string | null }>();
  if (!existing) {
    return c.json({ error: 'Menu scan not found' }, 404);
  }

  if (existing.image_refs_json) {
    try {
      const refs = JSON.parse(existing.image_refs_json) as unknown;
      if (Array.isArray(refs)) {
        for (const key of refs) {
          if (typeof key === 'string' && key) {
            await c.env.MEDIA_BUCKET.delete(key).catch(() => undefined);
          }
        }
      }
    } catch {
      // ignore malformed image_refs_json
    }
  }

  await c.env.DB.prepare('DELETE FROM menu_scans WHERE id = ? AND user_id = ?')
    .bind(menuId, user.id)
    .run();

  return c.json({ ok: true, deletedId: menuId });
});
