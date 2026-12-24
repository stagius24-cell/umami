# Adaptive Taste Learning Engine (`shared/engine/tasteLearning.ts`)

Meal ratings update `learned_preferences` **deterministically** inside application logic — **zero AI calls** are ever required for rating updates or recalculation.

## Core Safeguards
1. **Explicit Preferences Win**: User-defined overrides (`is_overridden = 1` / `source = 'user_override'`) are never overwritten by automatic rating updates.
2. **Attribute-Targeted Attribution**: When a user attaches an attribute-specific negative tag (e.g., rating a 2★ pork ramen with `"Too fatty"`), the engine applies:
   - Strong negative delta (`-0.35`) to the blamed attributes (`richness:high`, `flavor:fatty`, `flavor:oily`).
   - Dampened micro-delta (`0.08×`, capped at `-0.02`) on unrelated dish attributes (`protein:pork`, `category:ramen`, `cuisine:japanese`).
   Thus one overly rich bowl of pork ramen lowers preference for fatty/rich dishes without banning pork or ramen.
3. **Service Issues Excluded**: If `service_only_issue = true` (or only `service_issue` tag is selected), zero taste updates are emitted.
4. **Budget Tags Isolated**: `too_expensive` and `excellent_value` do not alter flavor/protein preference weights.
5. **Single-Event Clamp**: Every rating delta is clamped to `[-0.35, +0.35]`, and cumulative weights stay inside `[-1.0, +1.0]`. One negative meal can never eliminate a category.
6. **Confidence Growth**: `confidence = min(0.98, 1 - exp(-evidence_count / 3.5))` modulated by directional consistency across repeated experiences.
7. **Auditability & Replay**: Every delta appends a versioned record to `preference_history`. `recalculateFromHistory()` clears automatic learned entries (preserving `user_override`) and deterministically replays all chronological meal ratings.
