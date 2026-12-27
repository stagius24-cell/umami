import React, { useEffect, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  SlidersHorizontal,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Bookmark,
  Trash2,
  Utensils,
} from 'lucide-react';
import type { DiscoveryMode, ExternalMapProvider, Restaurant } from '@shared/types/domain';
import {
  buildDirectionLinks,
  detectLanguageFromScript,
  inferCityFromAddress,
  inferCountryCodeFromAddress,
} from '@shared/data/mapLinks';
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

  const DISCOVER_CACHE_KEY = 'umami_discover_session_v1';
  const readCachedDiscover = () => {
    try {
      const raw = sessionStorage.getItem(DISCOVER_CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        query?: string;
        mode?: DiscoveryMode;
        walkFilter?: WalkFilter;
        coords?: { lat: number; lng: number } | null;
        results?: DiscoveryPlace[];
        hasSearched?: boolean;
      };
    } catch {
      return null;
    }
  };
  const [cached] = useState(readCachedDiscover);

  const [query, setQuery] = useState(cached?.query ?? '');
  const [mode, setMode] = useState<DiscoveryMode>(cached?.mode ?? 'best_for_me');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [familyFriendly, setFamilyFriendly] = useState(false);
  const [priceLevel, setPriceLevel] = useState('');
  const [radius, setRadius] = useState(1500);
  const [walkFilter, setWalkFilter] = useState<WalkFilter>(cached?.walkFilter ?? 'all');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(cached?.coords ?? null);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<DiscoveryPlace[]>(cached?.results ?? []);
  const [hasSearched, setHasSearched] = useState(cached?.hasSearched ?? false);
  const [error, setError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [detailPlace, setDetailPlace] = useState<DiscoveryPlace | null>(null);
  const [detailSaved, setDetailSaved] = useState<Restaurant | null>(null);
  const [editingSaved, setEditingSaved] = useState<Restaurant | null>(null);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editCountry, setEditCountry] = useState('US');
  const [editAddress, setEditAddress] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Restaurant | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Plan a visit -> integrates with Book (/api/reservations)
  const [planTarget, setPlanTarget] = useState<Restaurant | null>(null);
  const [planDate, setPlanDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [planTime, setPlanTime] = useState('19:00');
  const [planParty, setPlanParty] = useState(2);
  const [planBooked, setPlanBooked] = useState(false);
  const [planReminder, setPlanReminder] = useState('');
  const [planNotes, setPlanNotes] = useState('');
  const [planBusy, setPlanBusy] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        DISCOVER_CACHE_KEY,
        JSON.stringify({ query, mode, walkFilter, coords, results, hasSearched }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [query, mode, walkFilter, coords, results, hasSearched]);

  // Quick-add branch modal (Naver Map, KakaoMap, Google Maps URL, or manual — no Place ID needed)
  const [addOpen, setAddOpen] = useState(false);
  const [mapUrl, setMapUrl] = useState('');
  const [addCountry, setAddCountry] = useState('US');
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
        city: inferCityFromAddress(place.formattedAddress),
        countryCode: place.countryCode ?? inferCountryCodeFromAddress(place.formattedAddress),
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

  const openEditSaved = (rest: Restaurant) => {
    setEditingSaved(rest);
    setEditName(rest.name);
    setEditCity(rest.city ?? '');
    setEditCountry(rest.countryCode || 'US');
    setEditAddress(rest.formattedAddress ?? '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSaved || !editName.trim()) return;
    setEditBusy(true);
    try {
      await api.restaurants.update(editingSaved.id, {
        name: editName.trim(),
        city: editCity.trim() || null,
        countryCode: editCountry,
        formattedAddress: editAddress.trim() || null,
      });
      await refreshRestaurants();
      setEditingSaved(null);
      showToast('Saved place updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update saved place.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeleteSaved = (rest: Restaurant) => {
    setDeleteTarget(rest);
  };

  const confirmDeleteSaved = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.restaurants.remove(deleteTarget.id);
      await refreshRestaurants();
      showToast(`Removed ${deleteTarget.name}.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove saved place.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const openPlanVisit = (rest: Restaurant) => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    setPlanTarget(rest);
    setPlanDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    setPlanTime('19:00');
    setPlanParty(2);
    setPlanBooked(false);
    setPlanReminder('');
    setPlanNotes('');
  };

  const handlePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTarget) return;
    setPlanBusy(true);
    try {
      const noteParts = [
        ...(planBooked ? [] : ['Status: Planned visit (not booked)']),
        planReminder ? `Reminder: ${planReminder}` : '',
        planNotes.trim(),
      ].filter(Boolean);
      const iso = new Date(`${planDate}T${planTime || '19:00'}:00`).toISOString();
      await api.reservations.create({
        restaurantId: planTarget.id,
        restaurantName: planTarget.name,
        nativeName: planTarget.nativeName,
        address: planTarget.formattedAddress,
        city: planTarget.city,
        countryCode: planTarget.countryCode || 'US',
        reservationAt: iso,
        partySize: planParty,
        confirmationCode: planBooked ? 'Confirmed' : null,
        notes: noteParts.join(' · ') || null,
      });
      setPlanTarget(null);
      showToast(`Added ${planTarget.name} to Book.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save visit to Book.');
    } finally {
      setPlanBusy(false);
    }
  };

  const renderDirectionLabel = (provider: string, fallback: string) => {
    if (provider === 'naver_map') return t.discover.openNaverMap;
    if (provider === 'kakao_map') return t.discover.openKakaoMap;
    return fallback || t.discover.directions;
  };

  const hasDistanceData = results.some((r) => r.distanceMeters !== null);
  const visibleResults =
    walkFilter === 'all' ? results : results.filter((r) => r.walkingCluster === walkFilter);

  const filterCount = [openNow, familyFriendly, priceLevel, radius !== 1500].filter(Boolean).length;
  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between gap-2">
        <h1 className="u-title">{t.discover.title}</h1>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-[var(--primary)]"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>Add place</span>
        </button>
      </header>

      <search>
        <form onSubmit={handleSearchSubmit} className="space-y-2">
          <div className="relative">
            <label htmlFor="discover-query" className="sr-only">
              Find food or places
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="discover-query"
              type="search"
              enterKeyHint="search"
              className="u-input h-12 rounded-2xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-12 text-sm"
              placeholder="Find food or places"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="submit"
              disabled={searching}
              aria-label={searching ? t.common.loading : t.discover.searchBtn}
              className="absolute right-0.5 top-0.5 grid size-11 place-items-center"
            >
              <span className="grid size-9 place-items-center rounded-[10px] bg-[var(--sage)] text-[var(--primary)] transition-colors hover:bg-[var(--primary)] hover:text-[var(--primary-ink)]">
                {searching ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="size-4" aria-hidden="true" />
                )}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[var(--border)] border-b border-[var(--border)] py-1 text-xs font-semibold">
            <label className="relative flex min-h-11 items-center justify-center gap-1 px-1 text-[var(--primary)] focus-within:outline-2">
              <span aria-hidden="true" className="truncate">
                {mode === 'best_for_me' ? 'For you' : t.discoveryModes[mode]}
              </span>
              <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
              <select
                aria-label={t.discover.mode}
                value={mode}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(e) => {
                  const nextMode = e.target.value as DiscoveryMode;
                  setMode(nextMode);
                  if (query.trim() || coords) void runSearch({ nextMode });
                }}
              >
                {DISCOVERY_MODES.map((m) => (
                  <option value={m} key={m}>
                    {m === 'best_for_me' ? 'For you' : t.discoveryModes[m]}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handleUseGps}
              disabled={locating}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 px-1"
              style={{ color: coords ? 'var(--primary)' : 'var(--ink-muted)' }}
            >
              <LocateFixed className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {locating ? 'Locating…' : 'Nearby'}
              </span>
            </button>

            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="discover-filters"
              onClick={() => setFiltersOpen((v) => !v)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 px-1"
              style={{ color: filtersOpen || filterCount ? 'var(--primary)' : 'var(--ink-muted)' }}
            >
              <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
              <span>Filters</span>
              {filterCount > 0 && (
                <span className="rounded-full bg-[var(--sage)] px-1.5 text-[11px] tabular-nums text-[var(--primary)]">
                  {filterCount}
                </span>
              )}
            </button>
          </div>

          <div id="discover-filters" className={filtersOpen ? 'grid grid-cols-2 gap-2 pt-1' : 'hidden'}>
            <button
              type="button"
              onClick={() => setOpenNow((v) => !v)}
              className="u-chip min-h-11 px-1 text-xs"
              aria-pressed={openNow}
              data-active={openNow}
            >
              {t.discover.openNow}
            </button>

            <button
              type="button"
              onClick={() => setFamilyFriendly((v) => !v)}
              className="u-chip min-h-11 px-1 text-xs"
              aria-pressed={familyFriendly}
              data-active={familyFriendly}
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
              <option value="PRICE_LEVEL_INEXPENSIVE">$</option>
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
          className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
          style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
        >
          {error}
        </div>
      )}

      {results.length > 0 && (
        <section aria-label="Search results" className="space-y-3 pt-1">
          <h2 className="font-serif-display text-lg font-semibold tabular-nums">
            {visibleResults.length} {visibleResults.length === 1 ? 'place' : 'places'}
          </h2>

          {hasDistanceData && (
            <div
              role="group"
              aria-label="Walking distance clusters"
              className="u-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5"
            >
              {(
                [
                  ['all', 'All'],
                  ['under_5_min', '≤ 5 min'],
                  ['walk_5_15_min', '5–15 min'],
                  ['over_15_min', '15+ min'],
                ] as const
              ).map(([clusterId, label]) => (
                <button
                  key={clusterId}
                  type="button"
                  onClick={() => setWalkFilter(clusterId)}
                  className="u-chip min-h-10 shrink-0 px-3 text-xs"
                  data-active={walkFilter === clusterId}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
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
              const cuisineLabel = place.primaryCuisine
                ? place.primaryCuisine.replaceAll('_', ' ')
                : null;
              const statusLabel =
                place.openNow === true
                  ? t.discover.openNow
                  : place.openNow === false
                    ? t.discover.closedLabel
                    : null;
              const metaLine = [cuisineLabel, statusLabel].filter(Boolean).join(' · ');
              const walkLabel = place.walkingMinutes
                ? `${place.walkingMinutes} min walk`
                : dist;

              return (
                <article
                  key={place.googlePlaceId}
                  className="space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <button
                    type="button"
                    onClick={() => setDetailPlace(place)}
                    className="block w-full space-y-1.5 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif-display truncate text-lg font-semibold leading-snug">
                        {place.name}
                      </h3>
                      <span
                        className="shrink-0 rounded-lg border px-2 py-0.5 text-xs font-semibold tabular-nums"
                        style={{
                          borderColor: 'var(--primary)',
                          backgroundColor: 'var(--sage)',
                          color: 'var(--primary)',
                        }}
                      >
                        Match {place.compatibilityScore}
                      </span>
                    </div>

                    {metaLine && (
                      <p className="flex items-center gap-1.5 text-xs capitalize" style={{ color: 'var(--ink-muted)' }}>
                        <Utensils className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{metaLine}</span>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                      {place.rating !== null && (
                        <span className="inline-flex items-center gap-1 font-medium" style={{ color: 'var(--ink)' }}>
                          <Star className="h-3.5 w-3.5" fill="var(--accent)" color="var(--accent)" aria-hidden="true" />
                          {place.rating.toFixed(1)}
                          {place.userRatingCount !== null && ` (${place.userRatingCount.toLocaleString()})`}
                        </span>
                      )}
                      {walkLabel && (
                        <>
                          {place.rating !== null && <span aria-hidden="true">·</span>}
                          <span>{walkLabel}</span>
                        </>
                      )}
                      {priceText && (
                        <>
                          {(place.rating !== null || walkLabel) && <span aria-hidden="true">·</span>}
                          <span>{priceText}</span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectPlace(place, true)}
                      className="u-btn-primary min-h-11 flex-1 px-3 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{busy ? t.discover.confirming : 'Research'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectPlace(place, false)}
                      className="inline-flex min-h-11 shrink-0 items-center px-3 text-xs font-semibold text-[var(--primary)]"
                    >
                      Use branch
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
                          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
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
        </section>
      )}

      {hasSearched && !searching && !results.length && !error && (
        <p role="status" className="py-2 text-sm text-[var(--ink-muted)]">{t.discover.noResults}</p>
      )}

      <section aria-label={t.discover.savedBranches} className="space-y-2.5 pt-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Bookmark className="size-4 text-[var(--primary)]" aria-hidden="true" />
            <span>{t.discover.savedBranches}</span>
            <span className="text-xs font-normal tabular-nums text-[var(--ink-muted)]">
              {savedRestaurants.length}
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-[var(--primary)]"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {savedRestaurants.length === 0 ? (
          <div className="mx-auto flex max-w-xs flex-col items-center px-3 py-7 text-center">
            <Storefront />
            <h3 className="u-display mt-5">{t.discover.emptyTitle}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">{t.discover.emptySaved}</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {savedRestaurants.map((rest) => {
              const isActive = activeRestaurant?.id === rest.id;
              const links = buildDirectionLinks(rest);
              const locationLabel =
                [rest.city, rest.countryCode].filter(Boolean).join(', ') || t.discover.manualEntryFallback;
              return (
                <article
                  key={rest.id}
                  className="space-y-2.5 rounded-2xl border bg-[var(--surface)] p-3.5 transition-colors"
                  style={{
                    borderColor: isActive ? 'var(--primary)' : 'var(--border)',
                    backgroundColor: isActive
                      ? 'color-mix(in srgb, var(--sage) 35%, var(--surface))'
                      : 'var(--surface)',
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--sage)] text-[var(--primary)]"
                      aria-hidden="true"
                    >
                      {/dev fixture|sample fixture/i.test(`${rest.name} ${rest.formattedAddress ?? ''}`) ? (
                        <FlaskConical className="size-5 text-[var(--accent)]" />
                      ) : (
                        <Utensils className="size-5" />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setDetailSaved(rest)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h3 className="flex items-center gap-1.5 text-sm font-bold leading-snug">
                        <span className="truncate">{rest.name}</span>
                        {rest.verifiedBranch && (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--primary)' }}
                            aria-label="Verified branch"
                          />
                        )}
                      </h3>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                        {locationLabel}
                      </p>
                      {/dev fixture|sample fixture/i.test(`${rest.name} ${rest.formattedAddress ?? ''}`) && (
                        <span className="mt-1 inline-block rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          Sample entry
                        </span>
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEditSaved(rest)}
                        aria-label={`Edit ${rest.name}`}
                        className="grid size-9 place-items-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--sage)] hover:text-[var(--primary)]"
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(rest)}
                        aria-label={`Remove ${rest.name}`}
                        className="grid size-9 place-items-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openPlanVisit(rest)}
                      className="u-btn-primary min-h-10 shrink-0 px-3 text-xs"
                    >
                      <CalendarPlus className="size-3.5" aria-hidden="true" />
                      <span>Plan visit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickSaved(rest, true)}
                      className="inline-flex min-h-10 items-center gap-1 px-2 text-xs font-semibold text-[var(--primary)]"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.discover.researchBtn}</span>
                    </button>
                    <div className="ml-auto flex items-center gap-1.5">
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
                            className="inline-flex size-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
                          >
                            <MapProviderIcon provider={link.provider} className="h-4 w-4" />
                          </a>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePickSaved(rest, false)}
                    className="flex min-h-9 w-full items-center justify-between border-t border-[var(--border)] pt-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--primary)]"
                  >
                    <span>{isActive ? 'Active branch' : t.discover.selectBranch}</span>
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </article>
              );
            })}
          </div>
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

      <ModalDialog
        open={detailPlace !== null}
        onClose={() => setDetailPlace(null)}
        title={detailPlace?.name ?? ''}
        subtitle={
          detailPlace
            ? [
                detailPlace.primaryCuisine?.replaceAll('_', ' '),
                detailPlace.openNow === true
                  ? t.discover.openNow
                  : detailPlace.openNow === false
                    ? t.discover.closedLabel
                    : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
      >
        {detailPlace && (() => {
          const busy = selectingId === detailPlace.googlePlaceId;
          const links = buildDirectionLinks({
            name: detailPlace.name,
            formattedAddress: detailPlace.formattedAddress,
            countryCode: detailPlace.countryCode,
            googleMapsUri: detailPlace.googleMapsUri,
            latitude: detailPlace.latitude,
            longitude: detailPlace.longitude,
          });
          const dist = formatDistance(detailPlace.distanceMeters);
          const priceText = formatPriceLevel(detailPlace.priceLevel);

          return (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span
                  className="rounded-lg border px-2 py-0.5 font-semibold"
                  style={{
                    borderColor: 'var(--primary)',
                    backgroundColor: 'var(--sage)',
                    color: 'var(--primary)',
                  }}
                >
                  Match {detailPlace.compatibilityScore}
                </span>
                {detailPlace.rating !== null && (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Star className="h-3.5 w-3.5" fill="var(--accent)" color="var(--accent)" aria-hidden="true" />
                    {detailPlace.rating.toFixed(1)}
                    {detailPlace.userRatingCount !== null && ` (${detailPlace.userRatingCount.toLocaleString()})`}
                  </span>
                )}
                {detailPlace.walkingMinutes ? (
                  <span style={{ color: 'var(--ink-muted)' }}>{detailPlace.walkingMinutes} min walk</span>
                ) : dist ? (
                  <span style={{ color: 'var(--ink-muted)' }}>{dist}</span>
                ) : null}
                {priceText && <span style={{ color: 'var(--ink-muted)' }}>{priceText}</span>}
                {detailPlace.goodForChildren && (
                  <span style={{ color: 'var(--primary)' }}>{t.discover.familyFriendly}</span>
                )}
              </div>

              {(detailPlace.formattedAddress || detailPlace.shortAddress) && (
                <div className="space-y-1">
                  <p className="font-semibold">Address</p>
                  <p className="flex items-start gap-1.5 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{detailPlace.formattedAddress ?? detailPlace.shortAddress}</span>
                  </p>
                </div>
              )}

              {detailPlace.compatibilityReason && (
                <div className="space-y-1">
                  <p className="font-semibold">Why it matches</p>
                  <p className="leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                    {detailPlace.compatibilityReason}
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDetailPlace(null);
                    void handleSelectPlace(detailPlace, true);
                  }}
                  className="u-btn-primary min-h-11 flex-1 px-3 text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? t.discover.confirming : 'Research'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDetailPlace(null);
                    void handleSelectPlace(detailPlace, false);
                  }}
                  className="u-btn-secondary min-h-11 shrink-0 px-3 text-xs"
                >
                  Use branch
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
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
                    >
                      <MapProviderIcon provider={link.provider} className="h-5 w-5" />
                    </a>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </ModalDialog>

      {/* Saved place details modal */}
      <ModalDialog
        open={detailSaved !== null}
        onClose={() => setDetailSaved(null)}
        title={detailSaved?.name ?? ''}
        subtitle={detailSaved ? [detailSaved.city, detailSaved.countryCode].filter(Boolean).join(', ') : undefined}
      >
        {detailSaved && (
          <div className="space-y-4 text-xs">
            {/dev fixture|sample fixture/i.test(`${detailSaved.name} ${detailSaved.formattedAddress ?? ''}`) && (
              <span className="inline-block rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
                Sample entry
              </span>
            )}
            {detailSaved.nativeName && (
              <div>
                <p className="font-semibold">Native name</p>
                <p className="mt-0.5" style={{ color: 'var(--ink-muted)' }}>{detailSaved.nativeName}</p>
              </div>
            )}
            <div>
              <p className="font-semibold">Address</p>
              <p className="mt-0.5 flex items-start gap-1.5 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{detailSaved.formattedAddress || t.discover.manualEntryFallback}</span>
              </p>
            </div>
            <div className="flex items-center gap-2 border-t border-[var(--border)] pt-3">
              <button
                type="button"
                onClick={() => {
                  const target = detailSaved;
                  setDetailSaved(null);
                  openPlanVisit(target);
                }}
                className="u-btn-primary min-h-11 flex-1 text-xs"
              >
                <CalendarPlus className="size-3.5" aria-hidden="true" />
                <span>Plan visit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailSaved;
                  setDetailSaved(null);
                  openEditSaved(target);
                }}
                className="u-btn-secondary min-h-11 px-3 text-xs"
              >
                Edit
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Edit saved place modal */}
      <ModalDialog
        open={editingSaved !== null}
        onClose={() => setEditingSaved(null)}
        title="Edit saved place"
      >
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="edit-place-name" className="block font-semibold">Restaurant name</label>
            <input
              id="edit-place-name"
              required
              className="u-input text-sm"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="edit-place-city" className="block font-semibold">City</label>
              <input
                id="edit-place-city"
                className="u-input text-sm"
                value={editCity}
                onChange={(e) => setEditCity(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-place-country" className="block font-semibold">Country</label>
              <select
                id="edit-place-country"
                className="u-input text-sm"
                value={editCountry}
                onChange={(e) => setEditCountry(e.target.value)}
              >
                <option value="US">United States (US)</option>
                <option value="JP">Japan (JP)</option>
                <option value="KR">South Korea (KR)</option>
                <option value="VN">Vietnam (VN)</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-place-addr" className="block font-semibold">Address</label>
            <input
              id="edit-place-addr"
              className="u-input text-sm"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingSaved(null)} className="u-btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={editBusy} className="u-btn-primary text-xs">
              {editBusy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Plan a visit modal -> saves into Book */}
      <ModalDialog
        open={planTarget !== null}
        onClose={() => setPlanTarget(null)}
        title="Plan a visit"
      >
        {planTarget && (
          <form onSubmit={(e) => void handlePlanSubmit(e)} className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--sage)] p-3">
              <p className="text-sm font-bold">{planTarget.name}</p>
              <p className="mt-0.5 flex items-start gap-1" style={{ color: 'var(--ink-muted)' }}>
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{planTarget.formattedAddress || [planTarget.city, planTarget.countryCode].filter(Boolean).join(', ')}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="plan-date" className="block font-semibold">Date</label>
                <input
                  id="plan-date"
                  type="date"
                  required
                  className="u-input text-sm"
                  value={planDate}
                  onChange={(e) => setPlanDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="plan-time" className="block font-semibold">Time</label>
                <input
                  id="plan-time"
                  type="time"
                  required
                  className="u-input text-sm"
                  value={planTime}
                  onChange={(e) => setPlanTime(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-y border-[var(--border)] py-2.5">
              <label htmlFor="plan-party" className="font-semibold">Party size</label>
              <select
                id="plan-party"
                className="u-input w-24 text-sm tabular-nums"
                value={planParty}
                onChange={(e) => setPlanParty(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Reservation status</span>
              <button
                type="button"
                onClick={() => setPlanBooked((v) => !v)}
                className="rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  borderColor: planBooked ? 'var(--primary)' : 'var(--border)',
                  backgroundColor: planBooked ? 'var(--sage)' : 'var(--canvas)',
                  color: planBooked ? 'var(--primary)' : 'var(--ink-muted)',
                }}
              >
                {planBooked ? 'Confirmed' : 'Not booked'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="plan-reminder" className="font-semibold">Reminder</label>
              <select
                id="plan-reminder"
                className="u-input w-36 text-xs"
                value={planReminder}
                onChange={(e) => setPlanReminder(e.target.value)}
              >
                <option value="">None</option>
                <option value="1 hour before">1 hour before</option>
                <option value="3 hours before">3 hours before</option>
                <option value="1 day before">1 day before</option>
              </select>
            </div>

            <textarea
              rows={2}
              className="u-input text-sm"
              placeholder="Add notes or reservation confirmation…"
              value={planNotes}
              onChange={(e) => setPlanNotes(e.target.value)}
            />

            <button type="submit" disabled={planBusy} className="u-btn-primary w-full text-sm">
              <CalendarPlus className="size-4" aria-hidden="true" />
              <span>{planBusy ? 'Adding…' : 'Add to Book'}</span>
            </button>
          </form>
        )}
      </ModalDialog>

      {/* Themed remove saved place confirmation dialog */}
      <ModalDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Remove saved place?"
        subtitle={deleteTarget?.name}
      >
        {deleteTarget && (
          <div className="space-y-4 text-sm">
            <p className="leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Remove <strong style={{ color: 'var(--ink)' }}>{deleteTarget.name}</strong> from your Saved places shortlist?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="u-btn-secondary min-h-11 px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void confirmDeleteSaved()}
                className="inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-60"
                style={{ backgroundColor: 'var(--danger)' }}
              >
                {deleteBusy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        )}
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
