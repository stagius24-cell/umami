# Testing Plan — Umami (v3)

## 1. Unit Tests (`pnpm test:unit`, `tests/unit/*.test.ts`)
- **`evidence.test.ts`**:
  - Configurable quality weights (`1.0` review, `0.9` publication, `0.7` blog, `0.3` vague, `0.0` official).
  - Official signature claims excluded from customer sentiment.
  - Deduplication by independent source (canonical URL / claim signature), not search hits.
  - Shrinkage toward neutral `50` using two equivalent neutral observations.
  - Uncertain dish matches excluded; zero valid claims return `null` (unavailable).
  - Supporting ($\ge 60$) and conflicting ($\le 45$) claims preserved visibly.
- **`recommendations.test.ts`**:
  - Missing-dimension normalization formula $S = \sum_{i \in A} w_i s_i / \sum_{i \in A} w_i$.
  - All v3 mode presets (`best_match`, `most_popular`, `eat_like_local`, `best_value`, `try_something_new`, `family_match`, `light_meal`, `quick_meal`).
  - Tie-breaker order: `overallScore` → `personalTasteScore` → `evidenceConfidence` → lower known price → stable `dish.id`.
  - Empty $A$ returns `unranked: true`; zero active weights return `unranked: true` + user warning.
  - Value requires credible basis (price alone returns `null`).
  - Discovery novelty boost ($\le +10$) only when unfamiliar AND baseline taste $\ge 60$, capped at `100`, never boosts disliked/excluded dishes.
  - Family mode uses **minimum** individual taste score + independent hard restrictions.
  - AI-inferred dishes never labeled `"safe"`; restriction status uses `'no_detected_conflict' | 'warning' | 'blocked'`.
- **`tasteLearning.test.ts`**:
  - Bounded reversible formula `clamp(sum(w * s) / (2 + sum(w)), -1, 1)` and display scale `50 + 50 * learned`.
  - Direct tag weight `1.0` replaces generic `0.25` signal for same attribute (no double-count).
  - 2★ pork ramen tagged `too_fatty` strongly lowers `richness:high` with **zero** negative penalty on `pork` or `ramen`.
  - Service-only ratings and budget tags emit zero taste observations.
  - Disagreement and confidence tracked separately.
  - Edit/delete full reversibility via `rebuildLearnedPreferences()`.
  - Canonical dish alias mapping (`牛タン` / `牛タン焼き`) without allergy propagation.
- **`securityAndUtils.test.ts`**:
  - Zod v4 `scanMenuRequestSchema` enforces max 4 pages/scan.
  - Prompt-injection wrapper, SSRF-safe Google Maps URL parser, CSV formula guard, FX conversion, Japanese waiter ordering phrases.

## 2. Cloudflare Workers + D1 Integration Tests (`pnpm test:workers`, `tests/workers/api.test.ts`)
- Auth register/login/logout/me/cascading delete + cross-user data isolation.
- Dev Fixture (`is_dev_fixture = 1`) menu → deterministic provisional ranking → rating creation (`too_fatty`) → measurable shift in subsequent ranking with zero AI calls.
- Rating edit (`PUT /api/diary/:id`) and soft delete (`DELETE /api/diary/:id`) rebuild learned preferences cleanly (reversibility).
- Duplicate `mutationId` returns cached result without duplicating rows or double-teaching.
- Stale `expectedRevision` returns `409 Conflict` with authoritative server revision.
- Atomic budget reservation reserves across user + global caps, rejects when exhausted (`429 budget_exceeded`), settles actual cost, and retains uncertain reservations.
- Missing `GEMINI_API_KEY` / `GOOGLE_PLACES_API_KEY` returns `503 provider_not_configured` (never fake data).

## 3. Phase 8 Field Testing (California Japanese Restaurants, Pre-Trip)
- Real vertical, handwritten, dimly lit, and 4-page printed Japanese menus (verify adaptive 1280px vs high-res crop legibility).
- Ambiguous chain/branch names (verify exact branch prompt, never mixed reviews).
- Sparse/zero-review restaurants (verify honest insufficient-evidence note and graceful menu-only fallback).
- Real Android Chrome + iOS Safari camera capture, PWA install, and offline rating queue sync.
- Measure actual p50/p95 latency, token counts, and Google Search grounding billing.
