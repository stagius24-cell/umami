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
| Phase 1 — Foundation (Backend & Schema) | Complete (Backend); UI next | Auth, D1 migration (`0001_initial.sql`, 28 SQL commands), profiles, settings, budget ledger, and tests green; React UI shell next. |
| Phase 2 — Menu Intelligence | Backend ready | Max 4-page Gemini scan + dev fixture + dish correction routes implemented; camera/UI pending. |
| Phase 3 — Recommendation Engine | Engine + API verified | Exact v3 deterministic scoring, presets, hard restrictions, evidence scoring verified (`19/19` unit tests); UI pending. |
| Phase 4 — Adaptive Learning | Engine + API verified | Reversible `v3.0` learning + idempotent rating CRUD + `409` revision conflicts + rebuild verified in Workers D1; UI pending. |
| Phase 5 — Restaurant Intelligence | Backend ready | Ephemeral Places + Search grounding orchestrator ready; parallel UI enrichment pending. |
| Phase 6 — Discovery & Family | Pending UI | Backend search endpoint ready; Discover & Family UI pending. |
| Phase 7 — Travel Readiness | Pending UI | PWA manifest/SW/icons scaffolded; IndexedDB offline sync queue & EN/VI UI pending. |
| Phase 8 — Field Testing & Deploy | Pending | Requires live API keys, California real-menu tests, and remote D1/R2 setup. |

## Verification Snapshot (v3 Alignment Commit)
- `pnpm types` — regenerated `worker-configuration.d.ts` with v3 budget vars.
- `pnpm db:migrate:local` — applied `0001_initial.sql` cleanly (8 MVP domain tables + 4 supporting tables, 28 SQL statements).
- `pnpm exec tsc -p tsconfig.worker.json --noEmit` — passed (`0` errors).
- `pnpm test:unit` (Vitest `4.1.12`) — `4` files, `19/19` tests passed (`evidence`, `recommendations`, `tasteLearning`, `securityAndUtils`).
- `pnpm test:workers` (`@cloudflare/vitest-plugin` + Miniflare D1) — `3/3` integration tests passed (auth + cross-user isolation + `503 provider_not_configured`, dev-fixture → rank → idempotent `too_fatty` → rank shift → `409` conflict → delete reversal, atomic budget ledger reserve/settle/uncertain/exhaustion).
- Frontend `src/` UI shell has not been built yet (scheduled next).

## Open Decisions / External Setup Required
1. **API credentials**: `GEMINI_API_KEY` and `GOOGLE_PLACES_API_KEY` (not yet set locally; live routes return honest `503 provider_not_configured`).
2. **Cloudflare remote bindings**: Remote D1 (`umami-db`), R2 (`umami-media`), and account deployment target.
3. **Auth provider choice**: First-party PBKDF2 cookie auth is active by default; confirm whether Cloudflare Access Zero Trust (`CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD`) will be enabled in production.
4. **Spend caps**: Defaults set conservatively to `$0.75/day`, `$8.00/month` per user and `$5.00/day`, `$50.00/month` global — confirm before production launch.
5. **Third-party retention policy**: Defaulted to request-memory only for Google metadata, Places review snippets, and grounded research citations until current provider TOS are formally approved.
