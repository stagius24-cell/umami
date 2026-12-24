# Architecture — Umami (v3)

Umami is a mobile-first, installable Progressive Web App (PWA) for Android Chrome and iOS Safari built on **Cloudflare Workers + Static Assets**, **Cloudflare D1**, optional **private Cloudflare R2**, **React 19**, **TypeScript**, **Vite**, **Tailwind CSS v4**, and **Lucide icons**.

## 1. High-Level Topology

```text
[Mobile Browser / Installed PWA (Android Chrome & iOS Safari)]
  React 19 + TypeScript + Vite + Tailwind v4 + IndexedDB Sync Queue + Service Worker
          │
          │ HTTPS / Same-Origin JSON (`/api/*`)
          ▼
[Cloudflare Worker — Hono (`worker/index.ts`)]
  ├── Static Assets (`run_worker_first: ["/api/*"]`, SPA fallback)
  ├── Middleware: Security Headers, Auth (CF Access JWT or PBKDF2 Session Cookie), Rate Limiter
  ├── Pure Shared Engines (`shared/engine/*`): Normalization, Canonical Aliases, Evidence, Restrictions, Ranking, Learning
  ├── Services:
  │     ├── D1 Database (`DB`) — 8 MVP tables + 4 correctness/supporting tables
  │     ├── R2 Storage (`MEDIA_BUCKET`) — optional private user menu & meal photos
  │     ├── Atomic Budget Ledger (`worker/services/usage.ts`) — reserve/settle/uncertain/release
  │     ├── Gemini Interactions API v1 (`@google/genai`) — menu OCR, NL onboarding, Search grounding, Ask AI
  │     └── Google Places API (New) v1 — branch identity, discovery, and ephemeral review sampling
  └── Structured JSON Observability (Workers Logs + Traces)
```

## 2. Database Schema — 8 MVP Tables + 4 Supporting Tables

Migration: [`migrations/0001_initial.sql`](../migrations/0001_initial.sql). Foreign keys are enforced (`PRAGMA foreign_keys = ON;`), timestamps are UTC ISO-8601, and every user-owned query scopes by authenticated `user_id`.

### MVP Domain Tables (8)
1. **`users`** — Accounts (`id`, `email`, `password_hash`, `password_salt`, `auth_provider`, `display_name`, `ui_language`, `preferred_currency`, `settings_json`, timestamps).
2. **`profiles`** — Independent household profiles (`primary`, `spouse`, `child`, `companion`).
3. **`preferences`** — Unified explicit + learned attribute rows (`kind`: `'explicit'|'learned'`, `attribute_type`, `attribute_value`, `source`: `'explicit'|'ai_inferred'|'learned'|'user_override'`, `value_json`, `weight` in `[-1, 1]`, `total_weight`, `weighted_signal_sum`, `disagreement`, `evidence_count`, `confidence`, `is_overridden`, `algorithm_version`, `last_evidence_at`, `updated_at`).
4. **`restaurants`** — Confirmed branch identity (`google_place_id` optional, `external_map_provider`, `external_place_id`, `external_map_uri` added in `0002_external_map_links.sql` for Naver Map / KakaoMap / manual / storefront identifiers, `name`, `native_name`, `branch_label`, `formatted_address`, `city`, `country_code`, `primary_cuisine`, `price_level`, `google_maps_uri`, `website_uri`, `verified_branch`). **No persistent raw third-party reviews or Google-provided coordinates stored by default.**
5. **`menu_scans`** — Scan metadata (`page_count` CHECK `1..4`, `image_set_hash` dedup, `image_refs_json`, `detected_language`, `target_language`, `currency`, `extraction_model`, `extraction_confidence`, `is_dev_fixture`).
6. **`dishes`** — Extracted dishes (`canonical_dish_key`, `aliases_json`, `confirmed_ingredients_json`, `inferred_ingredients_json`, `protein`, `cooking_method`, `flavor_attributes_json`, `texture_attributes_json`, `possible_allergens_json`, `dietary_compatibility_json`, `normalized_attributes_json`, `extraction_confidence`, `user_corrected`).
7. **`meal_ratings`** — Unified diary & rating records (`id`, `user_id`, `profile_id`, `restaurant_id`, `dish_id`, `canonical_dish_key`, `dish_name`, `native_dish_name`, `restaurant_name`, `cuisine`, `city`, `country_code`, `price`, `currency`, `photo_r2_key`, `eaten_at`, `rating` `1..5`, `would_order_again`, `service_only_issue`, `tags_json`, `notes`, `dish_attribute_snapshot_json`, `algorithm_version`, `server_revision`, `is_deleted`, timestamps).
8. **`api_usage`** — Cost reservation & reconciliation ledger rows (`reservation_id`, `provider`, `endpoint`, `model`, token counts, `search_queries`, `reserved_cost_usd`, `actual_cost_usd`, `status`: `'reserved'|'settled'|'uncertain'|'released'|'error'`, `latency_ms`, timestamps).

### Supporting Tables for Correctness (4)
- **`user_sessions`** — SHA-256 hashed session tokens with expiry.
- **`rate_limit_buckets`** — Fixed-window per-user/per-IP throttling.
- **`mutation_idempotency`** — Client `mutation_id` deduplication preventing duplicate sync writes or double-teaching.
- **`budget_ledger`** — Atomic conditional reservation balances (`reserved_usd`, `settled_usd`, `limit_usd`) for user and global daily/monthly scopes.

### Deferred Post-MVP Tables (Section 19)
Introduced only when scale or feature requirements justify them: `preference_history`, `menu_images`, `dish_attributes`, `research_records`, `research_sources`, `recommendations`, `meal_entries`, `feedback_tags`, `saved_restaurants`, `saved_dishes`, `application_settings`.

## 3. Worker Routes
- `GET /api/health` — Public health & provider configuration flags (never exposes keys).
- `/api/auth/*` — `POST /register`, `POST /login`, `POST /logout`, `GET /me`, `DELETE /account` (cascading D1 + R2 wipe).
- `/api/profiles/*` — Profile CRUD, explicit preference updates, natural-language onboarding parse, learned override/reset, deterministic `POST /:id/rebuild-taste`.
- `/api/menus/*` — `POST /scan` (max 4 pages, SHA-256 dedup, optional `restaurantId` ownership check, cuisine inference), `POST /dev-fixture` (explicitly labeled sample), `GET /`, `GET /:id`, `PATCH /:menuId/link-restaurant`, `PATCH /dishes/:dishId`.
- `/api/restaurants/*` — `GET /search` (lightweight Places search), `POST /parse-maps-url` (zero-SSRF local parser for Google Maps, Naver Map, and KakaoMap URLs), `POST /identify-storefront`, `POST /` (confirm branch — Google Place ID **optional**), `POST /:id/research` (ephemeral request-memory `ResearchBundle`; works with or without a Google Place ID).
- `POST /api/recommendations/rank` — Zero-AI deterministic ranking accepting optional ephemeral `research` payload for parallel enrichment.
- `POST /api/ask` — Compact contextual food concierge (never sends full diary).
- `/api/diary/*` — `GET /`, `POST /` (idempotent `mutationId`, `restaurantId` ownership check), `PUT /:id` (optimistic `expectedRevision`, returns `409 Conflict` on stale edits), `DELETE /:id` (soft delete + preference rebuild), `GET /export` (JSON/CSV with formula guard), `GET /photo/:mealId`.
- `/api/settings` — Settings stored in `users.settings_json` + live budget/reservation summary.

## 4. Parallel Runtime Extraction & Research Flow
```text
Case A: Restaurant branch confirmed (Google Place ID, Naver Map, KakaoMap, storefront, or manual)
  ├── [Branch 1] POST /api/menus/scan        ──► Render translated menu + provisional taste-only ranking immediately
  └── [Branch 2] POST /api/restaurants/:id/research (parallel, AbortController-cancellable)
                                             ──► Enrich via POST /api/recommendations/rank (0 AI calls)
                                                 with ephemeral ResearchBundle; label "provisional" until merged

Case B: Restaurant branch unknown
  ├── [Branch 1] POST /api/menus/scan
  └── [Branch 2] Storefront / GPS / URL identification (concurrent)
                                             ──► Pause branch-specific research until user confirms exact branch
```
- Cancel stale in-flight requests when the user switches restaurant or scan.
- Enforce deadlines (`AbortSignal.timeout(25_000)`), bounded retries, SHA-256 deduplication, and automatic menu-only fallback if research fails or is disabled.
- **South Korea (`KR`) map routing**: `buildDirectionLinks()` in `shared/data/mapLinks.ts` renders **Open in Naver Map** and **Open in KakaoMap** (no Google Maps directions) whenever `country_code === 'KR'`.

## 5. Offline Sync & Conflict Rules
- Client queues mutations in IndexedDB with stable client-generated IDs and unique `mutationId` keys; retries with bounded exponential backoff (`computeBackoffDelayMs`, capped at 5 minutes) across reloads and foreground `visibilitychange`.
- Server checks `mutation_idempotency` first so retries return the original response without duplicating rows or double-teaching taste preferences.
- Edits/deletes carry `expectedRevision`; if it differs from `meal_ratings.server_revision`, the Worker returns `409 Conflict` containing the authoritative server record and revision for explicit reconciliation.
- Ordering uses server UTC timestamps, never untrusted device clocks.

## 6. Third-Party Data Retention & Caching Policy (Default Policy)
> This reflects proposed conservative defaults pending final legal/TOS sign-off per provider field, attribution, derived data, and caching rules.

| Data type | Storage | Retention / TTL |
|---|---|---|
| Google Place IDs | D1 (`restaurants.google_place_id`) | Persistent only as permitted by current terms |
| Non-Google map IDs/share URLs (`naver_map`, `kakao_map`) | D1 (`restaurants.external_*`) | User-confirmed identifier only; never fetched server-side |
| Google-provided coordinates & metadata | Request memory / transient | Not persisted by default; field-specific permitted TTL only |
| Raw Google Places review snippets | Request memory only | **No persistent caching** unless expressly permitted |
| Derived dish-level research notes & citations | Request memory by default | Returned inline in response; D1 only where permitted with source-specific TTL & attribution |
| User menu photos & meal photos | Private R2 | Until user deletes; compressed on upload |
| User profiles, preferences, diary entries, ratings | D1 | Until user deletes |
| API usage & token logs | D1 (`api_usage`) | 12 months rolling |

## 7. Security, Design & Accessibility Baseline
- **Auth & CSRF**: Supports Cloudflare Access JWT verification (`Cf-Access-Jwt-Assertion` via team JWKS, since Static Assets Workers do not populate `ctx.access`) and first-party PBKDF2-SHA256 (100k iterations) + SHA-256 hashed `HttpOnly; SameSite=Lax` cookies compared with `crypto.subtle.timingSafeEqual`. `sameOriginMutationGuard` blocks cross-origin `POST`/`PUT`/`PATCH`/`DELETE` requests to `/api/*` (`403 csrf_origin_mismatch`).
- **Headers & PWA**: `public/_headers` enforces strict CSP, HSTS (`max-age=31536000; includeSubDomains`), `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy`, immutable `/assets/*` caching, and `no-cache` on `/sw.js`. PNG icons (`180`/`192`/`512`/`maskable-512`) and `umami-shell-v2` SW support Android Chrome & iOS Safari installation.
- **Prompt injection, upload safety & SSRF**: Untrusted menu/web/map text wrapped in `<untrusted_...>` tags; `decodeBase64ToBytes` enforces pre-decode size caps and catches malformed base64; Google Maps, Naver Map, and KakaoMap URLs are parsed locally against domain allowlists with zero arbitrary HTTP fetches.
- **Visual design**: Warm ivory, muted sage, dark forest green, charcoal, subtle terracotta; `color-scheme: light dark` with `light-dark()` + `@media (prefers-color-scheme: dark)` fallback; `@media (forced-colors: active)` support; 4.5:1 text / 3:1 UI contrast; ≥ 44px touch targets; native `<dialog>` via `showModal()` with `overscroll-behavior: contain`.
