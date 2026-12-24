# Umami — Personal AI Food Companion

Umami is a mobile-first Progressive Web App (PWA) built on **Cloudflare Workers**, **Cloudflare D1**, **Cloudflare R2**, **React 19**, **Tailwind CSS v4**, the **Gemini Interactions API (`v1`)**, and the **Google Places API (New)**.

Designed for Japan first while staying country- and language-agnostic, Umami helps travelers:
- Discover restaurants aligned with their personal or family taste profiles.
- Scan single or multi-page foreign-language menus (vertical Japanese, handwritten, printed, menu boards) via phone camera or upload.
- Identify and verify the exact restaurant branch before researching reviews and specialties.
- Receive explainable, deterministic dish recommendations ranked with configurable weights (`50% taste / 25% dish reviews / 15% popularity & signature / 10% value`) and independent hard-allergy enforcement.
- Show high-contrast Japanese/native-language ordering and allergy cards to waitstaff.
- Rate meals with attribute-specific feedback tags that deterministically evolve persistent taste memory without paid AI calls.
- Keep an offline-accessible Food Diary with automatic sync when connectivity returns.

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   pnpm install
   ```
2. **Configure local secrets**:
   Copy `.env.example` to `.dev.vars` and fill in:
   - `SESSION_SECRET` (required for signing session cookies; generate with `openssl rand -hex 32`)
   - `GEMINI_API_KEY` (required for live menu scanning, natural-language onboarding, grounded research, and Ask AI)
   - `GOOGLE_PLACES_API_KEY` (required for live restaurant discovery and Place Details)
   - Optional: `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` to verify Cloudflare Access JWTs.
3. **Generate Worker types & apply local D1 migrations**:
   ```bash
   pnpm types
   pnpm db:migrate:local
   ```
4. **Start local dev server (React + Hono Worker + local D1/R2)**:
   ```bash
   pnpm dev
   ```
5. **Run unit tests, Workers D1 tests, typecheck, and production build**:
   ```bash
   pnpm typecheck
   pnpm test
   pnpm build
   pnpm deploy:dry-run
   ```

## Note on Live AI vs. Development Fixtures

Umami **never** silently substitutes mock data when `GEMINI_API_KEY` or `GOOGLE_PLACES_API_KEY` is missing. Endpoints return a structured `503` with `code: "provider_not_configured"`. To evaluate the ranking engine, waiter cards, Food Diary, and adaptive taste learning without API keys, the Scan page includes an explicit, clearly labeled **"Load Sample Tokyo Izakaya Menu (Dev Fixture)"** button.

## Documentation Index

- [AGENTS.md](./AGENTS.md) — Engineering conventions and agent guardrails
- [docs/PRODUCT_REQUIREMENTS.md](./docs/PRODUCT_REQUIREMENTS.md)
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md)
- [docs/DESIGN_SYSTEM.md](./docs/DESIGN_SYSTEM.md)
- [docs/RECOMMENDATION_ENGINE.md](./docs/RECOMMENDATION_ENGINE.md)
- [docs/TASTE_LEARNING.md](./docs/TASTE_LEARNING.md)
- [docs/API_COST_CONTROL.md](./docs/API_COST_CONTROL.md)
- [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md)
- [docs/PROGRESS.md](./docs/PROGRESS.md)
- [docs/TESTING.md](./docs/TESTING.md)
