import React, { useEffect } from 'react';
import {
  BookOpen,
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
    { id: 'diary', label: t.nav.diary, icon: BookOpen },
    { id: 'taste', label: t.nav.taste, icon: UserRound },
  ];

  const activeNavLabel = navItems.find((item) => item.id === activeTab)?.label ?? t.nav.scan;

  useEffect(() => {
    document.title = `${activeNavLabel} — ${t.brand}`;
  }, [activeNavLabel, t.brand]);

  return (
    <div className="min-h-dvh" style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}>
      <a href="#main-content" className="u-skip-link">
        {t.layout.skipToContent}
      </a>
      <div
        className="mx-auto flex min-h-dvh w-full max-w-xl flex-col border-x"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--canvas)' }}
      >
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b px-4 py-2.5 backdrop-blur-md"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'color-mix(in oklab, var(--surface) 92%, transparent)',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className="flex min-h-11 min-w-0 items-center gap-2.5 text-left"
          >
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-serif-display text-lg font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-ink)' }}
              aria-hidden="true"
            >
              旨
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="font-serif-display text-lg font-semibold tracking-tight">{t.brand}</span>
              <span className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {t.tagline}
              </span>
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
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
              className="inline-flex min-h-11 max-w-[116px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--sage)', color: 'var(--ink)' }}
              title={t.layout.manageProfilesTitle}
            >
              <span className="truncate">{selectedLabel}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={effectiveTheme === 'dark' ? t.layout.switchToLight : t.layout.switchToDark}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--elevated)', color: 'var(--ink)' }}
            >
              {effectiveTheme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 pb-28 pt-4 focus:outline-none">
          {children}
        </main>

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-24 left-1/2 z-40 w-[min(calc(100vw-2rem),30rem)] -translate-x-1/2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg"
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
          className="fixed bottom-0 left-1/2 z-30 w-full max-w-xl -translate-x-1/2 border-t pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur-md"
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
                      className="-mt-4 flex flex-col items-center gap-0.5 px-2 pb-0.5"
                    >
                      <span
                        className="flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-md transition-transform active:scale-95"
                        style={{
                          backgroundColor: isActive ? 'var(--primary)' : 'var(--elevated)',
                          borderColor: isActive ? 'var(--surface)' : 'var(--primary)',
                          color: isActive ? 'var(--primary-ink)' : 'var(--primary)',
                        }}
                      >
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <span
                        className="text-[11px] font-semibold"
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
                    className="flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-1 text-[11px] font-medium transition-colors"
                    style={{
                      color: isActive ? 'var(--primary)' : 'var(--ink-muted)',
                      backgroundColor: isActive ? 'var(--sage)' : 'transparent',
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
    </div>
  );
}
