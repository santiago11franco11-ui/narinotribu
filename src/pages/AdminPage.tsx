import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Compass,
  CreditCard,
  Database,
  ExternalLink,
  Gift,
  KeyRound,
  Link2,
  LogOut,
  MessageCircle,
  MessageSquare,
  Mountain,
  Palette,
  Pin,
  Plus,
  Save,
  ScanLine,
  Shield,
  ShoppingBag,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AdminAnalyticsTab } from '../components/admin/AdminAnalyticsTab';
import { AdminFinanceTab } from '../components/admin/AdminFinanceTab';
import { AdminBrandTab } from '../components/admin/AdminBrandTab';
import { AdminDatabaseTab } from '../components/admin/AdminDatabaseTab';
import { AdminMediaUploader } from '../components/admin/AdminMediaUploader';
import { AdminQrScannerTab } from '../components/admin/AdminQrScannerTab';
import { AdminSecurityTab } from '../components/admin/AdminSecurityTab';
import { AdminStoreHeaderCard } from '../components/admin/AdminStoreHeaderCard';
import { AdminSupportChatTab } from '../components/admin/AdminSupportChatTab';
import { AdminTerritoryTab } from '../components/admin/AdminTerritoryTab';
import { BrandWordmark } from '../components/BrandWordmark';
import type { ItineraryStepDraft } from '../components/admin/ExpeditionIncludesItineraryEditor';
import { SafeImage } from '../components/SafeImage';
import { WhatsAppTextarea } from '../components/admin/WhatsAppTextarea';
import { auth, getFirebaseCurrentIdToken, signInWithGooglePopup } from '../firebase';
import { getSessionToken, tribuApi } from '../utils/api';
import { isStaticCloudMode } from '../utils/cloudFallback';
import {
  canWriteToCloud,
  deleteStaffAccountFromCloud,
  loadOperationalCloudState,
  loadUserProfileFromCloud,
  recordAdminTombstoneInCloud,
  saveUserProfileToCloud,
  saveWhatsappCampaignToCloud,
  syncAdminsRegistryToCloud,
  type CloudSyncStatus,
} from '../utils/cloudStore';
import { formatCloudSyncError } from '../utils/cloudSyncHelpers';
import {
  addOneMonthISO,
  calculateReservationPricing,
  formatCOP,
  formatDateISOToSpanishLabel,
  formatDepartureDisplayDate,
  getAvailableGuideSpecialties,
  getBookableDepartures,
  getExpeditionDepartures,
  DEFAULT_EVENT_MEAL_OPTIONS,
  DEFAULT_EXPEDITION_INCLUDES,
  DEFAULT_EXPEDITION_ITINERARY,
  DEFAULT_GUIDE_PRIVATE_RATES,
  getExpeditionDiscountTiers,
  getExpeditionMealConfig,
  getEnabledPrivateGuideRoutes,
  getGuideCustomSpecialtyRates,
  getGuidePrivateRates,
  getGuideSpecialties,
  isDeparturePast,
  isExpeditionPast,
  isSafeMediaUrl,
  MAX_EXPEDITION_DEPARTURES,
  MAX_GROUP_DISCOUNT_TIERS,
  MAX_GUIDE_CUSTOM_SPECIALTIES,
  normalizeDisabledPrivateRoutes,
  normalizeExpeditionIncludes,
  normalizeExpeditionItinerary,
  normalizeExpeditionMealConfig,
  normalizeFirstTripDiscountPercent,
  normalizeGroupDiscountTiers,
  PRIVATE_GUIDE_ROUTES,
  sortExpeditionsChronologically,
} from '../utils/tribuLogic';
import { normalizeExternalMediaUrl, resolveSocialMediaEmbed } from '../utils/socialMediaEmbed';
import {
  canEditGuideProfile,
  getAdminPermissions,
  getAdminRoleLabel,
  getAdminRoleSummary,
  getDefaultAdminTab,
  getVisibleAdminTabs,
} from '../utils/adminPermissions';
import type {
  AdminOverviewPayload,
  AdminTabId,
  BlockedDocumentEntry,
  CommunityPost,
  Expedition,
  ExpeditionDeparture,
  ExpeditionMediaItem,
  GroupDiscountTier,
  Guide,
  GuideCustomSpecialtyRate,
  GuidePrivateRates,
  Inquiry,
  MemberUser,
  Order,
  PrivateGuideRouteType,
  Product,
  Reservation,
  SiteConfig,
  StaffInvitation,
  UserReview,
} from '../types/tribu';

interface AdminPageProps {
  user: MemberUser | null;
  expeditions: Expedition[];
  guides: Guide[];
  products: Product[];
  posts: CommunityPost[];
  siteConfig: SiteConfig;
  reviews: UserReview[];
  cloudSyncStatus: CloudSyncStatus;
  cloudCanWrite: boolean;
  onSaveAllToCloud: () => Promise<boolean>;
  onAdminAuthSuccess: (
    user: MemberUser,
    reservations?: Reservation[],
    orders?: Order[]
  ) => void;
  onLogout: () => Promise<void>;
  onExpeditionsUpdated: (expeditions: Expedition[]) => void;
  onGuidesUpdated: (guides: Guide[], expeditions?: Expedition[]) => void;
  onProductsUpdated: (products: Product[]) => void;
  onPostsUpdated: (posts: CommunityPost[]) => void;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onReviewsUpdated: (reviews: UserReview[]) => void;
  onReservationsSynced?: (reservations: Reservation[], expeditions?: Expedition[]) => void;
  onOrdersSynced?: (orders: Order[], products?: Product[]) => void;
  onPreviewTerritory?: () => void;
  onPreviewStore?: () => void;
}

type AdminTab = AdminTabId;

function playUrgentAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [880, 1174.66];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.24);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 700);
  } catch {
    // AudioContext may be blocked prior to gesture; visual urgent banner always displays.
  }
}

export function AdminPage({
  user,
  expeditions,
  guides,
  products,
  posts,
  siteConfig,
  reviews,
  cloudSyncStatus,
  cloudCanWrite,
  onSaveAllToCloud,
  onAdminAuthSuccess,
  onLogout,
  onExpeditionsUpdated,
  onGuidesUpdated,
  onProductsUpdated,
  onPostsUpdated,
  onSiteConfigUpdated,
  onReviewsUpdated,
  onReservationsSynced,
  onOrdersSynced,
  onPreviewTerritory,
  onPreviewStore,
}: AdminPageProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(user?.role === 'admin');
  const [needsSetup, setNeedsSetup] = useState(false);

  // Auth form state
  const [loginEmail, setLoginEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('finanzas');
  const [scannerEventId, setScannerEventId] = useState<string | null>(null);
  const [selectedSupportInquiryId, setSelectedSupportInquiryId] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [notice, setNotice] = useState('');

  // Signal to open the Usuarios tab inside AdminDatabaseTab when clicking notifications
  const [openUsersTabSignal, setOpenUsersTabSignal] = useState(0);

  // New / Edit Expedition state
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expSubtitle, setExpSubtitle] = useState('');
  const [expEcosystem, setExpEcosystem] = useState<Expedition['ecosystem']>('Páramo');
  const [expMunicipality, setExpMunicipality] = useState('Pasto, Nariño');
  const [expAltitude, setExpAltitude] = useState(3100);
  const [expDuration, setExpDuration] = useState('1 día · 8 horas');
  const [expDifficulty, setExpDifficulty] = useState<Expedition['difficulty']>('Media');
  const [expPrice, setExpPrice] = useState(180000);
  const [expDepartures, setExpDepartures] = useState<ExpeditionDeparture[]>([
    {
      id: 'dep-new-1',
      dateISO: '2027-02-14',
      dateLabel: '14 Feb 2027',
      totalSpots: 14,
      availableSpots: 14,
    },
  ]);
  const [expDepartureError, setExpDepartureError] = useState('');
  const [expDiscountEnabled, setExpDiscountEnabled] = useState(false);
  const [expDiscountTiers, setExpDiscountTiers] = useState<GroupDiscountTier[]>([
    { minSpots: 8, percent: 3 },
  ]);
  const [expDiscountError, setExpDiscountError] = useState('');
  const [expMinorDiscountEnabled, setExpMinorDiscountEnabled] = useState(false);
  const [expMinorDiscountPercent, setExpMinorDiscountPercent] = useState(20);
  const [expMinorMaxAge, setExpMinorMaxAge] = useState(17);
  const [expMealEnabled, setExpMealEnabled] = useState(false);
  const [expMealOptions, setExpMealOptions] = useState<string[]>([...DEFAULT_EVENT_MEAL_OPTIONS]);
  const [newMealOptionInput, setNewMealOptionInput] = useState('');
  const [expGuideId, setExpGuideId] = useState(guides[0]?.id || '');
  const [expMeetingPoint, setExpMeetingPoint] = useState('Plaza de Nariño, Pasto · 06:00');
  const [expImageUrl, setExpImageUrl] = useState('/src/assets/images/exp_galeras_paramo_1796165936958.jpg');
  const [expVideoUrl, setExpVideoUrl] = useState('');
  const [expMediaGallery, setExpMediaGallery] = useState<ExpeditionMediaItem[]>([]);
  const [newMediaUrl, setNewMediaUrl] = useState('');
  const [newMediaTitle, setNewMediaTitle] = useState('');
  const [newMediaKind, setNewMediaKind] = useState<ExpeditionMediaItem['kind']>('auto');
  const [expMediaError, setExpMediaError] = useState('');
  const [expFeatured, setExpFeatured] = useState(false);
  const [expIsPromo, setExpIsPromo] = useState(false);
  const [expDescription, setExpDescription] = useState('');
  const [expIncludes, setExpIncludes] = useState<string[]>([...DEFAULT_EXPEDITION_INCLUDES]);
  const [expItinerary, setExpItinerary] = useState<ItineraryStepDraft[]>(
    DEFAULT_EXPEDITION_ITINERARY.map((s) => ({ ...s }))
  );
  const [expFormError, setExpFormError] = useState('');
  const [expSaving, setExpSaving] = useState(false);
  const expFormRef = useRef<HTMLFormElement | null>(null);

  // New / Edit Guide state
  const [editingGuideId, setEditingGuideId] = useState<string | null>(null);
  const [guideName, setGuideName] = useState('');
  const [guideRole, setGuideRole] = useState('Líder de Expedición Comunitario');
  const [guideSpecialties, setGuideSpecialties] = useState<string[]>(['Alta Montaña']);
  const [newSpecialtyInput, setNewSpecialtyInput] = useState('');
  const [specialtyError, setSpecialtyError] = useState('');
  const [specialtyBusy, setSpecialtyBusy] = useState(false);
  const [guideTerritory, setGuideTerritory] = useState('Pasto · Nariño');
  const [guideYears, setGuideYears] = useState(5);
  const [guideBio, setGuideBio] = useState('');
  const [guidePhotoUrl, setGuidePhotoUrl] = useState('');
  const [guidePrivateRates, setGuidePrivateRates] = useState<GuidePrivateRates>({
    ...DEFAULT_GUIDE_PRIVATE_RATES,
  });
  const [guideDisabledRoutes, setGuideDisabledRoutes] = useState<PrivateGuideRouteType[]>([]);
  const [guideCustomSpecialtyRates, setGuideCustomSpecialtyRates] = useState<
    GuideCustomSpecialtyRate[]
  >([]);
  const [newCustomSpecLabel, setNewCustomSpecLabel] = useState('');
  const [newCustomSpecRate, setNewCustomSpecRate] = useState<string>('0');
  const [guideAllowCompanion, setGuideAllowCompanion] = useState(false);

  // New / Edit Product state
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState<Product['category']>('Artesanía');
  const [prodOrigin, setProdOrigin] = useState('Pasto, Nariño');
  const [prodArtisan, setProdArtisan] = useState('Taller comunitario');
  const [prodPrice, setProdPrice] = useState(65000);
  const [prodStock, setProdStock] = useState(12);
  const [prodVariants, setProdVariants] = useState('Estándar');
  const [prodImageUrl, setProdImageUrl] = useState('/src/assets/images/shop_cafe_fique_1796165940307.jpg');
  const [prodDescription, setProdDescription] = useState('');

  // Edit Post state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postCategory, setPostCategory] = useState<CommunityPost['category']>('Anuncio');
  const [postAuthor, setPostAuthor] = useState('Equipo Nariño Tribu');
  const [postBody, setPostBody] = useState('');
  const [postImageUrl, setPostImageUrl] = useState('');
  const [postVideoUrl, setPostVideoUrl] = useState('');
  const [postAudioUrl, setPostAudioUrl] = useState('');
  const [postAudioTitle, setPostAudioTitle] = useState('');

  // First-trip welcome bonus config state
  const [firstTripDiscountInput, setFirstTripDiscountInput] = useState<string>(() =>
    String(normalizeFirstTripDiscountPercent(siteConfig.firstTripDiscountPercent))
  );
  const [firstTripSaving, setFirstTripSaving] = useState(false);
  const [firstTripFeedback, setFirstTripFeedback] = useState('');
  const [firstTripError, setFirstTripError] = useState('');

  useEffect(() => {
    setFirstTripDiscountInput(
      String(normalizeFirstTripDiscountPercent(siteConfig.firstTripDiscountPercent))
    );
  }, [siteConfig.firstTripDiscountPercent]);

  const handleSaveFirstTripDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.floor(Number(firstTripDiscountInput));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 90) {
      setFirstTripError('Ingresa un porcentaje válido entre 0% y 90%.');
      setFirstTripFeedback('');
      return;
    }
    setFirstTripSaving(true);
    setFirstTripError('');
    setFirstTripFeedback('');
    try {
      const res = await tribuApi.adminUpdateSiteConfig({ firstTripDiscountPercent: parsed });
      onSiteConfigUpdated(res.siteConfig);
      setOverview((prev) => (prev ? { ...prev, siteConfig: res.siteConfig } : prev));
      setFirstTripDiscountInput(String(parsed));
      setFirstTripFeedback(
        parsed > 0
          ? `Bono de primer viaje actualizado a ${parsed}% de descuento (válido en cupo principal).`
          : 'Bono de primer viaje desactivado (0%).'
      );
    } catch (err) {
      setFirstTripError(
        err instanceof Error ? err.message : 'No se pudo guardar el porcentaje de descuento.'
      );
    } finally {
      setFirstTripSaving(false);
    }
  };

  const skipNextReloadRef = useRef(false);
  const operationalSyncedInAdminRef = useRef(false);

  const syncOperationalCloudIntoAdminOverview = async (
    initialOverview: AdminOverviewPayload
  ): Promise<AdminOverviewPayload> => {
    if (operationalSyncedInAdminRef.current || !canWriteToCloud()) {
      return initialOverview;
    }
    try {
      const opCloud = await loadOperationalCloudState({
        isAdmin: true,
        uid: auth.currentUser?.uid,
      });
      const hasOpData =
        opCloud.hasData ||
        Boolean(opCloud.adminRegistry) ||
        Object.values(opCloud.deletedRecordIds || {}).some(
          (arr) => Array.isArray(arr) && arr.length > 0
        );
      if (!hasOpData) {
        operationalSyncedInAdminRef.current = true;
        return initialOverview;
      }
      await tribuApi.adminSyncFromCloud({
        reservations: opCloud.reservations,
        orders: opCloud.orders,
        inquiries: opCloud.inquiries,
        guestConsents: opCloud.guestConsents,
        users: opCloud.users,
        eventWhatsappDispatches: opCloud.eventWhatsappDispatches,
        deletedRecordIds: opCloud.deletedRecordIds,
        adminRegistry: opCloud.adminRegistry ?? undefined,
      });
      operationalSyncedInAdminRef.current = true;
      return await tribuApi.adminOverview();
    } catch {
      return initialOverview;
    }
  };

  const loadAdminState = async () => {
    setStatusLoading(true);
    try {
      const st = await tribuApi.adminStatus();
      setNeedsSetup(st.needsSetup);
      if (st.isAdmin) {
        const data = await tribuApi.adminOverview();
        const syncedData = await syncOperationalCloudIntoAdminOverview(data);
        setOverview(syncedData);
        setIsAdmin(true);
        const role = syncedData.currentAdminRole || user?.adminRole || 'principal';
        if (
          canWriteToCloud() &&
          getAdminPermissions(role).isPrincipal &&
          Array.isArray(syncedData.adminAccounts)
        ) {
          void syncAdminsRegistryToCloud(syncedData.adminAccounts, { mode: 'merge' });
        }
        return;
      }

      // If cookies were blocked in an iframe reload but Firebase Auth still holds a Google user,
      // silently exchange a fresh Firebase ID token for an in-memory Bearer session token.
      const fbToken = await getFirebaseCurrentIdToken();
      if (fbToken) {
        try {
          const cloudProfile = await loadUserProfileFromCloud(auth.currentUser?.uid).catch(
            () => null
          );
          const gRes = await tribuApi.loginWithGoogle(fbToken, cloudProfile);
          if (
            gRes.user.profileCompleted &&
            (!cloudProfile?.profileCompleted || !cloudProfile?.consentSignatureDataUrl) &&
            canWriteToCloud()
          ) {
            void saveUserProfileToCloud({
              ...gRes.user,
              firebaseUid: auth.currentUser?.uid || gRes.user.firebaseUid,
            });
          }
          skipNextReloadRef.current = true;
          onAdminAuthSuccess(gRes.user, gRes.userReservations, gRes.userOrders);
          if (gRes.user.role === 'admin') {
            const ov = gRes.adminOverview ?? (await tribuApi.adminOverview());
            const syncedOv = await syncOperationalCloudIntoAdminOverview(ov);
            setOverview(syncedOv);
            setIsAdmin(true);
            return;
          }
        } catch {
          // Ignore silent recovery error and fall back to Admin Gate
        }
      }

      setIsAdmin(false);
    } catch {
      setIsAdmin(false);
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    if (skipNextReloadRef.current) {
      skipNextReloadRef.current = false;
      return;
    }
    void loadAdminState();
  }, [user?.id, user?.role]);

  const currentRole = overview?.currentAdminRole || user?.adminRole || 'principal';
  const perms = overview?.permissions || getAdminPermissions(currentRole);
  const visibleTabIds = getVisibleAdminTabs(currentRole);
  const linkedGuideId = overview?.linkedGuideId ?? user?.linkedGuideId ?? null;
  const myLinkedGuide = linkedGuideId
    ? guides.find((g) => g.id === linkedGuideId) || null
    : null;

  useEffect(() => {
    if (!isAdmin) return;
    if (!visibleTabIds.includes(activeTab)) {
      setActiveTab(getDefaultAdminTab(currentRole));
    }
  }, [isAdmin, currentRole, activeTab, visibleTabIds]);

  useEffect(() => {
    if (activeTab !== 'guias' || perms.canManageAllGuides) return;
    if (myLinkedGuide && editingGuideId !== myLinkedGuide.id) {
      setEditingGuideId(myLinkedGuide.id);
      setGuideName(myLinkedGuide.name);
      setGuideRole(myLinkedGuide.role);
      setGuideSpecialties(getGuideSpecialties(myLinkedGuide));
      setSpecialtyError('');
      setGuideTerritory(myLinkedGuide.territory);
      setGuideYears(myLinkedGuide.yearsExperience);
      setGuideBio(myLinkedGuide.bio);
      setGuidePhotoUrl(myLinkedGuide.photoUrl || '');
      setGuidePrivateRates(getGuidePrivateRates(myLinkedGuide));
      setGuideDisabledRoutes(normalizeDisabledPrivateRoutes(myLinkedGuide.disabledPrivateRoutes));
      setGuideCustomSpecialtyRates(getGuideCustomSpecialtyRates(myLinkedGuide));
      setGuideAllowCompanion(Boolean(myLinkedGuide.allowCompanion));
      setNewCustomSpecLabel('');
      setNewCustomSpecRate('0');
    }
  }, [activeTab, perms.canManageAllGuides, myLinkedGuide, editingGuideId]);

  // Real-time WebSocket listener for Support Chat, new registrations, invitations & blocked cédulas
  useEffect(() => {
    if (!isAdmin || (!perms.canViewSupport && !perms.canViewPayments && !perms.canManageStaff)) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let retryMs = 3000;
    let consecutiveFailures = 0;
    let hasConnectedOnce = false;

    const upsertInquiry = (incoming: Inquiry) => {
      setOverview((prev) => {
        if (!prev) return prev;
        const exists = prev.inquiries.some((i) => i.id === incoming.id);
        const nextList = exists
          ? prev.inquiries.map((i) => (i.id === incoming.id ? incoming : i))
          : [incoming, ...prev.inquiries];
        return { ...prev, inquiries: nextList };
      });
    };

    const connect = () => {
      if (closed || isStaticCloudMode()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getSessionToken() || '';
      const wsUrl = `${protocol}//${window.location.host}/ws/support?role=admin&token=${encodeURIComponent(
        token
      )}`;

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }

      ws.onopen = () => {
        const wasReconnect = hasConnectedOnce;
        hasConnectedOnce = true;
        retryMs = 3000;
        consecutiveFailures = 0;
        if (wasReconnect) {
          void tribuApi
            .adminOverview()
            .then((ov) => setOverview(ov))
            .catch(() => {});
        }
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            inquiry?: Inquiry;
            message?: { sender?: string };
            user?: MemberUser;
            newRegistrationsCount?: number;
            invitation?: StaffInvitation;
            blockedDocuments?: BlockedDocumentEntry[];
          };
          if (payload.type === 'user:registered' && payload.user) {
            const incomingUser = payload.user;
            setOverview((prev) => {
              if (!prev) return prev;
              const existingUsers = prev.users || [];
              const exists = existingUsers.some((u) => u.id === incomingUser.id);
              const nextUsers = exists ? existingUsers : [incomingUser, ...existingUsers];
              const nextCount =
                typeof payload.newRegistrationsCount === 'number'
                  ? payload.newRegistrationsCount
                  : (prev.newRegistrationsCount || 0) + (exists ? 0 : 1);
              return {
                ...prev,
                users: nextUsers,
                newRegistrationsCount: nextCount,
              };
            });
            playUrgentAlertChime();
            setNotice(
              `Nuevo usuario registrado: ${incomingUser.fullName} (${incomingUser.email})${
                incomingUser.documentId ? ` · C.C. ${incomingUser.documentId}` : ''
              }. Revísalo en Base de datos → Usuarios.`
            );
            return;
          }
          if (
            (payload.type === 'staff_invitation:created' || payload.type === 'staff_invitation:updated') &&
            payload.invitation
          ) {
            const incomingInvite = payload.invitation;
            setOverview((prev) => {
              if (!prev) return prev;
              const existing = prev.staffInvitations || [];
              const exists = existing.some((inv) => inv.id === incomingInvite.id);
              const nextInvitations = exists
                ? existing.map((inv) => (inv.id === incomingInvite.id ? incomingInvite : inv))
                : [incomingInvite, ...existing];
              return { ...prev, staffInvitations: nextInvitations };
            });
            if (payload.type === 'staff_invitation:updated' && incomingInvite.status !== 'pending') {
              const statusLabel =
                incomingInvite.status === 'accepted'
                  ? 'aceptó'
                  : incomingInvite.status === 'rejected'
                  ? 'rechazó'
                  : 'canceló';
              setNotice(
                `${incomingInvite.fullName} (${incomingInvite.email}) ${statusLabel} la invitación de ${getAdminRoleLabel(
                  incomingInvite.role
                )}.`
              );
              if (incomingInvite.status === 'accepted') {
                void tribuApi
                  .adminOverview()
                  .then((ov) => setOverview(ov))
                  .catch(() => {});
              }
            }
            return;
          }
          if (payload.type === 'blocked_document:updated' && Array.isArray(payload.blockedDocuments)) {
            const nextBlocked = payload.blockedDocuments;
            setOverview((prev) => (prev ? { ...prev, blockedDocuments: nextBlocked } : prev));
            return;
          }
          if (!payload.inquiry) return;
          if (payload.type === 'support:deleted') {
            setOverview((prev) =>
              prev
                ? {
                    ...prev,
                    inquiries: prev.inquiries.filter((i) => i.id !== payload.inquiry!.id),
                  }
                : prev
            );
            return;
          }
          if (
            payload.type === 'support:new_inquiry' ||
            payload.type === 'support:new_message' ||
            payload.type === 'support:updated'
          ) {
            upsertInquiry(payload.inquiry);
            const fromUser =
              payload.type === 'support:new_inquiry' ||
              (payload.type === 'support:new_message' && payload.message?.sender === 'user');
            if (
              fromUser &&
              /^(Cancelación de reserva|Cambio de evento)/i.test(payload.inquiry.topic || '')
            ) {
              void tribuApi
                .adminOverview()
                .then((ov) => setOverview(ov))
                .catch(() => {});
            }
            if (fromUser && payload.inquiry.unreadByAdmin) {
              if (payload.inquiry.urgent) {
                playUrgentAlertChime();
                setNotice(
                  `URGENTE · Nuevo mensaje de ${payload.inquiry.name} (${payload.inquiry.topic}). Abre Chat Soporte para responder.`
                );
              } else {
                setNotice(`Nuevo mensaje en Chat Soporte de ${payload.inquiry.name}.`);
              }
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (closed) return;
        consecutiveFailures += 1;
        if (consecutiveFailures > 6) return;
        const waitMs = retryMs;
        retryMs = Math.min(retryMs * 2, 30000);
        reconnectTimer = window.setTimeout(() => {
          connect();
        }, waitMs);
      };
    };

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        !closed &&
        (!ws || ws.readyState === WebSocket.CLOSED)
      ) {
        consecutiveFailures = 0;
        retryMs = 3000;
        connect();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    connect();
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws && ws.readyState <= WebSocket.OPEN) {
        ws.close();
      }
    };
  }, [isAdmin, perms.canViewSupport]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await tribuApi.adminClaim({ password, confirmPassword });
      const data = res.adminOverview ?? (await tribuApi.adminOverview());
      skipNextReloadRef.current = true;
      onAdminAuthSuccess(res.user);
      setOverview(data);
      setIsAdmin(true);
      setNeedsSetup(false);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo configurar la clave.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await tribuApi.adminLogin(password, loginEmail.trim() || undefined);
      const data = res.adminOverview ?? (await tribuApi.adminOverview());
      skipNextReloadRef.current = true;
      onAdminAuthSuccess(res.user);
      setOverview(data);
      setIsAdmin(true);
      setActiveTab(getDefaultAdminTab(data.currentAdminRole || 'principal'));
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Credenciales incorrectas.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      const { idToken, uid } = await signInWithGooglePopup();
      const cloudProfile = await loadUserProfileFromCloud(uid).catch(() => null);
      const res = await tribuApi.loginWithGoogle(idToken, cloudProfile);
      if (
        res.user.profileCompleted &&
        (!cloudProfile?.profileCompleted || !cloudProfile?.consentSignatureDataUrl) &&
        canWriteToCloud()
      ) {
        void saveUserProfileToCloud({ ...res.user, firebaseUid: uid });
      }
      skipNextReloadRef.current = true;
      onAdminAuthSuccess(res.user, res.userReservations, res.userOrders);
      if (res.user.role === 'admin') {
        const data = res.adminOverview ?? (await tribuApi.adminOverview());
        const syncedData = await syncOperationalCloudIntoAdminOverview(data);
        setOverview(syncedData);
        setIsAdmin(true);
      } else {
        setAuthError(
          `La cuenta ${res.user.email} inició sesión como caminante, pero no está autorizada como administradora.`
        );
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('popup-closed-by-user')) {
        setAuthError('Se cerró la ventana de Google antes de completar el acceso.');
      } else if (raw.includes('popup-blocked')) {
        setAuthError('El navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes e intenta de nuevo.');
      } else if (raw.includes('unauthorized-domain')) {
        setAuthError('Este dominio aún no está autorizado en Firebase Authentication.');
      } else {
        setAuthError(raw || 'No se pudo iniciar sesión con Google.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  // Expedition form helpers
  const resetExpForm = () => {
    setEditingExpId(null);
    setExpTitle('');
    setExpSubtitle('');
    setExpEcosystem('Páramo');
    setExpMunicipality('Pasto, Nariño');
    setExpAltitude(3100);
    setExpDuration('1 día · 8 horas');
    setExpDifficulty('Media');
    setExpPrice(180000);
    setExpDepartures([
      {
        id: `dep-new-${Date.now().toString(36)}`,
        dateISO: '2027-02-14',
        dateLabel: '14 Feb 2027',
        totalSpots: 14,
        availableSpots: 14,
      },
    ]);
    setExpDepartureError('');
    setExpDiscountEnabled(false);
    setExpDiscountTiers([{ minSpots: 8, percent: 3 }]);
    setExpDiscountError('');
    setExpMinorDiscountEnabled(false);
    setExpMinorDiscountPercent(20);
    setExpMinorMaxAge(17);
    setExpMealEnabled(false);
    setExpMealOptions([...DEFAULT_EVENT_MEAL_OPTIONS]);
    setNewMealOptionInput('');
    setExpGuideId(guides[0]?.id || '');
    setExpMeetingPoint('Plaza de Nariño, Pasto · 06:00');
    setExpImageUrl('/src/assets/images/exp_galeras_paramo_1796165936958.jpg');
    setExpVideoUrl('');
    setExpMediaGallery([]);
    setNewMediaUrl('');
    setNewMediaTitle('');
    setNewMediaKind('auto');
    setExpMediaError('');
    setExpFeatured(false);
    setExpIsPromo(false);
    setExpDescription('');
    setExpIncludes([...DEFAULT_EXPEDITION_INCLUDES]);
    setExpItinerary(DEFAULT_EXPEDITION_ITINERARY.map((s) => ({ ...s })));
  };

  const handleAddMediaGalleryItem = () => {
    setExpMediaError('');
    if (expMediaGallery.length >= 12) {
      setExpMediaError('Puedes agregar hasta 12 videos, fotos o enlaces por expedición.');
      return;
    }
    const normalized = normalizeExternalMediaUrl(newMediaUrl);
    if (!normalized || !isSafeMediaUrl(normalized)) {
      setExpMediaError(
        'Ingresa un enlace válido (https://... de YouTube, Instagram, Facebook, TikTok, Vimeo, imagen o video).'
      );
      return;
    }
    const nextItem: ExpeditionMediaItem = {
      id: `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      url: normalized,
      kind: newMediaKind,
      title: newMediaTitle.trim() ? newMediaTitle.trim().slice(0, 120) : undefined,
    };
    setExpMediaGallery((prev) => [...prev, nextItem]);
    setNewMediaUrl('');
    setNewMediaTitle('');
    setNewMediaKind('auto');
  };

  const handleRemoveMediaGalleryItem = (mediaId: string) => {
    setExpMediaGallery((prev) => prev.filter((item) => item.id !== mediaId));
  };

  const handleAddDeparture = () => {
    setExpDepartureError('');
    setExpDepartures((prev) => {
      if (prev.length >= MAX_EXPEDITION_DEPARTURES) return prev;
      const sorted = [...prev].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
      const latest = sorted[sorted.length - 1];
      let nextISO = addOneMonthISO(latest?.dateISO || '2027-02-14');
      const existingSet = new Set(prev.map((d) => d.dateISO));
      let guard = 0;
      while (existingSet.has(nextISO) && guard < 24) {
        nextISO = addOneMonthISO(nextISO);
        guard++;
      }
      const nextTotal = latest?.totalSpots || 14;
      return [
        ...prev,
        {
          id: `dep-${Date.now().toString(36)}-${prev.length + 1}`,
          dateISO: nextISO,
          dateLabel: formatDateISOToSpanishLabel(nextISO),
          totalSpots: nextTotal,
          availableSpots: nextTotal,
        },
      ];
    });
  };

  const handleUpdateDeparture = (
    index: number,
    field: 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots',
    rawValue: string
  ) => {
    setExpDepartureError('');
    setExpDepartures((prev) =>
      prev.map((dep, idx) => {
        if (idx !== index) return dep;
        if (field === 'dateISO') {
          const prevAuto = formatDateISOToSpanishLabel(dep.dateISO);
          const shouldAutoUpdateLabel = !dep.dateLabel.trim() || dep.dateLabel === prevAuto;
          return {
            ...dep,
            dateISO: rawValue,
            dateLabel: shouldAutoUpdateLabel ? formatDateISOToSpanishLabel(rawValue) : dep.dateLabel,
          };
        }
        if (field === 'dateLabel') {
          return { ...dep, dateLabel: rawValue };
        }
        if (field === 'totalSpots') {
          const nextTotal = Math.max(1, Math.floor(Number(rawValue) || 1));
          const delta = nextTotal - dep.totalSpots;
          const nextAvail = !editingExpId
            ? nextTotal
            : Math.min(nextTotal, Math.max(0, dep.availableSpots + Math.max(0, delta)));
          return { ...dep, totalSpots: nextTotal, availableSpots: nextAvail };
        }
        const nextAvail = Math.min(dep.totalSpots, Math.max(0, Math.floor(Number(rawValue) || 0)));
        return { ...dep, availableSpots: nextAvail };
      })
    );
  };

  const handleRemoveDeparture = (index: number) => {
    setExpDepartureError('');
    setExpDepartures((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== index)));
  };

  const handleAddDiscountTier = () => {
    setExpDiscountError('');
    setExpDiscountTiers((prev) => {
      if (prev.length >= MAX_GROUP_DISCOUNT_TIERS) return prev;
      const highestMin = prev.reduce((max, t) => Math.max(max, t.minSpots), 4);
      const highestPct = prev.reduce((max, t) => Math.max(max, t.percent), 1);
      return [
        ...prev,
        {
          minSpots: highestMin + 4,
          percent: Math.min(90, highestPct + 2),
        },
      ];
    });
  };

  const handleUpdateDiscountTier = (
    index: number,
    field: keyof GroupDiscountTier,
    rawValue: string
  ) => {
    setExpDiscountError('');
    const parsed = Math.floor(Number(rawValue) || 0);
    setExpDiscountTiers((prev) =>
      prev.map((tier, idx) => {
        if (idx !== index) return tier;
        if (field === 'minSpots') {
          return { ...tier, minSpots: Math.max(2, parsed || 2) };
        }
        return { ...tier, percent: Math.min(90, Math.max(1, parsed || 1)) };
      })
    );
  };

  const handleRemoveDiscountTier = (index: number) => {
    setExpDiscountError('');
    setExpDiscountTiers((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== index)));
  };

  const startEditExp = (exp: Expedition) => {
    setEditingExpId(exp.id);
    setExpFormError('');
    setExpTitle(exp.title);
    setExpSubtitle(exp.subtitle);
    setExpEcosystem(exp.ecosystem);
    setExpMunicipality(exp.municipality);
    setExpAltitude(exp.altitudeMeters);
    setExpDuration(exp.duration);
    setExpDifficulty(exp.difficulty);
    setExpPrice(exp.priceCOP);
    setExpDepartures(getExpeditionDepartures(exp));
    setExpDepartureError('');
    const existingTiers = getExpeditionDiscountTiers(exp);
    setExpDiscountEnabled(existingTiers.length > 0);
    setExpDiscountTiers(existingTiers.length > 0 ? existingTiers : [{ minSpots: 8, percent: 3 }]);
    setExpDiscountError('');
    const existingMinorPct = Number(exp.minorDiscountPercent) || 0;
    setExpMinorDiscountEnabled(existingMinorPct > 0);
    setExpMinorDiscountPercent(existingMinorPct > 0 ? existingMinorPct : 20);
    setExpMinorMaxAge(
      Number.isInteger(exp.minorMaxAge) && (exp.minorMaxAge as number) >= 1 && (exp.minorMaxAge as number) <= 17
        ? (exp.minorMaxAge as number)
        : 17
    );
    const mealCfg = getExpeditionMealConfig(exp);
    setExpMealEnabled(mealCfg.mealEnabled);
    setExpMealOptions(
      mealCfg.mealOptions.length > 0 ? mealCfg.mealOptions : [...DEFAULT_EVENT_MEAL_OPTIONS]
    );
    setNewMealOptionInput('');
    setExpGuideId(exp.guideId);
    setExpMeetingPoint(exp.meetingPoint);
    setExpImageUrl(exp.imageUrl);
    setExpVideoUrl(exp.videoUrl || '');
    setExpMediaGallery(Array.isArray(exp.mediaGallery) ? exp.mediaGallery : []);
    setNewMediaUrl('');
    setNewMediaTitle('');
    setNewMediaKind('auto');
    setExpMediaError('');
    setExpFeatured(Boolean(exp.featured));
    setExpIsPromo(Boolean(exp.isPromo));
    setExpDescription(exp.description);
    setExpIncludes(
      Array.isArray(exp.includes) ? exp.includes.map((s) => String(s)) : []
    );
    setExpItinerary(
      Array.isArray(exp.itinerary)
        ? exp.itinerary.map((step) => ({
            time: String(step?.time || ''),
            activity: String(step?.activity || ''),
          }))
        : []
    );
    requestAnimationFrame(() => {
      expFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleSaveExpedition = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    setExpFormError('');
    setExpDepartureError('');
    setExpDiscountError('');
    setExpMediaError('');

    const seenDates = new Set<string>();
    for (const dep of expDepartures) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dep.dateISO)) {
        const msg = 'Todas las fechas de salida deben tener una fecha válida en el calendario.';
        setExpDepartureError(msg);
        setExpFormError(msg);
        return;
      }
      if (seenDates.has(dep.dateISO)) {
        const msg = `Hay dos salidas repetidas para el ${formatDateISOToSpanishLabel(dep.dateISO)}. Usa fechas diferentes.`;
        setExpDepartureError(msg);
        setExpFormError(msg);
        return;
      }
      seenDates.add(dep.dateISO);
    }

    let cleanTiers: GroupDiscountTier[] = [];
    if (expDiscountEnabled) {
      const seen = new Set<number>();
      for (const tier of expDiscountTiers) {
        if (seen.has(tier.minSpots)) {
          const msg = `Hay dos niveles con ${tier.minSpots} cupos mínimos. Ajusta las cantidades para que cada nivel sea diferente.`;
          setExpDiscountError(msg);
          setExpFormError(msg);
          return;
        }
        seen.add(tier.minSpots);
      }
      cleanTiers = normalizeGroupDiscountTiers(expDiscountTiers);
    }

    const sortedDepartures = [...expDepartures].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
    const primaryDep =
      sortedDepartures.find((d) => !isDeparturePast(d.dateISO) && d.availableSpots > 0) ||
      sortedDepartures.find((d) => !isDeparturePast(d.dateISO)) ||
      sortedDepartures[sortedDepartures.length - 1];

    const normalizedCoverUrl = normalizeExternalMediaUrl(expImageUrl);
    if (normalizedCoverUrl && !isSafeMediaUrl(normalizedCoverUrl)) {
      const msg = 'El enlace de la foto de portada debe iniciar con https:// o ser un archivo subido.';
      setExpMediaError(msg);
      setExpFormError(msg);
      return;
    }
    const normalizedVideoUrl = normalizeExternalMediaUrl(expVideoUrl);
    if (normalizedVideoUrl && !isSafeMediaUrl(normalizedVideoUrl)) {
      const msg =
        'El enlace del video o red social debe iniciar con https:// (YouTube, Instagram, Facebook, TikTok, Vimeo, etc.).';
      setExpMediaError(msg);
      setExpFormError(msg);
      return;
    }

    const payload: Partial<Expedition> = {
      title: expTitle,
      subtitle: expSubtitle,
      ecosystem: expEcosystem,
      municipality: expMunicipality,
      altitudeMeters: Number(expAltitude),
      duration: expDuration,
      difficulty: expDifficulty,
      dateISO: primaryDep.dateISO,
      dateLabel: primaryDep.dateLabel || formatDateISOToSpanishLabel(primaryDep.dateISO),
      priceCOP: Number(expPrice),
      totalSpots: primaryDep.totalSpots,
      availableSpots: primaryDep.availableSpots,
      departures: sortedDepartures,
      groupDiscountTiers: cleanTiers,
      groupDiscountMinSpots: cleanTiers[0] ? cleanTiers[0].minSpots : null,
      groupDiscountPercent: cleanTiers[0] ? cleanTiers[0].percent : 0,
      minorDiscountPercent: expMinorDiscountEnabled
        ? Math.min(100, Math.max(1, Math.floor(Number(expMinorDiscountPercent) || 1)))
        : 0,
      minorMaxAge: Math.min(17, Math.max(1, Math.floor(Number(expMinorMaxAge) || 17))),
      ...normalizeExpeditionMealConfig(expMealEnabled, expMealOptions),
      guideId: expGuideId,
      meetingPoint: expMeetingPoint,
      imageUrl: normalizedCoverUrl || expImageUrl,
      videoUrl: normalizedVideoUrl,
      mediaGallery: expMediaGallery,
      featured: expFeatured,
      isPromo: expIsPromo,
      description: expDescription,
      includes: normalizeExpeditionIncludes(expIncludes),
      itinerary: normalizeExpeditionItinerary(expItinerary),
    };

    setExpSaving(true);
    try {
      const res = editingExpId
        ? await tribuApi.adminUpdateExpedition(editingExpId, payload)
        : await tribuApi.adminCreateExpedition(payload);
      onExpeditionsUpdated(res.expeditions);
      setNotice(editingExpId ? 'Expedición actualizada correctamente.' : 'Nueva expedición publicada.');
      resetExpForm();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar la expedición.';
      setExpFormError(msg);
      setExpDiscountError(msg);
    } finally {
      setExpSaving(false);
    }
  };

  // Guide specialty catalog & form helpers
  const configuredCatalog =
    Array.isArray(siteConfig.guideSpecialties) && siteConfig.guideSpecialties.length > 0
      ? siteConfig.guideSpecialties
      : getAvailableGuideSpecialties(guides, siteConfig.guideSpecialties);
  const availableSpecialties = Array.from(
    new Map(
      [...configuredCatalog, ...guideSpecialties]
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => [s.toLowerCase(), s])
    ).values()
  );

  const resetGuideForm = () => {
    setEditingGuideId(null);
    setGuideName('');
    setGuideRole('Líder de Expedición Comunitario');
    setGuideSpecialties([configuredCatalog[0] || 'Alta Montaña']);
    setSpecialtyError('');
    setGuideTerritory('Pasto · Nariño');
    setGuideYears(5);
    setGuideBio('');
    setGuidePhotoUrl('');
    setGuidePrivateRates({ ...DEFAULT_GUIDE_PRIVATE_RATES });
    setGuideDisabledRoutes([]);
    setGuideCustomSpecialtyRates([]);
    setNewCustomSpecLabel('');
    setNewCustomSpecRate('0');
    setGuideAllowCompanion(false);
  };

  const handleAddCustomSpecialtyRate = () => {
    setSpecialtyError('');
    const label = newCustomSpecLabel.trim().slice(0, 60);
    if (!label) {
      setSpecialtyError('Escribe el nombre de la especialidad adicional.');
      return;
    }
    if (guideCustomSpecialtyRates.length >= MAX_GUIDE_CUSTOM_SPECIALTIES) {
      setSpecialtyError(`Puedes agregar máximo ${MAX_GUIDE_CUSTOM_SPECIALTIES} especialidades adicionales.`);
      return;
    }
    if (guideCustomSpecialtyRates.some((item) => item.label.toLowerCase() === label.toLowerCase())) {
      setSpecialtyError('Esa especialidad adicional ya está en la lista.');
      return;
    }
    const parsedRate = Number(newCustomSpecRate);
    const dailyRateCOP = Number.isFinite(parsedRate) && parsedRate > 0
      ? Math.min(20000000, Math.round(parsedRate))
      : 0;
    const slug = label
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    const id = `spec-${slug || Date.now().toString(36)}-${guideCustomSpecialtyRates.length + 1}`;
    setGuideCustomSpecialtyRates((prev) => [...prev, { id, label, dailyRateCOP }]);
    setNewCustomSpecLabel('');
    setNewCustomSpecRate('0');
  };

  const handleToggleGuideSpecialty = (spec: string) => {
    setSpecialtyError('');
    setGuideSpecialties((prev) => {
      const exists = prev.some((item) => item.toLowerCase() === spec.toLowerCase());
      if (exists) {
        return prev.filter((item) => item.toLowerCase() !== spec.toLowerCase());
      }
      return [...prev, spec];
    });
  };

  const handleAddCatalogSpecialty = async () => {
    setSpecialtyError('');
    const clean = newSpecialtyInput.trim().slice(0, 60);
    if (!clean) {
      setSpecialtyError('Escribe el nombre de la nueva especialidad.');
      return;
    }
    const existing = configuredCatalog.find((s) => s.toLowerCase() === clean.toLowerCase());
    if (existing) {
      if (!guideSpecialties.some((s) => s.toLowerCase() === existing.toLowerCase())) {
        setGuideSpecialties((prev) => [...prev, existing]);
      }
      setNewSpecialtyInput('');
      return;
    }
    const nextCatalog = [...configuredCatalog, clean];
    setSpecialtyBusy(true);
    try {
      const res = await tribuApi.adminUpdateSiteConfig({ guideSpecialties: nextCatalog });
      onSiteConfigUpdated(res.siteConfig);
      setGuideSpecialties((prev) => [...prev, clean]);
      setNewSpecialtyInput('');
      setNotice(`Especialidad "${clean}" agregada al catálogo.`);
    } catch (err) {
      setSpecialtyError(err instanceof Error ? err.message : 'No se pudo agregar la especialidad.');
    } finally {
      setSpecialtyBusy(false);
    }
  };

  const handleRemoveCatalogSpecialty = async (spec: string) => {
    setSpecialtyError('');
    const nextCatalog = configuredCatalog.filter((s) => s.toLowerCase() !== spec.toLowerCase());
    if (nextCatalog.length === 0) {
      setSpecialtyError('Debe quedar al menos una especialidad disponible en el catálogo.');
      return;
    }
    setSpecialtyBusy(true);
    try {
      const res = await tribuApi.adminUpdateSiteConfig({ guideSpecialties: nextCatalog });
      onSiteConfigUpdated(res.siteConfig);
      setGuideSpecialties((prev) => {
        const filtered = prev.filter((s) => s.toLowerCase() !== spec.toLowerCase());
        return filtered.length > 0 ? filtered : [nextCatalog[0]];
      });
      setNotice(`Especialidad "${spec}" quitada del catálogo.`);
    } catch (err) {
      setSpecialtyError(err instanceof Error ? err.message : 'No se pudo quitar la especialidad.');
    } finally {
      setSpecialtyBusy(false);
    }
  };

  const handleSaveGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    setSpecialtyError('');
    if (guideSpecialties.length === 0) {
      setSpecialtyError('Selecciona al menos una especialidad para el líder de expedición.');
      return;
    }
    const cleanPhotoUrl = guidePhotoUrl.trim();
    if (cleanPhotoUrl && !isSafeMediaUrl(cleanPhotoUrl)) {
      setSpecialtyError('La URL de la foto del líder de expedición no es válida (usa una imagen subida o enlace https://).');
      return;
    }
    const payload: Partial<Guide> = {
      name: guideName,
      role: guideRole,
      specialty: guideSpecialties[0],
      specialties: guideSpecialties,
      territory: guideTerritory,
      yearsExperience: Number(guideYears),
      bio: guideBio,
      photoUrl: cleanPhotoUrl,
      privateRates: guidePrivateRates,
      disabledPrivateRoutes: guideDisabledRoutes,
      customSpecialtyRates: guideCustomSpecialtyRates
        .map((item) => ({
          ...item,
          label: item.label.trim().slice(0, 60),
          dailyRateCOP: Math.max(0, Math.round(Number(item.dailyRateCOP) || 0)),
        }))
        .filter((item) => item.label.length > 0),
      allowCompanion: guideAllowCompanion,
    };
    try {
      if (editingGuideId) {
        const res = await tribuApi.adminUpdateGuide(editingGuideId, payload);
        onGuidesUpdated(res.guides, res.expeditions);
        setNotice(
          perms.canManageAllGuides
            ? 'Líder de expedición actualizado (nombre sincronizado en sus expediciones).'
            : 'Tu perfil de líder de expedición se actualizó correctamente.'
        );
        if (perms.canManageAllGuides) {
          resetGuideForm();
        }
      } else {
        const res = await tribuApi.adminCreateGuide(payload);
        onGuidesUpdated(res.guides);
        if (!perms.canManageAllGuides && res.linkedGuideId) {
          setOverview((prev) =>
            prev ? { ...prev, linkedGuideId: res.linkedGuideId ?? null } : prev
          );
          setEditingGuideId(res.linkedGuideId);
          setNotice('Tu perfil de líder de expedición fue creado y vinculado a tu cuenta.');
        } else {
          setNotice('Nuevo líder de expedición agregado al directorio.');
          resetGuideForm();
        }
      }
    } catch (err) {
      setSpecialtyError(
        err instanceof Error ? err.message : 'No se pudo guardar el perfil del líder de expedición.'
      );
    }
  };

  // Product form helpers
  const resetProdForm = () => {
    setEditingProdId(null);
    setProdName('');
    setProdCategory('Artesanía');
    setProdOrigin('Pasto, Nariño');
    setProdArtisan('Taller comunitario');
    setProdPrice(65000);
    setProdStock(12);
    setProdVariants('Estándar');
    setProdImageUrl('/src/assets/images/shop_cafe_fique_1796165940307.jpg');
    setProdDescription('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    const payload = {
      name: prodName,
      category: prodCategory,
      origin: prodOrigin,
      artisan: prodArtisan,
      priceCOP: Number(prodPrice),
      stock: Number(prodStock),
      variants: prodVariants,
      imageUrl: prodImageUrl,
      description: prodDescription,
    };
    const res = editingProdId
      ? await tribuApi.adminUpdateProduct(editingProdId, payload)
      : await tribuApi.adminCreateProduct(payload);
    onProductsUpdated(res.products);
    setNotice(editingProdId ? 'Producto actualizado en la Tienda.' : 'Nuevo producto creado.');
    resetProdForm();
  };

  // Post edit/create
  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    if (editingPostId) {
      const res = await tribuApi.adminUpdatePost(editingPostId, {
        title: postTitle,
        category: postCategory,
        author: postAuthor,
        bodyText: postBody,
        imageUrl: postImageUrl,
        videoUrl: postVideoUrl,
        audioUrl: postAudioUrl,
        audioTitle: postAudioTitle,
      });
      onPostsUpdated(res.posts);
      setNotice('Publicación de comunidad actualizada.');
    } else {
      const res = await tribuApi.createPost({
        title: postTitle,
        category: postCategory,
        authorName: postAuthor,
        body: postBody,
        imageUrl: postImageUrl,
        videoUrl: postVideoUrl,
        audioUrl: postAudioUrl,
        audioTitle: postAudioTitle,
      });
      onPostsUpdated([res.post, ...posts]);
      setNotice('Nueva publicación creada en Comunidad.');
    }
    setEditingPostId(null);
    setPostTitle('');
    setPostBody('');
    setPostImageUrl('');
    setPostVideoUrl('');
    setPostAudioUrl('');
    setPostAudioTitle('');
  };

  if (statusLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center text-sm text-[#9AA59F]">
        Verificando permisos de administrador...
      </div>
    );
  }

  // Admin Gate (First-run Claim or Login)
  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 sm:px-6 py-16 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="flex justify-center pb-1">
            <BrandWordmark alt={siteConfig.brandName || 'Nariño Tribu'} className="h-10 sm:h-11" />
          </div>
          <p className="text-xs font-mono text-[#EAB344] inline-flex items-center gap-1.5">
            <Shield className="w-4 h-4" aria-hidden="true" />
            Panel de Administración
          </p>
          <h1 className="font-display text-3xl font-bold text-[#F3EFE6]">
            {needsSetup ? 'Configurar clave de administrador' : 'Acceso Administrador'}
          </h1>
          <p className="text-sm text-[#9AA59F]">
            {needsSetup
              ? 'Define una clave segura por única vez para administrar viajes, líderes de expedición, tienda, pagos, logotipo y fondo, o ingresa con tu cuenta de Google autorizada.'
              : 'Ingresa tu clave de administrador o continúa con tu cuenta de Google autorizada.'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-5">
          {authError && (
            <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          <button
            type="button"
            disabled={authBusy}
            onClick={handleGoogleAdminLogin}
            className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-lg bg-[#F3EFE6] text-[#0B0E0D] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-60"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
            </svg>
            Continuar con Google (Administrador)
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-1 border-t border-[#F3EFE6]/10" />
            <span className="px-3 text-[11px] font-mono text-[#9AA59F]">o con clave local</span>
            <div className="flex-1 border-t border-[#F3EFE6]/10" />
          </div>

          <form onSubmit={needsSetup ? handleClaimAdmin : handleAdminLogin} className="space-y-4">
            {!needsSetup && (
              <div>
                <label
                  htmlFor="admin-login-email"
                  className="block text-xs font-medium text-[#F3EFE6] mb-1.5"
                >
                  Correo electrónico (Sub-Principal o Colaborador · opcional para Principal)
                </label>
                <input
                  id="admin-login-email"
                  data-testid="admin-login-email"
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="colaborador@gmail.com (déjalo vacío si eres Principal)"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
              </div>
            )}

            <div>
              <label htmlFor="admin-pwd" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                {needsSetup ? 'Nueva clave de administrador (mín. 8 caracteres)' : 'Clave de acceso'}
              </label>
              <input
                id="admin-pwd"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
              />
            </div>

            {needsSetup && (
              <div>
                <label htmlFor="admin-pwd-2" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Confirmar clave de administrador
                </label>
                <input
                  id="admin-pwd-2"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Repite tu clave"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60"
            >
              {authBusy
                ? 'Verificando...'
                : needsSetup
                ? 'Guardar clave y abrir panel'
                : 'Ingresar al Panel Administrador'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Authenticated Admin Dashboard
  const inquiriesList = overview?.inquiries || [];
  const unreadSupportCount = inquiriesList.filter(
    (inq) => !inq.resolved && inq.unreadByAdmin
  ).length;
  const urgentUnreadInquiries = inquiriesList.filter(
    (inq) => !inq.resolved && inq.urgent && inq.unreadByAdmin
  );
  const pendingVerificationQueueCount =
    (overview?.reservations ?? []).filter((r) => r.status === 'Pendiente de pago').length +
    (overview?.orders ?? []).filter(
      (o) => o.status !== 'Cancelado' && o.paymentStatus !== 'Verificado'
    ).length;
  const newRegistrationsCount = perms.canViewPayments
    ? overview?.newRegistrationsCount || 0
    : 0;
  const handleMarkUsersSeen = () => {
    setOverview((prev) => (prev ? { ...prev, newRegistrationsCount: 0 } : prev));
    void tribuApi.adminMarkUsersSeen().catch(() => {});
  };

  const ALL_TABS: { id: AdminTab; label: string; icon: typeof CreditCard }[] = [
    { id: 'finanzas', label: 'Pagos y Reservas', icon: CreditCard },
    { id: 'escaner', label: 'Escáner QR', icon: ScanLine },
    { id: 'analitica', label: 'Analítica y Eventos', icon: BarChart3 },
    { id: 'soporte', label: 'Chat Soporte', icon: MessageCircle },
    { id: 'datos', label: perms.isGuide ? 'Base de datos' : 'Base de datos y Sheets', icon: Database },
    { id: 'viajes', label: 'Viajes', icon: Compass },
    { id: 'guias', label: 'Líderes de Expedición', icon: Users },
    { id: 'tienda', label: 'Tienda', icon: ShoppingBag },
    { id: 'comunidad', label: 'Comunidad', icon: MessageSquare },
    { id: 'territorio', label: 'Nuestro Territorio', icon: Mountain },
    { id: 'marca', label: 'Marca, Fondo y Quiénes Somos', icon: Palette },
    { id: 'seguridad', label: 'Acceso y Seguridad', icon: KeyRound },
  ];
  const TABS = ALL_TABS.filter((tab) => visibleTabIds.includes(tab.id));

  return (
    <div data-testid="admin-dashboard" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#F3EFE6]/10">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="admin-role-badge"
              className={`inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-0.5 rounded-md border ${
                currentRole === 'principal'
                  ? 'border-[#D99B26]/50 bg-[#D99B26]/12 text-[#EAB344]'
                  : currentRole === 'sub_principal'
                  ? 'border-[#3E9E6E]/45 bg-[#3E9E6E]/12 text-[#3E9E6E]'
                  : currentRole === 'guia'
                  ? 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200'
                  : 'border-[#F3EFE6]/20 bg-[#181F1C] text-[#F3EFE6]'
              }`}
            >
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              {getAdminRoleLabel(currentRole)}
            </span>
            {(overview?.currentAdminEmail || user?.email) && (
              <span className="text-xs font-mono text-[#9AA59F]">
                {overview?.currentAdminEmail || user?.email}
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6] flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span>Panel de Gestión</span>
            <BrandWordmark decorative className="h-8 sm:h-9" />
            <span className="sr-only">{siteConfig.brandName}</span>
          </h1>
          <p className="text-xs text-[#9AA59F]">{getAdminRoleSummary(currentRole)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {!perms.isGuide && (
            <div className="flex flex-col sm:items-end gap-1">
              <button
                type="button"
                data-testid="admin-save-cloud-btn"
                disabled={cloudSyncStatus.state === 'saving'}
                onClick={async () => {
                  const ok = await onSaveAllToCloud();
                  if (ok) {
                    setNotice(
                      'Todos los eventos, textos, imágenes, enlaces y ajustes quedaron guardados en la nube.'
                    );
                  }
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60 ${
                  cloudSyncStatus.state === 'error'
                    ? 'border border-red-400/60 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                    : 'bg-[#3E9E6E] text-[#0B0E0D] hover:bg-[#4BB680]'
                }`}
              >
                {cloudSyncStatus.state === 'saving' ? (
                  <Cloud className="w-4 h-4 animate-pulse" aria-hidden="true" />
                ) : (
                  <CloudUpload className="w-4 h-4" aria-hidden="true" />
                )}
                {cloudSyncStatus.state === 'saving'
                  ? 'Guardando en la nube...'
                  : !(cloudCanWrite || canWriteToCloud())
                  ? 'Conectar Google y guardar todo'
                  : 'Guardar todo en la nube'}
              </button>
              <span
                data-testid="admin-cloud-sync-status"
                className={`text-[11px] font-mono ${
                  cloudSyncStatus.state === 'error'
                    ? 'text-red-300'
                    : cloudSyncStatus.state === 'saved'
                    ? 'text-[#3E9E6E]'
                    : cloudSyncStatus.state === 'needs_google'
                    ? 'text-[#EAB344]'
                    : 'text-[#9AA59F]'
                }`}
              >
                {cloudSyncStatus.state === 'saving'
                  ? 'Sincronizando cambios...'
                  : cloudSyncStatus.state === 'saved' && cloudSyncStatus.lastSavedAt
                  ? `Guardado en la nube · ${new Date(cloudSyncStatus.lastSavedAt).toLocaleTimeString('es-CO', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : cloudSyncStatus.state === 'needs_google'
                  ? 'Inicia con Google para guardar en la nube'
                  : cloudSyncStatus.state === 'error'
                  ? formatCloudSyncError(cloudSyncStatus.errorMessage)
                  : 'Auto-guardado activo en la nube'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={async () => {
              await onLogout();
              setIsAdmin(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-semibold text-[#F3EFE6] hover:border-red-400/60 hover:text-red-300"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </div>

      {/* Real-time URGENTE Support Notification Banner */}
      {urgentUnreadInquiries.length > 0 && (
        <div
          data-testid="admin-urgent-alert-banner"
          role="alert"
          className="rounded-2xl border border-red-400/50 bg-gradient-to-r from-red-500/20 via-amber-500/15 to-[#181F1C] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/25 border border-red-400/40 text-red-200 animate-pulse">
              <BellRing className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500 text-white text-[10px] font-bold uppercase tracking-wider">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                  Notificación urgente ({urgentUnreadInquiries.length})
                </span>
                <span className="text-xs font-semibold text-[#F3EFE6]">
                  {urgentUnreadInquiries[0].name} · {urgentUnreadInquiries[0].topic}
                </span>
              </div>
              <p className="text-xs text-[#E4DFD3] line-clamp-1">
                {urgentUnreadInquiries[0].attachmentUrl
                  ? 'Adjuntó un comprobante multimedia · '
                  : ''}
                {urgentUnreadInquiries[0].message}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="admin-open-urgent-chat-btn"
            onClick={() => {
              setSelectedSupportInquiryId(urgentUnreadInquiries[0].id);
              setActiveTab('soporte');
              setNotice('');
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold shrink-0 transition-colors"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Abrir chat urgente
          </button>
        </div>
      )}

      {/* Real-time New User Registrations Banner (Principal & Sub-Principal) */}
      {perms.canViewPayments && newRegistrationsCount > 0 && (
        <div
          data-testid="admin-new-users-banner"
          role="status"
          className="rounded-2xl border border-[#D99B26]/55 bg-gradient-to-r from-[#D99B26]/18 via-[#181F1C] to-[#121715] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D99B26]/20 border border-[#D99B26]/45 text-[#EAB344]">
              <UserPlus className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#D99B26] text-[#0B0E0D] text-[10px] font-bold uppercase tracking-wider">
                  {newRegistrationsCount === 1
                    ? '1 usuario nuevo'
                    : `${newRegistrationsCount} usuarios nuevos`}
                </span>
                <span className="text-xs font-semibold text-[#F3EFE6]">
                  Nuevos registros en la plataforma
                </span>
              </div>
              <p className="text-xs text-[#E4DFD3]">
                Revisa quién se acaba de registrar. Si es necesario, el Administrador Principal puede bloquear el ingreso por número de cédula.
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="admin-open-new-users-btn"
            onClick={() => {
              setActiveTab('datos');
              setOpenUsersTabSignal((n) => n + 1);
              handleMarkUsersSeen();
              setNotice('');
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] hover:bg-[#EAB344] text-[#0B0E0D] text-xs font-bold shrink-0 transition-colors"
          >
            <Users className="w-4 h-4" aria-hidden="true" />
            Ver usuarios registrados
          </button>
        </div>
      )}

      {/* Tabs */}
      <nav aria-label="Secciones del panel administrador" className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          const isSupportTab = t.id === 'soporte';
          const isFinanceTab = t.id === 'finanzas';
          const isDataTab = t.id === 'datos';
          const showSupportBadge = isSupportTab && unreadSupportCount > 0;
          const showFinanceBadge = isFinanceTab && pendingVerificationQueueCount > 0;
          const showDataBadge = isDataTab && newRegistrationsCount > 0;
          const hasUrgent = isSupportTab && urgentUnreadInquiries.length > 0;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`admin-tab-${t.id}`}
              onClick={() => {
                setActiveTab(t.id);
                setNotice('');
              }}
              aria-pressed={active}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#D99B26] text-[#0B0E0D]'
                  : hasUrgent
                  ? 'border border-red-400/50 bg-red-500/15 text-red-100 hover:bg-red-500/25'
                  : showDataBadge
                  ? 'border border-[#D99B26]/55 bg-[#D99B26]/12 text-[#EAB344] hover:bg-[#D99B26]/20'
                  : 'border border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {t.label}
              {showFinanceBadge && (
                <span
                  data-testid="admin-finance-queue-badge"
                  aria-label={`${pendingVerificationQueueCount} pagos en cola de verificación`}
                  className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full font-mono text-[10px] font-bold tabular-nums ${
                    active
                      ? 'bg-[#0B0E0D] text-[#D99B26]'
                      : 'bg-red-500 text-white'
                  }`}
                >
                  {pendingVerificationQueueCount}
                </span>
              )}
              {showSupportBadge && (
                <span
                  data-testid="admin-support-unread-badge"
                  className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold ${
                    hasUrgent
                      ? 'bg-red-500 text-white animate-pulse'
                      : active
                      ? 'bg-[#0B0E0D] text-[#D99B26]'
                      : 'bg-[#3E9E6E] text-[#0B0E0D]'
                  }`}
                >
                  {unreadSupportCount}
                </span>
              )}
              {showDataBadge && (
                <span
                  data-testid="admin-new-users-badge"
                  aria-label={`${newRegistrationsCount} usuarios nuevos registrados`}
                  className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full font-mono text-[10px] font-bold tabular-nums ${
                    active
                      ? 'bg-[#0B0E0D] text-[#D99B26]'
                      : 'bg-[#D99B26] text-[#0B0E0D] animate-pulse'
                  }`}
                >
                  +{newRegistrationsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {notice && (
        <div
          data-testid="admin-notice"
          className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-3 flex items-center gap-2 text-xs text-[#F3EFE6]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#3E9E6E]" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: Pagos, Reservas, Compras, Cancelaciones */}
      {activeTab === 'finanzas' && perms.canViewPayments && overview && (
        <AdminFinanceTab
          reservations={overview.reservations}
          orders={overview.orders}
          inquiries={overview.inquiries}
          siteConfig={siteConfig}
          canEditDonationTypes={perms.canEditBrand}
          onSiteConfigUpdated={onSiteConfigUpdated}
          onReservationsUpdated={(reservations, updatedExps) => {
            setOverview((prev) => (prev ? { ...prev, reservations } : prev));
            if (Array.isArray(updatedExps) && updatedExps.length > 0) {
              onExpeditionsUpdated(updatedExps);
            }
            onReservationsSynced?.(reservations, updatedExps);
          }}
          onOrdersUpdated={(orders, updatedProds) => {
            setOverview((prev) => (prev ? { ...prev, orders } : prev));
            if (Array.isArray(updatedProds) && updatedProds.length > 0) {
              onProductsUpdated(updatedProds);
            }
            onOrdersSynced?.(orders, updatedProds);
          }}
          onInquiriesUpdated={(inquiries) =>
            setOverview((prev) => (prev ? { ...prev, inquiries } : prev))
          }
        />
      )}

      {/* TAB 1.2: Escáner QR de Asistencia para Guías y Administradores */}
      {activeTab === 'escaner' && overview && (
        <AdminQrScannerTab
          expeditions={expeditions}
          reservations={overview.reservations}
          users={overview.users || []}
          initialEventId={scannerEventId}
          onReservationsUpdated={(reservations) => {
            setOverview((prev) => (prev ? { ...prev, reservations } : prev));
            onReservationsSynced?.(reservations);
          }}
        />
      )}

      {/* TAB 1.5: Analítica del Año, Regleta y Comparativa de Eventos */}
      {activeTab === 'analitica' && perms.canViewAnalytics && overview && (
        <AdminAnalyticsTab
          initialBuckets={overview.analyticsBuckets || []}
          reservations={overview.reservations}
          orders={overview.orders}
          expeditions={expeditions}
          posts={posts}
          onBucketsUpdated={(analyticsBuckets) =>
            setOverview((prev) => (prev ? { ...prev, analyticsBuckets } : prev))
          }
        />
      )}

      {/* TAB 1A: Chat Directo Soporte Tribu + WhatsApp del Administrador */}
      {activeTab === 'soporte' && overview && (
        <AdminSupportChatTab
          inquiries={overview.inquiries}
          siteConfig={siteConfig}
          initialSelectedInquiryId={selectedSupportInquiryId}
          canEditWhatsapp={perms.canEditSupportWhatsapp}
          onInquiriesUpdated={(inquiries) =>
            setOverview((prev) => (prev ? { ...prev, inquiries } : prev))
          }
          onSiteConfigUpdated={(cfg) => {
            onSiteConfigUpdated(cfg);
            setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
          }}
          onMediaLibraryUpdated={(library) =>
            setOverview((prev) => (prev ? { ...prev, mediaLibrary: library } : prev))
          }
        />
      )}

      {/* TAB 1B: Base de datos exportable a Excel y Google Sheets */}
      {activeTab === 'datos' && overview && (
        <AdminDatabaseTab
          expeditions={expeditions}
          users={overview.users || []}
          reservations={overview.reservations}
          orders={overview.orders}
          siteConfig={siteConfig}
          eventWhatsappDispatches={overview.eventWhatsappDispatches}
          blockedDocuments={overview.blockedDocuments || []}
          canArchiveDatabase={perms.canArchiveDatabase}
          canModifyDatabase={perms.canModifyDatabase}
          canManageBlockedDocuments={perms.canManageStaff}
          currentAdminEmail={overview.currentAdminEmail || user?.email || overview.primaryAdminEmail}
          isGuideRole={perms.isGuide}
          newRegistrationsCount={newRegistrationsCount}
          openUsersTabSignal={openUsersTabSignal}
          onOpenScannerForEvent={(eventId) => {
            setScannerEventId(eventId);
            setActiveTab('escaner');
            setNotice('');
          }}
          onSiteConfigUpdated={(cfg) => {
            onSiteConfigUpdated(cfg);
            setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
          }}
          onEventWhatsappDispatchesUpdated={(dispatches) => {
            setOverview((prev) =>
              prev ? { ...prev, eventWhatsappDispatches: dispatches } : prev
            );
            if (canWriteToCloud()) {
              Object.values(dispatches || {}).forEach((dispatch) => {
                void saveWhatsappCampaignToCloud(dispatch);
              });
            }
          }}
          onBlockedDocumentsUpdated={(blockedDocuments) =>
            setOverview((prev) => (prev ? { ...prev, blockedDocuments } : prev))
          }
          onUsersUpdated={(users) =>
            setOverview((prev) => (prev ? { ...prev, users } : prev))
          }
          onMarkUsersSeen={handleMarkUsersSeen}
        />
      )}

      {/* TAB 2: Viajes / Expediciones */}
      {activeTab === 'viajes' && (
        <div className="space-y-8">
          {(perms.isPrincipal || perms.isSubPrincipal || perms.canEditBrand) && (
            <form
              onSubmit={handleSaveFirstTripDiscount}
              data-testid="admin-first-trip-discount-card"
              className="rounded-2xl border border-[#D99B26]/35 bg-[#121715] p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl border border-[#D99B26]/40 bg-[#D99B26]/12 flex items-center justify-center text-[#EAB344] shrink-0">
                    <Gift className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <h2 className="font-display text-lg font-bold text-[#F3EFE6]">
                      Bono de descuento por primer viaje
                    </h2>
                    <p className="text-xs text-[#9AA59F] leading-relaxed">
                      Aplica automáticamente a cada persona nueva al registrarse, válido únicamente para su{' '}
                      <strong className="text-[#F3EFE6]">cupo principal</strong> en su primera salida. Usa{' '}
                      <span className="font-mono text-[#F3EFE6]">0%</span> si deseas pausarlo temporalmente.
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center px-3 py-1 rounded-md border border-[#D99B26]/40 bg-[#0B0E0D] font-mono text-xs font-semibold text-[#EAB344] whitespace-nowrap self-start sm:self-center">
                  Activo: {normalizeFirstTripDiscountPercent(siteConfig.firstTripDiscountPercent)}%
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-4">
                  <label
                    htmlFor="admin-first-trip-percent"
                    className="block text-xs font-medium text-[#F3EFE6] mb-1"
                  >
                    Porcentaje de descuento (%)
                  </label>
                  <div className="relative">
                    <input
                      id="admin-first-trip-percent"
                      data-testid="admin-first-trip-percent-input"
                      type="number"
                      min={0}
                      max={90}
                      step={1}
                      value={firstTripDiscountInput}
                      onChange={(e) => {
                        setFirstTripDiscountInput(e.target.value);
                        setFirstTripError('');
                        setFirstTripFeedback('');
                      }}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] pl-3 pr-9 py-2.5 text-sm font-mono text-[#F3EFE6] tabular-nums"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-[#9AA59F]"
                    >
                      %
                    </span>
                  </div>
                </div>

                <div className="md:col-span-5 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2.5 space-y-0.5">
                  <p className="text-[11px] font-mono text-[#3E9E6E]">
                    Vista previa del mensaje al registrarse:
                  </p>
                  <p className="text-xs text-[#F3EFE6] leading-snug">
                    {Number(firstTripDiscountInput) > 0
                      ? `«Te ganaste un bono de descuento para tu primer salida con la tribu.» — ${Math.min(
                          90,
                          Math.max(0, Math.floor(Number(firstTripDiscountInput) || 0))
                        )}% OFF en cupo principal`
                      : 'Desactivado (no se mostrará bono al registrarse).'}
                  </p>
                </div>

                <div className="md:col-span-3">
                  <button
                    type="submit"
                    data-testid="admin-save-first-trip-btn"
                    disabled={firstTripSaving}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    {firstTripSaving ? 'Guardando...' : 'Guardar descuento'}
                  </button>
                </div>
              </div>

              {firstTripError && (
                <p role="alert" className="text-xs text-red-400">
                  {firstTripError}
                </p>
              )}
              {firstTripFeedback && (
                <p
                  data-testid="admin-first-trip-feedback"
                  className="text-xs text-[#6EE2A7] flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {firstTripFeedback}
                </p>
              )}
            </form>
          )}

          <form
            ref={expFormRef}
            onSubmit={handleSaveExpedition}
            className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                {editingExpId ? 'Editar expedición' : 'Agregar nueva expedición'}
              </h2>
              {editingExpId && (
                <button
                  type="button"
                  onClick={resetExpForm}
                  className="text-xs text-[#9AA59F] hover:text-[#F3EFE6] underline"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="exp-title" className="block text-xs text-[#9AA59F] mb-1">
                  Nombre del viaje
                </label>
                <input
                  id="exp-title"
                  type="text"
                  required
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="Ej. Cumbre Volcán Cumbal"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              <div>
                <label htmlFor="exp-eco" className="block text-xs text-[#9AA59F] mb-1">
                  Ecosistema
                </label>
                <select
                  id="exp-eco"
                  value={expEcosystem}
                  onChange={(e) => setExpEcosystem(e.target.value as Expedition['ecosystem'])}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="Páramo">Páramo</option>
                  <option value="Volcán">Volcán</option>
                  <option value="Laguna">Laguna</option>
                  <option value="Bosque de Niebla">Bosque de Niebla</option>
                  <option value="Cañón">Cañón</option>
                </select>
              </div>

              <div>
                <label htmlFor="exp-guide" className="block text-xs text-[#9AA59F] mb-1">
                  Líder de expedición asignado
                </label>
                <select
                  id="exp-guide"
                  value={expGuideId}
                  onChange={(e) => setExpGuideId(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  {guides.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="exp-price" className="block text-xs text-[#9AA59F] mb-1">
                  Precio por caminante (COP)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="exp-price"
                    type="number"
                    min={0}
                    value={expPrice}
                    onChange={(e) => setExpPrice(Number(e.target.value))}
                    className={`w-full rounded-lg border px-3 py-2 text-sm font-mono transition-colors ${
                      expIsPromo
                        ? 'border-[#FACC15]/60 bg-[#FACC15]/10 text-[#FACC15] font-semibold'
                        : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#F3EFE6]'
                    }`}
                  />
                  <button
                    type="button"
                    data-testid="admin-exp-promo-toggle"
                    aria-pressed={expIsPromo}
                    onClick={() => setExpIsPromo((prev) => !prev)}
                    className={`shrink-0 px-3 py-2 rounded-lg border text-xs font-bold tracking-wide transition-colors whitespace-nowrap ${
                      expIsPromo
                        ? 'border-[#FACC15] bg-[#FACC15] text-[#0B0E0D] hover:bg-[#FDE047]'
                        : 'border-[#FACC15]/40 bg-[#181F1C] text-[#FACC15] hover:bg-[#FACC15]/15'
                    }`}
                  >
                    {expIsPromo ? '✓ En PROMO' : 'Activar En PROMO'}
                  </button>
                </div>
                {expIsPromo && (
                  <p className="mt-1.5 text-xs font-mono text-[#FACC15] tabular-nums">
                    Vista pública: <span className="font-bold">{formatCOP(expPrice)}</span> ·{' '}
                    <span className="font-bold tracking-wide">En PROMO</span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="exp-mun" className="block text-xs text-[#9AA59F] mb-1">
                  Municipio
                </label>
                <input
                  id="exp-mun"
                  type="text"
                  value={expMunicipality}
                  onChange={(e) => setExpMunicipality(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              <div>
                <label htmlFor="exp-alt" className="block text-xs text-[#9AA59F] mb-1">
                  Altitud (m s.n.m.)
                </label>
                <input
                  id="exp-alt"
                  type="number"
                  value={expAltitude}
                  onChange={(e) => setExpAltitude(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                />
              </div>

              <div>
                <label htmlFor="exp-diff" className="block text-xs text-[#9AA59F] mb-1">
                  Dificultad
                </label>
                <select
                  id="exp-diff"
                  value={expDifficulty}
                  onChange={(e) => setExpDifficulty(e.target.value as Expedition['difficulty'])}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="Baja">Baja</option>
                  <option value="Media">Media</option>
                  <option value="Alta">Alta</option>
                </select>
              </div>
            </div>

            {/* Fechas de salida programadas (eventos recurrentes) */}
            <div
              data-testid="admin-departures-section"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#F3EFE6]">
                    Fechas de salida programadas ({expDepartures.length})
                  </p>
                  <p className="text-[11px] text-[#9AA59F]">
                    Agrega todas las repeticiones de esta ruta (por ejemplo dic, ene, feb). Cuando una
                    fecha pase, la expedición sigue visible con sus próximas salidas.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="add-departure-btn"
                  onClick={handleAddDeparture}
                  disabled={expDepartures.length >= MAX_EXPEDITION_DEPARTURES}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-45 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Agregar nueva fecha de salida
                </button>
              </div>

              <div className="space-y-2.5">
                {expDepartures.map((dep, idx) => {
                  const past = isDeparturePast(dep.dateISO);
                  return (
                    <div
                      key={dep.id || `dep-row-${idx}`}
                      data-testid={`departure-row-${idx}`}
                      className={`grid grid-cols-1 sm:grid-cols-[1fr_1fr_110px_110px_auto] gap-3 items-end rounded-lg border p-3 ${
                        past
                          ? 'border-[#F3EFE6]/8 bg-[#121715]/40 opacity-75'
                          : 'border-[#F3EFE6]/12 bg-[#121715]/80'
                      }`}
                    >
                      <div>
                        <label
                          htmlFor={`exp-dep-iso-${idx}`}
                          className="flex items-center justify-between text-xs text-[#9AA59F] mb-1"
                        >
                          <span>Salida {idx + 1} (fecha)</span>
                          <span
                            className={`text-[10px] font-mono ${
                              past ? 'text-[#9AA59F]' : 'text-[#3E9E6E]'
                            }`}
                          >
                            {past ? 'Pasada' : 'Próxima'}
                          </span>
                        </label>
                        <input
                          id={`exp-dep-iso-${idx}`}
                          type="date"
                          value={dep.dateISO}
                          onChange={(e) => handleUpdateDeparture(idx, 'dateISO', e.target.value)}
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`exp-dep-label-${idx}`}
                          className="block text-xs text-[#9AA59F] mb-1"
                        >
                          Etiqueta adicional (la fecha siempre se muestra)
                        </label>
                        <input
                          id={`exp-dep-label-${idx}`}
                          type="text"
                          value={dep.dateLabel}
                          onChange={(e) => handleUpdateDeparture(idx, 'dateLabel', e.target.value)}
                          placeholder="Ej. 20 Ene 2027 o Puente festivo"
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`exp-dep-total-${idx}`}
                          className="block text-xs text-[#9AA59F] mb-1"
                        >
                          Cupos totales
                        </label>
                        <input
                          id={`exp-dep-total-${idx}`}
                          type="number"
                          min={1}
                          value={dep.totalSpots}
                          onChange={(e) => handleUpdateDeparture(idx, 'totalSpots', e.target.value)}
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`exp-dep-avail-${idx}`}
                          className="block text-xs text-[#9AA59F] mb-1"
                        >
                          Disponibles
                        </label>
                        <input
                          id={`exp-dep-avail-${idx}`}
                          type="number"
                          min={0}
                          max={dep.totalSpots}
                          value={dep.availableSpots}
                          onChange={(e) => handleUpdateDeparture(idx, 'availableSpots', e.target.value)}
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                        />
                      </div>

                      {expDepartures.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveDeparture(idx)}
                          aria-label={`Eliminar fecha ${idx + 1}`}
                          className="h-[38px] px-3 rounded-lg border border-red-500/30 bg-red-950/30 text-xs font-medium text-red-300 hover:bg-red-950/60 inline-flex items-center justify-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Quitar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {expDepartureError && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                  {expDepartureError}
                </p>
              )}
            </div>

            {/* Descuentos grupales escalonados por cupos (solo configurable por administrador) */}
            <div
              data-testid="admin-discount-tiers-section"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#F3EFE6] cursor-pointer">
                  <input
                    id="exp-discount-enabled"
                    type="checkbox"
                    checked={expDiscountEnabled}
                    onChange={(e) => {
                      setExpDiscountEnabled(e.target.checked);
                      setExpDiscountError('');
                    }}
                    className="accent-[#D99B26]"
                  />
                  Ofrecer descuentos grupales por cantidad de cupos (solo lectura para caminantes)
                </label>
                {expDiscountEnabled && (
                  <button
                    type="button"
                    data-testid="add-discount-tier-btn"
                    onClick={handleAddDiscountTier}
                    disabled={expDiscountTiers.length >= MAX_GROUP_DISCOUNT_TIERS}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-45 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Agregar otro nivel de descuento
                  </button>
                )}
              </div>

              {expDiscountEnabled && (() => {
                const duplicateCounts = new Set<number>();
                const seen = new Set<number>();
                for (const t of expDiscountTiers) {
                  if (seen.has(t.minSpots)) duplicateCounts.add(t.minSpots);
                  seen.add(t.minSpots);
                }
                const maxDepSpots = expDepartures.reduce(
                  (max, d) => Math.max(max, d.totalSpots),
                  1
                );
                const sortedPreview = [...expDiscountTiers].sort((a, b) => a.minSpots - b.minSpots);
                const exceedsTotal = sortedPreview.filter((t) => t.minSpots > maxDepSpots);

                return (
                  <div className="space-y-3 pt-1">
                    <div className="space-y-2.5">
                      {expDiscountTiers.map((tier, idx) => (
                        <div
                          key={`discount-tier-row-${idx}`}
                          data-testid={`discount-tier-row-${idx}`}
                          className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end rounded-lg border border-[#F3EFE6]/10 bg-[#121715]/70 p-3"
                        >
                          <div>
                            <label
                              htmlFor={`exp-discount-min-${idx}`}
                              className="block text-xs text-[#9AA59F] mb-1"
                            >
                              Nivel {idx + 1}: A partir de cuántos cupos (mín. 2)
                            </label>
                            <input
                              id={`exp-discount-min-${idx}`}
                              type="number"
                              min={2}
                              value={tier.minSpots}
                              onChange={(e) =>
                                handleUpdateDiscountTier(idx, 'minSpots', e.target.value)
                              }
                              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`exp-discount-pct-${idx}`}
                              className="block text-xs text-[#9AA59F] mb-1"
                            >
                              Porcentaje de descuento (1% – 90%)
                            </label>
                            <input
                              id={`exp-discount-pct-${idx}`}
                              type="number"
                              min={1}
                              max={90}
                              value={tier.percent}
                              onChange={(e) =>
                                handleUpdateDiscountTier(idx, 'percent', e.target.value)
                              }
                              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                            />
                          </div>
                          {expDiscountTiers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDiscountTier(idx)}
                              aria-label={`Eliminar nivel ${idx + 1}`}
                              className="h-[38px] px-3 rounded-lg border border-red-500/30 bg-red-950/30 text-xs font-medium text-red-300 hover:bg-red-950/60 inline-flex items-center justify-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Quitar
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {duplicateCounts.size > 0 && (
                      <p className="text-xs text-red-400">
                        Hay niveles repetidos para {Array.from(duplicateCounts).join(', ')} cupos. Usa
                        cantidades diferentes en cada nivel.
                      </p>
                    )}

                    {expDiscountError && (
                      <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                        {expDiscountError}
                      </p>
                    )}

                    <div className="space-y-1 pt-1">
                      <p className="text-[11px] uppercase tracking-wider font-mono text-[#9AA59F]">
                        Vista previa de la escala ({sortedPreview.length}{' '}
                        {sortedPreview.length === 1 ? 'nivel' : 'niveles'})
                      </p>
                      {sortedPreview.map((tier, idx) => {
                        const previewPricing = calculateReservationPricing(expPrice, tier.minSpots, {
                          tiers: sortedPreview,
                        });
                        return (
                          <p
                            key={`preview-tier-${idx}-${tier.minSpots}`}
                            className="text-xs font-mono text-[#3E9E6E] tabular-nums"
                          >
                            · Desde {tier.minSpots} cupos: {tier.percent}% de descuento (
                            {formatCOP(previewPricing.totalCOP)} en lugar de{' '}
                            {formatCOP(previewPricing.subtotalCOP)}).
                          </p>
                        );
                      })}
                    </div>

                    {exceedsTotal.length > 0 && (
                      <p className="text-xs text-[#EAB344]">
                        Nota: hay niveles ({exceedsTotal.map((t) => `${t.minSpots} cupos`).join(', ')}) que
                        superan el máximo de cupos por salida ({maxDepSpots}).
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Descuento para menores de edad (opcional por evento) */}
            <div
              data-testid="admin-minor-discount-section"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#F3EFE6] cursor-pointer">
                <input
                  id="exp-minor-discount-enabled"
                  data-testid="admin-minor-discount-checkbox"
                  type="checkbox"
                  checked={expMinorDiscountEnabled}
                  onChange={(e) => setExpMinorDiscountEnabled(e.target.checked)}
                  className="accent-[#3E9E6E]"
                />
                Ofrecer descuento para menores de edad en este evento
              </label>

              {expMinorDiscountEnabled && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#F3EFE6]/10 bg-[#121715]/70 p-3">
                    <div>
                      <label
                        htmlFor="exp-minor-discount-pct"
                        className="block text-xs text-[#9AA59F] mb-1"
                      >
                        Porcentaje de descuento para menores (1% – 100%)
                      </label>
                      <input
                        id="exp-minor-discount-pct"
                        data-testid="admin-minor-discount-pct"
                        type="number"
                        min={1}
                        max={100}
                        value={expMinorDiscountPercent}
                        onChange={(e) =>
                          setExpMinorDiscountPercent(
                            Math.min(100, Math.max(1, Math.floor(Number(e.target.value) || 1)))
                          )
                        }
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="exp-minor-max-age"
                        className="block text-xs text-[#9AA59F] mb-1"
                      >
                        Edad máxima para aplicar descuento (1 – 17 años)
                      </label>
                      <input
                        id="exp-minor-max-age"
                        data-testid="admin-minor-max-age"
                        type="number"
                        min={1}
                        max={17}
                        value={expMinorMaxAge}
                        onChange={(e) =>
                          setExpMinorMaxAge(
                            Math.min(17, Math.max(1, Math.floor(Number(e.target.value) || 17)))
                          )
                        }
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                      />
                    </div>
                  </div>
                  <p className="text-xs font-mono text-[#3E9E6E] tabular-nums">
                    · Tarifa regular: {formatCOP(expPrice)} · Tarifa menor (≤ {expMinorMaxAge}{' '}
                    años):{' '}
                    {formatCOP(
                      Math.max(
                        0,
                        expPrice - Math.round((expPrice * expMinorDiscountPercent) / 100)
                      )
                    )}{' '}
                    (-{expMinorDiscountPercent}%).
                  </p>
                </div>
              )}
            </div>

            {/* Casilla de comida configurable por evento */}
            <div
              data-testid="admin-meal-config-section"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#F3EFE6] cursor-pointer">
                <input
                  id="exp-meal-enabled"
                  data-testid="admin-meal-enabled-checkbox"
                  type="checkbox"
                  checked={expMealEnabled}
                  onChange={(e) => setExpMealEnabled(e.target.checked)}
                  className="accent-[#D99B26]"
                />
                Activar casilla de comida en este evento (menú personalizado)
              </label>

              {expMealEnabled ? (
                <div className="space-y-3 pt-1">
                  <p className="text-[11px] text-[#9AA59F]">
                    Agrega o quita las opciones del menú disponibles en este recorrido. Solo estas
                    opciones aparecerán en la casilla de comida al reservar.
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {expMealOptions.map((opt) => (
                      <span
                        key={opt}
                        data-testid={`admin-meal-chip-${opt}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/40 bg-[#D99B26]/12 px-2.5 py-1 text-xs text-[#F3EFE6]"
                      >
                        <span>{opt}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpMealOptions((prev) => prev.filter((item) => item !== opt))
                          }
                          aria-label={`Quitar opción de comida ${opt}`}
                          className="text-[#EAB344] hover:text-red-300"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    {expMealOptions.length === 0 && (
                      <span className="text-xs text-[#EAB344]">
                        Agrega al menos una opción de menú para este evento.
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      data-testid="admin-meal-option-input"
                      value={newMealOptionInput}
                      onChange={(e) => setNewMealOptionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = newMealOptionInput.trim().slice(0, 80);
                          if (!clean) return;
                          setExpMealOptions((prev) =>
                            prev.some((m) => m.toLowerCase() === clean.toLowerCase())
                              ? prev
                              : [...prev, clean]
                          );
                          setNewMealOptionInput('');
                        }
                      }}
                      placeholder="Ej. Trucha a la plancha, Pollo campesino, Vegetariano..."
                      aria-label="Nueva opción de comida para este evento"
                      className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                    />
                    <button
                      type="button"
                      data-testid="admin-meal-option-add-btn"
                      onClick={() => {
                        const clean = newMealOptionInput.trim().slice(0, 80);
                        if (!clean) return;
                        setExpMealOptions((prev) =>
                          prev.some((m) => m.toLowerCase() === clean.toLowerCase())
                            ? prev
                            : [...prev, clean]
                        );
                        setNewMealOptionInput('');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 px-3.5 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Agregar opción
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#9AA59F]">
                  Desactivada: en esta salida no se mostrará la casilla de comida al momento de
                  reservar.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input
                type="text"
                value={expSubtitle}
                onChange={(e) => setExpSubtitle(e.target.value)}
                placeholder="Subtítulo breve"
                aria-label="Subtítulo breve"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
              />
              <input
                type="text"
                value={expMeetingPoint}
                onChange={(e) => setExpMeetingPoint(e.target.value)}
                placeholder="Punto de encuentro y hora"
                aria-label="Punto de encuentro"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
              />
            </div>

            <WhatsAppTextarea
              testId="admin-exp-description-editor"
              label="Descripción del evento"
              rows={8}
              value={expDescription}
              onChange={setExpDescription}
              placeholder="Pega o escribe la descripción tal cual la compartes en WhatsApp (se conservan saltos de línea, espacios, *negritas*, _cursivas_, ~tachado~ y listas)..."
              ariaLabel="Descripción de la expedición"
            />

            <div className="space-y-4 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D]/70 p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor="exp-image-url" className="block text-xs text-[#9AA59F]">
                    Foto de portada (subir archivo o pegar URL)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <AdminMediaUploader
                      accept="image"
                      compact
                      label="Subir foto (máx. 5 MB)"
                      onUploaded={(asset, lib) => {
                        setExpImageUrl(asset.url);
                        setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                      }}
                    />
                  </div>
                  <input
                    id="exp-image-url"
                    type="text"
                    value={expImageUrl}
                    onChange={(e) => {
                      setExpImageUrl(e.target.value);
                      setExpMediaError('');
                    }}
                    placeholder="https://... o imagen subida"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] font-mono"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="exp-video-url" className="block text-xs text-[#9AA59F]">
                    Video o red social principal (YouTube, Instagram, Facebook, TikTok, Vimeo o MP4)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <AdminMediaUploader
                      accept="video"
                      compact
                      label="Subir video (máx. 15 MB)"
                      onUploaded={(asset, lib) => {
                        setExpVideoUrl(asset.url);
                        setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                      }}
                    />
                  </div>
                  <input
                    id="exp-video-url"
                    data-testid="admin-exp-video-url-input"
                    type="text"
                    value={expVideoUrl}
                    onChange={(e) => {
                      setExpVideoUrl(e.target.value);
                      setExpMediaError('');
                    }}
                    placeholder="https://youtube.com/..., instagram.com/reel/..., facebook.com/..."
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] font-mono"
                  />
                </div>
              </div>

              {/* Galería de enlaces de redes sociales, videos y fotos */}
              <div
                data-testid="admin-exp-media-gallery"
                className="pt-3 border-t border-[#F3EFE6]/10 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#F3EFE6] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" />
                    Galería de videos, fotos y redes sociales en los detalles ({expMediaGallery.length}/12)
                  </p>
                  <AdminMediaUploader
                    accept="both"
                    compact
                    label="Subir foto/video a galería"
                    onUploaded={(asset, lib) => {
                      setExpMediaGallery((prev) =>
                        prev.length >= 12
                          ? prev
                          : [
                              ...prev,
                              {
                                id: `media-${Date.now().toString(36)}`,
                                url: asset.url,
                                kind: asset.kind === 'video' ? 'video' : 'image',
                                title: asset.name,
                              },
                            ]
                      );
                      setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                    }}
                  />
                </div>

                <p className="text-[11px] text-[#9AA59F]">
                  Pega cualquier enlace de YouTube, Facebook, Instagram, TikTok, Vimeo, X o imagen/video directo para mostrarlo dentro de los detalles del evento.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                  <input
                    type="text"
                    data-testid="admin-exp-media-url-input"
                    value={newMediaUrl}
                    onChange={(e) => {
                      setNewMediaUrl(e.target.value);
                      setExpMediaError('');
                    }}
                    placeholder="https://youtube.com/watch?v=... · instagram.com/reel/... · facebook.com/..."
                    aria-label="Enlace de red social, video o imagen"
                    className="md:col-span-5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] font-mono"
                  />
                  <input
                    type="text"
                    data-testid="admin-exp-media-title-input"
                    value={newMediaTitle}
                    onChange={(e) => setNewMediaTitle(e.target.value)}
                    placeholder="Título o nota opcional (ej. Resumen en Instagram)"
                    aria-label="Título opcional del enlace"
                    className="md:col-span-3 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                  <select
                    value={newMediaKind}
                    onChange={(e) => setNewMediaKind(e.target.value as ExpeditionMediaItem['kind'])}
                    aria-label="Tipo de contenido"
                    className="md:col-span-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                  >
                    <option value="auto">Auto detectar</option>
                    <option value="social">Red social / Video</option>
                    <option value="image">Imagen</option>
                  </select>
                  <button
                    type="button"
                    data-testid="admin-exp-media-add-btn"
                    onClick={handleAddMediaGalleryItem}
                    className="md:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Agregar enlace
                  </button>
                </div>

                {expMediaError && (
                  <p role="alert" className="text-xs text-red-300">
                    {expMediaError}
                  </p>
                )}

                {expMediaGallery.length > 0 && (
                  <ul className="space-y-2">
                    {expMediaGallery.map((item) => {
                      const info = resolveSocialMediaEmbed(item.url, item.kind);
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[#F3EFE6]/10 bg-[#121715] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[#F3EFE6] font-medium truncate">
                              <span className="text-[#EAB344]">{info.platformLabel}</span>
                              {item.title ? ` · ${item.title}` : ''}
                            </p>
                            <p className="text-[11px] font-mono text-[#9AA59F] truncate">
                              {item.url}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {info.canonicalUrl.startsWith('https://') && (
                              <a
                                href={info.canonicalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Abrir ${info.platformLabel}`}
                                className="p-1.5 rounded-md border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#EAB344]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveMediaGalleryItem(item.id)}
                              aria-label="Quitar enlace de la galería"
                              className="p-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-950/50"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="pt-2 border-t border-[#F3EFE6]/10">
                <label className="inline-flex items-center gap-2 text-xs text-[#F3EFE6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expFeatured}
                    onChange={(e) => setExpFeatured(e.target.checked)}
                    className="accent-[#D99B26]"
                  />
                  <span>
                    Destacar en póster de portada{' '}
                    <span className="font-mono text-[#9AA59F]">
                      (puedes elegir 2 o más · {expeditions.filter((e) => e.featured).length} en portada)
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {expFormError && (
              <p
                role="alert"
                data-testid="admin-exp-form-error"
                className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded-lg px-3.5 py-2.5"
              >
                {expFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={expSaving}
              data-testid="admin-exp-submit-btn"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
            >
              {editingExpId ? <Save className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
              {expSaving
                ? 'Guardando...'
                : editingExpId
                ? 'Guardar cambios del viaje'
                : 'Publicar expedición'}
            </button>
          </form>

          {/* List of expeditions (chronological order; past events preserved in grayscale tones) */}
          {(() => {
            const orderedAdminExpeditions = sortExpeditionsChronologically(expeditions);
            const pastCount = orderedAdminExpeditions.filter((e) => isExpeditionPast(e)).length;
            const activeCount = orderedAdminExpeditions.length - pastCount;
            return (
              <div className="space-y-3" data-testid="admin-expeditions-list">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#9AA59F] px-1">
                  <span>
                    Orden cronológico por próxima fecha activa ·{' '}
                    <span className="text-[#3E9E6E]">{activeCount} activas en ventas</span>
                    {pastCount > 0 && (
                      <>
                        {' '}·{' '}
                        <span className="text-zinc-400">
                          {pastCount}{' '}
                          {pastCount === 1
                            ? 'fecha pasada (oculta en ventas)'
                            : 'fechas pasadas (ocultas en ventas)'}
                        </span>
                      </>
                    )}
                  </span>
                </div>

                {orderedAdminExpeditions.map((exp) => {
                  const isPast = isExpeditionPast(exp);
                  const upcomingDeps = getBookableDepartures(exp);
                  const openUpcomingDeps = upcomingDeps.filter((d) => d.availableSpots > 0);
                  const allDeps = getExpeditionDepartures(exp);
                  return (
                    <div
                      key={exp.id}
                      data-testid={`admin-exp-card-${exp.id}`}
                      data-past={isPast ? 'true' : 'false'}
                      data-date-iso={exp.dateISO}
                      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all ${
                        isPast
                          ? 'border-zinc-700/60 bg-zinc-900/75 text-zinc-400 grayscale opacity-80 hover:opacity-100'
                          : 'border-[#F3EFE6]/10 bg-[#121715]'
                      }`}
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {exp.imageUrl && (
                          <div
                            className={`w-14 h-14 rounded-lg overflow-hidden shrink-0 border ${
                              isPast
                                ? 'border-zinc-700/70 bg-zinc-800'
                                : 'border-[#F3EFE6]/12 bg-[#0B0E0D]'
                            }`}
                          >
                            <SafeImage
                              src={exp.imageUrl}
                              alt={exp.title}
                              className={`w-full h-full object-cover ${
                                isPast ? 'grayscale brightness-75' : ''
                              }`}
                            />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isPast && (
                              <span
                                data-testid={`admin-exp-past-badge-${exp.id}`}
                                className="inline-flex items-center px-2 py-0.5 rounded-md border border-zinc-600/70 bg-zinc-800 text-[10px] font-mono uppercase tracking-wide text-zinc-300"
                              >
                                Fecha pasada · Oculto en ventas
                              </span>
                            )}
                            <p
                              className={`text-xs font-mono ${
                                isPast ? 'text-zinc-400' : 'text-[#EAB344]'
                              }`}
                            >
                              {exp.ecosystem} ·{' '}
                              {formatDepartureDisplayDate(exp.dateISO, exp.dateLabel).fullText}
                              {openUpcomingDeps.length > 1
                                ? ` (+${openUpcomingDeps.length - 1} ${
                                    openUpcomingDeps.length - 1 === 1 ? 'fecha más' : 'fechas más'
                                  })`
                                : upcomingDeps.length > 1
                                ? ` (+${upcomingDeps.length - 1} ${
                                    upcomingDeps.length - 1 === 1 ? 'fecha más' : 'fechas más'
                                  })`
                                : allDeps.length > 1
                                ? ` (${allDeps.length} fechas registradas)`
                                : ''}{' '}
                              · Líder de Expedición: {exp.guideName} {exp.featured ? '· ★ Portada' : ''}
                            </p>
                          </div>
                          <h3
                            className={`font-display text-base font-bold ${
                              isPast ? 'text-zinc-300' : 'text-[#F3EFE6]'
                            }`}
                          >
                            {exp.title}
                          </h3>
                          {isPast && (
                            <p className="text-[11px] text-zinc-400">
                              Sin fecha futura activa. Haz clic en <span className="text-zinc-200 font-semibold">Editar</span> y agrega una fecha posterior a hoy para volver a mostrarlo en ventas.
                            </p>
                          )}
                          <p
                            className={`text-xs font-mono tabular-nums ${
                              isPast ? 'text-zinc-500' : 'text-[#9AA59F]'
                            }`}
                          >
                            <span
                              className={
                                exp.isPromo && !isPast
                                  ? 'text-[#FACC15] font-semibold'
                                  : undefined
                              }
                            >
                              {formatCOP(exp.priceCOP)}
                              {exp.isPromo ? ' · En PROMO' : ''}
                            </span>{' '}
                            · {exp.availableSpots}/{exp.totalSpots} cupos ·{' '}
                            {exp.municipality}
                            {(() => {
                              const tiers = getExpeditionDiscountTiers(exp);
                              if (tiers.length === 0) return null;
                              return (
                                <span className={isPast ? 'text-zinc-500' : 'text-[#3E9E6E]'}>
                                  {' '}
                                  · Desc. grupal:{' '}
                                  {tiers.map((t) => `${t.percent}% (${t.minSpots}+)`).join(' · ')}
                                </span>
                              );
                            })()}
                            {exp.minorDiscountPercent && exp.minorDiscountPercent > 0 ? (
                              <span className={isPast ? 'text-zinc-500' : 'text-[#EAB344]'}>
                                {' '}
                                · Menores: -{exp.minorDiscountPercent}% (≤ {exp.minorMaxAge || 17} años)
                              </span>
                            ) : null}
                            {(() => {
                              const mCfg = getExpeditionMealConfig(exp);
                              return mCfg.mealEnabled ? (
                                <span className={isPast ? 'text-zinc-500' : 'text-[#9AA59F]'}>
                                  {' '}
                                  · Comida: {mCfg.mealOptions.length}{' '}
                                  {mCfg.mealOptions.length === 1 ? 'opción' : 'opciones'}
                                </span>
                              ) : (
                                <span className={isPast ? 'text-zinc-600' : 'text-[#9AA59F]/70'}>
                                  {' '}· Sin comida
                                </span>
                              );
                            })()}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          data-testid={`admin-toggle-promo-${exp.id}`}
                          aria-pressed={Boolean(exp.isPromo)}
                          onClick={async () => {
                            setExpFormError('');
                            try {
                              const nextPromo = !exp.isPromo;
                              const res = await tribuApi.adminUpdateExpedition(exp.id, {
                                isPromo: nextPromo,
                              });
                              onExpeditionsUpdated(res.expeditions);
                              if (editingExpId === exp.id) setExpIsPromo(nextPromo);
                              setNotice(
                                nextPromo
                                  ? `"${exp.title}" marcado como En PROMO (valor en amarillo).`
                                  : `Etiqueta En PROMO desactivada en "${exp.title}".`
                              );
                            } catch (err) {
                              setExpFormError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo actualizar la expedición.'
                              );
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                            isPast
                              ? 'border-zinc-700 bg-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500'
                              : exp.isPromo
                              ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15] hover:bg-[#FACC15]/25'
                              : 'border-[#F3EFE6]/15 bg-[#181F1C] text-[#9AA59F] hover:text-[#FACC15] hover:border-[#FACC15]/50'
                          }`}
                        >
                          {exp.isPromo ? '★ En PROMO' : 'En PROMO'}
                        </button>
                        <button
                          type="button"
                          data-testid={`admin-toggle-featured-${exp.id}`}
                          onClick={async () => {
                            setExpFormError('');
                            try {
                              const nextFeatured = !exp.featured;
                              const res = await tribuApi.adminUpdateExpedition(exp.id, {
                                featured: nextFeatured,
                              });
                              onExpeditionsUpdated(res.expeditions);
                              if (editingExpId === exp.id) setExpFeatured(nextFeatured);
                              setNotice(
                                nextFeatured
                                  ? `"${exp.title}" agregado al póster de portada.`
                                  : `"${exp.title}" retirado del póster de portada.`
                              );
                            } catch (err) {
                              setExpFormError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo actualizar la expedición.'
                              );
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                            isPast
                              ? 'border-zinc-700 bg-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500'
                              : exp.featured
                              ? 'border-[#D99B26]/60 bg-[#D99B26]/15 text-[#EAB344] hover:bg-[#D99B26]/25'
                              : 'border-[#F3EFE6]/15 bg-[#181F1C] text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#D99B26]/50'
                          }`}
                        >
                          {exp.featured ? '★ En portada' : '☆ Destacar'}
                        </button>
                        <button
                          type="button"
                          data-testid={`admin-edit-exp-${exp.id}`}
                          onClick={() => startEditExp(exp)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            isPast
                              ? 'border-zinc-500/80 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                              : 'border-[#F3EFE6]/15 bg-[#181F1C] text-[#F3EFE6] hover:border-[#D99B26]'
                          }`}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setExpFormError('');
                            try {
                              const res = await tribuApi.adminDeleteExpedition(exp.id);
                              onExpeditionsUpdated(res.expeditions);
                              if (canWriteToCloud()) {
                                void recordAdminTombstoneInCloud('expeditions', exp.id);
                              }
                              if (editingExpId === exp.id) resetExpForm();
                              setNotice('Expedición eliminada.');
                            } catch (err) {
                              setExpFormError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo eliminar la expedición.'
                              );
                            }
                          }}
                          aria-label={`Eliminar ${exp.title}`}
                          className={`p-2 rounded-lg border transition-colors ${
                            isPast
                              ? 'border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                              : 'border-red-500/30 text-red-300 hover:bg-red-950/50'
                          }`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 3: Líderes de Expedición */}
      {activeTab === 'guias' && (
        <div className="space-y-8">
          {!perms.canManageAllGuides && (
            <div
              data-testid="guides-editor-notice"
              className="rounded-xl border border-[#D99B26]/35 bg-[#121715] px-5 py-4 text-xs text-[#9AA59F] leading-relaxed"
            >
              {myLinkedGuide ? (
                <>
                  <strong className="text-[#EAB344]">Tu perfil de líder de expedición asignado:</strong>{' '}
                  <strong className="text-[#F3EFE6]">{myLinkedGuide.name}</strong>. Puedes
                  organizar tu biografía, territorio, experiencia, especialidades y tarifas
                  privadas, pero no modificar ni eliminar a otros líderes de expedición.
                </>
              ) : (
                <>
                  <strong className="text-[#EAB344]">Organiza tu perfil de líder de expedición:</strong> aún no
                  tienes un perfil vinculado. Completa el formulario para crear tu propio perfil de
                  líder de expedición (quedará enlazado automáticamente a tu cuenta).
                </>
              )}
            </div>
          )}

          <form
            onSubmit={handleSaveGuide}
            className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                {!perms.canManageAllGuides
                  ? myLinkedGuide
                    ? `Organizar mi perfil de líder de expedición · ${myLinkedGuide.name}`
                    : 'Crear mi perfil de líder de expedición'
                  : editingGuideId
                  ? 'Editar perfil de líder de expedición'
                  : 'Agregar líder de expedición'}
              </h2>
              {perms.canManageAllGuides && editingGuideId && (
                <button
                  type="button"
                  onClick={resetGuideForm}
                  className="text-xs text-[#9AA59F] underline"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            {/* Foto de perfil del líder de expedición */}
            <div className="rounded-xl border border-[#D99B26]/25 bg-[#0B0E0D]/80 p-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
              <div className="w-20 aspect-[4/5] rounded-xl overflow-hidden border border-[#D99B26]/45 bg-[#181F1C] shrink-0 flex items-center justify-center">
                {guidePhotoUrl.trim() && isSafeMediaUrl(guidePhotoUrl.trim()) ? (
                  <SafeImage
                    src={guidePhotoUrl.trim()}
                    alt={guideName || 'Foto del líder de expedición'}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="font-display text-lg font-bold text-[#EAB344]/85">
                    {(guideName || 'NT')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase() || '')
                      .join('') || 'NT'}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 w-full">
                <div>
                  <label htmlFor="guide-photo-url" className="block text-xs font-medium text-[#F3EFE6]">
                    Foto del líder de expedición (tarjeta vertical)
                  </label>
                  <p className="text-[11px] text-[#9AA59F]">
                    Sube un retrato vertical o pega una URL segura para mostrar en la cartelera de líderes de expedición.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminMediaUploader
                    accept="image"
                    compact
                    defaultCropPreset="3:4"
                    label="Subir foto (máx. 5 MB)"
                    uploadFn={tribuApi.adminUploadGuidePhoto}
                    onUploaded={(asset, lib) => {
                      setGuidePhotoUrl(asset.url);
                      setSpecialtyError('');
                      setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                    }}
                  />
                  {guidePhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setGuidePhotoUrl('')}
                      className="px-3 py-2 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-950/30 transition-colors"
                    >
                      Quitar foto
                    </button>
                  )}
                </div>
                <input
                  id="guide-photo-url"
                  data-testid="admin-guide-photo-url"
                  type="text"
                  value={guidePhotoUrl}
                  onChange={(e) => {
                    setGuidePhotoUrl(e.target.value);
                    setSpecialtyError('');
                  }}
                  placeholder="https://... o imagen subida"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="guide-name" className="block text-xs text-[#9AA59F] mb-1">
                  Nombre completo del líder de expedición
                </label>
                <input
                  id="guide-name"
                  type="text"
                  required
                  value={guideName}
                  onChange={(e) => setGuideName(e.target.value)}
                  placeholder="Ej. Mateo Jojoa"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="guide-role" className="block text-xs text-[#9AA59F] mb-1">
                  Rol
                </label>
                <input
                  id="guide-role"
                  type="text"
                  value={guideRole}
                  onChange={(e) => setGuideRole(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="guide-ter" className="block text-xs text-[#9AA59F] mb-1">
                  Territorio
                </label>
                <input
                  id="guide-ter"
                  type="text"
                  value={guideTerritory}
                  onChange={(e) => setGuideTerritory(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="guide-yrs" className="block text-xs text-[#9AA59F] mb-1">
                  Años de experiencia
                </label>
                <input
                  id="guide-yrs"
                  type="number"
                  min={1}
                  value={guideYears}
                  onChange={(e) => setGuideYears(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                />
              </div>
            </div>

            {/* Selector múltiple + gestor de catálogo de especialidades */}
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D]/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#F3EFE6]">
                    Especialidades del líder de expedición (puedes seleccionar varias)
                  </p>
                  <p className="text-[11px] text-[#9AA59F]">
                    Haz clic para marcar o desmarcar especialidades conjuntas, o usa × para quitar del catálogo.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-[#EAB344]">
                  {guideSpecialties.length}{' '}
                  {guideSpecialties.length === 1 ? 'seleccionada' : 'seleccionadas'}
                </span>
              </div>

              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Especialidades del líder de expedición"
              >
                {availableSpecialties.map((spec) => {
                  const selected = guideSpecialties.some(
                    (s) => s.toLowerCase() === spec.toLowerCase()
                  );
                  return (
                    <div
                      key={spec}
                      className={`inline-flex items-center rounded-lg border transition-colors ${
                        selected
                          ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#F3EFE6]'
                          : 'border-[#F3EFE6]/15 bg-[#121715] text-[#9AA59F] hover:border-[#F3EFE6]/30'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`guide-specialty-toggle-${spec}`}
                        aria-pressed={selected}
                        onClick={() => handleToggleGuideSpecialty(spec)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                      >
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                        )}
                        <span>{spec}</span>
                      </button>
                      {perms.canManageAllGuides && (
                        <button
                          type="button"
                          data-testid={`guide-specialty-delete-${spec}`}
                          disabled={specialtyBusy}
                          onClick={() => void handleRemoveCatalogSpecialty(spec)}
                          aria-label={`Quitar especialidad ${spec} del catálogo`}
                          title={`Quitar "${spec}" del catálogo`}
                          className="pr-2 pl-1 py-1.5 text-[#9AA59F] hover:text-red-300 border-l border-[#F3EFE6]/10 disabled:opacity-50"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {perms.canManageAllGuides && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    data-testid="guide-specialty-new-input"
                    value={newSpecialtyInput}
                    onChange={(e) => {
                      setNewSpecialtyInput(e.target.value);
                      setSpecialtyError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddCatalogSpecialty();
                      }
                    }}
                    placeholder="Nueva especialidad (ej. Botánica de Páramo, Escalada, Primeros Auxilios)"
                    aria-label="Nueva especialidad de líder de expedición"
                    className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                  <button
                    type="button"
                    data-testid="guide-specialty-add-btn"
                    disabled={specialtyBusy}
                    onClick={() => void handleAddCatalogSpecialty()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 px-3.5 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Agregar especialidad
                  </button>
                </div>
              )}

              {specialtyError && (
                <p role="alert" className="text-xs text-red-300">
                  {specialtyError}
                </p>
              )}
            </div>

            {/* Tarifas por día para rutas privadas */}
            <div className="rounded-xl border border-[#D99B26]/25 bg-[#0B0E0D]/70 p-4 space-y-3">
              <div>
                <p className="text-xs font-semibold text-[#EAB344]">
                  Tarifas por día para contratación en rutas privadas (COP)
                </p>
                <p className="text-[11px] text-[#9AA59F]">
                  Define el costo diario de este líder de expedición según el tipo de ruta. Al contratar varios días, el valor suma automáticamente por cada día adicional.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {PRIVATE_GUIDE_ROUTES.filter((rt) => !guideDisabledRoutes.includes(rt.id)).map((rt) => (
                  <div
                    key={rt.id}
                    data-testid={`admin-guide-route-card-${rt.id}`}
                    className="rounded-lg border border-[#F3EFE6]/12 bg-[#121715] p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`guide-rate-${rt.id}`}
                        className="text-xs text-[#9AA59F] truncate"
                      >
                        {rt.label} ($ COP / día)
                      </label>
                      <button
                        type="button"
                        data-testid={`admin-guide-route-remove-${rt.id}`}
                        onClick={() =>
                          setGuideDisabledRoutes((prev) =>
                            prev.includes(rt.id) ? prev : [...prev, rt.id]
                          )
                        }
                        title={`Quitar tarifa de ${rt.label}`}
                        aria-label={`Quitar tarifa de ${rt.label}`}
                        className="p-1 rounded-md border border-red-500/35 text-red-300 hover:bg-red-950/40 transition-colors shrink-0"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                    <input
                      id={`guide-rate-${rt.id}`}
                      data-testid={`admin-guide-rate-${rt.id}`}
                      type="number"
                      min={20000}
                      step={5000}
                      value={guidePrivateRates[rt.id]}
                      onChange={(e) =>
                        setGuidePrivateRates((prev) => ({
                          ...prev,
                          [rt.id]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                    />
                  </div>
                ))}
              </div>
              {PRIVATE_GUIDE_ROUTES.filter((rt) => !guideDisabledRoutes.includes(rt.id)).length === 0 && (
                <p className="text-[11px] text-[#EAB344] rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/10 px-3 py-2">
                  Quitaste todas las rutas estándar. Puedes volver a agregar cualquiera abajo o usar
                  únicamente las especialidades adicionales.
                </p>
              )}
              {guideDisabledRoutes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#9AA59F]">
                    Rutas quitadas (clic para volver a agregar):
                  </span>
                  {PRIVATE_GUIDE_ROUTES.filter((rt) => guideDisabledRoutes.includes(rt.id)).map((rt) => (
                    <button
                      key={`restore-${rt.id}`}
                      type="button"
                      data-testid={`admin-guide-route-restore-${rt.id}`}
                      onClick={() =>
                        setGuideDisabledRoutes((prev) => prev.filter((id) => id !== rt.id))
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[#D99B26]/45 bg-[#D99B26]/10 px-2.5 py-1 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      {rt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Especialidades adicionales con tarifa por día (opcional) */}
              <div className="pt-4 border-t border-[#D99B26]/20 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#F3EFE6]">
                    Especialidades adicionales para la contratación (opcional)
                  </p>
                  <p className="text-[11px] text-[#9AA59F]">
                    Agrega habilidades o servicios que el cliente pueda sumar al contratar (ej. Bilingüe, Conocimiento de rutas extra, Fotografía). Si no tiene costo adicional, deja 0.
                  </p>
                </div>

                {guideCustomSpecialtyRates.length > 0 && (
                  <div className="space-y-2">
                    {guideCustomSpecialtyRates.map((item) => (
                      <div
                        key={item.id}
                        data-testid={`admin-guide-custom-spec-${item.id}`}
                        className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] p-2.5"
                      >
                        <input
                          type="text"
                          value={item.label}
                          maxLength={60}
                          onChange={(e) =>
                            setGuideCustomSpecialtyRates((prev) =>
                              prev.map((s) =>
                                s.id === item.id ? { ...s, label: e.target.value } : s
                              )
                            )
                          }
                          aria-label={`Nombre de especialidad ${item.label}`}
                          className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-1.5 text-xs text-[#F3EFE6]"
                        />
                        <div className="flex items-center gap-2">
                          <label className="sr-only" htmlFor={`custom-spec-rate-${item.id}`}>
                            Tarifa diaria COP para {item.label}
                          </label>
                          <input
                            id={`custom-spec-rate-${item.id}`}
                            type="number"
                            min={0}
                            step={5000}
                            value={item.dailyRateCOP}
                            onChange={(e) =>
                              setGuideCustomSpecialtyRates((prev) =>
                                prev.map((s) =>
                                  s.id === item.id
                                    ? { ...s, dailyRateCOP: Math.max(0, Number(e.target.value) || 0) }
                                    : s
                                )
                              )
                            }
                            className="w-32 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-1.5 text-xs font-mono text-[#F3EFE6]"
                          />
                          <span className="text-[11px] text-[#9AA59F] whitespace-nowrap">
                            COP / día
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setGuideCustomSpecialtyRates((prev) =>
                                prev.filter((s) => s.id !== item.id)
                              )
                            }
                            aria-label={`Quitar especialidad ${item.label}`}
                            className="p-1.5 rounded-lg border border-red-500/30 text-red-300 hover:bg-red-950/30 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    data-testid="admin-guide-custom-spec-label"
                    value={newCustomSpecLabel}
                    maxLength={60}
                    onChange={(e) => {
                      setNewCustomSpecLabel(e.target.value);
                      setSpecialtyError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomSpecialtyRate();
                      }
                    }}
                    placeholder="Ej. Bilingüe, Rutas adicionales, Fotografía..."
                    aria-label="Nueva especialidad adicional para contratación"
                    className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      data-testid="admin-guide-custom-spec-rate"
                      min={0}
                      step={5000}
                      value={newCustomSpecRate}
                      onChange={(e) => setNewCustomSpecRate(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSpecialtyRate();
                        }
                      }}
                      placeholder="0"
                      aria-label="Tarifa diaria en COP de la especialidad adicional"
                      className="w-32 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
                    />
                    <button
                      type="button"
                      data-testid="admin-guide-custom-spec-add"
                      onClick={handleAddCustomSpecialtyRate}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 px-3.5 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Agregar
                    </button>
                  </div>
                </div>
              </div>

              {/* Habilitar agregar otro compañero (co-líder) */}
              <div className="pt-4 border-t border-[#D99B26]/20">
                <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-[#F3EFE6]/12 bg-[#121715] p-3.5 hover:border-[#D99B26]/45 transition-colors">
                  <input
                    type="checkbox"
                    data-testid="admin-guide-allow-companion"
                    checked={guideAllowCompanion}
                    onChange={(e) => setGuideAllowCompanion(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#D99B26]/60 bg-[#0B0E0D] accent-[#D99B26] shrink-0"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-[#F3EFE6]">
                      Habilitar agregar otro compañero en la contratación
                    </p>
                    <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                      Si lo activas, al contratar este perfil se podrá sumar otro compañero del equipo (por ejemplo, alguien bilingüe o que conozca más rutas) dentro de la misma contratación.
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <WhatsAppTextarea
              label="Biografía del líder de expedición"
              rows={4}
              value={guideBio}
              onChange={setGuideBio}
              placeholder="Biografía breve del líder de expedición..."
              ariaLabel="Biografía del líder de expedición"
            />

            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344]"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {editingGuideId ? 'Guardar cambios del líder de expedición' : 'Agregar líder de expedición'}
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {guides.map((g) => {
              const rates = getGuidePrivateRates(g);
              const isOwnGuide = linkedGuideId === g.id;
              const canEditThisGuide = canEditGuideProfile({
                actorRole: currentRole,
                linkedGuideId,
                targetGuideId: g.id,
              });
              return (
                <div
                  key={g.id}
                  data-testid={`admin-guide-card-${g.id}`}
                  className={`rounded-xl border p-4 flex items-center justify-between gap-4 ${
                    isOwnGuide
                      ? 'border-[#D99B26]/50 bg-[#181F1C]'
                      : 'border-[#F3EFE6]/10 bg-[#121715]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-12 aspect-[4/5] rounded-lg overflow-hidden border border-[#D99B26]/35 bg-[#181F1C] shrink-0 flex items-center justify-center">
                      {g.photoUrl ? (
                        <SafeImage
                          src={g.photoUrl}
                          alt={g.name}
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <span className="font-display text-sm font-bold text-[#EAB344]">
                          {g.initials}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-base font-bold text-[#F3EFE6]">{g.name}</p>
                      {isOwnGuide && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#D99B26]/15 border border-[#D99B26]/40 text-[#EAB344]">
                          Tu perfil
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#EAB344]">
                      {g.role} · {getGuideSpecialties(g).join(' · ')}
                    </p>
                    <p className="text-xs text-[#9AA59F]">{g.territory}</p>
                    {(() => {
                      const activeRoutes = getEnabledPrivateGuideRoutes(g);
                      return activeRoutes.length > 0 ? (
                        <p className="text-[11px] font-mono text-[#9AA59F]/90">
                          {activeRoutes
                            .map((rt) => `${rt.label} ${formatCOP(rates[rt.id])}`)
                            .join(' · ')}{' '}
                          / día
                        </p>
                      ) : (
                        <p className="text-[11px] font-mono text-[#9AA59F]/70">
                          Sin rutas fijas activas
                        </p>
                      );
                    })()}
                    {((g.customSpecialtyRates && g.customSpecialtyRates.length > 0) ||
                      g.allowCompanion) && (
                      <p className="text-[11px] text-[#3E9E6E]">
                        {[
                          g.customSpecialtyRates && g.customSpecialtyRates.length > 0
                            ? `Extras: ${g.customSpecialtyRates
                                .map((s) =>
                                  s.dailyRateCOP > 0
                                    ? `${s.label} (${formatCOP(s.dailyRateCOP)}/día)`
                                    : s.label
                                )
                                .join(', ')}`
                            : '',
                          g.allowCompanion ? 'Permite agregar compañero' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canEditThisGuide && (
                      <button
                        type="button"
                        data-testid={`admin-guide-edit-${g.id}`}
                        onClick={() => {
                          setEditingGuideId(g.id);
                          setGuideName(g.name);
                          setGuideRole(g.role);
                          setGuideSpecialties(getGuideSpecialties(g));
                          setSpecialtyError('');
                          setGuideTerritory(g.territory);
                          setGuideYears(g.yearsExperience);
                          setGuideBio(g.bio);
                          setGuidePhotoUrl(g.photoUrl || '');
                          setGuidePrivateRates(getGuidePrivateRates(g));
                          setGuideDisabledRoutes(normalizeDisabledPrivateRoutes(g.disabledPrivateRoutes));
                          setGuideCustomSpecialtyRates(getGuideCustomSpecialtyRates(g));
                          setGuideAllowCompanion(Boolean(g.allowCompanion));
                          setNewCustomSpecLabel('');
                          setNewCustomSpecRate('0');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26]"
                      >
                        Editar
                      </button>
                    )}
                    {perms.canDeleteGuides && (
                      <button
                        type="button"
                        data-testid={`admin-guide-delete-${g.id}`}
                        onClick={async () => {
                          const res = await tribuApi.adminDeleteGuide(g.id);
                          onGuidesUpdated(res.guides);
                          if (canWriteToCloud()) {
                            void recordAdminTombstoneInCloud('guides', g.id);
                          }
                          setNotice('Líder de expedición eliminado.');
                        }}
                        aria-label={`Eliminar líder de expedición ${g.name}`}
                        className="p-2 rounded-lg border border-red-500/30 text-red-300"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: Tienda */}
      {activeTab === 'tienda' && (
        <div className="space-y-8">
          {!perms.canDeleteProducts && (
            <div
              data-testid="shop-editor-notice"
              className="rounded-xl border border-[#D99B26]/35 bg-[#121715] px-5 py-4 text-xs text-[#9AA59F] leading-relaxed"
            >
              <strong className="text-[#EAB344]">Permisos de Tienda:</strong> puedes crear y
              modificar precios, fotos, stock y detalles de todos los productos. La eliminación de
              productos está reservada para el Administrador Principal y Sub-Principales.
            </div>
          )}

          <AdminStoreHeaderCard
            siteConfig={overview?.siteConfig || siteConfig}
            onSiteConfigUpdated={(cfg) => {
              onSiteConfigUpdated(cfg);
              setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
            }}
            onPreviewStore={onPreviewStore}
          />

          <form
            onSubmit={handleSaveProduct}
            className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                {editingProdId ? 'Editar producto' : 'Agregar producto a la Tienda'}
              </h2>
              {editingProdId && (
                <button
                  type="button"
                  onClick={resetProdForm}
                  className="text-xs text-[#9AA59F] underline"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="prod-name" className="block text-xs text-[#9AA59F] mb-1">
                  Nombre del producto
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="prod-cat" className="block text-xs text-[#9AA59F] mb-1">
                  Categoría
                </label>
                <select
                  id="prod-cat"
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value as Product['category'])}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="Indumentaria">Indumentaria</option>
                  <option value="Artesanía">Artesanía</option>
                  <option value="Café y Territorio">Café y Territorio</option>
                  <option value="Equipamiento">Equipamiento</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="prod-price" className="block text-xs text-[#9AA59F] mb-1">
                    Precio (COP)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    min={0}
                    value={prodPrice}
                    onChange={(e) => setProdPrice(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                  />
                </div>
                <div>
                  <label htmlFor="prod-stock" className="block text-xs text-[#9AA59F] mb-1">
                    Stock
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    min={0}
                    value={prodStock}
                    onChange={(e) => setProdStock(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="prod-orig" className="block text-xs text-[#9AA59F] mb-1">
                  Origen
                </label>
                <input
                  id="prod-orig"
                  type="text"
                  value={prodOrigin}
                  onChange={(e) => setProdOrigin(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="prod-art" className="block text-xs text-[#9AA59F] mb-1">
                  Artesano / Productor
                </label>
                <input
                  id="prod-art"
                  type="text"
                  value={prodArtisan}
                  onChange={(e) => setProdArtisan(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
              <div>
                <label htmlFor="prod-var" className="block text-xs text-[#9AA59F] mb-1">
                  Variantes (separadas por coma)
                </label>
                <input
                  id="prod-var"
                  type="text"
                  value={prodVariants}
                  onChange={(e) => setProdVariants(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
            </div>

            <WhatsAppTextarea
              label="Descripción del producto"
              rows={4}
              value={prodDescription}
              onChange={setProdDescription}
              placeholder="Descripción del producto..."
              ariaLabel="Descripción del producto"
            />

            <div className="flex flex-wrap items-center gap-3">
              <AdminMediaUploader
                accept="image"
                compact
                label="Subir foto del producto (máx. 5 MB)"
                onUploaded={(asset, lib) => {
                  setProdImageUrl(asset.url);
                  setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                }}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344]"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                {editingProdId ? 'Guardar producto' : 'Crear producto'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {products.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[#F3EFE6] truncate">{p.name}</p>
                  <p className="text-xs font-mono text-[#EAB344] tabular-nums">
                    {formatCOP(p.priceCOP)} · Stock: {p.stock}
                  </p>
                  <p className="text-xs text-[#9AA59F]">{p.category} · {p.artisan}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProdId(p.id);
                      setProdName(p.name);
                      setProdCategory(p.category);
                      setProdOrigin(p.origin);
                      setProdArtisan(p.artisan);
                      setProdPrice(p.priceCOP);
                      setProdStock(p.stock);
                      setProdVariants(p.variants.join(', '));
                      setProdImageUrl(p.imageUrl);
                      setProdDescription(p.description);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-semibold text-[#F3EFE6]"
                  >
                    Editar
                  </button>
                  {perms.canDeleteProducts && (
                    <button
                      type="button"
                      data-testid={`admin-product-delete-${p.id}`}
                      onClick={async () => {
                        const res = await tribuApi.adminDeleteProduct(p.id);
                        onProductsUpdated(res.products);
                        if (canWriteToCloud()) {
                          void recordAdminTombstoneInCloud('products', p.id);
                        }
                        setNotice('Producto eliminado.');
                      }}
                      aria-label={`Eliminar producto ${p.name}`}
                      className="p-2 rounded-lg border border-red-500/30 text-red-300"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: Comunidad */}
      {activeTab === 'comunidad' && (
        <div className="space-y-8">
          {!perms.canEditCommunity ? (
            <div
              data-testid="community-editor-notice"
              className="rounded-xl border border-[#D99B26]/35 bg-[#121715] px-5 py-4 text-xs text-[#9AA59F] leading-relaxed"
            >
              <strong className="text-[#EAB344]">Comunidad (solo ver, fijar y desfijar):</strong>{' '}
              puedes consultar todas las publicaciones y usar el botón{' '}
              <strong className="text-[#F3EFE6]">Fijar / Desfijar</strong> para destacar anuncios.
              Crear, editar o eliminar publicaciones y comentarios no está habilitado para este
              cargo.
            </div>
          ) : (
            <form
              onSubmit={handleSavePost}
              className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-4"
            >
              <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                {editingPostId ? 'Editar publicación' : 'Crear publicación oficial'}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="Título de la publicación"
                  aria-label="Título de la publicación"
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value as CommunityPost['category'])}
                  aria-label="Categoría"
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                >
                  <option value="Anuncio">Anuncio</option>
                  <option value="Crónica">Crónica</option>
                  <option value="Bitácora">Bitácora</option>
                  <option value="Foro">Foro</option>
                </select>
                <input
                  type="text"
                  value={postAuthor}
                  onChange={(e) => setPostAuthor(e.target.value)}
                  placeholder="Autor"
                  aria-label="Autor"
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              <WhatsAppTextarea
                label="Contenido de la publicación"
                rows={5}
                required
                value={postBody}
                onChange={setPostBody}
                placeholder="Contenido de la publicación (se conservan saltos de línea, espacios y formato WhatsApp)..."
                ariaLabel="Contenido"
              />

              <div className="flex flex-wrap items-center gap-3">
                <AdminMediaUploader
                  accept="image"
                  compact
                  label="Adjuntar foto"
                  onUploaded={(asset, lib) => {
                    setPostImageUrl(asset.url);
                    setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                  }}
                />
                <AdminMediaUploader
                  accept="video"
                  compact
                  label="Adjuntar video"
                  onUploaded={(asset, lib) => {
                    setPostVideoUrl(asset.url);
                    setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                  }}
                />
                <AdminMediaUploader
                  accept="audio"
                  compact
                  label="Adjuntar música"
                  onUploaded={(asset, lib) => {
                    setPostAudioUrl(asset.url);
                    if (!postAudioTitle.trim()) {
                      setPostAudioTitle(asset.name.replace(/\.[^/.]+$/, ''));
                    }
                    setOverview((prev) => (prev ? { ...prev, mediaLibrary: lib } : prev));
                  }}
                />
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold"
                >
                  {editingPostId ? 'Guardar publicación' : 'Publicar'}
                </button>
              </div>

              {(postImageUrl || postVideoUrl || postAudioUrl) && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#9AA59F] pt-1">
                  {postImageUrl && (
                    <span className="inline-flex items-center gap-1.5 text-[#3E9E6E]">
                      Foto adjunta
                      <button
                        type="button"
                        onClick={() => setPostImageUrl('')}
                        className="text-red-300 hover:underline"
                      >
                        (quitar)
                      </button>
                    </span>
                  )}
                  {postVideoUrl && (
                    <span className="inline-flex items-center gap-1.5 text-[#3E9E6E]">
                      Video adjunto
                      <button
                        type="button"
                        onClick={() => setPostVideoUrl('')}
                        className="text-red-300 hover:underline"
                      >
                        (quitar)
                      </button>
                    </span>
                  )}
                  {postAudioUrl && (
                    <span className="inline-flex items-center gap-1.5 text-[#EAB344]">
                      Música: {postAudioTitle || 'Audio adjunto'}
                      <button
                        type="button"
                        onClick={() => {
                          setPostAudioUrl('');
                          setPostAudioTitle('');
                        }}
                        className="text-red-300 hover:underline"
                      >
                        (quitar)
                      </button>
                    </span>
                  )}
                </div>
              )}
            </form>
          )}

          <div className="space-y-3">
            {posts.map((post) => (
              <div
                key={post.id}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-[#EAB344]">
                      {post.category} · {post.author} · {post.dateLabel}{' '}
                      {post.pinned ? '· Fijada' : ''}
                    </p>
                    <h3 className="font-display text-base font-bold text-[#F3EFE6]">{post.title}</h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {perms.canPinCommunity && (
                      <button
                        type="button"
                        data-testid={`community-pin-${post.id}`}
                        onClick={async () => {
                          const res = await tribuApi.adminUpdatePost(post.id, { pinned: !post.pinned });
                          onPostsUpdated(res.posts);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#F3EFE6] hover:border-[#D99B26]"
                      >
                        <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                        {post.pinned ? 'Desfijar' : 'Fijar'}
                      </button>
                    )}
                    {perms.canEditCommunity && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostId(post.id);
                          setPostTitle(post.title);
                          setPostCategory(post.category);
                          setPostAuthor(post.author);
                          setPostBody(post.body.join('\n\n'));
                          setPostImageUrl(post.imageUrl || '');
                          setPostVideoUrl(post.videoUrl || '');
                          setPostAudioUrl(post.audioUrl || '');
                          setPostAudioTitle(post.audioTitle || '');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#F3EFE6]"
                      >
                        Editar
                      </button>
                    )}
                    {perms.canDeleteCommunity && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await tribuApi.adminDeletePost(post.id);
                          onPostsUpdated(res.posts);
                          if (canWriteToCloud()) {
                            void recordAdminTombstoneInCloud('posts', post.id);
                          }
                          setNotice('Publicación eliminada.');
                        }}
                        aria-label={`Eliminar publicación ${post.title}`}
                        className="p-1.5 rounded-lg border border-red-500/30 text-red-300"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {post.comments.length > 0 && (
                  <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-1.5">
                    <p className="text-[11px] font-mono text-[#9AA59F]">
                      Comentarios ({post.comments.length}):
                    </p>
                    {post.comments.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#F3EFE6]/80 truncate">
                          <strong className="text-[#F3EFE6]">{c.authorName}:</strong> {c.content}
                        </span>
                        {perms.canDeleteCommunity && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await tribuApi.adminDeleteComment(post.id, c.id);
                              onPostsUpdated(res.posts);
                            }}
                            className="text-red-300 hover:underline shrink-0"
                          >
                            Borrar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: Nuestro Territorio (editor completo de la página pública /territorio) */}
      {activeTab === 'territorio' && overview && (
        <AdminTerritoryTab
          siteConfig={siteConfig}
          readOnly={!perms.canEditBrand}
          onSiteConfigUpdated={(cfg) => {
            onSiteConfigUpdated(cfg);
            setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
          }}
          onPreviewTerritory={onPreviewTerritory}
        />
      )}

      {/* TAB 6: Marca, Fondo, Quiénes Somos (RNT), Biblioteca */}
      {activeTab === 'marca' && overview && (
        <AdminBrandTab
          siteConfig={siteConfig}
          mediaLibrary={overview.mediaLibrary}
          reviews={reviews}
          readOnly={!perms.canEditBrand}
          onSiteConfigUpdated={(cfg) => {
            onSiteConfigUpdated(cfg);
            setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
          }}
          onMediaUpdated={(mediaLibrary) =>
            setOverview((prev) => (prev ? { ...prev, mediaLibrary } : prev))
          }
          onReviewsUpdated={(nextReviews) => {
            onReviewsUpdated(nextReviews);
            setOverview((prev) => (prev ? { ...prev, reviews: nextReviews } : prev));
          }}
          onOpenTerritoryTab={() => setActiveTab('territorio')}
        />
      )}

      {/* TAB 7: Acceso, roles de equipo y cambio de contraseña verificado por correo */}
      {activeTab === 'seguridad' && overview && (
        <AdminSecurityTab
          adminAccounts={overview.adminAccounts || []}
          registeredUsers={overview.users || []}
          staffInvitations={overview.staffInvitations || []}
          primaryAdminEmail={overview.primaryAdminEmail}
          currentAdminRole={currentRole}
          currentAdminEmail={overview.currentAdminEmail || user?.email || overview.primaryAdminEmail}
          guides={guides}
          hasOwnPassword={overview.hasOwnPassword ?? overview.hasLocalPassword}
          securityNotifications={overview.securityNotifications || []}
          onAccountsUpdated={(adminAccounts, adminEmails, meta) => {
            setOverview((prev) =>
              prev
                ? {
                    ...prev,
                    adminAccounts,
                    adminEmails,
                  }
                : prev
            );
            if (perms.isPrincipal && canWriteToCloud()) {
              if (meta?.removedEmail) {
                void deleteStaffAccountFromCloud(meta.removedEmail).catch(() => {});
              }
              void syncAdminsRegistryToCloud(adminAccounts, { mode: 'replace' });
            }
          }}
          onInvitationsUpdated={(staffInvitations) =>
            setOverview((prev) => (prev ? { ...prev, staffInvitations } : prev))
          }
          onPasswordUpdated={({ hasOwnPassword, hasLocalPassword, securityNotifications }) =>
            setOverview((prev) =>
              prev
                ? { ...prev, hasOwnPassword, hasLocalPassword, securityNotifications }
                : prev
            )
          }
          onNotificationsUpdated={(securityNotifications) =>
            setOverview((prev) => (prev ? { ...prev, securityNotifications } : prev))
          }
        />
      )}
    </div>
  );
}
