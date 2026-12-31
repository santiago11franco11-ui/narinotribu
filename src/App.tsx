import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AndeanCanvas } from './components/AndeanCanvas';
import { BrandWordmark } from './components/BrandWordmark';
import { Navbar } from './components/Navbar';
import { SoundDock } from './components/SoundDock';
import { SupportDrawer } from './components/SupportDrawer';
import { FirstTripWelcomeModal } from './components/FirstTripWelcomeModal';
import { CustomCursorEffects } from './components/duendes/CustomCursorEffects';
import { HomePage } from './pages/HomePage';

const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const CompleteProfileModal = lazy(() =>
  import('./components/CompleteProfileModal').then((m) => ({ default: m.CompleteProfileModal }))
);
const ExpeditionModal = lazy(() =>
  import('./components/ExpeditionModal').then((m) => ({ default: m.ExpeditionModal }))
);

const ExpedicionesPage = lazy(() =>
  import('./pages/ExpedicionesPage').then((m) => ({ default: m.ExpedicionesPage }))
);
const TiendaPage = lazy(() =>
  import('./pages/TiendaPage').then((m) => ({ default: m.TiendaPage }))
);
const GuiasPage = lazy(() =>
  import('./pages/GuiasPage').then((m) => ({ default: m.GuiasPage }))
);
const ComunidadPage = lazy(() =>
  import('./pages/ComunidadPage').then((m) => ({ default: m.ComunidadPage }))
);
const TerritorioPage = lazy(() =>
  import('./pages/TerritorioPage').then((m) => ({ default: m.TerritorioPage }))
);
const AccesoPage = lazy(() =>
  import('./pages/AccesoPage').then((m) => ({ default: m.AccesoPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);
import { SEED_REVIEWS, SEED_SITE_CONFIG } from './data/seedData';
import { auth, onFirebaseAuthChange, signInWithGooglePopup, signOutFirebase } from './firebase';
import { hasSessionToken, tribuApi } from './utils/api';
import { isStaticCloudMode } from './utils/cloudFallback';
import {
  canWriteToCloud,
  loadCloudSiteState,
  loadOperationalCloudState,
  loadUserProfileFromCloud,
  saveAllSiteStateToCloud,
  saveReservationToCloud,
  saveSiteConfigToCloud,
  saveUserProfileToCloud,
  syncAdminsRegistryToCloud,
  syncExpeditionsToCloud,
  syncGuidesToCloud,
  syncOperationalStateToCloud,
  syncPostsToCloud,
  syncProductsToCloud,
  syncReviewsToCloud,
  useResolvedMediaUrl,
  type CloudSyncStatus,
} from './utils/cloudStore';
import {
  CLOUD_COLLECTION_SECTIONS,
  getCloudSectionsToHydrate,
  mergeCloudWithLocalState,
  mergeOrderPair,
  mergeRecordsPreservingNonDeleted,
  mergeReservationPair,
  type CloudSiteStateSnapshot,
  type SectionTimestamps,
} from './utils/cloudSyncHelpers';
import { ROUTE_ANALYTICS_TITLES, startTrackedSession } from './utils/analyticsTracker';
import { soundEngine } from './utils/soundEngine';
import {
  calculateCartTotals,
  containsForbiddenBrandPhrase,
  FORBIDDEN_BRAND_PHRASE_MESSAGE,
  normalizeFirstTripDiscountPercent,
  shouldApplyPreFirstTripBonusMarkup,
  shouldRequireProfileConsent,
  stripForbiddenBrandPhrase,
} from './utils/tribuLogic';
import type {
  CartItem,
  CommunityPost,
  Expedition,
  Guide,
  MemberUser,
  Order,
  Product,
  Reservation,
  RoutePath,
  SiteConfig,
  UserReview,
} from './types/tribu';

const VALID_PATHS: RoutePath[] = [
  '/',
  '/expediciones',
  '/tienda',
  '/guias',
  '/comunidad',
  '/territorio',
  '/acceso',
  '/admin',
];

function readPathFromLocation(): RoutePath {
  const raw = window.location.pathname as RoutePath;
  return VALID_PATHS.includes(raw) ? raw : '/';
}

const CART_STORAGE_KEY = 'narino_tribu_cart_v1';
const LOCAL_RES_KEY = 'narino_tribu_reservations_v1';
const PUBLIC_CACHE_KEY = 'narino_tribu_public_cache_v1';
const SYNC_BROADCAST_KEY = 'narino_tribu_sync_v1';
const VISIBILITY_SYNC_THROTTLE_MS = 60_000;

interface PublicSiteSnapshot {
  expeditions: Expedition[];
  products: Product[];
  guides: Guide[];
  posts: CommunityPost[];
  reviews: UserReview[];
  siteConfig: SiteConfig;
  contentUpdatedAt?: Record<string, string>;
}

declare global {
  interface Window {
    __TRIBU_INITIAL_STATE__?: Partial<PublicSiteSnapshot>;
  }
}

const NEUTRAL_INITIAL_SITE_CONFIG: SiteConfig = {
  ...SEED_SITE_CONFIG,
  logoUrl: '',
  backgroundMediaUrl: '',
  audioTracks: [],
};

function sanitizeInitialSnapshot(raw: unknown): PublicSiteSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PublicSiteSnapshot>;
  if (
    !Array.isArray(obj.expeditions) ||
    !Array.isArray(obj.products) ||
    !Array.isArray(obj.guides) ||
    !Array.isArray(obj.posts)
  ) {
    return null;
  }
  return {
    expeditions: obj.expeditions,
    products: obj.products,
    guides: obj.guides,
    posts: obj.posts,
    reviews: Array.isArray(obj.reviews) ? obj.reviews : [],
    siteConfig:
      obj.siteConfig && typeof obj.siteConfig === 'object'
        ? { ...NEUTRAL_INITIAL_SITE_CONFIG, ...obj.siteConfig }
        : NEUTRAL_INITIAL_SITE_CONFIG,
    contentUpdatedAt: obj.contentUpdatedAt,
  };
}

function readInitialPublicState(): { snapshot: PublicSiteSnapshot; hasRealData: boolean } {
  if (typeof window !== 'undefined') {
    const ssrState = sanitizeInitialSnapshot(window.__TRIBU_INITIAL_STATE__);
    if (ssrState) {
      return { snapshot: ssrState, hasRealData: true };
    }
    try {
      const cached = localStorage.getItem(PUBLIC_CACHE_KEY);
      if (cached) {
        const parsed = sanitizeInitialSnapshot(JSON.parse(cached));
        if (parsed) {
          return { snapshot: parsed, hasRealData: true };
        }
      }
    } catch {
      // Ignore corrupt cache or storage errors
    }
  }
  return {
    snapshot: {
      expeditions: [],
      products: [],
      guides: [],
      posts: [],
      reviews: [],
      siteConfig: NEUTRAL_INITIAL_SITE_CONFIG,
    },
    hasRealData: false,
  };
}

function writePublicStateCache(snapshot: PublicSiteSnapshot) {
  try {
    localStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function broadcastContentSync() {
  try {
    localStorage.setItem(SYNC_BROADCAST_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export default function App() {
  const [initialBoot] = useState(() => readInitialPublicState());
  const publicDataLoadedRef = useRef<boolean>(initialBoot.hasRealData);
  const [currentPath, setCurrentPath] = useState<RoutePath>(() => readPathFromLocation());
  const [expeditions, setExpeditions] = useState<Expedition[]>(initialBoot.snapshot.expeditions);
  const [products, setProducts] = useState<Product[]>(initialBoot.snapshot.products);
  const [guides, setGuides] = useState<Guide[]>(initialBoot.snapshot.guides);
  const [posts, setPosts] = useState<CommunityPost[]>(initialBoot.snapshot.posts);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(initialBoot.snapshot.siteConfig);
  const [reviews, setReviews] = useState<UserReview[]>(initialBoot.snapshot.reviews);
  const [user, setUser] = useState<MemberUser | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_RES_KEY);
      const parsed = saved ? (JSON.parse(saved) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as Reservation[]) : [];
    } catch {
      return [];
    }
  });
  const [orders, setOrders] = useState<Order[]>([]);

  // Interactive overlays & audio state
  const [selectedExpedition, setSelectedExpedition] = useState<Expedition | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [welcomeBonus, setWelcomeBonus] = useState<{ percent: number; fullName: string } | null>(
    null
  );
  const [cartOpen, setCartOpen] = useState(false);
  const [manualProfileModalOpen, setManualProfileModalOpen] = useState(false);
  const [soundPlaying, setSoundPlaying] = useState(false);
  const [soundVolume, setSoundVolume] = useState(() => soundEngine.getVolume());
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      const parsed = saved ? (JSON.parse(saved) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>({
    state: 'idle',
    lastSavedAt: null,
    errorMessage: null,
  });
  const [cloudCanWrite, setCloudCanWrite] = useState<boolean>(() => canWriteToCloud());

  const lastSyncRef = useRef<number>(0);
  const bootstrapInFlightRef = useRef<Promise<void> | null>(null);
  const hydratedServerFromCloudRef = useRef(false);
  const hydratedOperationalFromCloudRef = useRef(false);
  const lastCloudSnapshotRef = useRef<CloudSiteStateSnapshot | null>(null);
  const lastLocalTimestampsRef = useRef<SectionTimestamps | undefined>(undefined);
  const currentPathRef = useRef<RoutePath>(currentPath);
  const cloudSyncStateRef = useRef(cloudSyncStatus.state);
  const userRef = useRef<MemberUser | null>(user);

  useEffect(() => {
    currentPathRef.current = currentPath;
  }, [currentPath]);

  useEffect(() => {
    cloudSyncStateRef.current = cloudSyncStatus.state;
  }, [cloudSyncStatus.state]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const [forbiddenBrandNotice, setForbiddenBrandNotice] = useState<string | null>(null);
  const forbiddenNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const showNotice = () => {
      setForbiddenBrandNotice(FORBIDDEN_BRAND_PHRASE_MESSAGE);
      if (forbiddenNoticeTimerRef.current !== null) {
        window.clearTimeout(forbiddenNoticeTimerRef.current);
      }
      forbiddenNoticeTimerRef.current = window.setTimeout(() => {
        setForbiddenBrandNotice(null);
        forbiddenNoticeTimerRef.current = null;
      }, 3500);
    };

    const handleGlobalInput = (event: Event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        if (target.type === 'password' || target.type === 'file' || target.type === 'hidden') return;
        const currentValue = target.value;
        if (!containsForbiddenBrandPhrase(currentValue)) return;
        const cleaned = stripForbiddenBrandPhrase(currentValue);
        const proto =
          target instanceof HTMLTextAreaElement
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype;
        const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(target, cleaned);
        } else {
          target.value = cleaned;
        }
        target.dispatchEvent(new Event('input', { bubbles: true }));
        showNotice();
      } else if (target instanceof HTMLElement && target.isContentEditable) {
        const currentText = target.innerText || target.textContent || '';
        if (!containsForbiddenBrandPhrase(currentText)) return;
        target.textContent = stripForbiddenBrandPhrase(currentText);
        showNotice();
      }
    };

    document.addEventListener('input', handleGlobalInput, true);
    return () => {
      document.removeEventListener('input', handleGlobalInput, true);
      if (forbiddenNoticeTimerRef.current !== null) {
        window.clearTimeout(forbiddenNoticeTimerRef.current);
      }
    };
  }, []);

  const resolvedBrandLogoUrl = useResolvedMediaUrl(siteConfig.logoUrl);

  useEffect(() => {
    const DEFAULT_FAVICON_SVG =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23181F1C' stroke='%23D99B26' stroke-opacity='0.6'/%3E%3Cpath d='M6 22L14 10L19 18L22 14L26 22H6Z' fill='%23D99B26'/%3E%3Ccircle cx='22.5' cy='9.5' r='2.2' fill='%233E9E6E'/%3E%3C/svg%3E";

    const inferIconType = (href: string): string | null => {
      if (href.startsWith('data:image/svg+xml')) return 'image/svg+xml';
      if (href.startsWith('data:image/png')) return 'image/png';
      if (href.startsWith('data:image/webp')) return 'image/webp';
      if (href.startsWith('data:image/jpeg') || href.startsWith('data:image/jpg')) return 'image/jpeg';
      const cleanPath = href.split('?')[0].split('#')[0].toLowerCase();
      if (cleanPath.endsWith('.svg')) return 'image/svg+xml';
      if (cleanPath.endsWith('.png')) return 'image/png';
      if (cleanPath.endsWith('.webp')) return 'image/webp';
      if (cleanPath.endsWith('.jpg') || cleanPath.endsWith('.jpeg')) return 'image/jpeg';
      if (cleanPath.endsWith('.ico')) return 'image/x-icon';
      return null;
    };

    const withVersionParam = (href: string): string => {
      if (!href || href.startsWith('data:') || href.startsWith('blob:')) return href;
      const version = encodeURIComponent(String(siteConfig.logoUrl || '1').slice(-18));
      return `${href}${href.includes('?') ? '&' : '?'}v=${version}`;
    };

    const applyFavicon = (href: string, explicitType?: string | null) => {
      const finalHref = withVersionParam(href);
      const mimeType = explicitType ?? inferIconType(href);
      const existing = document.head.querySelectorAll(
        'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
      );
      existing.forEach((node) => node.remove());

      const rels = ['icon', 'shortcut icon', 'apple-touch-icon'];
      for (const rel of rels) {
        const link = document.createElement('link');
        link.rel = rel;
        link.href = finalHref;
        if (mimeType) link.type = mimeType;
        if (rel !== 'apple-touch-icon') link.setAttribute('sizes', 'any');
        document.head.appendChild(link);
      }
    };

    if (!resolvedBrandLogoUrl) {
      applyFavicon(DEFAULT_FAVICON_SVG, 'image/svg+xml');
      return;
    }

    let cancelled = false;
    const probe = new Image();
    if (/^https?:\/\//i.test(resolvedBrandLogoUrl) && !resolvedBrandLogoUrl.startsWith(window.location.origin)) {
      probe.crossOrigin = 'anonymous';
    }
    probe.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const nw = probe.naturalWidth || 64;
          const nh = probe.naturalHeight || 64;
          const scale = Math.min(64 / nw, 64 / nh);
          const drawW = nw * scale;
          const drawH = nh * scale;
          ctx.clearRect(0, 0, 64, 64);
          ctx.drawImage(probe, (64 - drawW) / 2, (64 - drawH) / 2, drawW, drawH);
          const pngDataUrl = canvas.toDataURL('image/png');
          if (pngDataUrl.startsWith('data:image/png')) {
            applyFavicon(pngDataUrl, 'image/png');
            return;
          }
        }
      } catch {
        // Canvas tainted by CORS: fall through to direct URL
      }
      applyFavicon(resolvedBrandLogoUrl);
    };
    probe.onerror = () => {
      if (!cancelled) applyFavicon('/favicon.png', null);
    };
    probe.src = resolvedBrandLogoUrl;

    return () => {
      cancelled = true;
    };
  }, [resolvedBrandLogoUrl, siteConfig.logoUrl]);

  const hydrateServerFromCloudIfNeeded = useCallback(async (isAdminUser: boolean) => {
    if (!isAdminUser || hydratedOperationalFromCloudRef.current) return;
    const cloudSnap = lastCloudSnapshotRef.current;
    const newerCloudSections = cloudSnap?.hasCloudData
      ? getCloudSectionsToHydrate(lastLocalTimestampsRef.current, cloudSnap)
      : {};

    const opCloud = canWriteToCloud()
      ? await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }).catch(
          () => null
        )
      : null;

    const hasOperationalData = Boolean(
      opCloud &&
        (opCloud.hasData ||
          Boolean(opCloud.adminRegistry) ||
          Object.values(opCloud.deletedRecordIds || {}).some(
            (arr) => Array.isArray(arr) && arr.length > 0
          ))
    );

    if (Object.keys(newerCloudSections).length === 0 && !hasOperationalData) {
      if (cloudSnap?.hasCloudData || canWriteToCloud()) {
        hydratedServerFromCloudRef.current = true;
        hydratedOperationalFromCloudRef.current = true;
      }
      return;
    }

    hydratedServerFromCloudRef.current = true;
    hydratedOperationalFromCloudRef.current = true;
    try {
      const synced = await tribuApi.adminSyncFromCloud({
        ...newerCloudSections,
        cloudTimestamps: cloudSnap?.updatedAtBySection,
        ...(opCloud
          ? {
              reservations: opCloud.reservations,
              orders: opCloud.orders,
              inquiries: opCloud.inquiries,
              guestConsents: opCloud.guestConsents,
              users: opCloud.users,
              eventWhatsappDispatches: opCloud.eventWhatsappDispatches,
              deletedRecordIds: opCloud.deletedRecordIds,
              adminRegistry: opCloud.adminRegistry ?? undefined,
            }
          : {}),
      });
      if (synced?.ok) {
        if (Array.isArray(synced.expeditions)) setExpeditions(synced.expeditions);
        if (Array.isArray(synced.guides)) setGuides(synced.guides);
        if (Array.isArray(synced.products)) setProducts(synced.products);
        if (Array.isArray(synced.posts)) setPosts(synced.posts);
        if (Array.isArray(synced.reviews)) setReviews(synced.reviews);
        if (synced.siteConfig) setSiteConfig(synced.siteConfig);
      }
    } catch {
      hydratedServerFromCloudRef.current = false;
      hydratedOperationalFromCloudRef.current = false;
    }
  }, []);

  const runCloudAutoSave = useCallback(async (task: () => Promise<void>) => {
    if (!canWriteToCloud()) {
      setCloudSyncStatus((prev) => ({
        state: 'needs_google',
        lastSavedAt: prev.lastSavedAt,
        errorMessage: null,
      }));
      return;
    }
    setCloudSyncStatus((prev) => ({
      state: 'saving',
      lastSavedAt: prev.lastSavedAt,
      errorMessage: null,
    }));
    try {
      await task();
      setCloudSyncStatus({
        state: 'saved',
        lastSavedAt: new Date().toISOString(),
        errorMessage: null,
      });
    } catch (err) {
      setCloudSyncStatus((prev) => ({
        state: 'error',
        lastSavedAt: prev.lastSavedAt,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar en la nube. Intenta con "Guardar todo en la nube".',
      }));
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    if (bootstrapInFlightRef.current) {
      return bootstrapInFlightRef.current;
    }
    const task = (async () => {
      try {
        const [localRes, cloudRes] = await Promise.all([
          tribuApi.bootstrap().catch(() => null),
          isStaticCloudMode() ? Promise.resolve(null) : loadCloudSiteState().catch(() => null),
        ]);
        lastSyncRef.current = Date.now();

        const hasValidLocalPayload = Boolean(
          localRes &&
            Array.isArray(localRes.expeditions) &&
            Array.isArray(localRes.products) &&
            Array.isArray(localRes.guides) &&
            Array.isArray(localRes.posts)
        );

        lastCloudSnapshotRef.current = cloudRes;
        lastLocalTimestampsRef.current = localRes?.contentUpdatedAt;

        if (hasValidLocalPayload && localRes) {
          const merged = cloudRes
            ? mergeCloudWithLocalState(
                {
                  siteConfig: localRes.siteConfig || NEUTRAL_INITIAL_SITE_CONFIG,
                  expeditions: localRes.expeditions,
                  guides: localRes.guides,
                  products: localRes.products,
                  posts: localRes.posts,
                  reviews: Array.isArray(localRes.reviews) ? localRes.reviews : SEED_REVIEWS,
                  updatedAtBySection: localRes.contentUpdatedAt,
                },
                cloudRes
              )
            : {
                siteConfig: localRes.siteConfig || NEUTRAL_INITIAL_SITE_CONFIG,
                expeditions: localRes.expeditions,
                guides: localRes.guides,
                products: localRes.products,
                posts: localRes.posts,
                reviews: Array.isArray(localRes.reviews) ? localRes.reviews : SEED_REVIEWS,
                updatedAtBySection: localRes.contentUpdatedAt,
              };

          publicDataLoadedRef.current = true;
          if (Array.isArray(merged.expeditions)) setExpeditions(merged.expeditions);
          if (Array.isArray(merged.products)) setProducts(merged.products);
          if (Array.isArray(merged.guides)) setGuides(merged.guides);
          if (Array.isArray(merged.posts)) setPosts(merged.posts);
          if (merged.siteConfig) setSiteConfig(merged.siteConfig);
          if (Array.isArray(merged.reviews)) setReviews(merged.reviews);
          setUser(localRes.user ?? null);
          if (localRes.user) {
            let nextUserReservations = Array.isArray(localRes.userReservations)
              ? localRes.userReservations
              : [];
            let nextUserOrders = Array.isArray(localRes.userOrders)
              ? localRes.userOrders
              : [];

            if (canWriteToCloud() && auth.currentUser?.uid) {
              const opUserCloud = await loadOperationalCloudState({
                isAdmin: localRes.user.role === 'admin',
                uid: auth.currentUser.uid,
              }).catch(() => null);
              if (opUserCloud?.hasData) {
                const emailLower = localRes.user.email.toLowerCase();
                const cloudMineRes = (opUserCloud.reservations || []).filter(
                  (r) =>
                    r.userId === localRes.user?.id ||
                    r.email.toLowerCase() === emailLower ||
                    (r.bookedByEmail && r.bookedByEmail.toLowerCase() === emailLower)
                );
                const deletedResIds = opUserCloud.deletedRecordIds.reservations || [];
                if (cloudMineRes.length > 0 || deletedResIds.length > 0) {
                  nextUserReservations = mergeRecordsPreservingNonDeleted({
                    local: nextUserReservations,
                    cloud: cloudMineRes,
                    deletedIds: deletedResIds,
                    mergeExisting: mergeReservationPair,
                  });
                }
                const cloudMineOrd = (opUserCloud.orders || []).filter(
                  (o) =>
                    o.userId === localRes.user?.id ||
                    o.email.toLowerCase() === emailLower
                );
                const deletedOrdIds = opUserCloud.deletedRecordIds.orders || [];
                if (cloudMineOrd.length > 0 || deletedOrdIds.length > 0) {
                  nextUserOrders = mergeRecordsPreservingNonDeleted({
                    local: nextUserOrders,
                    cloud: cloudMineOrd,
                    deletedIds: deletedOrdIds,
                    mergeExisting: mergeOrderPair,
                  });
                }
              }
            }

            setReservations(nextUserReservations);
            setOrders(nextUserOrders);
            try {
              localStorage.setItem(LOCAL_RES_KEY, JSON.stringify(nextUserReservations));
            } catch {
              // ignore
            }
          } else {
            setReservations([]);
            setOrders([]);
            try {
              localStorage.removeItem(LOCAL_RES_KEY);
            } catch {
              // ignore
            }
          }

          if (
            localRes.user?.role === 'admin' &&
            (localRes.user.adminRole === 'principal' ||
              localRes.user.adminRole === 'sub_principal')
          ) {
            void hydrateServerFromCloudIfNeeded(true);
          }
        } else if (cloudRes?.hasCloudData) {
          publicDataLoadedRef.current = true;
          if (Array.isArray(cloudRes.expeditions)) {
            setExpeditions(cloudRes.expeditions);
          }
          if (Array.isArray(cloudRes.products)) {
            setProducts(cloudRes.products);
          }
          if (Array.isArray(cloudRes.guides)) {
            setGuides(cloudRes.guides);
          }
          if (Array.isArray(cloudRes.posts)) {
            setPosts(cloudRes.posts);
          }
          if (cloudRes.siteConfig) {
            setSiteConfig((prev) => ({
              ...prev,
              ...cloudRes.siteConfig,
              about: cloudRes.siteConfig?.about
                ? { ...prev.about, ...cloudRes.siteConfig.about }
                : prev.about,
              territory: cloudRes.siteConfig?.territory
                ? { ...prev.territory, ...cloudRes.siteConfig.territory }
                : prev.territory,
            }));
          }
          if (Array.isArray(cloudRes.reviews)) {
            setReviews(cloudRes.reviews);
          }
        }
      } catch {
        // Fallback smoothly to current/local seed data if offline
      } finally {
        bootstrapInFlightRef.current = null;
      }
    })();
    bootstrapInFlightRef.current = task;
    return task;
  }, [hydrateServerFromCloudIfNeeded]);

  // Load persisted data from Express backend & stay synced across desktop/mobile tabs
  useEffect(() => {
    void refreshBootstrap();

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      // Never reload stale state over an active admin editing session or failed/in-flight cloud sync
      if (currentPathRef.current === '/admin') return;
      if (
        cloudSyncStateRef.current === 'saving' ||
        cloudSyncStateRef.current === 'error' ||
        cloudSyncStateRef.current === 'needs_google'
      ) {
        return;
      }
      if (Date.now() - lastSyncRef.current < VISIBILITY_SYNC_THROTTLE_MS) return;
      void refreshBootstrap();
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === SYNC_BROADCAST_KEY && currentPathRef.current !== '/admin') {
        void refreshBootstrap();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [refreshBootstrap]);

  // Re-hydrate backend Bearer session and consent profile from active Firebase Auth user after iframe reloads
  useEffect(() => {
    let active = true;
    const unsubscribe = onFirebaseAuthChange((fbUser) => {
      if (!active) return;
      const verified = Boolean(fbUser && fbUser.uid && fbUser.emailVerified);
      setCloudCanWrite(verified);
      if (!fbUser) return;

      void (async () => {
        try {
          const [idToken, cloudProfile] = await Promise.all([
            fbUser.getIdToken(),
            verified ? loadUserProfileFromCloud(fbUser.uid).catch(() => null) : Promise.resolve(null),
          ]);
          if (!active) return;

          if (!hasSessionToken()) {
            const res = await tribuApi.loginWithGoogle(idToken, cloudProfile);
            if (!active) return;
            setUser(res.user);
            setReservations(res.userReservations);
            setOrders(res.userOrders);
            if (
              verified &&
              res.user.profileCompleted &&
              (!cloudProfile?.profileCompleted || !cloudProfile?.consentSignatureDataUrl)
            ) {
              void saveUserProfileToCloud({ ...res.user, firebaseUid: fbUser.uid });
            }
            if (
              res.user.role === 'admin' &&
              (res.user.adminRole === 'principal' ||
                res.user.adminRole === 'sub_principal')
            ) {
              void hydrateServerFromCloudIfNeeded(true);
            }
          } else if (verified) {
            const currentUser = userRef.current;
            if (cloudProfile && cloudProfile.profileCompleted) {
              if (!currentUser?.profileCompleted || !currentUser?.consentSignatureDataUrl) {
                const hyd = await tribuApi
                  .hydrateProfileFromCloud(idToken, cloudProfile)
                  .catch(() => null);
                if (active && hyd?.user) {
                  setUser(hyd.user);
                }
              }
            } else if (currentUser?.profileCompleted) {
              void saveUserProfileToCloud({ ...currentUser, firebaseUid: fbUser.uid });
            }
          }
        } catch {
          // Non-blocking: user can still sign in manually
        }
      })();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [hydrateServerFromCloudIfNeeded]);

  // Persist latest live public snapshot locally so subsequent reloads paint instantaneously with zero flash
  useEffect(() => {
    if (!publicDataLoadedRef.current) return;
    writePublicStateCache({
      expeditions,
      products,
      guides,
      posts,
      reviews,
      siteConfig,
    });
  }, [expeditions, products, guides, posts, reviews, siteConfig]);

  // Sync cart to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  // Browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(readPathFromLocation());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Track real page visits & foreground dwell time (excludes /admin)
  useEffect(() => {
    if (currentPath === '/admin') return;
    return startTrackedSession(
      'page',
      currentPath,
      ROUTE_ANALYTICS_TITLES[currentPath] || currentPath
    );
  }, [currentPath]);

  // Track real expedition views & dwell time when a visitor inspects an event
  useEffect(() => {
    if (!selectedExpedition) return;
    return startTrackedSession('expedition', selectedExpedition.id, selectedExpedition.title);
  }, [selectedExpedition?.id]);

  // Subscribe to soundEngine state & sync uploaded audio tracks
  useEffect(() => {
    const unsubscribe = soundEngine.subscribe((state) => {
      setSoundPlaying(state.playing);
      setSoundVolume(state.volume);
      setCurrentTrackIndex(state.currentTrackIndex);
    });
    return () => {
      unsubscribe();
      soundEngine.stop();
    };
  }, []);

  useEffect(() => {
    soundEngine.setTracks(siteConfig.audioTracks || []);
  }, [siteConfig.audioTracks]);

  const navigate = (path: RoutePath) => {
    if (path !== currentPath) {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
      if (path === '/acceso') {
        void refreshBootstrap();
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleSound = async () => {
    const active = await soundEngine.toggle();
    setSoundPlaying(active);
  };

  const handleNextTrack = async () => {
    await soundEngine.nextTrack();
  };

  const handlePrevTrack = async () => {
    await soundEngine.prevTrack();
  };

  const handleVolumeChange = (val: number) => {
    setSoundVolume(val);
    soundEngine.setVolume(val);
  };

  const handleAddToCart = (product: Product, variant: string) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variant === variant);
      if (idx >= 0) {
        const next = [...prev];
        const existing = next[idx];
        next[idx] = {
          ...existing,
          quantity: Math.min(product.stock, existing.quantity + 1),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          variant,
          priceCOP: product.priceCOP,
          quantity: 1,
          imageUrl: product.imageUrl,
          maxStock: product.stock,
        },
      ];
    });
  };

  const handleUpdateQty = (productId: string, variant: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId || item.variant !== variant) return item;
          const nextQty = Math.min(item.maxStock, item.quantity + delta);
          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (productId: string, variant: string) => {
    setCart((prev) => prev.filter((item) => !(item.productId === productId && item.variant === variant)));
  };

  const handleOrderConfirmed = (order: Order, updatedProducts?: Product[]) => {
    if (Array.isArray(updatedProducts) && updatedProducts.length > 0) {
      setProducts(updatedProducts);
    } else {
      setProducts((prev) =>
        prev.map((prod) => {
          const orderedQty = order.items
            .filter((it) => it.productId === prod.id)
            .reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
          return orderedQty > 0
            ? { ...prod, stock: Math.max(0, (Number(prod.stock) || 0) - orderedQty) }
            : prod;
        })
      );
    }
    setOrders((prev) => [order, ...prev]);
    setCart([]);
  };

  const handleReservationCreated = (reservation: Reservation, updatedExp: Expedition) => {
    setExpeditions((prev) => prev.map((e) => (e.id === updatedExp.id ? updatedExp : e)));
    setReservations((prev) => {
      const next = [reservation, ...prev.filter((r) => r.id !== reservation.id)];
      try {
        localStorage.setItem(LOCAL_RES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleReservationCancelled = (
    updatedRes: Reservation,
    updatedExp?: Expedition | null
  ) => {
    if (updatedExp) {
      setExpeditions((prev) => prev.map((e) => (e.id === updatedExp.id ? updatedExp : e)));
    }
    if (canWriteToCloud()) {
      void saveReservationToCloud(updatedRes);
    }
    setReservations((prev) => {
      const next = prev.map((r) => (r.id === updatedRes.id ? updatedRes : r));
      try {
        localStorage.setItem(LOCAL_RES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleReservationChanged = (
    updatedRes: Reservation,
    updatedExpeditions: Expedition[]
  ) => {
    setExpeditions(updatedExpeditions);
    if (canWriteToCloud()) {
      void saveReservationToCloud(updatedRes);
    }
    setReservations((prev) => {
      const next = prev.map((r) => (r.id === updatedRes.id ? updatedRes : r));
      try {
        localStorage.setItem(LOCAL_RES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleAuthSuccess = (
    member: MemberUser,
    memberReservations: Reservation[] = [],
    memberOrders: Order[] = [],
    authMeta?: { isNewRegistration?: boolean; welcomeFirstTripDiscountPercent?: number }
  ) => {
    setUser(member);
    setReservations(memberReservations);
    setOrders(memberOrders);
    const bonusPct =
      authMeta?.isNewRegistration
        ? Number(
            authMeta.welcomeFirstTripDiscountPercent ??
              normalizeFirstTripDiscountPercent(siteConfig.firstTripDiscountPercent)
          ) || 0
        : 0;
    if (authMeta?.isNewRegistration && bonusPct > 0) {
      setWelcomeBonus({ percent: bonusPct, fullName: member.fullName });
    }
    if (
      member.role === 'admin' &&
      (member.adminRole === 'principal' || member.adminRole === 'sub_principal')
    ) {
      void hydrateServerFromCloudIfNeeded(true);
    }
  };

  const handleLogout = async () => {
    await tribuApi.logout().catch(() => {});
    await signOutFirebase().catch(() => {});
    setUser(null);
    setManualProfileModalOpen(false);
    setReservations([]);
    setOrders([]);
  };

  const handleSaveAllToCloud = useCallback(async (): Promise<boolean> => {
    setCloudSyncStatus((prev) => ({
      state: 'saving',
      lastSavedAt: prev.lastSavedAt,
      errorMessage: null,
    }));
    try {
      if (!canWriteToCloud()) {
        const googleAuth = await signInWithGooglePopup();
        try {
          const cloudProfile = await loadUserProfileFromCloud(googleAuth.uid).catch(() => null);
          const loginRes = await tribuApi.loginWithGoogle(googleAuth.idToken, cloudProfile);
          setUser(loginRes.user);
          setReservations(loginRes.userReservations);
          setOrders(loginRes.userOrders);
          if (
            loginRes.user.profileCompleted &&
            (!cloudProfile?.profileCompleted || !cloudProfile?.consentSignatureDataUrl) &&
            canWriteToCloud()
          ) {
            void saveUserProfileToCloud({ ...loginRes.user, firebaseUid: googleAuth.uid });
          }
        } catch {
          // Even if Express session is already active via password, Firebase Auth is now ready
        }
      }
      const overviewData = await tribuApi.adminOverview().catch(() => null);
      if (
        overviewData?.adminAccounts &&
        overviewData.currentAdminRole === 'principal'
      ) {
        await syncAdminsRegistryToCloud(overviewData.adminAccounts, { mode: 'merge' });
      }
      await Promise.all([
        saveAllSiteStateToCloud({
          siteConfig,
          expeditions,
          guides,
          products,
          posts,
          reviews,
        }),
        overviewData ? syncOperationalStateToCloud(overviewData) : Promise.resolve(),
      ]);
      broadcastContentSync();
      setCloudSyncStatus({
        state: 'saved',
        lastSavedAt: new Date().toISOString(),
        errorMessage: null,
      });
      return true;
    } catch (err) {
      setCloudSyncStatus((prev) => ({
        state: 'error',
        lastSavedAt: prev.lastSavedAt,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'No se pudo completar el guardado en la nube. Verifica tu sesión de Google.',
      }));
      return false;
    }
  }, [siteConfig, expeditions, guides, products, posts, reviews]);

  const { itemCount } = calculateCartTotals(cart);

  const audioTracks = siteConfig.audioTracks || [];
  const activeTrack = audioTracks.length > 0 ? audioTracks[currentTrackIndex % audioTracks.length] : null;
  const activeSelectedExpedition = selectedExpedition
    ? expeditions.find((e) => e.id === selectedExpedition.id) ?? selectedExpedition
    : null;
  const applyPreFirstTripMarkup = shouldApplyPreFirstTripBonusMarkup(
    user,
    reservations,
    siteConfig.firstTripDiscountPercent
  );
  const mandatoryConsentOpen = currentPath !== '/admin' && shouldRequireProfileConsent(user);
  const profileModalOpen = mandatoryConsentOpen || manualProfileModalOpen;

  return (
    <div className="min-h-screen flex flex-col relative isolate overflow-x-clip text-[#F3EFE6]">
      <AndeanCanvas soundActive={soundPlaying} siteConfig={siteConfig} />

      <Navbar
        currentPath={currentPath}
        onNavigate={navigate}
        cartCount={itemCount}
        onOpenCart={() => setCartOpen(true)}
        user={user}
        siteConfig={siteConfig}
      />

      <main className="flex-1 relative z-10">
        {currentPath === '/' ? (
          <HomePage
            expeditions={expeditions}
            posts={posts}
            siteConfig={siteConfig}
            reviews={reviews}
            user={user}
            applyPreFirstTripMarkup={applyPreFirstTripMarkup}
            soundPlaying={soundPlaying}
            currentTrackIndex={currentTrackIndex}
            onToggleSound={handleToggleSound}
            onPrevTrack={handlePrevTrack}
            onNextTrack={handleNextTrack}
            onSelectExpedition={setSelectedExpedition}
            onSelectPost={(post) => setSelectedPostId(post.id)}
            onReviewCreated={(newRev) =>
              setReviews((prev) => [newRev, ...prev.filter((r) => r.id !== newRev.id)])
            }
            onReviewUpdated={(updatedRev) =>
              setReviews((prev) => {
                const exists = prev.some((r) => r.id === updatedRev.id);
                return exists
                  ? prev.map((r) => (r.id === updatedRev.id ? updatedRev : r))
                  : [updatedRev, ...prev];
              })
            }
            onNavigate={navigate}
          />
        ) : (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-20 text-center text-sm text-[#9AA59F]">
                Cargando sección...
              </div>
            }
          >
            {currentPath === '/expediciones' && (
              <ExpedicionesPage
                expeditions={expeditions}
                user={user}
                applyPreFirstTripMarkup={applyPreFirstTripMarkup}
                onSelectExpedition={setSelectedExpedition}
              />
            )}

            {currentPath === '/tienda' && (
              <TiendaPage
                products={products}
                about={siteConfig.about}
                user={user}
                onNavigate={navigate}
                onAddToCart={handleAddToCart}
              />
            )}

            {currentPath === '/guias' && (
              <GuiasPage
                guides={guides}
                expeditions={expeditions}
                specialtyCatalog={siteConfig.guideSpecialties}
                currentUser={user}
                adminWhatsapp={siteConfig.adminWhatsapp}
                siteConfig={siteConfig}
                onSelectExpedition={setSelectedExpedition}
                onNavigate={navigate}
                onOpenConsentModal={() => setManualProfileModalOpen(true)}
                suppressDismiss={profileModalOpen}
                onPrivateBookingCreated={(res) => {
                  if (user) {
                    setReservations((prev) => [res, ...prev]);
                  }
                }}
              />
            )}

            {currentPath === '/comunidad' && (
              <ComunidadPage
                posts={posts}
                initialSelectedPostId={selectedPostId}
                user={user}
                onClearInitialPost={() => setSelectedPostId(null)}
                onPostCreated={(newPost) => setPosts((prev) => [newPost, ...prev])}
                onPostUpdated={(updated) =>
                  setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                }
              />
            )}

            {currentPath === '/territorio' && (
              <TerritorioPage user={user} territory={siteConfig.territory} />
            )}

            {currentPath === '/acceso' && (
              <AccesoPage
                user={user}
                expeditions={expeditions}
                reservations={reservations}
                orders={orders}
                firstTripDiscountPercent={normalizeFirstTripDiscountPercent(
                  siteConfig.firstTripDiscountPercent
                )}
                siteConfig={siteConfig}
                onAuthSuccess={handleAuthSuccess}
                onUserUpdated={setUser}
                onReservationCancelled={handleReservationCancelled}
                onReservationChanged={handleReservationChanged}
                onLogout={handleLogout}
                onNavigate={navigate}
              />
            )}

            {currentPath === '/admin' && (
              <AdminPage
                user={user}
                expeditions={expeditions}
                guides={guides}
                products={products}
                posts={posts}
                siteConfig={siteConfig}
                reviews={reviews}
                cloudSyncStatus={cloudSyncStatus}
                cloudCanWrite={cloudCanWrite}
                onSaveAllToCloud={handleSaveAllToCloud}
                onAdminAuthSuccess={(adminUser, resList, ordList) =>
                  handleAuthSuccess(adminUser, resList ?? reservations, ordList ?? orders)
                }
                onLogout={handleLogout}
                onPreviewTerritory={() => navigate('/territorio')}
                onPreviewStore={() => navigate('/tienda')}
                onReservationsSynced={(allReservations, updatedExps) => {
                  if (Array.isArray(updatedExps) && updatedExps.length > 0) {
                    hydratedServerFromCloudRef.current = true;
                    setExpeditions(updatedExps);
                  }
                  const currentUser = userRef.current;
                  if (currentUser) {
                    const emailLower = currentUser.email.toLowerCase();
                    const mine = allReservations.filter(
                      (r) =>
                        r.userId === currentUser.id ||
                        r.email.toLowerCase() === emailLower ||
                        (r.bookedByEmail && r.bookedByEmail.toLowerCase() === emailLower)
                    );
                    setReservations(mine);
                    try {
                      localStorage.setItem(LOCAL_RES_KEY, JSON.stringify(mine));
                    } catch {
                      // ignore
                    }
                  }
                  broadcastContentSync();
                }}
                onOrdersSynced={(allOrders, updatedProds) => {
                  if (Array.isArray(updatedProds) && updatedProds.length > 0) {
                    hydratedServerFromCloudRef.current = true;
                    setProducts(updatedProds);
                  }
                  const currentUser = userRef.current;
                  if (currentUser) {
                    const emailLower = currentUser.email.toLowerCase();
                    const mine = allOrders.filter(
                      (o) => o.userId === currentUser.id || o.email.toLowerCase() === emailLower
                    );
                    setOrders(mine);
                  }
                  broadcastContentSync();
                }}
                onExpeditionsUpdated={(next) => {
                  hydratedServerFromCloudRef.current = true;
                  setExpeditions(next);
                  broadcastContentSync();
                  void runCloudAutoSave(async () => {
                    await syncExpeditionsToCloud(next);
                    if (next.length === 0) {
                      await saveSiteConfigToCloud(siteConfig, [...CLOUD_COLLECTION_SECTIONS]);
                    }
                  });
                }}
                onGuidesUpdated={(nextGuides, nextExps) => {
                  hydratedServerFromCloudRef.current = true;
                  setGuides(nextGuides);
                  if (nextExps) setExpeditions(nextExps);
                  broadcastContentSync();
                  if (user?.adminRole === 'guia' || user?.adminRole === 'editor') {
                    return;
                  }
                  void runCloudAutoSave(async () => {
                    await syncGuidesToCloud(nextGuides);
                    if (nextExps) await syncExpeditionsToCloud(nextExps);
                    if (nextGuides.length === 0 || nextExps?.length === 0) {
                      await saveSiteConfigToCloud(siteConfig, [...CLOUD_COLLECTION_SECTIONS]);
                    }
                  });
                }}
                onProductsUpdated={(next) => {
                  hydratedServerFromCloudRef.current = true;
                  setProducts(next);
                  broadcastContentSync();
                  void runCloudAutoSave(async () => {
                    await syncProductsToCloud(next);
                    if (next.length === 0) {
                      await saveSiteConfigToCloud(siteConfig, [...CLOUD_COLLECTION_SECTIONS]);
                    }
                  });
                }}
                onPostsUpdated={(next) => {
                  hydratedServerFromCloudRef.current = true;
                  setPosts(next);
                  broadcastContentSync();
                  void runCloudAutoSave(async () => {
                    await syncPostsToCloud(next);
                    if (next.length === 0) {
                      await saveSiteConfigToCloud(siteConfig, [...CLOUD_COLLECTION_SECTIONS]);
                    }
                  });
                }}
                onSiteConfigUpdated={(next) => {
                  hydratedServerFromCloudRef.current = true;
                  setSiteConfig(next);
                  broadcastContentSync();
                  void runCloudAutoSave(() => saveSiteConfigToCloud(next, [...CLOUD_COLLECTION_SECTIONS]));
                }}
                onReviewsUpdated={(next) => {
                  hydratedServerFromCloudRef.current = true;
                  setReviews(next);
                  broadcastContentSync();
                  void runCloudAutoSave(async () => {
                    await syncReviewsToCloud(next);
                    if (next.length === 0) {
                      await saveSiteConfigToCloud(siteConfig, [...CLOUD_COLLECTION_SECTIONS]);
                    }
                  });
                }}
              />
            )}
          </Suspense>
        )}
      </main>

      <CustomCursorEffects />

      {/* Quiet Editorial Footer */}
      <footer className="relative z-10 border-t border-[#F3EFE6]/10 bg-[#0B0E0D]/80 mt-16 pb-20 sm:pb-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-[#9AA59F]">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <BrandWordmark
                data-testid="footer-brand-wordmark"
                alt={siteConfig.brandName || 'Nariño Tribu'}
                className="h-7"
              />
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7DD3FC]">
                Página verificada
              </span>
              <span className="text-[#F3EFE6]/25" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4ADE80]">
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ADE80] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E] shadow-[0_0_8px_rgba(34,197,94,0.9)]" />
                </span>
                En línea
              </span>
            </div>
            <p>
              Ecoturismo comunitario, rutas ancestrales y cultura viva · Pasto, Nariño — Colombia.
            </p>
            <p className="text-[11px] text-[#9AA59F]/85">
              Página diseñada por <span className="font-semibold text-[#F3EFE6]/90">Explora Sin Fronteras</span>
            </p>
          </div>
          <nav aria-label="Enlaces de pie de página" className="flex flex-wrap items-center gap-y-2 gap-x-3">
            <button type="button" onClick={() => navigate('/expediciones')} className="hover:text-[#EAB344]">
              Expediciones
            </button>
            <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
            <button type="button" onClick={() => navigate('/tienda')} className="hover:text-[#EAB344]">
              Tienda
            </button>
            <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
            <button type="button" onClick={() => navigate('/guias')} className="hover:text-[#EAB344]">
              Líder de Expedición
            </button>
            <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
            <button type="button" onClick={() => navigate('/comunidad')} className="hover:text-[#EAB344]">
              Nuestra Tribu
            </button>
            <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
            <button type="button" onClick={() => navigate('/territorio')} className="hover:text-[#EAB344]">
              Nuestro Territorio
            </button>
            <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
            <button type="button" onClick={() => navigate('/acceso')} className="hover:text-[#EAB344]">
              Mi Tribu
            </button>
            {user?.role === 'admin' && (
              <>
                <span className="h-3.5 w-px bg-[#F3EFE6]/25" aria-hidden="true" />
                <button type="button" onClick={() => navigate('/admin')} className="hover:text-[#EAB344]">
                  Administrador
                </button>
              </>
            )}
          </nav>
        </div>
      </footer>

      {forbiddenBrandNotice && (
        <div
          role="alert"
          data-testid="forbidden-brand-notice"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[150] max-w-md w-[calc(100%-2rem)] rounded-xl border border-red-400/50 bg-[#1B1212]/95 px-4 py-3 text-center text-xs font-medium text-red-200 shadow-2xl backdrop-blur-md"
        >
          {forbiddenBrandNotice}
        </div>
      )}

      {/* Global Interactive Overlays & Floating Controls */}
      <SoundDock
        playing={soundPlaying}
        volume={soundVolume}
        trackTitle={activeTrack?.title || null}
        trackCount={audioTracks.length}
        trackIndex={currentTrackIndex}
        onToggle={handleToggleSound}
        onPrevTrack={handlePrevTrack}
        onNextTrack={handleNextTrack}
        onVolumeChange={handleVolumeChange}
      />
      <SupportDrawer user={user} adminWhatsapp={siteConfig.adminWhatsapp} />

      {cartOpen && (
        <Suspense fallback={null}>
          <CartDrawer
            open={cartOpen}
            onClose={() => setCartOpen(false)}
            items={cart}
            user={user}
            siteConfig={siteConfig}
            suppressDismiss={profileModalOpen}
            onNavigate={navigate}
            onOpenConsentModal={() => setManualProfileModalOpen(true)}
            onUpdateQty={handleUpdateQty}
            onRemoveItem={handleRemoveItem}
            onOrderConfirmed={handleOrderConfirmed}
          />
        </Suspense>
      )}

      {activeSelectedExpedition && (
        <Suspense fallback={null}>
          <ExpeditionModal
            expedition={activeSelectedExpedition}
            user={user}
            userReservations={reservations}
            firstTripDiscountPercent={normalizeFirstTripDiscountPercent(
              siteConfig.firstTripDiscountPercent
            )}
            siteConfig={siteConfig}
            suppressDismiss={profileModalOpen}
            onClose={() => setSelectedExpedition(null)}
            onAuthSuccess={(member, resList, ordList, authMeta) =>
              handleAuthSuccess(member, resList ?? reservations, ordList ?? orders, authMeta)
            }
            onNavigate={navigate}
            onOpenConsentModal={() => setManualProfileModalOpen(true)}
            onReservationCreated={handleReservationCreated}
          />
        </Suspense>
      )}

      <FirstTripWelcomeModal
        open={Boolean(
          welcomeBonus && welcomeBonus.percent > 0 && !mandatoryConsentOpen
        )}
        userName={welcomeBonus?.fullName}
        discountPercent={welcomeBonus?.percent || 0}
        onClose={() => setWelcomeBonus(null)}
        onExploreExpeditions={() => navigate('/expediciones')}
      />

      {profileModalOpen && (
        <Suspense fallback={null}>
          <CompleteProfileModal
            open={profileModalOpen}
            user={user}
            mandatory={mandatoryConsentOpen}
            onCompleted={(updated) => {
              setUser(updated);
              setManualProfileModalOpen(false);
            }}
            onClose={() => setManualProfileModalOpen(false)}
            onLogout={handleLogout}
          />
        </Suspense>
      )}
    </div>
  );
}
