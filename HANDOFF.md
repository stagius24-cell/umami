# HANDOFF.md — Umami Continuation Guide for Codex

Last updated: `2026-12-24`  
Repo: `https://github.com/stagius24-cell/umami` (branch: `main`, HEAD: `8d84083`)  
Live URL: `https://umami-food-companion.stagius24.workers.dev`

> **Start here:** Read `AGENTS.md` first for all non-negotiable engineering rules, then `docs/PROGRESS.md` and `docs/TESTING.md` for detailed status and verification coverage.

---

## 1. Current State (All Complete & Pushed to `main`)

| Area | Status | Key Commits |
|---|---|---|
| **Phases 0–8 (MVP)** | Complete | Auth (PBKDF2 cookie + optional CF Access), D1 schema (`0001_initial.sql`), adaptive 4-page scanner, Gemini extraction, Google Places discovery, deterministic v3 recommendation engine, reversible taste learning, Food Diary, My Taste dashboard, PWA + offline sync, CSRF/CSP/HSTS hardening |
| **South Korea (`KR`) Compatibility** | Complete | `0002_external_map_links.sql`, Place-ID-less Naver Map / KakaoMap URL parsing & direction links, KR search templates, Korean waiter card phrases (`한국어`), `kr_seoul` dev fixture (`bd65007`) |
| **Post-MVP Features** | Complete | Family Meal Planner (`plannedMeal`), Discover 7-mode engine + walking-distance clusters + quick-add branch modal, interactive `409` offline sync conflict reconciliation, full EN/VI UI localization (`4f2610a`) |
| **Mobile UX Audit & Playwright E2E** | Complete | Fixed Tailwind v4 `@layer components` cascade, `>= 44px` touch targets, `Noto Sans KR` font fallback, WCAG 2.4.11 scroll padding, skip link, dynamic `<title>`, single-`<h1>` modals, `<main>` auth landmark, `320px` header safety, IME-safe Enter submit on Ask AI, 4-test zero-API-key Playwright suite (`59302df`) |
| **No-Key Polish (Toast i18n & CI)** | Complete | Localized Discover/Scan toasts (`t.toasts.*` EN/VI) and added `.github/workflows/ci.yml` (`3cb28cd`) |
| **Dish & Restaurant Photos** | Complete | User's own Food Diary photo thumbnails on dish cards (`ScanPage.tsx`, works now) + server-side zero-SSRF Google Places photo proxy & attributed Restaurant Photo Strip (`8d84083`) |

### Latest Verified Checks
- `pnpm typecheck` — `0` errors (`tsconfig.app.json` + `tsconfig.worker.json`)
- `pnpm test` — unit tests (`6` files, `33/33`) + Workers D1 integration tests (`1` file, `12/12`)
- `pnpm test:e2e` — Playwright mobile E2E (`4/4` passed on `390×844` & `320×568`, zero console/page errors)
- `pnpm build` — succeeded (`dist/worker/index.js` ~`1.58 MB`, client bundle ~`434 kB`)

---

## 2. Infrastructure (No Secrets Committed)

- **Cloudflare Worker:** `umami-food-companion` (Workers Builds auto-deploys from `main`; `*.md` and `docs/**` are excluded from rebuilds)
- **Cloudflare D1:** `umami-db` (`113b1df9-186c-4815-9dee-e53b2eeaa67b`), migrated through `0002_external_map_links.sql`
- **Cloudflare R2:** `umami-media` (private, `r2.dev` disabled)
- **Secrets currently set on Worker:** `SESSION_SECRET`
- **Secrets still pending (intentionally deferred):** `GEMINI_API_KEY`, `GOOGLE_PLACES_API_KEY` (live AI/Places routes honestly return `503 provider_not_configured` until set)

---

## 3. Repository Structure & Key Files

- `AGENTS.md` — engineering rules (verified APIs, lean docs/schema, budget ledger, zero SSRF, a11y)
- `docs/` — **keep strictly 5 files**: `ARCHITECTURE.md`, `SCORING_AND_LEARNING.md`, `API_COST_AND_PROMPTS.md`, `TESTING.md`, `PROGRESS.md`
- `shared/` — domain types, Zod v4 schemas, deterministic scoring/learning/discovery/normalization engines, dev fixtures (`jp_izakaya`, `kr_seoul`), map links, allergens
- `worker/` — Hono API routes (`auth`, `profiles`, `menus`, `restaurants`, `recommendations`, `ask`, `diary`, `settings`), services (`db`, `gemini`, `places`, `research`, `usage`, `r2`), middleware (`auth`, `security`)
- `src/` — React 19 + Vite + Tailwind CSS v4 PWA (`pages/`: `ScanPage`, `DiscoverPage`, `AskAiPage`, `DiaryPage`, `TastePage`; `components/`: `Layout`, `AuthScreen`, `ModalDialog`, `WaiterCardModal`, `MealRatingModal`, `OnboardingModal`, `DishCorrectionModal`, `SourceCitations`; `i18n/`: `en.ts`, `vi.ts`)
- `tests/` — `unit/` (Vitest), `workers/` (`@cloudflare/vitest-plugin` + Miniflare D1), `e2e/` (Playwright mobile Chromium)
- `migrations/` — `0001_initial.sql`, `0002_external_map_links.sql`
- `.github/workflows/ci.yml` — runs `typecheck`, `test`, `test:e2e`, and `deploy:dry-run`

---

## 4. Common Commands

```bash
pnpm install --frozen-lockfile
pnpm db:migrate:local
pnpm dev
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm deploy:dry-run
```

---

## 5. Exact Next Steps

1. **Bind live API keys as Cloudflare Worker secrets** (and add to local `.dev.vars`, never commit):
   ```bash
   wrangler secret put GEMINI_API_KEY
   wrangler secret put GOOGLE_PLACES_API_KEY
   ```
2. **Confirm production settings:**
   - Spend caps in `wrangler.jsonc` (currently `$0.75/day`, `$8.00/month` per user; `$5.00/day`, `$50.00/month` global).
   - Auth mode (first-party PBKDF2 cookie auth is live; Cloudflare Access Zero Trust is optional).
3. **Run real-world field tests** (checklist in `docs/TESTING.md` Section 4):
   - Vertical, handwritten, dimly lit, and 4-page printed Japanese menus.
   - Real Korean restaurant menu + Naver Map / KakaoMap share URL + Korean Waiter Card.
   - Google Places photo strip (`GET /api/restaurants/:id/photos` & `/api/restaurants/photo-media`) with live attribution rendering.
   - Ambiguous chain/branch names and sparse-review restaurants.
   - Real Android Chrome (install prompt, camera capture, maskable icon) and iOS Safari (`Add to Home Screen`, EXIF orientation, offline rating sync).
   - Verify p50/p95 latency, token counts, and grounding cost against the `$2–10/month` target.
4. **Optional enhancement once `GEMINI_API_KEY` is live:**
   - Add optional bounding-box cropping (`imageRegion`) during Gemini menu extraction so photos printed directly on a menu can be cropped client-side and shown on matching dish cards.

---

## 6. Important Gotchas

- **Keep `docs/` at 5 files:** Do not add extra `.md` files inside `docs/`. Root `HANDOFF.md` is safe and excluded from Workers Builds.
- **i18n parity test:** `tests/unit/phase8Hardening.test.ts` enforces 100% key and array-length parity between `src/i18n/en.ts` and `src/i18n/vi.ts`.
- **Tailwind v4 cascade:** Keep custom `.u-*` classes inside `@layer components` in `src/index.css` so utilities (`pl-9`, `pr-12`, `w-auto`) work properly. Keep `:focus-visible`, `@media (pointer: coarse)` zoom guard, and `@media (forced-colors: active)` unlayered.
- **Auth rate limits in tests:** `tests/workers/api.test.ts` and `tests/e2e/mobile-ux.spec.ts` send distinct RFC 5737 `CF-Connecting-IP` headers (`198.51.100.x`) scoped to `**/api/**` (never set on third-party requests like Google Fonts or CORS preflights fail).
- **No persistent third-party storage:** Raw Google Places reviews, metadata, coordinates, and photo bytes stay ephemeral (request memory / short private cache only).
- **No silent mocks:** Missing API keys must continue returning `503 provider_not_configured`.
