import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ExplicitPreferences, ProfileWithPreferences } from '@shared/types/domain';
import { CANONICAL_ALLERGENS, DIETARY_RULES } from '@shared/data/allergens';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from './ModalDialog';
import { TasteQuiz } from './TasteQuiz';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  profile: ProfileWithPreferences;
  initialTab?: 'quiz' | 'manual' | 'ai';
}

const listToText = (arr: string[]) => arr.join(', ');
const textToList = (txt: string) =>
  txt
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function OnboardingModal({ open, onClose, profile, initialTab = 'quiz' }: OnboardingModalProps) {
  const { t, settings, refreshProfiles, showToast, activeMenu, rerunRanking } = useApp();
  const [tab, setTab] = useState<'quiz' | 'manual' | 'ai'>(initialTab);
  const [description, setDescription] = useState(profile.explicit.rawOnboardingText ?? '');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<ExplicitPreferences>(profile.explicit);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setTyped({});
      setDraft(profile.explicit);
      setDescription(profile.explicit.rawOnboardingText ?? '');
      setAiError(null);
      setAiSummary(null);
    }
  }, [open, profile, initialTab]);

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
      setTyped({});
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

  const saveDraft = async () => {
    setSaving(true);
    try {
      await api.profiles.savePreferences(profile.id, {
        ...draft,
        rawOnboardingText: description.trim() || draft.rawOnboardingText,
      });
      try {
        localStorage.setItem(`umami_taste_quiz_dismissed_${profile.id}`, '1');
      } catch { /* ignore storage errors */ }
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveDraft();
  };

  const handleSkipQuiz = () => {
    try {
      localStorage.setItem(`umami_taste_quiz_dismissed_${profile.id}`, '1');
    } catch { /* ignore storage errors */ }
    onClose();
  };

  return (
    <ModalDialog
      maxWidthClass="taste-editor"
      open={open}
      onClose={handleSkipQuiz}
      title={`${t.modals.onboardingTitle} — ${profile.name}`}
      subtitle={tab === 'quiz' ? 'Under 1 minute · Zero AI calls · Edit anytime.' : t.modals.onboardingSubtitle}
      footer={
        tab === 'manual' ? (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={handleSkipQuiz} className="u-btn-secondary">
              {t.common.cancel}
            </button>
            <button type="submit" form="prefs-editor-form" disabled={saving} className="u-btn-primary">
              {saving ? t.modals.saving : t.modals.savePreferences}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="mb-4 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setTab('quiz')}
          className="u-chip justify-center px-2 text-xs"
          data-active={tab === 'quiz'}
        >
          <span>Taste Quiz</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('manual')}
          className="u-chip justify-center px-2 text-xs"
          data-active={tab === 'manual'}
        >
          <span>Quick Editor</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('ai')}
          className="u-chip justify-center px-2 text-xs"
          data-active={tab === 'ai'}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Describe</span>
        </button>
      </div>

      {tab === 'quiz' ? (
        <TasteQuiz
          draft={draft}
          onChange={setDraft}
          onFinish={() => void saveDraft()}
          onSkip={handleSkipQuiz}
          saving={saving}
        />
      ) : tab === 'ai' ? (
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
            <textarea
              id="pref-cuisines"
              rows={2}
              className="u-input"
              placeholder="Japanese, Izakaya, Vietnamese, Ramen"
              value={typed.favoriteCuisines ?? listToText(draft.favoriteCuisines)}
              onChange={(e) => {
                setTyped({ ...typed, favoriteCuisines: e.target.value });
                setDraft({ ...draft, favoriteCuisines: textToList(e.target.value) });
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pref-proteins" className="block text-xs font-semibold">
                Preferred proteins
              </label>
              <textarea
                id="pref-proteins"
                rows={2}
                className="u-input"
                placeholder="fish, chicken, tofu"
                value={typed.preferredProteins ?? listToText(draft.preferredProteins)}
              onChange={(e) => {
                setTyped({ ...typed, preferredProteins: e.target.value });
                setDraft({ ...draft, preferredProteins: textToList(e.target.value) });
              }}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pref-methods" className="block text-xs font-semibold">
                Preferred cooking methods
              </label>
              <textarea
                id="pref-methods"
                rows={2}
                className="u-input"
                placeholder="grilled, steamed, raw"
                value={typed.preferredCookingMethods ?? listToText(draft.preferredCookingMethods)}
              onChange={(e) => {
                setTyped({ ...typed, preferredCookingMethods: e.target.value });
                setDraft({ ...draft, preferredCookingMethods: textToList(e.target.value) });
              }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pref-flavors" className="block text-xs font-semibold">
                Preferred flavors
              </label>
              <textarea
                id="pref-flavors"
                rows={2}
                className="u-input"
                placeholder="savory, umami, spicy, smoky"
                value={typed.flavorPreferences ?? listToText(draft.flavorPreferences)}
              onChange={(e) => {
                setTyped({ ...typed, flavorPreferences: e.target.value });
                setDraft({ ...draft, flavorPreferences: textToList(e.target.value) });
              }}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pref-textures" className="block text-xs font-semibold">
                Preferred textures
              </label>
              <textarea
                id="pref-textures"
                rows={2}
                className="u-input"
                placeholder="crispy, flaky, tender"
                value={typed.texturePreferences ?? listToText(draft.texturePreferences)}
              onChange={(e) => {
                setTyped({ ...typed, texturePreferences: e.target.value });
                setDraft({ ...draft, texturePreferences: textToList(e.target.value) });
              }}
              />
            </div>
          </div>

          <fieldset className="min-w-0 space-y-2 border-y py-3" style={{ borderColor: 'var(--border)' }}>
            <legend className="pr-2 text-sm font-semibold">{t.modals.toleranceTitle}</legend>
            {(
              [
                ['spiceTolerance', t.modals.spiceTolerance],
                ['sweetnessTolerance', t.modals.sweetnessTolerance],
                ['saltinessTolerance', t.modals.saltinessTolerance],
                ['richnessTolerance', t.modals.richnessTolerance],
                ['adventurousness', t.modals.adventurousness],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <div className="flex items-center justify-between gap-2 text-sm font-medium">
                  <label htmlFor={`slider-${field}`}>{label}</label>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--primary)]">
                    {draft[field] === 0 ? t.modals.savedZero : `${draft[field]} / 5`}
                  </span>
                </div>
                <div className="relative h-11">
                  <div aria-hidden="true" className="absolute inset-x-3 top-1/2 flex h-1 -translate-y-1/2 items-center justify-between bg-[var(--border-strong)]">
                    <span className="absolute h-full bg-[var(--primary)]" style={{ width: `${Math.max(0, draft[field] - 1) * 25}%` }} />
                    {[1, 2, 3, 4, 5].map(point => (
                      <span key={point} className="relative w-0">
                        <span className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${point <= draft[field] ? 'bg-[var(--primary)]' : 'bg-[var(--border-strong)]'}`} />
                      </span>
                    ))}
                  </div>
                  <input
                    id={`slider-${field}`}
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={Math.max(1, draft[field])}
                    aria-valuetext={draft[field] === 0 ? t.modals.savedZero : undefined}
                    onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}
                    onClick={draft[field] === 0 ? e => setDraft({ ...draft, [field]: Number(e.currentTarget.value) }) : undefined}
                    className="taste-range"
                  />
                </div>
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
            <textarea
              id="pref-disliked"
              rows={2}
              className="u-input"
              placeholder="cilantro, liver"
              value={typed.dislikedIngredients ?? listToText(draft.dislikedIngredients)}
              onChange={(e) => {
                setTyped({ ...typed, dislikedIngredients: e.target.value });
                setDraft({ ...draft, dislikedIngredients: textToList(e.target.value) });
              }}
            />
          </div>

          <fieldset className="min-w-0 space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--danger)' }}>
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
                    className="u-chip px-2.5 py-1 text-xs"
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
              <textarea
                id="pref-strict"
                rows={2}
                className="u-input"
                placeholder="e.g. raw egg, bonito flakes"
                value={typed.strictlyAvoided ?? listToText(draft.strictlyAvoided)}
              onChange={(e) => {
                setTyped({ ...typed, strictlyAvoided: e.target.value });
                setDraft({ ...draft, strictlyAvoided: textToList(e.target.value) });
              }}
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
                    className="u-chip px-2.5 py-1 text-xs"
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
