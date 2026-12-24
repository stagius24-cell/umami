# AGENTS.md — Umami Engineering Conventions

## Core Rules
1. **Use current verified APIs only**:
   - Gemini: `@google/genai` >= 3.8.0 **Interactions API (`v1`)**. Never use deprecated `gemini-2.5-*`, `gemini-2.0-*`, or `gemini-1.5-*` models. Never use `response_mime_type`; use `response_format: { type: 'text', mime_type: 'application/json', schema }`. Pass `store: false` on one-shot requests.
   - Model identifiers are configured via `wrangler.jsonc` `vars` (`GEMINI_MODEL_LITE`, `GEMINI_MODEL_DEFAULT`, `GEMINI_MODEL_PRO`).
   - Google Places: Places API (New) v1 with minimal `X-Goog-FieldMask` tiers. Never fetch arbitrary URLs from user input (no SSRF).
2. **Cloudflare Workers best practices**:
   - Generate `worker-configuration.d.ts` via `pnpm types` (`wrangler types`); never hand-write duplicate `Env` interfaces.
   - Keep `compatibility_date` current (`2026-12-24`) with `nodejs_compat`.
   - Keep `observability.enabled = true`, `observability.logs.enabled = true`, and `observability.traces.enabled = true`.
   - Never set `assets.directory` in `wrangler.jsonc` when using `@cloudflare/vite-plugin`.
   - Use `zod` >= 4.5.0 for all request and AI-output validation.
   - Never store mutable request state at module scope; never use `Math.random()` for tokens/IDs; compare secrets in constant time with `crypto.subtle.timingSafeEqual` on SHA-256 digests.
   - Never commit `.dev.vars`, `.env`, API keys, or secrets.
3. **Product & Integrity Principles**:
   - Never silently fall back to fake/mock AI or Places responses. Explicitly return `503 provider_not_configured` when credentials are absent.
   - Clearly label development fixture menus (`is_dev_fixture = 1`).
   - Separate verified menu ingredients from inferred ingredients in schemas, API, and UI.
   - Never manufacture review counts, quotes, or numerical popularity scores.
   - Hard allergy/strict-avoidance checks ALWAYS override heuristic scores and are evaluated independently for every family member.
   - Ordinary ranking, meal ratings, taste learning, diary filtering, and currency conversion MUST execute deterministically with zero AI calls.
4. **UI & CSS Standards**:
   - Warm ivory, muted sage green, dark forest green, charcoal, subtle terracotta; support light and dark mode using `color-scheme: light dark` and `light-dark()` with `@media (prefers-color-scheme: dark)` fallback.
   - Use native `<dialog>` via `showModal()`; never set `display` on `dialog` unconditionally (scope to `dialog[open]`); include `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop` (`overflow: hidden`).
   - Ensure 4.5:1 text contrast and 3:1 UI component contrast, plus `@media (forced-colors: active)` support.
5. **Verification before commit**:
   - Run `pnpm typecheck`, `pnpm test`, and `pnpm build` after each major phase.
   - Update `docs/PROGRESS.md` honestly to reflect tested vs pending items.
