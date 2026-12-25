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
   - The Version History in My Taste settings is generated from the latest 10 commits by `vite.config.ts` at build time. Keep commit subjects clear and user-readable: every push is included automatically in the next build, and each entry links to its GitHub commit. Before every push, run `node version-history.mjs --refresh-history` on the main branch before committing and include version-history.json for shallow builds. Deploy from the pushed commit and verify the live history starts with that commit and contains ten entries.

## Visual direction for every Umami screen

Use the Bolder playbook from [Impeccable](https://github.com/pbakaus/impeccable) for UI refinements across sign-in, the five tabs, and dialogs. The project shortcut is `$bolder` (equivalent to `$impeccable bolder`). The upstream skill and its version are recorded in `skills-lock.json`. To restore the project installation on a fresh checkout, run:

```sh
npx skills add https://github.com/pbakaus/impeccable --skill impeccable --agent codex
```

Read `.agents/skills/impeccable/SKILL.md` and `reference/bolder.md` under that skill. If the launcher is unavailable, use the Umami design guidance below.

- Design for someone holding a phone at a restaurant. Give each view one clear priority, such as taking a photo, choosing a dish, asking a question, or logging a meal. Keep secondary controls within reach and reveal details on demand.
- Use the existing forest masthead, terracotta 旨 seal, warm paper surfaces and sage selection states. Keep the active navigation marker visible with motion disabled. Reserve warning and danger treatments for genuine risks or destructive actions.
- Use `.u-title` for page names and `.u-display` for a single editorial focus such as a profile name or illustrated invitation. Use the existing sans face for controls, tabular figures for scores and prices, and the serif face for dish names. Avoid competing large headings.
- Keep lists easy to scan with spacing and rules. Prefer one grouped surface over nested cards. Preserve the full source credit, dietary warnings and visible sample labels. Never imply that an example photo came from a restaurant.
- Check both English and Vietnamese with long dish names and profile labels. Inspect light and dark layouts at 320 × 568 and 390 × 844, including an empty page, populated results, keyboard focus and a dialog. Keep 44 px targets and the contrast requirements above. Use `E2E_SCREENSHOT_DIR=/tmp/umami-review pnpm test:e2e` for local visual review.
