import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  GitBranch,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  CurrencyCode,
  LearnedPreference,
  ProfileRole,
  ScoringWeights,
  ThemeMode,
  UiLanguage,
} from '@shared/types/domain';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from '@/components/ModalDialog';
import { OnboardingModal } from '@/components/OnboardingModal';

const AVATAR_COLORS = ['#244234', '#b35437', '#557360', '#8f5114', '#4d6073'];
const DEFAULT_WEIGHTS: ScoringWeights = { taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 };
const CURRENCIES: CurrencyCode[] = ['USD', 'JPY', 'VND', 'EUR', 'GBP', 'KRW', 'THB'];

export function TastePage() {
  const {
    t,
    user,
    profiles,
    selectedProfileIds,
    settings,
    usage,
    providers,
    refreshProfiles,
    refreshSettings,
    updateSettings,
    activeMenu,
    rerunRanking,
    signOut,
    showToast,
  } = useApp();

  const [focusedProfileId, setFocusedProfileId] = useState<string>(
    selectedProfileIds[0] ?? profiles[0]?.id ?? '',
  );
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<ProfileRole>('spouse');
  const [memberColor, setMemberColor] = useState(AVATAR_COLORS[1]!);
  const [overrideTarget, setOverrideTarget] = useState<LearnedPreference | null>(null);
  const [overrideWeight, setOverrideWeight] = useState(0);
  const [deleteAcctOpen, setDeleteAcctOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [weightDraft, setWeightDraft] = useState<ScoringWeights>(settings.weights);
  const [dailyCap, setDailyCap] = useState(String(settings.dailyBudgetUsd));
  const [monthlyCap, setMonthlyCap] = useState(String(settings.monthlyBudgetUsd));
  const [installPromptEvent, setInstallPromptEvent] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);
  const [showIosInstallTip, setShowIosInstallTip] = useState(false);

  useEffect(() => {
    setWeightDraft(settings.weights);
    setDailyCap(String(settings.dailyBudgetUsd));
    setMonthlyCap(String(settings.monthlyBudgetUsd));
  }, [settings.dailyBudgetUsd, settings.monthlyBudgetUsd, settings.weights]);

  useEffect(() => {
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    const isIosSafari =
      /iphone|ipad|ipod/i.test(window.navigator.userAgent) &&
      /safari/i.test(window.navigator.userAgent) &&
      !/crios|fxios|edgios/i.test(window.navigator.userAgent);
    setShowIosInstallTip(isIosSafari && !isStandalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        },
      );
    };
    const onInstalled = () => setInstallPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const focusedProfile = useMemo(
    () => profiles.find((p) => p.id === focusedProfileId) ?? profiles[0] ?? null,
    [focusedProfileId, profiles],
  );

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim()) return;
    setBusy(true);
    try {
      const { profile } = await api.profiles.create({
        name: memberName.trim(),
        role: memberRole,
        avatarColor: memberColor,
      });
      await refreshProfiles();
      setFocusedProfileId(profile.id);
      setMemberName('');
      setAddMemberOpen(false);
      showToast(`Added profile: ${profile.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (!focusedProfile || focusedProfile.isDefault) return;
    if (!window.confirm(`Delete profile "${focusedProfile.name}" and its ratings?`)) return;
    setBusy(true);
    try {
      await api.profiles.delete(focusedProfile.id);
      await refreshProfiles();
      setFocusedProfileId(profiles.find((p) => p.isDefault)?.id ?? '');
      showToast(`Deleted ${focusedProfile.name}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleRebuild = async () => {
    if (!focusedProfile) return;
    setBusy(true);
    try {
      const res = await api.profiles.rebuildTaste(focusedProfile.id);
      await refreshProfiles();
      if (activeMenu) await rerunRanking({ menu: activeMenu });
      showToast(`Rebuilt taste from ${res.activeRatingsCount} active rating(s) (0 AI calls).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rebuild failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetLearned = async () => {
    if (!focusedProfile) return;
    if (!window.confirm(`Reset all learned taste signals for ${focusedProfile.name}? Meal history stays intact.`)) {
      return;
    }
    setBusy(true);
    try {
      await api.profiles.resetLearned(focusedProfile.id);
      await refreshProfiles();
      if (activeMenu) await rerunRanking({ menu: activeMenu });
      showToast('Learned preferences cleared.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!focusedProfile || !overrideTarget) return;
    setBusy(true);
    try {
      await api.profiles.overrideLearned(focusedProfile.id, {
        attributeType: overrideTarget.attributeType,
        attributeValue: overrideTarget.attributeValue,
        weight: overrideWeight,
        isOverridden: true,
      });
      await refreshProfiles();
      if (activeMenu) await rerunRanking({ menu: activeMenu });
      setOverrideTarget(null);
      showToast('Override saved — persists across rebuilds.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Override failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWeights = async () => {
    setBusy(true);
    try {
      await updateSettings({ weights: weightDraft });
      showToast('Scoring weights saved & menu re-ranked (0 AI calls).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save weights.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCaps = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = Number(dailyCap);
    const m = Number(monthlyCap);
    if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(m) || m <= 0) {
      showToast('Enter positive USD budget caps.');
      return;
    }
    setBusy(true);
    try {
      await updateSettings({ dailyBudgetUsd: d, monthlyBudgetUsd: m });
      await refreshSettings();
      showToast('Budget caps updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update caps.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    try {
      await api.auth.deleteAccount();
      setDeleteAcctOpen(false);
      await signOut();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete account.');
    } finally {
      setBusy(false);
    }
  };

  const weightSum =
    weightDraft.taste + weightDraft.reviews + weightDraft.popularity + weightDraft.value;

  const dailyTotal = (usage?.dailySettledUsd ?? 0) + (usage?.dailyReservedUsd ?? 0);
  const dailyPct = usage?.dailyBudgetUsd ? Math.min(100, (dailyTotal / usage.dailyBudgetUsd) * 100) : 0;
  const monthlyTotal = (usage?.monthlySettledUsd ?? 0) + (usage?.monthlyReservedUsd ?? 0);
  const monthlyPct = usage?.monthlyBudgetUsd
    ? Math.min(100, (monthlyTotal / usage.monthlyBudgetUsd) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h1 className="u-title">{t.taste.title}</h1>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            {user?.email}
          </p>
        </div>
        <button type="button" onClick={() => setAddMemberOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--primary)]">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>{t.taste.addMember}</span>
        </button>
      </header>

      {/* Profile switcher */}
      <section aria-label="Household profiles" className="u-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setFocusedProfileId(p.id)}
            className="u-chip shrink-0"
            data-active={focusedProfile?.id === p.id}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: focusedProfile?.id === p.id ? 'var(--primary-ink)' : p.avatarColor }}
              aria-hidden="true"
            />
            <span>{p.name}</span>
            <span className="text-[11px] opacity-80">({p.role})</span>
          </button>
        ))}
      </section>

      {focusedProfile && (
        <>
          {/* Summary stats */}
          <section className="space-y-4 rounded-2xl bg-[var(--sage)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="u-display [overflow-wrap:anywhere]">{focusedProfile.name}</h2>
                <p className="text-xs capitalize" style={{ color: 'var(--ink-muted)' }}>
                  {focusedProfile.role} profile
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setOnboardingOpen(true)} className="u-btn-primary text-xs">
                  {t.taste.editPreferences}
                </button>
                {!focusedProfile.isDefault && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteProfile()}
                    aria-label={`Delete ${focusedProfile.name}`}
                    className="u-btn-secondary px-3"
                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 text-center">
              <div className="min-w-0">
                <div className="text-2xl font-bold tracking-tight text-[var(--primary)] tabular-nums">{focusedProfile.totalMealsRated}</div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {t.taste.mealsRated}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-2xl font-bold tracking-tight text-[var(--primary)] tabular-nums">
                  {Math.round(focusedProfile.tasteConfidence * 100)}%
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {t.taste.tasteConfidence}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-2xl font-bold tracking-tight text-[var(--primary)] tabular-nums">{focusedProfile.learned.length}</div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {t.taste.learnedCount}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--muted)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.round(focusedProfile.tasteConfidence * 100))}%`,
                    backgroundColor: 'var(--primary)',
                  }}
                />
              </div>
              <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {t.taste.coverageHint}
              </p>
            </div>
          </section>

          {/* Explicit Preferences */}
          <section className="space-y-3 text-sm">
            <h2 className="text-lg font-bold tracking-tight">{t.taste.explicitSection}</h2>
            <p style={{ color: 'var(--ink-muted)' }}>
              Explicit rules always override learned signals. Strict allergies override all scores.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <span className="font-semibold">Cuisines: </span>
                <span>{focusedProfile.explicit.favoriteCuisines.join(', ') || 'None set'}</span>
              </div>
              <div>
                <span className="font-semibold">Proteins: </span>
                <span>{focusedProfile.explicit.preferredProteins.join(', ') || 'None set'}</span>
              </div>
              <div>
                <span className="font-semibold">Methods: </span>
                <span>{focusedProfile.explicit.preferredCookingMethods.join(', ') || 'None set'}</span>
              </div>
              <div>
                <span className="font-semibold">Flavors: </span>
                <span>{focusedProfile.explicit.flavorPreferences.join(', ') || 'None set'}</span>
              </div>
              <div>
                <span className="font-semibold">Textures: </span>
                <span>{focusedProfile.explicit.texturePreferences.join(', ') || 'None set'}</span>
              </div>
              <div>
                <span className="font-semibold">Budget: </span>
                <span className="tabular-nums">
                  {focusedProfile.explicit.budgetMin !== null || focusedProfile.explicit.budgetMax !== null
                    ? `${focusedProfile.explicit.budgetMin ?? 0}–${focusedProfile.explicit.budgetMax ?? '∞'} ${focusedProfile.explicit.budgetCurrency}`
                    : 'Not set'}
                </span>
              </div>
            </div>
            {(focusedProfile.explicit.allergies.length > 0 ||
              focusedProfile.explicit.strictlyAvoided.length > 0 ||
              focusedProfile.explicit.dietaryRestrictions.length > 0) && (
              <div
                className="flex flex-wrap gap-1.5 rounded-lg border p-2.5"
                style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }}
              >
                <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--danger)' }}>
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  Strict exclusions:
                </span>
                {[
                  ...focusedProfile.explicit.allergies,
                  ...focusedProfile.explicit.strictlyAvoided,
                  ...focusedProfile.explicit.dietaryRestrictions,
                ].map((item) => (
                  <span
                    key={item}
                    className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                    style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--elevated)', color: 'var(--danger)' }}
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Learned Taste Signals (v3.0) */}
          <section className="space-y-3 border-t border-[var(--border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight">{t.taste.learnedSection}</h2>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRebuild()}
                  className="u-btn-secondary px-2.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.taste.rebuildBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={busy || focusedProfile.learned.length === 0}
                  onClick={() => void handleResetLearned()}
                  className="u-btn-secondary px-2.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.taste.resetBtn}</span>
                </button>
              </div>
            </div>

            {focusedProfile.learned.length === 0 ? (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                {t.taste.learnHint}
              </p>
            ) : (
              <div className="space-y-2">
                {focusedProfile.learned.map((item) => {
                  const negative = item.weight < -0.02;
                  const barWidth = Math.min(100, Math.round(Math.abs(item.weight) * 100));
                  return (
                    <div
                      key={`${item.attributeType}:${item.attributeValue}`}
                      className="rounded-lg border p-2.5 text-xs"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">
                            {item.attributeType}: {item.attributeValue}
                          </span>
                          <span className="ml-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            {item.isOverridden ? 'user override' : item.source} · n={item.evidenceCount}
                            {item.disagreement > 0.25 && ` · mixed (${Math.round(item.disagreement * 100)}%)`}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className="font-semibold tabular-nums"
                            style={{ color: negative ? 'var(--danger)' : 'var(--primary)' }}
                          >
                            {item.weight >= 0 ? `+${item.weight.toFixed(2)}` : item.weight.toFixed(2)} ({item.displayScore})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setOverrideTarget(item);
                              setOverrideWeight(item.weight);
                            }}
                            className="u-btn-secondary px-2 text-[11px]"
                          >
                            {t.taste.overrideBtn}
                          </button>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--muted)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${barWidth}%`,
                            backgroundColor: negative ? 'var(--danger)' : 'var(--primary)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Scoring Weights */}
      <section className="space-y-3 border-t border-[var(--border)] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-lg font-bold tracking-tight">
            <Sliders className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden="true" />
            <span>{t.taste.weightsSection}</span>
          </h2>
          <button
            type="button"
            onClick={() => setWeightDraft(DEFAULT_WEIGHTS)}
            className="u-btn-secondary px-2.5 text-[11px]"
          >
            {t.taste.weightsReset}
          </button>
        </div>

        {(
          [
            ['taste', 'Personal taste'],
            ['reviews', 'Dish review evidence'],
            ['popularity', 'Signature & popularity'],
            ['value', 'Value for money'],
          ] as const
        ).map(([k, label]) => (
          <div key={k} className="flex items-center gap-3 text-xs">
            <label htmlFor={`weight-${k}`} className="w-36 font-medium">
              {label}
            </label>
            <input
              id={`weight-${k}`}
              type="range"
              min={0}
              max={1}
              step={0.05}
              className="flex-1"
              value={weightDraft[k]}
              onChange={(e) => setWeightDraft({ ...weightDraft, [k]: Number(e.target.value) })}
            />
            <span className="w-10 text-right font-semibold tabular-nums">
              {Math.round(weightDraft[k] * 100)}%
            </span>
          </div>
        ))}

        <div className="flex items-center justify-between pt-1 text-xs">
          <span style={{ color: weightSum === 0 ? 'var(--warning)' : 'var(--ink-muted)' }}>
            Total: {Math.round(weightSum * 100)}% {weightSum === 0 ? '(dishes will be unranked)' : '(normalized automatically)'}
          </span>
          <button type="button" disabled={busy} onClick={() => void handleSaveWeights()} className="u-btn-primary text-xs">
            Save Weights
          </button>
        </div>
      </section>

      {/* API Usage & Budget Ledger */}
      <section className="space-y-3 border-t border-[var(--border)] pt-5">
        <h2 className="flex items-center gap-1.5 text-lg font-bold tracking-tight">
          <Wallet className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden="true" />
          <span>{t.taste.budgetSection}</span>
        </h2>

        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <div className="flex justify-between font-medium tabular-nums">
              <span>Daily</span>
              <span>
                ${dailyTotal.toFixed(3)} / ${(usage?.dailyBudgetUsd ?? settings.dailyBudgetUsd).toFixed(2)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--muted)' }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${dailyPct}%`,
                  backgroundColor: dailyPct > 85 ? 'var(--danger)' : 'var(--primary)',
                }}
              />
            </div>
            <div className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              Settled ${(usage?.dailySettledUsd ?? 0).toFixed(3)} · Reserved ${(usage?.dailyReservedUsd ?? 0).toFixed(3)}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-medium tabular-nums">
              <span>Monthly</span>
              <span>
                ${monthlyTotal.toFixed(3)} / ${(usage?.monthlyBudgetUsd ?? settings.monthlyBudgetUsd).toFixed(2)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--muted)' }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${monthlyPct}%`,
                  backgroundColor: monthlyPct > 85 ? 'var(--danger)' : 'var(--primary)',
                }}
              />
            </div>
            <div className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              Settled ${(usage?.monthlySettledUsd ?? 0).toFixed(3)} · Reserved ${(usage?.monthlyReservedUsd ?? 0).toFixed(3)}
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveCaps} className="grid grid-cols-3 items-end gap-2 pt-1">
          <div className="space-y-1">
            <label htmlFor="cap-daily" className="block text-[11px] font-medium">
              Daily USD cap
            </label>
            <input
              id="cap-daily"
              type="number"
              min={0.05}
              step={0.05}
              className="u-input text-xs tabular-nums"
              value={dailyCap}
              onChange={(e) => setDailyCap(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="cap-monthly" className="block text-[11px] font-medium">
              Monthly USD cap
            </label>
            <input
              id="cap-monthly"
              type="number"
              min={0.5}
              step={0.5}
              className="u-input text-xs tabular-nums"
              value={monthlyCap}
              onChange={(e) => setMonthlyCap(e.target.value)}
            />
          </div>
          <button type="submit" disabled={busy} className="u-btn-secondary min-h-11 text-xs">
            Update Caps
          </button>
        </form>

        {providers && (
          <div className="flex flex-wrap gap-1.5 border-t pt-2.5 text-[11px]" style={{ borderColor: 'var(--border)' }}>
            <span
              className="rounded-full border px-2 py-0.5 font-medium"
              style={{
                borderColor: providers.geminiConfigured ? 'var(--primary)' : 'var(--warning)',
                color: providers.geminiConfigured ? 'var(--primary)' : 'var(--warning)',
                backgroundColor: providers.geminiConfigured ? 'var(--sage)' : 'var(--warning-bg)',
              }}
            >
              Gemini: {providers.geminiConfigured ? 'Configured' : t.common.notConfigured}
            </span>
            <span
              className="rounded-full border px-2 py-0.5 font-medium"
              style={{
                borderColor: providers.placesConfigured ? 'var(--primary)' : 'var(--warning)',
                color: providers.placesConfigured ? 'var(--primary)' : 'var(--warning)',
                backgroundColor: providers.placesConfigured ? 'var(--sage)' : 'var(--warning-bg)',
              }}
            >
              Places: {providers.placesConfigured ? 'Configured' : t.common.notConfigured}
            </span>
            <span className="rounded-full border px-2 py-0.5" style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}>
              Default: {providers.models.default}
            </span>
          </div>
        )}
      </section>

      {/* Preferences & Privacy */}
      <section className="space-y-3 border-t border-[var(--border)] pt-5 text-xs">
        <h2 className="text-lg font-bold tracking-tight">{t.taste.settingsSection}</h2>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="pref-ui-lang" className="block font-medium">
              {t.taste.language}
            </label>
            <select
              id="pref-ui-lang"
              className="u-input min-h-11 text-xs"
              value={settings.uiLanguage}
              onChange={(e) => void updateSettings({ uiLanguage: e.target.value as UiLanguage })}
            >
              <option value="en">English</option>
              <option value="vi">Tiếng Việt</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="pref-trans-lang" className="block font-medium">
              {t.taste.translationLang}
            </label>
            <select
              id="pref-trans-lang"
              className="u-input min-h-11 text-xs"
              value={settings.translationLanguage}
              onChange={(e) => void updateSettings({ translationLanguage: e.target.value as UiLanguage })}
            >
              <option value="en">English</option>
              <option value="vi">Tiếng Việt</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="pref-currency" className="block font-medium">
              {t.taste.currency}
            </label>
            <select
              id="pref-currency"
              className="u-input min-h-11 text-xs"
              value={settings.displayCurrency}
              onChange={(e) => void updateSettings({ displayCurrency: e.target.value as CurrencyCode })}
            >
              {CURRENCIES.map((cur) => (
                <option key={cur} value={cur}>
                  {cur}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="pref-theme" className="block font-medium">
              {t.taste.theme}
            </label>
            <select
              id="pref-theme"
              className="u-input min-h-11 text-xs"
              value={settings.theme}
              onChange={(e) => void updateSettings({ theme: e.target.value as ThemeMode })}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={settings.enableRestaurantResearch}
            onChange={(e) => void updateSettings({ enableRestaurantResearch: e.target.checked })}
          />
          <span>{t.taste.enableResearch}</span>
        </label>

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={settings.storeMenuImagesR2}
            onChange={(e) => void updateSettings({ storeMenuImagesR2: e.target.checked })}
          />
          <span>{t.taste.storeMenuPhotos}</span>
        </label>

        {installPromptEvent && (
          <button
            type="button"
            onClick={() => {
              void (async () => {
                await installPromptEvent.prompt();
                await installPromptEvent.userChoice.catch(() => undefined);
                setInstallPromptEvent(null);
              })();
            }}
            className="u-btn-secondary w-full text-xs"
            style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{t.taste.installAppBtn}</span>
          </button>
        )}

        {showIosInstallTip && !installPromptEvent && (
          <p
            className="rounded-lg border px-3 py-2 text-xs leading-relaxed"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--sage)', color: 'var(--ink)' }}
          >
            {t.taste.iosInstallTip}
          </p>
        )}

        <details className="border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold">
            <span className="inline-flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              {t.taste.versionHistory}
            </span>
            <span className="text-[11px] font-normal" style={{ color: 'var(--ink-muted)' }}>
              {t.taste.versionHistoryHint}
            </span>
          </summary>
          <ol className="mt-2 divide-y" style={{ borderColor: 'var(--border)' }}>
            {__UMAMI_VERSION_HISTORY__.map((entry) => (
              <li key={entry.sha} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm leading-snug">{entry.summary}</p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {entry.date} · {entry.sha}
                  </p>
                </div>
                <a
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-[var(--primary)]"
                  href={`https://github.com/stagius24-cell/umami/commit/${entry.sha}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${t.taste.viewOnGitHub}: ${entry.summary}`}
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">{t.taste.viewOnGitHub}</span>
                </a>
              </li>
            ))}
          </ol>
        </details>

        <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button type="button" onClick={() => void signOut()} className="u-btn-secondary flex-1 text-xs">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{t.taste.signOut}</span>
          </button>
          <button
            type="button"
            onClick={() => setDeleteAcctOpen(true)}
            className="u-btn-secondary text-xs"
            style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t.taste.deleteAccount}</span>
          </button>
        </div>
      </section>

      {/* Modals */}
      {focusedProfile && (
        <OnboardingModal
          open={onboardingOpen}
          onClose={() => setOnboardingOpen(false)}
          profile={focusedProfile}
        />
      )}

      <ModalDialog
        open={addMemberOpen}
        onClose={() => setAddMemberOpen(false)}
        title="Add Household Member"
        subtitle="Each member keeps independent allergies, explicit preferences, and learned taste."
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddMemberOpen(false)} className="u-btn-secondary">
              {t.common.cancel}
            </button>
            <button type="submit" form="add-member-form" disabled={busy} className="u-btn-primary">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Profile</span>
            </button>
          </div>
        }
      >
        <form id="add-member-form" onSubmit={handleAddMember} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="member-name" className="block text-xs font-semibold">
              Name
            </label>
            <input
              id="member-name"
              type="text"
              required
              maxLength={40}
              className="u-input"
              placeholder="e.g. Linh or Leo"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="member-role" className="block text-xs font-semibold">
              Role
            </label>
            <select
              id="member-role"
              className="u-input"
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as ProfileRole)}
            >
              <option value="spouse">Spouse</option>
              <option value="child">Child</option>
              <option value="companion">Companion</option>
              <option value="primary">Primary</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold">Color</span>
            <div className="flex gap-2">
              {AVATAR_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setMemberColor(hex)}
                  aria-label={`Select color ${hex}`}
                  aria-pressed={memberColor === hex}
                  className="h-11 w-11 rounded-full border-2"
                  style={{
                    backgroundColor: hex,
                    borderColor: memberColor === hex ? 'var(--ink)' : 'transparent',
                  }}
                />
              ))}
            </div>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title={overrideTarget ? `Override: ${overrideTarget.attributeType} = ${overrideTarget.attributeValue}` : 'Override'}
        subtitle="Overridden values persist even when rebuilding learned preferences from meal history."
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOverrideTarget(null)} className="u-btn-secondary">
              {t.common.cancel}
            </button>
            <button type="submit" form="override-form" disabled={busy} className="u-btn-primary">
              {t.common.save}
            </button>
          </div>
        }
      >
        <form id="override-form" onSubmit={handleSaveOverride} className="space-y-3">
          <div className="flex items-center gap-3">
            <label htmlFor="override-slider" className="text-xs font-semibold">
              Weight
            </label>
            <input
              id="override-slider"
              type="range"
              min={-1}
              max={1}
              step={0.05}
              className="flex-1"
              value={overrideWeight}
              onChange={(e) => setOverrideWeight(Number(e.target.value))}
            />
            <span className="w-14 text-right text-xs font-semibold tabular-nums">
              {overrideWeight >= 0 ? `+${overrideWeight.toFixed(2)}` : overrideWeight.toFixed(2)}
            </span>
          </div>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            UI display scale: {Math.round(50 + 50 * overrideWeight)} / 100 (0 = neutral).
          </p>
        </form>
      </ModalDialog>

      <ModalDialog
        open={deleteAcctOpen}
        onClose={() => setDeleteAcctOpen(false)}
        title="Delete Account & All Data?"
        subtitle="This permanently removes your profiles, saved menus, meal ratings, API usage records, and R2 photos."
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeleteAcctOpen(false)} className="u-btn-secondary">
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDeleteAccount()}
              className="u-btn-primary"
              style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
            >
              Delete Everything
            </button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
          Export your Food Diary JSON or CSV before deleting if you want a backup copy. This action cannot be undone.
        </p>
      </ModalDialog>
    </div>
  );
}
