# Testing Plan — Umami (v3)

## 1. Unit Tests (`pnpm test:unit`, `tests/unit/*.test.ts`)
- **`dishPhotos.test.ts`** verifies Commons filtering, exact branch title gating, `selectValidatedPlacePhotoMatches` (`≥ 0.80` 1-to-1 selection), and `isValidPlacePhotoForPlace` branch-reference validation.
- **`menuPhotos.test.ts`** checks normalized photo bounds and preserves dishes when optional coordinates are invalid.
- **`evidence.test.ts`**:
  - Configurable quality weights (`1.0` review, `0.9` publication, `0.7` blog, `0.3` vague, `0.0` official).
  - Official signature claims excluded from customer sentiment.
  - Deduplication by independent source (canonical URL / claim signature), not search hits.
  - Shrinkage toward neutral `50` using two equivalent neutral observations.
  - Uncertain dish matches excluded; zero valid claims return `null` (unavailable).
  - Supporting (≥ 60) and conflicting (≤ 45) claims preserved visibly.
- **`recommendations.test.ts`**:
  - Missing-dimension normalization formula $S = \sum_{i \in A} w_i s_i / \sum_{i \in A} w_i$.
  - All v3 mode presets (`best_match`, `most_popular`, `eat_like_local`, `best_value`, `try_something_new`, `family_match`, `light_meal`, `quick_meal`).
  - Tie-breaker order: `overallScore` → `personalTasteScore` → `evidenceConfidence` → lower known price → stable `dish.id`.
  - Empty $A$ returns `unranked: true`; zero active weights return `unranked: true` + user warning.
  - Value requires credible basis (price alone returns `null`).
  - Discovery novelty boost (≤ +10) only when unfamiliar AND baseline taste ≥ 60, capped at `100`, never boosts disliked/excluded dishes.
  - Family mode uses **minimum** individual taste score + independent hard restrictions.
  - AI-inferred dishes never labeled `"safe"`; restriction status uses `'no_detected_conflict' | 'warning' | 'blocked'`.
- **`tasteLearning.test.ts`**:
  - Bounded reversible formula `clamp(sum(w * s) / (2 + sum(w)), -1, 1)` and display scale `50 + 50 * learned`.
  - Direct tag weight `1.0` replaces generic `0.25` signal for same attribute (no double-count).
  - 2★ pork ramen tagged `too_fatty` strongly lowers `richness:high` with **zero** negative penalty on `pork` or `ramen`.
  - Service-only ratings and budget tags emit zero taste observations.
  - Disagreement and confidence tracked separately.
  - Edit/delete full reversibility via `rebuildLearnedPreferences()`.
  - Canonical dish alias mapping (`牛タン` / `牛タン焼き`) without allergy propagation.
- **`securityAndUtils.test.ts`**:
  - Zod v4 `scanMenuRequestSchema` enforces max 4 pages/scan.
  - Prompt-injection wrapper, SSRF-safe Google Maps URL parser, CSV formula guard, FX conversion, Japanese waiter ordering phrases.
- **`phase8Hardening.test.ts`**:
  - Magic-byte JPEG/PNG/WebP validation, malformed base64 non-throwing guard, pre-decode size cap, spoofed MIME rejection.
  - Exponential offline retry backoff (`computeBackoffDelayMs`, capped at 5 min).
  - Deep key & array-length parity between `en.ts` and `vi.ts`.
  - Localized waiter phrases (`ja`, `ko`, `vi`, `en`), `resolveWaiterLanguage` (script + country code), and Korean allergen translations (`갑각류·조개류`).
  - SSRF-safe `parseRestaurantMapUrl` across Naver Map, KakaoMap, Google Maps KR/JP, and untrusted hosts.
  - `buildDirectionLinks` returns **only** `Open in Naver Map` + `Open in KakaoMap` for `KR` and Google Maps for `JP`.
  - `buildNativeSearchQueries` covers KR (`추천 메뉴`, `대표 메뉴`, `후기`, `메뉴 가격`) and JP (`おすすめメニュー`, `人気メニュー`, `口コミ`, `名物`, `食べログ`).
- **`postMvp.test.ts`**:
  - Complete Family Meal Planner: balanced course coverage, strict per-member allergy isolation, `unknownPriceCount`, `withinBudget`/`overBudget`, and explicit non-set-menu note.
  - Discover engine: `classifyWalkingCluster` thresholds, `estimateWalkingMinutes`, `must_try_regional` JP/KR/VN boost, `hidden_gems` vs high-volume tourist spots, and `surprise_me` unvisited priority.
  - Pure `processMutationQueue`: `409` conflict capture with `serverRevision` + `serverEntry`, backoff skip unless `force: true`, non-retryable `400` cleanup, and `503` exponential backoff scheduling.
  - South Korea (`kr_seoul`) Dev Fixture: Naver/Kakao direction links, Korean waiter card default, KR dev research queries, and family shellfish-allergy isolation.

## 2. Cloudflare Workers + D1 Integration Tests (`pnpm test:workers`, `tests/workers/api.test.ts`)
- Auth register/login/logout/me/cascading delete + session invalidation + cross-user data isolation.
- Dev Fixture (`is_dev_fixture = 1`) menu (`jp_izakaya` and `kr_seoul` with EN/VI translations, Naver Map metadata, KRW formatting, and research bundle reload) → deterministic provisional ranking → rating creation (`too_fatty`) → measurable shift in subsequent ranking with zero AI calls.
- Rating edit (`PUT /api/diary/:id`) and soft delete (`DELETE /api/diary/:id`) rebuild learned preferences cleanly (reversibility).
- Duplicate `mutationId` returns cached result without duplicating rows or double-teaching.
- Stale `expectedRevision` returns `409 Conflict` with authoritative server revision and reconciles cleanly when re-applied.
- Atomic budget reservation reserves across user + global caps, rejects when exhausted (`429 budget_exceeded`), settles actual cost, and retains uncertain reservations.
- Missing `GEMINI_API_KEY` / `GOOGLE_PLACES_API_KEY` returns `503 provider_not_configured` (never fake data).
- Family mode (`family_match`) evaluates child allergies independently and builds `familyBundle.plannedMeal` totals with unknown-price tracking.
- Dish correction (`PATCH /api/menus/dishes/:id`) re-normalizes attributes and immediately blocks matched allergies.
- Wrong-branch (`verifiedBranch: false`) and sparse research exclude unverified claims (`dishReviewScore === null`) and fall back cleanly.
- Cross-origin CSRF guard (`403 csrf_origin_mismatch`), malformed base64 (`400`), cross-tenant `restaurantId` rejection (`404`), CSV formula neutralization.
- Manual learned-taste overrides persist across `POST /api/profiles/:id/rebuild-taste`.
- South Korea (`KR`) Naver Map URL parsing without Places calls, Place-ID-less save & dedup, and Place-ID-less grounded research path.
- `POST /api/restaurants/:id/match-photos` auth (`401`), ownership (`404`), disabled research (`403`), Place-ID-less branch (`200 no_google_place_id`), cross-branch spoofed `photoNames` (`400`), and missing keys (`503 provider_not_configured`).

## 3. Playwright Mobile E2E Tests (`pnpm test:e2e`, `tests/e2e/mobile-ux.spec.ts`)
- Configured in `playwright.config.ts` (`390×844` mobile Chromium, auto-resolves system Chrome or `/opt/ms-playwright`, `webServer` runs `pnpm db:migrate:local` + Vite/Miniflare on `http://127.0.0.1:4173`; zero API keys needed).
- Optional screenshot export when `E2E_SCREENSHOT_DIR` is set (excluded from Git).
- Covers 5 end-to-end journeys with automatic account cleanup (`DELETE /api/auth/account`) and zero console/page errors:
  1. **Shell, Landmarks, Dynamic Titles, Touch Targets, IME Guard & 320px/390px Overflow**: skip link, single `<h1>` per view, `nav[aria-label="Primary"]`, dynamic `<title>`, zero horizontal overflow at `390×844` and `320×568`, programmatic `≥ 44px` interactive control height check, and JP/KR/VI IME-safe Enter submit guard on **Ask AI**.
  2. **South Korea (`kr_seoul`) Dev Fixture & Korean Waiter Card**: `DEV FIXTURE` badge, `₩` prices, **Open in Naver Map** + **Open in KakaoMap** links (no Google Maps link), Tailwind v4 `pl-9` search input padding check, `한국어` default waiter modal, quantity increment, and `Escape` dismiss.
  3. **Family Meal Planner, Independent Allergy Isolation, Dark Mode & Taste Learning**: adds child profile (`Minji`, `shellfish` allergy via `Quick Editor (No AI)`), selects both profiles + `Family Match`, verifies per-person picks, à la carte table plan, non-set-menu notice, and `해물파전` exclusion; toggles Dark Mode; rates `제주 흑돼지 삼겹살 구이` `2★` + `Too fatty`, verifies Diary entry and learned negative signal in **My Taste**.
  4. **Discover Place-ID-less Korean Branch & Vietnamese UI**: parses `https://map.naver.com/p/entry/place/1234567890` without Google Place ID, saves branch with Naver/Kakao links, switches UI to `vi` (`<html lang="vi">`, `nav[aria-label="Chính"]`), checks search input padding, and verifies zero overflow at `390×844` and `320×568`.

  5. **Menu photo** uses a labeled fixture with two synthetic pages to verify the second-page crop, thumbnail color, matching dish and 320px layout.

## 4. California Pre-Trip Field-Testing Checklist (Once API Keys Are Added)
- [ ] Scan a new multi-page menu with printed photos. Check photo alignment, text-only dishes, ambiguous shared platters and diary photo priority.
- [ ] Real vertical, handwritten, dimly lit, and 4-page printed Japanese menus (verify adaptive 1280px vs 2048px legibility).
- [ ] Korean restaurant test in California / Seoul (Hangul menu scan, manual/Naver Map branch link, Naver/Kakao direction buttons, Korean Show to Waiter card).
- [ ] Ambiguous chain/branch names (verify exact branch prompt, never mixed reviews).
- [ ] Sparse/zero-review restaurants (verify honest insufficient-evidence note and graceful menu-only fallback).
- [ ] Real Android Chrome (`beforeinstallprompt` install, camera capture, maskable icon) + iOS Safari (`Add to Home Screen`, `180×180` icon, EXIF orientation, offline rating sync).
- [ ] Measure actual p50/p95 latency, token counts, and Google Search grounding billing against `$2–10/month` target.
