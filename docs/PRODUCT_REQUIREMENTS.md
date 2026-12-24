# Product Requirements — Umami

## Vision
Umami is a mobile-first, installable Progressive Web App (PWA) acting as an intelligent personal food concierge. Initial focus is **Japan**, while database schemas, research query generators, currency formatting, and ordering phrases remain country- and language-agnostic for international travel.

## Primary Navigation (5 Tabs)
Bottom navigation bar with **Scan** as the prominent centered action:
1. **Discover** — Restaurant search and personalized discovery (`Best for Me`, `Local Favorites`, `Hidden Gems`, `Family Friendly`, `Best Value`, `Must-Try Regional`, `Surprise Me`).
2. **Ask AI** — Compact contextual food assistant scoped to the active restaurant, menu, profile, research, and relevant recent meals.
3. **Scan** (center prominent) — Camera-first multi-page menu scanner, restaurant identification & branch verification, top-3 ranked recommendations, full translated menu, dish correction, and waiter ordering card.
4. **Food Diary** — Visual meal journal with multi-facet filtering, favorites, would-order-again filter, and JSON/CSV export.
5. **My Taste** — Multi-profile taste dashboard distinguishing explicit choices, AI-parsed traits, and rating-learned preferences, plus scoring weight sliders, API usage/budget controls, theme/language/currency settings, and account deletion.

## Non-Negotiable Acceptance Criteria
- Installable Android/mobile PWA with service worker and offline history + queued meal rating sync.
- Multi-profile household support (primary, spouse, children, combined family recommendations without averaging away individual allergies).
- Camera + gallery multi-page upload with intelligent compression and SHA-256 deduplication.
- Structured AI extraction validated with Zod v4 distinguishing confirmed vs inferred ingredients, preserving `null` when prices are missing.
- Restaurant identification supporting GPS, nearby search, manual name search, Google Maps URL parsing (SSRF-safe), storefront photo, and detected menu name, with explicit branch verification.
- Grounded native-language research (e.g. `おすすめメニュー`, `人気メニュー`, `口コミ`, `名物`, `食べログ`) with traceable source URLs, timestamps, language, and explicit limitation notices when evidence is sparse.
- Deterministic scoring engine (`50/25/15/10` default configurable weights) with missing-dimension normalization, separate confidence metric, 8 recommendation modes, and hard restriction override.
- Deterministic adaptive taste memory engine responding specifically to feedback tags (e.g., 2★ pork ramen tagged "Too fatty" reduces richness/fatty preference without penalizing pork or ramen), ignoring service-only issues, supporting full historical recalculation.
- Server-side API keys, per-user D1 data isolation, cost logging, daily/monthly spending caps, and account deletion.
