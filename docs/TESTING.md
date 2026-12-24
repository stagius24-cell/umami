# Testing Plan — Umami

## Automated Tests

### 1. Pure Unit Tests (`pnpm test:unit`, `tests/unit/*.test.ts`)
- **`recommendations.test.ts`**:
  - Default 50/25/15/10 scoring & custom weight overrides.
  - Missing-dimension normalization (missing reviews/popularity/price never penalizes).
  - Hard allergy & dietary restriction blocking (score forced to 0, excluded from top 3).
  - Hidden/inferred allergen warnings (`dashi`, `soy sauce`, low extraction confidence).
  - All 8 recommendation modes (`best_match`, `most_popular`, `eat_like_local`, `best_value`, `try_something_new`, `light_meal`, `quick_meal`, `family_match`).
  - Family mode never averages away an individual member's allergy; calculates total meal cost.
- **`tasteLearning.test.ts`**:
  - 2★ pork ramen tagged `too_fatty` lowers `richness:high`/`flavor:fatty` strongly without penalizing `protein:pork` or `category:ramen`.
  - Single-event delta clamp prevents one bad meal from eliminating a category.
  - `service_only_issue` produces zero preference updates.
  - `too_expensive` does not penalize flavor/protein weights.
  - Explicit user override (`is_overridden = 1`) resists automatic overwrite.
  - Full chronological replay matches incremental updates.
- **`normalization.test.ts`**: Japanese/English/Vietnamese ingredient & allergen synonym detection.
- **`schemasAndSecurity.test.ts`**: Zod v4 validation of malformed/injected AI JSON, prompt-injection stripping, URL scheme sanitization, SSRF-safe Google Maps URL parsing.
- **`currencyAndPhrases.test.ts`**: FX conversion accuracy & polite Japanese ordering/allergy card generation.

### 2. Cloudflare Workers Runtime + D1 Integration Tests (`pnpm test:workers`, `tests/workers/api.test.ts`)
- Auth registration, login, session cookie verification, logout, account deletion cascading D1/R2 cleanup.
- Strict cross-user isolation (User B cannot access/edit/delete User A's profiles, menus, dishes, or diary entries).
- Dev Fixture menu creation -> deterministic ranking -> meal rating (`too_fatty`) -> D1 persisted `learned_preferences` & `preference_history` -> ranking visibly shifts on subsequent request.
- Daily spending budget enforcement blocks paid provider calls cleanly.
- Missing `GEMINI_API_KEY` / `GOOGLE_PLACES_API_KEY` returns honest `503 provider_not_configured` (never fake data).

## Manual & Browser QA
- Mobile viewport (~390×844) visual verification across all 5 tabs in both light and dark modes.
- Native `<dialog>` focus/dismissal, scroll containment, and Waiter Card legibility.
- Offline banner, IndexedDB cached menu viewing, and offline rating queue.
- `wrangler deploy --dry-run` build verification.
