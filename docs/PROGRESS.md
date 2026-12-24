# Progress Log — Umami (v3)

## Specification Migration: `UMAMI_PROJECT_PLAN.md` (v1) → `UMAMI_PROJECT_PLAN_V3.md` (v3)
- Consolidated 10 v1 doc files into the lean 5-file `docs/` tree (`ARCHITECTURE.md`, `SCORING_AND_LEARNING.md`, `API_COST_AND_PROMPTS.md`, `TESTING.md`, `PROGRESS.md`).
- Collapsed the v1 22-table D1 schema into the **8 MVP domain tables** (`users`, `profiles`, `preferences`, `restaurants`, `menu_scans`, `dishes`, `meal_ratings`, `api_usage`) plus **4 small correctness tables** (`user_sessions`, `rate_limit_buckets`, `mutation_idempotency`, `budget_ledger`). All 11 Post-MVP tables are deferred.
- Upgraded `shared/engine/` to implement exact v3 missing-dimension normalization, tie-breaker hierarchy, mode weight presets, evidence-weighted source scoring with shrinkage toward neutral 50, canonical dish aliases, `'no_detected_conflict'` safety wording, and the bounded/reversible learning formula `clamp(sum(weight * signal) / (2 + sum(weight)), -1, 1)`.
- Upgraded `worker/services/usage.ts` to enforce atomic pre-request budget reservations (user + global daily/monthly caps) with `reserved / settled / uncertain / released` reconciliation.
- Switched restaurant research to ephemeral request-memory `ResearchBundle` by default (zero persistent raw third-party reviews or Google coordinates stored in D1).
- Tightened menu scan MVP limit to max **4 pages per scan** and added idempotent `mutationId` + `server_revision` conflict checks to `meal_ratings`.

## Roadmap Status (v3 Section 21)
| Phase | Status | Notes |
|---|---|---|
| Phase 0 — Architecture & Pre-flight | Complete (v3 aligned) | Verified Gemini Interactions API v1, Places API New v1, pricing, lean 5-file docs, 8 MVP tables + 4 supporting tables. |
| Phase 1 — Foundation | Complete | Auth (PBKDF2 cookie + optional CF Access JWT), D1 migration (`0001_initial.sql`, 28 SQL commands), profiles, onboarding modal (natural-language + manual), settings, budget ledger, 5-tab mobile layout with prominent central **Scan** button, light/dark/system + forced-colors theming. |
| Phase 2 — Menu Intelligence | Complete (live keys pending) | Max 4-page adaptive client compression (`1280px` standard / `2048px` dense kanji & low-light), Gemini multimodal scan route, labeled dev fixture loader, recent scans, translated menu with search/category pills, dish extraction correction modal (`DishCorrectionModal`). |
| Phase 3 — Recommendation Engine | Complete & verified | Exact v3 deterministic scoring, 8 mode presets, hard per-profile restrictions (`'no_detected_conflict' | 'warning' | 'blocked'`), Top 3 cards, expandable `"Why this recommendation?"`, Waiter Card native `<dialog>` with high-contrast Japanese ordering phrases. |
| Phase 4 — Adaptive Learning | Complete & verified | Reversible `v3.0` learning engine, meal rating modal (`MealRatingModal`) with feedback tags & service-only toggle, idempotent CRUD, `409` revision conflict handling, rebuild/reset/override UI on **My Taste**, verified unit + Workers D1 + live E2E shift. |
| Phase 5 — Restaurant Intelligence | Complete (live keys pending) | Branch verifier modal (`Search / GPS`, `Maps URL`, `Storefront`, `Manual`), parallel `AbortController`-cancellable ephemeral `ResearchBundle` enrichment, `SourceCitations` transparency card, compact **Ask AI** contextual assistant (`AskAiPage`). |
| Phase 6 — Discovery & Family | Complete (live keys pending) | Lightweight `DiscoverPage` (`<search>`, opt-in GPS, filters, 7 discovery modes, saved branches), multi-profile family selection & combined summary (`Math.min` taste scores with independent per-member restrictions), `DiaryPage` with local filters, JSON/CSV export, photo display, edit/delete. |
| Phase 7 — Travel Readiness | Complete (MVP) | Installable PWA manifest, versioned service worker (`/sw.js`), SVG icons, IndexedDB offline cache + mutation queue + `409` conflict panel (`offlineDb.ts`), EN/VI UI & translation toggles, offline FX currency conversion, API usage & budget caps dashboard. |
| Phase 8 — Hardening, KR Compatibility & Deploy | Complete (live keys pending) | PNG PWA icons (`180/192/512/maskable`), `public/_headers` (CSP/HSTS/no-cache SW), `sameOriginMutationGuard` CSRF protection, base64 bounds + restaurant ownership checks, EXIF-aware camera compression, offline backoff + `visibilitychange` sync, install prompt + iOS Safari tip, full South Korea (`KR`) Naver/Kakao compatibility, and expanded test coverage. Live Japanese/Korean menu field tests await API keys. |
| Post-MVP — Planner, Discover, Sync & i18n | Complete | Complete Family Meal Planner (`plannedMeal` with à la carte course coverage, unknown-price counts, budget checks, and non-set-menu notice), deterministic Discover 7-mode engine with JP/KR/VN regional specialties + walking-distance clusters + quick-add branch modal, interactive side-by-side `409` offline sync conflict reconciliation (`Keep Server` / `Apply My Edit`), and full EN/VI UI localization across shell, pages, and modals. Zero new D1 tables or paid AI calls. |
| Mobile UX Audit & Playwright E2E | Complete | Fixed Tailwind v4 `@layer components` cascade (unblocking `pl-9`/`pr-12`/`w-auto`), undefined `--surface-alt`, all `<44px` controls, `Waiter Card` wrap, `Noto Sans KR` font fallback, WCAG 2.4.11 scroll padding, skip link, dynamic titles, single-`<h1>` modals, `<main>` auth landmark, `320px` header truncation, and IME-safe Enter submit on **Ask AI**; added 4-test zero-API-key Playwright mobile suite (`pnpm test:e2e`) with visual screenshot inspection. |
| No-Key Polish — Toast i18n & CI | Complete | Localized **Discover** and **Scan** toast messages (`t.toasts.*`) in EN/VI and added `.github/workflows/ci.yml` running `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, and `pnpm deploy:dry-run` on PRs and pushes to `main`. |

## South Korea (`KR`) Compatibility
- Additive D1 migration `migrations/0002_external_map_links.sql` adds `external_map_provider`, `external_place_id`, and `external_map_uri` (plus `idx_restaurants_external_place`) to `restaurants`, keeping the lean **8 MVP domain tables** intact.
- Google Place ID is never required for menu scanning, branch saving, storefront confirmation, or grounded research (`executeRestaurantResearch` skips `getPlaceDetails` when `googlePlaceId` is null).
- Local zero-SSRF URL parsing (`parseGoogleMapsUrl` / `parseRestaurantMapUrl`) supports Google Maps, **Naver Map** (`map.naver.com`, `m.map.naver.com`, `m.place.naver.com`, `pcmap.place.naver.com`, `naver.me`), and **KakaoMap** (`map.kakao.com`, `m.map.kakao.com`, `place.map.kakao.com`, `kko.to`, `kko.kakao.com`).
- `buildDirectionLinks` renders **"Open in Naver Map"** and **"Open in KakaoMap"** links (never Google Maps) when `country_code === 'KR'` (or Korean address is inferred) across both **Discover** and **Scan**.
- Added Korean search-grounding templates (`추천 메뉴`, `대표 메뉴`, `후기`, `메뉴 가격`) alongside Japanese/VN/FR/TH/IT/ES templates in `COUNTRY_SEARCH_TEMPLATES`.
- Upgraded Korean ordering phrases (`안녕하세요! 이 메뉴로 주문하고 싶습니다.`, `${qty}개 주세요`, allergen & broth notes), `labelKo` allergen synonyms, and 1-tap `日本語` / `한국어` / `Tiếng Việt` / `English` chips on `WaiterCardModal`.
- Added labeled **South Korea (Seoul) Dev Fixture** (`preset: 'kr_seoul'`, 9 Hangul dishes in `KRW` with EN/VI translations, Place-ID-less Naver Map link, Korean dev-fixture research bundle, and reload support in `GET /api/menus/:id`) so the full KR workflow is testable without API keys.

## Verification Snapshot
- `pnpm types` — generated `worker-configuration.d.ts` with v3 budget vars.
- `pnpm db:migrate:local` — applied `0001_initial.sql` and `0002_external_map_links.sql` cleanly (8 MVP domain tables + 4 supporting tables, additive external map columns + index).
- `pnpm typecheck` — passed (`0` errors across `tsconfig.app.json` and `tsconfig.worker.json`).
- `pnpm test:unit` (Vitest `4.1.12`) — `6` files, `33/33` tests passed (`evidence`, `recommendations`, `tasteLearning`, `securityAndUtils`, `phase8Hardening`, `postMvp` including `kr_seoul` Dev Fixture).
- `pnpm test:workers` (`@cloudflare/vitest-plugin` + Miniflare D1) — `1` file, `12/12` integration tests passed (auth/isolation/`503`, dev-fixture → rank → idempotent `too_fatty` → rank shift → `409` → delete reversal, atomic budget ledger, family mode independent allergies, dish correction, wrong-branch fallback, CSRF/base64/ownership/CSV security, manual override persistence + account deletion, KR Naver Map URL + Place-ID-less save/dedup/research, family `plannedMeal` with unknown-price tracking, stale-edit `409` reconciliation, and `kr_seoul` Dev Fixture EN/VI + Naver Map + KRW ranking + reload).
- `pnpm build` & `pnpm deploy:dry-run` — passed (`dist/worker/index.js` 1,581.29 kB, `dist/client/assets/index-*.js` 429.86 kB, CSS 33.21 kB, 16 assets, Total Upload 1,544.23 KiB / gzip 249.15 KiB; all D1, R2, and budget bindings verified).
- **Live Vite + Worker HTTP E2E smoke test** (`http://localhost:5173`):
  1. `POST /api/auth/register` (`201` + `umami_session` cookie), `GET /api/auth/me` (`200`), `GET /api/profiles` (`200`).
  2. `POST /api/menus/dev-fixture` (`201`, `isDevFixture: true`) → `POST /api/recommendations/rank` (`best_match` top 3 + `best_value`, baseline `Rich Tonkotsu Pork Ramen` `personalTasteScore = 50`).
  3. `POST /api/diary` `2★` + `too_fatty` (`201`) + exact `mutationId` replay (`200`, `idempotentReplay: true`) → `GET /api/diary` (1 entry) + `GET /api/diary/export?format=csv` (`200`, header + row).
  4. Verified learned taste shifts: `richness:high = -0.333`, `flavor:fatty = -0.333`, `flavor:rich = -0.300` with **zero negative penalty** on `pork` or `ramen`; re-rank shifted `personalTasteScore` from `50` → `18`.
  5. `PUT /api/settings` (`theme: 'dark'`, `200`), `POST /api/ask` (`503 provider_not_configured`), `GET /api/restaurants/search?q=ramen` (`503 provider_not_configured`).
  6. Temporary test accounts deleted via `DELETE /api/auth/account` (`200`).
- **Mobile visual check (`390×844`)**:
  - Verified Auth screen renders cleanly with warm ivory palette, crisp serif typography, forest green actions, understated borders, and `0px` horizontal overflow.
  - Note: automated browser `POST` submissions to localhost were rejected before reaching the Worker in the remote browser environment (the Worker logged only `GET /api/auth/me`); all post-login API mutations were verified end-to-end directly against the running Vite + Worker server above. Plain-text HTTP error handling in `src/lib/api.ts` was also improved to surface concise server error text instead of a generic status fallback.

## Remote Infrastructure Status
- **GitHub:** `main` pushed to `origin` (`https://github.com/stagius24-cell/umami.git`).
- **Live URL:** `https://umami-food-companion.stagius24.workers.dev` (Worker `umami-food-companion`, `has_assets: true`, `compatibility_date: "2026-12-24"`).
- **CI/CD:** Cloudflare Workers Builds connected to `stagius24-cell/umami` (`main`, `pnpm@12.21.0`, build `pnpm build`, deploy `pnpm exec wrangler deploy`, previews enabled; `*.md` and `docs/**` excluded from rebuilds). Latest verified build: `962bed4f-eba0-418f-9b0b-fe54e330a482` (`bd65007`, `success`).
- **Cloudflare D1:** `umami-db` (`113b1df9-186c-4815-9dee-e53b2eeaa67b`) created and migrated (`0001_initial.sql`, `0002_external_map_links.sql`; all 12 Umami tables, additive external map columns/index, and `d1_migrations` verified).
- **Cloudflare R2:** `umami-media` created (`Standard`, `ENAM`, public `r2.dev` domain disabled — private).
- **Worker Secrets & Vars:** `SESSION_SECRET` generated and bound as `secret_text`; `APP_ENV: "production"` in `wrangler.jsonc`.
- **Live Production Verification (`https://umami-food-companion.stagius24.workers.dev`):**
  - `GET /` → `200` with CSP, HSTS (`max-age=31536000; includeSubDomains`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
  - `GET /icons/icon-180.png` (`9,950B`), `icon-192.png` (`15,845B`), `icon-512.png` (`41,588B`), `icon-maskable-512.png` (`25,950B`) → all `200 image/png`.
  - `GET /sw.js` → `200`, `cache-control: no-cache, no-store, must-revalidate`, contains `umami-shell-v2`.
  - `GET /api/health` → `200` (`{ ok: true, env: "production", providers: { geminiConfigured: false, placesConfigured: false } }`).
  - `POST /api/auth/login` with cross-origin `Origin: https://evil.example` → `403 csrf_origin_mismatch`.
  - South Korea (`KR`) smoke E2E: `POST /api/auth/register` (`201`) → `POST /api/restaurants/parse-maps-url` (Naver Map `명동교자`, `200`, `provider: "naver_map"`, `countryHint: "KR"`, `externalPlaceId: "naver:11679371"`) → `POST /api/restaurants` without `googlePlaceId` (`201`) → `POST /api/restaurants/:id/research` (`503 provider_not_configured` for `GEMINI_API_KEY`, skipping Google Places) → `DELETE /api/auth/account` (`200`). Zero test rows retained in production D1.
  - Post-MVP smoke E2E: child `shellfish` allergy → `family_match` rank (`200`, `plannedMeal` 3 items across `main`/`side`, zero shellfish dishes, non-set-menu disclaimer verified) → diary `rev 1 → 2` → stale `expectedRevision: 1` (`409 revision_conflict`, `serverRevision: 2`, `serverRating: 4`) → reconciled `expectedRevision: 2` (`200`, `serverRevision: 3`, `rating: 2`) → `DELETE /api/auth/account` (`200`). Zero test rows retained in production D1.
  - `kr_seoul` Dev Fixture smoke E2E: `POST /api/menus/dev-fixture` (`{ targetLanguage: "vi", preset: "kr_seoul" }`, `201`, `KR`, `googlePlaceId: null`, `naver_map`, `KRW`, 9 dishes, `Mì cắt tay Kalguksu`, `research.language: "ko"`) → `POST /api/recommendations/rank` (`200`, `₩` formatting) → `DELETE /api/auth/account` (`200`). Zero test rows retained in production D1.

## Open Decisions / External Setup Required
1. **API credentials & Worker secrets**: Add `GEMINI_API_KEY` and `GOOGLE_PLACES_API_KEY` to `umami-food-companion` (`SESSION_SECRET` is already set; live AI/Places routes currently return honest `503 provider_not_configured`).
2. **Auth provider choice**: First-party PBKDF2 cookie auth is active by default; confirm whether Cloudflare Access Zero Trust (`CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD`) will be enabled in production.
3. **Spend caps**: Defaults set conservatively to `$0.75/day`, `$8.00/month` per user and `$5.00/day`, `$50.00/month` global — confirm before production launch.
4. **Third-party retention policy**: Defaulted to request-memory only for Google metadata, Places review snippets, and grounded research citations until current provider TOS are formally approved.
