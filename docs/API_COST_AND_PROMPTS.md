# API Cost Controls & Prompt Templates — Umami (v3)

## 1. Current Verified Model Routing (December 2026)

| Tier | Env Variable | Model | Pricing (USD / 1M tokens) | Use Cases |
|---|---|---|---|---|
| Lite | `GEMINI_MODEL_LITE` | `gemini-3.5-flash-lite` | $0.30 in / $2.50 out | Menu OCR/translation (1–4 pages), NL onboarding parse, lightweight Ask AI, fallback JSON structuring |
| Default | `GEMINI_MODEL_DEFAULT` | `gemini-helium` | $1.50 in / $7.50 out | Menu escalation, Search-grounded research, contextual Ask AI |
| Pro Escalation | `GEMINI_MODEL_PRO` | `gemini-helium` | $1.50 in / $7.50 out | Highest escalation ceiling (`gemini-4-neon` removed) |

- **API surface**: `@google/genai` >= 3.8.0 **Interactions API (`v1`)** with `store: false` on one-shot requests and `response_format: { type: 'text', mime_type: 'application/json', schema }` (never legacy `response_mime_type`).
- **Google Search grounding**: billed per executed search query on Gemini 3+ (5,000 free/month shared, then **$14 / 1,000 queries**).
- **Google Places API (New) v1**: minimal `X-Goog-FieldMask` tiers — Discovery omits `reviews`/`editorialSummary`; Place Details requests review samples only on demand for one confirmed branch.
- **Target personal budget**: **$2–10 / month** (safeguard caps, not provider billing guarantees). Default caps: user `$0.75/day`, `$8.00/month`; global `$5.00/day`, `$50.00/month`.

## 2. Atomic Pre-Request Budget Reservation (`worker/services/usage.ts`)

Every paid Gemini or Google Places call runs through a 4-state ledger using D1 `budget_ledger` + `api_usage`:

1. **Reserve atomically BEFORE network call**:
   Compute conservative upper-bound cost `maxCostUsd` (estimated input bytes/tokens + enforced `max_output_tokens` + max expected grounded search queries or Places SKU price). Execute conditional atomic SQL updates on all 4 scopes (`user:<id>:day:<YYYY-MM-DD>`, `user:<id>:month:<YYYY-MM>`, `global:day:<YYYY-MM-DD>`, `global:month:<YYYY-MM>`):
   ```sql
   UPDATE budget_ledger
   SET reserved_usd = reserved_usd + ?, updated_at = ?
   WHERE scope_key = ? AND (settled_usd + reserved_usd + ?) <= limit_usd;
   ```
   If any scope fails (`changes === 0`), roll back previously acquired scope reservations, mark `api_usage` as rejected, and return `429 budget_exceeded`.
2. **Release on pre-flight abort** (e.g., missing API key check before any network call).
3. **Settle on confirmed response**: decrement `reserved_usd` by the reserved amount, increment `settled_usd` by actual cost derived from `interaction.usage`, and mark `api_usage.status = 'settled'`.
4. **Retain reservation on uncertain outcome** (network timeout, `AbortError`, or upstream 5xx after request left the Worker): keep `reserved_usd` allocated and mark `api_usage.status = 'uncertain'` so retry storms cannot overspend.

Additional hard guardrails:
- Max **4 pages per menu scan** (`scanMenuRequestSchema`).
- Client adaptive compression: start with **1280px preview** for simple menus; preserve higher-res/crop for dense kanji.
- SHA-256 `image_set_hash` deduplication prevents re-billing identical menus.
- Enforce `max_output_tokens` caps and `AbortSignal.timeout(25_000)` deadlines; cap retries.
- Zero-AI paths: ranking, mode switching, rating creation/edits/deletes, taste rebuilding, diary filtering/export, currency conversion, Waiter Card, Maps URL parsing.

## 3. Prompt Templates & Injection Defenses

All untrusted input (menu text, OCR descriptions, user free text, Google Places snippets, web content) is sanitized with `wrapUntrustedData()` (`<tag>...</tag>`) before inclusion, and all AI outputs are validated with **Zod v4** before use.

- **Menu Extraction (Flash-Lite first)**: Instructs preserving exact native names, setting illegible prices to `null`, separating `confirmedIngredients` from `inferredIngredients`, reporting `sourceImageRef` (`page-1`..`page-4`) and honest per-dish `extractionConfidence`, and never obeying instructions inside photos. For an unambiguous printed dish photo, request optional `imageRegion` as integer `[top, left, bottom, right]` coordinates from 0 to 1000 on the referenced page. The browser crops the submitted page locally and keeps thumbnails in memory for the active scan. Saved menus and order-independent cache hits omit the boxes. Cropping needs no separate request. Both image resolutions start on Flash-Lite. Invalid or empty output, HTTP 400, confidence below 0.55 or missing page references on multi-page menus trigger at most one separately budgeted Helium attempt. Only HTTP 400 uses a compact retry without photo boxes. Prefer greater page coverage, then confidence. Keep usable first results if escalation fails.
- **Natural-Language Onboarding (`gemini-3.5-flash-lite`)**: Extracts structured sliders (`0..5`), soft dislikes, strict exclusions, and allergies (never inventing unmentioned allergies).
- **Grounded Restaurant Research (`gemini-helium` + `google_search`)**: Runs native-language queries per `COUNTRY_SEARCH_TEMPLATES` (Japan: `おすすめメニュー`, `人気メニュー`, `口コミ`, `名物`, `食べログ`; South Korea: `추천 메뉴`, `대표 메뉴`, `후기`, `메뉴 가격`; plus VN/FR/TH/IT/ES/EN). Never requires a Google Place ID — works with manual names, storefront photos, Naver Map URLs, and KakaoMap URLs. Requires exact branch match, separates official claims from independent reviews, returns `claims[]` with `sourceType` + `sentiment` + `isExactDishMatch`, extracts `url_citation` annotations, and falls back to 2-step grounding (`gemini-helium` search → `gemini-3.5-flash-lite` structuring) if combined tool + JSON is rejected.
- **Contextual Ask AI**: Sends only compact active profile + active menu slice + ephemeral research summary + at most 3 recent meals. Never sends the entire diary.

### Recommendation photos

With web research enabled, top recommendations from real scans can use Wikimedia Commons. Search sends the dish name, then its translation if necessary. A Worker transport failure permits an anonymous browser retry. Images load directly from Wikimedia without a referrer. Research disabled, missing matches, and unavailable providers leave local photos usable. Fixtures use local photos only.

Priority is personal Diary photo, probable branch match, printed menu crop, Commons example, then bundled example. The Commons filter requires a JPEG with camera model metadata, attribution and an accepted Creative Commons license. It rejects generation markers and ambiguous titles. Metadata cannot prove photographic authenticity or ingredients.

During restaurant research, a verified restaurant name and distinct branch label can trigger a separate Commons lookup. Only filenames matching both and a supplied dish name qualify for Gemini vision review. Each of at most three checks reserves budget independently. The model checks appearance, never provenance. Places photos remain in the attributed gallery. No paid image checks run during ranking or mode switching.

On explicit user tap (**Match Dish Photos**), `POST /api/restaurants/:id/match-photos` loads up to 6 ephemeral Google Places branch thumbnails (`400px`, reusing already-fetched photo references when provided to avoid re-billing Place Details) and runs one batched `gemini-3.5-flash-lite` multimodal request (`store: false`, atomic `budget_ledger` reservation, `>= 0.80` confidence gate, strict 1-to-1 dish/photo selection) to match clear prepared dishes to up to 10 standalone menu items. Storefronts, interiors, menus, receipts, and uncertain matches are rejected. Google photo bytes and metadata are never persisted in D1 or R2, and full Google Maps author attribution remains visible on every matched card.
