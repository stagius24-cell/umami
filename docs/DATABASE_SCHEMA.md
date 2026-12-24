# Database Schema — Cloudflare D1 (`migrations/0001_initial.sql`)

Foreign keys are enabled (`PRAGMA foreign_keys = ON;`). Every user-owned table carries `user_id` (or joins to a parent scoped by `user_id`) and enforces ownership checks in every query.

## Tables (22 Total)
1. `users` — Authenticated accounts (`id`, `email`, `password_hash`, `password_salt`, `auth_provider`, `display_name`, `ui_language`, `preferred_currency`, timestamps).
2. `user_sessions` — Hashed session tokens with expiry (`id`, `user_id`, `token_hash`, `expires_at`, `created_at`).
3. `profiles` — Independent household profiles (`primary`, `spouse`, `child`, `companion`).
4. `explicit_preferences` — User-defined structured taste sliders (0–5), arrays (cuisines, dishes, proteins, vegetables, cooking methods, flavors, textures, disliked, strictly avoided, allergies, dietary restrictions), budget range, adventurousness, and raw onboarding text.
5. `learned_preferences` — Per-profile weighted attribute scores (`-1.0..1.0`), confidence (`0..1`), evidence count, source (`ai_inferred`, `learned`, `user_override`), and override lock flag.
6. `preference_history` — Audit log of every versioned weight change (`version`, `previous_weight`, `new_weight`, `delta`, `reason`, `source_rating_id`).
7. `restaurants` — User-confirmed restaurant identity (`google_place_id`, `name`, `native_name`, `branch_label`, address, city, country_code, lat/lng, `verified_branch`) plus TTL-bounded `provider_metadata_json` & `provider_expires_at`.
8. `menus` — Scanned menu metadata (`image_set_hash` for dedup, `detected_language`, `target_language`, `currency`, `extraction_model`, `extraction_confidence`, `is_dev_fixture`).
9. `menu_images` — Page-level image hashes (`sha256_hash`), optional `r2_key`, dimensions, MIME type.
10. `dishes` — Extracted dishes separating `confirmed_ingredients_json` from `inferred_ingredients_json`, nullable `price`, attributes, `possible_allergens_json`, `dietary_compatibility_json`, `extraction_confidence`, `user_corrected`.
11. `dish_attributes` — Normalized attribute rows (`attribute_type`, `attribute_value`, `confidence`, `is_confirmed`).
12. `research_records` — TTL-bounded grounded research synthesis (`queries_executed_json`, specialties, recommended/signature dishes, positive/negative dish feedback, local specialties, value/portion notes, `places_review_sample_note`, `research_confidence`, `evidence_limitations`, `search_suggestions_html`, `expires_at`).
13. `research_sources` — Individual cited URLs, titles, languages, snippets, `source_type`, `retrieved_at`, `expires_at`.
14. `recommendations` — Snapshot of ranked outputs (`profile_ids_json`, `mode`, `weights_json`, `results_json`).
15. `meal_entries` — Food Diary entries with `attributes_snapshot_json` for deterministic taste recalculation, optional `photo_r2_key`.
16. `meal_ratings` — 1–5 star rating, `would_order_again`, `service_only_issue`, `learning_applied`.
17. `feedback_tags` — Attribute-level feedback codes (`too_fatty`, `too_salty`, `great_flavor`, etc.).
18. `saved_restaurants` — User bookmarks.
19. `saved_dishes` — Bookmarked dishes per optional profile.
20. `api_usage` — Token, search query, cost USD, latency, and status telemetry for `gemini` and `google_places`.
21. `application_settings` — Language, translation target, currency, theme, `enable_restaurant_research`, `store_menu_images_r2`, scoring weights, daily/monthly budgets.
22. `rate_limit_buckets` — Fixed-window per-user/per-IP request throttling state.

## Retention & Deletion
- Account deletion (`DELETE /api/auth/account`) removes all R2 objects owned by the user and deletes the `users` row, cascading across all dependent tables.
- Expired `research_records`, `research_sources`, and `provider_metadata_json` are refreshed on demand and pruned lazily during research calls.
