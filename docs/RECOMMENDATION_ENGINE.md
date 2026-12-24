# Recommendation Engine — Deterministic Scoring (`shared/engine/recommendations.ts`)

The recommendation engine is **100% deterministic** and executes with **zero AI calls**.

## Step 1: Hard Restrictions (Per Profile, Non-Negotiable)
Before computing any heuristic score, `evaluateRestrictions(dish, profile, explicitPrefs)` evaluates:
- `allergies`
- `strictly_avoided`
- `dietary_restrictions` (`vegetarian`, `vegan`, `pescatarian`, `halal`, `kosher`, `gluten_free`, `dairy_free`, `nut_free`, `shellfish_free`)

Synonym matching covers English, Japanese (kanji/kana/romaji), and Vietnamese keywords (`shared/data/allergens.ts`):
- **`blocked`**: match found in `confirmed_ingredients`, `protein`, explicit `dietary_compatibility` conflict, or dish name. Score is forced to `0` and excluded from top picks.
- **`warning`**: match found in `inferred_ingredients`, `possible_allergens`, common hidden Japanese base ingredients (e.g., `dashi`/`bonito` for fish/vegetarian, `soy sauce`/`miso` for gluten, `tonkotsu` for pork), or low extraction confidence (`< 0.60`) while the user has allergies. Always surfaces a confirmation warning.
- **`safe`**: no detected conflicts.

## Step 2: 4 Independent Scoring Dimensions (0–100, Nullable When Missing)
1. **Taste Compatibility (`tasteScore`)** — baseline `50`:
   - Explicit likes: favorite cuisines (`+14`), dish keywords (`+16`), preferred proteins (`+15`), preferred vegetables (`+8`), cooking methods (`+12`), flavor/texture attributes (`+8` each).
   - Explicit dislikes: disliked ingredients (`-22`).
   - Sensory tolerances (`0–5` scale for spice, sweetness, saltiness, richness): rewards alignment (`+8`) and penalizes exceeding user tolerance (`-10` to `-24`).
   - Learned attribute weights (`learned_preferences`): `weight * confidence * 18` **only** when not contradicted by an explicit rule.
   - Adventurousness adjustment (`0–5`).
2. **Dish-Specific Review Evidence (`reviewScore`)** — `null` when research has zero mentions for the dish. Derived strictly from matched `positive_feedback`, `negative_feedback`, and `recommended_dishes`.
3. **Popularity & Signature Specialties (`popularityScore`)** — `null` when no restaurant research exists. Verified signature dish (`92`), local specialty (`86`), frequently recommended (`82`), other dish at researched restaurant (`50`).
4. **Value for Money (`valueScore`)** — `null` when `dish.price === null` and no research value note exists. Compares currency-converted price to profile budget range (`budget_min..budget_max`).

## Step 3: Missing-Dimension Normalization
When a dimension is `null`, it is **never treated as 0**:
```text
score = sum(dim_i * weight_i for non-null dims) / sum(weight_i for non-null dims)
```
Default weights: **Taste 50% / Reviews 25% / Popularity 15% / Value 10%** (user-configurable in My Taste).

## Step 4: Separate Confidence Metric
Confidence (`0..1`, bucketed as `high` ≥ 0.72, `medium` ≥ 0.45, `low` < 0.45) reflects extraction confidence, active dimension ratio, profile completeness, and research confidence. Heuristic scores are labeled as **Match Score**, never as calibrated scientific probabilities.

## Step 5: Modes & Family Evaluation
- `best_match`, `most_popular`, `eat_like_local`, `best_value`, `try_something_new`, `light_meal`, `quick_meal`, `family_match`.
- In **`family_match`** (2+ selected profiles), every member's allergies are evaluated **independently**. A dish is eligible for shared family recommendations **only** if `status !== 'blocked'` for **every** member. Outputs individual top picks, shared safe picks, child-friendly dishes, a balanced family meal combo, and estimated total cost.
