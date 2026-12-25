import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarCheck,
  Compass,
  MessageCircle,
  Moon,
  ScanLine,
  Sun,
  UserRound,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { useApp, type NavTab } from '@/context/AppContext';
import { resolveEffectiveTheme } from '@/lib/theme';
import { OnboardingModal } from './OnboardingModal';

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    activeTab,
    setActiveTab,
    t,
    profiles,
    selectedProfileIds,
    isOnline,
    pendingSyncCount,
    settings,
    updateSettings,
    toast,
  } = useApp();

  const [firstTimeQuizOpen, setFirstTimeQuizOpen] = useState(false);
  const primaryProfile = profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;

  useEffect(() => {
    if (!primaryProfile) return;
    const key = `umami_taste_quiz_dismissed_${primaryProfile.id}`;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      return;
    }
    const exp = primaryProfile.explicit;
    const isEmpty =
      primaryProfile.totalMealsRated === 0 &&
      !exp.rawOnboardingText &&
      exp.favoriteCuisines.length === 0 &&
      exp.preferredProteins.length === 0 &&
      exp.preferredCookingMethods.length === 0 &&
      exp.flavorPreferences.length === 0 &&
      exp.texturePreferences.length === 0 &&
      exp.dislikedIngredients.length === 0 &&
      exp.allergies.length === 0 &&
      exp.dietaryRestrictions.length === 0;
    if (isEmpty) {
      setFirstTimeQuizOpen(true);
    }
  }, [primaryProfile]);

  const effectiveTheme = resolveEffectiveTheme(settings.theme);
  const toggleTheme = () => {
    const next = effectiveTheme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  };

  const selectedLabel =
    selectedProfileIds.length > 1
      ? `${selectedProfileIds.length} ${t.layout.profilesLabel}`
      : profiles.find((p) => p.id === selectedProfileIds[0])?.name ?? t.layout.defaultMe;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'discover', label: t.nav.discover, icon: Compass },
    { id: 'ask', label: t.nav.ask, icon: MessageCircle },
    { id: 'scan', label: t.nav.scan, icon: ScanLine },
    { id: 'reservations', label: t.nav.reservations, icon: CalendarCheck },
    { id: 'diary', label: t.nav.diary, icon: BookOpen },
  ];

  const isChat = activeTab === 'ask';
  const activeNavLabel =
    activeTab === 'taste'
      ? t.nav.taste
      : navItems.find((item) => item.id === activeTab)?.label ?? t.nav.scan;

  useEffect(() => {
    document.title = `${activeNavLabel} — ${t.brand}`;
  }, [activeNavLabel, t.brand]);

  return (
    <div className="min-h-dvh" style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}>
      <a href="#main-content" className="u-skip-link">
        {t.layout.skipToContent}
      </a>
      <div
        className={`mx-auto flex w-full max-w-xl flex-col border-x ${isChat ? 'h-dvh min-h-64' : 'min-h-dvh'}`}
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--canvas)' }}
      >
        <header
          className="u-masthead sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 px-4 py-1"
        >
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className="flex min-h-11 min-w-0 items-center gap-2 text-left"
          >
            <span
              className="u-seal size-8 rounded-lg text-lg"
              aria-hidden="true"
            >
              旨
            </span>
            <span className="flex min-w-0 flex-col overflow-hidden leading-tight">
              <span className="font-serif-display truncate text-xl font-bold tracking-tight">{t.brand}</span>
            </span>
          </button>

          <div className="flex min-w-0 items-center gap-1.5">
            {(!isOnline || pendingSyncCount > 0) && (
              <button
                type="button"
                onClick={() => setActiveTab('diary')}
                className="inline-flex min-h-11 items-center gap-1 rounded-full border px-2.5 text-xs font-medium"
                style={{
                  borderColor: 'var(--warning)',
                  backgroundColor: 'var(--warning-bg)',
                  color: 'var(--warning)',
                }}
                aria-label={isOnline ? `${pendingSyncCount} ${t.layout.pendingSyncAria}` : t.common.offline}
              >
                {isOnline ? <RefreshCw className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                <span>{isOnline ? pendingSyncCount : t.common.offline}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('taste')}
              aria-current={activeTab === 'taste' ? 'page' : undefined}
              className="inline-flex min-h-10 max-w-[128px] items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs font-semibold transition-colors hover:bg-white/20"
              title={t.layout.manageProfilesTitle}
            >
              <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{selectedLabel}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={effectiveTheme === 'dark' ? t.layout.switchToLight : t.layout.switchToDark}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full"
            >
              {effectiveTheme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className={`flex-1 px-4 focus:outline-none ${isChat ? 'min-h-0' : 'pb-24 pt-2'}`}>
          {children}
        </main>

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 left-1/2 z-40 w-[min(calc(100vw-2rem),30rem)] -translate-x-1/2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg"
            style={{
              backgroundColor: 'var(--elevated)',
              borderColor: 'var(--primary)',
              color: 'var(--ink)',
            }}
          >
            {toast}
          </div>
        )}

        <nav
          aria-label={t.layout.primaryNav}
          className={`${isChat ? 'shrink-0' : 'fixed bottom-0 left-1/2 -translate-x-1/2'} u-navigation z-30 w-full max-w-xl border-t pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur-md`}
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'color-mix(in oklab, var(--surface) 95%, transparent)',
          }}
        >
          <ul className="grid grid-cols-5 items-end px-1 pt-1 pb-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isScan = item.id === 'scan';

              if (isScan) {
                return (
                  <li key={item.id} className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setActiveTab('scan')}
                      aria-current={isActive ? 'page' : undefined}
                      className="flex min-h-12 w-full flex-col items-center justify-end gap-0.5"
                    >
                      <span
                        className="-mt-6 flex size-14 items-center justify-center rounded-full border-4 shadow-md transition-transform active:scale-95"
                        style={{
                          backgroundColor: isActive ? 'var(--primary)' : 'var(--sage)',
                          borderColor: 'var(--surface)',
                          color: isActive ? 'var(--primary-ink)' : 'var(--primary)',
                        }}
                      >
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <span
                        className="text-xs font-semibold"
                        style={{ color: isActive ? 'var(--primary)' : 'var(--ink-muted)' }}
                      >
                        {item.label}
                      </span>
                    </button>
                  </li>
                );
              }

              return (
                <li key={item.id} className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className="flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-1 text-xs font-medium transition-colors"
                    style={{
                      color: isActive ? 'var(--primary)' : 'var(--ink-muted)',
                      fontWeight: isActive ? 700 : 500,
                    }}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      {primaryProfile && firstTimeQuizOpen && (
        <OnboardingModal
          open={firstTimeQuizOpen}
          onClose={() => setFirstTimeQuizOpen(false)}
          profile={primaryProfile}
          initialTab="quiz"
        />
      )}
    </div>
  );
}
