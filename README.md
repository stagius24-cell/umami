# Umami — Personal AI Food Companion (v3)

Umami is a mobile-first Progressive Web App (PWA) for Android Chrome and iOS Safari built on **Cloudflare Workers + Static Assets**, **Cloudflare D1**, optional **private Cloudflare R2**, **React 19**, **Tailwind CSS v4**, the **Gemini Interactions API (`v1`)**, and the **Google Places API (New)**.

Designed for Japan first while staying country- and language-agnostic, Umami helps travelers discover restaurants, scan foreign-language menus (up to 4 pages per scan), verify the exact branch, research dish-level reviews in parallel, rank dishes deterministically with missing-dimension normalization and hard allergy overrides, display high-contrast **Show to Waiter** cards, and evolve persistent taste memory deterministically from meal ratings.

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   pnpm install
   ```
2. **Configure local secrets**:
   Copy `.env.example` to `.dev.vars` and fill in:
   - `SESSION_SECRET` (generate with `openssl rand -hex 32`)
   - `GEMINI_API_KEY` (required for live menu scanning, natural-language onboarding, grounded research, Ask AI)
   - `GOOGLE_PLACES_API_KEY` (required for live restaurant discovery and branch details)
   - Optional: `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` for Cloudflare Access JWT verification.
3. **Generate Worker types & apply local D1 migrations (8 MVP tables + 4 supporting tables)**:
   ```bash
   pnpm types
   pnpm db:migrate:local
   ```
4. **Run checks, tests, and dev server**:
   ```bash
   pnpm typecheck
   pnpm test
   pnpm dev
   ```

## Note on Live AI vs. Development Fixtures

Umami **never** silently substitutes fake AI or Google Places responses when credentials are missing. Endpoints return structured `503` with `code: "provider_not_configured"`. For offline evaluation of ranking, restrictions, waiter cards, and adaptive learning, use the explicit **"Load Sample Tokyo Izakaya Menu (Dev Fixture)"** endpoint (`POST /api/menus/dev-fixture`).

## Documentation (`docs/`)
- [AGENTS.md](./AGENTS.md) — Engineering conventions and v3 guardrails
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Stack, 8 MVP tables, Worker routes, parallel runtime flow, retention defaults
- [docs/SCORING_AND_LEARNING.md](./docs/SCORING_AND_LEARNING.md) — Exact missing-dimension normalization, tie-breakers, mode presets, evidence weighting, reversible learning formula
- [docs/API_COST_AND_PROMPTS.md](./docs/API_COST_AND_PROMPTS.md) — Model routing, atomic budget reservations, scan caps, prompt templates
- [docs/TESTING.md](./docs/TESTING.md) — Unit, Workers D1, and California field-testing plan
- [docs/PROGRESS.md](./docs/PROGRESS.md) — v1 → v3 migration log, phase status, open decisions
