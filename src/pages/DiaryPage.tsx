import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ScanLine,
  SlidersHorizontal,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type { MealRatingRecord } from '@shared/types/domain';
import { formatCurrency } from '@shared/data/currency';
import { useApp } from '@/context/AppContext';
import { MealRatingModal } from '@/components/MealRatingModal';

export function DiaryPage() {
  const {
    t,
    settings,
    setActiveTab,
    profiles,
    diaryEntries,
    pendingSyncCount,
    syncConflicts,
    resolveSyncConflict,
    syncOfflineQueue,
    isOnline,
    submitMealDelete,
    showToast,
  } = useApp();

  const [panel, setPanel] = useState<'filters' | 'export' | null>(null);
  const [filterText, setFilterText] = useState('');
  const [profileFilter, setProfileFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [againOnly, setAgainOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MealRatingRecord | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [busyConflictId, setBusyConflictId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return diaryEntries.filter((entry) => {
      if (profileFilter !== 'all' && entry.profileId !== profileFilter) return false;
      if (favoritesOnly && entry.rating < 4) return false;
      if (againOnly && !entry.wouldOrderAgain) return false;
      if (q) {
        const hay = [
          entry.dishName,
          entry.nativeDishName ?? '',
          entry.restaurantName ?? '',
          entry.city ?? '',
          entry.countryCode ?? '',
          entry.cuisine ?? '',
          entry.notes ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [againOnly, diaryEntries, favoritesOnly, filterText, profileFilter]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncOfflineQueue(true);
    } finally {
      setSyncing(false);
    }
  };

  const handleResolveConflict = async (
    mutationId: string,
    strategy: 'keep_server' | 'apply_local',
  ) => {
    setBusyConflictId(mutationId);
    try {
      await resolveSyncConflict(mutationId, strategy);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not resolve sync conflict.');
    } finally {
      setBusyConflictId(null);
    }
  };

  const handleDelete = async (entry: MealRatingRecord) => {
    if (!window.confirm(`Delete rating for "${entry.dishName}"? This also reverses its taste-learning signal.`)) {
      return;
    }
    setBusyDeleteId(entry.id);
    try {
      const res = await submitMealDelete(entry.id, entry.serverRevision);
      if (!res.offline && !res.conflict) {
        showToast('Deleted meal & rebuilt learned taste profile (0 AI calls).');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete entry.');
    } finally {
      setBusyDeleteId(null);
    }
  };

  const openNew = () => {
    setEditingEntry(null);
    setModalOpen(true);
  };

  const openEdit = (entry: MealRatingRecord) => {
    setEditingEntry(entry);
    setModalOpen(true);
  };

  const exportUrl = (format: 'json' | 'csv') => {
    const qs = new URLSearchParams({ format });
    if (profileFilter !== 'all') qs.set('profileId', profileFilter);
    if (favoritesOnly) qs.set('favorites', 'true');
    if (againOnly) qs.set('wouldOrderAgain', 'true');
    return `/api/diary/export?${qs.toString()}`;
  };

  const hasMeals = diaryEntries.length > 0;
  const filterCount = [profileFilter !== 'all', favoritesOnly, againOnly].filter(Boolean).length;
  const clearFilters = () => {
    setFilterText('');
    setProfileFilter('all');
    setFavoritesOnly(false);
    setAgainOnly(false);
    setPanel(null);
  };

  return (
    <div className="space-y-3">
      <header className="flex min-h-11 items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t.diary.title}</h1>
        {hasMeals && (
          <button type="button" onClick={openNew}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-[var(--primary)]">
            <Plus className="size-4" aria-hidden="true" />{t.diary.addMeal}
          </button>
        )}
      </header>

      {pendingSyncCount > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
          style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
        >
          <span className="font-medium">
            {pendingSyncCount} {t.diary.offlinePending}
          </span>
          <button
            type="button"
            disabled={!isOnline || syncing}
            onClick={() => void handleSync()}
            className="u-btn-secondary px-3 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t.diary.syncNow}</span>
          </button>
        </div>
      )}

      {syncConflicts.length > 0 && (
        <section
          aria-label={t.diary.conflictTitle}
          className="space-y-2.5 rounded-xl border p-3.5 text-xs"
          style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
        >
          <h2 className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>{t.diary.conflictTitle}</span>
          </h2>
          {syncConflicts.map((c) => {
            const busy = busyConflictId === c.mutation.mutationId;
            return (
              <div
                key={c.mutation.mutationId}
                className="space-y-2.5 rounded-lg border p-3"
                style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--elevated)', color: 'var(--ink)' }}
              >
                <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {c.message}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--canvas)' }}>
                    <p className="font-semibold">{t.diary.conflictYourEdit}</p>
                    {c.mutation.kind === 'update' ? (
                      <div className="mt-1 space-y-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        <p className="tabular-nums font-medium" style={{ color: 'var(--ink)' }}>
                          {c.mutation.payload.rating}★ {c.mutation.payload.wouldOrderAgain ? `· ${t.diary.wouldOrderAgain}` : ''}
                        </p>
                        {c.mutation.payload.tags.length > 0 && (
                          <p>{c.mutation.payload.tags.map((code) => t.tags[code]).join(', ')}</p>
                        )}
                        {c.mutation.payload.notes && <p className="italic">"{c.mutation.payload.notes}"</p>}
                      </div>
                    ) : c.mutation.kind === 'delete' ? (
                      <p className="mt-1 text-[11px]" style={{ color: 'var(--danger)' }}>
                        {t.diary.conflictDeleteReq}
                      </p>
                    ) : null}
                  </div>
                  <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--canvas)' }}>
                    <p className="font-semibold">
                      {t.diary.conflictServerVer} (rev {c.serverRevision})
                    </p>
                    {c.serverEntry ? (
                      <div className="mt-1 space-y-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        <p className="tabular-nums font-medium" style={{ color: 'var(--ink)' }}>
                          {c.serverEntry.rating}★ {c.serverEntry.wouldOrderAgain ? `· ${t.diary.wouldOrderAgain}` : ''}
                        </p>
                        {c.serverEntry.tags.length > 0 && (
                          <p>{c.serverEntry.tags.map((code) => t.tags[code]).join(', ')}</p>
                        )}
                        {c.serverEntry.notes && <p className="italic">"{c.serverEntry.notes}"</p>}
                      </div>
                    ) : (
                      <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        rev {c.serverRevision}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveConflict(c.mutation.mutationId, 'keep_server')}
                    className="u-btn-secondary min-h-11 flex-1 text-xs"
                  >
                    {t.diary.keepServer}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveConflict(c.mutation.mutationId, 'apply_local')}
                    className="u-btn-primary min-h-11 flex-1 text-xs"
                  >
                    {c.mutation.kind === 'delete' ? t.diary.retryDelete : t.diary.applyLocal}
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {!hasMeals && (
        <section className="mx-auto flex max-w-xs flex-col items-center px-3 pt-[clamp(1.5rem,10dvh,6rem)] text-center [@media(max-height:650px)]:pt-3">
          <DiaryIllustration />
          <h2 className="mt-6 font-serif-display text-[22px] font-semibold tracking-tight">{t.diary.emptyTitle}</h2>
          <p className="mt-2 max-w-64 text-sm leading-relaxed text-[var(--ink-muted)]">{t.diary.empty}</p>
          <button type="button" onClick={openNew} className="u-btn-primary mt-6 min-w-44 rounded-full">
            <Plus className="size-4" aria-hidden="true" />{t.diary.addMeal}
          </button>
          <button type="button" onClick={() => setActiveTab('scan')}
            className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--primary)]">
            <ScanLine className="size-4" aria-hidden="true" />{t.ask.openScan}
          </button>
        </section>
      )}

      {hasMeals && (
        <search>
          <div className="relative">
            <label htmlFor="diary-search" className="sr-only">{t.diary.filterPlaceholder}</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true" />
            <input id="diary-search" type="search" className="u-input h-12 rounded-2xl pl-9"
              placeholder={t.diary.filterPlaceholder} value={filterText} onChange={e => setFilterText(e.target.value)} />
          </div>
          <div className="flex items-center gap-4 border-b border-[var(--border)] py-1 text-xs font-semibold text-[var(--ink-muted)]">
            <button type="button" aria-controls="diary-filters" aria-expanded={panel === 'filters'}
              onClick={() => setPanel(panel === 'filters' ? null : 'filters')}
              className="inline-flex min-h-11 items-center gap-1.5 text-[var(--primary)]">
              <SlidersHorizontal className="size-4" aria-hidden="true" />{t.discover.filters}
              {filterCount > 0 && <span className="rounded-full bg-[var(--sage)] px-1.5">{filterCount}</span>}
            </button>
            <span role="status" className="tabular-nums">{filtered.length} / {diaryEntries.length}</span>
            <button type="button" aria-controls="diary-export" aria-expanded={panel === 'export'}
              onClick={() => setPanel(panel === 'export' ? null : 'export')}
              className="ml-auto inline-flex min-h-11 items-center gap-1.5">
              <Download className="size-4" aria-hidden="true" />{t.diary.export}
            </button>
          </div>
          <div id="diary-export" className={panel === 'export' ? 'mt-2 flex gap-2' : 'hidden'}>
            <a href={exportUrl('json')} download="umami-food-diary.json" className="u-btn-secondary flex-1 text-xs">{t.diary.exportJson}</a>
            <a href={exportUrl('csv')} download="umami-food-diary.csv" className="u-btn-secondary flex-1 text-xs">{t.diary.exportCsv}</a>
          </div>
          <div id="diary-filters" className={panel === 'filters' ? 'mt-3 grid grid-cols-2 gap-2' : 'hidden'}>
            <label htmlFor="diary-profile" className="sr-only">{t.diary.allProfiles}</label>
            <select id="diary-profile" className="u-input col-span-2 min-w-0"
              value={profileFilter} onChange={e => setProfileFilter(e.target.value)}>
              <option value="all">{t.diary.allProfiles}</option>
              {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" onClick={() => setFavoritesOnly(v => !v)}
              className="u-chip px-1 text-xs" aria-pressed={favoritesOnly} data-active={favoritesOnly}>
              {t.diary.favorites}
            </button>
            <button type="button" onClick={() => setAgainOnly(v => !v)}
              className="u-chip px-1 text-xs" aria-pressed={againOnly} data-active={againOnly}>
              {t.diary.wouldOrderAgain}
            </button>
          </div>
        </search>
      )}

      {hasMeals && !filtered.length && (
        <div className="py-8 text-center text-sm">
          <p>{t.diary.noMatches}</p>
          <button type="button" onClick={clearFilters} className="min-h-11 font-semibold text-[var(--primary)]">
            {t.diary.clear}
          </button>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="divide-y divide-[var(--border)]">
          {filtered.map((entry) => {
            const eatenDate = new Date(entry.eatenAt).toLocaleDateString(settings.uiLanguage, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });
            return (
              <article key={entry.id} className="space-y-2 py-3 [overflow-wrap:anywhere]">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--ink-muted)]">
                  <time dateTime={entry.eatenAt}>{eatenDate}</time>
                  {entry.profileName && <span className="truncate">{entry.profileName}</span>}
                </div>
                <div className="flex items-start gap-3">
                  {entry.photoR2Key && (
                    <img src={`/api/diary/photo/${entry.id}`} alt={entry.dishName}
                      className="size-16 shrink-0 rounded-xl object-cover" loading="lazy" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-base font-semibold leading-snug">{entry.dishName}</h2>
                    {entry.nativeDishName && entry.nativeDishName !== entry.dishName && (
                      <p className="text-sm text-[var(--ink-muted)]">{entry.nativeDishName}</p>
                    )}
                    <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                      {[entry.restaurantName, entry.city, entry.countryCode].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-sm font-semibold text-[var(--accent)]">
                    <Star className="size-3.5" fill="currentColor" aria-hidden="true" />
                    {entry.rating}<span className="sr-only"> / 5</span>
                  </span>
                </div>
                {(entry.tags.length > 0 || entry.wouldOrderAgain || entry.serviceOnlyIssue) && (
                  <div className="flex flex-wrap gap-1.5 text-xs text-[var(--primary)]">
                    {entry.tags.map(code => (
                      <span key={code} className="rounded-md bg-[var(--sage)] px-2 py-1">{t.tags[code] ?? code}</span>
                    ))}
                    {entry.wouldOrderAgain && !entry.tags.includes('would_order_again') && (
                      <span className="rounded-md bg-[var(--sage)] px-2 py-1">{t.tags.would_order_again}</span>
                    )}
                    {entry.serviceOnlyIssue && (
                      <span className="rounded-md bg-[var(--warning-bg)] px-2 py-1 text-[var(--warning)]">{t.diary.serviceOnly}</span>
                    )}
                  </div>
                )}
                {entry.notes && <p className="text-sm leading-relaxed whitespace-pre-wrap">{entry.notes}</p>}
                <footer className="flex items-center gap-2 text-xs font-semibold">
                  {entry.price !== null && <span className="tabular-nums">{formatCurrency(entry.price, entry.currency)}</span>}
                  <button type="button" onClick={() => openEdit(entry)}
                    className="ml-auto inline-flex min-h-11 items-center gap-1.5 px-2 text-[var(--primary)]">
                    <Edit3 className="size-3.5" aria-hidden="true" />{t.diary.edit}
                  </button>
                  <button type="button" disabled={busyDeleteId === entry.id} onClick={() => void handleDelete(entry)}
                    aria-label={`${t.common.delete} · ${entry.dishName}`}
                    className="grid size-11 shrink-0 place-items-center text-[var(--ink-muted)] hover:text-[var(--danger)]">
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      <MealRatingModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
        editingEntry={editingEntry}
      />
    </div>
  );
}

function DiaryIllustration() {
  return (
    <svg viewBox="0 0 180 134" className="w-44 text-[var(--primary)] [@media(max-height:650px)]:w-32" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="89" cy="68" r="62" stroke="none" fill="var(--sage)" />
      <g transform="rotate(-9 86 67)">
        <rect x="48" y="20" width="80" height="99" rx="9" fill="currentColor" />
        <rect x="48" y="16" width="80" height="99" rx="9" fill="var(--surface)" />
        <path d="M111 16v24l-6-5-6 5V16" fill="var(--accent)" stroke="var(--accent)" />
        {[32, 46, 60, 74, 88, 102].map(y => (
          <path key={y} d={`M42 ${y}h12`} strokeWidth="3.5" />
        ))}
        <circle cx="90" cy="67" r="21" fill="var(--sage)" />
        <path d="M78 63c-1-7 11-13 16-7 4 5 12 5 8 15-2 6-8 9-14 6-5-2-13-2-10-14Z" fill="var(--surface)" />
        <circle cx="90" cy="66" r="5" fill="var(--accent)" stroke="none" />
        <path d="M68 96h44m-44 7h28" />
      </g>
      <g transform="rotate(23 142 80)">
        <path d="M138 52h9v54l-4.5 11-4.5-11Z" fill="var(--surface)" />
        <path d="M138 60h9v44h-9Z" fill="currentColor" />
      </g>
      <path d="M27 58q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9Zm113-42q0 6 6 6-6 0-6 6 0-6-6-6 6 0 6-6Z" fill="var(--accent)" stroke="var(--accent)" />
    </svg>
  );
}
