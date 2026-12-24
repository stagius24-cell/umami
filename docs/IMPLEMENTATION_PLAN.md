# Implementation Plan — Umami

- **Phase 0**: Architecture verification (Cloudflare Workers/Vite/D1/R2, Gemini Interactions API `v1`, Places API New `v1`), config scaffolding, full documentation suite.
- **Phase 1**: D1 migration (22 tables), `wrangler types`, Hono Worker skeleton, auth (CF Access JWT + PBKDF2 cookie sessions), profiles, settings, design system (`light-dark()`), 5-tab mobile navigation, NL onboarding modal.
- **Phase 2**: Camera-first multi-page menu compression & SHA-256 hashing, R2 image storage, Gemini multimodal extraction + model escalation + Zod v4 validation, dish correction modal, clearly labeled Dev Fixture Tokyo Izakaya menu.
- **Phase 3**: Google Places API (New) client with tiered field masks, SSRF-safe Google Maps URL parser, storefront identification, branch verification, native-language Gemini Search grounding orchestrator, traceable source citations.
- **Phase 4**: Dish normalization, canonical JP/EN/VI allergen/restriction evaluator, deterministic 50/25/15/10 recommendation engine with missing-dimension normalization, 8 modes, family meal combos, Waiter ordering card.
- **Phase 5**: Meal rating workflow (13+ feedback tags + service-issue isolation), deterministic adaptive taste learning engine, historical replay, My Taste dashboard (explicit vs AI vs learned, edit/override/reset, weight sliders, usage/budget controls, account deletion).
- **Phase 6**: Discover page (7 modes, filters, lightweight cards, on-demand research), compact contextual Ask AI assistant, Food Diary with multi-facet filters, favorites, JSON/CSV export.
- **Phase 7**: PWA manifest + icons, versioned service worker, IndexedDB offline cache for saved menus/restaurants/diary + queued offline rating sync, EN/VI i18n, FX conversion.
- **Phase 8**: Unit tests, `@cloudflare/vitest-plugin` Workers + D1 integration tests, live local server QA via browser subagent (mobile light/dark), security audit, `wrangler deploy --dry-run`, final docs sync.
