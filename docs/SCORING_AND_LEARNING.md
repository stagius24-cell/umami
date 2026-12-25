# Scoring, Evidence & Adaptive Learning — Umami (v3)

All ranking, mode switching, evidence weighting, restriction checks, and taste learning updates execute **deterministically with zero AI calls**.

## 1. Evidence-Weighted Research Scoring (`shared/engine/evidence.ts`)

- Claims are linked to an **exact confirmed branch** and **canonical dish match** (`isExactDishMatch === true`). Uncertain matches are excluded from numerical review scoring until confirmed.
- Official restaurant/menu claims (`official_claim`) inform **signature status only**, never customer sentiment.
- Deduplicate syndicated/repeated hits by counting **independent sources** (canonical URL or normalized claim signature), never raw search result counts.
- Never infer dish-level sentiment from restaurant-level star ratings. Language alone is never a reliability score.

### Initial Configurable Source Quality Weights
| Source type | Weight | Role |
|---|---:|---|
| `detailed_independent_review` | `1.0` | Dish review sentiment + signature context |
| `independent_publication` | `0.9` | Dish review sentiment + signature context |
| `detailed_travel_blog` | `0.7` | Dish review sentiment + signature context |
| `vague_mention` | `0.3` | Weak dish review sentiment |
| `official_claim` | `0.0` | Signature status only (excluded from sentiment) |

### Shrinkage Formula for Dish Review Score
Given independent, verified-branch, exact-match claims with quality weight $q_k > 0$ and sentiment $s_k \in [0, 100]$:

$$\text{reviewScore} = \frac{\sum q_k \cdot s_k + 2 \cdot 50}{\sum q_k + 2}$$

If zero valid independent claims exist, `dishReviewScore` is `null` (**unavailable**), **never** `0`. Both supporting ($\ge 60$) and conflicting ($\le 45$) claims remain visible without fabricating numerical review counts.

## 2. Deterministic Recommendation Engine (`shared/engine/recommendations.ts`)

### Hard Restrictions First (`shared/engine/restrictions.ts`)
- Evaluated **independently per profile**; allergies and strict exclusions override all scores and are **never averaged away**.
- Status values: `'blocked'` (match in confirmed ingredients/protein/dish name or strict dietary conflict → score forced to `0`), `'warning'` (inferred/possible allergen, common hidden Japanese bases such as dashi/shoyu/tonkotsu, or low scan confidence), or `'no_detected_conflict'`.
- **Never** label a dish `"safe"` solely from AI inference. When a profile has allergies/exclusions and ingredients are inferred or extraction confidence is low, surface explicit staff-confirmation guidance.

### Base Weights (`Best Match for Me`)
| Dimension | Weight | Availability Requirement |
|---|---:|---|
| Personal taste compatibility | `50%` | Always computed (neutral `50` baseline when no preference evidence exists, low taste confidence) |
| Dish-specific review evidence | `25%` | Requires $\ge 1$ valid independent exact-match claim |
| Verified popularity / signature status | `15%` | Requires verified signature/local-specialty/recommended evidence |
| Value for money | `10%` | Requires known price **AND** credible comparative basis (user budget range, portion info, or research value observation); **price alone is not proof of value** |

### Missing-Dimension Normalization Formula
Do not penalize dishes when review, popularity, or value evidence is missing. Compute the final heuristic score ($0\text{–}100$) strictly across the set $A$ of available dimensions:

$$S = \frac{\sum_{i \in A} w_i \cdot s_i}{\sum_{i \in A} w_i}$$

- **Distinct outputs kept separate**: `personalTasteScore`, `dishReviewScore` (`number | null`), `overallScore` (`number | null`), `evidenceConfidence`, and `tasteConfidence`. Never describe heuristic scores as probabilities.
- **Evidence confidence**: combines weighted dimension coverage $\sum_{i \in A} w_i$ (out of total configured weight), source quality, and extraction confidence. Missing evidence reduces confidence, not necessarily rank.
- **Taste confidence**: computed separately from explicit preference coverage and learned rating evidence.
- **Edge cases**:
  - If $A = \emptyset$, mark dish `unranked: true` with `overallScore: null`.
  - If $\sum_{i \in A} w_i = 0$, return `unranked: true` with a warning asking the user to restore a relevant weight.

### Tie-Breaker Order
1. Higher `overallScore` (if available)
2. Higher `personalTasteScore`
3. Higher `evidenceConfidence`
4. Lower known `price` (in dish currency)
5. Stable `dish.id` lexical order

### Mode Weight Presets (Section 9)
| Mode | Taste | Reviews | Popularity | Value | Special Rule |
|---|---:|---:|---:|---:|---|
| `best_match` | 50% | 25% | 15% | 10% | User-configurable base weights |
| `most_popular` | 15% | 35% | 45% | 5% | Emphasizes verified review & signature signals |
| `eat_like_local` | 20% | 30% | 40% | 10% | Boosts verified local/regional specialties |
| `best_value` | 25% | 20% | 10% | 45% | Emphasizes budget/portion/value evidence |
| `try_something_new` | 30% | 25% | 35% | 10% | Adds up to `+10` novelty boost to taste ONLY for unfamiliar dishes with baseline taste $\ge 60/100$; capped at `100`; never rewards disliked attributes or bypasses exclusions |
| `family_match` | 45% | 25% | 15% | 15% | Uses **minimum** individual taste score across selected profiles; hard restrictions evaluated independently per person |
| `light_meal` / `quick_meal` | 50% | 20% | 15% | 15% | Applies light-cooking or quick-serve filter/penalty |

## 3. Concrete Adaptive Taste Memory Algorithm (`shared/engine/tasteLearning.ts`)

Algorithm version: **`v3.0`** — bounded, idempotent, and fully reversible from active `meal_ratings`.

### Signal & Weight Mapping
- Star rating signal: $s_{\text{star}} = \frac{\text{stars} - 3}{2} \in [-1, +1]$ (`1★ = -1.0`, `2★ = -0.5`, `3★ = 0.0`, `4★ = +0.5`, `5★ = +1.0`).
- **Generic observation weight**: `0.25` (applied to confirmed attributes; uncertain/inferred attributes are reduced to `0.10` or excluded when confidence `< 0.65`).
- **Direct tag weight**: `1.0` with signed signal in `[-1, +1]`:
  - `too_fatty`: `-1.0` on `richness:high`, `flavor:fatty`, `flavor:rich`
  - `too_oily`: `-1.0` on `richness:high`, `flavor:oily`
  - `too_salty`: `-1.0` on `saltiness:high`, `flavor:salty`
  - `too_sweet`: `-1.0` on `sweetness:high`, `flavor:sweet`
  - `too_spicy`: `-1.0` on `spiciness:high`, `flavor:spicy`
  - `too_fishy`: `-1.0` on `flavor:fishy`
  - `too_bland`: `-1.0` on `flavor:mild`, `flavor:bland`; `+0.4` on `flavor:savory`
  - `too_chewy`: `-1.0` on `texture:chewy`
  - `great_flavor`: `+1.0` on dish flavors & cooking method
  - `perfect_texture`: `+1.0` on dish textures & cooking method
  - `would_order_again`: `+0.8` on confirmed protein, cooking method & category
  - `too_expensive` / `excellent_value`: **value signal only** — excluded from taste preference learning
  - `service_issue` / `serviceOnlyIssue === true`: **zero observations emitted**
- **No double-counting**: a direct tag for `(attributeType, attributeValue)` replaces the generic star signal for that attribute.
- **Unrelated-attribute suppression**: when targeted negative tags explain a low rating (`stars <= 2`), suppress generic negative updates to unrelated attributes (e.g., 2★ pork ramen tagged `too_fatty` gives `-1.0` (w=`1.0`) to `richness:high`, and **zero** negative penalty to `protein:pork` or `category:ramen`).

### Bounded & Reversible Aggregation Formula
For each `(profile_id, attribute_type, attribute_value)` across all active (`is_deleted = 0`) ratings:

$$\text{learned} = \text{clamp}\left(\frac{\sum (\text{weight} \cdot \text{signal})}{2 + \sum \text{weight}}, -1, 1\right)$$

- Neutral prior denominator `+2` ensures a single meal cannot dominate or eliminate a category (e.g., one `too_fatty` tag yields `-1.0 / (2 + 1.0) = -0.333`).
- Optional `0–100` UI display scale: `50 + 50 * learned`.
- **Disagreement**: `1 - |sum(w * s)| / sum(w * |s|)` in `[0, 1]`.
- **Confidence**: `(sum(w) / (2 + sum(w))) * (1 - 0.5 * disagreement)` — tracked separately from probability.
- **Explicit precedence**: explicit preferences always override learned values; `user_override` rows are never overwritten. Never infer strict exclusions or allergies from ratings.
- **Full reversibility**: editing or deleting any rating triggers deterministic `rebuildLearnedPreferences()` over active ratings using immutable `dish_attribute_snapshot_json`.

### Canonical Dish Memory
`resolveCanonicalDish()` maps aliases to language-independent keys (e.g., `牛タン` / `牛タン焼き` / `beef tongue` → `beef_tongue`, `칼국수` / `kalguksu` → `kalguksu`, `만두` / `mandu` → `mandu`) while keeping restaurant-specific variants separate. Uncertain dishes are never merged and allergies are never propagated across variants.

## 4. Complete Family Meal Planner (`buildPlannedFamilyMeal`)
- Classifies non-blocked dishes deterministically into `main`, `shared_plate`, `side`, `soup`, `drink`, and `dessert` via `classifyCourseRole()`.
- Selects 1–2 distinct mains/shared plates (preferring varied proteins), ensures a child-friendly non-blocked dish when a `child` profile is dining, and adds up to 1 side, 1 soup, and 1 drink.
- **Safety:** never averages away individual restrictions; any dish `blocked` for **any** selected member is excluded before planning.
- **Honest pricing:** items with `price === null` are marked `priceUnknown: true` and counted in `unknownPriceCount` (never treated as zero). Combined household `budgetTargetLocal` sums configured member `budgetMax` values in the local currency.
- **No fabricated set menus:** every plan explicitly states it is a suggested à la carte combination, not a verified restaurant set menu.

## 5. Discover Scoring & Walking Clusters (`shared/engine/discovery.ts`)
- Deterministic zero-external-API scoring across all 7 modes (`best_for_me`, `local_favorites`, `hidden_gems`, `family_friendly`, `best_value`, `must_try_regional`, `surprise_me`), using explicit cuisines/dishes, positive learned terms (`weight >= 0.2`), regional specialty rules (JP, KR, VN cities), and user D1 visited history (`restaurants` + `meal_ratings`) for `surprise_me`.
- Walking-distance clusters: `under_5_min` (`≤ 400 m`), `walk_5_15_min` (`401–1200 m`), `over_15_min` (`> 1200 m`), and `distance_unknown` (`null`), with `estimateWalkingMinutes` at ~80 m/min.

Toppings, refills and portion changes remain in the full menu with restriction checks. Before choosing individual or family recommendations, exclude these modifiers by section and dish name, regardless of score or price.
