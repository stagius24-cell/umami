import { useDishPhotos } from '@/lib/useDishPhotos';
import { dishPhoto } from '@/lib/dishPhotos';
import { cropMenuPhotos } from '@/lib/menuPhotos';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  Edit3,
  ExternalLink,
  FlaskConical,
  History,
  ImagePlus,
  Plus,
  MapPin,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Dish, ExternalMapProvider, RankedDish, RecommendationMode } from '@shared/types/domain';
import { buildDirectionLinks, detectLanguageFromScript } from '@shared/data/mapLinks';
import { formatCurrency } from '@shared/data/currency';
import { api, ApiError, type DiscoveryPlace } from '@/lib/api';
import {
  compressMenuImage,
  type CompressedImage,
  type CompressionProfile,
} from '@/lib/imageCompression';
import { translateMenuCategory } from '@/lib/menuCategories';
import { buildBatchRecommendationSummaries } from '@/lib/recommendationSummaries';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from '@/components/ModalDialog';
import { WaiterCardModal } from '@/components/WaiterCardModal';
import { DishCorrectionModal } from '@/components/DishCorrectionModal';
import { MealRatingModal } from '@/components/MealRatingModal';
import { SourceCitations } from '@/components/SourceCitations';
import { DishPhotoCarousel, type CarouselPhotoItem } from '@/components/DishPhotoCarousel';

const ALL_MODES: RecommendationMode[] = [
  'best_match',
  'most_popular',
  'eat_like_local',
  'best_value',
  'try_something_new',
  'family_match',
  'light_meal',
  'quick_meal',
];

function formatKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

export function ScanPage() {
  const {
    t,
    settings,
    profiles,
    selectedProfileIds,
    toggleProfileSelection,
    recentMenus,
    activeMenu,
    activeRestaurant,
    activeResearch,
    branchPhotos,
    researchLoading,
    researchError,
    diaryEntries,
    rankingMode,
    setRankingMode,
    recommendation,
    rankingLoading,
    menuPhotos,
    setActiveMenuBundle,
    loadMenuById,
    deleteMenuById,
    linkRestaurantToActiveMenu,
    runParallelResearch,
    refreshRestaurants,
    rerunRanking,
    showToast,
  } = useApp();

  const [newScan, setNewScan] = useState(false);
  const [quality, setQuality] = useState<CompressionProfile>('dense');
  const [pages, setPages] = useState<CompressedImage[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [menuQuery, setMenuQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showCitations, setShowCitations] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [placePhotos, setPlacePhotos] = useState<
    Array<{
      name: string;
      widthPx: number | null;
      heightPx: number | null;
      authorAttributions: Array<{ displayName: string; uri: string | null }>;
      proxyUrl: string;
    }>
  >([]);

  const [photoDish, setPhotoDish] = useState<Dish | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [autoMatched, setAutoMatched] = useState<Record<string, { photoName: string; confidence: number }>>({});
  const [dismissedAuto, setDismissedAuto] = useState<Record<string, boolean>>({});
  const [matchingPhotos, setMatchingPhotos] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [menuHint, setMenuHint] = useState<{ id: string; name: string } | null>(null);
  const photoRequest = useRef(0);
  const photoScope = activeMenu?.id + ':' + activeRestaurant?.googlePlaceId;
  useEffect(() => {
    setChosen({});
    setAutoMatched({});
    setDismissedAuto({});
    setMatchingPhotos(false);
    setMatchError(null);
    setPhotoDish(null);
    setPlacePhotos([]);
    setPhotosError(null);
    setPhotosLoading(false);
    setShowPhotos(false);
    return () => { photoRequest.current++; };
  }, [photoScope]);

  // Modals
  const [waiterDish, setWaiterDish] = useState<Dish | null>(null);
  const [editingDish, setEditingDish] = useState<Dish | null>(null);
  const [ratingDish, setRatingDish] = useState<Dish | null>(null);
  const [pendingDeleteMenu, setPendingDeleteMenu] = useState<{ id: string; title: string } | null>(null);
  const [deletingMenu, setDeletingMenu] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branchTab, setBranchTab] = useState<'search' | 'url' | 'photo' | 'manual'>('search');
  const [branchQuery, setBranchQuery] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [branchResults, setBranchResults] = useState<DiscoveryPlace[]>([]);
  const [branchNotice, setBranchNotice] = useState<string | null>(null);
  const [branchBusy, setBranchBusy] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualNativeName, setManualNativeName] = useState('');
  const [manualCountry, setManualCountry] = useState('JP');
  const [manualCity, setManualCity] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [parsedMapMeta, setParsedMapMeta] = useState<{
    provider: ExternalMapProvider;
    externalPlaceId: string | null;
    shareUrl: string | null;
  } | null>(null);
  const [storefrontDetected, setStorefrontDetected] = useState<{
    name: string;
    nativeName: string | null;
    branchHint: string | null;
    countryCode: string;
  } | null>(null);

  const selectedProfiles = useMemo(
    () => profiles.filter((p) => selectedProfileIds.includes(p.id)),
    [profiles, selectedProfileIds],
  );

  const diaryPhotoByDish = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of diaryEntries) {
      if (!entry.photoR2Key) continue;
      if (entry.dishId && !map.has(entry.dishId)) {
        map.set(entry.dishId, entry.id);
      }
      const nameKey = entry.dishName.trim().toLowerCase();
      if (nameKey && !map.has(`name:${nameKey}`)) {
        map.set(`name:${nameKey}`, entry.id);
      }
    }
    return map;
  }, [diaryEntries]);

  const handleTogglePhotos = async (dish?: Dish) => {
    if (!activeRestaurant?.googlePlaceId) return;
    if (dish) setPhotoDish(dish);
    else if (showPhotos) {
      setShowPhotos(false);
      return;
    }
    if (!dish) setShowPhotos(true);
    if (photosLoading) return;
    if (placePhotos.length > 0 && !photosError) return;
    const request = ++photoRequest.current;
    setPhotosLoading(true);
    setPhotosError(null);
    try {
      const res = await api.restaurants.getPhotos(activeRestaurant.id);
      if (request === photoRequest.current) setPlacePhotos(res.photos);
    } catch (err) {
      if (request === photoRequest.current) setPhotosError(err instanceof Error ? err.message : 'Could not load restaurant photos.');
    } finally {
      if (request === photoRequest.current) setPhotosLoading(false);
    }
  };

  const handleAutoMatchPhotos = async () => {
    if (!activeRestaurant?.googlePlaceId || !activeMenu || !settings.enableRestaurantResearch || matchingPhotos) return;
    const seen = new Set<string>();
    const candidateDishes: Dish[] = [];
    for (const item of recommendation?.topRecommendations ?? []) {
      if (!seen.has(item.dish.id)) {
        seen.add(item.dish.id);
        candidateDishes.push(item.dish);
      }
    }
    for (const item of recommendation?.rankedDishes ?? []) {
      if (candidateDishes.length >= 10) break;
      if (item.restrictionStatus === 'blocked' || seen.has(item.dish.id)) continue;
      seen.add(item.dish.id);
      candidateDishes.push(item.dish);
    }
    if (candidateDishes.length === 0) return;

    const request = ++photoRequest.current;
    setMatchingPhotos(true);
    setMatchError(null);
    try {
      const res = await api.restaurants.matchPhotos(activeRestaurant.id, {
        dishes: candidateDishes.slice(0, 10).map((d) => ({
          id: d.id,
          originalName: d.originalName,
          translatedName: d.translatedName,
          menuCategory: d.menuCategory,
          protein: d.protein,
          cookingMethod: d.cookingMethod,
        })),
        photoNames: placePhotos.length > 0 ? placePhotos.slice(0, 6).map((p) => p.name) : undefined,
      });
      if (request !== photoRequest.current) return;
      if (res.photos.length > 0) setPlacePhotos(res.photos);
      const nextMatches: Record<string, { photoName: string; confidence: number }> = {};
      const nextDismissed: Record<string, boolean> = { ...dismissedAuto };
      for (const m of res.matches) {
        nextMatches[m.dishId] = { photoName: m.photoName, confidence: m.confidence };
        delete nextDismissed[m.dishId];
      }
      setAutoMatched(nextMatches);
      setDismissedAuto(nextDismissed);
      showToast(
        res.matches.length > 0
          ? `${t.scan.matchedPhotosToast} ${res.matches.length}`
          : t.scan.noMatchedPhotosToast,
      );
    } catch (err) {
      if (request !== photoRequest.current) return;
      setMatchError(err instanceof Error ? err.message : 'Could not match branch photos to dishes.');
    } finally {
      if (request === photoRequest.current) setMatchingPhotos(false);
    }
  };

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    setScanError(null);

    const slotsLeft = 4 - pages.length;
    if (slotsLeft <= 0) {
      setScanError(t.scan.pageLimit);
      return;
    }

    const toProcess = fileList.slice(0, slotsLeft);
    if (fileList.length > slotsLeft) {
      showToast(t.scan.pageLimit);
    }

    try {
      const compressed = await Promise.all(toProcess.map((f) => compressMenuImage(f, quality)));
      setPages((prev) => [...prev, ...compressed].slice(0, 4));
    } catch {
      setScanError(t.scan.imageError);
    }
  };

  const handleAnalyzeMenu = async () => {
    if (pages.length === 0) return;
    setScanError(null);
    setScanning(true);
    try {
      const bundle = await api.menus.scan({
        images: pages.map((p) => ({
          dataUrlOrBase64: p.dataUrlOrBase64,
          mimeType: p.mimeType,
          sha256: p.sha256,
          width: p.width,
          height: p.height,
        })),
        targetLanguage: settings.translationLanguage,
        restaurantId: activeRestaurant?.id ?? null,
        highAccuracy: quality === 'dense',
      });
      const photos = await cropMenuPhotos(pages, bundle.menu.dishes);
      setMenuHint({ id: bundle.menu.id, name: bundle.detectedRestaurantName?.trim() || '' });
      setActiveMenuBundle({ ...bundle, photos });
      setPages([]);
      setNewScan(false);
      if (bundle.cacheHit) {
        showToast(t.toasts.matchedCachedScan);
      } else {
        showToast(`${bundle.menu.dishes.length} ${t.toasts.extractedDishes}`);
      }
      // If branch already confirmed, run research in parallel without blocking provisional menu ranking!
      if (activeRestaurant && activeRestaurant.verifiedBranch && settings.enableRestaurantResearch) {
        void runParallelResearch(
          activeRestaurant,
          bundle.menu.dishes.slice(0, 20).map((d) => d.originalName),
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'provider_not_configured') {
        setScanError(t.scan.scanUnavailable);
      } else if (err instanceof ApiError && err.code === 'menu_incomplete') {
        setScanError(t.scan.incomplete);
      } else {
        setScanError(err instanceof Error ? err.message : 'Menu scan failed.');
      }
    } finally {
      setScanning(false);
    }
  };

  const toggleExpand = (dishId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(dishId)) next.delete(dishId);
      else next.add(dishId);
      return next;
    });
  };

  const handleDishCorrected = (updated: Dish) => {
    if (!activeMenu) return;
    const nextMenu = {
      ...activeMenu,
      dishes: activeMenu.dishes.map((d) => (d.id === updated.id ? updated : d)),
    };
    setActiveMenuBundle({ menu: nextMenu, photos: menuPhotos, restaurant: activeRestaurant, research: activeResearch });
  };

  const openBranchSearch = (dish?: Dish) => {
    const printed = menuHint && menuHint.id === activeMenu?.id ? menuHint.name : '';
    setBranchQuery(printed || dish?.originalName || recommendation?.topRecommendations[0]?.dish.originalName || '');
    setBranchResults([]);
    setBranchNotice(null);
    setBranchTab('search');
    setBranchModalOpen(true);
  };

  const handleBranchSearch = async (useGps = false) => {
    setBranchNotice(null);
    setBranchResults([]);
    setBranchBusy(true);
    try {
      if (useGps) {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 }),
        );
        const { results } = await api.restaurants.search({
          q: branchQuery.trim() || undefined,
          radius: 500,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setBranchResults(results);
        if (results.length === 0) setBranchNotice('No nearby restaurants found.');
      } else if (branchQuery.trim()) {
        const { results } = await api.restaurants.search({ q: branchQuery.trim() });
        setBranchResults(results);
        if (results.length === 0) setBranchNotice('No matching branches found.');
      }
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Branch search failed.');
    } finally {
      setBranchBusy(false);
    }
  };

  const handleMapsUrlParse = async () => {
    if (!mapsUrl.trim()) return;
    setBranchNotice(null);
    setParsedMapMeta(null);
    setBranchBusy(true);
    try {
      const res = await api.restaurants.parseMapsUrl(mapsUrl.trim());
      setBranchResults(res.candidates);
      if (res.parsed.valid && (res.parsed.provider === 'naver_map' || res.parsed.provider === 'kakao_map' || res.parsed.provider === 'google_maps')) {
        setParsedMapMeta({
          provider: res.parsed.provider,
          externalPlaceId: res.parsed.externalPlaceId,
          shareUrl: res.parsed.shareUrl,
        });
        if (res.parsed.countryHint) setManualCountry(res.parsed.countryHint);
        if (res.parsed.query) {
          setManualName(res.parsed.query);
          if (detectLanguageFromScript(res.parsed.query)) {
            setManualNativeName(res.parsed.query);
          }
        }
      }
      if (res.notice) setBranchNotice(res.notice);
      else if (res.parsed.reason) setBranchNotice(res.parsed.reason);
      else if (res.parsed.provider === 'naver_map' || res.parsed.provider === 'kakao_map') {
        const providerLabel = res.parsed.provider === 'naver_map' ? 'Naver Map' : 'KakaoMap';
        setBranchNotice(
          res.parsed.query
            ? `Parsed ${providerLabel} branch "${res.parsed.query}" — confirm below (no Google Place ID needed).`
            : `Saved ${providerLabel} link — enter the restaurant name below to confirm (no Google Place ID needed).`,
        );
      } else if (res.parsed.query && res.candidates.length === 0) {
        setManualName(res.parsed.query);
        setBranchNotice(`Parsed name "${res.parsed.query}" — confirm manually if Places is unconfigured.`);
      }
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Invalid URL.');
    } finally {
      setBranchBusy(false);
    }
  };

  const handleStorefrontPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBranchNotice(null);
    setStorefrontDetected(null);
    setBranchBusy(true);
    try {
      const img = await compressMenuImage(file, 'standard');
      const { detection } = await api.restaurants.identifyStorefront(img.dataUrlOrBase64, img.mimeType);
      const clue = detection.nativeName || detection.restaurantName;
      if (clue) {
        const scriptLang = detectLanguageFromScript(clue);
        const inferredCountry = scriptLang === 'ko' ? 'KR' : scriptLang === 'ja' ? 'JP' : manualCountry;
        setBranchQuery(clue);
        setManualName(detection.restaurantName || clue);
        setManualNativeName(detection.nativeName || '');
        setManualCountry(inferredCountry);
        setStorefrontDetected({
          name: detection.restaurantName || clue,
          nativeName: detection.nativeName ?? null,
          branchHint: detection.branchHint ?? null,
          countryCode: inferredCountry,
        });
        setBranchNotice(`Detected signage: "${clue}" (${Math.round(detection.confidence * 100)}% confidence). Confirm directly below or search.`);
      } else {
        setBranchNotice('Could not read restaurant name from storefront photo.');
      }
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Storefront identification failed.');
    } finally {
      setBranchBusy(false);
    }
  };

  const confirmStorefrontBranch = async () => {
    if (!storefrontDetected) return;
    try {
      const { restaurant } = await api.restaurants.confirmBranch({
        googlePlaceId: null,
        externalMapProvider: 'storefront',
        name: storefrontDetected.name,
        nativeName: storefrontDetected.nativeName,
        branchLabel: storefrontDetected.branchHint,
        countryCode: storefrontDetected.countryCode,
        verifiedBranch: true,
      });
      await refreshRestaurants();
      await linkRestaurantToActiveMenu(restaurant, settings.enableRestaurantResearch);
      setBranchModalOpen(false);
      showToast(`Confirmed from storefront: ${restaurant.name}`);
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Failed to save storefront branch.');
    }
  };

  const confirmPlaceCandidate = async (place: DiscoveryPlace) => {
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
      await linkRestaurantToActiveMenu(restaurant, settings.enableRestaurantResearch);
      setBranchModalOpen(false);
      showToast(`Confirmed branch: ${restaurant.name}`);
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Could not confirm branch.');
    }
  };

  const confirmManualBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    try {
      const { restaurant } = await api.restaurants.confirmBranch({
        googlePlaceId: null,
        externalMapProvider: parsedMapMeta?.provider ?? 'manual',
        externalPlaceId: parsedMapMeta?.externalPlaceId ?? null,
        externalMapUri: parsedMapMeta?.shareUrl ?? null,
        name: manualName.trim(),
        nativeName: manualNativeName.trim() || null,
        city: manualCity.trim() || null,
        formattedAddress: manualAddress.trim() || null,
        countryCode: manualCountry,
        verifiedBranch: true,
      });
      await refreshRestaurants();
      await linkRestaurantToActiveMenu(restaurant, settings.enableRestaurantResearch);
      setBranchModalOpen(false);
      showToast(`Linked branch: ${restaurant.name}`);
    } catch (err) {
      setBranchNotice(err instanceof Error ? err.message : 'Failed to save branch.');
    }
  };

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const r of recommendation?.rankedDishes ?? []) {
      if (r.dish.menuCategory) cats.add(r.dish.menuCategory);
    }
    return ['all', ...Array.from(cats)];
  }, [recommendation]);

  const filteredMenuDishes = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    return (recommendation?.rankedDishes ?? []).filter((r) => {
      if (selectedCategory !== 'all' && r.dish.menuCategory !== selectedCategory) return false;
      if (!q) return true;
      const hay = [
        r.dish.originalName,
        r.dish.translatedName,
        r.dish.menuCategory ?? '',
        ...r.dish.confirmedIngredients,
        ...r.dish.inferredIngredients,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [recommendation, menuQuery, selectedCategory]);

  const searchPhotos = settings.enableRestaurantResearch && !activeMenu?.isDevFixture;
  const branchMatch = (dish: Dish) =>
    searchPhotos && activeRestaurant?.verifiedBranch && activeMenu?.restaurantId === activeRestaurant.id &&
    activeResearch?.restaurantId === activeRestaurant.id && activeResearch.verifiedBranch
      ? branchPhotos.get(dish.originalName) : undefined;
  const diaryPhoto = (dish: Dish) => diaryPhotoByDish.get(dish.id) ??
    diaryPhotoByDish.get(`name:${dish.originalName.trim().toLowerCase()}`) ??
    diaryPhotoByDish.get(`name:${dish.translatedName.trim().toLowerCase()}`);
  const lookupDishes = (recommendation?.rankedDishes ?? [])
    .filter(({ dish }) => dish.menuScanId === activeMenu?.id && !diaryPhoto(dish) &&
      !menuPhotos.has(dish.id) && !branchMatch(dish) &&
      !(autoMatched[dish.id] && !dismissedAuto[dish.id]))
    .slice(0, 12)
    .map(({ dish }) => dish);
  const online = useDishPhotos(lookupDishes, searchPhotos ? activeMenu?.id : undefined);

  const canPick = activeRestaurant?.verifiedBranch && activeRestaurant.googlePlaceId &&
    activeMenu?.restaurantId === activeRestaurant.id && !activeMenu.isDevFixture;
  const credit = (photo: typeof placePhotos[number], labelText = 'Google Maps') => (
    <figcaption className="text-xs text-[var(--ink-muted)] [overflow-wrap:anywhere]">
      {labelText}
      {photo.authorAttributions.map((author, index) => (
        <span key={index}> · {author.uri
          ? <a className="underline" href={author.uri} target="_blank" rel="noreferrer">{author.displayName}</a>
          : author.displayName}</span>
      ))}
    </figcaption>
  );

  const topSummaries = useMemo(
    () =>
      buildBatchRecommendationSummaries(
        recommendation?.rankedDishes ?? [],
        selectedProfiles,
        diaryEntries,
      ),
    [diaryEntries, recommendation?.rankedDishes, selectedProfiles],
  );

  const renderDishCard = (item: RankedDish, rankIndex?: number) => {
    const isExpanded = expandedIds.has(item.dish.id);
    const isBlocked = item.restrictionStatus === 'blocked';
    const isWarning = item.restrictionStatus === 'warning';
    const userPhotoMealId = diaryPhoto(item.dish);
    const manualSelected = canPick && placePhotos.find(photo => photo.name === chosen[item.dish.id]);
    const autoEntry = canPick && !dismissedAuto[item.dish.id] ? autoMatched[item.dish.id] : undefined;
    const autoSelected = autoEntry && placePhotos.find(photo => photo.name === autoEntry.photoName);
    const selected = manualSelected || autoSelected || null;
    const isAutoSelected = !manualSelected && Boolean(autoSelected);
    const branch = branchMatch(item.dish);
    const restaurantPhoto = branch && !online.failed.has(branch.src) ? branch : null;
    const menuPhoto = selected || restaurantPhoto ? undefined : menuPhotos.get(item.dish.id);
    const web = searchPhotos ? online.get(item.dish) : null;
    const candidate = restaurantPhoto ?? (web && !online.failed.has(web.src) ? web : dishPhoto(item.dish.originalName));
    const example = selected || userPhotoMealId || menuPhoto || !candidate || online.failed.has(candidate.src) ? null : candidate;
    const label = restaurantPhoto ? t.scan.restaurantPhoto : t.scan.examplePhoto;

    const carouselPhotos: CarouselPhotoItem[] = [];
    if (selected && !userPhotoMealId) {
      carouselPhotos.push({
        src: selected.proxyUrl,
        alt: item.dish.translatedName,
        label: isAutoSelected ? t.scan.autoMatchedPhoto : 'Google Maps',
        extraCredits: selected.authorAttributions,
      });
    }
    if (userPhotoMealId) {
      carouselPhotos.push({
        src: `/api/diary/photo/${userPhotoMealId}`,
        alt: item.dish.translatedName,
        label: t.scan.yourPhoto,
      });
    }
    if (menuPhoto && !userPhotoMealId) {
      carouselPhotos.push({
        src: menuPhoto,
        alt: item.dish.translatedName,
        label: t.scan.menuPhoto,
      });
    }
    if (example) {
      carouselPhotos.push({
        src: example.src,
        alt: `${label} · ${item.dish.translatedName}`,
        label,
        referrerPolicy: 'no-referrer',
        onError: () => online.onFailure(example.src),
        author: example.author,
        sourceUrl: example.source,
        license: example.license,
        licenseUrl: example.link,
      });
    }

    const compactTags = [
      ...item.dish.flavorAttributes.slice(0, 2),
      item.dish.protein,
      ...item.dish.textureAttributes.slice(0, 1),
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.charAt(0).toUpperCase() + v.slice(1))
      .slice(0, 3);

    return (
      <article
        key={item.dish.id}
        className="u-card-elevated space-y-2.5 p-3"
        style={
          isBlocked
            ? { borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }
            : rankIndex === 0
              ? { borderColor: 'var(--primary)' }
              : undefined
        }
      >
        {carouselPhotos.length > 0 && (
          <DishPhotoCarousel
            dishName={item.dish.translatedName}
            photos={carouselPhotos}
          />
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 className="min-w-0 font-serif-display truncate text-lg font-semibold leading-tight">
              {item.dish.translatedName}
            </h3>
            <p
              className="text-xs [overflow-wrap:anywhere]"
              style={{ color: 'var(--ink-muted)' }}
            >
              {item.dish.originalName}
            </p>
            {(item.isSignature || item.isLocalSpecialty || item.dish.userCorrected) && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {item.isSignature && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    {t.scan.signature}
                  </span>
                )}
                {item.isLocalSpecialty && !item.isSignature && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--sage)', color: 'var(--ink)' }}
                  >
                    {t.scan.localSpecialty}
                  </span>
                )}
                {item.dish.userCorrected && (
                  <span className="text-[10px] font-medium" style={{ color: 'var(--ink-muted)' }}>
                    Edited
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="text-lg font-bold leading-tight">{item.localPriceFormatted}</div>
            {item.convertedPrice && (
              <div className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                ≈ {item.convertedPrice.formatted}
              </div>
            )}
          </div>
        </div>

        {/* Restriction status — always icon + text, only shown when there is a warning or conflict */}
        {isBlocked ? (
          <div
            className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium"
            style={{ borderColor: 'var(--danger)', color: 'var(--danger)', backgroundColor: 'var(--elevated)' }}
          >
            <Ban className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>{t.scan.blockedLabel}:</strong> {item.restrictionReasons.join(' · ')}
            </span>
          </div>
        ) : isWarning ? (
          <div
            className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs"
            style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>{t.scan.warningLabel}:</strong> {item.restrictionWarnings[0]}
            </span>
          </div>
        ) : null}

        {/* Concise 1-sentence dish description (full width, tap to expand details) */}
        <button
          type="button"
          onClick={() => toggleExpand(item.dish.id)}
          aria-expanded={isExpanded}
          className="w-full text-left text-xs leading-relaxed"
          style={{ color: 'var(--ink-muted)' }}
        >
          {topSummaries.get(item.dish.id) ||
            (compactTags.length > 0
              ? compactTags.join(' · ')
              : item.dish.menuCategory
                ? translateMenuCategory(item.dish.menuCategory)
                : '')}
        </button>

        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setWaiterDish(item.dish)} className="u-btn-primary min-h-11 min-w-0 flex-1 px-2 text-xs">
            {t.scan.waiterBtn}
          </button>
          <button type="button" onClick={() => setRatingDish(item.dish)} className="u-btn-secondary min-h-11 gap-1 px-3 text-xs">
            <Star className="size-4" aria-hidden="true" />
            {t.scan.rateBtn}
          </button>
          <button
            type="button"
            aria-label={t.scan.editBtn}
            title={t.scan.editBtn}
            onClick={() => setEditingDish(item.dish)}
            className="u-btn-secondary size-11 shrink-0 p-0"
          >
            <Edit3 className="size-4" aria-hidden="true" />
          </button>
        </div>

        {isExpanded && (
          <div className="space-y-2.5 text-xs">
            {topSummaries.get(item.dish.id) && (
              <p className="leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                {topSummaries.get(item.dish.id)}
              </p>
            )}
            {/* Distinct v3 Score Strip */}
            <div
              className="grid grid-cols-[1fr_1fr_1fr_1.45fr] items-end gap-1 border-y py-2 text-center tabular-nums"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {t.scan.scoreOverall}
                </div>
                <div className="text-lg font-semibold leading-5 text-[var(--primary)]">{item.overallScore ?? t.scan.unavailable}</div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {t.scan.scoreTaste}
                </div>
                <div className="text-sm font-semibold">{item.personalTasteScore}</div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {t.scan.scoreReviews}
                </div>
                <div className="text-sm font-semibold">{item.dishReviewScore ?? t.scan.unavailable}</div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {t.scan.scoreConfidence}
                </div>
                <div className="text-sm font-semibold capitalize">{item.evidenceConfidenceLevel}</div>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              {item.shortReason}
            </p>

            {item.dish.translatedDescription && (
              <p className="leading-relaxed">{item.dish.translatedDescription}</p>
            )}
            <div className="space-y-1">
              <p className="font-semibold">Ranking breakdown (normalized weights):</p>
              <p className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                Taste {Math.round(item.effectiveWeights.taste * 100)}% · Reviews{' '}
                {Math.round(item.effectiveWeights.reviews * 100)}% · Popularity{' '}
                {Math.round(item.effectiveWeights.popularity * 100)}% · Value{' '}
                {Math.round(item.effectiveWeights.value * 100)}%
              </p>
              <p style={{ color: 'var(--ink-muted)' }}>
                {t.scan.tasteConfidenceLabel}: {Math.round(item.tasteConfidence * 100)}% ·{' '}
                {t.scan.confidenceLabel}: {Math.round(item.evidenceConfidence * 100)}%
              </p>
            </div>
            {item.detailedReasons.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4" style={{ color: 'var(--ink-muted)' }}>
                {item.detailedReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            )}
            <div className="grid grid-cols-1 gap-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
              <div>
                <span className="font-semibold">{t.scan.confirmedIngredients}: </span>
                <span>{item.dish.confirmedIngredients.join(', ') || 'None explicitly printed'}</span>
              </div>
              <div>
                <span className="font-semibold">{t.scan.inferredIngredients}: </span>
                <span style={{ color: 'var(--warning)' }}>
                  {item.dish.inferredIngredients.join(', ') || 'None inferred'}
                </span>
              </div>
            </div>
            {item.supportingClaims.length > 0 && (
              <div className="space-y-1">
                <p className="font-semibold" style={{ color: 'var(--primary)' }}>Supporting evidence</p>
                {item.supportingClaims.map((c, i) => (
                  <p key={i} style={{ color: 'var(--ink-muted)' }}>• {c.summary}</p>
                ))}
              </div>
            )}
            {item.conflictingClaims.length > 0 && (
              <div className="space-y-1">
                <p className="font-semibold" style={{ color: 'var(--warning)' }}>Critical / conflicting notes</p>
                {item.conflictingClaims.map((c, i) => (
                  <p key={i} style={{ color: 'var(--ink-muted)' }}>• {c.summary}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  const showScanner = !activeMenu || newScan;
  const busy = scanning;

  return (
    <div className="space-y-4">
      <section aria-labelledby="scan-heading" className="space-y-3">
        <header className="flex min-h-11 items-center justify-between gap-2">
          <h1 id="scan-heading" className="u-title">{t.scan.title}</h1>
          <div className="flex items-center gap-0.5 text-xs font-semibold text-[var(--primary)]">
            {recentMenus.length > 0 && !pages.length && (
              <label
                title={t.scan.recentScans}
                className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-[var(--sage)] focus-within:outline-2"
              >
                <History className="size-4" aria-hidden="true" />
                <span className={activeMenu ? 'sr-only' : 'ml-1.5 pr-1'}>{t.scan.recentScans}</span>
                <select id="recent-scans-select" aria-label={t.scan.recentScans} value={activeMenu?.id ?? ''}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0" disabled={busy}
                  onChange={e => {
                    if (!e.target.value) return;
                    setNewScan(false);
                    setScanError(null);
                    void loadMenuById(e.target.value);
                  }}>
                  <option value="" disabled>{t.scan.recentScans}</option>
                  {recentMenus.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.isDevFixture ? `[${t.scan.fixtureBadge}] ` : ''}{m.title} · {m.dishCount} {t.ask.dishesCount}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {activeMenu && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Delete scan ${activeMenu.title}`}
                  title="Delete this scan"
                  onClick={() => setPendingDeleteMenu({ id: activeMenu.id, title: activeMenu.title })}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-expanded={showScanner}
                  aria-label={newScan ? t.common.cancel : pages.length ? t.scan.resume : t.scan.newScan}
                  title={newScan ? t.common.cancel : pages.length ? t.scan.resume : t.scan.newScan}
                  onClick={() => { setScanError(null); setNewScan(!newScan); }}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-[var(--sage)]"
                >
                  {newScan ? <X className="size-5" aria-hidden="true" /> : <Plus className="size-5" aria-hidden="true" />}
                </button>
              </>
            )}
          </div>
        </header>

        {!activeMenu && activeRestaurant && (researchLoading || activeResearch || researchError) && (
          <section className="u-card space-y-2.5 p-3.5 text-xs" aria-label={`Research for ${activeRestaurant.name}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold">
                  <MapPin className="size-3.5 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden="true" />
                  <span className="truncate">{activeRestaurant.name}</span>
                </p>
                {activeRestaurant.formattedAddress && (
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {activeRestaurant.formattedAddress}
                  </p>
                )}
              </div>
              {activeResearch && (
                <span className="shrink-0 rounded-full bg-[var(--sage)] px-2 py-0.5 text-[10px] font-semibold capitalize text-[var(--primary)]">
                  {activeResearch.researchConfidence} confidence
                </span>
              )}
            </div>

            {researchLoading && (
              <p className="flex items-center gap-2 font-medium" style={{ color: 'var(--primary)' }}>
                <Search className="size-3.5 animate-pulse" aria-hidden="true" />
                <span>Researching specialties and popular dishes…</span>
              </p>
            )}

            {researchError && (
              <div
                role="alert"
                className="rounded-lg border px-3 py-2 text-xs leading-relaxed"
                style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                {researchError}
              </div>
            )}

                {activeResearch && (
                  <div className="space-y-2.5">
                    {activeRestaurant.googlePlaceId && (
                      <button
                        type="button"
                        onClick={() => void handleTogglePhotos()}
                        disabled={photosLoading}
                        className="u-btn-secondary min-h-10 text-xs"
                        data-active={showPhotos}
                      >
                        <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{photosLoading ? t.scan.loadingPhotos : t.scan.restaurantPhotosBtn}</span>
                      </button>
                    )}

                    {showPhotos && activeRestaurant.googlePlaceId && (
                      <div className="space-y-2 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
                        {photosError && (
                          <p
                            className="rounded-lg border px-2.5 py-2 text-xs"
                            style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                          >
                            {photosError}
                          </p>
                        )}
                        {!photosLoading && !photosError && placePhotos.length === 0 && (
                          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                            {t.scan.noPhotosFound}
                          </p>
                        )}
                        {placePhotos.length > 0 && (
                          <div className="u-no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                            {placePhotos.map((photo) => {
                              const attr = photo.authorAttributions[0];
                              return (
                                <figure
                                  key={photo.name}
                                  className="w-36 shrink-0 overflow-hidden rounded-lg border"
                                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}
                                >
                                  <img
                                    src={photo.proxyUrl}
                                    alt={activeRestaurant.name}
                                    loading="lazy"
                                    className="h-24 w-36 object-cover"
                                  />
                                  {attr && (
                                    <figcaption
                                      className="truncate px-2 py-1 text-[10px]"
                                      style={{ color: 'var(--ink-muted)' }}
                                    >
                                      {attr.uri ? (
                                        <a href={attr.uri} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                                          {attr.displayName}
                                        </a>
                                      ) : (
                                        attr.displayName
                                      )}
                                    </figcaption>
                                  )}
                                </figure>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {(() => {
                      const dishes = Array.from(
                        new Set([
                          ...activeResearch.signatureDishes,
                          ...activeResearch.recommendedDishes,
                          ...activeResearch.specialties,
                          ...activeResearch.localSpecialties,
                        ]),
                      );
                      return dishes.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-[var(--primary)]">Popular &amp; signature dishes</p>
                          <div className="flex flex-wrap gap-1.5">
                            {dishes.slice(0, 12).map((d) => (
                              <span
                                key={d}
                                className="rounded-full bg-[var(--sage)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary)]"
                              >
                                {d}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed" style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}>
                          No specific popular dishes were returned by web search for this branch yet. Scan the menu below for personalized picks, or tap <strong>Photos</strong> to browse restaurant photos.
                        </p>
                      );
                    })()}

                    {activeResearch.claims.length > 0 && (
                      <ul className="space-y-1.5 border-t border-[var(--border)] pt-2">
                        {activeResearch.claims.slice(0, 5).map((claim, idx) => (
                          <li key={idx} className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                            <strong style={{ color: 'var(--ink)' }}>{claim.dishName}:</strong> {claim.summary}
                          </li>
                        ))}
                      </ul>
                    )}

                    {(activeResearch.valueObservations || activeResearch.portionObservations) && (
                      <div className="space-y-1 border-t border-[var(--border)] pt-2" style={{ color: 'var(--ink-muted)' }}>
                        {activeResearch.valueObservations && (
                          <p><strong style={{ color: 'var(--ink)' }}>Value:</strong> {activeResearch.valueObservations}</p>
                        )}
                        {activeResearch.portionObservations && (
                          <p><strong style={{ color: 'var(--ink)' }}>Portions:</strong> {activeResearch.portionObservations}</p>
                        )}
                      </div>
                    )}

                    {activeResearch.sources.length > 0 && (
                      <SourceCitations research={activeResearch} />
                    )}

                    <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Take or upload a photo of the menu below to rank specific dishes for your taste profile.
                    </p>
                  </div>
                )}
          </section>
        )}

        {showScanner && (
          <>
            {!pages.length && (
              <div className="flex flex-col items-center pt-[clamp(1rem,7dvh,5rem)] pb-3 text-center [@media(max-height:650px)]:pt-1">
                <MenuIllustration />
                <h2 className="mt-5 u-display">{t.scan.intro}</h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">{t.scan.hint}</p>
              </div>
            )}

            {pages.length < 4 && (
              <div className="mx-auto grid max-w-sm grid-cols-2 gap-2.5">
                <label className="u-btn-primary cursor-pointer px-1 text-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--primary)]">
                  <Camera className="size-4" aria-hidden="true" />
                  {t.scan.cameraCta}
                  <input type="file" accept="image/*" capture="environment" className="sr-only"
                    disabled={busy} onChange={handleFiles} />
                </label>
                <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[var(--sage)] text-sm font-semibold text-[var(--primary)] focus-within:outline-2">
                  <ImagePlus className="size-4" aria-hidden="true" />
                  {t.scan.uploadCta}
                  <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={handleFiles} />
                </label>
              </div>
            )}

            {!pages.length && (
              <div className="text-center">
                <button type="button" role="switch" aria-checked={quality === 'dense'}
                  aria-describedby="scan-quality-note" disabled={busy}
                  onClick={() => setQuality(quality === 'dense' ? 'standard' : 'dense')}
                  className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-[var(--ink-muted)]">
                  {t.scan.qualityDense}
                  <span aria-hidden="true" className={`flex h-5 w-9 items-center rounded-full border p-0.5 ${quality === 'dense' ? 'justify-end bg-[var(--primary)] text-[var(--primary-ink)]' : 'border-[var(--border-strong)]'}`}>
                    <span className="size-3.5 rounded-full bg-current forced-colors:bg-[ButtonText]" />
                  </span>
                </button>
                <p id="scan-quality-note" className={quality === 'dense' ? 'text-xs text-[var(--ink-muted)]' : 'sr-only'}>
                  {t.scan.qualityHint}
                </p>
              </div>
            )}

            {!pages.length && recentMenus.length > 0 && (
              <div className="mx-auto max-w-sm space-y-2 border-t border-[var(--border)] pt-4">
                <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)]">
                  <History className="size-3.5" aria-hidden="true" />
                  <span>{t.scan.recentScans}</span>
                </p>
                <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                  {recentMenus.slice(0, 3).map((m) => (
                    <div key={m.id} className="flex items-center">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setNewScan(false);
                          setScanError(null);
                          void loadMenuById(m.id);
                        }}
                        className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--sage)]"
                      >
                        <span className="truncate font-medium">
                          {m.isDevFixture ? `[${t.scan.fixtureBadge}] ` : ''}
                          {m.title}
                        </span>
                        <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                          {m.dishCount} {t.ask.dishesCount}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Delete scan ${m.title}`}
                        title="Delete scan"
                        onClick={() => setPendingDeleteMenu({ id: m.id, title: m.title })}
                        className="grid size-11 shrink-0 place-items-center text-[var(--ink-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pages.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-medium tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  {pages.length} / 4 {t.scan.pagesSelected}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {pages.map((p, idx) => (
                    <div key={p.sha256 + idx} className="relative overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border)' }}>
                      <img
                        src={p.dataUrlOrBase64}
                        alt={`${t.scan.page} ${idx + 1}`}
                        className="aspect-[4/3] w-full object-contain"
                      />
                      <div className="flex items-center justify-between px-2 py-1 text-[11px]" style={{ backgroundColor: 'var(--elevated)' }}>
                        <span className="truncate tabular-nums">
                          P{idx + 1} · {formatKb(p.byteSize)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPages((prev) => prev.filter((_, i) => i !== idx))}
                          disabled={busy}
                          aria-label={`${t.scan.removePage} ${idx + 1}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full"
                        >
                          <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--danger)' }} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <button type="button" onClick={handleAnalyzeMenu} disabled={busy} className="u-btn-primary w-full">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{scanning ? t.scan.analyzing : t.scan.analyzeCta}</span>
                </button>
              </div>
            )}

            {scanError && (
              <div
                role="alert"
                className="rounded-lg border px-3 py-2.5 text-xs leading-relaxed"
                style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                {scanError}
              </div>
            )}
          </>
        )}
      </section>

      {/* Active Menu Results */}
      {activeMenu && !showScanner && (
        <>
          {activeMenu.isDevFixture && (
            <div
              className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
              style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)', color: 'var(--ink)' }}
            >
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span>
                <strong>{t.scan.fixtureBadge}:</strong> {t.scan.fixtureNote}
              </span>
            </div>
          )}

          {/* Branch & Parallel Research Strip */}
          <section className="u-card space-y-2.5 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xs font-semibold">
                  <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden="true" />
                  <span className="truncate">{activeRestaurant ? activeRestaurant.name : t.scan.confirmBranch}</span>
                </p>
                <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {activeRestaurant?.formattedAddress ?? t.scan.noBranch}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openBranchSearch()}
                className="u-btn-secondary px-3 text-xs"
              >
                {activeRestaurant ? t.modals.changeBranch : t.modals.identifyBranch}
              </button>
            </div>

            {activeRestaurant && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void runParallelResearch(
                      activeRestaurant,
                      activeMenu.dishes.slice(0, 20).map((d) => d.originalName),
                    )
                  }
                  disabled={researchLoading}
                  className="u-btn-secondary text-xs"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{researchLoading ? t.scan.researching : t.scan.researchBtn}</span>
                </button>
                {activeResearch && (
                  <button
                    type="button"
                    onClick={() => setShowCitations((v) => !v)}
                    className="u-btn-secondary text-xs"
                  >
                    <span>{showCitations ? t.modals.hideSources : `${t.modals.sourcesLabel} (${activeResearch.sources.length})`}</span>
                  </button>
                )}
                {activeRestaurant.googlePlaceId && (
                  <button
                    type="button"
                    onClick={() => void handleTogglePhotos()}
                    disabled={photosLoading}
                    className="u-btn-secondary text-xs"
                    data-active={showPhotos}
                  >
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{photosLoading ? t.scan.loadingPhotos : t.scan.restaurantPhotosBtn}</span>
                  </button>
                )}
                {canPick && settings.enableRestaurantResearch && (
                  <button
                    type="button"
                    onClick={() => void handleAutoMatchPhotos()}
                    disabled={matchingPhotos}
                    className="u-btn-secondary text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{matchingPhotos ? t.scan.matchingPhotos : t.scan.matchDishPhotos}</span>
                  </button>
                )}
                {buildDirectionLinks(activeRestaurant).map((link) => (
                  <a
                    key={link.provider}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="u-btn-secondary text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {link.provider === 'naver_map'
                        ? t.discover.openNaverMap
                        : link.provider === 'kakao_map'
                          ? t.discover.openKakaoMap
                          : t.discover.directions}
                    </span>
                  </a>
                ))}
              </div>
            )}

            {matchError && (
              <p
                role="alert"
                className="rounded-lg border px-2.5 py-2 text-xs"
                style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                {matchError}
              </p>
            )}

            {showPhotos && activeRestaurant?.googlePlaceId && (
              <div className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
                <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {t.scan.photosNote}
                </p>
                {photosError && (
                  <p
                    className="rounded-lg border px-2.5 py-2 text-xs"
                    style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                  >
                    {photosError}
                  </p>
                )}
                {!photosLoading && !photosError && placePhotos.length === 0 && (
                  <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                    {t.scan.noPhotosFound}
                  </p>
                )}
                {placePhotos.length > 0 && (
                  <div className="u-no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                    {placePhotos.map((photo) => {
                      const attr = photo.authorAttributions[0];
                      return (
                        <figure
                          key={photo.name}
                          className="w-36 shrink-0 overflow-hidden rounded-lg border"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}
                        >
                          <img
                            src={photo.proxyUrl}
                            alt={activeRestaurant.name}
                            loading="lazy"
                            className="h-24 w-36 object-cover"
                          />
                          {attr && (
                            <figcaption
                              className="truncate px-2 py-1 text-[10px]"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              {attr.uri ? (
                                <a
                                  href={attr.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="underline underline-offset-2"
                                >
                                  {attr.displayName}
                                </a>
                              ) : (
                                attr.displayName
                              )}
                            </figcaption>
                          )}
                        </figure>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeResearch && (() => {
              const researchedDishes = Array.from(
                new Set([
                  ...activeResearch.signatureDishes,
                  ...activeResearch.recommendedDishes,
                  ...activeResearch.specialties,
                  ...activeResearch.localSpecialties,
                ]),
              );
              return (
                <div className="space-y-2 border-t pt-2.5 text-xs" style={{ borderColor: 'var(--border)' }}>
                  {researchedDishes.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="font-semibold text-[var(--primary)]">Popular &amp; signature dishes</p>
                      <div className="flex flex-wrap gap-1.5">
                        {researchedDishes.slice(0, 12).map((d) => (
                          <span
                            key={d}
                            className="rounded-full bg-[var(--sage)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary)]"
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p style={{ color: 'var(--ink-muted)' }}>
                      {activeResearch.evidenceLimitations ?? 'Limited dish-specific review evidence was found for this branch.'}
                    </p>
                  )}
                  {(activeResearch.valueObservations || activeResearch.portionObservations) && (
                    <div className="space-y-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {activeResearch.valueObservations && (
                        <p><strong style={{ color: 'var(--ink)' }}>Value:</strong> {activeResearch.valueObservations}</p>
                      )}
                      {activeResearch.portionObservations && (
                        <p><strong style={{ color: 'var(--ink)' }}>Portions:</strong> {activeResearch.portionObservations}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {recommendation && (
              <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {recommendation.provisional ? t.scan.provisionalNote : t.scan.enrichedNote}
              </p>
            )}

            {researchError && (
              <p
                className="rounded-lg border px-2.5 py-2 text-xs"
                style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                {researchError}
              </p>
            )}

            {showCitations && activeResearch && <SourceCitations research={activeResearch} />}
          </section>

          {/* Profile / Family Switcher */}
          {profiles.length > 1 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dining profiles (select multiple for Family Match)</span>
              </p>
              <div className="u-no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProfileSelection(p.id)}
                    className="u-chip text-xs"
                    data-active={selectedProfileIds.includes(p.id)}
                  >
                    {p.name} ({p.role})
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Presets (zero AI calls) */}
          <div className="u-no-scrollbar flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Recommendation modes">
            {ALL_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRankingMode(m)}
                className="u-chip text-xs"
                data-active={rankingMode === m}
              >
                {t.modes[m]}
              </button>
            ))}
          </div>

          {recommendation?.zeroWeightWarning && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              {recommendation.zeroWeightWarning}
            </div>
          )}

          {/* Family Match Summary & Complete À La Carte Table Plan */}
          {recommendation?.familyBundle && (() => {
            const fb = recommendation.familyBundle;
            const pm = fb.plannedMeal;
            return (
              <section className="u-card space-y-3 p-4" style={{ backgroundColor: 'var(--sage)' }}>
                <h2 className="font-serif-display text-lg font-semibold">{t.scan.familySummary}</h2>

                {fb.allergenNotes.length > 0 && (
                  <ul className="space-y-1 text-xs font-medium" style={{ color: 'var(--danger)' }}>
                    {fb.allergenNotes.map((n, i) => (
                      <li key={i}>• {n}</li>
                    ))}
                  </ul>
                )}

                {fb.perProfileTopPicks.length > 0 && (
                  <div className="space-y-1.5 border-t pt-2.5 text-xs" style={{ borderColor: 'var(--border)' }}>
                    <p className="font-semibold">{t.planner.perPersonPicks}</p>
                    <ul className="space-y-1">
                      {fb.perProfileTopPicks.map((member) => (
                        <li key={member.profileId} className="flex flex-wrap gap-1">
                          <strong>{member.profileName} ({member.role}):</strong>
                          <span style={{ color: 'var(--ink-muted)' }}>
                            {member.topDishes.slice(0, 2).map((d) => d.dish.translatedName).join(' · ') || t.scan.unavailable}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {pm && pm.items.length > 0 && (
                  <div className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold">{t.planner.tablePlanTitle}</p>
                      {pm.withinBudget !== null && pm.budgetTargetLocal !== null && (
                        <span
                          className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            borderColor: pm.withinBudget ? 'var(--primary)' : 'var(--warning)',
                            backgroundColor: pm.withinBudget ? 'var(--elevated)' : 'var(--warning-bg)',
                            color: pm.withinBudget ? 'var(--primary)' : 'var(--warning)',
                          }}
                        >
                          {pm.withinBudget ? t.planner.withinBudget : t.planner.overBudget} ({formatCurrency(pm.budgetTargetLocal, fb.localCurrency)})
                        </span>
                      )}
                    </div>

                    <ul className="space-y-1.5">
                      {pm.items.map((item) => (
                        <li
                          key={item.dish.dish.id}
                          className="flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold">
                              <span
                                className="mr-1.5 inline-block rounded px-1.5 py-0.5 text-xs font-medium"
                                style={{ backgroundColor: 'var(--sage)', color: 'var(--primary)' }}
                              >
                                {t.planner.courses[item.course]}
                              </span>
                              <span>{item.dish.dish.translatedName}</span>
                            </p>
                            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                              {item.dish.dish.originalName} · {item.intendedFor}
                            </p>
                          </div>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {item.priceUnknown || item.subtotalLocal === null
                              ? t.planner.priceUnknown
                              : formatCurrency(item.subtotalLocal, fb.localCurrency)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-semibold tabular-nums">
                      <span>{t.scan.estTotal}</span>
                      <span>
                        {pm.knownSubtotalLocal !== null
                          ? `${formatCurrency(pm.knownSubtotalLocal, fb.localCurrency)}${
                              pm.knownSubtotalDisplay ? ` (≈ ${pm.knownSubtotalDisplay.formatted})` : ''
                            }`
                          : t.planner.priceUnknown}
                        {pm.unknownPriceCount > 0 && ` + ${pm.unknownPriceCount} ${t.planner.unknownItemsSuffix}`}
                      </span>
                    </div>

                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                      {pm.note}
                    </p>
                  </div>
                )}

                {fb.childFriendlyDishes.length > 0 && (
                  <div className="text-xs">
                    <strong>{t.scan.childFriendly}: </strong>
                    {fb.childFriendlyDishes.map((d) => d.dish.translatedName).join(' · ')}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Top 3 Recommendations */}
          <section className="space-y-3" aria-labelledby="top-picks-heading">
            <div className="flex items-center justify-between">
              <h2 id="top-picks-heading" className="font-serif-display text-xl font-semibold">
                {t.scan.topPicks}
              </h2>
              {rankingLoading && (
                <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Updating…
                </span>
              )}
            </div>
            <div className="space-y-3">
              {(recommendation?.topRecommendations ?? []).map((item, i) => renderDishCard(item, i))}
            </div>
          </section>

          {/* Full Translated Menu */}
          <section className="space-y-3 pt-2" aria-labelledby="full-menu-heading">
            <h2 id="full-menu-heading" className="font-serif-display text-xl font-semibold">
              {t.scan.fullMenu} ({activeMenu.dishes.length})
            </h2>
            <search>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  placeholder={t.scan.searchMenu}
                  aria-label={t.scan.searchMenu}
                  className="u-input pl-9 pr-12"
                />
                {menuQuery && (
                  <button
                    type="button"
                    onClick={() => setMenuQuery('')}
                    aria-label="Clear search"
                    className="absolute right-0.5 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </search>
            <div className="u-no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className="u-chip text-xs"
                  data-active={selectedCategory === cat}
                >
                  {cat === 'all' ? t.scan.allCategories : translateMenuCategory(cat)}
                </button>
              ))}
            </div>
            <div className="space-y-3">{filteredMenuDishes.map((item) => renderDishCard(item))}</div>
          </section>
        </>
      )}

      {/* Modals */}
      <WaiterCardModal
        open={waiterDish !== null}
        onClose={() => setWaiterDish(null)}
        dish={waiterDish}
        menuLanguage={activeMenu?.detectedLanguage ?? 'ja'}
        countryCode={activeRestaurant?.countryCode}
        selectedProfiles={selectedProfiles}
      />

      <DishCorrectionModal
        open={editingDish !== null}
        onClose={() => setEditingDish(null)}
        dish={editingDish}
        onSaved={handleDishCorrected}
        identifyLabel={editingDish && !activeMenu?.isDevFixture ? (canPick ? 'Photos' : 'Identify') : undefined}
        onIdentify={
          editingDish && !activeMenu?.isDevFixture
            ? () => (canPick ? void handleTogglePhotos(editingDish) : openBranchSearch(editingDish))
            : undefined
        }
      />

      <MealRatingModal
        open={ratingDish !== null}
        onClose={() => setRatingDish(null)}
        dish={ratingDish}
        restaurant={activeRestaurant}
      />

      <ModalDialog open={Boolean(photoDish && canPick)} onClose={() => setPhotoDish(null)}
        title={photoDish?.translatedName ?? ''} subtitle={activeRestaurant?.name}>
        {photoDish && activeRestaurant && (
          <div className="space-y-3 text-sm">
            <p>{t.scan.pickPhoto}</p>
            {settings.enableRestaurantResearch && (
              <button
                type="button"
                className="u-btn-secondary w-full text-xs"
                disabled={matchingPhotos}
                onClick={() => void handleAutoMatchPhotos()}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{matchingPhotos ? t.scan.matchingPhotos : t.scan.matchDishPhotos}</span>
              </button>
            )}
            {matchError && (
              <p
                role="alert"
                className="rounded-lg border px-2.5 py-2 text-xs"
                style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                {matchError}
              </p>
            )}
            {photosLoading ? t.scan.loadingPhotos : photosError || (!placePhotos.length && t.scan.noPhotosFound)}
            <div className="grid grid-cols-2 gap-3">
              {placePhotos.map(photo => {
                const isAuto = !dismissedAuto[photoDish.id] && autoMatched[photoDish.id]?.photoName === photo.name;
                const isSelected = chosen[photoDish.id] === photo.name || (!chosen[photoDish.id] && isAuto);
                return (
                  <figure key={photo.name} className="space-y-1">
                    <button type="button" className="relative block w-full overflow-hidden rounded-lg border-2"
                      style={{ borderColor: isSelected ? 'var(--primary)' : 'transparent' }}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setChosen({ ...chosen, [photoDish.id]: photo.name });
                        setPhotoDish(null);
                      }}>
                      <img src={photo.proxyUrl} alt={activeRestaurant.name} loading="lazy" className="aspect-square w-full object-cover" />
                      {isAuto && (
                        <span
                          className="absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-ink)' }}
                        >
                          {t.scan.autoMatchedBadge}
                        </span>
                      )}
                    </button>
                    {credit(photo)}
                  </figure>
                );
              })}
            </div>
            {(chosen[photoDish.id] || (autoMatched[photoDish.id] && !dismissedAuto[photoDish.id])) && (
              <button type="button" className="u-btn-secondary" onClick={() => {
                if (chosen[photoDish.id]) setChosen({ ...chosen, [photoDish.id]: '' });
                if (autoMatched[photoDish.id]) setDismissedAuto({ ...dismissedAuto, [photoDish.id]: true });
                setPhotoDish(null);
              }}>{t.scan.clearPhoto}</button>
            )}
            <a className="flex min-h-11 items-center gap-2 underline" target="_blank" rel="noreferrer"
              href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent([photoDish.originalName, activeRestaurant.name, activeRestaurant.formattedAddress].filter(Boolean).join(' '))}`}>
              {t.scan.imageSearch}<ExternalLink className="size-4" />
            </a>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title={t.scan.branchModalTitle}
        subtitle="Confirm exact branch so reviews from other branches are never mixed."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2">
            {(['search', 'url', 'photo', 'manual'] as const).map((tabId) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setBranchTab(tabId)}
                className="u-chip px-2 text-xs"
                data-active={branchTab === tabId}
              >
                {t.scan.tabs[tabId]}
              </button>
            ))}
          </div>

          {branchNotice && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              {branchNotice}
            </div>
          )}

          {branchTab === 'search' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--ink-muted)]">{t.scan.hintHelp}</p>
              <div className="flex gap-2">
                <input
                  type="search"
                  className="u-input min-w-0"
                  aria-label={t.scan.branchHint}
                  placeholder={t.scan.branchHint}
                  value={branchQuery}
                  onChange={(e) => setBranchQuery(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => void handleBranchSearch(false)}
                  disabled={branchBusy}
                  className="u-btn-primary shrink-0"
                >
                  Search
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleBranchSearch(true)}
                disabled={branchBusy}
                className="u-btn-secondary w-full text-xs"
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                <span>{t.scan.gpsSearch}</span>
              </button>
              <a className="flex min-h-11 items-center justify-center gap-2 text-sm underline"
                target="_blank" rel="noreferrer"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(branchQuery.trim() || 'restaurants')}`}>
                {t.scan.mapsSearch}<ExternalLink className="size-4" />
              </a>
            </div>
          )}

          {branchTab === 'url' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <label htmlFor="maps-url-input" className="block text-xs font-semibold">
                  {t.modals.mapUrlLabel}
                </label>
                <input
                  id="maps-url-input"
                  type="url"
                  className="u-input"
                  placeholder="https://map.naver.com/… or https://place.map.kakao.com/… or google.com/maps/…"
                  value={mapsUrl}
                  onChange={(e) => setMapsUrl(e.target.value)}
                />
                <button type="button" onClick={handleMapsUrlParse} disabled={branchBusy} className="u-btn-primary w-full">
                  {t.modals.parseUrlBtn}
                </button>
              </div>
              {parsedMapMeta && (parsedMapMeta.provider === 'naver_map' || parsedMapMeta.provider === 'kakao_map') && (
                <form
                  onSubmit={confirmManualBranch}
                  className="space-y-2.5 rounded-xl border p-3"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--muted)' }}
                >
                  <p className="text-xs font-semibold">
                    {parsedMapMeta.provider === 'naver_map' ? 'Naver Map' : 'KakaoMap'}
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="url-quick-name" className="block text-xs font-semibold">{t.modals.restaurantNameLabel}</label>
                    <input
                      id="url-quick-name"
                      required
                      className="u-input"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="url-quick-country" className="block text-xs font-semibold">{t.modals.countryLabel}</label>
                    <select
                      id="url-quick-country"
                      className="u-input"
                      value={manualCountry}
                      onChange={(e) => setManualCountry(e.target.value)}
                    >
                      <option value="KR">South Korea (KR)</option>
                      <option value="JP">Japan (JP)</option>
                      <option value="VN">Vietnam (VN)</option>
                      <option value="US">United States (US)</option>
                      <option value="TH">Thailand (TH)</option>
                      <option value="FR">France (FR)</option>
                      <option value="IT">Italy (IT)</option>
                      <option value="ES">Spain (ES)</option>
                    </select>
                  </div>
                  <button type="submit" className="u-btn-primary w-full text-xs">
                    {t.modals.confirmNoPlaceId}
                  </button>
                </form>
              )}
            </div>
          )}

          {branchTab === 'photo' && (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Upload a storefront signage photo so Gemini can read the restaurant name.
              </p>
              <label className="u-btn-primary w-full cursor-pointer">
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>{branchBusy ? 'Reading signage…' : 'Photo of Storefront'}</span>
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handleStorefrontPhoto} />
              </label>
              {storefrontDetected && (
                <div
                  className="space-y-2 rounded-xl border p-3"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--muted)' }}
                >
                  <p className="text-xs">
                    <strong>{storefrontDetected.nativeName || storefrontDetected.name}</strong>
                    {storefrontDetected.branchHint ? ` · ${storefrontDetected.branchHint}` : ''} ({storefrontDetected.countryCode})
                  </p>
                  <button
                    type="button"
                    onClick={() => void confirmStorefrontBranch()}
                    className="u-btn-primary w-full text-xs"
                  >
                    {t.modals.confirmStorefront}
                  </button>
                </div>
              )}
            </div>
          )}

          {branchTab === 'manual' && (
            <form onSubmit={confirmManualBranch} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="man-country" className="block text-xs font-semibold">{t.modals.countryLabel}</label>
                <select
                  id="man-country"
                  className="u-input"
                  value={manualCountry}
                  onChange={(e) => setManualCountry(e.target.value)}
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
                <label htmlFor="man-name" className="block text-xs font-semibold">{t.modals.restaurantNameLabel}</label>
                <input id="man-name" required className="u-input" value={manualName} onChange={(e) => setManualName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="man-native-name" className="block text-xs font-semibold">{t.modals.nativeNameLabel}</label>
                <input
                  id="man-native-name"
                  className="u-input"
                  placeholder="e.g. 명동교자 / 鳥貴族"
                  value={manualNativeName}
                  onChange={(e) => setManualNativeName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="man-city" className="block text-xs font-semibold">{t.modals.cityLabel}</label>
                <input id="man-city" className="u-input" value={manualCity} onChange={(e) => setManualCity(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="man-addr" className="block text-xs font-semibold">{t.modals.branchAddressLabel}</label>
                <input id="man-addr" className="u-input" value={manualAddress} onChange={(e) => setManualAddress(e.target.value)} />
              </div>
              {parsedMapMeta?.shareUrl && (
                <p className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Linked map URL: {parsedMapMeta.shareUrl}
                </p>
              )}
              <button type="submit" className="u-btn-primary w-full">{t.modals.confirmBranchBtn}</button>
            </form>
          )}

          {branchResults.length > 0 && (
            <ul className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
              {branchResults.map((place) => (
                <li key={place.googlePlaceId} className="u-card flex items-start justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm">{place.name}</p>
                    <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>{place.formattedAddress}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void confirmPlaceCandidate(place)}
                    className="u-btn-primary shrink-0 text-xs"
                  >
                    Select
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t pt-2 text-right">
            <button
              type="button"
              onClick={() => {
                setBranchModalOpen(false);
                void rerunRanking();
              }}
              className="text-xs underline"
              style={{ color: 'var(--ink-muted)' }}
            >
              {t.modals.keepMenuOnly}
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={pendingDeleteMenu !== null}
        onClose={() => { if (!deletingMenu) setPendingDeleteMenu(null); }}
        title="Delete menu scan?"
        subtitle={pendingDeleteMenu?.title}
      >
        <div className="space-y-4 text-xs">
          <p style={{ color: 'var(--ink-muted)' }}>
            This permanently removes this scanned menu and its extracted dishes. Your Food Diary ratings will be kept.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deletingMenu}
              onClick={() => setPendingDeleteMenu(null)}
              className="u-btn-secondary min-h-11 px-4 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={deletingMenu}
              onClick={async () => {
                if (!pendingDeleteMenu) return;
                setDeletingMenu(true);
                try {
                  await deleteMenuById(pendingDeleteMenu.id);
                  setPendingDeleteMenu(null);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Could not delete menu scan.');
                } finally {
                  setDeletingMenu(false);
                }
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 text-xs font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--danger)' }}
            >
              {deletingMenu ? 'Deleting…' : t.common.delete}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

function MenuIllustration() {
  return (
    <svg viewBox="0 0 180 136" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="w-44 text-[var(--primary)] [@media(max-height:650px)]:w-32">
      <circle cx="90" cy="68" r="63" fill="var(--sage)" stroke="none" />
      <path d="M24 48V31q0-8 8-8h15m86 0h15q8 0 8 8v17M24 88v17q0 8 8 8h15m86 0h15q8 0 8-8V88" strokeWidth="3" />
      <g transform="rotate(-8 90 68)">
        <rect x="53" y="17" width="78" height="106" rx="8" fill="currentColor" />
        <rect x="49" y="13" width="78" height="106" rx="8" fill="var(--surface)" />
        <path d="M75 40h27a14 14 0 0 1-27 0Zm9 16h9m-12-21q-3-3 0-7m7 7q-4-5 0-10m7 10q-3-3 0-7" />
        {[69, 83, 97].map(y => (
          <g key={y}>
            <circle cx="63" cy={y} r="3" fill="var(--accent)" stroke="none" />
            <path d={`M72 ${y}h${y === 83 ? 20 : 26}m${y === 83 ? 15 : 9} 0h7`} />
          </g>
        ))}
      </g>
      <path d="M34 60h112" stroke="var(--accent)" strokeWidth="3" />
      <path d="M140 32q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9Z" stroke="var(--accent)" fill="var(--accent)" />
    </svg>
  );
}
