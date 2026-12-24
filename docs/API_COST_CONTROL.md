# API Cost Control Strategy

## Current Verified Model Routing (December 2026)

| Tier | Env Variable | Model | Pricing (USD / 1M tokens) | Usage |
|------|--------------|-------|---------------------------|-------|
| Lite | `GEMINI_MODEL_LITE` | `gemini-3.5-flash-lite` | $0.30 in / $2.50 out | NL taste onboarding parse, lightweight Ask AI, fallback JSON structuring |
| Default | `GEMINI_MODEL_DEFAULT` | `gemini-helium` | $1.50 in / $7.50 out | Multimodal menu OCR/translation, Google Search grounded research, contextual Ask AI |
| Pro Fallback | `GEMINI_MODEL_PRO` | `gemini-4-neon` | $3.00 in / $15.00 out | Auto-escalation ONLY when menu extraction confidence < 0.55 or user explicitly requests re-scan |

Google Search grounding billing (Gemini 3+): 5,000 free search requests/month shared across project, then **$14 per 1,000 executed search queries**.

## Zero-AI Operations
- Dish ranking & recommendation mode switching
- Family meal combination generation
- Meal rating persistence & adaptive taste learning updates
- Historical taste recalculation
- Food diary filtering, favorites, JSON/CSV export
- Currency conversion using stored FX rates
- Waiter ordering cards & allergy confirmations
- Google Maps URL parsing

## Google Places API (New) v1 Field Masks
- **Discovery / Search (Pro / Enterprise without reviews)**: omits `reviews` and `editorialSummary` to avoid unnecessary Atmosphere SKU charges on list views.
- **On-Demand Place Details**: requests `reviews` and `editorialSummary` only when the user opens a specific restaurant or runs research.

## Enforcement Controls
- **Client-side compression**: max 1600px long edge, JPEG quality 0.82 before upload.
- **SHA-256 deduplication**: identical menu image sets return cached D1 results with zero Gemini calls.
- **TTL caching**: Places metadata (24h), grounded research (7d).
- **Pre-flight spending caps**: `checkBudget()` checks daily and monthly totals in `api_usage` against `application_settings.daily_budget_usd` and `monthly_budget_usd` before any paid API call.
- **User kill switch**: `enable_restaurant_research = 0` disables external research and runs lightweight menu-only ranking.
- **Per-user rate limits**: D1-backed `rate_limit_buckets`.
