import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Baby,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  FileText,
  Gift,
  Image as ImageIcon,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Mountain,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { SafeImage } from './SafeImage';
import { QrPassCard } from './QrPassCard';
import { SocialMediaEmbed } from './SocialMediaEmbed';
import { WhatsAppText } from './WhatsAppText';
import { InformedConsentModal } from './InformedConsentModal';
import { SignaturePad } from './SignaturePad';
import {
  ImageCropModal,
  type CroppedImageResult,
  type PendingCropImage,
} from './ImageCropModal';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { signInWithGooglePopup } from '../firebase';
import { ApiError, tribuApi } from '../utils/api';
import {
  canWriteToCloud,
  loadUserProfileFromCloud,
  saveReservationToCloud,
  saveUserProfileToCloud,
  uploadReceiptToCloudMedia,
  useResolvedReceiptUrl,
} from '../utils/cloudStore';
import { isCloudReceiptRef } from '../utils/cloudSyncHelpers';
import {
  buildReservationWhatsappLinks,
  collectReservationNotificationRecipients,
} from '../utils/paymentLedger';
import { PAYMENT_TRANSFER_ACCOUNT } from '../utils/reservationEmails';
import {
  DEEP_VERIFICATION_NOTE,
  formatPaymentChannelLabel,
  getPaymentPolicyForTotal,
  MIN_EVENT_AMOUNT_FOR_ABONO_COP,
  PAYMENT_CHANNEL_OPTIONS,
} from '../utils/receiptValidation';
import type { PaymentChannel, ReceiptValidationSummary } from '../types/tribu';
import { prepareReceiptForFastVerification } from '../utils/receiptImageOptimize';
import {
  BLOOD_TYPES,
  calculateAgeFromBirthDate,
  calculateReservationPricing,
  CANCELLATION_POLICY_SUMMARY,
  DOCUMENT_TYPES,
  findDuplicateTravelerDocumentsInDeparture,
  findDuplicateTravelerDocumentsInList,
  findDuplicateTravelerEmailsInDeparture,
  findExistingSelfReservationInDeparture,
  formatCOP,
  formatDepartureDisplayDate,
  formatDepartureRegistrationCutoff,
  getBookableDepartures,
  getCompanionDocGateState,
  getEffectiveExpeditionPriceCOP,
  getExpeditionDepartures,
  getExpeditionMealConfig,
  getPrimaryDeparture,
  getUserPurchaseConsentStatus,
  hasAssignedStaffRole,
  isDeparturePast,
  isDepartureRegistrationClosed,
  isMemberProfileLockedForDirectBooking,
  isSafeMediaUrl,
  isUserEligibleForFirstTripDiscount,
  normalizeDocumentIdKey,
  normalizeFirstTripDiscountPercent,
  shouldApplyPreFirstTripBonusMarkup,
  TRAVELER_GENDERS,
  validateAuthInput,
  validateMediaFileMeta,
  validateReservationPaymentReceipt,
  validateReservationWithTravelers,
} from '../utils/tribuLogic';
import type {
  BloodType,
  BookingForType,
  DocumentType,
  Expedition,
  MemberUser,
  Order,
  Reservation,
  RoutePath,
  SiteConfig,
  TravelerGender,
  TravelerLookupProfile,
} from '../types/tribu';

interface ExpeditionModalProps {
  expedition: Expedition | null;
  user: MemberUser | null;
  userReservations?: Reservation[];
  firstTripDiscountPercent?: number;
  siteConfig?: Partial<SiteConfig> | null;
  suppressDismiss?: boolean;
  onClose: () => void;
  onAuthSuccess: (
    user: MemberUser,
    reservations?: Reservation[],
    orders?: Order[],
    authMeta?: { isNewRegistration?: boolean; welcomeFirstTripDiscountPercent?: number }
  ) => void;
  onNavigate: (path: RoutePath) => void;
  onOpenConsentModal?: () => void;
  onReservationCreated: (reservation: Reservation, updatedExpedition: Expedition) => void;
}

interface TravelerDraft {
  documentType: DocumentType;
  documentId: string;
  fullName: string;
  documentIssuePlace: string;
  birthDate: string;
  age: string;
  gender: TravelerGender | '';
  departureCity: string;
  phone: string;
  eps: string;
  bloodType: BloodType | '';
  medicalConditions: string;
  emergencyContactName: string;
  emergencyPhone: string;
  mealPreference: string;
  email: string;
  nationality: string;
  isMinor: boolean;
  minorConsentAccepted: boolean;
  hasRegisteredConsent: boolean;
  consentAccepted: boolean;
  consentSignatureDataUrl: string;
  consentAcceptedAt?: string;
  lookupStatus: 'idle' | 'found_with_consent' | 'found_without_consent' | 'not_found';
  alreadyInEventCode?: string;
  autoFilledFromSystem?: boolean;
  lockedFromSystem?: boolean;
  pendingFoundProfile?: TravelerLookupProfile | null;
}

function createEmptyTraveler(
  prefill?: Partial<TravelerDraft>,
  defaultMeal: string = ''
): TravelerDraft {
  return {
    documentType: prefill?.documentType || 'C.C.',
    documentId: prefill?.documentId || '',
    fullName: prefill?.fullName || '',
    documentIssuePlace: prefill?.documentIssuePlace || '',
    birthDate: prefill?.birthDate || '',
    age: prefill?.age || '',
    gender: prefill?.gender || '',
    departureCity: prefill?.departureCity || '',
    phone: prefill?.phone || '',
    eps: prefill?.eps || '',
    bloodType: prefill?.bloodType || '',
    medicalConditions: prefill?.medicalConditions || '',
    emergencyContactName: prefill?.emergencyContactName || '',
    emergencyPhone: prefill?.emergencyPhone || '',
    mealPreference: prefill?.mealPreference ?? defaultMeal,
    email: prefill?.email || '',
    nationality: prefill?.nationality || 'Colombiana',
    isMinor: Boolean(prefill?.isMinor),
    minorConsentAccepted: Boolean(prefill?.minorConsentAccepted),
    hasRegisteredConsent: Boolean(prefill?.hasRegisteredConsent),
    consentAccepted: Boolean(prefill?.consentAccepted),
    consentSignatureDataUrl: prefill?.consentSignatureDataUrl || '',
    consentAcceptedAt: prefill?.consentAcceptedAt,
    lookupStatus: prefill?.lookupStatus || 'idle',
    alreadyInEventCode: prefill?.alreadyInEventCode,
    autoFilledFromSystem: Boolean(prefill?.autoFilledFromSystem),
    lockedFromSystem: Boolean(prefill?.lockedFromSystem),
    pendingFoundProfile: prefill?.pendingFoundProfile ?? null,
  };
}

function buildTravelerPrefillFromUser(
  user: MemberUser,
  defaultMeal: string
): Partial<TravelerDraft> {
  const birthDate = user.birthDate || '';
  const derivedAge = calculateAgeFromBirthDate(birthDate);
  const resolvedAge =
    derivedAge !== null ? String(derivedAge) : user.age && user.age > 0 ? String(user.age) : '';
  const hasConsent = Boolean(user.consentAcceptedAt);
  const lockedDirect = isMemberProfileLockedForDirectBooking(user);
  return {
    documentType: user.documentType || 'C.C.',
    documentId: user.documentId || '',
    fullName: user.fullName || '',
    documentIssuePlace: user.documentIssuePlace || '',
    birthDate,
    age: resolvedAge,
    gender: user.gender || '',
    departureCity: user.city || '',
    phone: user.phone || '',
    eps: user.eps || '',
    bloodType: user.bloodType || '',
    medicalConditions: user.medicalConditions || '',
    emergencyContactName: user.emergencyContactName || '',
    emergencyPhone: user.emergencyPhone || '',
    mealPreference: defaultMeal,
    email: user.email || '',
    nationality: user.nationality || 'Colombiana',
    isMinor: lockedDirect ? false : resolvedAge !== '' && Number(resolvedAge) < 18,
    minorConsentAccepted: false,
    hasRegisteredConsent: hasConsent,
    consentAccepted: hasConsent,
    consentSignatureDataUrl: user.consentSignatureDataUrl || '',
    consentAcceptedAt: user.consentAcceptedAt,
    lookupStatus: hasConsent ? 'found_with_consent' : 'idle',
    autoFilledFromSystem: Boolean(user.profileCompleted && user.documentId),
    lockedFromSystem: lockedDirect,
    pendingFoundProfile: null,
  };
}

export function ExpeditionModal({
  expedition,
  user,
  userReservations = [],
  firstTripDiscountPercent,
  siteConfig,
  suppressDismiss = false,
  onClose,
  onAuthSuccess,
  onNavigate,
  onOpenConsentModal,
  onReservationCreated,
}: ExpeditionModalProps) {
  const [selectedDepartureId, setSelectedDepartureId] = useState<string>('');
  const [bookingFor, setBookingFor] = useState<BookingForType>('self');
  const [spots, setSpots] = useState(1);
  const [travelers, setTravelers] = useState<TravelerDraft[]>([createEmptyTraveler()]);
  const travelersRef = useRef<TravelerDraft[]>(travelers);
  travelersRef.current = travelers;
  const [lookupBusyIndex, setLookupBusyIndex] = useState<number | null>(null);
  const [lookupMessageByIdx, setLookupMessageByIdx] = useState<Record<number, string>>({});
  const [serverExistingSelfCode, setServerExistingSelfCode] = useState<string | null>(null);
  const [consentViewer, setConsentViewer] = useState<{ idx: number; mode: 'minor' | 'adult' } | null>(null);
  const lookupTimersRef = useRef<Record<number, number>>({});
  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptCloudUrl, setReceiptCloudUrl] = useState('');
  const [receiptKind, setReceiptKind] = useState<'image' | 'video'>('image');
  const [receiptName, setReceiptName] = useState('');
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [receiptValidating, setReceiptValidating] = useState(false);
  const [receiptValidation, setReceiptValidation] = useState<ReceiptValidationSummary | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState('');
  const [receiptElapsedMs, setReceiptElapsedMs] = useState(0);
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel | ''>('');
  const [receiptError, setReceiptError] = useState('');
  const resolvedReceipt = useResolvedReceiptUrl(receiptUrl, receiptCloudUrl);
  const [pendingReceiptCrop, setPendingReceiptCrop] = useState<PendingCropImage | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const receiptTimerRef = useRef<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmedReservation, setConfirmedReservation] = useState<Reservation | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);

  // Inline auth gate state when not signed in
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [authFullName, setAuthFullName] = useState('');
  const [authCity, setAuthCity] = useState('Pasto, Nariño');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authErrors, setAuthErrors] = useState<Record<string, string>>({});

  const isStaff = hasAssignedStaffRole(user);
  const allDepartures = expedition ? getExpeditionDepartures(expedition) : [];
  const bookableDepartures = expedition
    ? getBookableDepartures(expedition).filter(
        (d) => isStaff || !isDepartureRegistrationClosed(d.dateISO)
      )
    : [];
  const selectedDeparture =
    bookableDepartures.find((d) => d.id === selectedDepartureId) ||
    bookableDepartures.find((d) => d.availableSpots > 0) ||
    bookableDepartures[0] ||
    null;
  const displayDeparture = selectedDeparture || (expedition ? getPrimaryDeparture(expedition) : null);
  const activeAvailableSpots = selectedDeparture ? selectedDeparture.availableSpots : 0;
  const activeTotalSpots = displayDeparture
    ? displayDeparture.totalSpots
    : expedition?.totalSpots || 0;
  const activeDateLabel = formatDepartureDisplayDate(
    displayDeparture?.dateISO || expedition?.dateISO,
    displayDeparture ? displayDeparture.dateLabel : expedition?.dateLabel
  ).fullText;

  const mealConfig = getExpeditionMealConfig(expedition);
  const defaultMealOption =
    mealConfig.mealEnabled && mealConfig.mealOptions.length > 0 ? mealConfig.mealOptions[0] : '';

  const existingSelfReservation = useMemo(() => {
    if (!expedition || !user || !Array.isArray(userReservations) || userReservations.length === 0) {
      return null;
    }
    return findExistingSelfReservationInDeparture(
      userReservations,
      user,
      expedition.id,
      selectedDeparture?.id,
      selectedDeparture?.dateISO || expedition.dateISO
    );
  }, [expedition?.id, expedition?.dateISO, selectedDeparture?.id, selectedDeparture?.dateISO, user?.id, user?.documentId, user?.email, userReservations]);

  const existingSelfCode = existingSelfReservation?.code || serverExistingSelfCode || null;
  const hasExistingSelfBooking = Boolean(existingSelfCode);

  // Live server verification so stale client state or a reservation placed from ANOTHER account
  // still immediately blocks "Para mí" and enables only "Para otra persona".
  useEffect(() => {
    const userDocId = user?.documentId || '';
    const userDocKey = normalizeDocumentIdKey(userDocId);
    if (!expedition || !user || userDocKey.length < 5) {
      setServerExistingSelfCode(null);
      return;
    }
    if (existingSelfReservation) {
      setServerExistingSelfCode(existingSelfReservation.code);
      return;
    }
    let cancelled = false;
    setServerExistingSelfCode(null);
    tribuApi
      .lookupTravelerByDocument(userDocId, {
        expeditionId: expedition.id,
        departureId: selectedDeparture?.id,
        departureDateISO: selectedDeparture?.dateISO || expedition.dateISO,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.alreadyRegisteredInEvent) {
          setServerExistingSelfCode(res.existingReservationCode || 'existente');
        }
      })
      .catch(() => {
        // Keep client-side check if lookup fails transiently; backend still enforces on submit.
      });
    return () => {
      cancelled = true;
    };
  }, [
    expedition?.id,
    expedition?.dateISO,
    selectedDeparture?.id,
    selectedDeparture?.dateISO,
    user?.id,
    user?.documentId,
    existingSelfReservation?.id,
  ]);

  // Reset booking state when switching expeditions
  useEffect(() => {
    if (!expedition) return;
    const upcoming = getBookableDepartures(expedition);
    const initialDep = upcoming.find((d) => d.availableSpots > 0) || upcoming[0] || null;
    const expMealCfg = getExpeditionMealConfig(expedition);
    const expDefaultMeal =
      expMealCfg.mealEnabled && expMealCfg.mealOptions.length > 0 ? expMealCfg.mealOptions[0] : '';
    const initialSelfBooked = Boolean(
      user &&
        Array.isArray(userReservations) &&
        findExistingSelfReservationInDeparture(
          userReservations,
          user,
          expedition.id,
          initialDep?.id,
          initialDep?.dateISO || expedition.dateISO
        )
    );
    setSelectedDepartureId(initialDep?.id || '');
    setBookingFor(initialSelfBooked ? 'other' : 'self');
    setSpots(1);
    setReceiptUrl('');
    setReceiptCloudUrl('');
    setReceiptKind('image');
    setReceiptName('');
    setReceiptValidation(null);
    setReceiptValidating(false);
    setReceiptPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setReceiptElapsedMs(0);
    setPaymentChannel('');
    setReceiptError('');
    setLookupMessageByIdx({});
    setConsentViewer(null);
    setTravelers([
      createEmptyTraveler(
        user && !initialSelfBooked
          ? buildTravelerPrefillFromUser(user, expDefaultMeal)
          : undefined,
        expDefaultMeal
      ),
    ]);
    setErrors({});
    setConfirmedReservation(null);
    return () => {
      if (receiptTimerRef.current !== null) {
        window.clearInterval(receiptTimerRef.current);
        receiptTimerRef.current = null;
      }
    };
  }, [expedition?.id]);

  // Clear stale per-departure duplicate warnings when switching departure date
  useEffect(() => {
    setTravelers((prev) =>
      prev.some((t) => t.alreadyInEventCode)
        ? prev.map((t) => ({ ...t, alreadyInEventCode: undefined }))
        : prev
    );
  }, [selectedDeparture?.id]);

  // If the signed-in user already owns a spot in this departure (same or another account),
  // block "Para mí", force switch to "Para otra persona", and clear any stale self-prefilled data.
  useEffect(() => {
    if (!expedition || !hasExistingSelfBooking) return;
    const userDocKey = user?.documentId ? normalizeDocumentIdKey(user.documentId) : '';
    const userEmailLower = (user?.email || '').trim().toLowerCase();
    const firstIsSelfData = (t?: TravelerDraft) => {
      if (!t) return false;
      if (userDocKey.length >= 5 && normalizeDocumentIdKey(t.documentId) === userDocKey) return true;
      if (userEmailLower && (t.email || '').trim().toLowerCase() === userEmailLower) return true;
      return false;
    };
    if (bookingFor === 'self') {
      setBookingFor('other');
      setErrors({});
      setLookupMessageByIdx({});
      setTravelers((prev) => {
        const next = [...prev];
        next[0] = createEmptyTraveler(undefined, defaultMealOption);
        return next;
      });
      return;
    }
    setTravelers((prev) => {
      if (!firstIsSelfData(prev[0])) return prev;
      const next = [...prev];
      next[0] = createEmptyTraveler(undefined, defaultMealOption);
      return next;
    });
  }, [
    expedition?.id,
    selectedDeparture?.id,
    hasExistingSelfBooking,
    existingSelfCode,
    bookingFor,
    defaultMealOption,
    user?.documentId,
    user?.email,
  ]);

  // Clamp spots when switching dates or if availableSpots drops
  useEffect(() => {
    if (!expedition) return;
    if (activeAvailableSpots > 0) {
      setSpots((prev) => Math.max(1, Math.min(prev, activeAvailableSpots)));
    } else {
      setSpots(1);
    }
  }, [expedition?.id, selectedDeparture?.id, activeAvailableSpots]);

  // Keep travelers array length synchronized with spots count
  useEffect(() => {
    setTravelers((prev) => {
      if (prev.length === spots) return prev;
      if (prev.length < spots) {
        const next = [...prev];
        while (next.length < spots) {
          next.push(createEmptyTraveler(undefined, defaultMealOption));
        }
        return next;
      }
      return prev.slice(0, spots);
    });
  }, [spots, defaultMealOption]);

  // Pre-fill (and strictly lock when profile+consent are complete) traveler 0 for bookingFor === 'self'
  useEffect(() => {
    if (!user || bookingFor !== 'self' || hasExistingSelfBooking) return;
    const prefill = buildTravelerPrefillFromUser(user, defaultMealOption);
    const lockedDirect = isMemberProfileLockedForDirectBooking(user);
    setTravelers((prev) => {
      const next = [...prev];
      const first = next[0] || createEmptyTraveler(undefined, defaultMealOption);
      if (lockedDirect) {
        next[0] = createEmptyTraveler(
          {
            ...prefill,
            mealPreference: first.mealPreference || defaultMealOption,
            alreadyInEventCode: first.alreadyInEventCode,
            lockedFromSystem: true,
          },
          defaultMealOption
        );
        return next;
      }
      const userHasConsent = Boolean(user.consentAcceptedAt);
      next[0] = {
        ...first,
        documentType: first.documentId ? first.documentType : prefill.documentType || 'C.C.',
        documentId: first.documentId || prefill.documentId || '',
        fullName: first.fullName || prefill.fullName || '',
        documentIssuePlace: first.documentIssuePlace || prefill.documentIssuePlace || '',
        birthDate: first.birthDate || prefill.birthDate || '',
        age: first.age || prefill.age || '',
        gender: first.gender || prefill.gender || '',
        departureCity: first.departureCity || prefill.departureCity || '',
        phone: first.phone || prefill.phone || '',
        eps: first.eps || prefill.eps || '',
        bloodType: first.bloodType || prefill.bloodType || '',
        medicalConditions: first.medicalConditions || prefill.medicalConditions || '',
        emergencyContactName: first.emergencyContactName || prefill.emergencyContactName || '',
        emergencyPhone: first.emergencyPhone || prefill.emergencyPhone || '',
        email: first.email || prefill.email || '',
        nationality: first.nationality || prefill.nationality || 'Colombiana',
        mealPreference: first.mealPreference || defaultMealOption,
        hasRegisteredConsent: first.hasRegisteredConsent || userHasConsent,
        consentAccepted: first.consentAccepted || userHasConsent,
        consentSignatureDataUrl:
          first.consentSignatureDataUrl || prefill.consentSignatureDataUrl || '',
        consentAcceptedAt: first.consentAcceptedAt || prefill.consentAcceptedAt,
        lookupStatus:
          first.lookupStatus !== 'idle'
            ? first.lookupStatus
            : userHasConsent
            ? 'found_with_consent'
            : 'idle',
        autoFilledFromSystem: first.autoFilledFromSystem || prefill.autoFilledFromSystem,
        lockedFromSystem: false,
      };
      return next;
    });
  }, [
    user?.id,
    user?.profileCompleted,
    user?.documentId,
    user?.documentIssuePlace,
    user?.birthDate,
    user?.gender,
    user?.city,
    user?.consentAcceptedAt,
    user?.consentSignatureDataUrl,
    user?.fullName,
    user?.eps,
    user?.bloodType,
    user?.phone,
    user?.emergencyContactName,
    user?.emergencyPhone,
    bookingFor,
    hasExistingSelfBooking,
    defaultMealOption,
  ]);

  useEffect(() => {
    return () => {
      Object.values(lookupTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
    };
  }, []);

  useModalDismiss(Boolean(expedition) && consentViewer === null && !suppressDismiss, onClose);

  if (!expedition) return null;

  const purchaseConsentStatus = getUserPurchaseConsentStatus(user);

  const noUpcomingDates = bookableDepartures.length === 0;
  const soldOut = !noUpcomingDates && (!selectedDeparture || activeAvailableSpots <= 0);
  const selectedDepartureClosedForPublic = Boolean(
    selectedDeparture && isDepartureRegistrationClosed(selectedDeparture.dateISO)
  );
  const configuredFirstTripPercent = normalizeFirstTripDiscountPercent(firstTripDiscountPercent);
  const applyPreFirstTripMarkup = shouldApplyPreFirstTripBonusMarkup(
    user,
    userReservations,
    configuredFirstTripPercent
  );
  const effectiveUnitPriceCOP = getEffectiveExpeditionPriceCOP(
    expedition.priceCOP,
    applyPreFirstTripMarkup
  );
  const userEligibleForFirstTrip = isUserEligibleForFirstTripDiscount(user, userReservations);
  const firstTripAppliesNow =
    userEligibleForFirstTrip && bookingFor === 'self' && configuredFirstTripPercent > 0;
  const pricing = calculateReservationPricing(effectiveUnitPriceCOP, spots, {
    tiers: expedition.groupDiscountTiers,
    minSpots: expedition.groupDiscountMinSpots,
    percent: expedition.groupDiscountPercent,
    minorDiscountPercent: expedition.minorDiscountPercent,
    minorMaxAge: expedition.minorMaxAge,
    travelers,
    firstTripEligible: firstTripAppliesNow,
    firstTripDiscountPercent: configuredFirstTripPercent,
    additionalSpotPriceCOP: expedition.priceCOP,
  });
  const showRealPriceForMultiSpot = spots >= 2 && pricing.specialDiscountApplied;
  const displayedHeaderUnitPriceCOP = showRealPriceForMultiSpot
    ? expedition.priceCOP
    : effectiveUnitPriceCOP;

  const handleSwitchBookingFor = (nextMode: BookingForType) => {
    if (nextMode === 'self' && hasExistingSelfBooking) {
      return;
    }
    setBookingFor(nextMode);
    setErrors({});
    setLookupMessageByIdx({});
    setTravelers((prev) => {
      const next = [...prev];
      if (nextMode === 'self' && user) {
        next[0] = createEmptyTraveler(
          buildTravelerPrefillFromUser(user, defaultMealOption),
          defaultMealOption
        );
      } else if (nextMode === 'other') {
        next[0] = createEmptyTraveler(undefined, defaultMealOption);
      }
      return next;
    });
  };

  const selfProfileLocked = Boolean(
    user && bookingFor === 'self' && isMemberProfileLockedForDirectBooking(user)
  );

  const handleApplyFoundProfile = (index: number) => {
    const target = travelersRef.current[index];
    const p = target?.pendingFoundProfile;
    if (!p || target?.alreadyInEventCode) return;

    const derivedAge =
      calculateAgeFromBirthDate(p.birthDate) ??
      (typeof p.age === 'number' && p.age > 0 ? p.age : null);
    const ageStr = derivedAge !== null ? String(derivedAge) : '';
    const isMinorMatch = derivedAge !== null && derivedAge < 18;
    const hasConsent = Boolean(p.hasRegisteredConsent);

    setTravelers((prev) => {
      const next = [...prev];
      const curr = next[index] || createEmptyTraveler(undefined, defaultMealOption);
      next[index] = {
        ...curr,
        documentType: p.documentType || curr.documentType,
        documentId: p.documentId || curr.documentId,
        fullName: p.fullName || curr.fullName,
        documentIssuePlace: p.documentIssuePlace || curr.documentIssuePlace,
        birthDate: p.birthDate || curr.birthDate,
        age: ageStr || curr.age,
        gender: p.gender || curr.gender,
        departureCity: p.departureCity || curr.departureCity,
        phone: p.phone || curr.phone,
        eps: p.eps || curr.eps,
        bloodType: p.bloodType || curr.bloodType,
        medicalConditions: p.medicalConditions || curr.medicalConditions,
        emergencyContactName: p.emergencyContactName || curr.emergencyContactName,
        emergencyPhone: p.emergencyPhone || curr.emergencyPhone,
        email: p.email || curr.email,
        nationality: p.nationality || curr.nationality || 'Colombiana',
        isMinor: isMinorMatch ? true : false,
        hasRegisteredConsent: hasConsent,
        consentAccepted: hasConsent ? true : curr.consentAccepted,
        consentSignatureDataUrl:
          hasConsent && p.consentSignatureDataUrl
            ? p.consentSignatureDataUrl
            : curr.consentSignatureDataUrl,
        consentAcceptedAt: hasConsent ? p.consentAcceptedAt : curr.consentAcceptedAt,
        lookupStatus: hasConsent ? 'found_with_consent' : 'found_without_consent',
        autoFilledFromSystem: true,
        lockedFromSystem: hasConsent && !isMinorMatch,
        pendingFoundProfile: null,
      };
      return next;
    });

    setLookupMessageByIdx((prev) => ({
      ...prev,
      [index]: hasConsent
        ? 'Perfil cargado y bloqueado · Consentimiento informado vigente en el sistema.'
        : 'Datos cargados del sistema · Completa y firma el consentimiento informado abajo.',
    }));

    setErrors((prev) => {
      const copy = { ...prev };
      for (const key of Object.keys(copy)) {
        if (
          key.startsWith(`traveler_${index}_`) &&
          key !== `traveler_${index}_documentId`
        ) {
          delete copy[key];
        }
      }
      return copy;
    });
  };

  const handleUnlockCompanion = (index: number) => {
    setTravelers((prev) => {
      const next = [...prev];
      const meal = next[index]?.mealPreference || defaultMealOption;
      next[index] = createEmptyTraveler(undefined, meal);
      return next;
    });
    setLookupMessageByIdx((prev) => ({ ...prev, [index]: '' }));
    setErrors((prev) => {
      const copy = { ...prev };
      for (const key of Object.keys(copy)) {
        if (key.startsWith(`traveler_${index}_`)) delete copy[key];
      }
      return copy;
    });
  };

  const triggerTravelerLookup = async (
    index: number,
    rawDocId: string,
    options?: { explicit?: boolean }
  ) => {
    const cleanDoc = rawDocId.trim();
    if (!user) return;
    if (cleanDoc.length < 5) {
      if (options?.explicit) {
        setErrors((prev) => ({
          ...prev,
          [`traveler_${index}_documentId`]:
            'Ingresa un número de documento válido (mínimo 5 dígitos o caracteres) para verificarlo.',
        }));
      }
      return;
    }

    // Immediate client-side duplicate check against other spots in this reservation
    const normalizedKey = normalizeDocumentIdKey(cleanDoc);
    const otherDuplicateIdx = travelersRef.current.findIndex(
      (t, i) => i !== index && normalizeDocumentIdKey(t.documentId) === normalizedKey
    );
    if (otherDuplicateIdx !== -1) {
      setErrors((prev) => ({
        ...prev,
        [`traveler_${index}_documentId`]: `Este número de documento está repetido con el cupo ${otherDuplicateIdx + 1}. Cada participante debe tener un documento único.`,
      }));
      setLookupMessageByIdx((prev) => ({ ...prev, [index]: '' }));
      setTravelers((prev) => {
        const next = [...prev];
        if (next[index]) next[index] = { ...next[index], pendingFoundProfile: null };
        return next;
      });
      return;
    }

    const localDupMatches = findDuplicateTravelerDocumentsInDeparture(
      [{ documentId: cleanDoc }],
      userReservations,
      expedition.id,
      selectedDeparture?.id,
      selectedDeparture?.dateISO
    );
    if (localDupMatches.length > 0) {
      const existingCode = localDupMatches[0].existingReservationCode;
      setErrors((prev) => ({
        ...prev,
        [`traveler_${index}_documentId`]: `Este documento ya está inscrito en este evento (${existingCode}). No se permiten compras repetidas con los mismos datos.`,
      }));
      setLookupMessageByIdx((prev) => ({
        ...prev,
        [index]: `Ya inscrito en este evento (${existingCode})`,
      }));
      setTravelers((prev) => {
        const next = [...prev];
        if (next[index]) {
          next[index] = {
            ...next[index],
            pendingFoundProfile: null,
            alreadyInEventCode: existingCode,
          };
        }
        return next;
      });
      return;
    }

    setLookupBusyIndex(index);
    try {
      const res = await tribuApi.lookupTravelerByDocument(cleanDoc, {
        expeditionId: expedition.id,
        departureId: selectedDeparture?.id,
        departureDateISO: selectedDeparture?.dateISO || expedition.dateISO,
      });

      const alreadyInEvent = Boolean(res.alreadyRegisteredInEvent);
      const existingCode = res.existingReservationCode;

      if (alreadyInEvent) {
        setTravelers((prev) => {
          const next = [...prev];
          const curr = next[index] || createEmptyTraveler(undefined, defaultMealOption);
          next[index] = {
            ...curr,
            pendingFoundProfile: null,
            hasRegisteredConsent: false,
            lockedFromSystem: false,
            autoFilledFromSystem: false,
            lookupStatus: 'idle',
            alreadyInEventCode: existingCode || 'existente',
          };
          return next;
        });
        setLookupMessageByIdx((prev) => ({
          ...prev,
          [index]: `Ya inscrito en este evento (${existingCode || 'existente'}) · Solo se permite 1 cupo por persona. Usa los datos de otra persona.`,
        }));
      } else if (res.found && res.profile) {
        const p = res.profile;
        const hasConsent = Boolean(p.hasRegisteredConsent);
        setTravelers((prev) => {
          const next = [...prev];
          const curr = next[index] || createEmptyTraveler(undefined, defaultMealOption);
          next[index] = {
            ...curr,
            pendingFoundProfile: p,
            lookupStatus: hasConsent ? 'found_with_consent' : 'found_without_consent',
            alreadyInEventCode: undefined,
          };
          return next;
        });
        setLookupMessageByIdx((prev) => ({
          ...prev,
          [index]: 'Este perfil ya está registrado',
        }));
      } else {
        setTravelers((prev) => {
          const next = [...prev];
          const curr = next[index] || createEmptyTraveler(undefined, defaultMealOption);
          next[index] = {
            ...curr,
            pendingFoundProfile: null,
            hasRegisteredConsent: false,
            lockedFromSystem: false,
            lookupStatus: 'not_found',
            alreadyInEventCode: undefined,
            autoFilledFromSystem: false,
          };
          return next;
        });
        setLookupMessageByIdx((prev) => ({
          ...prev,
          [index]:
            'Cédula no encontrada en el sistema · Rellena todos los campos del consentimiento para dejarlo registrado en el sistema hasta que esta persona cree su propia cuenta con este número de cédula.',
        }));
      }

      setErrors((prev) => {
        const copy = { ...prev };
        for (const key of Object.keys(copy)) {
          if (
            key.startsWith(`traveler_${index}_`) &&
            !key.endsWith('minorConsentAccepted') &&
            !key.endsWith('consentAccepted') &&
            !key.endsWith('consentSignatureDataUrl')
          ) {
            delete copy[key];
          }
        }
        if (alreadyInEvent) {
          copy[`traveler_${index}_documentId`] = existingCode
            ? `Este documento ya está inscrito en esta fecha de salida (${existingCode}). No se permiten registros repetidos en el mismo evento.`
            : 'Este documento ya está inscrito en esta fecha de salida. No se permiten registros repetidos en el mismo evento.';
        }
        return copy;
      });
    } catch {
      setErrors((prev) => ({
        ...prev,
        [`traveler_${index}_documentId`]:
          'No se pudo verificar el documento en este momento. Intenta pulsar "Verificar" nuevamente.',
      }));
    } finally {
      setLookupBusyIndex((curr) => (curr === index ? null : curr));
    }
  };

  const updateTravelerField = <K extends keyof TravelerDraft>(
    index: number,
    field: K,
    value: TravelerDraft[K]
  ) => {
    const nextDocKey =
      field === 'documentId' ? normalizeDocumentIdKey(String(value || '')) : '';
    const localDupOtherIdx =
      field === 'documentId' && nextDocKey.length >= 5
        ? travelersRef.current.findIndex(
            (t, i) => i !== index && normalizeDocumentIdKey(t.documentId) === nextDocKey
          )
        : -1;

    setTravelers((prev) => {
      const next = [...prev];
      const current = next[index] || createEmptyTraveler(undefined, defaultMealOption);
      const updated = { ...current, [field]: value };
      if (field === 'birthDate') {
        const calcAge = calculateAgeFromBirthDate(String(value));
        if (calcAge !== null) {
          updated.age = String(calcAge);
          updated.isMinor = calcAge < 18;
          if (calcAge < 18 && updated.documentType === 'C.C.') {
            updated.documentType = 'T.I.';
          }
        }
      } else if (field === 'age') {
        const parsedAge = Number(String(value).trim());
        if (Number.isInteger(parsedAge) && parsedAge >= 1 && parsedAge < 18) {
          updated.isMinor = true;
        } else if (Number.isInteger(parsedAge) && parsedAge >= 18) {
          updated.isMinor = false;
        }
      } else if (field === 'documentId') {
        updated.pendingFoundProfile = null;
        updated.lockedFromSystem = false;
        updated.autoFilledFromSystem = false;
        updated.alreadyInEventCode = undefined;
        updated.lookupStatus = 'idle';
        updated.hasRegisteredConsent = false;
        if (current.hasRegisteredConsent) {
          updated.consentSignatureDataUrl = '';
        }
        updated.consentAccepted = false;
        updated.consentAcceptedAt = undefined;
      }
      next[index] = updated;
      return next;
    });

    if (field === 'documentId') {
      setLookupMessageByIdx((prev) => ({ ...prev, [index]: '' }));
      const existingTimer = lookupTimersRef.current[index];
      if (existingTimer) window.clearTimeout(existingTimer);
      const rawDoc = String(value || '').trim();
      if (localDupOtherIdx !== -1) {
        setErrors((prev) => ({
          ...prev,
          [`traveler_${index}_documentId`]: `Este número de documento está repetido con el cupo ${localDupOtherIdx + 1}. Cada participante debe tener un documento único.`,
        }));
        return;
      }
      if (rawDoc.length >= 5) {
        lookupTimersRef.current[index] = window.setTimeout(() => {
          void triggerTravelerLookup(index, rawDoc);
        }, 450);
      }
    }

    if (field === 'email') {
      const cleanEmail = String(value || '').trim().toLowerCase();
      const targetIsMinor = travelersRef.current[index]?.isMinor;
      if (cleanEmail && !targetIsMinor && cleanEmail.includes('@')) {
        const dupIdxInList = travelersRef.current.findIndex(
          (t, i) =>
            i !== index &&
            !t.isMinor &&
            String(t.email || '').trim().toLowerCase() === cleanEmail
        );
        if (dupIdxInList !== -1) {
          setErrors((prev) => ({
            ...prev,
            [`traveler_${index}_email`]: `Este correo está repetido con el cupo ${dupIdxInList + 1}. Usa el correo propio de cada participante.`,
          }));
          return;
        }
        const dupEmailInEvent = findDuplicateTravelerEmailsInDeparture(
          [{ email: cleanEmail, isMinor: false }],
          userReservations,
          expedition.id,
          selectedDeparture?.id,
          selectedDeparture?.dateISO || expedition.dateISO
        );
        if (dupEmailInEvent.length > 0) {
          setErrors((prev) => ({
            ...prev,
            [`traveler_${index}_email`]: `Este correo ya está inscrito en este evento (${dupEmailInEvent[0].existingReservationCode}). Usa el correo propio de cada participante.`,
          }));
          return;
        }
      }
    }

    const errorKey = `traveler_${index}_${field}`;
    setErrors((prev) => {
      if (!prev[errorKey] && !(field === 'birthDate' && prev[`traveler_${index}_age`])) {
        return prev;
      }
      const copy = { ...prev };
      delete copy[errorKey];
      if (field === 'birthDate') delete copy[`traveler_${index}_age`];
      return copy;
    });
  };

  const handleToggleTravelerMinor = (index: number) => {
    setTravelers((prev) => {
      const next = [...prev];
      const current = next[index] || createEmptyTraveler(undefined, defaultMealOption);
      const nextMinor = !current.isMinor;
      let nextAge = current.age;
      const parsedAge = Number(current.age.trim());
      if (nextMinor && Number.isFinite(parsedAge) && parsedAge >= 18) {
        nextAge = '';
      } else if (!nextMinor && Number.isFinite(parsedAge) && parsedAge > 0 && parsedAge < 18) {
        nextAge = '';
      }
      next[index] = {
        ...current,
        isMinor: nextMinor,
        age: nextAge,
        documentType:
          nextMinor && current.documentType === 'C.C.'
            ? 'T.I.'
            : !nextMinor && current.documentType === 'T.I.'
            ? 'C.C.'
            : current.documentType,
        minorConsentAccepted: nextMinor ? current.minorConsentAccepted : false,
      };
      return next;
    });
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy[`traveler_${index}_age`];
      delete copy[`traveler_${index}_minorConsentAccepted`];
      return copy;
    });
  };

  const handleDecrementSpots = () => {
    setSpots((prev) => Math.max(1, prev - 1));
  };

  const handleIncrementSpots = () => {
    setSpots((prev) => Math.min(activeAvailableSpots, prev + 1));
  };

  const handleGoogleSignIn = async () => {
    setAuthErrors({});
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
      onAuthSuccess(res.user, res.userReservations, res.userOrders, {
        isNewRegistration: res.isNewRegistration,
        welcomeFirstTripDiscountPercent: res.welcomeFirstTripDiscountPercent,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';
      setAuthErrors({
        general: msg.includes('popup-closed-by-user')
          ? 'Se cerró la ventana de Google antes de completar el ingreso.'
          : msg,
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const localErrors = validateAuthInput(authMode, {
      fullName: authFullName,
      email: authEmail,
      password: authPassword,
      confirmPassword: authConfirmPassword,
    });
    if (Object.keys(localErrors).length > 0) {
      setAuthErrors(localErrors);
      return;
    }

    setAuthErrors({});
    setAuthBusy(true);
    try {
      if (authMode === 'register') {
        const res = await tribuApi.register({
          fullName: authFullName,
          email: authEmail,
          password: authPassword,
          confirmPassword: authConfirmPassword,
          city: authCity,
        });
        onAuthSuccess(res.user, res.userReservations, res.userOrders, {
          isNewRegistration: res.isNewRegistration ?? true,
          welcomeFirstTripDiscountPercent:
            res.welcomeFirstTripDiscountPercent ?? configuredFirstTripPercent,
        });
      } else {
        const res = await tribuApi.login({ email: authEmail, password: authPassword });
        onAuthSuccess(res.user, res.userReservations, res.userOrders);
      }
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setAuthErrors(err.errors);
      } else {
        setAuthErrors({
          general: err instanceof Error ? err.message : 'Error al iniciar sesión.',
        });
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const closePendingReceiptCrop = () => {
    setPendingReceiptCrop((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const stopReceiptTimer = () => {
    if (receiptTimerRef.current !== null) {
      window.clearInterval(receiptTimerRef.current);
      receiptTimerRef.current = null;
    }
  };

  const runFastReceiptVerification = async (params: {
    filename: string;
    mimeType: string;
    dataBase64: string;
    verifyMimeType: string;
    verifyDataBase64: string;
    previewUrl?: string;
  }) => {
    if (!paymentChannel) {
      setReceiptError('Primero selecciona si pagaste por Nequi, Llave o Daviplata.');
      closePendingReceiptCrop();
      return;
    }

    stopReceiptTimer();
    const startedAt = Date.now();
    setReceiptElapsedMs(0);
    receiptTimerRef.current = window.setInterval(() => {
      setReceiptElapsedMs(Date.now() - startedAt);
    }, 100);

    if (params.previewUrl) {
      setReceiptPreviewUrl((prev) => {
        if (prev && prev !== params.previewUrl) URL.revokeObjectURL(prev);
        return params.previewUrl || '';
      });
    }
    setReceiptUploading(true);
    setReceiptValidating(true);
    setReceiptError('');
    setReceiptValidation(null);

    try {
      const checkRes = await tribuApi.validateReservationReceipt({
        filename: params.filename,
        mimeType: params.mimeType,
        dataBase64: params.dataBase64,
        verifyMimeType: params.verifyMimeType,
        verifyDataBase64: params.verifyDataBase64,
        totalCOP: pricing.totalCOP,
        selectedChannel: paymentChannel,
        saveOnValid: true,
      });

      if (!checkRes.ok || !checkRes.validation.ok) {
        setReceiptUrl('');
        setReceiptCloudUrl('');
        setReceiptName('');
        setReceiptValidation(checkRes.validation);
        setReceiptError(
          checkRes.validation.reasons[0] ||
            'El comprobante no es válido. Sube una captura real de pago al 3162270717.'
        );
        closePendingReceiptCrop();
        return;
      }

      const savedAsset = checkRes.asset;
      let resolvedPrimaryUrl = '';
      if (savedAsset) {
        resolvedPrimaryUrl = savedAsset.url;
        setReceiptUrl(savedAsset.url);
        setReceiptKind('image');
        setReceiptName(savedAsset.name);
      } else {
        const uploaded = await tribuApi.uploadReservationReceipt({
          filename: params.filename,
          mimeType: params.mimeType,
          dataBase64: params.dataBase64,
        });
        resolvedPrimaryUrl = uploaded.asset.url;
        setReceiptUrl(uploaded.asset.url);
        setReceiptKind('image');
        setReceiptName(uploaded.asset.name);
      }

      if (isCloudReceiptRef(resolvedPrimaryUrl)) {
        setReceiptCloudUrl(resolvedPrimaryUrl);
      } else {
        // Non-blocking cloud backup so the green verified badge renders instantaneously
        void uploadReceiptToCloudMedia(params.dataBase64, params.filename, params.mimeType).then(
          (cloudUrl) => {
            if (cloudUrl) setReceiptCloudUrl(cloudUrl);
          }
        );
      }

      setReceiptValidation(checkRes.validation);
      setErrors((prev) => {
        if (!prev.paymentReceipt && !prev.paymentChannel && !prev.general) return prev;
        const next = { ...prev };
        delete next.paymentReceipt;
        delete next.paymentChannel;
        delete next.general;
        return next;
      });
      closePendingReceiptCrop();
    } catch (err) {
      setReceiptError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar o subir la foto del comprobante de pago.'
      );
      closePendingReceiptCrop();
    } finally {
      stopReceiptTimer();
      setReceiptValidating(false);
      setReceiptUploading(false);
    }
  };

  const uploadReceiptPayload = async (payload: CroppedImageResult) => {
    await runFastReceiptVerification({
      filename: payload.filename,
      mimeType: payload.mimeType,
      dataBase64: payload.dataBase64,
      verifyMimeType: payload.mimeType,
      verifyDataBase64: payload.dataBase64,
    });
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReceiptError('');

    if (!paymentChannel) {
      setReceiptError('Primero elige el medio de pago (Nequi, Llave o Daviplata).');
      e.target.value = '';
      return;
    }

    let mimeType = file.type?.trim() || '';
    if (!mimeType) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
      else if (lower.endsWith('.png')) mimeType = 'image/png';
      else if (lower.endsWith('.webp')) mimeType = 'image/webp';
    }

    const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!check.ok || check.kind !== 'image') {
      setReceiptError(
        'Debes subir un archivo de foto del comprobante de pago (JPG, PNG o WebP, máx. 5 MB).'
      );
      e.target.value = '';
      return;
    }

    e.target.value = '';
    try {
      const prepared = await prepareReceiptForFastVerification(file, mimeType);
      await runFastReceiptVerification(prepared);
    } catch (err) {
      setReceiptError(
        err instanceof Error ? err.message : 'No se pudo preparar la imagen del comprobante.'
      );
    }
  };

  const handleReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrors({ general: 'Debes iniciar sesión para confirmar tu reserva.' });
      return;
    }

    if (!purchaseConsentStatus.canPurchase) {
      setErrors({
        general:
          purchaseConsentStatus.message ||
          'Debes llenar y firmar todos los datos del consentimiento informado antes de reservar o comprar.',
      });
      return;
    }

    if (!selectedDeparture) {
      setErrors({ general: 'Selecciona una fecha de salida disponible.' });
      return;
    }

    if (bookingFor === 'self' && hasExistingSelfBooking) {
      setBookingFor('other');
      setErrors({
        general: `Ya tienes tu cupo reservado para esta salida (${existingSelfCode}). Usa la opción «Para otra persona» para inscribir a un acompañante.`,
      });
      return;
    }

    const preparedTravelers = travelers.map((t) => ({
      ...t,
      mealPreference: mealConfig.mealEnabled ? t.mealPreference.trim() : '',
    }));
    const primaryEmergencyPhone = preparedTravelers[0]?.emergencyPhone?.trim() || '';

    const registeredConsentKeys = new Set<string>();
    if (user?.consentAcceptedAt && user.documentId) {
      const uk = normalizeDocumentIdKey(user.documentId);
      if (uk.length >= 5) registeredConsentKeys.add(uk);
    }
    for (const t of travelers) {
      if (t.hasRegisteredConsent) {
        const tk = normalizeDocumentIdKey(t.documentId);
        if (tk.length >= 5) registeredConsentKeys.add(tk);
      }
    }

    const { errors: localErrors, normalizedTravelers } = validateReservationWithTravelers(
      {
        bookingFor,
        emergencyPhone: primaryEmergencyPhone,
        spots,
        travelers: preparedTravelers,
      },
      activeAvailableSpots,
      {
        mealEnabled: mealConfig.mealEnabled,
        mealOptions: mealConfig.mealOptions,
        requireMinorConsent: true,
        requireExtendedFields: true,
        requireAdultConsent: true,
        registeredConsentDocumentKeys: registeredConsentKeys,
      }
    );

    const localDepartureDups = findDuplicateTravelerDocumentsInDeparture(
      preparedTravelers,
      userReservations,
      expedition.id,
      selectedDeparture.id,
      selectedDeparture.dateISO
    );
    for (const dup of localDepartureDups) {
      localErrors[`traveler_${dup.index}_documentId`] =
        `Este documento ya está inscrito en este evento (${dup.existingReservationCode}). Solo se permite 1 cupo por persona registrada.`;
    }
    const localEmailDups = findDuplicateTravelerEmailsInDeparture(
      preparedTravelers,
      userReservations,
      expedition.id,
      selectedDeparture.id,
      selectedDeparture.dateISO
    );
    for (const dup of localEmailDups) {
      if (!localErrors[`traveler_${dup.index}_email`]) {
        localErrors[`traveler_${dup.index}_email`] =
          `Este correo ya está inscrito en este evento (${dup.existingReservationCode}). Usa el correo propio de cada participante para que firme su consentimiento.`;
      }
    }

    travelers.forEach((t, idx) => {
      if (t.alreadyInEventCode && !localErrors[`traveler_${idx}_documentId`]) {
        localErrors[`traveler_${idx}_documentId`] =
          `Este documento ya está inscrito en esta fecha de salida (${t.alreadyInEventCode}). No se permiten registros repetidos en el mismo evento.`;
      }
      if (t.pendingFoundProfile && !t.fullName.trim()) {
        localErrors[`traveler_${idx}_documentId`] =
          'Este perfil ya está registrado. Pulsa "Rellenar campos" para cargar sus datos.';
      }
      const isSpotLockedSelf = idx === 0 && selfProfileLocked;
      const isSpotLockedCompanion =
        !isSpotLockedSelf && Boolean(t.lockedFromSystem && t.hasRegisteredConsent);
      const requiresDocFirst = idx > 0 || bookingFor === 'other';
      if (requiresDocFirst && !isSpotLockedSelf && !isSpotLockedCompanion) {
        const gate = getCompanionDocGateState({
          requiresDocVerificationFirst: true,
          isVerifying: lookupBusyIndex === idx,
          hasDocumentError: Boolean(localErrors[`traveler_${idx}_documentId`]),
          alreadyInEventCode: t.alreadyInEventCode,
          hasPendingFoundProfile: Boolean(t.pendingFoundProfile),
          lookupStatus: t.lookupStatus,
          autoFilledFromSystem: Boolean(t.autoFilledFromSystem),
        });
        if (!gate.canFillOtherFields && !localErrors[`traveler_${idx}_documentId`]) {
          localErrors[`traveler_${idx}_documentId`] =
            'Primero verifica el número de cédula de este participante para comprobar si ya está registrado en el sistema.';
        }
      }
    });

    const receiptCheck = validateReservationPaymentReceipt({
      url: receiptUrl || receiptCloudUrl,
      kind: receiptKind,
    });

    const receiptMatchesCurrentTotal = Boolean(
      receiptValidation?.ok &&
        Math.round(receiptValidation.expectedTotalCOP) === Math.round(pricing.totalCOP)
    );

    if (
      Object.keys(localErrors).length > 0 ||
      !paymentChannel ||
      !receiptCheck.ok ||
      !receiptMatchesCurrentTotal
    ) {
      const mergedErrors: Record<string, string> = { ...localErrors };
      if (!paymentChannel) {
        mergedErrors.paymentChannel = 'Selecciona Nequi, Llave o Daviplata.';
      }
      if (!receiptCheck.ok && receiptCheck.error) {
        mergedErrors.paymentReceipt = receiptCheck.error;
      } else if (receiptValidation?.ok && !receiptMatchesCurrentTotal) {
        mergedErrors.paymentReceipt =
          'El valor total de la reserva cambió. Vuelve a subir y validar el comprobante para el nuevo total.';
      } else if (!receiptValidation?.ok) {
        mergedErrors.paymentReceipt =
          receiptError ||
          receiptValidation?.reasons[0] ||
          'Sube un comprobante de pago válido al 3162270717.';
      }
      const hasDocDuplicateError = Object.entries(localErrors).some(
        ([k, v]) => k.endsWith('_documentId') && /repetid|ya está inscrito/i.test(v)
      );
      const hasConsentError = Object.keys(localErrors).some(
        (k) =>
          k.endsWith('_consentSignatureDataUrl') ||
          k.endsWith('_consentAccepted') ||
          k.endsWith('_minorConsentAccepted')
      );
      setErrors({
        ...mergedErrors,
        general: hasDocDuplicateError
          ? 'Hay documentos de identidad repetidos o ya registrados en esta fecha. Verifica cada participante antes de continuar.'
          : hasConsentError
          ? 'Completa la firma y el consentimiento informado de los participantes nuevos antes de confirmar.'
          : !paymentChannel
          ? 'Selecciona si realizaste tu pago por Nequi, Llave o Daviplata.'
          : !receiptCheck.ok || !receiptValidation?.ok
          ? mergedErrors.paymentReceipt ||
            'Debes subir un comprobante de pago válido antes de confirmar la reserva.'
          : 'Completa todos los datos obligatorios de cada viajero antes de continuar.',
      });
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const { reservation, expedition: updated } = await tribuApi.createReservation({
        expeditionId: expedition.id,
        departureId: selectedDeparture.id,
        bookingFor,
        emergencyPhone: primaryEmergencyPhone,
        spots,
        travelers: normalizedTravelers,
        paymentReceiptUrl: receiptCheck.normalizedUrl,
        paymentReceiptCloudUrl:
          receiptCloudUrl ||
          (isCloudReceiptRef(receiptCheck.normalizedUrl) ? receiptCheck.normalizedUrl : undefined),
        paymentReceiptKind: 'image',
        paymentReceiptName: receiptName || 'Comprobante de pago',
        paymentChannel,
        ...(receiptValidation?.referenceNumber
          ? { receiptReference: receiptValidation.referenceNumber }
          : {}),
        ...(receiptValidation?.receiptHash
          ? { receiptHash: receiptValidation.receiptHash }
          : {}),
      });
      if (canWriteToCloud()) {
        void saveReservationToCloud(reservation);
      }
      setConfirmedReservation(reservation);
      onReservationCreated(reservation, updated);
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors({
          ...err.errors,
          general: err.message,
        });
      } else {
        setErrors({
          general: err instanceof Error ? err.message : 'No se pudo completar la reserva.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exp-modal-title"
      data-testid="expedition-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
    >
      <div className="relative w-full max-w-5xl max-h-[94vh] sm:max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/15 bg-[#0B0E0D] shadow-2xl">
        {/* Subtle ambient color wash so taller content below a landscape image melts softly */}
        <div
          className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
          aria-hidden="true"
        >
          <SafeImage
            src={expedition.imageUrl}
            alt=""
            className="w-full h-full object-cover blur-3xl opacity-25 scale-105"
          />
        </div>

        {/* Scrollable modal body — image scrolls naturally together with the content */}
        <div data-testid="expedition-modal-scroll" className="relative z-10 flex-1 overflow-y-auto">
          <div className="relative min-h-full">
            {/* Full natural-ratio background image (no zoom/crop, starts behind the translucent top bar) */}
            <div
              className="pointer-events-none select-none absolute inset-x-0 top-0 z-0 overflow-hidden"
              aria-hidden="true"
            >
              <SafeImage
                src={expedition.imageUrl}
                alt=""
                className="w-full h-auto block opacity-85"
              />
              <div className="absolute inset-0 bg-linear-to-b from-[#0B0E0D]/12 via-[#0B0E0D]/48 via-[48%] to-[#0B0E0D]" />
            </div>

            {/* Always-visible sticky translucent top bar with Back button, ESC hint and persistent X */}
            <div className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#0B0E0D]/32 backdrop-blur-md border-b border-[#F3EFE6]/12">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  data-testid="expedition-modal-back"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/20 bg-[#0B0E0D]/55 backdrop-blur-sm px-3 py-1.5 text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Volver</span>
                </button>
                <span className="hidden sm:block text-xs text-[#F3EFE6]/85 drop-shadow-sm truncate">
                  {expedition.title}
                </span>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-[#F3EFE6]/80 drop-shadow-sm">
                  <span>Cerrar con</span>
                  <kbd className="px-1.5 py-0.5 rounded border border-[#F3EFE6]/20 bg-[#0B0E0D]/55 font-mono text-[10px] text-[#F3EFE6]">
                    Esc
                  </kbd>
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  data-testid="expedition-modal-close"
                  aria-label="Cerrar detalles de expedición"
                  className="w-9 h-9 rounded-full bg-[#0B0E0D]/55 backdrop-blur-sm border border-[#F3EFE6]/25 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Open hero title zone letting the image shine from the top */}
            <div className="relative z-10 pt-24 sm:pt-36 pb-4 sm:pb-6 px-6 sm:px-8">
              <p className="text-xs text-[#EAB344] font-medium drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                {expedition.ecosystem} · {expedition.municipality} · Dificultad {expedition.difficulty}
              </p>
              <h2
                id="exp-modal-title"
                className="font-display text-2xl sm:text-4xl font-bold text-[#F3EFE6] mt-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]"
              >
                {expedition.title}
              </h2>
            </div>

            <div className="relative z-10 p-6 sm:p-8 space-y-8">
          {confirmedReservation ? (() => {
            const { allEmails } = collectReservationNotificationRecipients(confirmedReservation);
            const whatsappLinks = buildReservationWhatsappLinks(confirmedReservation, expedition);
            return (
              <div className="space-y-6">
                <div className="space-y-3">
                  <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
                    Tu cupo está asegurado en la Tribu
                  </h3>
                  <p className="text-sm text-[#9AA59F]">
                    Guarda tu código QR o consúltalo en cualquier momento en la sección Mi Tribu.
                  </p>
                  <div
                    data-testid="reservation-email-sent-banner"
                    className="rounded-xl border border-[#3E9E6E]/40 bg-[#0E1B15] px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-[#F3EFE6]"
                  >
                    <Mail className="w-4 h-4 text-[#3E9E6E] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1.5 leading-relaxed">
                      {confirmedReservation.receiptValidation?.ok && (
                        <div className="space-y-1">
                          <p className="font-semibold text-[#6EE2A7]">
                            {confirmedReservation.receiptValidation.classification === 'pago_completo'
                              ? `Tu pago está totalmente pagado. ${DEEP_VERIFICATION_NOTE}`
                              : `Queda un faltante de ${formatCOP(
                                  confirmedReservation.receiptValidation.remainingBalanceCOP
                                )} por pagar (límite 5 días antes de la salida). ${DEEP_VERIFICATION_NOTE}`}
                          </p>
                          {confirmedReservation.receiptValidation.expectedTotalCOP > 0 &&
                            confirmedReservation.receiptValidation.amountCOP >
                              confirmedReservation.receiptValidation.expectedTotalCOP && (
                              <p
                                data-testid="reservation-extra-donation-note"
                                className="font-semibold text-[#EAB344]"
                              >
                                Gracias por tu pago extra, estás donando{' '}
                                {formatCOP(
                                  confirmedReservation.receiptValidation.amountCOP -
                                    confirmedReservation.receiptValidation.expectedTotalCOP
                                )}
                                .
                              </p>
                            )}
                        </div>
                      )}
                      <p>
                        Enviamos la confirmación de inscripción con toda la información del evento al correo personal de cada participante:{' '}
                        <strong className="text-white">
                          {allEmails.length > 0 ? allEmails.join(', ') : confirmedReservation.email}
                        </strong>
                        . El comprobante de pago se enviará a su correo y se habilitará su descarga en PDF en Mi Tribu únicamente cuando finalicemos la verificación profunda.
                      </p>
                    </div>
                  </div>

                  {whatsappLinks.length > 0 && (
                    <div
                      data-testid="reservation-whatsapp-verifications"
                      className="rounded-xl border border-[#25D366]/35 bg-[#0C1912] px-4 py-3.5 space-y-2.5"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#6EE2A7]">
                        <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Verificación por WhatsApp por cada participante (incluye fecha, altitud, recomendaciones, punto de encuentro e itinerario):
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {whatsappLinks.map((contact) =>
                          contact.whatsappUrl ? (
                            <a
                              key={`wa-confirm-${contact.index}`}
                              data-testid={`reservation-whatsapp-traveler-${contact.index}`}
                              href={contact.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#25D366]/55 bg-[#12291D] px-3 py-2 text-xs font-semibold text-[#6EE2A7] hover:bg-[#25D366] hover:text-[#0B0E0D] transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              Enviar verificación WhatsApp · {contact.fullName} ({contact.phone})
                            </a>
                          ) : (
                            <span
                              key={`wa-confirm-${contact.index}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#9AA59F]"
                            >
                              {contact.fullName} · Sin celular WhatsApp registrado
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <QrPassCard reservation={confirmedReservation} siteConfig={siteConfig} />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344]"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            );
          })() : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Left: Expedition details */}
              <div className="lg:col-span-6 space-y-6">
                <dl className="grid grid-cols-3 gap-4 pb-6 border-b border-[#F3EFE6]/10 text-xs">
                  <div>
                    <dt className="text-[#9AA59F] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" /> Fecha
                    </dt>
                    <dd data-testid="modal-selected-date" className="font-mono text-[#F3EFE6] mt-1">
                      {activeDateLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9AA59F] flex items-center gap-1">
                      <Mountain className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" /> Altitud
                    </dt>
                    <dd className="font-mono text-[#F3EFE6] mt-1 tabular-nums">
                      {expedition.altitudeMeters.toLocaleString('es-CO')} m
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9AA59F] flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" /> Cupos
                    </dt>
                    <dd
                      data-testid="modal-selected-spots"
                      className="font-mono text-[#F3EFE6] mt-1 tabular-nums"
                    >
                      {activeAvailableSpots} / {activeTotalSpots}
                    </dd>
                  </div>
                </dl>

                <WhatsAppText
                  testId="expedition-description"
                  text={expedition.description}
                  className="text-sm sm:text-[15px] leading-relaxed text-[#F3EFE6]/90"
                />

                {expedition.videoUrl && (
                  <SocialMediaEmbed
                    url={expedition.videoUrl}
                    posterUrl={expedition.imageUrl}
                    title="Video de la ruta"
                  />
                )}

                {expedition.mediaGallery && expedition.mediaGallery.length > 0 && (
                  <div data-testid="expedition-media-gallery" className="space-y-3">
                    <h3 className="font-display text-base font-bold text-[#F3EFE6]">
                      Videos, fotos y redes de la ruta
                    </h3>
                    <div className="space-y-3">
                      {expedition.mediaGallery
                        .filter((item) => item.url !== expedition.videoUrl)
                        .map((item) => (
                          <SocialMediaEmbed
                            key={item.id}
                            url={item.url}
                            kind={item.kind}
                            title={item.title}
                            posterUrl={expedition.imageUrl}
                          />
                        ))}
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-2.5 text-sm text-[#9AA59F]">
                  <MapPin className="w-4 h-4 text-[#D99B26] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong className="text-[#F3EFE6] font-medium">Punto de encuentro:</strong>{' '}
                    {expedition.meetingPoint} · Líder de Expedición: {expedition.guideName}
                  </span>
                </div>
              </div>

              {/* Right: Auth Gate OR Verified Reservation Form */}
              <div className="lg:col-span-6">
                <div className="rounded-xl border border-[#F3EFE6]/15 bg-[#0B0E0D]/72 backdrop-blur-md p-5 sm:p-6 space-y-5 shadow-lg">
                  <div className="flex items-baseline justify-between border-b border-[#F3EFE6]/10 pb-4">
                    <div>
                      <p className="text-xs text-[#9AA59F]">
                        {!user
                          ? 'Aporte por caminante'
                          : showRealPriceForMultiSpot
                          ? 'Aporte por caminante · Valor real'
                          : 'Aporte por caminante'}
                      </p>
                      {soldOut ? (
                        <p
                          data-testid="modal-exp-price"
                          className="font-mono text-2xl font-bold uppercase tracking-wide text-red-500"
                        >
                          CUPOS COMPLETOS
                        </p>
                      ) : user ? (
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <p
                            data-testid="modal-exp-price"
                            className={`font-mono text-2xl font-semibold tabular-nums ${
                              expedition.isPromo ? 'text-[#FACC15]' : 'text-[#F3EFE6]'
                            }`}
                          >
                            {formatCOP(displayedHeaderUnitPriceCOP)}
                          </p>
                          {showRealPriceForMultiSpot && (
                            <>
                              <span className="font-mono text-xs text-[#9AA59F] line-through tabular-nums">
                                {formatCOP(effectiveUnitPriceCOP)}
                              </span>
                              <span
                                data-testid="modal-special-discount-badge"
                                className="inline-flex items-center rounded-md border border-[#3E9E6E]/45 bg-[#3E9E6E]/15 px-2 py-0.5 text-[11px] font-semibold text-[#6EE2A7]"
                              >
                                Descuento especial
                              </span>
                            </>
                          )}
                          {expedition.isPromo && (
                            <span
                              data-testid="modal-exp-promo"
                              className="font-mono text-xs font-bold tracking-wide text-[#FACC15]"
                            >
                              En PROMO
                            </span>
                          )}
                        </div>
                      ) : (
                        <p
                          data-testid="modal-exp-price-locked"
                          className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-[#EAB344]"
                        >
                          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Inicia sesión para ver el precio y reservar
                        </p>
                      )}
                    </div>
                    <Compass className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
                  </div>

                  {/* Selector de fechas de salida (siempre visible con la fecha real) */}
                  {allDepartures.length > 0 && (
                    <div data-testid="departure-date-selector" className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#F3EFE6] flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                          {allDepartures.length > 1
                            ? 'Elige la fecha de salida'
                            : 'Fecha de salida programada'}
                        </span>
                        <span className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                          {allDepartures.length}{' '}
                          {allDepartures.length === 1 ? 'fecha' : 'fechas'}
                        </span>
                      </div>
                      <div
                        role="group"
                        aria-label="Fechas disponibles para esta expedición"
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                      >
                        {allDepartures
                          .filter(
                            (dep) =>
                              isStaff ||
                              isDeparturePast(dep.dateISO) ||
                              !isDepartureRegistrationClosed(dep.dateISO)
                          )
                          .map((dep) => {
                            const isDepPast = isDeparturePast(dep.dateISO);
                            const isDepClosed = !isDepPast && isDepartureRegistrationClosed(dep.dateISO);
                            const isSelected = !isDepPast && selectedDeparture?.id === dep.id;
                            const isDepSoldOut = !isDepPast && dep.availableSpots <= 0;
                            const formattedDate = formatDepartureDisplayDate(dep.dateISO, dep.dateLabel);
                            return (
                              <button
                                key={dep.id}
                                type="button"
                                disabled={isDepPast}
                                data-testid={`departure-option-${dep.dateISO}`}
                                aria-pressed={isSelected}
                                onClick={() => {
                                  if (isDepPast) return;
                                  setSelectedDepartureId(dep.id);
                                  setErrors({});
                                }}
                                className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                                  isDepPast
                                    ? 'border-[#F3EFE6]/10 bg-[#121715]/60 text-[#9AA59F]/70 opacity-65 cursor-not-allowed'
                                    : isSelected
                                    ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#F3EFE6]'
                                    : 'border-[#F3EFE6]/15 bg-[#121715] text-[#9AA59F] hover:border-[#F3EFE6]/35 hover:text-[#F3EFE6]'
                                }`}
                              >
                                <span className="block font-mono text-xs font-semibold text-[#F3EFE6]">
                                  {formattedDate.dateText}
                                </span>
                                {formattedDate.subtitle && (
                                  <span className="block text-[11px] text-[#9AA59F] truncate mt-0.5">
                                    {formattedDate.subtitle}
                                  </span>
                                )}
                                <span
                                  className={`block font-mono text-[11px] mt-0.5 tabular-nums ${
                                    isDepPast
                                      ? 'text-[#9AA59F]'
                                      : isDepSoldOut
                                      ? 'text-red-500 font-bold'
                                      : isDepClosed
                                      ? 'text-[#EAB344]'
                                      : isSelected
                                      ? 'text-[#3E9E6E]'
                                      : 'text-[#9AA59F]'
                                  }`}
                                >
                                  {isDepPast
                                    ? 'Fecha realizada'
                                    : isDepSoldOut
                                    ? 'CUPOS COMPLETOS'
                                    : isDepClosed
                                    ? `Oculto · ${dep.availableSpots} sobran`
                                    : `${dep.availableSpots} ${dep.availableSpots === 1 ? 'cupo libre' : 'cupos libres'}`}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {selectedDepartureClosedForPublic && isStaff && (
                    <div className="rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/10 px-3.5 py-2.5 text-xs text-[#F3EFE6]">
                      <strong className="text-[#EAB344]">Modo oculto para el público:</strong>{' '}
                      las inscripciones cerraron el{' '}
                      {formatDepartureRegistrationCutoff(selectedDeparture?.dateISO) ||
                        'mediodía (3 días antes del evento)'}
                      . Solo cuentas con cargo asignado pueden ver los{' '}
                      <strong>{activeAvailableSpots}</strong> cupos restantes.
                    </div>
                  )}

                  {noUpcomingDates ? (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-sm font-semibold text-[#EAB344]">
                        Inscripciones cerradas / Próximamente nuevas fechas
                      </p>
                      <p className="text-xs text-[#9AA59F]">
                        Por organización logística, las inscripciones cierran 3 días antes de cada
                        salida (ej. miércoles a mediodía para salidas de domingo). Escríbenos desde
                        Soporte Tribu para enterarte de la próxima fecha.
                      </p>
                    </div>
                  ) : soldOut ? (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-sm font-bold uppercase tracking-wide text-red-500">
                        CUPOS COMPLETOS para el {activeDateLabel}
                      </p>
                      <p className="text-xs text-[#9AA59F]">
                        {bookableDepartures.length > 1
                          ? 'Selecciona otra fecha disponible arriba o escríbenos desde Soporte Tribu.'
                          : 'Escríbenos desde Soporte Tribu para sumarte a la lista de la próxima fecha.'}
                      </p>
                    </div>
                  ) : !user ? (
                    /* Mandatory Sign-In Gate */
                    <div data-testid="booking-auth-gate" className="space-y-4">
                      <div className="rounded-lg border border-[#D99B26]/30 bg-[#121715] p-4 space-y-2">
                        <p className="text-sm font-semibold text-[#F3EFE6] flex items-center gap-2">
                          <Lock className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />
                          Inicia sesión para reservar tu cupo
                        </p>
                        <p className="text-xs text-[#9AA59F] leading-relaxed">
                          Verificamos tu cuenta con Google o con tu registro en Nariño Tribu para
                          confirmar tu identidad, emitir el seguro de ruta y asociar tu pase QR.
                        </p>
                        {configuredFirstTripPercent > 0 && (
                          <p className="text-xs text-[#EAB344] flex items-start gap-1.5 pt-1 border-t border-[#F3EFE6]/10">
                            <Gift className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              ¿Primera salida? Al registrarte obtienes{' '}
                              <strong>{configuredFirstTripPercent}% de descuento</strong> en tu
                              cupo principal.
                            </span>
                          </p>
                        )}
                      </div>

                      {authErrors.general && (
                        <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                          {authErrors.general}
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={authBusy}
                        data-testid="modal-google-login"
                        className="w-full py-2.5 px-4 rounded-lg bg-white text-[#1f1f1f] text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 flex items-center justify-center gap-3 transition-colors shadow-sm"
                      >
                        <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                        <span>{authBusy ? 'Conectando...' : 'Continuar con Google'}</span>
                      </button>

                      <div className="flex items-center gap-3 text-[11px] font-mono text-[#9AA59F]">
                        <span className="flex-1 h-px bg-[#F3EFE6]/10" />
                        <span>o usa tu cuenta</span>
                        <span className="flex-1 h-px bg-[#F3EFE6]/10" />
                      </div>

                      {!showEmailForm ? (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAuthMode('login');
                              setShowEmailForm(true);
                            }}
                            className="py-2.5 px-3 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26]"
                          >
                            Ingresar con correo
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAuthMode('register');
                              setShowEmailForm(true);
                            }}
                            className="py-2.5 px-3 rounded-lg border border-[#D99B26]/45 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D]"
                          >
                            Crear cuenta
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleEmailAuth} noValidate className="space-y-3">
                          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#F3EFE6]/10 bg-[#121715] p-1">
                            <button
                              type="button"
                              onClick={() => {
                                setAuthMode('login');
                                setAuthErrors({});
                              }}
                              className={`py-1.5 rounded text-xs font-semibold ${
                                authMode === 'login'
                                  ? 'bg-[#D99B26] text-[#0B0E0D]'
                                  : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                              }`}
                            >
                              Iniciar sesión
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAuthMode('register');
                                setAuthErrors({});
                              }}
                              className={`py-1.5 rounded text-xs font-semibold ${
                                authMode === 'register'
                                  ? 'bg-[#D99B26] text-[#0B0E0D]'
                                  : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                              }`}
                            >
                              Crear cuenta
                            </button>
                          </div>

                          {authMode === 'register' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div>
                                <input
                                  type="text"
                                  value={authFullName}
                                  onChange={(e) => setAuthFullName(e.target.value)}
                                  placeholder="Nombre completo"
                                  aria-label="Nombre completo"
                                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                                />
                                {authErrors.fullName && (
                                  <p className="text-[11px] text-red-400 mt-1">{authErrors.fullName}</p>
                                )}
                              </div>
                              <input
                                type="text"
                                value={authCity}
                                onChange={(e) => setAuthCity(e.target.value)}
                                placeholder="Ciudad"
                                aria-label="Ciudad"
                                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                              />
                            </div>
                          )}

                          <div>
                            <input
                              type="email"
                              value={authEmail}
                              onChange={(e) => setAuthEmail(e.target.value)}
                              placeholder="Correo electrónico"
                              aria-label="Correo electrónico"
                              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                            />
                            {authErrors.email && (
                              <p className="text-[11px] text-red-400 mt-1">{authErrors.email}</p>
                            )}
                          </div>

                          <div>
                            <input
                              type="password"
                              value={authPassword}
                              onChange={(e) => setAuthPassword(e.target.value)}
                              placeholder="Contraseña (mín. 8 caracteres)"
                              aria-label="Contraseña"
                              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                            />
                            {authErrors.password && (
                              <p className="text-[11px] text-red-400 mt-1">{authErrors.password}</p>
                            )}
                          </div>

                          {authMode === 'register' && (
                            <div>
                              <input
                                type="password"
                                value={authConfirmPassword}
                                onChange={(e) => setAuthConfirmPassword(e.target.value)}
                                placeholder="Confirmar contraseña"
                                aria-label="Confirmar contraseña"
                                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                              />
                              {authErrors.confirmPassword && (
                                <p className="text-[11px] text-red-400 mt-1">
                                  {authErrors.confirmPassword}
                                </p>
                              )}
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={authBusy}
                            className="w-full py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
                          >
                            {authBusy
                              ? 'Verificando...'
                              : authMode === 'register'
                              ? 'Crear cuenta y continuar'
                              : 'Ingresar y reservar'}
                          </button>
                        </form>
                      )}

                      <p className="text-[11px] text-center text-[#9AA59F]">
                        ¿Prefieres administrar tu perfil completo?{' '}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigate('/acceso');
                          }}
                          className="text-[#EAB344] hover:underline"
                        >
                          Ir a Mi Tribu
                        </button>
                      </p>
                    </div>
                  ) : !purchaseConsentStatus.canPurchase ? (
                    /* Mandatory Informed Consent Gate for Authenticated Users Missing Consent Data */
                    <div
                      data-testid="expedition-consent-required-gate"
                      className="space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs bg-[#121715] border border-[#3E9E6E]/30 rounded-lg px-3 py-2">
                        <span className="text-[#3E9E6E] flex items-center gap-1.5 font-medium truncate">
                          <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Cuenta verificada: <strong className="text-[#F3EFE6]">{user.fullName}</strong>
                        </span>
                      </div>

                      <div className="rounded-xl border border-[#D99B26]/55 bg-[#D99B26]/10 p-4 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <Lock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="space-y-1.5">
                            <p className="text-sm font-semibold text-[#F3EFE6]">
                              Completa tu consentimiento informado para habilitar tus compras
                            </p>
                            <p className="text-xs text-[#9AA59F] leading-relaxed">
                              Por seguridad en montaña y cobertura de seguro, no puedes reservar
                              expediciones, comprar en la tienda ni contratar líderes de expedición hasta completar
                              todos tus datos y firmar el consentimiento informado.
                            </p>
                          </div>
                        </div>

                        {purchaseConsentStatus.missingLabels.length > 0 && (
                          <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 p-3 space-y-1.5">
                            <p className="text-[11px] font-semibold text-[#EAB344]">
                              Datos pendientes ({purchaseConsentStatus.missingLabels.length}):
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {purchaseConsentStatus.missingLabels.map((label) => (
                                <span
                                  key={label}
                                  className="inline-flex items-center rounded-md border border-[#D99B26]/35 bg-[#121715] px-2 py-0.5 text-[11px] text-[#F3EFE6]"
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid="expedition-complete-consent-btn"
                        onClick={() => {
                          if (onOpenConsentModal) {
                            onOpenConsentModal();
                          } else {
                            onClose();
                            onNavigate('/acceso');
                          }
                        }}
                        className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors flex items-center justify-center gap-2"
                      >
                        <FileText className="w-4 h-4" aria-hidden="true" />
                        Completar y firmar consentimiento informado
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigate('/acceso');
                        }}
                        className="w-full py-2 px-3 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-medium text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#F3EFE6]/30 transition-colors"
                      >
                        Ir a Mi Tribu para revisar mi perfil
                      </button>
                    </div>
                  ) : (
                    /* Authenticated Booking Form */
                    <form onSubmit={handleReserve} noValidate className="space-y-4">
                      <div className="flex items-center justify-between gap-2 text-xs bg-[#121715] border border-[#3E9E6E]/30 rounded-lg px-3 py-2">
                        <span className="text-[#3E9E6E] flex items-center gap-1.5 font-medium truncate">
                          <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Cuenta verificada: <strong className="text-[#F3EFE6]">{user.fullName}</strong>
                        </span>
                      </div>

                      {errors.general && (
                        <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                          {errors.general}
                        </p>
                      )}

                      {/* 1. ¿Para quién es la reserva? */}
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[#F3EFE6]">
                          ¿Para quién es esta reserva?
                        </span>
                        <div
                          role="group"
                          aria-label="Tipo de reserva"
                          className="grid grid-cols-2 gap-2"
                        >
                          <button
                            type="button"
                            data-testid="booking-for-self"
                            aria-pressed={bookingFor === 'self'}
                            disabled={hasExistingSelfBooking}
                            title={
                              hasExistingSelfBooking
                                ? `Ya tienes tu cupo reservado en esta salida (${existingSelfCode}). Usa «Para otra persona».`
                                : undefined
                            }
                            onClick={() => handleSwitchBookingFor('self')}
                            className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                              hasExistingSelfBooking
                                ? 'border-red-500/65 bg-red-950/45 text-red-300 opacity-95 cursor-not-allowed'
                                : bookingFor === 'self'
                                ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                                : 'border-[#F3EFE6]/15 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
                            }`}
                          >
                            {hasExistingSelfBooking ? 'Para mí (ya inscrito)' : 'Para mí'}
                          </button>
                          <button
                            type="button"
                            data-testid="booking-for-other"
                            aria-pressed={bookingFor === 'other'}
                            onClick={() => handleSwitchBookingFor('other')}
                            className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                              bookingFor === 'other'
                                ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                                : 'border-[#F3EFE6]/15 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
                            }`}
                          >
                            Para otra persona
                          </button>
                        </div>
                        {hasExistingSelfBooking && (
                          <div
                            role="alert"
                            data-testid="self-booking-locked-notice"
                            className="rounded-xl border border-red-500/60 bg-red-950/35 p-3 text-[11px] text-red-200 leading-relaxed space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                <Lock className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                                <span className="font-semibold text-red-300">
                                  Tus datos ya fueron usados en este evento ({existingSelfCode})
                                </span>
                              </div>
                              <span className="inline-flex items-center rounded-md border border-red-500/60 bg-red-950/60 px-2 py-0.5 text-[10px] font-semibold text-red-300 shrink-0">
                                Bloqueado
                              </span>
                            </div>
                            <p className="text-red-200/90">
                              <strong className="text-white">{user.fullName}</strong>
                              {user.documentId ? ` · ${user.documentType || 'C.C.'} ${user.documentId}` : ''}.
                              No puedes volver a usar los mismos datos en este mismo evento; usa{' '}
                              <strong className="text-white">«Para otra persona»</strong> con otra
                              cédula, correo y consentimiento firmado.
                            </p>
                          </div>
                        )}
                      </div>

                      {/* First-trip welcome bonus status banner */}
                      {userEligibleForFirstTrip && configuredFirstTripPercent > 0 && (
                        <div
                          data-testid="booking-first-trip-banner"
                          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                            firstTripAppliesNow
                              ? 'border-[#3E9E6E]/45 bg-[#3E9E6E]/12 text-[#F3EFE6]'
                              : 'border-[#D99B26]/35 bg-[#D99B26]/10 text-[#F3EFE6]'
                          }`}
                        >
                          <Gift
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              firstTripAppliesNow ? 'text-[#3E9E6E]' : 'text-[#EAB344]'
                            }`}
                            aria-hidden="true"
                          />
                          {firstTripAppliesNow ? (
                            <div className="space-y-0.5 leading-relaxed">
                              <p className="font-semibold text-[#6EE2A7]">
                                Bono de primer viaje aplicado (-{pricing.firstTripDiscountPercent}% · ahorras{' '}
                                {formatCOP(pricing.firstTripDiscountAmountCOP)})
                              </p>
                              <p className="text-[11px] text-[#9AA59F]">
                                {spots > 1
                                  ? 'Válido únicamente para tu cupo principal (viajero #1); los cupos acompañantes conservan su tarifa normal.'
                                  : 'Descuento exclusivo aplicado automáticamente a tu cupo principal en tu primera salida con la tribu.'}
                              </p>
                            </div>
                          ) : hasExistingSelfBooking ? (
                            <p className="text-[11px] text-[#EAB344] leading-relaxed">
                              Tienes un bono de primer viaje, pero solo aplica a tu cupo principal y
                              ya estás inscrito en esta salida.
                            </p>
                          ) : (
                            <p className="text-[11px] text-[#EAB344] leading-relaxed">
                              Tienes un bono activo del{' '}
                              <strong>{configuredFirstTripPercent}% de descuento</strong> para tu
                              primera salida, pero es válido únicamente para tu{' '}
                              <strong>cupo principal</strong>. Selecciona «Para mí» para aplicarlo.
                            </p>
                          )}
                        </div>
                      )}

                      {/* 2. Cantidad de cupos (solo flechas) */}
                      <div>
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2">
                          <div>
                            <span id="res-spots-label" className="block text-xs font-medium text-[#F3EFE6]">
                              Cantidad de cupos
                            </span>
                            <span className="block text-[11px] font-mono text-[#9AA59F] tabular-nums">
                              Máx. {activeAvailableSpots} disponibles · {activeDateLabel}
                            </span>
                          </div>
                          <div
                            role="group"
                            aria-labelledby="res-spots-label"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#F3EFE6]/12 bg-[#0B0E0D] p-1 select-none shrink-0"
                          >
                            <button
                              type="button"
                              onClick={handleDecrementSpots}
                              disabled={spots <= 1}
                              aria-label="Disminuir cupos"
                              className="w-8 h-8 rounded-md flex items-center justify-center text-[#F3EFE6] hover:bg-[#181F1C] hover:text-[#EAB344] disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-[#F3EFE6] transition-colors shrink-0"
                            >
                              <ChevronDown className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <span
                              data-testid="spots-count"
                              aria-live="polite"
                              className="font-mono text-sm font-semibold text-[#F3EFE6] tabular-nums min-w-[5.25rem] text-center whitespace-nowrap px-1"
                            >
                              {spots} {spots === 1 ? 'cupo' : 'cupos'}
                            </span>
                            <button
                              type="button"
                              onClick={handleIncrementSpots}
                              disabled={spots >= activeAvailableSpots}
                              aria-label="Aumentar cupos"
                              className="w-8 h-8 rounded-md flex items-center justify-center text-[#F3EFE6] hover:bg-[#181F1C] hover:text-[#EAB344] disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-[#F3EFE6] transition-colors shrink-0"
                            >
                              <ChevronUp className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        {errors.spots && <p className="text-xs text-red-400 mt-1">{errors.spots}</p>}
                      </div>

                      {pricing.specialDiscountApplied && (
                        <div
                          data-testid="special-discount-banner"
                          className="rounded-lg border border-[#3E9E6E]/45 bg-[#3E9E6E]/10 px-3 py-2.5 text-xs flex items-start gap-2 text-[#F3EFE6]"
                        >
                          <Tag className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#3E9E6E]" aria-hidden="true" />
                          <span className="leading-relaxed">
                            <strong className="text-[#6EE2A7] font-semibold">
                              Tarifa especial por ser parte de la Tribu,
                            </strong>{' '}
                            súper promo{' '}
                            <span className="font-mono text-[#F3EFE6] tabular-nums">
                              {formatCOP(expedition.priceCOP)}
                            </span>{' '}
                            por acompañante (ahorras{' '}
                            <span className="font-mono text-[#6EE2A7] tabular-nums">
                              {formatCOP(pricing.specialDiscountAmountCOP)}
                            </span>
                            ).
                          </span>
                        </div>
                      )}

                      {pricing.tiers.length > 0 && (
                        <div
                          data-testid="group-discount-banner"
                          className={`rounded-lg border px-3 py-2.5 text-xs space-y-2 ${
                            pricing.applied
                              ? 'border-[#3E9E6E]/45 bg-[#3E9E6E]/10 text-[#F3EFE6]'
                              : 'border-[#D99B26]/30 bg-[#121715] text-[#9AA59F]'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <Tag
                              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                pricing.applied ? 'text-[#3E9E6E]' : 'text-[#EAB344]'
                              }`}
                              aria-hidden="true"
                            />
                            {pricing.applied && pricing.activeTier ? (
                              <span className="leading-relaxed">
                                <strong className="text-[#3E9E6E] font-semibold">
                                  Descuento grupal del {pricing.discountPercent}% aplicado
                                </strong>{' '}
                                · Ahorras{' '}
                                <span className="font-mono text-[#F3EFE6] tabular-nums">
                                  {formatCOP(pricing.discountAmountCOP)}
                                </span>
                                {pricing.nextTier &&
                                activeAvailableSpots >= pricing.nextTier.minSpots ? (
                                  <>
                                    {' '}
                                    · Agrega{' '}
                                    <span className="font-mono text-[#EAB344] tabular-nums">
                                      {pricing.spotsNeededForNextTier}{' '}
                                      {pricing.spotsNeededForNextTier === 1 ? 'cupo' : 'cupos'}
                                    </span>{' '}
                                    para subir al{' '}
                                    <strong className="text-[#EAB344] font-semibold">
                                      {pricing.nextTier.percent}%
                                    </strong>
                                    .
                                  </>
                                ) : pricing.tiers.length > 1 && !pricing.nextTier ? (
                                  <> · ¡Máximo nivel alcanzado!</>
                                ) : (
                                  '.'
                                )}
                              </span>
                            ) : pricing.nextTier &&
                              activeAvailableSpots >= pricing.nextTier.minSpots ? (
                              <span className="leading-relaxed">
                                <strong className="text-[#EAB344] font-medium">
                                  Descuento grupal: {pricing.nextTier.percent}% desde{' '}
                                  {pricing.nextTier.minSpots} cupos
                                </strong>{' '}
                                · te faltan{' '}
                                <span className="font-mono text-[#F3EFE6] tabular-nums">
                                  {pricing.spotsNeededForNextTier}{' '}
                                  {pricing.spotsNeededForNextTier === 1 ? 'cupo' : 'cupos'}
                                </span>
                                .
                              </span>
                            ) : (
                              <span className="leading-relaxed">
                                Descuento grupal desde {pricing.tiers[0].minSpots} cupos (quedan{' '}
                                {activeAvailableSpots} disponibles).
                              </span>
                            )}
                          </div>

                          {pricing.tiers.length > 1 && (
                            <div
                              data-testid="group-discount-ladder"
                              className="pt-2 border-t border-[#F3EFE6]/10 flex flex-wrap gap-1.5"
                            >
                              {pricing.tiers.map((tier) => {
                                const isActive =
                                  pricing.activeTier?.minSpots === tier.minSpots;
                                const isReached = spots >= tier.minSpots;
                                return (
                                  <span
                                    key={`ladder-tier-${tier.minSpots}`}
                                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] tabular-nums border ${
                                      isActive
                                        ? 'border-[#3E9E6E] bg-[#3E9E6E]/20 text-[#F3EFE6] font-semibold'
                                        : isReached
                                        ? 'border-[#3E9E6E]/35 bg-[#3E9E6E]/10 text-[#9AA59F]'
                                        : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F]'
                                    }`}
                                  >
                                    <span>{tier.minSpots}+ cupos</span>
                                    <span aria-hidden="true">→</span>
                                    <span className={isActive ? 'text-[#3E9E6E]' : 'text-[#EAB344]'}>
                                      {tier.percent}%
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {pricing.minorDiscountPercent > 0 && (
                        <div
                          data-testid="minor-discount-banner"
                          className={`rounded-lg border px-3 py-2.5 text-xs flex items-start gap-2 ${
                            pricing.minorApplied
                              ? 'border-[#3E9E6E]/45 bg-[#3E9E6E]/10 text-[#F3EFE6]'
                              : 'border-[#D99B26]/30 bg-[#121715] text-[#9AA59F]'
                          }`}
                        >
                          <Baby
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              pricing.minorApplied ? 'text-[#3E9E6E]' : 'text-[#EAB344]'
                            }`}
                            aria-hidden="true"
                          />
                          {pricing.minorApplied ? (
                            <span className="leading-relaxed">
                              <strong className="text-[#3E9E6E] font-semibold">
                                Descuento para menores del {pricing.minorDiscountPercent}% aplicado
                              </strong>{' '}
                              ({pricing.minorEligibleCount}{' '}
                              {pricing.minorEligibleCount === 1 ? 'menor' : 'menores'} ≤{' '}
                              {pricing.minorMaxAge} años) · Ahorras{' '}
                              <span className="font-mono text-[#F3EFE6] tabular-nums">
                                {formatCOP(pricing.minorDiscountAmountCOP)}
                              </span>
                              .
                            </span>
                          ) : (
                            <span className="leading-relaxed">
                              <strong className="text-[#EAB344] font-medium">
                                Tarifa especial menores: {pricing.minorDiscountPercent}% de descuento
                              </strong>{' '}
                              (hasta los {pricing.minorMaxAge} años) · Marca el botón{' '}
                              <span className="text-[#F3EFE6]">Menor de edad</span> en el cupo
                              correspondiente.
                            </span>
                          )}
                        </div>
                      )}

                      {/* 3. Datos de los viajeros (Titular + Acompañantes si spots >= 2) */}
                      <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                        {travelers.map((traveler, idx) => {
                          const isPrimary = idx === 0;
                          const isLockedSelf = isPrimary && selfProfileLocked;
                          const isLockedCompanion =
                            !isLockedSelf &&
                            Boolean(traveler.lockedFromSystem && traveler.hasRegisteredConsent);
                          const title = isPrimary
                            ? bookingFor === 'other'
                              ? 'Datos del viajero titular (otra persona)'
                              : isLockedSelf
                              ? 'Tus datos registrados (compra directa)'
                              : 'Tus datos como viajero titular'
                            : `Acompañante ${idx} de ${spots - 1}`;
                          const parsedAge = Number(traveler.age.trim());
                          const hasTypedAge =
                            traveler.age.trim() !== '' &&
                            Number.isInteger(parsedAge) &&
                            parsedAge >= 1;
                          const minorDiscountAppliesToTraveler =
                            traveler.isMinor &&
                            pricing.minorDiscountPercent > 0 &&
                            (!hasTypedAge || parsedAge <= pricing.minorMaxAge);
                          const spotUnitPriceForTraveler =
                            idx === 0 ? effectiveUnitPriceCOP : expedition.priceCOP;
                          const minorSpotSavings = minorDiscountAppliesToTraveler
                            ? Math.round((spotUnitPriceForTraveler * pricing.minorDiscountPercent) / 100)
                            : 0;

                          // Read-only locked card for registered profile (Self Spot 1 OR filled Companion)
                          if (isLockedSelf || isLockedCompanion) {
                            const userDocKey = user?.documentId
                              ? normalizeDocumentIdKey(user.documentId)
                              : '';
                            const travelerDocKey = normalizeDocumentIdKey(traveler.documentId);
                            const isSelfAlreadyBooked =
                              hasExistingSelfBooking &&
                              (isLockedSelf ||
                                (userDocKey.length >= 5 && travelerDocKey === userDocKey));
                            const localEventDupCode =
                              travelerDocKey.length >= 5
                                ? findDuplicateTravelerDocumentsInDeparture(
                                    [{ documentId: traveler.documentId }],
                                    userReservations,
                                    expedition.id,
                                    selectedDeparture?.id,
                                    selectedDeparture?.dateISO || expedition.dateISO
                                  )[0]?.existingReservationCode
                                : undefined;
                            const isCardUsedInEvent =
                              isSelfAlreadyBooked ||
                              Boolean(traveler.alreadyInEventCode) ||
                              Boolean(localEventDupCode);
                            const usedEventCode =
                              traveler.alreadyInEventCode ||
                              localEventDupCode ||
                              (isSelfAlreadyBooked ? existingSelfCode : null);
                            return (
                              <div
                                key={`traveler-card-${idx}`}
                                data-testid={`traveler-locked-profile-${idx}`}
                                className={`rounded-xl border p-3.5 space-y-3 ${
                                  isCardUsedInEvent
                                    ? 'border-red-500/65 bg-red-950/30'
                                    : 'border-[#3E9E6E]/40 bg-[#121715]'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <p
                                      className={`text-xs font-semibold truncate ${
                                        isCardUsedInEvent ? 'text-red-300' : 'text-[#EAB344]'
                                      }`}
                                    >
                                      {title}
                                    </p>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                        isCardUsedInEvent
                                          ? 'border-red-500/60 bg-red-950/55 text-red-300'
                                          : 'border-[#3E9E6E]/45 bg-[#3E9E6E]/15 text-[#3E9E6E]'
                                      }`}
                                    >
                                      <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                      {isCardUsedInEvent ? 'Ya inscrito · Bloqueado' : 'Bloqueado'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {isLockedCompanion && (
                                      <button
                                        type="button"
                                        data-testid={`traveler-unlock-btn-${idx}`}
                                        onClick={() => handleUnlockCompanion(idx)}
                                        className="rounded-md border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2 py-0.5 text-[10px] font-medium text-[#9AA59F] hover:border-[#D99B26] hover:text-[#F3EFE6] transition-colors"
                                      >
                                        Cambiar cédula
                                      </button>
                                    )}
                                    <span className="font-mono text-[10px] text-[#9AA59F]">
                                      Cupo {idx + 1} / {spots}
                                    </span>
                                  </div>
                                </div>

                                {/* Compact read-only summary grid */}
                                <dl className="grid grid-cols-1 gap-y-1.5 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3 text-[11px]">
                                  <div className="flex items-baseline justify-between gap-3 border-b border-[#F3EFE6]/8 pb-1.5">
                                    <dt className="text-[#9AA59F] shrink-0">Participante</dt>
                                    <dd className="font-semibold text-[#F3EFE6] text-right truncate">
                                      {traveler.fullName}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Documento</dt>
                                    <dd className="font-mono text-[#F3EFE6] text-right">
                                      {traveler.documentType} {traveler.documentId}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Expedición</dt>
                                    <dd className="text-[#F3EFE6] text-right truncate">
                                      {traveler.documentIssuePlace || '—'}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Nacimiento / Edad</dt>
                                    <dd className="font-mono text-[#F3EFE6] text-right">
                                      {traveler.birthDate || '—'}
                                      {traveler.age ? ` (${traveler.age} años)` : ''}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Teléfono</dt>
                                    <dd className="font-mono text-[#F3EFE6] text-right">
                                      {traveler.phone || '—'}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">EPS / RH</dt>
                                    <dd className="text-[#F3EFE6] text-right truncate">
                                      {traveler.eps || '—'}
                                      {traveler.bloodType ? ` · ${traveler.bloodType}` : ''}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Ciudad</dt>
                                    <dd className="text-[#F3EFE6] text-right truncate">
                                      {traveler.departureCity || '—'}
                                    </dd>
                                  </div>
                                  <div className="flex items-baseline justify-between gap-3">
                                    <dt className="text-[#9AA59F] shrink-0">Emergencia</dt>
                                    <dd className="text-[#F3EFE6] text-right truncate">
                                      {traveler.emergencyContactName || '—'}
                                      {traveler.emergencyPhone ? ` · ${traveler.emergencyPhone}` : ''}
                                    </dd>
                                  </div>
                                </dl>

                                {errors[`traveler_${idx}_documentId`] && (
                                  <p
                                    role="alert"
                                    data-testid={`traveler-doc-error-${idx}`}
                                    className="text-[11px] text-red-400 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2"
                                  >
                                    {errors[`traveler_${idx}_documentId`]}
                                  </p>
                                )}

                                {/* Consent verified badge (turns red if already used in this event) + view document */}
                                <div
                                  data-testid={`traveler-consent-registered-${idx}`}
                                  className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                                    isCardUsedInEvent
                                      ? 'border-red-500/55 bg-red-950/45'
                                      : 'border-[#3E9E6E]/45 bg-[#3E9E6E]/10'
                                  }`}
                                >
                                  <div
                                    className={`flex items-center gap-2 text-[11px] ${
                                      isCardUsedInEvent ? 'text-red-200' : 'text-[#F3EFE6]'
                                    }`}
                                  >
                                    {isCardUsedInEvent ? (
                                      <AlertTriangle
                                        className="w-4 h-4 text-red-400 shrink-0"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ShieldCheck
                                        className="w-4 h-4 text-[#3E9E6E] shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>
                                      {isCardUsedInEvent
                                        ? `Estos datos ya están registrados en este evento${
                                            usedEventCode ? ` (${usedEventCode})` : ''
                                          }. No se pueden volver a usar.`
                                        : 'Consentimiento informado firmado y registrado en el sistema'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    data-testid={`traveler-view-registered-consent-${idx}`}
                                    onClick={() => setConsentViewer({ idx, mode: 'adult' })}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#3E9E6E]/50 bg-[#0B0E0D] px-2.5 py-1 text-[11px] font-medium text-[#EAB344] hover:border-[#EAB344] transition-colors"
                                  >
                                    <FileText className="w-3 h-3" aria-hidden="true" />
                                    Ver documento
                                  </button>
                                </div>

                                {isLockedSelf && (
                                  <div
                                    data-testid="traveler-locked-edit-hint-0"
                                    className="rounded-lg border border-[#D99B26]/30 bg-[#D99B26]/8 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                  >
                                    <p className="text-[#9AA59F] leading-relaxed">
                                      Tus datos están bloqueados para compra directa. Si deseas
                                      cambiar algún dato, modifica tu consentimiento en tu perfil.
                                    </p>
                                    <button
                                      type="button"
                                      data-testid="traveler-go-edit-consent-btn"
                                      onClick={() => {
                                        onClose();
                                        onNavigate('/acceso');
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border border-[#D99B26]/50 bg-[#0B0E0D] px-2.5 py-1 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors shrink-0"
                                    >
                                      <UserCheck className="w-3 h-3" aria-hidden="true" />
                                      Modificar en Mi Tribu
                                    </button>
                                  </div>
                                )}

                                {/* Only event-specific meal selector remains editable */}
                                {mealConfig.mealEnabled && mealConfig.mealOptions.length > 0 && (
                                  <div data-testid={`traveler-meal-field-${idx}`}>
                                    <label
                                      htmlFor={`t-${idx}-meal`}
                                      className="block text-[11px] font-medium text-[#EAB344] mb-1"
                                    >
                                      Comida (menú del evento)
                                    </label>
                                    <select
                                      id={`t-${idx}-meal`}
                                      data-testid={`traveler-meal-select-${idx}`}
                                      value={traveler.mealPreference}
                                      onChange={(e) =>
                                        updateTravelerField(idx, 'mealPreference', e.target.value)
                                      }
                                      className="w-full rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                    >
                                      <option value="">Seleccionar opción...</option>
                                      {mealConfig.mealOptions.map((meal) => (
                                        <option key={meal} value={meal}>
                                          {meal}
                                        </option>
                                      ))}
                                    </select>
                                    {errors[`traveler_${idx}_mealPreference`] && (
                                      <p className="text-[11px] text-red-400 mt-0.5">
                                        {errors[`traveler_${idx}_mealPreference`]}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          const requiresDocVerificationFirst = !isPrimary || bookingFor === 'other';
                          const docGate = getCompanionDocGateState({
                            requiresDocVerificationFirst,
                            isVerifying: lookupBusyIndex === idx,
                            hasDocumentError: Boolean(errors[`traveler_${idx}_documentId`]),
                            alreadyInEventCode: traveler.alreadyInEventCode,
                            hasPendingFoundProfile: Boolean(traveler.pendingFoundProfile),
                            lookupStatus: traveler.lookupStatus,
                            autoFilledFromSystem: Boolean(traveler.autoFilledFromSystem),
                          });

                          const hasDuplicateCardError =
                            Boolean(traveler.alreadyInEventCode) ||
                            Boolean(errors[`traveler_${idx}_documentId`]) ||
                            Boolean(errors[`traveler_${idx}_email`]);

                          return (
                            <div
                              key={`traveler-card-${idx}`}
                              data-testid={`traveler-form-${idx}`}
                              className={`rounded-lg border p-3.5 space-y-2.5 transition-colors ${
                                hasDuplicateCardError
                                  ? 'border-red-500/65 bg-red-950/25'
                                  : 'border-[#F3EFE6]/12 bg-[#121715]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <p
                                    className={`text-xs font-semibold truncate ${
                                      hasDuplicateCardError ? 'text-red-300' : 'text-[#EAB344]'
                                    }`}
                                  >
                                    {title}
                                  </p>
                                  {traveler.alreadyInEventCode && (
                                    <span className="inline-flex items-center gap-1 rounded-md border border-red-500/60 bg-red-950/55 px-2 py-0.5 text-[10px] font-semibold text-red-300 shrink-0">
                                      <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                      Ya inscrito
                                    </span>
                                  )}
                                </div>
                                <span className="font-mono text-[10px] text-[#9AA59F]">
                                  Cupo {idx + 1} / {spots}
                                </span>
                              </div>

                              {isPrimary && bookingFor === 'self' && user && !selfProfileLocked && (
                                <div className="rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="text-[#F3EFE6]/90">
                                    Completa tu perfil y consentimiento una vez en Mi Tribu para
                                    habilitar compra directa sin llenar datos.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onNavigate('/acceso');
                                    }}
                                    className="rounded-md border border-[#D99B26]/50 bg-[#0B0E0D] px-2.5 py-1 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors shrink-0"
                                  >
                                    Ir a Mi Tribu
                                  </button>
                                </div>
                              )}

                              {/* 1. CAMPO PRINCIPAL: Tipo y número de documento con verificación obligatoria para otras personas */}
                              <div className="rounded-lg border border-[#D99B26]/35 bg-[#0B0E0D] p-2.5 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`t-${idx}-doc`}
                                    className="text-[11px] font-semibold text-[#EAB344]"
                                  >
                                    {requiresDocVerificationFirst
                                      ? 'Paso 1 · Tipo y número de documento (Cédula / Pasaporte / N° identidad)'
                                      : 'Tipo y número de documento (Cédula / Pasaporte / N° identidad)'}
                                  </label>
                                  {lookupBusyIndex === idx && (
                                    <span className="text-[10px] font-mono text-[#EAB344] shrink-0">
                                      Verificando...
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-[84px_1fr_auto] gap-1.5">
                                  <select
                                    id={`t-${idx}-doc-type`}
                                    aria-label="Tipo de documento"
                                    value={traveler.documentType}
                                    onChange={(e) =>
                                      updateTravelerField(
                                        idx,
                                        'documentType',
                                        e.target.value as DocumentType
                                      )
                                    }
                                    className="rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2 py-2 text-xs text-[#F3EFE6]"
                                  >
                                    {DOCUMENT_TYPES.map((dt) => (
                                      <option key={dt} value={dt}>
                                        {dt}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    id={`t-${idx}-doc`}
                                    data-testid={`traveler-doc-input-${idx}`}
                                    type="text"
                                    value={traveler.documentId}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'documentId', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void triggerTravelerLookup(idx, traveler.documentId, {
                                          explicit: true,
                                        });
                                      }
                                    }}
                                    onBlur={(e) => void triggerTravelerLookup(idx, e.target.value)}
                                    placeholder="Ej. 1085123456"
                                    className="w-full rounded-lg border border-[#D99B26]/40 bg-[#121715] px-2.5 py-2 text-xs font-mono text-[#F3EFE6]"
                                  />
                                  <button
                                    type="button"
                                    data-testid={`traveler-doc-lookup-${idx}`}
                                    disabled={lookupBusyIndex === idx}
                                    onClick={() =>
                                      void triggerTravelerLookup(idx, traveler.documentId, {
                                        explicit: true,
                                      })
                                    }
                                    aria-label="Verificar documento en el sistema"
                                    className="px-2.5 rounded-lg border border-[#D99B26]/55 bg-[#D99B26]/15 text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold shrink-0"
                                  >
                                    <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Verificar</span>
                                  </button>
                                </div>

                                {/* Explicit confirmation card when cédula is FOUND in the system and NOT already booked */}
                                {!errors[`traveler_${idx}_documentId`] &&
                                  !traveler.alreadyInEventCode &&
                                  traveler.pendingFoundProfile && (
                                    <div
                                      data-testid={`traveler-found-fill-banner-${idx}`}
                                      className="rounded-lg border border-[#3E9E6E]/55 bg-[#3E9E6E]/12 p-2.5 flex flex-wrap items-center justify-between gap-2"
                                    >
                                      <div className="space-y-0.5 text-[11px] min-w-0">
                                        <p className="font-semibold text-[#3E9E6E] flex items-center gap-1.5">
                                          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          Este perfil ya está registrado
                                        </p>
                                        <p className="text-[#F3EFE6] truncate">
                                          <strong>{traveler.pendingFoundProfile.fullName}</strong> ·{' '}
                                          <span className="font-mono">
                                            {traveler.pendingFoundProfile.documentType}{' '}
                                            {traveler.pendingFoundProfile.documentId}
                                          </span>
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        data-testid={`traveler-fill-fields-btn-${idx}`}
                                        onClick={() => handleApplyFoundProfile(idx)}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#3E9E6E] px-3 py-1.5 text-[11px] font-semibold text-[#0B0E0D] hover:bg-[#4cb47f] transition-colors shrink-0"
                                      >
                                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        Rellenar campos
                                      </button>
                                    </div>
                                  )}

                                {/* Clear notice when cédula is NOT found in the system */}
                                {!errors[`traveler_${idx}_documentId`] &&
                                  !traveler.pendingFoundProfile &&
                                  (traveler.alreadyInEventCode ? (
                                    <p
                                      role="alert"
                                      data-testid={`traveler-already-registered-badge-${idx}`}
                                      className="text-[11px] text-red-400 flex items-start gap-1.5 leading-relaxed"
                                    >
                                      <AlertTriangle
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {lookupMessageByIdx[idx] ||
                                          `Este documento ya está inscrito en este evento (${traveler.alreadyInEventCode}). Usa los datos de otra persona.`}
                                      </span>
                                    </p>
                                  ) : traveler.hasRegisteredConsent ? (
                                    <p
                                      data-testid={`traveler-autofill-badge-${idx}`}
                                      className="text-[11px] text-[#3E9E6E] flex items-center gap-1"
                                    >
                                      <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      {lookupMessageByIdx[idx] ||
                                        'Este perfil ya está registrado · Datos cargados.'}
                                    </p>
                                  ) : traveler.lookupStatus === 'not_found' ||
                                    traveler.lookupStatus === 'found_without_consent' ? (
                                    <p
                                      data-testid={`traveler-new-consent-badge-${idx}`}
                                      className="text-[11px] text-[#EAB344] flex items-start gap-1.5 leading-relaxed"
                                    >
                                      <AlertTriangle
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {lookupMessageByIdx[idx] ||
                                          'Cédula no encontrada en el sistema · Rellena todos los campos del consentimiento para dejarlo registrado en el sistema hasta que esta persona cree su propia cuenta con este número de cédula.'}
                                      </span>
                                    </p>
                                  ) : lookupMessageByIdx[idx] || traveler.autoFilledFromSystem ? (
                                    <p
                                      data-testid={`traveler-autofill-badge-${idx}`}
                                      className="text-[11px] text-[#3E9E6E] flex items-center gap-1"
                                    >
                                      <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      {lookupMessageByIdx[idx] ||
                                        'Datos cargados automáticamente del sistema.'}
                                    </p>
                                  ) : null)}
                                {errors[`traveler_${idx}_documentId`] && (
                                  <p
                                    role="alert"
                                    data-testid={`traveler-doc-error-${idx}`}
                                    className="text-[11px] text-red-400"
                                  >
                                    {errors[`traveler_${idx}_documentId`]}
                                  </p>
                                )}
                              </div>

                              {/* Gate notice: block all other fields until cédula is verified */}
                              {!docGate.canFillOtherFields ? (
                                <div
                                  data-testid={`traveler-doc-gate-notice-${idx}`}
                                  data-gate-state={docGate.state}
                                  className="rounded-lg border border-[#F3EFE6]/12 bg-[#0B0E0D]/80 px-3 py-2.5 flex items-start gap-2 text-[11px] text-[#9AA59F] leading-relaxed"
                                >
                                  <Lock
                                    className="w-3.5 h-3.5 text-[#EAB344] shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {docGate.state === 'pending_found_confirm'
                                      ? 'Pulsa "Rellenar campos" arriba para cargar los datos registrados de este participante.'
                                      : docGate.state === 'duplicate_blocked'
                                      ? 'Corrige o cambia el número de documento para continuar con el registro de este cupo.'
                                      : docGate.state === 'verifying'
                                      ? 'Verificando en el sistema si esta cédula ya cuenta con perfil y consentimiento registrado...'
                                      : 'Ingresa el número de cédula y pulsa «Verificar» para comprobar si esta persona ya está registrada en el sistema o si debes llenar todos sus datos como participante nuevo.'}
                                  </span>
                                </div>
                              ) : (
                                <>
                                  {/* Botón para informar si este viajero es menor de edad */}
                                  <div className="space-y-1.5">
                                    <button
                                      type="button"
                                      data-testid={`traveler-minor-toggle-${idx}`}
                                      aria-pressed={traveler.isMinor}
                                      onClick={() => handleToggleTravelerMinor(idx)}
                                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                                        traveler.isMinor
                                          ? minorDiscountAppliesToTraveler
                                            ? 'border-[#3E9E6E]/60 bg-[#3E9E6E]/15 text-[#F3EFE6]'
                                            : 'border-[#EAB344]/60 bg-[#D99B26]/15 text-[#F3EFE6]'
                                          : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:border-[#D99B26]/50 hover:text-[#F3EFE6]'
                                      }`}
                                    >
                                      <span className="inline-flex items-center gap-2">
                                        <Baby
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            traveler.isMinor
                                              ? minorDiscountAppliesToTraveler
                                                ? 'text-[#3E9E6E]'
                                                : 'text-[#EAB344]'
                                              : 'text-[#9AA59F]'
                                          }`}
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {traveler.isMinor
                                            ? 'Menor de edad informado (< 18 años)'
                                            : 'Informar que es menor de edad (< 18 años)'}
                                        </span>
                                      </span>
                                      {traveler.isMinor ? (
                                        <span
                                          className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold px-2 py-0.5 rounded ${
                                            minorDiscountAppliesToTraveler
                                              ? 'bg-[#3E9E6E]/25 text-[#3E9E6E]'
                                              : 'bg-[#D99B26]/20 text-[#EAB344]'
                                          }`}
                                        >
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          {minorDiscountAppliesToTraveler
                                            ? `-${pricing.minorDiscountPercent}%`
                                            : 'Menor'}
                                        </span>
                                      ) : pricing.minorDiscountPercent > 0 ? (
                                        <span className="font-mono text-[11px] text-[#3E9E6E]">
                                          -{pricing.minorDiscountPercent}% dto.
                                        </span>
                                      ) : null}
                                    </button>

                                    {traveler.isMinor && (
                                      <p
                                        data-testid={`traveler-minor-note-${idx}`}
                                        className="text-[11px] leading-relaxed text-[#9AA59F] px-1"
                                      >
                                        {minorDiscountAppliesToTraveler ? (
                                          <>
                                            <span className="text-[#3E9E6E] font-medium">
                                              Descuento menor aplicado (-{pricing.minorDiscountPercent}% · ahorras{' '}
                                              {formatCOP(minorSpotSavings)}).
                                            </span>{' '}
                                            Debe asistir acompañado o con autorización de un adulto responsable.
                                          </>
                                        ) : pricing.minorDiscountPercent > 0 && hasTypedAge && parsedAge > pricing.minorMaxAge ? (
                                          <>
                                            Registrado como menor de edad. El descuento de este evento aplica hasta los{' '}
                                            {pricing.minorMaxAge} años. Debe asistir acompañado o con autorización de un adulto responsable.
                                          </>
                                        ) : (
                                          <>
                                            Registrado como menor de edad. Debe asistir acompañado o con autorización de un adulto responsable.
                                          </>
                                        )}
                                      </p>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="sm:col-span-2">
                                  <label
                                    htmlFor={`t-${idx}-name`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Nombre completo del participante
                                  </label>
                                  <input
                                    id={`t-${idx}-name`}
                                    type="text"
                                    value={traveler.fullName}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'fullName', e.target.value)
                                    }
                                    placeholder="Nombre y apellidos completos"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_fullName`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_fullName`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-doc-place`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Lugar de expedición
                                  </label>
                                  <input
                                    id={`t-${idx}-doc-place`}
                                    type="text"
                                    value={traveler.documentIssuePlace}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'documentIssuePlace', e.target.value)
                                    }
                                    placeholder="Ej. Pasto, Nariño"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_documentIssuePlace`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_documentIssuePlace`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-birthdate`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Fecha de nacimiento
                                  </label>
                                  <input
                                    id={`t-${idx}-birthdate`}
                                    type="date"
                                    value={traveler.birthDate}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'birthDate', e.target.value)
                                    }
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs font-mono text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_birthDate`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_birthDate`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-age`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Edad{traveler.isMinor ? ' (menor de 18)' : ''}
                                  </label>
                                  <input
                                    id={`t-${idx}-age`}
                                    type="number"
                                    min={1}
                                    max={traveler.isMinor ? 17 : 110}
                                    value={traveler.age}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'age', e.target.value)
                                    }
                                    placeholder={traveler.isMinor ? '1 a 17 años' : 'Años'}
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs font-mono text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_age`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_age`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-gender`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Género
                                  </label>
                                  <select
                                    id={`t-${idx}-gender`}
                                    value={traveler.gender}
                                    onChange={(e) =>
                                      updateTravelerField(
                                        idx,
                                        'gender',
                                        e.target.value as TravelerGender | ''
                                      )
                                    }
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  >
                                    <option value="">Seleccionar...</option>
                                    {TRAVELER_GENDERS.map((g) => (
                                      <option key={g} value={g}>
                                        {g}
                                      </option>
                                    ))}
                                  </select>
                                  {errors[`traveler_${idx}_gender`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_gender`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-email`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Correo electrónico
                                  </label>
                                  <input
                                    id={`t-${idx}-email`}
                                    type="email"
                                    value={traveler.email}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'email', e.target.value)
                                    }
                                    placeholder="correo@ejemplo.co"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_email`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_email`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-phone`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Teléfono / WhatsApp
                                  </label>
                                  <input
                                    id={`t-${idx}-phone`}
                                    type="tel"
                                    value={traveler.phone}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'phone', e.target.value)
                                    }
                                    placeholder="Ej. 3101234567"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs font-mono text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_phone`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_phone`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-city`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Ciudad de salida
                                  </label>
                                  <input
                                    id={`t-${idx}-city`}
                                    type="text"
                                    value={traveler.departureCity}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'departureCity', e.target.value)
                                    }
                                    placeholder="Ej. Pasto, Ipiales, Cali"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_departureCity`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_departureCity`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-eps`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    EPS o Seguro Médico vigente
                                  </label>
                                  <input
                                    id={`t-${idx}-eps`}
                                    type="text"
                                    value={traveler.eps}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'eps', e.target.value)
                                    }
                                    placeholder="Ej. Sura, Sanitas, Nueva EPS..."
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_eps`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_eps`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-emerg-name`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Contacto de emergencia y parentesco
                                  </label>
                                  <input
                                    id={`t-${idx}-emerg-name`}
                                    type="text"
                                    value={traveler.emergencyContactName}
                                    onChange={(e) =>
                                      updateTravelerField(
                                        idx,
                                        'emergencyContactName',
                                        e.target.value
                                      )
                                    }
                                    placeholder="Ej. María Pérez (Madre)"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_emergencyContactName`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_emergencyContactName`]}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-emerg-phone`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Teléfono del contacto de emergencia
                                  </label>
                                  <input
                                    id={`t-${idx}-emerg-phone`}
                                    type="tel"
                                    value={traveler.emergencyPhone}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'emergencyPhone', e.target.value)
                                    }
                                    placeholder="Ej. 3159876543"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs font-mono text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_emergencyPhone`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_emergencyPhone`]}
                                    </p>
                                  )}
                                </div>

                                {mealConfig.mealEnabled && mealConfig.mealOptions.length > 0 && (
                                  <div data-testid={`traveler-meal-field-${idx}`}>
                                    <label
                                      htmlFor={`t-${idx}-meal`}
                                      className="block text-[11px] text-[#9AA59F] mb-1"
                                    >
                                      Comida (menú del evento)
                                    </label>
                                    <select
                                      id={`t-${idx}-meal`}
                                      data-testid={`traveler-meal-select-${idx}`}
                                      value={traveler.mealPreference}
                                      onChange={(e) =>
                                        updateTravelerField(idx, 'mealPreference', e.target.value)
                                      }
                                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                    >
                                      <option value="">Seleccionar opción...</option>
                                      {mealConfig.mealOptions.map((meal) => (
                                        <option key={meal} value={meal}>
                                          {meal}
                                        </option>
                                      ))}
                                    </select>
                                    {errors[`traveler_${idx}_mealPreference`] && (
                                      <p className="text-[11px] text-red-400 mt-0.5">
                                        {errors[`traveler_${idx}_mealPreference`]}
                                      </p>
                                    )}
                                  </div>
                                )}

                                <div>
                                  <label
                                    htmlFor={`t-${idx}-nat`}
                                    className="block text-[11px] text-[#9AA59F] mb-1"
                                  >
                                    Nacionalidad
                                  </label>
                                  <input
                                    id={`t-${idx}-nat`}
                                    type="text"
                                    value={traveler.nationality}
                                    onChange={(e) =>
                                      updateTravelerField(idx, 'nationality', e.target.value)
                                    }
                                    placeholder="Ej. Colombiana"
                                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                  />
                                  {errors[`traveler_${idx}_nationality`] && (
                                    <p className="text-[11px] text-red-400 mt-0.5">
                                      {errors[`traveler_${idx}_nationality`]}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Consentimiento informado del participante adulto (reconocido o nuevo sin registro) */}
                              {!traveler.isMinor &&
                                (traveler.hasRegisteredConsent ? (
                                  <div
                                    data-testid={`traveler-consent-registered-${idx}`}
                                    className="rounded-lg border border-[#3E9E6E]/45 bg-[#3E9E6E]/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <div className="flex items-center gap-2 text-[11px] text-[#F3EFE6]">
                                      <ShieldCheck
                                        className="w-4 h-4 text-[#3E9E6E] shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        Consentimiento informado ya registrado en Nariño Tribu
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      data-testid={`traveler-view-registered-consent-${idx}`}
                                      onClick={() => setConsentViewer({ idx, mode: 'adult' })}
                                      className="inline-flex items-center gap-1 rounded-md border border-[#3E9E6E]/50 bg-[#0B0E0D] px-2.5 py-1 text-[11px] font-medium text-[#EAB344] hover:border-[#EAB344] transition-colors"
                                    >
                                      <FileText className="w-3 h-3" aria-hidden="true" />
                                      Ver documento
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    data-testid={`traveler-adult-consent-box-${idx}`}
                                    className={`rounded-xl border p-3.5 space-y-3 ${
                                      errors[`traveler_${idx}_consentSignatureDataUrl`] ||
                                      errors[`traveler_${idx}_consentAccepted`]
                                        ? 'border-red-500/55 bg-red-950/15'
                                        : traveler.consentAccepted &&
                                          Boolean(traveler.consentSignatureDataUrl)
                                        ? 'border-[#3E9E6E]/55 bg-[#3E9E6E]/10'
                                        : 'border-[#D99B26]/45 bg-[#0B0E0D]'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="space-y-0.5">
                                        <p className="text-xs font-semibold text-[#EAB344] flex items-center gap-1.5">
                                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          <span>Registrar consentimiento informado</span>
                                        </p>
                                        <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                                          Al no tener consentimiento registrado con este documento, firma aquí
                                          para dejarlo guardado en el sistema para esta y futuras salidas.
                                        </p>
                                      </div>
                                      {traveler.consentAccepted &&
                                        Boolean(traveler.consentSignatureDataUrl) && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#3E9E6E] shrink-0">
                                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            Listo
                                          </span>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                      <div>
                                        <label
                                          htmlFor={`t-${idx}-blood`}
                                          className="block text-[11px] text-[#9AA59F] mb-1"
                                        >
                                          Tipo de sangre (RH)
                                        </label>
                                        <select
                                          id={`t-${idx}-blood`}
                                          value={traveler.bloodType}
                                          onChange={(e) =>
                                            updateTravelerField(
                                              idx,
                                              'bloodType',
                                              e.target.value as BloodType | ''
                                            )
                                          }
                                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                        >
                                          <option value="">Seleccionar RH...</option>
                                          {BLOOD_TYPES.map((bt) => (
                                            <option key={bt} value={bt}>
                                              {bt}
                                            </option>
                                          ))}
                                        </select>
                                        {errors[`traveler_${idx}_bloodType`] && (
                                          <p className="text-[11px] text-red-400 mt-0.5">
                                            {errors[`traveler_${idx}_bloodType`]}
                                          </p>
                                        )}
                                      </div>
                                      <div>
                                        <label
                                          htmlFor={`t-${idx}-medical`}
                                          className="block text-[11px] text-[#9AA59F] mb-1"
                                        >
                                          Alergias o condiciones médicas
                                        </label>
                                        <input
                                          id={`t-${idx}-medical`}
                                          type="text"
                                          value={traveler.medicalConditions}
                                          onChange={(e) =>
                                            updateTravelerField(
                                              idx,
                                              'medicalConditions',
                                              e.target.value
                                            )
                                          }
                                          placeholder="Ninguna o especificar"
                                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-2 text-xs text-[#F3EFE6]"
                                        />
                                      </div>
                                    </div>

                                    <SignaturePad
                                      id={`t-${idx}-signature-canvas`}
                                      testIdPrefix={`traveler-signature-${idx}`}
                                      compact
                                      label="Firma del participante"
                                      helperText="Dibuja la firma del participante; quedará estampada en su documento de consentimiento informado."
                                      value={traveler.consentSignatureDataUrl}
                                      onChange={(dataUrl) =>
                                        updateTravelerField(idx, 'consentSignatureDataUrl', dataUrl)
                                      }
                                      error={errors[`traveler_${idx}_consentSignatureDataUrl`]}
                                      signerName={traveler.fullName}
                                    />

                                    <div className="space-y-1">
                                      <div className="flex items-start gap-2.5">
                                        <input
                                          id={`t-${idx}-adult-consent`}
                                          data-testid={`traveler-adult-consent-checkbox-${idx}`}
                                          type="checkbox"
                                          checked={traveler.consentAccepted}
                                          onChange={(e) =>
                                            updateTravelerField(
                                              idx,
                                              'consentAccepted',
                                              e.target.checked
                                            )
                                          }
                                          className="mt-0.5 h-4 w-4 accent-[#EAB344] rounded cursor-pointer shrink-0"
                                        />
                                        <div className="text-[11px] leading-relaxed space-y-0.5">
                                          <button
                                            type="button"
                                            data-testid={`traveler-adult-consent-link-${idx}`}
                                            onClick={() => setConsentViewer({ idx, mode: 'adult' })}
                                            className="text-left font-semibold text-[#EAB344] hover:text-[#f8cd6c] underline decoration-[#EAB344]/70 underline-offset-2 inline-flex items-center gap-1"
                                          >
                                            <FileText
                                              className="w-3.5 h-3.5 shrink-0"
                                              aria-hidden="true"
                                            />
                                            <span>
                                              He leído el consentimiento informado y acepto términos y
                                              condiciones
                                            </span>
                                          </button>
                                          <p className="text-[10px] text-[#9AA59F]">
                                            Pulsa las letras amarillas para revisar o descargar el
                                            consentimiento con los datos y la firma de este participante.
                                          </p>
                                        </div>
                                      </div>
                                      {errors[`traveler_${idx}_consentAccepted`] && (
                                        <p className="text-[11px] text-red-400 pl-6">
                                          {errors[`traveler_${idx}_consentAccepted`]}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                ))}

                              {/* Consentimiento obligatorio de Representante Legal cuando va un menor de edad */}
                              {traveler.isMinor && (
                                <div
                                  data-testid={`traveler-minor-consent-box-${idx}`}
                                  className={`rounded-lg border p-3 space-y-1.5 ${
                                    errors[`traveler_${idx}_minorConsentAccepted`]
                                      ? 'border-red-500/55 bg-red-950/20'
                                      : traveler.minorConsentAccepted
                                      ? 'border-[#3E9E6E]/50 bg-[#3E9E6E]/10'
                                      : 'border-[#D99B26]/45 bg-[#0B0E0D]'
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <input
                                      id={`t-${idx}-minor-consent`}
                                      data-testid={`traveler-minor-consent-checkbox-${idx}`}
                                      type="checkbox"
                                      checked={traveler.minorConsentAccepted}
                                      onChange={(e) =>
                                        updateTravelerField(
                                          idx,
                                          'minorConsentAccepted',
                                          e.target.checked
                                        )
                                      }
                                      className="mt-0.5 h-4 w-4 accent-[#EAB344] rounded cursor-pointer shrink-0"
                                    />
                                    <div className="text-[11px] leading-relaxed space-y-1">
                                      <button
                                        type="button"
                                        data-testid={`traveler-minor-consent-link-${idx}`}
                                        onClick={() => setConsentViewer({ idx, mode: 'minor' })}
                                        className="text-left font-semibold text-[#EAB344] hover:text-[#f8cd6c] underline decoration-[#EAB344]/70 underline-offset-2 inline-flex items-center gap-1"
                                      >
                                        <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                        <span>
                                          He leído el consentimiento informado y acepto términos y
                                          condiciones como responsable del menor
                                        </span>
                                      </button>
                                      <p className="text-[10px] text-[#9AA59F]">
                                        Pulsa las letras amarillas para ver el documento con tus datos
                                        ({user?.fullName}) como representante legal y los datos del
                                        menor.
                                      </p>
                                    </div>
                                  </div>
                                  {errors[`traveler_${idx}_minorConsentAccepted`] && (
                                    <p className="text-[11px] text-red-400 pl-6">
                                      {errors[`traveler_${idx}_minorConsentAccepted`]}
                                    </p>
                                  )}
                                </div>
                              )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* 4. Medio de pago y foto obligatoria del comprobante validado */}
                      {(() => {
                        const paymentPolicy = getPaymentPolicyForTotal(pricing.totalCOP);
                        const receiptMatchesCurrentTotal = Boolean(
                          receiptValidation?.ok &&
                            Math.round(receiptValidation.expectedTotalCOP) ===
                              Math.round(pricing.totalCOP)
                        );
                        const hasValidReceiptPhoto =
                          ((validateReservationPaymentReceipt({
                            url: receiptUrl,
                            kind: receiptKind,
                          }).ok &&
                            isSafeMediaUrl(receiptUrl)) ||
                            isCloudReceiptRef(receiptCloudUrl)) &&
                          receiptMatchesCurrentTotal;
                        return (
                          <>
                            <div>
                              <div
                                data-testid="reservation-receipt-uploader"
                                className={`rounded-lg border bg-[#121715] p-3.5 space-y-3 ${
                                  hasValidReceiptPhoto
                                    ? 'border-[#3E9E6E]/45'
                                    : errors.paymentReceipt || errors.paymentChannel || receiptError
                                    ? 'border-red-400/55'
                                    : 'border-[#F3EFE6]/12'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[#F3EFE6] flex items-center gap-1.5">
                                    <Receipt className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                                    Medio y comprobante de pago
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono ${
                                      hasValidReceiptPhoto ? 'text-[#3E9E6E]' : 'text-[#EAB344]'
                                    }`}
                                  >
                                    {hasValidReceiptPhoto
                                      ? 'Validado ✓'
                                      : 'Obligatorio · JPG, PNG, WebP'}
                                  </span>
                                </div>

                                <div
                                  data-testid="payment-transfer-instructions"
                                  className="rounded-lg border border-[#F3EFE6]/20 bg-[#0B0E0D] px-4 py-3.5 space-y-3"
                                >
                                  <div className="space-y-2">
                                    <p className="text-base sm:text-lg font-semibold text-white leading-snug">
                                      Transferencias al{' '}
                                      <span className="font-mono font-bold tracking-wide text-white">
                                        {PAYMENT_TRANSFER_ACCOUNT.phone}
                                      </span>{' '}
                                      a nombre de{' '}
                                      <span className="font-bold text-white">
                                        {PAYMENT_TRANSFER_ACCOUNT.holder}
                                      </span>
                                      .
                                    </p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void navigator.clipboard
                                            ?.writeText(PAYMENT_TRANSFER_ACCOUNT.phone)
                                            .then(() => {
                                              setCopiedAccount(true);
                                              setTimeout(() => setCopiedAccount(false), 2200);
                                            });
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-[#F3EFE6]/20 bg-[#121715] px-2.5 py-1 text-xs font-mono text-[#EAB344] hover:border-[#EAB344] transition-colors"
                                      >
                                        <Copy className="w-3 h-3" aria-hidden="true" />
                                        {copiedAccount
                                          ? 'Número copiado'
                                          : `Copiar ${PAYMENT_TRANSFER_ACCOUNT.phone}`}
                                      </button>
                                    </div>
                                  </div>

                                  {/* Selector de medio de pago: Nequi, Llave, Daviplata */}
                                  <div className="space-y-2 border-t border-[#F3EFE6]/12 pt-3">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-[#EAB344]">
                                      1. Elige por dónde enviaste el pago
                                    </p>
                                    <div
                                      className="grid grid-cols-3 gap-2"
                                      role="radiogroup"
                                      aria-label="Medio de pago"
                                    >
                                      {PAYMENT_CHANNEL_OPTIONS.map((opt) => {
                                        const active = paymentChannel === opt.id;
                                        return (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={active}
                                            data-testid={`payment-channel-${opt.id}`}
                                            onClick={() => {
                                              setPaymentChannel(opt.id);
                                              setReceiptError('');
                                              setErrors((prev) => {
                                                if (!prev.paymentChannel) return prev;
                                                const next = { ...prev };
                                                delete next.paymentChannel;
                                                return next;
                                              });
                                            }}
                                            className={`rounded-lg border px-2 py-2.5 text-center transition-colors ${
                                              active
                                                ? 'border-[#D99B26] bg-[#D99B26]/18 text-[#EAB344]'
                                                : 'border-[#F3EFE6]/15 bg-[#121715] text-[#F3EFE6] hover:border-[#F3EFE6]/35'
                                            }`}
                                          >
                                            <span className="block text-xs sm:text-sm font-bold">
                                              {opt.label}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {errors.paymentChannel && (
                                      <p className="text-xs text-red-400">{errors.paymentChannel}</p>
                                    )}
                                  </div>

                                  {/* Regla de monto: pago total o abono máx. 50% (>= $100.000) */}
                                  <div className="rounded-md border border-[#D99B26]/30 bg-[#D99B26]/8 px-3 py-2 text-xs text-[#F3EFE6] leading-relaxed">
                                    {paymentPolicy.abonoAllowed ? (
                                      <p>
                                        Puedes enviar el{' '}
                                        <strong className="text-white">
                                          pago total ({formatCOP(pricing.totalCOP)})
                                        </strong>{' '}
                                        o un{' '}
                                        <strong className="text-[#EAB344]">abono</strong>. Si envías un valor menor te indicaremos cuánto falta por pagar (límite:{' '}
                                        <strong className="text-white">5 días antes</strong> de la salida).
                                      </p>
                                    ) : (
                                      <p>
                                        <strong className="text-[#EAB344]">Solo pago total:</strong>{' '}
                                        los eventos menores a{' '}
                                        <span className="font-mono font-semibold text-white">
                                          {formatCOP(MIN_EVENT_AMOUNT_FOR_ABONO_COP)}
                                        </span>{' '}
                                        no permiten abonos. Envía{' '}
                                        <strong className="text-white">
                                          {formatCOP(pricing.totalCOP)}
                                        </strong>
                                        .
                                      </p>
                                    )}
                                  </div>

                                  <p className="text-xs text-[#C2CCC6] leading-relaxed">
                                    2. Sube la captura real del comprobante; verificamos automáticamente que sea una factura válida, con valor y enviada al{' '}
                                    <strong className="font-mono text-white">
                                      {PAYMENT_TRANSFER_ACCOUNT.phone}
                                    </strong>
                                    .
                                  </p>
                                </div>

                                <input
                                  ref={receiptInputRef}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  onChange={handleReceiptFileChange}
                                  className="hidden"
                                  data-testid="reservation-receipt-file-input"
                                />

                                {hasValidReceiptPhoto && receiptValidation ? (
                                  <div className="rounded-lg border border-[#3E9E6E]/45 bg-[#0B0E0D] p-3 space-y-2.5">
                                    <div className="flex items-start gap-3">
                                      <img
                                        src={resolvedReceipt.src || receiptUrl}
                                        onError={resolvedReceipt.onError}
                                        alt="Vista previa del comprobante de pago"
                                        className="w-20 h-20 rounded-md object-cover border border-[#F3EFE6]/15 shrink-0"
                                      />
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <p className="text-xs font-bold text-[#3E9E6E] flex items-center gap-1.5">
                                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          {receiptValidation.classification === 'pago_completo'
                                            ? 'Tu pago está totalmente pagado'
                                            : `Comprobante aceptado · Faltante de ${formatCOP(
                                                receiptValidation.remainingBalanceCOP
                                              )} por pagar`}
                                        </p>
                                        <div className="text-[11px] text-[#E4DFD3] space-y-0.5">
                                          <p>
                                            Valor detectado:{' '}
                                            <strong className="font-mono text-[#EAB344]">
                                              {formatCOP(receiptValidation.amountCOP)}
                                            </strong>
                                            {receiptValidation.remainingBalanceCOP > 0 ? (
                                              <span className="text-[#EAB344] font-semibold">
                                                {' '}
                                                · Queda un faltante de{' '}
                                                {formatCOP(receiptValidation.remainingBalanceCOP)} por pagar (límite 5 días antes)
                                              </span>
                                            ) : (
                                              <span className="text-[#6EE2A7] font-semibold">
                                                {' '}
                                                · Valor total cubierto
                                              </span>
                                            )}
                                          </p>
                                          {receiptValidation.expectedTotalCOP > 0 &&
                                            receiptValidation.amountCOP >
                                              receiptValidation.expectedTotalCOP && (
                                              <p
                                                data-testid="receipt-extra-donation-message"
                                                className="font-semibold text-[#EAB344]"
                                              >
                                                Gracias por tu pago extra, estás donando{' '}
                                                {formatCOP(
                                                  receiptValidation.amountCOP -
                                                    receiptValidation.expectedTotalCOP
                                                )}
                                                .
                                              </p>
                                            )}
                                          <p className="text-[#C2CCC6] italic">
                                            {DEEP_VERIFICATION_NOTE}
                                          </p>
                                          <p className="text-[#9AA59F]">
                                            Destino:{' '}
                                            <span className="font-mono text-[#F3EFE6]">
                                              {receiptValidation.destinationPhone}
                                            </span>
                                            {' · '}
                                            {formatPaymentChannelLabel(
                                              receiptValidation.selectedChannel || paymentChannel
                                            )}
                                            {receiptValidation.referenceNumber
                                              ? ` · Ref. ${receiptValidation.referenceNumber}`
                                              : ''}
                                          </p>
                                          {receiptValidation.channelWarning && (
                                            <p className="text-[#EAB344]">
                                              Nota: {receiptValidation.channelWarning}
                                            </p>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                          <button
                                            type="button"
                                            disabled={receiptUploading || receiptValidating}
                                            onClick={() => receiptInputRef.current?.click()}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#F3EFE6]/15 bg-[#181F1C] text-[11px] text-[#F3EFE6] hover:border-[#D99B26]"
                                          >
                                            <ImageIcon className="w-3 h-3" aria-hidden="true" />
                                            Cambiar
                                          </button>
                                          <button
                                            type="button"
                                            data-testid="reservation-receipt-remove-btn"
                                            onClick={() => {
                                              setReceiptUrl('');
                                              setReceiptCloudUrl('');
                                              setReceiptName('');
                                              setReceiptValidation(null);
                                              setReceiptError('');
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/35 bg-red-950/30 text-[11px] text-red-300 hover:bg-red-950/60"
                                          >
                                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                                            Quitar
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                ) : receiptValidating ? (
                                  <div
                                    data-testid="receipt-validating-card"
                                    className="rounded-lg border border-[#D99B26]/55 bg-[#0B0E0D] p-3 flex items-center gap-3"
                                  >
                                    {receiptPreviewUrl ? (
                                      <img
                                        src={receiptPreviewUrl}
                                        alt="Verificando comprobante"
                                        className="w-16 h-16 rounded-md object-cover border border-[#D99B26]/40 shrink-0 opacity-90"
                                      />
                                    ) : (
                                      <div className="w-16 h-16 rounded-md border border-[#D99B26]/30 bg-[#121715] shrink-0 animate-pulse" />
                                    )}
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-semibold text-[#EAB344] inline-flex items-center gap-2">
                                          <span className="w-3.5 h-3.5 rounded-full border-2 border-[#EAB344]/30 border-t-[#EAB344] animate-spin shrink-0" />
                                          Verificando comprobante...
                                        </span>
                                        <span className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                                          {(receiptElapsedMs / 1000).toFixed(1)} s
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-[#C2CCC6]">
                                        Revisando valor, destino 3162270717 y formato bancario.
                                      </p>
                                      <div className="h-1.5 w-full rounded-full bg-[#1D2522] overflow-hidden">
                                        <div className="h-full w-2/3 rounded-full bg-[#D99B26] animate-pulse" />
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={receiptUploading || receiptValidating}
                                    onClick={() => {
                                      if (!paymentChannel) {
                                        setReceiptError(
                                          'Primero selecciona si realizaste el pago por Nequi, Llave o Daviplata.'
                                        );
                                        return;
                                      }
                                      receiptInputRef.current?.click();
                                    }}
                                    data-testid="reservation-receipt-upload-btn"
                                    className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#D99B26]/55 bg-[#0B0E0D] px-3 py-3 text-xs font-medium text-[#EAB344] hover:border-[#EAB344] hover:bg-[#181F1C] disabled:opacity-60 transition-colors"
                                  >
                                    <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span>
                                      {paymentChannel
                                        ? `Subir comprobante de ${formatPaymentChannelLabel(paymentChannel)}`
                                        : 'Elige primero Nequi, Llave o Daviplata'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              {(receiptError || errors.paymentReceipt) && (
                                <p
                                  role="alert"
                                  data-testid="payment-receipt-error"
                                  className="text-xs text-red-400 mt-1.5"
                                >
                                  {receiptError || errors.paymentReceipt}
                                </p>
                              )}
                            </div>

                            <div className="pt-3 border-t border-[#F3EFE6]/10 space-y-1.5 text-sm">
                              {(pricing.applied ||
                                pricing.minorApplied ||
                                pricing.firstTripApplied ||
                                pricing.specialDiscountApplied) && (
                                <div className="flex items-center justify-between text-xs text-[#9AA59F]">
                                  <span>
                                    Subtotal ({spots} {spots === 1 ? 'cupo' : 'cupos'})
                                  </span>
                                  <span
                                    data-testid="reservation-subtotal"
                                    className="font-mono line-through tabular-nums"
                                  >
                                    {formatCOP(pricing.subtotalCOP)}
                                  </span>
                                </div>
                              )}
                              {pricing.specialDiscountApplied && (
                                <div
                                  data-testid="reservation-special-discount-row"
                                  className="flex items-center justify-between text-xs text-[#6EE2A7]"
                                >
                                  <span>
                                    Descuento especial ({spots - 1}{' '}
                                    {spots - 1 === 1 ? 'cupo adicional' : 'cupos adicionales'})
                                  </span>
                                  <span className="font-mono font-medium tabular-nums">
                                    -{formatCOP(pricing.specialDiscountAmountCOP)}
                                  </span>
                                </div>
                              )}
                              {pricing.firstTripApplied && (
                                <div
                                  data-testid="reservation-first-trip-discount-row"
                                  className="flex items-center justify-between text-xs text-[#EAB344]"
                                >
                                  <span>
                                    Bono primer viaje (cupo principal · -
                                    {pricing.firstTripDiscountPercent}%)
                                  </span>
                                  <span className="font-mono font-medium tabular-nums">
                                    -{formatCOP(pricing.firstTripDiscountAmountCOP)}
                                  </span>
                                </div>
                              )}
                              {pricing.minorApplied && (
                                <div
                                  data-testid="reservation-minor-discount-row"
                                  className="flex items-center justify-between text-xs text-[#3E9E6E]"
                                >
                                  <span>
                                    Descuento menores ({pricing.minorEligibleCount}{' '}
                                    {pricing.minorEligibleCount === 1 ? 'menor' : 'menores'} · -
                                    {pricing.minorDiscountPercent}%)
                                  </span>
                                  <span className="font-mono font-medium tabular-nums">
                                    -{formatCOP(pricing.minorDiscountAmountCOP)}
                                  </span>
                                </div>
                              )}
                              {pricing.applied && (
                                <div className="flex items-center justify-between text-xs text-[#3E9E6E]">
                                  <span>Descuento grupal (-{pricing.discountPercent}%)</span>
                                  <span className="font-mono font-medium tabular-nums">
                                    -{formatCOP(pricing.discountAmountCOP)}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-center justify-between">
                                <span className="text-[#9AA59F]">Total reserva</span>
                                <span
                                  data-testid="reservation-total"
                                  className="font-mono font-semibold text-[#EAB344] tabular-nums"
                                >
                                  {formatCOP(pricing.totalCOP)}
                                </span>
                              </div>
                            </div>

                            {errors.general && (
                              <p
                                role="alert"
                                data-testid="reservation-submit-error"
                                className="text-xs text-red-300 bg-red-950/45 border border-red-500/40 rounded-lg px-3.5 py-2.5"
                              >
                                {errors.general}
                              </p>
                            )}

                            {(() => {
                              const intraDocDups = findDuplicateTravelerDocumentsInList(travelers);
                              const hasBlockedParticipant =
                                (bookingFor === 'self' && hasExistingSelfBooking) ||
                                travelers.some((t) => Boolean(t.alreadyInEventCode)) ||
                                Object.keys(intraDocDups).length > 0;
                              return (
                                <>
                                  {hasBlockedParticipant && (
                                    <p
                                      role="alert"
                                      data-testid="reservation-duplicate-blocked-note"
                                      className="text-xs text-[#EAB344] bg-[#D99B26]/12 border border-[#D99B26]/45 rounded-lg px-3.5 py-2.5 leading-relaxed"
                                    >
                                      Hay un participante ya inscrito o con documento repetido en
                                      este evento. Usa los datos de otra persona para habilitar el
                                      botón de reserva.
                                    </p>
                                  )}
                                  <button
                                    type="submit"
                                    data-testid="confirm-reservation-submit"
                                    data-cursor-fx="fire"
                                    disabled={submitting || receiptUploading || hasBlockedParticipant}
                                    className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
                                  >
                                    {submitting
                                      ? 'Generando pase QR...'
                                      : receiptUploading
                                      ? 'Subiendo foto del comprobante...'
                                      : hasBlockedParticipant
                                      ? 'Participante ya registrado en este evento'
                                      : 'Confirmar reserva y generar QR'}
                                  </button>
                                </>
                              );
                            })()}
                          </>
                        );
                      })()}

                      <div
                        data-testid="expedition-cancellation-policy"
                        className="rounded-lg border border-[#D99B26]/30 bg-[#D99B26]/8 px-3.5 py-2.5 text-[11px] text-[#9AA59F] leading-relaxed flex items-start gap-2.5"
                      >
                        <Clock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                        <p>
                          <strong className="text-[#EAB344]">Política de cancelaciones:</strong>{' '}
                          {CANCELLATION_POLICY_SUMMARY} Pasado ese plazo la cancelación no estará
                          habilitada (puedes gestionar tus reservas desde{' '}
                          <span className="text-[#F3EFE6]">Mi Tribu</span>).
                        </p>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}
            </div>
          </div>
        </div>
      </div>

      <ImageCropModal
        pending={pendingReceiptCrop}
        defaultAspect="original"
        title="Visualizar y recortar comprobante"
        uploading={receiptUploading}
        onCancel={closePendingReceiptCrop}
        onConfirm={(res) => void uploadReceiptPayload(res)}
      />

      {consentViewer !== null && travelers[consentViewer.idx] && user && (
        <InformedConsentModal
          open
          versions={
            consentViewer.mode === 'adult' && consentViewer.idx === 0 && selfProfileLocked
              ? user.consentVersions
              : undefined
          }
          data={
            consentViewer.mode === 'minor'
              ? {
                  fullName: user.fullName || travelers[0]?.fullName || '',
                  documentType: user.documentType || travelers[0]?.documentType || 'C.C.',
                  documentId:
                    user.documentId ||
                    (!travelers[0]?.isMinor ? travelers[0]?.documentId : '') ||
                    '',
                  documentIssuePlace:
                    user.documentIssuePlace || travelers[0]?.documentIssuePlace || '',
                  birthDate:
                    user.birthDate || (!travelers[0]?.isMinor ? travelers[0]?.birthDate : '') || '',
                  age: user.age ?? (!travelers[0]?.isMinor ? travelers[0]?.age : '') ?? '',
                  email: user.email,
                  phone: user.phone || travelers[0]?.phone || '',
                  eps: user.eps || travelers[0]?.eps || '',
                  bloodType: user.bloodType || '',
                  medicalConditions: user.medicalConditions || '',
                  emergencyContactName:
                    user.emergencyContactName ||
                    travelers[consentViewer.idx].emergencyContactName ||
                    '',
                  emergencyPhone:
                    user.emergencyPhone || travelers[consentViewer.idx].emergencyPhone || '',
                  city:
                    user.city || travelers[consentViewer.idx].departureCity || 'Pasto, Nariño',
                  signatureDataUrl: user.consentSignatureDataUrl,
                  isMinorMode: true,
                  minorFullName: travelers[consentViewer.idx].fullName,
                  minorDocumentType: travelers[consentViewer.idx].documentType || 'T.I.',
                  minorDocumentId: travelers[consentViewer.idx].documentId,
                  minorAge: travelers[consentViewer.idx].age,
                  minorBirthDate: travelers[consentViewer.idx].birthDate,
                  minorEps: travelers[consentViewer.idx].eps,
                  eventTitle: expedition.title,
                }
              : {
                  fullName: travelers[consentViewer.idx].fullName,
                  documentType: travelers[consentViewer.idx].documentType || 'C.C.',
                  documentId: travelers[consentViewer.idx].documentId,
                  documentIssuePlace: travelers[consentViewer.idx].documentIssuePlace,
                  birthDate: travelers[consentViewer.idx].birthDate,
                  age: travelers[consentViewer.idx].age,
                  email: travelers[consentViewer.idx].email,
                  phone: travelers[consentViewer.idx].phone,
                  eps: travelers[consentViewer.idx].eps,
                  bloodType: travelers[consentViewer.idx].bloodType || '',
                  medicalConditions: travelers[consentViewer.idx].medicalConditions || 'Ninguna',
                  emergencyContactName: travelers[consentViewer.idx].emergencyContactName,
                  emergencyPhone: travelers[consentViewer.idx].emergencyPhone,
                  city: travelers[consentViewer.idx].departureCity || 'Pasto, Nariño',
                  signedDateLabel: travelers[consentViewer.idx].consentAcceptedAt
                    ? new Date(travelers[consentViewer.idx].consentAcceptedAt!).toLocaleDateString(
                        'es-CO',
                        { day: '2-digit', month: 'long', year: 'numeric' }
                      )
                    : undefined,
                  signatureDataUrl: travelers[consentViewer.idx].consentSignatureDataUrl,
                  isMinorMode: false,
                  eventTitle: expedition.title,
                }
          }
          onClose={() => setConsentViewer(null)}
          onAcceptAndClose={
            consentViewer.mode === 'minor'
              ? () => {
                  updateTravelerField(consentViewer.idx, 'minorConsentAccepted', true);
                  setConsentViewer(null);
                }
              : !travelers[consentViewer.idx].hasRegisteredConsent
              ? () => {
                  updateTravelerField(consentViewer.idx, 'consentAccepted', true);
                  setConsentViewer(null);
                }
              : undefined
          }
        />
      )}
    </div>,
    document.body
  );
}
