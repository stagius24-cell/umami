import { useState } from 'react';
import { ChevronLeft, ChevronRight, Check } from 'lucide-react';
import type { ExplicitPreferences } from '@shared/types/domain';
import { CANONICAL_ALLERGENS, DIETARY_RULES } from '@shared/data/allergens';

const TOTAL_STEPS = 5;

const CUISINE_OPTIONS = [
  'Japanese', 'Korean', 'Ramen', 'Izakaya', 'Sushi', 'Vietnamese',
  'Thai', 'Chinese', 'Italian', 'French', 'BBQ', 'Street Food',
];

const PROTEIN_OPTIONS = [
  { value: 'chicken', label: 'Chicken' },
  { value: 'beef', label: 'Beef' },
  { value: 'pork', label: 'Pork' },
  { value: 'fish', label: 'Fish' },
  { value: 'shellfish', label: 'Shellfish' },
  { value: 'tofu', label: 'Tofu' },
  { value: 'egg', label: 'Egg' },
  { value: 'offal', label: 'Offal / Intestine' },
];

const METHOD_OPTIONS = [
  'grilled', 'raw', 'steamed', 'stir-fried', 'fried', 'soup', 'braised', 'smoked',
];

const TEXTURE_OPTIONS = [
  'crispy', 'tender', 'chewy', 'silky', 'crunchy', 'juicy',
];

const DISLIKE_OPTIONS = [
  'fishy smell', 'cilantro', 'liver', 'too oily', 'bitter', 'raw onion',
];

const SPICE_CHOICES = [
  { value: 1, label: 'Mild' },
  { value: 2, label: 'Warm' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Spicy' },
  { value: 5, label: 'Fiery' },
];

const THREE_CHOICES = {
  sweetnessTolerance: [
    { value: 1, label: 'Not sweet' },
    { value: 3, label: 'Balanced' },
    { value: 5, label: 'Love sweet' },
  ],
  richnessTolerance: [
    { value: 1, label: 'Light & clean' },
    { value: 3, label: 'Balanced' },
    { value: 5, label: 'Rich & hearty' },
  ],
  adventurousness: [
    { value: 1, label: 'Classic' },
    { value: 3, label: 'Open-minded' },
    { value: 5, label: 'Try anything!' },
  ],
} as const;

const STEP_META = [
  { title: 'Which cuisines do you crave?', subtitle: 'Pick as many as you like.' },
  { title: 'Rank your favorite proteins', subtitle: 'Tap in order — #1 is your top pick. Tap again to remove.' },
  { title: 'Cooking styles & textures', subtitle: 'What usually makes you say yes?' },
  { title: 'What is your flavor vibe?', subtitle: 'Quick 1-tap picks for spice, sweetness, and style.' },
  { title: 'Anything to skip or avoid?', subtitle: 'Allergies always override every recommendation score.' },
];

interface TasteQuizProps {
  draft: ExplicitPreferences;
  onChange: (next: ExplicitPreferences) => void;
  onFinish: () => void;
  onSkip: () => void;
  saving: boolean;
}

function toggleList(list: string[], value: string): string[] {
  const lower = value.toLowerCase();
  const exists = list.some((item) => item.toLowerCase() === lower);
  return exists ? list.filter((item) => item.toLowerCase() !== lower) : [...list, value];
}

export function TasteQuiz({ draft, onChange, onFinish, onSkip, saving }: TasteQuizProps) {
  const [step, setStep] = useState(0);
  const progressPct = Math.round(((step + 1) / TOTAL_STEPS) * 100);
  const secondsLeft = Math.max(5, (TOTAL_STEPS - step) * 10);
  const meta = STEP_META[step];

  const getRank = (value: string) => {
    const idx = draft.preferredProteins.findIndex((p) => p.toLowerCase() === value.toLowerCase());
    return idx >= 0 ? idx + 1 : null;
  };

  return (
    <div className="space-y-4">
      {/* Progress bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
          <span className="tabular-nums">Step {step + 1} of {TOTAL_STEPS}</span>
          <span className="tabular-nums">~{secondsLeft}s left</span>
        </div>
        <div
          role="progressbar"
          aria-label="Taste quiz progress"
          aria-valuemin={1}
          aria-valuemax={TOTAL_STEPS}
          aria-valuenow={step + 1}
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--muted)' }}
        >
          <div
            className="h-full rounded-full transition-all duration-200"
            style={{ width: `${progressPct}%`, backgroundColor: 'var(--primary)' }}
          />
        </div>
      </div>

      {/* Step Header */}
      <div className="space-y-0.5">
        <h3 className="font-serif-display text-lg font-semibold leading-snug">{meta.title}</h3>
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>{meta.subtitle}</p>
      </div>

      {/* Step Content */}
      {step === 0 && (
        <div className="flex flex-wrap gap-2">
          {CUISINE_OPTIONS.map((cuisine) => {
            const active = draft.favoriteCuisines.some((c) => c.toLowerCase() === cuisine.toLowerCase());
            return (
              <button
                key={cuisine}
                type="button"
                data-active={active}
                aria-pressed={active}
                onClick={() => onChange({ ...draft, favoriteCuisines: toggleList(draft.favoriteCuisines, cuisine) })}
                className="u-chip px-3.5 text-sm"
              >
                {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{cuisine}</span>
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && (
        <div className="grid grid-cols-2 gap-2">
          {PROTEIN_OPTIONS.map((protein) => {
            const rank = getRank(protein.value);
            return (
              <button
                key={protein.value}
                type="button"
                data-active={rank !== null}
                aria-pressed={rank !== null}
                onClick={() => onChange({ ...draft, preferredProteins: toggleList(draft.preferredProteins, protein.value) })}
                className="u-chip justify-between px-3 text-sm"
              >
                <span className="truncate">{protein.label}</span>
                {rank !== null && (
                  <span
                    className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums"
                    style={{ backgroundColor: 'var(--primary-ink)', color: 'var(--primary)' }}
                  >
                    #{rank}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
              Cooking styles
            </p>
            <div className="flex flex-wrap gap-2">
              {METHOD_OPTIONS.map((method) => {
                const active = draft.preferredCookingMethods.some((m) => m.toLowerCase() === method);
                return (
                  <button
                    key={method}
                    type="button"
                    data-active={active}
                    aria-pressed={active}
                    onClick={() => onChange({ ...draft, preferredCookingMethods: toggleList(draft.preferredCookingMethods, method) })}
                    className="u-chip capitalize text-sm"
                  >
                    {method}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
              Favorite textures
            </p>
            <div className="flex flex-wrap gap-2">
              {TEXTURE_OPTIONS.map((tex) => {
                const active = draft.texturePreferences.some((x) => x.toLowerCase() === tex);
                return (
                  <button
                    key={tex}
                    type="button"
                    data-active={active}
                    aria-pressed={active}
                    onClick={() => onChange({ ...draft, texturePreferences: toggleList(draft.texturePreferences, tex) })}
                    className="u-chip capitalize text-sm"
                  >
                    {tex}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold">Spice level</p>
            <div className="flex flex-wrap gap-1.5">
              {SPICE_CHOICES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-active={draft.spiceTolerance === opt.value}
                  aria-pressed={draft.spiceTolerance === opt.value}
                  onClick={() => onChange({ ...draft, spiceTolerance: opt.value })}
                  className="u-chip px-3 text-xs"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {(
            [
              ['sweetnessTolerance', 'Sweetness'],
              ['richnessTolerance', 'Richness'],
              ['adventurousness', 'Adventurousness'],
            ] as const
          ).map(([field, label]) => (
            <div key={field} className="space-y-1.5">
              <p className="text-xs font-semibold">{label}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {THREE_CHOICES[field].map((opt) => {
                  const active = draft[field] === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-active={active}
                      aria-pressed={active}
                      onClick={() => onChange({ ...draft, [field]: opt.value })}
                      className="u-chip px-2 text-xs"
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold">Dislikes (soft penalty)</p>
            <div className="flex flex-wrap gap-1.5">
              {DISLIKE_OPTIONS.map((item) => {
                const active = draft.dislikedIngredients.some((d) => d.toLowerCase() === item);
                return (
                  <button
                    key={item}
                    type="button"
                    data-active={active}
                    aria-pressed={active}
                    onClick={() => onChange({ ...draft, dislikedIngredients: toggleList(draft.dislikedIngredients, item) })}
                    className="u-chip capitalize text-xs"
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <fieldset className="min-w-0 space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--danger)' }}>
            <legend className="px-1 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
              Strict allergies (override all scores)
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {CANONICAL_ALLERGENS.slice(0, 12).map((a) => {
                const active = draft.allergies.includes(a.code);
                return (
                  <button
                    key={a.code}
                    type="button"
                    data-active={active}
                    aria-pressed={active}
                    onClick={() => onChange({ ...draft, allergies: toggleList(draft.allergies, a.code) })}
                    className="u-chip px-2.5 text-xs"
                  >
                    {a.labelEn}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {DIETARY_RULES.map((rule) => {
                const active = draft.dietaryRestrictions.includes(rule.code);
                return (
                  <button
                    key={rule.code}
                    type="button"
                    data-active={active}
                    aria-pressed={active}
                    onClick={() => onChange({ ...draft, dietaryRestrictions: toggleList(draft.dietaryRestrictions, rule.code) })}
                    className="u-chip px-2.5 text-xs"
                  >
                    {rule.labelEn}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      )}

      {/* Navigation controls */}
      <div className="flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
        {step > 0 ? (
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            className="u-btn-secondary px-3 text-sm"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>
        ) : (
          <button type="button" onClick={onSkip} className="u-btn-secondary px-3 text-sm">
            Skip for now
          </button>
        )}

        {step < TOTAL_STEPS - 1 ? (
          <button
            type="button"
            onClick={() => setStep((s) => s + 1)}
            className="u-btn-primary px-4 text-sm"
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={onFinish}
            className="u-btn-primary px-4 text-sm"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Finish & Save'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
