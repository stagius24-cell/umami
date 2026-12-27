import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  ApiUsageSummary,
  DishPhoto,
  AppSettings,
  MealRatingRecord,
  MenuScanRecord,
  ProfileWithPreferences,
  RecommendationMode,
  RecommendationResponse,
  ResearchBundle,
  Restaurant,
  UserAccount,
} from '@shared/types/domain';
import {
  ApiError,
  api,
  type CreateMealPayload,
  type MenuListItem,
  type PlacePhotoMeta,
  type SettingsPayload,
  type UpdateMealPayload,
} from '@/lib/api';
import { getTranslations, type TranslationDict } from '@/i18n';
import { applyTheme, readStoredTheme } from '@/lib/theme';
import {
  cacheGet,
  cacheSet,
  enqueueMutation,
  flushMutationQueue,
  listPendingMutations,
  type SyncConflict,
} from '@/lib/offlineDb';

export type NavTab = 'discover' | 'ask' | 'scan' | 'reservations' | 'diary' | 'taste';

interface AppContextValue {
  authLoading: boolean;
  user: UserAccount | null;
  profiles: ProfileWithPreferences[];
  selectedProfileIds: string[];
  settings: AppSettings;
  usage: ApiUsageSummary | null;
  providers: SettingsPayload['providers'] | null;
  t: TranslationDict;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  isOnline: boolean;
  pendingSyncCount: number;
  syncConflicts: SyncConflict[];
  dismissConflict: (mutationId: string) => void;
  resolveSyncConflict: (mutationId: string, strategy: 'keep_server' | 'apply_local') => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;

  // Active dining session state
  recentMenus: MenuListItem[];
  savedRestaurants: Restaurant[];
  activeMenu: MenuScanRecord | null;
  activeRestaurant: Restaurant | null;
  activeResearch: ResearchBundle | null;
  activePlacePhotos: PlacePhotoMeta[];
  branchPhotos: ReadonlyMap<string, DishPhoto>;
  researchLoading: boolean;
  researchError: string | null;
  rankingMode: RecommendationMode;
  recommendation: RecommendationResponse | null;
  rankingLoading: boolean;
  diaryEntries: MealRatingRecord[];

  // Actions
  setUser: (user: UserAccount | null) => void;
  refreshAll: () => Promise<void>;
  refreshProfiles: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshDiary: (filters?: Record<string, string | undefined>) => Promise<void>;
  refreshMenus: () => Promise<void>;
  refreshRestaurants: () => Promise<void>;
  setSelectedProfileIds: (ids: string[]) => void;
  toggleProfileSelection: (id: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  menuPhotos: ReadonlyMap<string, string>;
  setActiveMenuBundle: (bundle: {
    menu: MenuScanRecord;
    photos?: ReadonlyMap<string, string>;
    restaurant: Restaurant | null;
    research: ResearchBundle | null;
  }) => void;
  loadMenuById: (menuId: string) => Promise<void>;
  deleteMenuById: (menuId: string) => Promise<void>;
  linkRestaurantToActiveMenu: (
    restaurant: Restaurant,
    runResearch?: boolean,
    opts?: { linkActiveMenu?: boolean },
  ) => Promise<void>;
  runParallelResearch: (restaurant: Restaurant, dishNamesHint?: string[]) => Promise<void>;
  cancelActiveResearch: () => void;
  setRankingMode: (mode: RecommendationMode) => void;
  rerunRanking: (opts?: {
    menu?: MenuScanRecord | null;
    mode?: RecommendationMode;
    profileIds?: string[];
    research?: ResearchBundle | null;
  }) => Promise<void>;
  submitMealCreate: (payload: CreateMealPayload) => Promise<{ offline: boolean; conflict?: SyncConflict }>;
  submitMealUpdate: (id: string, payload: UpdateMealPayload) => Promise<{ offline: boolean; conflict?: boolean }>;
  submitMealDelete: (id: string, expectedRevision?: number) => Promise<{ offline: boolean; conflict?: boolean }>;
  syncOfflineQueue: (force?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  uiLanguage: 'en',
  translationLanguage: 'en',
  displayCurrency: 'USD',
  theme: readStoredTheme(),
  enableRestaurantResearch: true,
  storeMenuImagesR2: false,
  weights: { taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 },
  dailyBudgetUsd: 0.75,
  monthlyBudgetUsd: 8.0,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [profiles, setProfiles] = useState<ProfileWithPreferences[]>([]);
  const [selectedProfileIds, setSelectedProfileIds] = useState<string[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [usage, setUsage] = useState<ApiUsageSummary | null>(null);
  const [providers, setProviders] = useState<SettingsPayload['providers'] | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('scan');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const [recentMenus, setRecentMenus] = useState<MenuListItem[]>([]);
  const [savedRestaurants, setSavedRestaurants] = useState<Restaurant[]>([]);
  const [menuPhotos, setMenuPhotos] = useState<ReadonlyMap<string, string>>(new Map());
  const [activeMenu, setActiveMenu] = useState<MenuScanRecord | null>(null);
  const [activeRestaurant, setActiveRestaurant] = useState<Restaurant | null>(null);
  // Ephemeral request-memory research — never persisted to IndexedDB/D1!
  const [branchPhotos, setBranchPhotos] = useState<ReadonlyMap<string, DishPhoto>>(new Map());
  const [activeResearch, setActiveResearch] = useState<ResearchBundle | null>(null);
  const [activePlacePhotos, setActivePlacePhotos] = useState<PlacePhotoMeta[]>([]);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [rankingMode, setRankingMode] = useState<RecommendationMode>('best_match');
  const [recommendation, setRecommendation] = useState<RecommendationResponse | null>(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [diaryEntries, setDiaryEntries] = useState<MealRatingRecord[]>([]);

  const researchAbortRef = useRef<AbortController | null>(null);
  const activeResearchTargetRef = useRef<string | null>(null);
  const activeMenuRef = useRef<MenuScanRecord | null>(null);
  activeMenuRef.current = activeMenu;
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const cancelActiveResearch = useCallback(() => {
    if (researchAbortRef.current) {
      researchAbortRef.current.abort();
      researchAbortRef.current = null;
    }
    activeResearchTargetRef.current = null;
    setResearchLoading(false);
  }, []);

  const refreshPendingCount = useCallback(async () => {
    const q = await listPendingMutations();
    setPendingSyncCount(q.length);
  }, []);

  const refreshProfiles = useCallback(async () => {
    try {
      const { profiles: list } = await api.profiles.list();
      setProfiles(list);
      await cacheSet('profiles', list);
      setSelectedProfileIds((prev) => {
        const valid = prev.filter((id) => list.some((p) => p.id === id));
        if (valid.length > 0) return valid;
        const def = list.find((p) => p.isDefault) ?? list[0];
        return def ? [def.id] : [];
      });
    } catch {
      const cached = await cacheGet<ProfileWithPreferences[]>('profiles');
      if (cached) setProfiles(cached);
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const data = await api.settings.get();
      setSettings(data.settings);
      setUsage(data.usage);
      setProviders(data.providers);
      applyTheme(data.settings.theme);
      await cacheSet('settings', data.settings);
    } catch {
      const cached = await cacheGet<AppSettings>('settings');
      if (cached) {
        setSettings(cached);
        applyTheme(cached.theme);
      }
    }
  }, []);

  const refreshMenus = useCallback(async () => {
    try {
      const { menus } = await api.menus.list();
      setRecentMenus(menus);
      await cacheSet('recentMenus', menus);
    } catch {
      const cached = await cacheGet<MenuListItem[]>('recentMenus');
      if (cached) setRecentMenus(cached);
    }
  }, []);

  const refreshRestaurants = useCallback(async () => {
    try {
      const { restaurants } = await api.restaurants.list();
      setSavedRestaurants(restaurants);
      await cacheSet('savedRestaurants', restaurants);
    } catch {
      const cached = await cacheGet<Restaurant[]>('savedRestaurants');
      if (cached) setSavedRestaurants(cached);
    }
  }, []);

  const refreshDiary = useCallback(async (filters?: Record<string, string | undefined>) => {
    try {
      const { entries } = await api.diary.list(filters);
      setDiaryEntries(entries);
      if (!filters || Object.values(filters).every((v) => !v)) {
        await cacheSet('diaryEntries', entries);
      }
    } catch {
      const cached = await cacheGet<MealRatingRecord[]>('diaryEntries');
      if (cached) setDiaryEntries(cached);
    }
  }, []);

  const rerunRanking = useCallback(
    async (opts?: {
      menu?: MenuScanRecord | null;
      mode?: RecommendationMode;
      profileIds?: string[];
      research?: ResearchBundle | null;
    }) => {
      const targetMenu = opts?.menu !== undefined ? opts.menu : activeMenu;
      const targetMode = opts?.mode ?? rankingMode;
      const targetProfiles = opts?.profileIds ?? selectedProfileIds;
      const targetResearch = opts?.research !== undefined ? opts.research : activeResearch;

      if (!targetMenu || targetProfiles.length === 0) {
        setRecommendation(null);
        return;
      }

      setRankingLoading(true);
      try {
        const res = await api.recommendations.rank({
          menuId: targetMenu.id,
          profileIds: targetProfiles,
          mode: targetMode,
          weights: settings.weights,
          research: targetResearch,
          provisional: targetResearch === null,
        });
        setRecommendation(res);
      } catch (err) {
        if (err instanceof ApiError && err.status !== 401) {
          showToast(err.message);
        }
      } finally {
        setRankingLoading(false);
      }
    },
    [activeMenu, activeResearch, rankingMode, selectedProfileIds, settings.weights, showToast],
  );

  const autoRankedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeMenu || selectedProfileIds.length === 0) {
      autoRankedKeyRef.current = null;
      return;
    }
    const key = `${activeMenu.id}:${selectedProfileIds.join(',')}`;
    if (!recommendation && !rankingLoading && autoRankedKeyRef.current !== key) {
      autoRankedKeyRef.current = key;
      void rerunRanking({ menu: activeMenu, profileIds: selectedProfileIds });
    }
  }, [activeMenu, selectedProfileIds, recommendation, rankingLoading, rerunRanking]);

  const runParallelResearch = useCallback(
    async (restaurant: Restaurant, dishNamesHint?: string[]) => {
      if (researchAbortRef.current && activeResearchTargetRef.current === restaurant.id) {
        return;
      }
      cancelActiveResearch();
      setResearchError(null);
      setActiveResearch((prev) => (prev?.restaurantId === restaurant.id ? prev : null));
      setActivePlacePhotos((prev) => (activeResearch?.restaurantId === restaurant.id ? prev : []));
      if (!settings.enableRestaurantResearch) {
        setResearchError('Web research is disabled in My Taste > Settings. Menu-only ranking remains active.');
        return;
      }

      const controller = new AbortController();
      researchAbortRef.current = controller;
      activeResearchTargetRef.current = restaurant.id;
      setResearchLoading(true);

      try {
        const { research, photos, placePhotos } = await api.restaurants.research(
          restaurant.id,
          { targetLanguage: settings.translationLanguage, dishNamesHint },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setBranchPhotos(new Map(photos?.map(({ dish, photo }) => [dish, photo])));
        setActivePlacePhotos(placePhotos ?? []);
        setActiveResearch(research);
        const currentMenu = activeMenuRef.current;
        if (currentMenu && (!currentMenu.restaurantId || currentMenu.restaurantId === restaurant.id)) {
          await rerunRanking({ menu: currentMenu, research });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setResearchError(err.message);
        } else {
          setResearchError('External research unavailable — menu-only ranking remains active.');
        }
      } finally {
        if (researchAbortRef.current === controller) {
          researchAbortRef.current = null;
          activeResearchTargetRef.current = null;
          setResearchLoading(false);
        }
      }
    },
    [activeResearch?.restaurantId, cancelActiveResearch, rerunRanking, settings.enableRestaurantResearch, settings.translationLanguage],
  );

  const setActiveMenuBundle = useCallback(
    (bundle: { menu: MenuScanRecord; photos?: ReadonlyMap<string, string>; restaurant: Restaurant | null; research: ResearchBundle | null }) => {
      cancelActiveResearch();
      setMenuPhotos(bundle.photos ?? new Map());
      setActiveMenu(bundle.menu);
      setActiveRestaurant(bundle.restaurant);
      if (bundle.research !== activeResearch) {
        setBranchPhotos(new Map());
        setActivePlacePhotos([]);
      }
      setActiveResearch(bundle.research);
      setResearchError(null);
      try {
        localStorage.setItem('umami_active_menu_id', bundle.menu.id);
      } catch {
        // ignore storage errors
      }
      void cacheSet(`menu:${bundle.menu.id}`, bundle.menu);
      void refreshMenus();
      void rerunRanking({ menu: bundle.menu, research: bundle.research });
    },
    [activeResearch, cancelActiveResearch, refreshMenus, rerunRanking],
  );

  const loadMenuById = useCallback(
    async (menuId: string) => {
      try {
        const bundle = await api.menus.get(menuId);
        setActiveMenuBundle(bundle);
      } catch {
        const cached = await cacheGet<MenuScanRecord>(`menu:${menuId}`);
        if (cached) {
          setMenuPhotos(new Map());
          setActiveMenu(cached);
          setActiveResearch(null);
          setActivePlacePhotos([]);
          showToast('Loaded cached menu offline.');
        }
      }
    },
    [setActiveMenuBundle, showToast],
  );

  const deleteMenuById = useCallback(
    async (menuId: string) => {
      await api.menus.delete(menuId);
      setRecentMenus((prev) => prev.filter((m) => m.id !== menuId));
      if (activeMenu?.id === menuId) {
        cancelActiveResearch();
        setMenuPhotos(new Map());
        setActiveMenu(null);
        setActiveRestaurant(null);
        setActiveResearch(null);
        setActivePlacePhotos([]);
        setRecommendation(null);
        setResearchError(null);
        try {
          localStorage.removeItem('umami_active_menu_id');
        } catch {
          // ignore storage errors
        }
      }
      await refreshMenus();
      showToast('Deleted menu scan.');
    },
    [activeMenu?.id, cancelActiveResearch, refreshMenus, showToast],
  );

  const linkRestaurantToActiveMenu = useCallback(
    async (
      restaurant: Restaurant,
      runResearch = false,
      opts?: { linkActiveMenu?: boolean },
    ) => {
      const sameRestaurant = activeMenu?.restaurantId === restaurant.id;
      const unlinkedMenu = Boolean(activeMenu && !activeMenu.restaurantId);
      const switchingBranch = activeRestaurant?.id !== restaurant.id;
      setActiveRestaurant(restaurant);
      if (switchingBranch) {
        setActiveResearch(null);
        setActivePlacePhotos([]);
        setBranchPhotos(new Map());
        setResearchError(null);
      }

      let hints: string[] | undefined;
      if (activeMenu && (opts?.linkActiveMenu || sameRestaurant || (unlinkedMenu && !runResearch))) {
        try {
          const updated = await api.menus.linkRestaurant(activeMenu.id, restaurant.id);
          setActiveMenu(updated.menu);
          activeMenuRef.current = updated.menu;
          setActiveRestaurant(updated.restaurant ?? restaurant);
          hints = updated.menu.dishes.slice(0, 20).map((d) => d.originalName);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not link branch.');
        }
      } else {
        // Switching to a different restaurant (or researching from Discover): keep unrelated scans separate.
        setActiveMenu(null);
        activeMenuRef.current = null;
        setRecommendation(null);
      }

      if (runResearch) {
        void runParallelResearch(restaurant, hints);
      }
    },
    [activeMenu, activeRestaurant?.id, runParallelResearch, showToast],
  );

  const toggleProfileSelection = useCallback(
    (id: string) => {
      setSelectedProfileIds((prev) => {
        const next = prev.includes(id)
          ? prev.length > 1
            ? prev.filter((x) => x !== id)
            : prev
          : [...prev, id];
        const nextMode: RecommendationMode = next.length > 1 ? 'family_match' : rankingMode === 'family_match' ? 'best_match' : rankingMode;
        if (nextMode !== rankingMode) setRankingMode(nextMode);
        if (activeMenu) {
          void rerunRanking({ menu: activeMenu, profileIds: next, mode: nextMode });
        }
        return next;
      });
    },
    [activeMenu, rankingMode, rerunRanking],
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const { settings: nextSettings, usage: nextUsage } = await api.settings.update(patch);
      setSettings(nextSettings);
      setUsage(nextUsage);
      applyTheme(nextSettings.theme);
      await cacheSet('settings', nextSettings);
      if (activeMenu && patch.weights) {
        await rerunRanking({ menu: activeMenu });
      }
    },
    [activeMenu, rerunRanking],
  );

  const syncOfflineQueue = useCallback(async (force = false) => {
    if (!navigator.onLine) return;
    const result = await flushMutationQueue({ force });
    setPendingSyncCount(result.remaining);
    if (result.conflicts.length > 0) {
      setSyncConflicts((prev) => [...prev, ...result.conflicts]);
    }
    if (result.synced > 0) {
      showToast(`Synced ${result.synced} offline rating${result.synced > 1 ? 's' : ''}.`);
      await Promise.all([refreshDiary(), refreshProfiles()]);
      if (activeMenu) await rerunRanking({ menu: activeMenu });
    }
  }, [activeMenu, refreshDiary, refreshProfiles, rerunRanking, showToast]);

  const submitMealCreate = useCallback(
    async (payload: CreateMealPayload): Promise<{ offline: boolean; conflict?: SyncConflict }> => {
      const mutationId = payload.mutationId ?? crypto.randomUUID();
      const stableId = payload.id ?? crypto.randomUUID();
      const fullPayload = { ...payload, id: stableId, mutationId };

      if (!navigator.onLine) {
        await enqueueMutation({
          mutationId,
          kind: 'create',
          payload: fullPayload,
          createdAt: new Date().toISOString(),
          attempts: 0,
        });
        await refreshPendingCount();
        showToast('Saved offline — will sync & update taste when back online.');
        return { offline: true };
      }

      try {
        await api.diary.create(fullPayload);
        await Promise.all([refreshDiary(), refreshProfiles()]);
        if (activeMenu) await rerunRanking({ menu: activeMenu });
        return { offline: false };
      } catch (err) {
        if (!(err instanceof ApiError)) {
          await enqueueMutation({
            mutationId,
            kind: 'create',
            payload: fullPayload,
            createdAt: new Date().toISOString(),
            attempts: 0,
          });
          await refreshPendingCount();
          showToast('Connection lost — saved offline for sync.');
          return { offline: true };
        }
        throw err;
      }
    },
    [activeMenu, refreshDiary, refreshPendingCount, refreshProfiles, rerunRanking, showToast],
  );

  const submitMealUpdate = useCallback(
    async (id: string, payload: UpdateMealPayload): Promise<{ offline: boolean; conflict?: boolean }> => {
      const mutationId = payload.mutationId ?? crypto.randomUUID();
      const fullPayload = { ...payload, mutationId };
      if (!navigator.onLine) {
        await enqueueMutation({
          mutationId,
          kind: 'update',
          id,
          payload: fullPayload,
          createdAt: new Date().toISOString(),
          attempts: 0,
        });
        await refreshPendingCount();
        showToast('Edit queued offline — will sync when connected.');
        return { offline: true };
      }
      try {
        await api.diary.update(id, fullPayload);
        await Promise.all([refreshDiary(), refreshProfiles()]);
        if (activeMenu) await rerunRanking({ menu: activeMenu });
        return { offline: false };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setSyncConflicts((prev) => [
            ...prev,
            {
              mutation: {
                mutationId,
                kind: 'update',
                id,
                payload: fullPayload,
                createdAt: new Date().toISOString(),
                attempts: 0,
              },
              serverRevision: Number(err.details?.serverRevision ?? 0),
              serverEntry: err.details?.serverEntry as MealRatingRecord | undefined,
              message: err.message,
            },
          ]);
          await Promise.all([refreshDiary(), refreshProfiles()]);
          showToast('Sync conflict detected — review in Food Diary.');
          return { offline: false, conflict: true };
        }
        if (!(err instanceof ApiError)) {
          await enqueueMutation({
            mutationId,
            kind: 'update',
            id,
            payload: fullPayload,
            createdAt: new Date().toISOString(),
            attempts: 0,
          });
          await refreshPendingCount();
          showToast('Connection lost — edit queued offline for sync.');
          return { offline: true };
        }
        throw err;
      }
    },
    [activeMenu, refreshDiary, refreshPendingCount, refreshProfiles, rerunRanking, showToast],
  );

  const submitMealDelete = useCallback(
    async (id: string, expectedRevision?: number): Promise<{ offline: boolean; conflict?: boolean }> => {
      const mutationId = crypto.randomUUID();
      if (!navigator.onLine) {
        await enqueueMutation({
          mutationId,
          kind: 'delete',
          id,
          expectedRevision,
          createdAt: new Date().toISOString(),
          attempts: 0,
        });
        await refreshPendingCount();
        showToast('Delete queued offline.');
        return { offline: true };
      }
      try {
        await api.diary.remove(id, { mutationId, expectedRevision });
        await Promise.all([refreshDiary(), refreshProfiles()]);
        if (activeMenu) await rerunRanking({ menu: activeMenu });
        return { offline: false };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setSyncConflicts((prev) => [
            ...prev,
            {
              mutation: {
                mutationId,
                kind: 'delete',
                id,
                expectedRevision,
                createdAt: new Date().toISOString(),
                attempts: 0,
              },
              serverRevision: Number(err.details?.serverRevision ?? 0),
              serverEntry: err.details?.serverEntry as MealRatingRecord | undefined,
              message: err.message,
            },
          ]);
          await Promise.all([refreshDiary(), refreshProfiles()]);
          showToast('Delete conflicted with a newer server revision — review in Food Diary.');
          return { offline: false, conflict: true };
        }
        if (!(err instanceof ApiError)) {
          await enqueueMutation({
            mutationId,
            kind: 'delete',
            id,
            expectedRevision,
            createdAt: new Date().toISOString(),
            attempts: 0,
          });
          await refreshPendingCount();
          showToast('Connection lost — delete queued offline.');
          return { offline: true };
        }
        throw err;
      }
    },
    [activeMenu, refreshDiary, refreshPendingCount, refreshProfiles, rerunRanking, showToast],
  );

  const resolveSyncConflict = useCallback(
    async (mutationId: string, strategy: 'keep_server' | 'apply_local') => {
      const conflict = syncConflicts.find((c) => c.mutation.mutationId === mutationId);
      if (!conflict) return;

      if (strategy === 'keep_server') {
        setSyncConflicts((prev) => prev.filter((c) => c.mutation.mutationId !== mutationId));
        await Promise.all([refreshDiary(), refreshProfiles()]);
        if (activeMenu) await rerunRanking({ menu: activeMenu });
        showToast('Kept server version.');
        return;
      }

      const freshMutationId = crypto.randomUUID();
      const targetRev = conflict.serverRevision;
      if (conflict.mutation.kind === 'update') {
        const res = await submitMealUpdate(conflict.mutation.id, {
          ...conflict.mutation.payload,
          expectedRevision: targetRev,
          mutationId: freshMutationId,
        });
        setSyncConflicts((prev) => prev.filter((c) => c.mutation.mutationId !== mutationId));
        if (!res.offline && !res.conflict) {
          showToast('Applied your edit on top of the latest revision.');
        }
      } else if (conflict.mutation.kind === 'delete') {
        const res = await submitMealDelete(conflict.mutation.id, targetRev);
        setSyncConflicts((prev) => prev.filter((c) => c.mutation.mutationId !== mutationId));
        if (!res.offline && !res.conflict) {
          showToast('Deleted meal using the latest revision.');
        }
      } else {
        setSyncConflicts((prev) => prev.filter((c) => c.mutation.mutationId !== mutationId));
      }
    },
    [
      activeMenu,
      refreshDiary,
      refreshProfiles,
      rerunRanking,
      showToast,
      submitMealDelete,
      submitMealUpdate,
      syncConflicts,
    ],
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([
      refreshProfiles(),
      refreshSettings(),
      refreshMenus(),
      refreshRestaurants(),
      refreshDiary(),
      refreshPendingCount(),
    ]);
  }, [refreshDiary, refreshMenus, refreshPendingCount, refreshProfiles, refreshRestaurants, refreshSettings]);

  const signOut = useCallback(async () => {
    cancelActiveResearch();
    await api.auth.logout().catch(() => undefined);
    try {
      localStorage.removeItem('umami_active_menu_id');
    } catch {
      // ignore storage errors
    }
    setUser(null);
    setProfiles([]);
    setSelectedProfileIds([]);
    setMenuPhotos(new Map());
    setBranchPhotos(new Map());
    setActiveMenu(null);
    setActiveRestaurant(null);
    setActiveResearch(null);
    setActivePlacePhotos([]);
    setRecommendation(null);
    setDiaryEntries([]);
    setRecentMenus([]);
    setSavedRestaurants([]);
  }, [cancelActiveResearch]);

  const restoredMenuRef = useRef(false);
  useEffect(() => {
    if (!user) {
      restoredMenuRef.current = false;
      return;
    }
    if (restoredMenuRef.current || activeMenu) return;
    restoredMenuRef.current = true;
    try {
      const savedId = localStorage.getItem('umami_active_menu_id');
      if (savedId) {
        void loadMenuById(savedId);
      }
    } catch {
      // ignore storage errors
    }
  }, [activeMenu, loadMenuById, user]);

  useEffect(() => {
    applyTheme(readStoredTheme());
    void (async () => {
      try {
        const { user: current } = await api.auth.me();
        setUser(current);
        if (current) {
          await refreshAll();
        }
      } catch {
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    })();
  }, [refreshAll]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncOfflineQueue();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [syncOfflineQueue]);

  useEffect(() => {
    document.documentElement.lang = 'en';
  }, []);

  const t = getTranslations('en');

  return (
    <AppContext.Provider
      value={{
        authLoading,
        user,
        profiles,
        selectedProfileIds,
        settings,
        usage,
        providers,
        t,
        activeTab,
        setActiveTab,
        isOnline,
        pendingSyncCount,
        syncConflicts,
        dismissConflict: (mutationId) =>
          setSyncConflicts((prev) => prev.filter((c) => c.mutation.mutationId !== mutationId)),
        resolveSyncConflict,
        toast,
        showToast,
        recentMenus,
        savedRestaurants,
        activeMenu,
        activeRestaurant,
        branchPhotos,
        activeResearch,
        activePlacePhotos,
        researchLoading,
        researchError,
        rankingMode,
        recommendation,
        rankingLoading,
        diaryEntries,
        setUser,
        refreshAll,
        refreshProfiles,
        refreshSettings,
        refreshDiary,
        refreshMenus,
        refreshRestaurants,
        setSelectedProfileIds,
        toggleProfileSelection,
        updateSettings,
        menuPhotos,
        setActiveMenuBundle,
        loadMenuById,
        deleteMenuById,
        linkRestaurantToActiveMenu,
        runParallelResearch,
        cancelActiveResearch,
        setRankingMode: (mode) => {
          setRankingMode(mode);
          if (activeMenu) void rerunRanking({ menu: activeMenu, mode });
        },
        rerunRanking,
        submitMealCreate,
        submitMealUpdate,
        submitMealDelete,
        syncOfflineQueue,
        signOut,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
