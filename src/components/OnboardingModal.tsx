import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ExplicitPreferences, ProfileWithPreferences } from '@shared/types/domain';
import { CANONICAL_ALLERGENS, DIETARY_RULES } from '@shared/data/allergens';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from './ModalDialog';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  profile: ProfileWithPreferences;
}

const listToText = (arr: string[]) => arr.join(', ');
const textToList = (txt: string) =>
  txt
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function OnboardingModal({ open, onClose, profile }: OnboardingModalProps) {
  const { settings, refreshProfiles, showToast, activeMenu, rerunRanking } = useApp();
  const [tab, setTab] = useState<'ai' | 'manual'>('ai');
  const [description, setDescription] = useState(profile.explicit.rawOnboardingText ?? '');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [draft, setDraft] = useState<ExplicitPreferences>(profile.explicit);

  useEffect(() => {
    if (open) {
      setDraft(profile.explicit);
      setDescription(profile.explicit.rawOnboardingText ?? '');
      setAiError(null);
      setAiSummary(null);
    }
  }, [open, profile]);

  const toggleItem = (key: 'allergies' | 'dietaryRestrictions', value: string) => {
    setDraft((prev) => {
      const exists = prev[key].includes(value);
      return {
        ...prev,
        [key]: exists ? prev[key].filter((x) => x !== value) : [...prev[key], value],
      };
    });
  };

  const handleParse = async () => {
    if (description.trim().length < 5) {
      setAiError('Describe at least a few likes, dislikes, or restrictions.');
      return;
    }
    setAiError(null);
    setParsing(true);
    try {
      const res = await api.profiles.parseOnboarding(profile.id, {
        description: description.trim(),
        targetLanguage: settings.uiLanguage,
      });
      setDraft({ ...res.preferences, profileId: profile.id });
      setAiSummary(res.summary || 'Parsed! Review and adjust below before saving.');
      setTab('manual');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'provider_not_configured') {
        setAiError(`${err.message} Switch to "Quick Editor" to enter preferences manually with zero AI calls.`);
      } else {
        setAiError(err instanceof Error ? err.message : 'Failed to parse taste description.');
      }
    } finally {
      setParsing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.profiles.savePreferences(profile.id, {
        ...draft,
        rawOnboardingText: description.trim() || draft.rawOnboardingText,
      });
      await refreshProfiles();
      if (activeMenu) await rerunRanking({ menu: activeMenu });
      showToast(`Saved taste profile for ${profile.name}.`);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={`Taste Profile — ${profile.name}`}
      subtitle="Explicit preferences always override inferred or meal-learned signals."
      footer={
        tab === 'manual' ? (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="u-btn-secondary">
              Cancel
            </button>
            <button type="submit" form="prefs-editor-form" disabled={saving} className="u-btn-primary">
              {saving ? 'Saving…' : 'Save Preferences'}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab('ai')}
          className="u-chip justify-center"
          data-active={tab === 'ai'}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Describe Naturally</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('manual')}
          className="u-chip justify-center"
          data-active={tab === 'manual'}
        >
          <span>Quick Editor (No AI)</span>
        </button>
      </div>

      {tab === 'ai' ? (
        <div className="space-y-3">
          <label htmlFor="nl-taste-desc" className="block text-sm font-medium">
            Tell Umami how you like to eat
          </label>
          <textarea
            id="nl-taste-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder='Example: "I enjoy grilled seafood, savory dishes, crispy textures and spicy food. I dislike overly sweet sauces and fatty meat. Severe shellfish allergy."'
            className="u-input"
          />
          {aiError && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 text-xs leading-relaxed"
              style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              {aiError}
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={handleParse} disabled={parsing} className="u-btn-primary flex-1">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{parsing ? 'Parsing…' : 'Convert to Profile'}</span>
            </button>
            <button type="button" onClick={() => setTab('manual')} className="u-btn-secondary">
              Skip to Manual
            </button>
          </div>
        </div>
      ) : (
        <form id="prefs-editor-form" onSubmit={handleSave} className="space-y-4">
          {aiSummary && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--sage)', color: 'var(--ink)' }}
            >
              {aiSummary}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="pref-cuisines" className="block text-xs font-semibold">
              Favorite cuisines (comma-separated)
            </label>
            <input
              id="pref-cuisines"
              type="text"
              className="u-input"
              placeholder="Japanese, Izakaya, Vietnamese, Ramen"
              value={listToText(draft.favoriteCuisines)}
              onChange={(e) => setDraft({ ...draft, favoriteCuisines: textToList(e.target.value) })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pref-proteins" className="block text-xs font-semibold">
                Preferred proteins
              </label>
              <input
                id="pref-proteins"
                type="text"
                className="u-input"
                placeholder="fish, chicken, tofu"
                value={listToText(draft.preferredProteins)}
                onChange={(e) => setDraft({ ...draft, preferredProteins: textToList(e.target.value) })}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pref-methods" className="block text-xs font-semibold">
                Preferred cooking methods
              </label>
              <input
                id="pref-methods"
                type="text"
                className="u-input"
                placeholder="grilled, steamed, raw"
                value={listToText(draft.preferredCookingMethods)}
                onChange={(e) => setDraft({ ...draft, preferredCookingMethods: textToList(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pref-flavors" className="block text-xs font-semibold">
                Preferred flavors
              </label>
              <input
                id="pref-flavors"
                type="text"
                className="u-input"
                placeholder="savory, umami, spicy, smoky"
                value={listToText(draft.flavorPreferences)}
                onChange={(e) => setDraft({ ...draft, flavorPreferences: textToList(e.target.value) })}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pref-textures" className="block text-xs font-semibold">
                Preferred textures
              </label>
              <input
                id="pref-textures"
                type="text"
                className="u-input"
                placeholder="crispy, flaky, tender"
                value={listToText(draft.texturePreferences)}
                onChange={(e) => setDraft({ ...draft, texturePreferences: textToList(e.target.value) })}
              />
            </div>
          </div>

          <fieldset className="space-y-2.5 rounded-xl border p-3" style={{ borderColor: 'var(--border)' }}>
            <legend className="px-1 text-xs font-semibold">Sensory Tolerances (0–5)</legend>
            {(
              [
                ['spiceTolerance', 'Spice'],
                ['sweetnessTolerance', 'Sweetness'],
                ['saltinessTolerance', 'Saltiness'],
                ['richnessTolerance', 'Richness / Fatty'],
                ['adventurousness', 'Adventurousness'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="flex items-center gap-3">
                <label htmlFor={`slider-${field}`} className="w-32 text-xs font-medium">
                  {label}
                </label>
                <input
                  id={`slider-${field}`}
                  type="range"
                  min={0}
                  max={5}
                  step={1}
                  value={draft[field]}
                  onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}
                  className="flex-1"
                />
                <span className="w-6 text-right text-xs font-semibold tabular-nums">{draft[field]}</span>
              </div>
            ))}
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="pref-budget-min" className="block text-xs font-semibold">
                Meal budget min ({draft.budgetCurrency})
              </label>
              <input
                id="pref-budget-min"
                type="number"
                min={0}
                className="u-input tabular-nums"
                placeholder="e.g. 800"
                value={draft.budgetMin ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, budgetMin: e.target.value === '' ? null : Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pref-budget-max" className="block text-xs font-semibold">
                Meal budget max ({draft.budgetCurrency})
              </label>
              <input
                id="pref-budget-max"
                type="number"
                min={0}
                className="u-input tabular-nums"
                placeholder="e.g. 2000"
                value={draft.budgetMax ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, budgetMax: e.target.value === '' ? null : Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-disliked" className="block text-xs font-semibold">
              Disliked ingredients (soft penalty)
            </label>
            <input
              id="pref-disliked"
              type="text"
              className="u-input"
              placeholder="cilantro, liver"
              value={listToText(draft.dislikedIngredients)}
              onChange={(e) => setDraft({ ...draft, dislikedIngredients: textToList(e.target.value) })}
            />
          </div>

          <fieldset className="space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--danger)' }}>
            <legend className="px-1 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
              Allergies & Strict Exclusions (override all scores)
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {CANONICAL_ALLERGENS.slice(0, 12).map((a) => {
                const active = draft.allergies.includes(a.code);
                return (
                  <button
                    key={a.code}
                    type="button"
                    onClick={() => toggleItem('allergies', a.code)}
                    className="u-chip min-h-10 px-2.5 py-1 text-xs"
                    data-active={active}
                  >
                    {a.labelEn}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1 pt-2">
              <label htmlFor="pref-strict" className="block text-xs font-medium">
                Additional strictly avoided ingredients
              </label>
              <input
                id="pref-strict"
                type="text"
                className="u-input"
                placeholder="e.g. raw egg, bonito flakes"
                value={listToText(draft.strictlyAvoided)}
                onChange={(e) => setDraft({ ...draft, strictlyAvoided: textToList(e.target.value) })}
              />
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {DIETARY_RULES.map((rule) => {
                const active = draft.dietaryRestrictions.includes(rule.code);
                return (
                  <button
                    key={rule.code}
                    type="button"
                    onClick={() => toggleItem('dietaryRestrictions', rule.code)}
                    className="u-chip min-h-10 px-2.5 py-1 text-xs"
                    data-active={active}
                  >
                    {rule.labelEn}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </form>
      )}
    </ModalDialog>
  );
}
