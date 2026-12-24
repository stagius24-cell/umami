# AGENTS.md — Umami Engineering Conventions (v3)

## Core Rules
1. **Verified Current APIs Only**:
   - Gemini: `@google/genai` >= 3.8.0 **Interactions API (`v1`)**. Never use deprecated `gemini-2.5-*`, `gemini-2.0-*`, or `gemini-1.5-*` models. Never use `response_mime_type`; use `response_format: { type: 'text', mime_type: 'application/json', schema }`. Pass `store: false` on one-shot requests.
   - Model identifiers live in `wrangler.jsonc` `vars` (`GEMINI_MODEL_LITE`, `GEMINI_MODEL_DEFAULT`, `GEMINI_MODEL_PRO`).
   - Google Places: Places API (New) v1 with minimal `X-Goog-FieldMask` tiers. Never fetch arbitrary URLs from user input (zero SSRF).
2. **Cloudflare Workers Best Practices**:
   - Generate `worker-configuration.d.ts` via `pnpm types` (`wrangler types`); never hand-write duplicate `Env` interfaces.
   - Keep `compatibility_date` current (`2026-12-24`) with `nodejs_compat`.
   - Keep `observability.enabled = true`, `observability.logs.enabled = true`, and `observability.traces.enabled = true`.
   - Never set `assets.directory` in `wrangler.jsonc` when using `@cloudflare/vite-plugin`.
   - Use `zod` >= 4.5.0 for all request and AI-output validation.
   - No mutable request state at module scope; no `Math.random()` for tokens/IDs; compare secrets in constant time with `crypto.subtle.timingSafeEqual` on SHA-256 digests.
   - Never commit `.dev.vars`, `.env`, API keys, or secrets.
3. **v3 Product, Retention & Integrity Guardrails**:
   - Keep schema lean: 8 MVP domain tables (`users`, `profiles`, `preferences`, `restaurants`, `menu_scans`, `dishes`, `meal_ratings`, `api_usage`) plus small correctness tables (`user_sessions`, `rate_limit_buckets`, `mutation_idempotency`, `budget_ledger`). Defer Post-MVP tables.
   - Enforce **max 4 pages per menu scan** in MVP.
   - Reserve conservative max cost **atomically** in `budget_ledger` (user + global daily/monthly caps) before every paid API call; settle actual cost on success and retain reservations on uncertain outcomes.
   - Default to **no persistent third-party content storage**: keep raw Google Places review snippets, Google metadata/coordinates, and derived web research in request memory unless explicitly permitted by provider terms.
   - Never silently fall back to mock AI/Places responses (`503 provider_not_configured`). Clearly label dev fixtures (`is_dev_fixture = 1`).
   - Separate confirmed menu ingredients from inferred ingredients. Never label a dish `"safe"` solely from AI inference (use `'no_detected_conflict' | 'warning' | 'blocked'`).
   - Never manufacture review counts, quotes, prices, or probabilities.
   - Hard allergies/exclusions ALWAYS override heuristic scores and are evaluated independently per family member.
   - Ranking, mode switching, rating updates, taste rebuilding, diary filtering, and currency conversion MUST execute deterministically with zero AI calls.
4. **UI & Accessibility**:
   - Warm ivory, muted sage, dark forest green, charcoal, subtle terracotta; `color-scheme: light dark` and `light-dark()` with `@media (prefers-color-scheme: dark)` fallback and `@media (forced-colors: active)`.
   - ≥ 44px mobile touch targets; 4.5:1 text / 3:1 UI contrast; native `<dialog>` via `showModal()` with `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop` (`overflow: hidden`).
5. **Documentation & Verification**:
   - Keep only the lean 5-file `docs/` tree (`ARCHITECTURE.md`, `SCORING_AND_LEARNING.md`, `API_COST_AND_PROMPTS.md`, `TESTING.md`, `PROGRESS.md`).
   - Run `pnpm typecheck`, `pnpm test`, and commit coherent changes after each major phase.
