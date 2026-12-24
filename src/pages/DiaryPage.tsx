import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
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

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl font-semibold tracking-tight">{t.diary.title}</h1>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            {filtered.length} / {diaryEntries.length} ({t.diary.localFilteringNote})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={exportUrl('json')} download="umami-food-diary.json" className="u-btn-secondary px-3 text-xs">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.diary.exportJson}</span>
          </a>
          <a href={exportUrl('csv')} download="umami-food-diary.csv" className="u-btn-secondary px-3 text-xs">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.diary.exportCsv}</span>
          </a>
          <button type="button" onClick={openNew} className="u-btn-primary text-xs">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t.diary.addMeal}</span>
          </button>
        </div>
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
            className="u-btn-secondary min-h-10 px-3 text-xs"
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

      <search>
        <div className="u-card space-y-2.5 p-3">
          <div className="relative">
            <label htmlFor="diary-search" className="sr-only">
              Filter food diary
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--ink-muted)' }}
              aria-hidden="true"
            />
            <input
              id="diary-search"
              type="search"
              className="u-input pl-9"
              placeholder={t.diary.filterPlaceholder}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="diary-profile" className="sr-only">
              Filter by profile
            </label>
            <select
              id="diary-profile"
              className="u-input min-h-11 w-auto py-1.5 text-xs font-medium"
              value={profileFilter}
              onChange={(e) => setProfileFilter(e.target.value)}
            >
              <option value="all">{t.diary.allProfiles}</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setFavoritesOnly((v) => !v)}
              className="u-chip min-h-11"
              data-active={favoritesOnly}
            >
              {t.diary.favorites}
            </button>

            <button
              type="button"
              onClick={() => setAgainOnly((v) => !v)}
              className="u-chip min-h-11"
              data-active={againOnly}
            >
              {t.diary.wouldOrderAgain}
            </button>
          </div>
        </div>
      </search>

      {filtered.length === 0 ? (
        <div className="u-card flex flex-col items-center gap-2 px-4 py-10 text-center">
          <BookOpen className="h-7 w-7" style={{ color: 'var(--primary)' }} aria-hidden="true" />
          <p className="max-w-xs text-sm" style={{ color: 'var(--ink-muted)' }}>
            {t.diary.empty}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => {
            const eatenDate = new Date(entry.eatenAt).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });
            return (
              <article key={entry.id} className="u-card-elevated overflow-hidden">
                <div className="flex gap-3 p-3.5">
                  {entry.photoR2Key && (
                    <img
                      src={`/api/diary/photo/${entry.id}`}
                      alt={entry.dishName}
                      className="h-20 w-20 shrink-0 rounded-lg border object-cover"
                      style={{ borderColor: 'var(--border)' }}
                      loading="lazy"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="font-serif-display text-base font-semibold leading-snug">
                          {entry.dishName}
                        </h2>
                        {entry.nativeDishName && (
                          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                            {entry.nativeDishName}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums" style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                        <Star className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                        <span>{entry.rating}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {entry.restaurantName && <span>{entry.restaurantName}</span>}
                      {(entry.city || entry.countryCode) && (
                        <span>{[entry.city, entry.countryCode].filter(Boolean).join(', ')}</span>
                      )}
                      <span>{eatenDate}</span>
                      {entry.price !== null && (
                        <span className="tabular-nums font-medium" style={{ color: 'var(--ink)' }}>
                          {formatCurrency(entry.price, entry.currency)}
                        </span>
                      )}
                      {entry.profileName && (
                        <span className="rounded-full border px-1.5 py-0.2 text-[11px]" style={{ borderColor: 'var(--border)' }}>
                          {entry.profileName}
                        </span>
                      )}
                    </div>

                    {entry.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {entry.tags.map((code) => (
                          <span
                            key={code}
                            className="rounded-full border px-2 py-0.5 text-[11px]"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--sage)', color: 'var(--ink)' }}
                          >
                            {t.tags[code] ?? code}
                          </span>
                        ))}
                        {entry.wouldOrderAgain && !entry.tags.includes('would_order_again') && (
                          <span
                            className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                            style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}
                          >
                            Would order again
                          </span>
                        )}
                        {entry.serviceOnlyIssue && (
                          <span
                            className="rounded-full border px-2 py-0.5 text-[11px]"
                            style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                          >
                            Service-only (taste unchanged)
                          </span>
                        )}
                      </div>
                    )}

                    {entry.notes && (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                        {entry.notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                        Rev {entry.serverRevision} · {entry.algorithmVersion}
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          className="u-btn-secondary min-h-10 px-3 text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyDeleteId === entry.id}
                          onClick={() => void handleDelete(entry)}
                          className="u-btn-secondary min-h-10 px-3 text-xs"
                          style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.common.delete}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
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
