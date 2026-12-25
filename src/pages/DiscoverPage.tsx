import React, { useState } from 'react';
import {
  CheckCircle2,
  ArrowRight,
  ChevronDown,
  SlidersHorizontal,
  LoaderCircle,
  ExternalLink,
  LocateFixed,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Star,
  Bookmark,
} from 'lucide-react';
import type { DiscoveryMode, ExternalMapProvider, Restaurant } from '@shared/types/domain';
import { buildDirectionLinks, detectLanguageFromScript } from '@shared/data/mapLinks';
import { api, ApiError, type DiscoveryPlace } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from '@/components/ModalDialog';
import { MapProviderIcon } from '@/components/MapProviderIcon';

const DISCOVERY_MODES: DiscoveryMode[] = [
  'best_for_me',
  'local_favorites',
  'hidden_gems',
  'family_friendly',
  'best_value',
  'must_try_regional',
  'surprise_me',
];

type WalkFilter = 'all' | 'under_5_min' | 'walk_5_15_min' | 'over_15_min';

function formatDistance(meters: number | null): string | null {
  if (meters === null) return null;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatPriceLevel(level: string | null): string | null {
  if (!level) return null;
  const map: Record<string, string> = {
    PRICE_LEVEL_FREE: 'Free',
    PRICE_LEVEL_INEXPENSIVE: '$',
    PRICE_LEVEL_MODERATE: '$$',
    PRICE_LEVEL_EXPENSIVE: '$$$',
    PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
  };
  return map[level] ?? level.replaceAll('PRICE_LEVEL_', '').toLowerCase();
}

export function DiscoverPage() {
  const {
    t,
    savedRestaurants,
    activeRestaurant,
    linkRestaurantToActiveMenu,
    refreshRestaurants,
    setActiveTab,
    showToast,
  } = useApp();

  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<DiscoveryMode>('best_for_me');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [familyFriendly, setFamilyFriendly] = useState(false);
  const [priceLevel, setPriceLevel] = useState('');
  const [radius, setRadius] = useState(1500);
  const [walkFilter, setWalkFilter] = useState<WalkFilter>('all');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<DiscoveryPlace[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);

  // Quick-add branch modal (Naver Map, KakaoMap, Google Maps URL, or manual — no Place ID needed)
  const [addOpen, setAddOpen] = useState(false);
  const [mapUrl, setMapUrl] = useState('');
  const [addCountry, setAddCountry] = useState('JP');
  const [addName, setAddName] = useState('');
  const [addNativeName, setAddNativeName] = useState('');
  const [addCity, setAddCity] = useState('');
  const [addAddress, setAddAddress] = useState('');
  const [addNotice, setAddNotice] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [parsedMeta, setParsedMeta] = useState<{
    provider: ExternalMapProvider;
    externalPlaceId: string | null;
    shareUrl: string | null;
  } | null>(null);

  const runSearch = async (opts?: {
    lat?: number;
    lng?: number;
    nextMode?: DiscoveryMode;
  }) => {
    const activeCoords =
      opts?.lat !== undefined && opts?.lng !== undefined
        ? { lat: opts.lat, lng: opts.lng }
        : coords;
    const activeMode = opts?.nextMode ?? mode;

    if (!query.trim() && !activeCoords) {
      setError('Enter a city, neighborhood, cuisine, or tap Use GPS first.');
      return;
    }

    setError(null);
    setSearching(true);
    setHasSearched(true);
    setWalkFilter('all');
    try {
      const res = await api.restaurants.search({
        q: query.trim() || undefined,
        lat: activeCoords?.lat,
        lng: activeCoords?.lng,
        radius,
        openNow: openNow || undefined,
        familyFriendly: familyFriendly || undefined,
        priceLevel: priceLevel || undefined,
        mode: activeMode,
      });
      setResults(res.results);
    } catch (err) {
      setResults([]);
      if (err instanceof ApiError && err.code === 'provider_not_configured') {
        setError(
          `${err.message} Your saved confirmed branches remain available below.`,
        );
      } else {
        setError(err instanceof Error ? err.message : 'Restaurant search failed.');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        setLocating(false);
        showToast(t.toasts.locationReady);
        void runSearch({ lat: next.lat, lng: next.lng });
      },
      () => {
        setLocating(false);
        setError('Could not access GPS location. You can still search by city or restaurant name.');
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  const handleSelectPlace = async (place: DiscoveryPlace, triggerResearch: boolean) => {
    setSelectingId(place.googlePlaceId);
    try {
      const { restaurant } = await api.restaurants.confirmBranch({
        googlePlaceId: place.googlePlaceId,
        externalMapProvider: 'google_maps',
        name: place.name,
        formattedAddress: place.formattedAddress,
        countryCode: place.countryCode,
        primaryCuisine: place.primaryCuisine,
        priceLevel: place.priceLevel,
        googleMapsUri: place.googleMapsUri,
        websiteUri: place.websiteUri,
        verifiedBranch: true,
      });
      await refreshRestaurants();
      await linkRestaurantToActiveMenu(restaurant, triggerResearch);
      showToast(
        triggerResearch
          ? `${t.toasts.usingBranchResearch} ${restaurant.name}…`
          : `${t.toasts.confirmedBranch} ${restaurant.name}`,
      );
      setActiveTab('scan');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not confirm branch.');
    } finally {
      setSelectingId(null);
    }
  };

  const handlePickSaved = async (restaurant: Restaurant, triggerResearch: boolean) => {
    await linkRestaurantToActiveMenu(restaurant, triggerResearch);
    showToast(
      triggerResearch
        ? `${t.toasts.usingBranchResearch} ${restaurant.name}…`
        : `${t.toasts.usingBranch} ${restaurant.name}`,
    );
    setActiveTab('scan');
  };

  const handleParseQuickUrl = async () => {
    if (!mapUrl.trim()) return;
    setAddNotice(null);
    setParsedMeta(null);
    setAddBusy(true);
    try {
      const res = await api.restaurants.parseMapsUrl(mapUrl.trim());
      if (res.parsed.valid) {
        if (
          res.parsed.provider === 'naver_map' ||
          res.parsed.provider === 'kakao_map' ||
          res.parsed.provider === 'google_maps'
        ) {
          setParsedMeta({
            provider: res.parsed.provider,
            externalPlaceId: res.parsed.externalPlaceId,
            shareUrl: res.parsed.shareUrl,
          });
        }
        if (res.parsed.countryHint) setAddCountry(res.parsed.countryHint);
        if (res.parsed.query) {
          setAddName(res.parsed.query);
          if (detectLanguageFromScript(res.parsed.query)) {
            setAddNativeName(res.parsed.query);
          }
        }
        setAddNotice(
          res.notice ??
            `Parsed ${res.parsed.provider.replaceAll('_', ' ')} link — confirm details below to save.`,
        );
      } else {
        setAddNotice(res.parsed.reason ?? 'Could not parse URL.');
      }
    } catch (err) {
      setAddNotice(err instanceof Error ? err.message : 'Invalid map URL.');
    } finally {
      setAddBusy(false);
    }
  };

  const handleSaveQuickBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim()) return;
    setAddBusy(true);
    try {
      const { restaurant } = await api.restaurants.confirmBranch({
        googlePlaceId: null,
        externalMapProvider: parsedMeta?.provider ?? 'manual',
        externalPlaceId: parsedMeta?.externalPlaceId ?? null,
        externalMapUri: parsedMeta?.shareUrl ?? null,
        name: addName.trim(),
        nativeName: addNativeName.trim() || null,
        city: addCity.trim() || null,
        formattedAddress: addAddress.trim() || null,
        countryCode: addCountry,
        verifiedBranch: true,
      });
      await refreshRestaurants();
      setAddOpen(false);
      setMapUrl('');
      setAddName('');
      setAddNativeName('');
      setAddCity('');
      setAddAddress('');
      setParsedMeta(null);
      setAddNotice(null);
      showToast(`${t.toasts.savedBranch} ${restaurant.name}`);
    } catch (err) {
      setAddNotice(err instanceof Error ? err.message : 'Could not save branch.');
    } finally {
      setAddBusy(false);
    }
  };

  const renderDirectionLabel = (provider: string, fallback: string) => {
    if (provider === 'naver_map') return t.discover.openNaverMap;
    if (provider === 'kakao_map') return t.discover.openKakaoMap;
    return fallback || t.discover.directions;
  };

  const hasDistanceData = results.some((r) => r.distanceMeters !== null);
  const clusterCounts: Record<WalkFilter, number> = {
    all: results.length,
    under_5_min: results.filter((r) => r.walkingCluster === 'under_5_min').length,
    walk_5_15_min: results.filter((r) => r.walkingCluster === 'walk_5_15_min').length,
    over_15_min: results.filter((r) => r.walkingCluster === 'over_15_min').length,
  };
  const visibleResults =
    walkFilter === 'all' ? results : results.filter((r) => r.walkingCluster === walkFilter);

  const filterCount = [openNow, familyFriendly, priceLevel, radius !== 1500].filter(Boolean).length;
  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between gap-2">
        <h1 className="u-title">{t.discover.title}</h1>
        <button type="button" onClick={() => setAddOpen(true)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-[var(--primary)]">
          <Plus className="size-4" aria-hidden="true" />
          {t.discover.addBranchBtn}
        </button>
      </header>

      <search>
        <form onSubmit={handleSearchSubmit}>
          <div className="relative">
            <label htmlFor="discover-query" className="sr-only">{t.discover.searchPlaceholder}</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true" />
            <input id="discover-query" type="search" enterKeyHint="search"
              className="u-input h-12 rounded-2xl pl-9 pr-12"
              placeholder={t.discover.searchPlaceholder} value={query}
              onChange={(e) => setQuery(e.target.value)} />
            <button type="submit" disabled={searching} aria-label={searching ? t.common.loading : t.discover.searchBtn}
              className="absolute right-0.5 top-0.5 grid size-11 place-items-center">
              <span className="grid size-9 place-items-center rounded-[10px] bg-[var(--primary)] text-[var(--primary-ink)]">
                {searching ? <LoaderCircle className="size-5 animate-spin" /> : <ArrowRight className="size-5" />}
              </span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] py-1 text-xs font-semibold">
            <label className="relative flex min-h-11 min-w-11 focus-within:outline-2 items-center gap-1 text-[var(--primary)]">
              <span aria-hidden="true" className="truncate">{t.discoveryModes[mode]}</span>
              <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
              <select aria-label={t.discover.mode} value={mode}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(e) => {
                  const nextMode = e.target.value as DiscoveryMode;
                  setMode(nextMode);
                  if (query.trim() || coords) void runSearch({ nextMode });
                }}>
                {DISCOVERY_MODES.map(m => <option value={m} key={m}>{t.discoveryModes[m]}</option>)}
              </select>
            </label>
            <button type="button" onClick={handleUseGps} disabled={locating}
              className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-2"
              style={{ color: coords ? 'var(--primary)' : 'var(--ink-muted)' }}>
              <LocateFixed className="size-4" aria-hidden="true" />
              {locating ? t.discover.locating : coords ? t.discover.gpsActive : t.discover.useGps}
            </button>
            <button type="button" aria-expanded={filtersOpen} aria-controls="discover-filters"
              onClick={() => setFiltersOpen(v => !v)}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 pl-2"
              style={{ color: filtersOpen || filterCount ? 'var(--primary)' : 'var(--ink-muted)' }}>
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {t.discover.filters}
              {filterCount > 0 && <span className="rounded-full bg-[var(--sage)] px-1.5">{filterCount}</span>}
            </button>
          </div>

          <div id="discover-filters" className={filtersOpen ? 'grid grid-cols-2 gap-2 pt-3' : 'hidden'}>
            <button
              type="button"
              onClick={() => setOpenNow((v) => !v)}
              className="u-chip min-h-11 px-1 text-xs"
              aria-pressed={openNow} data-active={openNow}
            >
              {t.discover.openNow}
            </button>

            <button
              type="button"
              onClick={() => setFamilyFriendly((v) => !v)}
              className="u-chip min-h-11 px-1 text-xs"
              aria-pressed={familyFriendly} data-active={familyFriendly}
            >
              {t.discover.familyFriendly}
            </button>

            <label className="sr-only" htmlFor="discover-price">
              {t.discover.anyPrice}
            </label>
            <select
              id="discover-price"
              className="u-input min-w-0 px-2 text-sm"
              value={priceLevel}
              onChange={(e) => setPriceLevel(e.target.value)}
            >
              <option value="">{t.discover.anyPrice}</option>
              <option value="PRICE_LEVEL_INEXPENSIVE"> $</option>
              <option value="PRICE_LEVEL_MODERATE">$$</option>
              <option value="PRICE_LEVEL_EXPENSIVE">$$$</option>
            </select>

            <label className="sr-only" htmlFor="discover-radius">
              {t.discover.radius}
            </label>
            <select
              id="discover-radius"
              className="u-input min-w-0 px-2 text-sm"
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
            >
              <option value={500}>500 m</option>
              <option value={1000}>1 km</option>
              <option value={1500}>1.5 km</option>
              <option value={3000}>3 km</option>
              <option value={5000}>5 km</option>
            </select>
          </div>
        </form>
      </search>

      {error && (
        <div
          role="alert"
          className="rounded-xl border px-3.5 py-3 text-xs leading-relaxed"
          style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
        >
          {error}
        </div>
      )}

      {results.length > 0 && (
        <section aria-label="Search results" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-lg font-semibold">
              {t.discover.matchesHeading} ({visibleResults.length})
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {t.discover.metadataNotStored}
            </span>
          </div>

          {hasDistanceData && (
            <div
              role="group"
              aria-label="Walking distance clusters"
              className="u-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
            >
              {(['all', 'under_5_min', 'walk_5_15_min', 'over_15_min'] as const).map((clusterId) => (
                <button
                  key={clusterId}
                  type="button"
                  onClick={() => setWalkFilter(clusterId)}
                  className="u-chip shrink-0 text-xs"
                  data-active={walkFilter === clusterId}
                >
                  {t.discover.walkClusters[clusterId]} ({clusterCounts[clusterId]})
                </button>
              ))}
            </div>
          )}

          {visibleResults.map((place) => {
            const dist = formatDistance(place.distanceMeters);
            const priceText = formatPriceLevel(place.priceLevel);
            const busy = selectingId === place.googlePlaceId;
            const links = buildDirectionLinks({
              name: place.name,
              formattedAddress: place.formattedAddress,
              countryCode: place.countryCode,
              googleMapsUri: place.googleMapsUri,
              latitude: place.latitude,
              longitude: place.longitude,
            });
            return (
              <article key={place.googlePlaceId} className="u-card-elevated space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-serif-display text-base font-semibold leading-snug">{place.name}</h3>
                    <p className="mt-0.5 flex items-start gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{place.shortAddress ?? place.formattedAddress ?? 'Address unavailable'}</span>
                    </p>
                  </div>
                  <div
                    className="shrink-0 rounded-lg border px-2 py-1 text-right tabular-nums"
                    style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--sage)' }}
                  >
                    <div className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                      {t.discover.fitLabel}
                    </div>
                    <div className="text-sm font-bold" style={{ color: 'var(--primary)' }}>
                      {place.compatibilityScore}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {place.rating !== null && (
                    <span className="inline-flex items-center gap-1 font-medium tabular-nums" style={{ color: 'var(--ink)' }}>
                      <Star className="h-3.5 w-3.5" fill="var(--accent)" color="var(--accent)" aria-hidden="true" />
                      {place.rating.toFixed(1)}
                      {place.userRatingCount !== null && ` (${place.userRatingCount})`}
                    </span>
                  )}
                  {dist && (
                    <span className="tabular-nums">
                      {dist}
                      {place.walkingMinutes ? ` (~${place.walkingMinutes} ${t.discover.walkMinSuffix})` : ''}
                    </span>
                  )}
                  {priceText && <span>{priceText}</span>}
                  {place.primaryCuisine && <span>{place.primaryCuisine.replaceAll('_', ' ')}</span>}
                  {place.openNow === true && (
                    <span className="font-medium" style={{ color: 'var(--primary)' }}>
                      {t.discover.openNow}
                    </span>
                  )}
                  {place.openNow === false && <span>{t.discover.closedLabel}</span>}
                  {place.goodForChildren && <span>{t.discover.familyFriendly}</span>}
                </div>

                <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                  {place.compatibilityReason}
                </p>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectPlace(place, true)}
                    className="u-btn-primary flex-1 text-xs"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>{busy ? t.discover.confirming : t.discover.selectAndResearch}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectPlace(place, false)}
                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-semibold text-[var(--primary)]"
                  >
                    {t.discover.selectBranch}
                  </button>
                  {links.map((link) => (
                    <a
                      key={link.provider}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-semibold text-[var(--primary)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{renderDirectionLabel(link.provider, link.label)}</span>
                    </a>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {hasSearched && !searching && !results.length && !error && (
        <p role="status" className="py-2 text-sm text-[var(--ink-muted)]">{t.discover.noResults}</p>
      )}

      <section aria-label={t.discover.savedBranches} className="space-y-2 pt-1">
        {savedRestaurants.length === 0 ? (
          <div className="mx-auto flex max-w-xs flex-col items-center px-3 py-7 text-center">
            <Storefront />
            <h2 className="u-display mt-5">{t.discover.emptyTitle}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">{t.discover.emptySaved}</p>
          </div>
        ) : (
          <>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Bookmark className="size-4 text-[var(--primary)]" aria-hidden="true" />
            {t.discover.savedBranches}
            <span className="text-xs text-[var(--ink-muted)]">{savedRestaurants.length}</span>
          </h2>
          <div className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {savedRestaurants.map((rest) => {
              const isActive = activeRestaurant?.id === rest.id;
              const links = buildDirectionLinks(rest);
              return (
                <article
                  key={rest.id}
                  className="space-y-2.5 p-3.5 transition-colors"
                  style={isActive ? { backgroundColor: 'color-mix(in srgb, var(--sage) 45%, transparent)' } : undefined}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                        <span className="truncate">{rest.name}</span>
                        {rest.verifiedBranch && (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--primary)' }}
                            aria-label="Verified branch"
                          />
                        )}
                      </h3>
                      <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--ink-muted)' }}>
                        {[rest.nativeName, rest.city, rest.countryCode, rest.formattedAddress].filter(Boolean).join(' · ') || t.discover.manualEntryFallback}
                      </p>
                    </div>
                    {isActive && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--sage)', color: 'var(--primary)' }}
                      >
                        {t.discover.activeBadge}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <button
                      type="button"
                      onClick={() => void handlePickSaved(rest, false)}
                      className="u-btn-primary min-h-11 shrink-0 px-3.5 text-xs"
                    >
                      {t.discover.selectBranch}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickSaved(rest, true)}
                      className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-medium text-[var(--primary)]"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.discover.researchBtn}</span>
                    </button>
                    {links.map((link) => {
                      const label = renderDirectionLabel(link.provider, link.label);
                      return (
                        <a
                          key={link.provider}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={label}
                          title={label}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] transition-colors hover:bg-[var(--sage)]"
                        >
                          <MapProviderIcon provider={link.provider} className="h-5 w-5" />
                        </a>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
          </>
        )}
      </section>

      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t.discover.addBranchTitle}
        subtitle={t.discover.addBranchSubtitle}
      >
        <div className="space-y-4">
          {addNotice && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              {addNotice}
            </div>
          )}

          <div className="space-y-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
            <label htmlFor="discover-map-url" className="block text-xs font-semibold">
              {t.modals.mapUrlLabel}
            </label>
            <input
              id="discover-map-url"
              type="url"
              className="u-input"
              placeholder="https://map.naver.com/… or https://place.map.kakao.com/… or google.com/maps/…"
              value={mapUrl}
              onChange={(e) => setMapUrl(e.target.value)}
            />
            <button
              type="button"
              onClick={() => void handleParseQuickUrl()}
              disabled={addBusy}
              className="u-btn-secondary w-full text-xs"
            >
              {t.modals.parseUrlBtn}
            </button>
          </div>

          <form onSubmit={handleSaveQuickBranch} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="discover-add-country" className="block text-xs font-semibold">
                {t.modals.countryLabel}
              </label>
              <select
                id="discover-add-country"
                className="u-input"
                value={addCountry}
                onChange={(e) => setAddCountry(e.target.value)}
              >
                <option value="JP">Japan (JP)</option>
                <option value="KR">South Korea (KR)</option>
                <option value="VN">Vietnam (VN)</option>
                <option value="US">United States (US)</option>
                <option value="TH">Thailand (TH)</option>
                <option value="FR">France (FR)</option>
                <option value="IT">Italy (IT)</option>
                <option value="ES">Spain (ES)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="discover-add-name" className="block text-xs font-semibold">
                {t.modals.restaurantNameLabel}
              </label>
              <input
                id="discover-add-name"
                required
                className="u-input"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="discover-add-native" className="block text-xs font-semibold">
                {t.modals.nativeNameLabel}
              </label>
              <input
                id="discover-add-native"
                className="u-input"
                placeholder="e.g. 명동교자 / 鳥貴族"
                value={addNativeName}
                onChange={(e) => setAddNativeName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="discover-add-city" className="block text-xs font-semibold">
                  {t.modals.cityLabel}
                </label>
                <input
                  id="discover-add-city"
                  className="u-input"
                  value={addCity}
                  onChange={(e) => setAddCity(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="discover-add-addr" className="block text-xs font-semibold">
                  {t.modals.branchAddressLabel}
                </label>
                <input
                  id="discover-add-addr"
                  className="u-input"
                  value={addAddress}
                  onChange={(e) => setAddAddress(e.target.value)}
                />
              </div>
            </div>
            {parsedMeta?.shareUrl && (
              <p className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {parsedMeta.shareUrl}
              </p>
            )}
            <button type="submit" disabled={addBusy} className="u-btn-primary w-full">
              {addBusy ? t.modals.saving : t.modals.confirmNoPlaceId}
            </button>
          </form>
        </div>
      </ModalDialog>
    </div>
  );
}

function Storefront() {
  return (
    <svg aria-hidden="true" viewBox="0 0 180 108" className="w-44 text-[var(--primary)]" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="88" cy="55" r="51" fill="var(--sage)" stroke="none" />
      <circle cx="130" cy="24" r="11" fill="var(--accent)" stroke="none" />
      <path d="M14 95h152M36 100h28m57 0h15" />
      <path fill="var(--surface)" d="M46 43h86v52H46z" />
      <path d="M55 95V57h22v38M70 77h2M86 58h37v22H86zM83 83h43M104 58v22" />
      <path fill="var(--surface)" d="M49 24h80l9 18H40z" />
      {[0, 1, 2, 3, 4, 5, 6].map(i => (
        <path key={i} fill={i % 2 ? 'var(--surface)' : 'currentColor'}
          d={`M${49 + i * 80 / 7} 24h${80 / 7}L${54 + i * 14} 42a7 7 0 0 1-14 0Z`} />
      ))}
      <path d="M47 23h84M60 17h58M60 62v24m30-18 5-5m-4 10 9-9" />
      <path fill="var(--accent-soft)" d="M29 81h14l-2 14H31zM137 85h11l-2 10h-7z" />
      <path d="M36 81q-13-3-12-14 9 0 12 14 0-14 6-16 2 8-6 16m106 4q-5-11-1-15 5 5 1 15 3-10 11-10 0 7-11 10" />
    </svg>
  );
}
