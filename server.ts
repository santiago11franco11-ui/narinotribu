import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import {
  closePostgresStore,
  deleteMediaFromPostgres,
  getPostgresStorageStats,
  initPostgresStore,
  isPostgresConfigured,
  isPostgresReady,
  loadMediaFromPostgres,
  loadStateFromPostgres,
  saveMediaToPostgres,
  saveStateToPostgresNow,
  scheduleSaveStateToPostgres,
} from './server/postgresStore.ts';
import {
  EXPECTED_PAYMENT_PHONE,
  evaluateReceiptPaymentRule,
  findDuplicateReceiptReference,
  formatDuplicateReceiptMessage,
  normalizePaymentChannel,
  normalizeReceiptReference,
} from './src/utils/receiptValidation.ts';
import type { PaymentChannel, ReceiptValidationSummary } from './src/types/tribu.ts';
import {
  SEED_EXPEDITIONS,
  SEED_GUIDES,
  SEED_POSTS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
  SEED_SITE_CONFIG,
} from './src/data/seedData.ts';
import {
  DEFAULT_ELECTRONIC_BILLING_CONFIG,
  resolveElectronicBillingConfig,
  sanitizeElectronicBillingPatch,
} from './src/utils/electronicInvoice.ts';
import {
  appendConsentVersionHistory,
  applyDemoUserDefaultsPreservingCustom,
  buildRegisteredConsentDocumentKeys,
  calculateCartTotals,
  calculateEventChangePricing,
  calculatePrivateGuidePricing,
  calculateReservationPricing,
  clampPatternOpacity,
  clampPatternRandomIntervalSec,
  DEFAULT_EXPEDITION_INCLUDES,
  DEFAULT_EXPEDITION_ITINERARY,
  DEFAULT_MINOR_MAX_AGE,
  findDuplicateProfileDocumentOwner,
  findDuplicateTravelerDocumentsInDeparture,
  findDuplicateTravelerEmailsInDeparture,
  findExistingSelfReservationInDeparture,
  findForbiddenBrandPhraseInPayload,
  findTravelerProfileByDocumentId,
  formatCOP,
  formatDateISOToSpanishLabel,
  formatDepartureDisplayDate,
  getCancellationPolicyStatus,
  getEffectiveExpeditionPriceCOP,
  getExpeditionDepartures,
  getExpeditionMealConfig,
  getGuideSpecialties,
  getInquiryMessages,
  getPrimaryDeparture,
  formatDepartureRegistrationCutoff,
  getTodayISO,
  getUserPurchaseConsentStatus,
  hasAssignedStaffRole,
  isDeparturePast,
  isDepartureRegistrationClosed,
  isMemberProfileLockedForDirectBooking,
  isSafeMediaUrl,
  normalizeBackgroundPatternPool,
  isUserEligibleForFirstTripDiscount,
  isValidBackgroundPatternId,
  isValidPrivateGuideRouteType,
  MAX_AUDIO_SIZE_BYTES,
  MAX_AUDIO_TRACKS,
  MAX_DONATION_ATTACHMENTS,
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  normalizeDocumentIdKey,
  normalizeDonationCurrency,
  normalizeExpeditionDepartures,
  normalizeExpeditionIncludes,
  normalizeExpeditionItinerary,
  normalizeExpeditionMealConfig,
  normalizeFirstTripDiscountPercent,
  normalizeGroupDiscountTiers,
  MAX_COMPANION_GUIDES,
  normalizeGuideCustomSpecialtyRates,
  normalizeDisabledPrivateRoutes,
  normalizeGuidePrivateRates,
  normalizeGuideSpecialties,
  normalizeMinorDiscountRule,
  parseDonationAmount,
  PRIVATE_GUIDE_VIATICOS_NOTICE,
  sanitizeAboutRntCertificateUrl,
  sanitizeConsentSignatureDataUrl,
  sanitizeStoreHeaderPatch,
  sanitizeTerritoryPatch,
  sanitizeWhatsAppDigits,
  shouldApplyPreFirstTripBonusMarkup,
  syncExpeditionSummaryFromDepartures,
  upsertGuestConsentProfile,
  validateAuthInput,
  validateCheckoutInput,
  validateInquiryInput,
  validateMediaFileMeta,
  validateMemberProfileInput,
  validatePostInput,
  validatePrivateGuideBookingInput,
  validateReservationPaymentReceipt,
  validateReservationRefundInput,
  validateReservationWithTravelers,
  validateReviewInput,
} from './src/utils/tribuLogic.ts';
import { normalizeExternalMediaUrl } from './src/utils/socialMediaEmbed.ts';
import { evaluateReservationQrCheckIn } from './src/utils/qrCheckInLogic.ts';
import {
  buildAbono8DayReminderEmail,
  buildOrderPaymentVerifiedEmail,
  buildPaymentNotFoundEmail,
  buildPaymentVerifiedEmail,
  buildReservationReceivedEmail,
} from './src/utils/reservationEmails.ts';
import {
  buildInvoiceNumber,
  collectReservationNotificationRecipients,
  computeReservationPaymentSummary,
  formatPaymentOrderLabel,
  validatePaymentEntryInput,
} from './src/utils/paymentLedger.ts';
import {
  backfillBillingSequences,
  getNextSequentialNumber,
} from './src/utils/invoiceSequence.ts';
import {
  canEditGuideProfile,
  canManageStaffAccount,
  getAdminPermissions,
  getAdminRoleLabel,
  isPinOnlyPostUpdate,
  normalizeAdminAccounts,
  normalizeBlockedDocumentId,
  PRIMARY_ADMIN_EMAIL,
} from './src/utils/adminPermissions.ts';
import {
  MAX_EVENT_WHATSAPP_MESSAGE_LENGTH,
  mergeSentWhatsappRecipients,
  normalizeEventWhatsappDispatches,
} from './src/utils/whatsappCampaign.ts';
import {
  addDeletedRecordId,
  EMPTY_DELETED_RECORD_IDS,
  isCloudMediaRef,
  isCloudReceiptRef,
  mergeDeletedRecordIds,
  mergeInquiryPair,
  mergeOrderPair,
  mergeRecordsPreservingNonDeleted,
  mergeReservationPair,
  mergeUserListPreservingConsent,
  mergeUserProfilesPreservingConsent,
  mergeWhatsappDispatches,
  normalizeDeletedRecordIds,
  type DeletedRecordIds,
} from './src/utils/cloudSyncHelpers.ts';
import type {
  AdminAccount,
  AdminRole,
  AnalyticsDailyBucket,
  AnalyticsEntityType,
  AudioTrack,
  BillingCounters,
  BlockedDocumentEntry,
  CommunityPost,
  ConsentVersion,
  DonationPaymentStatus,
  EventWhatsappDispatch,
  Expedition,
  ExpeditionMediaItem,
  GuestConsentProfile,
  Guide,
  Inquiry,
  InquiryAttachment,
  MediaAsset,
  MemberUser,
  Order,
  OrderStatus,
  PaymentVerificationStatus,
  Product,
  Reservation,
  ReservationEmailRecord,
  ReservationPaymentEntry,
  ReservationStatus,
  SecurityEmailNotification,
  SiteConfig,
  StaffAccessRequest,
  StaffInvitation,
  StaffInvitationRole,
  SupportMessage,
  UserReview,
} from './src/types/tribu.ts';

interface StoredUser extends MemberUser {
  role: 'member' | 'admin';
  passwordHash: string;
  passwordSalt: string;
  googleUid?: string;
}

interface StoredInquiry extends Inquiry {
  clientToken?: string;
}

interface AdminAuthRecord {
  passwordHash: string;
  passwordSalt: string;
  claimedAt: string;
}

interface StoredAdminAccount extends AdminAccount {
  passwordHash?: string;
  passwordSalt?: string;
}

interface PendingPasswordVerification {
  email: string;
  codeHash: string;
  codeSalt: string;
  expiresAt: number;
  attempts: number;
}

interface TribuDatabase {
  expeditions: Expedition[];
  products: Product[];
  guides: Guide[];
  posts: CommunityPost[];
  reservations: Reservation[];
  orders: Order[];
  inquiries: StoredInquiry[];
  reviews: UserReview[];
  mediaLibrary: MediaAsset[];
  siteConfig: SiteConfig;
  users: StoredUser[];
  guestConsents: GuestConsentProfile[];
  adminAuth: AdminAuthRecord | null;
  adminEmails: string[];
  adminAccounts: StoredAdminAccount[];
  revokedAdminEmails?: string[];
  securityNotifications: SecurityEmailNotification[];
  staffAccessRequests: StaffAccessRequest[];
  staffInvitations: StaffInvitation[];
  blockedDocuments: BlockedDocumentEntry[];
  lastSeenNewUsersAt?: string;
  analyticsBuckets: AnalyticsDailyBucket[];
  billingCounters?: BillingCounters;
  eventWhatsappDispatches?: Record<string, EventWhatsappDispatch>;
  deletedRecordIds?: DeletedRecordIds;
  contentUpdatedAt?: Partial<
    Record<'siteConfig' | 'expeditions' | 'guides' | 'products' | 'posts' | 'reviews', number>
  >;
}

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const PUBLIC_UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : process.env.DATA_DIR
  ? path.join(DATA_DIR, 'uploads')
  : PUBLIC_UPLOADS_DIR;
const LEGACY_UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'tribu-db.json');
const DB_BACKUP_PATH = path.join(DATA_DIR, 'tribu-db.backup.json');
const SESSION_SECRET_PATH = path.join(DATA_DIR, '.session-secret');
const SESSION_COOKIE = 'tribu_session';
const INITIAL_ADMIN_EMAIL = PRIMARY_ADMIN_EMAIL;

function resolvePersistentSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv && fromEnv !== 'MY_SESSION_SECRET') {
    return fromEnv;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolvePersistentSessionSecret();

function getEffectiveEnvPasscode(): string | null {
  const raw = (process.env.ADMIN_PASSCODE || '').trim();
  if (!raw || raw === 'MY_ADMIN_PASSCODE' || raw === '""' || raw === "''") {
    return null;
  }
  return raw;
}

function getEffectiveResendApiKey(): string | null {
  const raw = (process.env.RESEND_API_KEY || '').trim();
  if (!raw || raw === 'MY_RESEND_API_KEY' || raw === '""' || raw === "''") {
    return null;
  }
  return raw;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeStoredAdminAccounts(
  rawAccounts: unknown,
  legacyEmails?: unknown
): StoredAdminAccount[] {
  const normalizedPublic = normalizeAdminAccounts(rawAccounts, legacyEmails, INITIAL_ADMIN_EMAIL);
  const credsByEmail = new Map<string, { passwordHash?: string; passwordSalt?: string }>();
  if (Array.isArray(rawAccounts)) {
    for (const item of rawAccounts) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const email = String(rec.email || '').trim().toLowerCase();
      if (!email) continue;
      if (typeof rec.passwordHash === 'string' && typeof rec.passwordSalt === 'string' && rec.passwordHash && rec.passwordSalt) {
        credsByEmail.set(email, {
          passwordHash: rec.passwordHash,
          passwordSalt: rec.passwordSalt,
        });
      }
    }
  }
  return normalizedPublic.map((acct) => {
    const creds = credsByEmail.get(acct.email);
    return {
      ...acct,
      hasPassword: Boolean(creds?.passwordHash),
      passwordHash: creds?.passwordHash,
      passwordSalt: creds?.passwordSalt,
    };
  });
}

function syncLegacyAdminEmails(db: TribuDatabase): void {
  db.adminAccounts = normalizeStoredAdminAccounts(db.adminAccounts, db.adminEmails);
  db.adminEmails = db.adminAccounts.filter((a) => a.active).map((a) => a.email);
}

function toPublicAdminAccount(account: StoredAdminAccount, db?: TribuDatabase): AdminAccount {
  const matchingUser = db?.users.find((u) => u.email.toLowerCase() === account.email.toLowerCase());
  const isPrimary = account.email.toLowerCase() === INITIAL_ADMIN_EMAIL;
  const hasPassword = Boolean(
    account.passwordHash ||
      (isPrimary && db?.adminAuth) ||
      (matchingUser && matchingUser.passwordHash && !matchingUser.googleUid)
  );
  return {
    email: account.email,
    fullName: account.fullName,
    role: account.role,
    active: account.active,
    linkedGuideId: account.linkedGuideId ?? null,
    hasPassword,
    addedAt: account.addedAt,
    updatedAt: account.updatedAt,
  };
}

function findActiveAdminAccount(db: TribuDatabase, email: string): StoredAdminAccount | null {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  const found = db.adminAccounts.find((a) => a.email.toLowerCase() === clean);
  if (found) {
    if (clean === INITIAL_ADMIN_EMAIL) {
      found.role = 'principal';
      found.active = true;
      return found;
    }
    return found.active ? found : null;
  }
  if (clean === INITIAL_ADMIN_EMAIL) {
    syncLegacyAdminEmails(db);
    return db.adminAccounts.find((a) => a.email === INITIAL_ADMIN_EMAIL) || null;
  }
  return null;
}

function loadFirebaseApiKey(): string | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
    return typeof parsed.apiKey === 'string' && parsed.apiKey.length > 0 ? parsed.apiKey : null;
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, actualSalt, 32).toString('hex');
  return { hash, salt: actualSalt };
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

function signSession(payloadObj: { uid: string; role: 'member' | 'admin' }): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: payloadObj.uid, role: payloadObj.role, iat: Date.now() })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token: string | undefined): { uid: string; role: 'member' | 'admin' } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      role?: string;
    };
    if (typeof parsed.uid !== 'string') return null;
    return {
      uid: parsed.uid,
      role: parsed.role === 'admin' ? 'admin' : 'member',
    };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function detectFileSignature(
  buf: Buffer,
  declaredMime = ''
): { mime: string; ext: string; kind: 'image' | 'video' | 'audio' } | null {
  if (buf.length < 12) return null;
  const lowerMime = declaredMime.toLowerCase().trim();
  const isDeclaredAudio = lowerMime.startsWith('audio/');

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png', kind: 'image' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  }
  // WAV: RIFF....WAVE
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return { mime: 'audio/wav', ext: 'wav', kind: 'audio' };
  }
  // OGG: OggS
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mime: 'audio/ogg', ext: 'ogg', kind: 'audio' };
  }
  // MP3: ID3 tag or MPEG audio frame sync (FF Ex / FF Fx)
  if (
    buf.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x18) !== 0x08)
  ) {
    return { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio' };
  }
  // MP4 / M4A: ....ftyp
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const majorBrand = buf.subarray(8, 12).toString('ascii');
    if (isDeclaredAudio || majorBrand === 'M4A ' || majorBrand === 'M4B ') {
      return { mime: 'audio/mp4', ext: 'm4a', kind: 'audio' };
    }
    return { mime: 'video/mp4', ext: 'mp4', kind: 'video' };
  }
  // WebM (video or audio): 1A 45 DF A3 (EBML header)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    if (isDeclaredAudio) {
      return { mime: 'audio/webm', ext: 'webm', kind: 'audio' };
    }
    return { mime: 'video/webm', ext: 'webm', kind: 'video' };
  }
  return null;
}

function createInitialDatabase(): TribuDatabase {
  const demoCreds = hashPassword('tribu2026');
  return {
    expeditions: structuredClone(SEED_EXPEDITIONS),
    products: structuredClone(SEED_PRODUCTS),
    guides: structuredClone(SEED_GUIDES),
    posts: structuredClone(SEED_POSTS),
    reviews: structuredClone(SEED_REVIEWS),
    mediaLibrary: [],
    siteConfig: structuredClone(SEED_SITE_CONFIG),
    adminAuth: null,
    adminEmails: [INITIAL_ADMIN_EMAIL],
    adminAccounts: normalizeStoredAdminAccounts([], [INITIAL_ADMIN_EMAIL]),
    securityNotifications: [],
    staffAccessRequests: [],
    staffInvitations: [],
    blockedDocuments: [],
    lastSeenNewUsersAt: new Date().toISOString(),
    reservations: [
      {
        id: 'res-demo-1',
        code: 'NT-2026-COCHA1',
        expeditionId: 'exp-cocha-corota',
        expeditionTitle: 'Travesía Laguna de La Cocha e Isla La Corota',
        dateLabel: '19 Dic 2026',
        meetingPoint: 'Muelle El Puerto, El Encano · 06:00',
        userId: 'user-demo-1',
        fullName: 'Caminante Invitado',
        email: 'demo@narinotribu.co',
        documentId: '1085001122',
        emergencyPhone: '3000000000',
        spots: 1,
        totalCOP: 165000,
        createdAt: '2026-11-30T15:00:00.000Z',
        status: 'Pendiente de pago',
        paymentStatus: 'Pendiente',
      },
    ],
    orders: [],
    inquiries: [],
    users: [
      applyDemoUserDefaultsPreservingCustom({
        id: 'user-demo-1',
        fullName: 'Laura Camila Urbano',
        email: 'demo@narinotribu.co',
        city: 'Pasto, Nariño',
        joinedAt: '2026-11-20T12:00:00.000Z',
        role: 'member',
        profileCompleted: true,
        consentAcceptedAt: '2026-11-20T12:05:00.000Z',
        passwordHash: demoCreds.hash,
        passwordSalt: demoCreds.salt,
      }),
    ],
    guestConsents: [],
    analyticsBuckets: [],
    billingCounters: { purchaseCount: 1, invoiceCount: 0 },
    eventWhatsappDispatches: {},
    deletedRecordIds: structuredClone(EMPTY_DELETED_RECORD_IDS),
  };
}

function migrateDatabase(raw: Partial<TribuDatabase>): TribuDatabase {
  const defaults = createInitialDatabase();
  const db: TribuDatabase = {
    expeditions: Array.isArray(raw.expeditions) ? raw.expeditions : defaults.expeditions,
    products: Array.isArray(raw.products) ? raw.products : defaults.products,
    guides: (Array.isArray(raw.guides) ? raw.guides : defaults.guides).map((g) => {
      const specs = getGuideSpecialties(g);
      return {
        ...g,
        specialty: specs[0],
        specialties: specs,
      };
    }),
    posts: Array.isArray(raw.posts) ? raw.posts : defaults.posts,
    reviews: Array.isArray(raw.reviews) ? raw.reviews : defaults.reviews,
    mediaLibrary: (() => {
      const deletedMedia = new Set(
        normalizeDeletedRecordIds(raw.deletedRecordIds).media
      );
      return (Array.isArray(raw.mediaLibrary) ? raw.mediaLibrary : []).filter(
        (m) => m && typeof m.id === 'string' && !deletedMedia.has(m.id)
      );
    })(),
    siteConfig: raw.siteConfig
      ? {
          ...defaults.siteConfig,
          ...raw.siteConfig,
          about: { ...defaults.siteConfig.about, ...(raw.siteConfig.about || {}) },
          territory: { ...defaults.siteConfig.territory, ...(raw.siteConfig.territory || {}) },
          electronicBilling: resolveElectronicBillingConfig({
            brandName: raw.siteConfig.brandName || defaults.siteConfig.brandName,
            electronicBilling: {
              ...DEFAULT_ELECTRONIC_BILLING_CONFIG,
              ...(raw.siteConfig.electronicBilling || {}),
            },
          }),
        }
      : defaults.siteConfig,
    adminAuth: raw.adminAuth ?? null,
    adminAccounts: normalizeStoredAdminAccounts(raw.adminAccounts, raw.adminEmails),
    adminEmails: normalizeStoredAdminAccounts(raw.adminAccounts, raw.adminEmails)
      .filter((a) => a.active)
      .map((a) => a.email),
    revokedAdminEmails: Array.isArray(raw.revokedAdminEmails)
      ? Array.from(
          new Set(
            raw.revokedAdminEmails
              .map((e) => String(e || '').trim().toLowerCase())
              .filter((e) => Boolean(e) && e !== INITIAL_ADMIN_EMAIL)
          )
        )
      : [],
    securityNotifications: Array.isArray(raw.securityNotifications)
      ? raw.securityNotifications.slice(0, 100)
      : [],
    staffAccessRequests: Array.isArray(raw.staffAccessRequests)
      ? raw.staffAccessRequests.slice(0, 200)
      : [],
    staffInvitations: Array.isArray(raw.staffInvitations)
      ? raw.staffInvitations.slice(0, 200)
      : [],
    blockedDocuments: Array.isArray(raw.blockedDocuments)
      ? raw.blockedDocuments
          .filter((entry) => entry && typeof entry.documentIdNormalized === 'string' && entry.documentIdNormalized.trim())
          .slice(0, 500)
      : [],
    lastSeenNewUsersAt:
      typeof raw.lastSeenNewUsersAt === 'string' && raw.lastSeenNewUsersAt.trim()
        ? raw.lastSeenNewUsersAt
        : undefined,
    reservations: Array.isArray(raw.reservations)
      ? raw.reservations.map((r) => {
          const rawStatus = String((r as { status?: string }).status || '');
          const paymentStatus: PaymentVerificationStatus =
            r.paymentStatus || (rawStatus === 'Pagada' ? 'Verificado' : 'Pendiente');
          let normalizedStatus: ReservationStatus;
          if (rawStatus === 'Cancelada') {
            normalizedStatus = 'Cancelada';
          } else if (rawStatus === 'Pagada' || paymentStatus === 'Verificado') {
            normalizedStatus = 'Pagada';
          } else {
            normalizedStatus = 'Pendiente de pago';
          }
          const prevStatus =
            r.previousStatusBeforeCancel === 'Pagada' ||
            r.previousStatusBeforeCancel === 'Pendiente de pago'
              ? r.previousStatusBeforeCancel
              : undefined;
          const prevPay =
            r.previousPaymentStatusBeforeCancel === 'Verificado' ||
            r.previousPaymentStatusBeforeCancel === 'Pendiente'
              ? r.previousPaymentStatusBeforeCancel
              : undefined;
          const normalizedEntries = Array.isArray(r.paymentEntries)
            ? r.paymentEntries
            : [];
          const normalizedRes: Reservation = {
            ...r,
            status: normalizedStatus,
            paymentStatus:
              normalizedStatus === 'Pagada'
                ? 'Verificado'
                : normalizedStatus === 'Pendiente de pago'
                ? 'Pendiente'
                : paymentStatus,
            paymentEntries: normalizedEntries,
            previousStatusBeforeCancel: prevStatus,
            previousPaymentStatusBeforeCancel: prevPay,
          };
          const paySummary = computeReservationPaymentSummary(normalizedRes);
          return {
            ...normalizedRes,
            paidAmountCOP: paySummary.paidAmountCOP,
            balanceDueCOP:
              normalizedStatus === 'Cancelada'
                ? r.balanceDueCOP
                : normalizedEntries.length > 0
                ? paySummary.remainingBalanceCOP
                : r.balanceDueCOP,
          };
        })
      : defaults.reservations,
    orders: Array.isArray(raw.orders)
      ? raw.orders.map((o) => ({
          ...o,
          paymentStatus: o.paymentStatus || (o.status === 'Pagado' ? 'Verificado' : 'Pendiente'),
        }))
      : defaults.orders,
    inquiries: consolidateUserSupportThreads(Array.isArray(raw.inquiries) ? raw.inquiries : []),
    users: Array.isArray(raw.users)
      ? raw.users.map((u) =>
          applyDemoUserDefaultsPreservingCustom({
            ...u,
            role: u.role === 'admin' ? 'admin' : 'member',
          })
        )
      : defaults.users,
    guestConsents: Array.isArray(raw.guestConsents) ? raw.guestConsents : [],
    analyticsBuckets: Array.isArray(raw.analyticsBuckets)
      ? raw.analyticsBuckets.filter(
          (b): b is AnalyticsDailyBucket =>
            Boolean(b) &&
            typeof b.dateISO === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(b.dateISO) &&
            typeof b.entityId === 'string'
        )
      : [],
    eventWhatsappDispatches: normalizeEventWhatsappDispatches(raw.eventWhatsappDispatches),
    deletedRecordIds: normalizeDeletedRecordIds(raw.deletedRecordIds),
  };
  const backfilled = backfillBillingSequences(
    db.reservations,
    db.orders,
    raw.billingCounters
  );
  db.reservations = backfilled.reservations;
  db.orders = backfilled.orders;
  db.billingCounters = backfilled.counters;
  return db;
}

/**
 * Merges duplicate 'soporte' threads belonging to the same user email into a single
 * chronological conversation so each user has exactly one persistent support chat.
 */
function consolidateUserSupportThreads(inquiries: StoredInquiry[]): StoredInquiry[] {
  const byEmail = new Map<string, StoredInquiry[]>();
  const passthrough: StoredInquiry[] = [];

  for (const inq of inquiries) {
    const source = inq.source === 'territorio' ? 'territorio' : 'soporte';
    const cleanEmail = String(inq.email || '').trim().toLowerCase();
    if (source !== 'soporte' || !cleanEmail) {
      passthrough.push(inq);
      continue;
    }
    const list = byEmail.get(cleanEmail) || [];
    list.push(inq);
    byEmail.set(cleanEmail, list);
  }

  const merged: StoredInquiry[] = [...passthrough];
  for (const [, group] of byEmail) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    // Sort newest-updated first so group[0] carries the latest metadata/topic
    const sortedGroup = [...group].sort((a, b) => {
      const ta = new Date(a.lastMessageAt || a.createdAt).getTime();
      const tb = new Date(b.lastMessageAt || b.createdAt).getTime();
      return tb - ta;
    });
    const primary = sortedGroup[0];
    const msgById = new Map<string, SupportMessage>();
    for (const item of sortedGroup) {
      for (const m of getInquiryMessages(item)) {
        if (!msgById.has(m.id)) {
          msgById.set(m.id, m);
        }
      }
    }
    const combinedMessages = Array.from(msgById.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const latestMsg = combinedMessages[combinedMessages.length - 1];
    const oldestCreatedAt = sortedGroup.reduce(
      (min, item) =>
        new Date(item.createdAt).getTime() < new Date(min).getTime() ? item.createdAt : min,
      primary.createdAt
    );

    merged.push({
      ...primary,
      name: sortedGroup.find((i) => i.name?.trim())?.name || primary.name,
      phone: sortedGroup.find((i) => i.phone?.trim())?.phone || primary.phone,
      messages: combinedMessages,
      message: latestMsg?.text || primary.message,
      lastMessageAt: latestMsg?.createdAt || primary.lastMessageAt || primary.createdAt,
      createdAt: oldestCreatedAt,
      urgent: sortedGroup.some((i) => Boolean(i.urgent) && !i.resolved) || Boolean(primary.urgent),
      unreadByAdmin: sortedGroup.some((i) => Boolean(i.unreadByAdmin)),
      resolved: sortedGroup.every((i) => Boolean(i.resolved)),
      clientToken:
        sortedGroup.find((i) => i.clientToken)?.clientToken ||
        crypto.randomBytes(24).toString('hex'),
    });
  }

  return merged.sort(
    (a, b) =>
      new Date(b.lastMessageAt || b.createdAt).getTime() -
      new Date(a.lastMessageAt || a.createdAt).getTime()
  );
}

function migrateLegacyUploads(): void {
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    if (!fs.existsSync(LEGACY_UPLOADS_DIR)) return;
    const entries = fs.readdirSync(LEGACY_UPLOADS_DIR);
    for (const entry of entries) {
      if (!/^[a-zA-Z0-9._-]+$/.test(entry)) continue;
      const src = path.resolve(LEGACY_UPLOADS_DIR, entry);
      const dst = path.resolve(UPLOADS_DIR, entry);
      if (
        src.startsWith(LEGACY_UPLOADS_DIR + path.sep) &&
        dst.startsWith(UPLOADS_DIR + path.sep) &&
        fs.statSync(src).isFile() &&
        !fs.existsSync(dst)
      ) {
        fs.copyFileSync(src, dst);
      }
    }
  } catch {
    // Non-fatal migration check
  }
}

function tryReadDatabaseFile(filePath: string): Partial<TribuDatabase> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const content = fs.readFileSync(filePath, 'utf8');
    if (!content.trim()) return null;
    const parsed = JSON.parse(content) as Partial<TribuDatabase>;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

type SyncSectionKey =
  | 'siteConfig'
  | 'expeditions'
  | 'guides'
  | 'products'
  | 'posts'
  | 'reviews';

const SYNC_SECTIONS: SyncSectionKey[] = [
  'siteConfig',
  'expeditions',
  'guides',
  'products',
  'posts',
  'reviews',
];

const lastSavedSectionHashes: Partial<Record<SyncSectionKey, string>> = {};

function hashSectionData(value: unknown): string {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify(value ?? null))
    .digest('hex');
}

function captureSectionHashes(db: TribuDatabase): void {
  for (const key of SYNC_SECTIONS) {
    lastSavedSectionHashes[key] = hashSectionData(db[key]);
  }
}

function loadDatabase(): TribuDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  migrateLegacyUploads();

  const rawPrimary = tryReadDatabaseFile(DB_PATH);
  if (rawPrimary) {
    const migrated = migrateDatabase(rawPrimary);
    if (!migrated.contentUpdatedAt || typeof migrated.contentUpdatedAt !== 'object') {
      migrated.contentUpdatedAt = {};
    }
    const rawMissingCounters =
      !rawPrimary.billingCounters ||
      migrated.reservations.some((r) => !r.purchaseNumber) ||
      rawPrimary.reservations?.some((r) => !r.purchaseNumber) ||
      rawPrimary.reservations?.some(
        (r) =>
          (r.paymentStatus === 'Verificado' || r.status === 'Pagada') && !r.invoiceSequence
      ) ||
      rawPrimary.orders?.some((o) => !o.purchaseNumber) ||
      rawPrimary.orders?.some(
        (o) =>
          (o.paymentStatus === 'Verificado' || o.status === 'Pagado' || o.status === 'Enviado') &&
          !o.invoiceSequence
      );
    captureSectionHashes(migrated);
    if (rawMissingCounters) {
      try {
        saveDatabase(migrated, { skipTimestampBump: true });
      } catch {
        // Non-fatal
      }
    } else if (!fs.existsSync(DB_BACKUP_PATH)) {
      try {
        fs.writeFileSync(DB_BACKUP_PATH, JSON.stringify(migrated, null, 2), 'utf8');
      } catch {
        // Ignore backup write race
      }
    }
    return migrated;
  }

  // Automatic fallback to rolling backup before ever initializing fresh seed data
  const rawBackup = tryReadDatabaseFile(DB_BACKUP_PATH);
  if (rawBackup) {
    const recovered = migrateDatabase(rawBackup);
    if (!recovered.contentUpdatedAt || typeof recovered.contentUpdatedAt !== 'object') {
      recovered.contentUpdatedAt = {};
    }
    captureSectionHashes(recovered);
    try {
      fs.writeFileSync(DB_PATH, JSON.stringify(recovered, null, 2), 'utf8');
    } catch {
      // Non-fatal
    }
    return recovered;
  }

  const initial = createInitialDatabase();
  initial.contentUpdatedAt = {};
  captureSectionHashes(initial);
  saveDatabase(initial, { skipTimestampBump: true });
  return initial;
}

function saveDatabase(
  db: TribuDatabase,
  options?: {
    skipTimestampBump?: boolean;
    fromCloudSync?: boolean;
    cloudTimestamps?: Partial<Record<SyncSectionKey, number>>;
    syncedSections?: SyncSectionKey[];
  }
): void {
  if (!db.contentUpdatedAt || typeof db.contentUpdatedAt !== 'object') {
    db.contentUpdatedAt = {};
  }
  const now = Date.now();
  if (options?.fromCloudSync) {
    const sections = options.syncedSections || [];
    for (const key of sections) {
      const ts = Number(options.cloudTimestamps?.[key] ?? 0);
      db.contentUpdatedAt[key] = ts > 0 ? ts : now;
    }
    captureSectionHashes(db);
  } else if (!options?.skipTimestampBump) {
    for (const key of SYNC_SECTIONS) {
      const nextHash = hashSectionData(db[key]);
      if (lastSavedSectionHashes[key] !== undefined && lastSavedSectionHashes[key] !== nextHash) {
        db.contentUpdatedAt[key] = now;
      }
      lastSavedSectionHashes[key] = nextHash;
    }
  } else {
    captureSectionHashes(db);
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(db, null, 2);
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
  try {
    const backupTmp = `${DB_BACKUP_PATH}.tmp`;
    fs.writeFileSync(backupTmp, serialized, 'utf8');
    fs.renameSync(backupTmp, DB_BACKUP_PATH);
  } catch {
    // Keep primary save successful even if secondary backup write fails
  }
  if (isPostgresReady()) {
    scheduleSaveStateToPostgres(serialized);
  }
}

function toPublicUser(user: StoredUser, adminAccount?: StoredAdminAccount | null): MemberUser {
  const activeAdmin = adminAccount && adminAccount.active ? adminAccount : null;
  return {
    id: user.id,
    firebaseUid: user.googleUid || user.firebaseUid || null,
    fullName: user.fullName,
    email: user.email,
    city: user.city,
    joinedAt: user.joinedAt,
    role: activeAdmin ? 'admin' : user.role,
    adminRole: activeAdmin ? activeAdmin.role : undefined,
    linkedGuideId: activeAdmin ? activeAdmin.linkedGuideId ?? null : undefined,
    authProvider: user.googleUid ? 'google' : 'email',
    documentType: user.documentType,
    documentId: user.documentId,
    documentIssuePlace: user.documentIssuePlace,
    birthDate: user.birthDate,
    age: user.age,
    gender: user.gender,
    phone: user.phone,
    eps: user.eps,
    bloodType: user.bloodType,
    medicalConditions: user.medicalConditions,
    emergencyContactName: user.emergencyContactName,
    emergencyPhone: user.emergencyPhone,
    nationality: user.nationality,
    profileCompleted: Boolean(user.profileCompleted),
    consentAcceptedAt: user.consentAcceptedAt,
    consentSignatureDataUrl: user.consentSignatureDataUrl,
    consentVersions: Array.isArray(user.consentVersions) ? user.consentVersions : undefined,
  };
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'item'
  );
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'NT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  // Allow up to 22 MB JSON payload specifically for base64-encoded short videos (max 15 MB binary)
  app.use(express.json({ limit: '22mb' }));

  let db = loadDatabase();
  const postgresReady = await initPostgresStore();
  if (postgresReady) {
    const pgState = await loadStateFromPostgres<Partial<TribuDatabase>>();
    if (pgState && typeof pgState === 'object') {
      db = migrateDatabase(pgState);
      captureSectionHashes(db);
      saveDatabase(db, { skipTimestampBump: true });
      console.log(
        `[Postgres] Hydrated state (${db.users.length} users, ${db.adminAccounts.length} staff accounts, ${db.expeditions.length} expeditions, ${db.reservations.length} reservations).`
      );
    } else {
      await saveStateToPostgresNow(JSON.stringify(db, null, 2));
      console.log('[Postgres] Initialized database from local snapshot.');
    }
  }

  // Serve dynamic site favicon from uploaded brand logo
  const handleFaviconRequest = (_req: express.Request, res: express.Response) => {
    const DEFAULT_FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#181F1C" stroke="#D99B26" stroke-opacity="0.6"/><path d="M6 22L14 10L19 18L22 14L26 22H6Z" fill="#D99B26"/><circle cx="22.5" cy="9.5" r="2.2" fill="#3E9E6E"/></svg>`;
    const logoUrl = String(db.siteConfig?.logoUrl || '').trim();
    if (logoUrl.startsWith('/uploads/')) {
      const filename = path.basename(decodeURIComponent(logoUrl.slice('/uploads/'.length).split('?')[0]));
      const diskPath = path.join(UPLOADS_DIR, filename);
      if (fs.existsSync(diskPath)) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.sendFile(diskPath);
      }
    } else if (logoUrl.startsWith('data:image/')) {
      const m = logoUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (m) {
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.send(Buffer.from(m[2], 'base64'));
      }
    } else if (/^https?:\/\//i.test(logoUrl)) {
      return res.redirect(302, logoUrl);
    }
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(DEFAULT_FAVICON_SVG);
  };
  app.get(['/favicon.ico', '/favicon.png', '/api/favicon'], handleFaviconRequest);

  // Block forbidden brand phrase across all state-changing API payloads
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
      const forbiddenMsg = findForbiddenBrandPhraseInPayload(req.body);
      if (forbiddenMsg) {
        return res.status(400).json({ message: forbiddenMsg });
      }
    }
    return next();
  });

  // CSRF defense for state-changing API requests
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const requestedWith = req.headers['x-requested-with'];
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (requestedWith !== 'XMLHttpRequest') {
        if (origin && host) {
          try {
            const originHost = new URL(String(origin)).host;
            if (originHost !== String(host)) {
              res.status(403).json({ message: 'Solicitud bloqueada por verificación de origen.' });
              return;
            }
          } catch {
            res.status(403).json({ message: 'Origen inválido.' });
            return;
          }
        }
      }
    }
    next();
  });

  function extractSessionToken(req: express.Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer.length > 0) return bearer;
    }
    const cookies = parseCookies(req.headers.cookie);
    return cookies[SESSION_COOKIE];
  }

  interface AdminSessionInfo {
    user: StoredUser | null;
    isAdmin: boolean;
    adminRole: AdminRole | null;
    adminAccount: StoredAdminAccount | null;
  }

  function getSession(req: express.Request): AdminSessionInfo {
    const parsed = verifySession(extractSessionToken(req));
    if (!parsed) return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
    if (parsed.uid === 'admin-panel-root' && parsed.role === 'admin') {
      const primaryAccount = findActiveAdminAccount(db, INITIAL_ADMIN_EMAIL);
      const persistedRootUser = db.users.find(
        (u) => u.email.toLowerCase() === INITIAL_ADMIN_EMAIL
      );
      if (persistedRootUser) {
        persistedRootUser.role = 'admin';
        persistedRootUser.adminRole = 'principal';
        persistedRootUser.linkedGuideId = primaryAccount?.linkedGuideId ?? null;
      }
      return {
        user: persistedRootUser || {
          id: 'admin-panel-root',
          fullName: primaryAccount?.fullName || 'Administrador Principal',
          email: INITIAL_ADMIN_EMAIL,
          city: 'Pasto, Nariño',
          joinedAt: db.adminAuth?.claimedAt || new Date().toISOString(),
          role: 'admin',
          adminRole: 'principal',
          linkedGuideId: primaryAccount?.linkedGuideId ?? null,
          passwordHash: '',
          passwordSalt: '',
        },
        isAdmin: true,
        adminRole: 'principal',
        adminAccount: primaryAccount,
      };
    }
    if (parsed.uid.startsWith('staff:')) {
      const staffEmail = parsed.uid.slice('staff:'.length).trim().toLowerCase();
      const acct = findActiveAdminAccount(db, staffEmail);
      if (!acct) {
        return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
      }
      const persistedStaffUser = db.users.find(
        (u) => u.email.toLowerCase() === staffEmail
      );
      if (persistedStaffUser) {
        persistedStaffUser.role = 'admin';
        persistedStaffUser.adminRole = acct.role;
        persistedStaffUser.linkedGuideId = acct.linkedGuideId ?? null;
      }
      return {
        user: persistedStaffUser || {
          id: `staff:${acct.email}`,
          fullName: acct.fullName,
          email: acct.email,
          city: 'Pasto, Nariño',
          joinedAt: acct.addedAt,
          role: 'admin',
          adminRole: acct.role,
          linkedGuideId: acct.linkedGuideId ?? null,
          passwordHash: '',
          passwordSalt: '',
        },
        isAdmin: true,
        adminRole: acct.role,
        adminAccount: acct,
      };
    }
    const found = db.users.find((u) => u.id === parsed.uid) || null;
    if (!found) return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
    // Enforce blocked cédula check on active sessions (never block founding principal)
    if (
      found.email.toLowerCase() !== INITIAL_ADMIN_EMAIL &&
      found.documentId &&
      findBlockedDocumentEntry(db, found.documentId)
    ) {
      return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
    }
    const activeAdmin = findActiveAdminAccount(db, found.email);
    const isAdminNow = Boolean(activeAdmin);
    if (found.role !== (isAdminNow ? 'admin' : 'member')) {
      found.role = isAdminNow ? 'admin' : 'member';
    }
    return {
      user: found,
      isAdmin: isAdminNow,
      adminRole: activeAdmin ? activeAdmin.role : null,
      adminAccount: activeAdmin,
    };
  }

  function findBlockedDocumentEntry(
    database: TribuDatabase,
    rawDocumentId?: string | null
  ): BlockedDocumentEntry | null {
    const normalized = normalizeBlockedDocumentId(String(rawDocumentId || ''));
    if (!normalized) return null;
    return (
      database.blockedDocuments.find((entry) => entry.documentIdNormalized === normalized) || null
    );
  }

  function countNewUsersSinceLastSeen(database: TribuDatabase): number {
    const cutoff = database.lastSeenNewUsersAt
      ? new Date(database.lastSeenNewUsersAt).getTime()
      : 0;
    if (!Number.isFinite(cutoff) || cutoff <= 0) return 0;
    return database.users.filter((u) => {
      const t = new Date(u.joinedAt || '').getTime();
      return Number.isFinite(t) && t > cutoff;
    }).length;
  }

  function broadcastAdminEvent(payloadObj: Record<string, unknown>): void {
    const payload = JSON.stringify(payloadObj);
    for (const ws of adminWsClients) {
      if (ws.readyState === 1) {
        try {
          ws.send(payload);
        } catch {
          // ignore broken socket
        }
      }
    }
  }

  async function notifyPrincipalsNewUserRegistration(newUser: StoredUser): Promise<void> {
    const newCount = countNewUsersSinceLastSeen(db);
    broadcastAdminEvent({
      type: 'user:registered',
      user: toPublicUser(newUser),
      newRegistrationsCount: newCount,
    });
    const principalRecipients = db.adminAccounts
      .filter((a) => a.active && a.role === 'principal')
      .map((a) => a.email.toLowerCase());
    if (!principalRecipients.includes(INITIAL_ADMIN_EMAIL)) {
      principalRecipients.unshift(INITIAL_ADMIN_EMAIL);
    }
    for (const recipient of principalRecipients) {
      await sendSecurityEmailNotification({
        toEmail: recipient,
        subject: `Nuevo usuario registrado · ${newUser.fullName}`,
        message: `${newUser.fullName} (${newUser.email}) se acaba de registrar en Nariño Tribu. Puedes revisar su perfil o bloquear su cédula desde Base de datos → Usuarios registrados.`,
      }).catch(() => {});
    }
  }

  function setSessionCookie(
    req: express.Request,
    res: express.Response,
    userId: string,
    role: 'member' | 'admin'
  ): string {
    const token = signSession({ uid: userId, role });
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieAttrs = isHttps
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; HttpOnly; SameSite=Lax';
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieAttrs}; Max-Age=${60 * 60 * 24 * 14}`
    );
    return token;
  }

  function clearSessionCookie(req: express.Request, res: express.Response): void {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieAttrs = isHttps
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; HttpOnly; SameSite=Lax';
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs}; Max-Age=0`);
  }

  function toPublicInquiry(inq: StoredInquiry): Inquiry {
    const { clientToken: _hidden, ...rest } = inq;
    return {
      ...rest,
      messages: getInquiryMessages(rest),
    };
  }

  // Real-time WebSocket rooms for direct Admin <-> User support chat & urgent alerts
  const adminWsClients = new Set<WebSocket>();
  const threadWsClients = new Map<string, Set<WebSocket>>();

  function broadcastSupportEvent(
    type: 'support:new_inquiry' | 'support:new_message' | 'support:updated' | 'support:deleted',
    inquiry: StoredInquiry,
    message?: SupportMessage
  ): void {
    const clean = toPublicInquiry(inquiry);
    const payload = JSON.stringify(message ? { type, inquiry: clean, message } : { type, inquiry: clean });
    for (const ws of adminWsClients) {
      if (ws.readyState === 1) {
        try {
          ws.send(payload);
        } catch {
          // ignore broken socket
        }
      }
    }
    const threadSockets = threadWsClients.get(inquiry.id);
    if (threadSockets) {
      for (const ws of threadSockets) {
        if (ws.readyState === 1) {
          try {
            ws.send(payload);
          } catch {
            // ignore broken socket
          }
        }
      }
    }
  }

  function findUserSupportThreadByEmail(email: string): StoredInquiry | undefined {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return undefined;
    return db.inquiries.find(
      (i) =>
        (i.source || 'soporte') === 'soporte' &&
        String(i.email || '').trim().toLowerCase() === cleanEmail
    );
  }

  function pushUrgentAdminReservationAlert(params: {
    reservation: Reservation;
    topic: string;
    message: string;
  }): StoredInquiry {
    const nowIso = new Date().toISOString();
    const travelerName = params.reservation.fullName || 'Caminante';
    const travelerEmail = String(
      params.reservation.bookedByEmail || params.reservation.email || ''
    )
      .trim()
      .toLowerCase();
    const travelerPhone = params.reservation.emergencyPhone || '';

    const alertMsg: SupportMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'user',
      senderName: travelerName,
      text: params.message,
      createdAt: nowIso,
    };

    // Reuse the user's single persistent support chat instead of spawning a new chat per notification
    const existing = findUserSupportThreadByEmail(travelerEmail);
    if (existing) {
      const history = getInquiryMessages(existing);
      existing.messages = [...history, alertMsg];
      existing.topic = params.topic;
      existing.message = params.message;
      existing.urgent = true;
      existing.unreadByAdmin = true;
      existing.resolved = false;
      existing.lastMessageAt = nowIso;
      if (!existing.name?.trim()) existing.name = travelerName;
      if (!existing.phone?.trim() && travelerPhone) existing.phone = travelerPhone;
      if (!existing.clientToken) existing.clientToken = crypto.randomBytes(24).toString('hex');

      // Keep most recently active thread at the top
      db.inquiries = [existing, ...db.inquiries.filter((i) => i.id !== existing.id)];
      saveDatabase(db);
      broadcastSupportEvent('support:new_message', existing, alertMsg);
      return existing;
    }

    const id = `inq-${crypto.randomUUID().slice(0, 8)}`;
    const clientToken = crypto.randomBytes(24).toString('hex');
    const urgentInquiry: StoredInquiry = {
      id,
      source: 'soporte',
      name: travelerName,
      email: travelerEmail,
      phone: travelerPhone,
      topic: params.topic,
      message: params.message,
      urgent: true,
      unreadByAdmin: true,
      lastMessageAt: nowIso,
      messages: [alertMsg],
      createdAt: nowIso,
      resolved: false,
      clientToken,
    };
    db.inquiries.unshift(urgentInquiry);
    saveDatabase(db);
    broadcastSupportEvent('support:new_inquiry', urgentInquiry, alertMsg);
    return urgentInquiry;
  }

  function resolveReservationDateISO(reservation: Reservation): string | null {
    if (reservation.departureDateISO) return reservation.departureDateISO;
    const exp = db.expeditions.find((e) => e.id === reservation.expeditionId);
    if (!exp) return null;
    const deps = getExpeditionDepartures(exp);
    const matched = deps.find(
      (d) =>
        (reservation.departureId && d.id === reservation.departureId) ||
        d.dateLabel === reservation.dateLabel
    );
    return matched?.dateISO || exp.dateISO || null;
  }

  const pendingPasswordCodes = new Map<string, PendingPasswordVerification>();

  async function sendSecurityEmailNotification(params: {
    toEmail: string;
    subject: string;
    message: string;
    verificationCode?: string;
  }): Promise<SecurityEmailNotification> {
    const cleanEmail = params.toEmail.trim().toLowerCase();
    const sentAt = new Date().toISOString();
    let deliveryMode: 'email' | 'preview' = 'preview';
    const resendKey = getEffectiveResendApiKey();

    if (resendKey) {
      try {
        const fromAddress = (process.env.MAIL_FROM || 'Nariño Tribu <onboarding@resend.dev>').trim();
        const codeBlock = params.verificationCode
          ? `<p style="font-size:24px;font-weight:700;letter-spacing:4px;font-family:monospace;padding:12px 16px;background:#121715;color:#EAB344;border-radius:8px;display:inline-block;">${escapeHtml(params.verificationCode)}</p>`
          : '';
        const htmlBody = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#0B0E0D;color:#F3EFE6;border-radius:12px;">
          <h2 style="color:#EAB344;margin:0 0 12px;">Nariño Tribu · Seguridad de Cuenta</h2>
          <p style="line-height:1.6;color:#E4DFD3;">${escapeHtml(params.message)}</p>
          ${codeBlock}
          <p style="font-size:12px;color:#9AA59F;margin-top:20px;">Si no solicitaste este cambio, ignora este mensaje o contacta al Administrador Principal.</p>
        </div>`;
        const emailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [cleanEmail],
            subject: params.subject,
            html: htmlBody,
            text: params.verificationCode
              ? `${params.message}\n\nCódigo de verificación: ${params.verificationCode}`
              : params.message,
          }),
        });
        if (emailRes.ok) {
          deliveryMode = 'email';
        }
      } catch {
        // Fallback safely to built-in preview notification when external email transport is unavailable
        deliveryMode = 'preview';
      }
    }

    const record: SecurityEmailNotification = {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      toEmail: cleanEmail,
      subject: params.subject,
      message: params.message,
      verificationCode: deliveryMode === 'preview' ? params.verificationCode : undefined,
      deliveryMode,
      sentAt,
    };

    db.securityNotifications.unshift(record);
    if (db.securityNotifications.length > 100) {
      db.securityNotifications = db.securityNotifications.slice(0, 100);
    }
    saveDatabase(db);
    return record;
  }

  function readSafeReceiptEmailAttachment(
    receiptUrl?: string,
    receiptName?: string
  ): { filename: string; content: string } | null {
    const cleanUrl = String(receiptUrl || '').trim();
    if (!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(cleanUrl)) return null;
    const rawFileName = cleanUrl.slice('/uploads/'.length);
    if (!rawFileName || rawFileName.includes('..') || rawFileName.includes('/') || rawFileName.includes('\\')) {
      return null;
    }

    const candidates = [UPLOADS_DIR, LEGACY_UPLOADS_DIR];
    for (const baseDir of candidates) {
      const resolved = path.resolve(baseDir, rawFileName);
      if (!resolved.startsWith(baseDir + path.sep)) continue;
      try {
        const stat = fs.statSync(resolved);
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_IMAGE_SIZE_BYTES) continue;
        const buf = fs.readFileSync(resolved);
        const safeDisplayName =
          String(receiptName || rawFileName)
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .slice(0, 80) || rawFileName;
        const ext = path.extname(rawFileName);
        const finalFilename =
          ext && !safeDisplayName.toLowerCase().endsWith(ext.toLowerCase())
            ? `${safeDisplayName}${ext}`
            : safeDisplayName;
        return {
          filename: finalFilename,
          content: buf.toString('base64'),
        };
      } catch {
        continue;
      }
    }
    return null;
  }

  async function sendReservationEmailNotification(params: {
    reservation: Reservation;
    type:
      | 'reservation_received'
      | 'payment_verified'
      | 'payment_not_found_cancelled'
      | 'abono_8day_reminder';
    expedition?: Expedition | null;
    latestEntry?: ReservationPaymentEntry | null;
    reason?: string;
  }): Promise<ReservationEmailRecord> {
    const { reservation, type, latestEntry, reason } = params;
    const { allEmails: recipients } = collectReservationNotificationRecipients(reservation);
    const primaryEmail = String(reservation.email || '').trim().toLowerCase();
    const resolvedExpedition =
      params.expedition ||
      db.expeditions.find((e) => e.id === reservation.expeditionId) ||
      null;

    const receiptAttachment =
      type === 'reservation_received'
        ? readSafeReceiptEmailAttachment(reservation.paymentReceiptUrl, reservation.paymentReceiptName)
        : null;

    const built =
      type === 'reservation_received'
        ? buildReservationReceivedEmail({
            reservation,
            expedition: resolvedExpedition,
            brandName: db.siteConfig.brandName,
            hasAttachedReceipt: Boolean(receiptAttachment),
          })
        : type === 'payment_verified'
        ? buildPaymentVerifiedEmail({
            reservation,
            expedition: resolvedExpedition,
            latestEntry,
            brandName: db.siteConfig.brandName,
            siteConfig: db.siteConfig,
          })
        : type === 'payment_not_found_cancelled'
        ? buildPaymentNotFoundEmail({
            reservation,
            reason,
            latestEntry,
            brandName: db.siteConfig.brandName,
          })
        : buildAbono8DayReminderEmail({
            reservation,
            brandName: db.siteConfig.brandName,
          });

    let deliveryMode: 'email' | 'preview' = 'preview';
    const resendKey = getEffectiveResendApiKey();
    if (resendKey && recipients.length > 0) {
      try {
        const fromAddress = (process.env.MAIL_FROM || 'Nariño Tribu <onboarding@resend.dev>').trim();
        const emailPayload: Record<string, unknown> = {
          from: fromAddress,
          to: recipients,
          subject: built.subject,
          html: built.html,
          text: built.text,
        };
        if (receiptAttachment) {
          emailPayload.attachments = [receiptAttachment];
        }
        const emailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(emailPayload),
          signal: AbortSignal.timeout(8000),
        });
        if (emailRes.ok) {
          deliveryMode = 'email';
        }
      } catch {
        deliveryMode = 'preview';
      }
    }

    const record: ReservationEmailRecord = {
      id: `rmail-${crypto.randomUUID().slice(0, 8)}`,
      type,
      toEmail: recipients.join(', ') || primaryEmail,
      toEmails: recipients,
      subject: built.subject,
      previewText: built.previewText,
      deliveryMode,
      sentAt: new Date().toISOString(),
    };

    const existing = Array.isArray(reservation.emailNotifications)
      ? reservation.emailNotifications
      : [];
    reservation.emailNotifications = [record, ...existing].slice(0, 20);
    saveDatabase(db);
    return record;
  }

  async function sendOrderInvoiceEmailNotification(order: Order): Promise<ReservationEmailRecord> {
    const recipient = String(order.email || '').trim().toLowerCase();
    const built = buildOrderPaymentVerifiedEmail({
      order,
      brandName: db.siteConfig.brandName,
      siteConfig: db.siteConfig,
    });

    let deliveryMode: 'email' | 'preview' = 'preview';
    const resendKey = getEffectiveResendApiKey();
    if (resendKey && recipient) {
      try {
        const fromAddress = (process.env.MAIL_FROM || 'Nariño Tribu <onboarding@resend.dev>').trim();
        const emailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [recipient],
            subject: built.subject,
            html: built.html,
            text: built.text,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (emailRes.ok) {
          deliveryMode = 'email';
        }
      } catch {
        deliveryMode = 'preview';
      }
    }

    return {
      id: `omail-${crypto.randomUUID().slice(0, 8)}`,
      type: 'payment_verified',
      toEmail: recipient,
      toEmails: recipient ? [recipient] : [],
      subject: built.subject,
      previewText: built.previewText,
      deliveryMode,
      sentAt: new Date().toISOString(),
    };
  }

  async function processDueAbonoReminders(): Promise<number> {
    let sentCount = 0;
    const todayISO = getTodayISO();
    for (const r of db.reservations) {
      if (r.status === 'Cancelada' || r.abonoReminderSentAt) continue;
      const summary = computeReservationPaymentSummary(r, todayISO);
      if (
        summary.hasAbono &&
        summary.daysUntilEvent !== null &&
        summary.daysUntilEvent <= 8 &&
        summary.daysUntilEvent >= 0
      ) {
        try {
          const rec = await sendReservationEmailNotification({
            reservation: r,
            type: 'abono_8day_reminder',
          });
          r.abonoReminderSentAt = rec.sentAt;
          r.abonoReminderDeliveryMode = rec.deliveryMode;
          sentCount += 1;
        } catch {
          // Non-fatal; next interval will retry
        }
      }
    }
    if (sentCount > 0) {
      saveDatabase(db);
    }
    return sentCount;
  }

  function getCallerSecurityNotifications(email: string): SecurityEmailNotification[] {
    const clean = email.trim().toLowerCase();
    return db.securityNotifications
      .filter((n) => n.toEmail.toLowerCase() === clean)
      .slice(0, 10);
  }

  function buildAdminOverview(session?: AdminSessionInfo) {
    syncLegacyAdminEmails(db);
    const effectiveRole: AdminRole = session?.adminRole || 'principal';
    const perms = getAdminPermissions(effectiveRole);
    const callerEmail = (session?.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const callerAccount =
      session?.adminAccount || findActiveAdminAccount(db, callerEmail);
    const matchingUser = db.users.find((u) => u.email.toLowerCase() === callerEmail);
    const hasOwnPassword = Boolean(
      callerAccount?.passwordHash ||
        (effectiveRole === 'principal' && db.adminAuth) ||
        (matchingUser && matchingUser.passwordHash && !matchingUser.googleUid)
    );

    const publicAccounts = db.adminAccounts.map((a) => toPublicAdminAccount(a, db));

    const sortedStaffInvitations = perms.canManageStaff
      ? [...db.staffInvitations].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
      : [];
    const visibleBlockedDocuments =
      perms.canManageStaff || perms.isSubPrincipal ? [...db.blockedDocuments] : [];
    const newRegistrationsCount =
      perms.canViewPayments ? countNewUsersSinceLastSeen(db) : 0;

    return {
      users: perms.canViewPayments
        ? db.users.map((u) => toPublicUser(u, findActiveAdminAccount(db, u.email)))
        : [],
      reservations: db.reservations,
      orders: perms.canViewPayments ? db.orders : [],
      inquiries: perms.canViewSupport ? db.inquiries.map(toPublicInquiry) : [],
      reviews: perms.canViewBrand ? db.reviews : [],
      mediaLibrary: perms.canUploadMedia ? db.mediaLibrary : [],
      usersCount: perms.canViewPayments ? db.users.length : 0,
      siteConfig: db.siteConfig,
      adminEmails: perms.canManageStaff || perms.isSubPrincipal ? db.adminEmails : [],
      adminAccounts: perms.canManageStaff || perms.isSubPrincipal ? publicAccounts : [],
      primaryAdminEmail: INITIAL_ADMIN_EMAIL,
      currentAdminRole: effectiveRole,
      currentAdminEmail: callerEmail,
      linkedGuideId: callerAccount?.linkedGuideId ?? null,
      permissions: perms,
      hasLocalPassword: Boolean(db.adminAuth),
      hasOwnPassword,
      securityNotifications: getCallerSecurityNotifications(callerEmail),
      staffAccessRequests: [],
      pendingStaffRequestsCount: 0,
      staffInvitations: sortedStaffInvitations,
      blockedDocuments: visibleBlockedDocuments,
      newRegistrationsCount,
      lastSeenNewUsersAt: db.lastSeenNewUsersAt,
      analyticsBuckets: perms.canViewAnalytics ? db.analyticsBuckets : [],
      eventWhatsappDispatches: perms.canModifyDatabase ? db.eventWhatsappDispatches || {} : {},
      guestConsents: perms.canViewPayments ? db.guestConsents || [] : [],
      deletedRecordIds: normalizeDeletedRecordIds(db.deletedRecordIds),
    };
  }

  function requireAdmin(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const session = getSession(req);
    if (!session.isAdmin || !session.adminRole) {
      res.status(403).json({ message: 'Acceso restringido al equipo autorizado de Nariño Tribu.' });
      return;
    }
    next();
  }

  function requireEditorOrLeader(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const session = getSession(req);
    if (
      !session.isAdmin ||
      !session.adminRole ||
      session.adminRole === 'guia' ||
      session.adminRole === 'editor'
    ) {
      res.status(403).json({
        message:
          'Esta sección está restringida; las cuentas de Líder de Expedición solo acceden a Escáner QR, Base de datos (solo lectura/Excel) y su perfil.',
      });
      return;
    }
    next();
  }

  function requireLeader(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const session = getSession(req);
    if (!session.isAdmin || (session.adminRole !== 'principal' && session.adminRole !== 'sub_principal')) {
      res.status(403).json({
        message: 'Esta sección o acción está restringida al Administrador Principal o Sub-Principal.',
      });
      return;
    }
    next();
  }

  function requirePrincipal(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const session = getSession(req);
    if (!session.isAdmin || session.adminRole !== 'principal') {
      res.status(403).json({
        message: 'Solo el Administrador Principal puede activar, desactivar o modificar perfiles del equipo.',
      });
      return;
    }
    next();
  }

  // Railway & uptime health check endpoint
  app.get('/api/health', async (_req, res) => {
    const pgStats = await getPostgresStorageStats();
    res.json({
      ok: true,
      mode: 'node',
      storage: pgStats.connected ? 'postgres' : process.env.DATA_DIR ? 'volume' : 'disk',
      postgres: pgStats,
      usersCount: db.users.length,
      expeditionsCount: db.expeditions.length,
      reservationsCount: db.reservations.length,
      timestamp: new Date().toISOString(),
    });
  });

  // Safely serve uploaded images & short videos from confined UPLOADS_DIR (with legacy + PostgreSQL fallback)
  app.get('/uploads/:filename', async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).send('Invalid filename');
    }
    const candidateDirs = Array.from(new Set([UPLOADS_DIR, PUBLIC_UPLOADS_DIR, LEGACY_UPLOADS_DIR]));
    let fileToServe: string | null = null;
    for (const dir of candidateDirs) {
      const resolved = path.resolve(dir, filename);
      if (resolved.startsWith(dir + path.sep) && fs.existsSync(resolved)) {
        fileToServe = resolved;
        break;
      }
    }
    if (!fileToServe && isPostgresReady()) {
      const fromPg = await loadMediaFromPostgres(filename);
      if (fromPg) {
        try {
          if (!fs.existsSync(UPLOADS_DIR)) {
            fs.mkdirSync(UPLOADS_DIR, { recursive: true });
          }
          const cachePath = path.resolve(UPLOADS_DIR, filename);
          if (cachePath.startsWith(UPLOADS_DIR + path.sep)) {
            fs.writeFileSync(cachePath, fromPg.bytes);
          }
        } catch {
          // Non-fatal disk cache failure; still send from memory
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('Content-Type', fromPg.mimeType);
        return res.send(fromPg.bytes);
      }
    }
    if (!fileToServe) {
      return res.status(404).send('Not found');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(fileToServe);
  });

  // Bootstrap endpoint with full catalog, siteConfig, reviews & current user session
  app.get('/api/bootstrap', (req, res) => {
    db.expeditions.forEach((exp) => syncExpeditionSummaryFromDepartures(exp));
    const session = getSession(req);
    const { user, adminAccount } = session;
    const userReservations = user
      ? db.reservations.filter(
          (r) =>
            r.userId === user.id ||
            r.email.toLowerCase() === user.email.toLowerCase() ||
            (r.bookedByEmail && r.bookedByEmail.toLowerCase() === user.email.toLowerCase())
        )
      : [];
    const userOrders = user
      ? db.orders.filter(
          (o) => o.userId === user.id || o.email.toLowerCase() === user.email.toLowerCase()
        )
      : [];

    const visibleBootstrapReviews =
      user?.role === 'admin'
        ? db.reviews
        : db.reviews.filter((r) => r.featured || (user?.id && r.authorUserId === user.id));

    res.json({
      user: user ? toPublicUser(user, adminAccount) : null,
      expeditions: db.expeditions,
      products: db.products,
      guides: db.guides,
      posts: db.posts,
      reviews: visibleBootstrapReviews,
      siteConfig: db.siteConfig,
      userReservations,
      userOrders,
      adminNeedsSetup: !getEffectiveEnvPasscode() && !db.adminAuth,
      billingCounters: db.billingCounters || { purchaseCount: 0, invoiceCount: 0 },
      contentUpdatedAt: db.contentUpdatedAt || {},
    });
  });

  // Shared Firebase ID token verifier for Google Sign-In and cloud profile hydration
  async function verifyFirebaseIdToken(idToken: string): Promise<
    | { ok: true; fbUser: { localId: string; email: string; emailVerified: boolean; displayName: string } }
    | { ok: false; status: number; message: string }
  > {
    if (typeof idToken !== 'string' || idToken.trim().length < 20) {
      return { ok: false, status: 400, message: 'Token de Google inválido.' };
    }
    const apiKey = loadFirebaseApiKey();
    if (!apiKey) {
      return {
        ok: false,
        status: 503,
        message: 'Firebase Auth no está configurado en el servidor.',
      };
    }

    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookupRes.ok) {
      const errPayload = (await lookupRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const fbCode = errPayload?.error?.message || '';
      const detail =
        fbCode === 'INVALID_ID_TOKEN' || fbCode === 'TOKEN_EXPIRED'
          ? 'Tu sesión de Google expiró. Vuelve a pulsar Continuar con Google.'
          : 'No fue posible verificar la sesión de Google. Inténtalo nuevamente.';
      return { ok: false, status: 401, message: detail };
    }

    const payload = (await lookupRes.json()) as {
      users?: {
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }[];
    };
    const fbUser = payload.users?.[0];
    if (!fbUser?.email || !fbUser.localId) {
      return {
        ok: false,
        status: 401,
        message: 'La cuenta de Google no devolvió un correo válido.',
      };
    }
    return {
      ok: true,
      fbUser: {
        localId: fbUser.localId,
        email: fbUser.email,
        emailVerified: fbUser.emailVerified === true,
        displayName: fbUser.displayName || '',
      },
    };
  }

  // Google Sign-In verification via Firebase Identity Toolkit
  app.post('/api/auth/google', async (req, res) => {
    const { idToken = '', cloudProfile = null } = req.body ?? {};
    try {
      const verified = await verifyFirebaseIdToken(String(idToken || ''));
      if (!verified.ok) {
        return res.status(verified.status).json({ message: verified.message });
      }
      const { fbUser } = verified;

      const normalizedEmail = fbUser.email.trim().toLowerCase();
      const activeAdminAcct = fbUser.emailVerified
        ? findActiveAdminAccount(db, normalizedEmail)
        : null;
      const isAllowedAdmin = Boolean(activeAdminAcct);

      let storedIdx = db.users.findIndex(
        (u) => u.googleUid === fbUser.localId || u.email.toLowerCase() === normalizedEmail
      );
      const isNewRegistration = storedIdx === -1;

      const existingDoc = storedIdx >= 0 ? db.users[storedIdx].documentId : undefined;
      const incomingCloudDoc =
        cloudProfile && typeof cloudProfile === 'object'
          ? (cloudProfile as Partial<MemberUser>).documentId
          : undefined;
      if (
        normalizedEmail !== INITIAL_ADMIN_EMAIL &&
        (findBlockedDocumentEntry(db, existingDoc) ||
          findBlockedDocumentEntry(db, incomingCloudDoc))
      ) {
        clearSessionCookie(req, res);
        return res.status(403).json({
          message:
            'Tu ingreso a Nariño Tribu fue bloqueado por el administrador mediante tu número de cédula.',
        });
      }

      if (storedIdx === -1) {
        const randCreds = hashPassword(crypto.randomBytes(24).toString('hex'));
        const newStored: StoredUser = {
          id: `user-${crypto.randomUUID().slice(0, 8)}`,
          googleUid: fbUser.localId,
          firebaseUid: fbUser.localId,
          fullName: (fbUser.displayName || normalizedEmail.split('@')[0]).trim(),
          email: normalizedEmail,
          city: 'Pasto, Nariño',
          joinedAt: new Date().toISOString(),
          role: isAllowedAdmin ? 'admin' : 'member',
          passwordHash: randCreds.hash,
          passwordSalt: randCreds.salt,
        };
        db.users.push(newStored);
        storedIdx = db.users.length - 1;
      } else {
        db.users[storedIdx].googleUid = fbUser.localId;
        db.users[storedIdx].firebaseUid = fbUser.localId;
        db.users[storedIdx].role = isAllowedAdmin ? 'admin' : 'member';
      }

      if (cloudProfile && typeof cloudProfile === 'object') {
        const incomingProfile = cloudProfile as Partial<MemberUser>;
        const cloudEmail = String(incomingProfile.email || '').trim().toLowerCase();
        if (!cloudEmail || cloudEmail === normalizedEmail) {
          db.users[storedIdx] = mergeUserProfilesPreservingConsent(db.users[storedIdx], {
            ...incomingProfile,
            email: normalizedEmail,
            firebaseUid: fbUser.localId,
          });
        }
      }

      const stored = db.users[storedIdx];
      saveDatabase(db);
      if (isNewRegistration) {
        void notifyPrincipalsNewUserRegistration(stored);
      }
      const sessionToken = setSessionCookie(req, res, stored.id, stored.role);

      const userReservations = db.reservations.filter(
        (r) => r.userId === stored.id || r.email.toLowerCase() === normalizedEmail
      );
      const userOrders = db.orders.filter(
        (o) => o.userId === stored.id || o.email.toLowerCase() === normalizedEmail
      );

      const welcomeFirstTripDiscountPercent =
        isNewRegistration && isUserEligibleForFirstTripDiscount(stored, db.reservations)
          ? normalizeFirstTripDiscountPercent(db.siteConfig.firstTripDiscountPercent)
          : 0;

      return res.json({
        user: toPublicUser(stored, activeAdminAcct),
        sessionToken,
        userReservations,
        userOrders,
        isNewRegistration,
        welcomeFirstTripDiscountPercent,
        adminOverview: activeAdminAcct
          ? buildAdminOverview({
              user: stored,
              isAdmin: true,
              adminRole: activeAdminAcct.role,
              adminAccount: activeAdminAcct,
            })
          : undefined,
      });
    } catch {
      return res
        .status(502)
        .json({ message: 'No se pudo conectar con Google para validar tu cuenta. Intenta de nuevo.' });
    }
  });

  // Restore user's completed consent & signature from Firestore /users/{uid} when local container disk reset
  app.post('/api/auth/hydrate-profile-from-cloud', async (req, res) => {
    const { idToken = '', profile = null } = req.body ?? {};
    if (!profile || typeof profile !== 'object') {
      return res.status(400).json({ message: 'Perfil de nube inválido.' });
    }
    try {
      const verified = await verifyFirebaseIdToken(String(idToken || ''));
      if (!verified.ok) {
        return res.status(verified.status).json({ message: verified.message });
      }
      const { fbUser } = verified;
      const normalizedEmail = fbUser.email.trim().toLowerCase();
      const activeAdminAcct = fbUser.emailVerified
        ? findActiveAdminAccount(db, normalizedEmail)
        : null;

      let storedIdx = db.users.findIndex(
        (u) => u.googleUid === fbUser.localId || u.email.toLowerCase() === normalizedEmail
      );
      if (storedIdx === -1) {
        const randCreds = hashPassword(crypto.randomBytes(24).toString('hex'));
        db.users.push({
          id: `user-${crypto.randomUUID().slice(0, 8)}`,
          googleUid: fbUser.localId,
          firebaseUid: fbUser.localId,
          fullName: (fbUser.displayName || normalizedEmail.split('@')[0]).trim(),
          email: normalizedEmail,
          city: 'Pasto, Nariño',
          joinedAt: new Date().toISOString(),
          role: activeAdminAcct ? 'admin' : 'member',
          passwordHash: randCreds.hash,
          passwordSalt: randCreds.salt,
        });
        storedIdx = db.users.length - 1;
      }

      const incomingProfile = profile as Partial<MemberUser>;
      const merged = mergeUserProfilesPreservingConsent(db.users[storedIdx], {
        ...incomingProfile,
        email: normalizedEmail,
        firebaseUid: fbUser.localId,
        consentSignatureDataUrl: sanitizeConsentSignatureDataUrl(
          incomingProfile.consentSignatureDataUrl
        ) || undefined,
      });
      merged.googleUid = fbUser.localId;
      merged.firebaseUid = fbUser.localId;
      merged.role = activeAdminAcct ? 'admin' : db.users[storedIdx].role;
      db.users[storedIdx] = merged;

      saveDatabase(db);
      return res.json({ user: toPublicUser(merged, activeAdminAcct) });
    } catch {
      return res.status(502).json({ message: 'No se pudo hidratar el perfil desde la nube.' });
    }
  });

  // Email/password Auth routes
  app.post('/api/auth/register', (req, res) => {
    const { fullName = '', email = '', password = '', confirmPassword = '', city = 'Pasto, Nariño' } =
      req.body ?? {};
    const errors = validateAuthInput('register', { fullName, email, password, confirmPassword });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Revisa los campos del formulario.', errors });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      return res.status(409).json({
        message: 'Ya existe una cuenta registrada con ese correo.',
        errors: { email: 'Este correo ya está registrado. Intenta iniciar sesión.' },
      });
    }

    const { hash, salt } = hashPassword(String(password));
    const newUser: StoredUser = {
      id: `user-${crypto.randomUUID().slice(0, 8)}`,
      fullName: String(fullName).trim(),
      email: normalizedEmail,
      city: String(city || 'Pasto, Nariño').trim(),
      joinedAt: new Date().toISOString(),
      role: 'member',
      passwordHash: hash,
      passwordSalt: salt,
    };

    db.users.push(newUser);
    saveDatabase(db);
    void notifyPrincipalsNewUserRegistration(newUser);
    const sessionToken = setSessionCookie(req, res, newUser.id, newUser.role);

    const userReservations = db.reservations.filter(
      (r) => r.email.toLowerCase() === normalizedEmail
    );
    const userOrders = db.orders.filter((o) => o.email.toLowerCase() === normalizedEmail);

    const welcomeFirstTripDiscountPercent = isUserEligibleForFirstTripDiscount(
      newUser,
      db.reservations
    )
      ? normalizeFirstTripDiscountPercent(db.siteConfig.firstTripDiscountPercent)
      : 0;

    return res.status(201).json({
      user: toPublicUser(newUser),
      sessionToken,
      userReservations,
      userOrders,
      isNewRegistration: true,
      welcomeFirstTripDiscountPercent,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email = '', password = '' } = req.body ?? {};
    const errors = validateAuthInput('login', { email, password });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Credenciales incompletas.', errors });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!user || !verifyPassword(String(password), user.passwordSalt, user.passwordHash)) {
      return res.status(401).json({
        message: 'Correo o contraseña incorrectos.',
        errors: { password: 'Verifica tu correo y contraseña.' },
      });
    }

    if (
      normalizedEmail !== INITIAL_ADMIN_EMAIL &&
      findBlockedDocumentEntry(db, user.documentId)
    ) {
      clearSessionCookie(req, res);
      return res.status(403).json({
        message:
          'Tu ingreso a Nariño Tribu fue bloqueado por el administrador mediante tu número de cédula.',
      });
    }

    const activeAdmin = findActiveAdminAccount(db, normalizedEmail);
    user.role = activeAdmin ? 'admin' : 'member';
    const sessionToken = setSessionCookie(req, res, user.id, user.role);
    const userReservations = db.reservations.filter(
      (r) => r.userId === user.id || r.email.toLowerCase() === normalizedEmail
    );
    const userOrders = db.orders.filter(
      (o) => o.userId === user.id || o.email.toLowerCase() === normalizedEmail
    );

    return res.json({
      user: toPublicUser(user, activeAdmin),
      sessionToken,
      userReservations,
      userOrders,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  // Complete or update member registration profile + signed Informed Consent (authenticated)
  app.post('/api/auth/complete-profile', (req, res) => {
    const { user: sessionUser, adminAccount } = getSession(req);
    if (!sessionUser) {
      return res.status(401).json({
        message: 'Debes iniciar sesión para completar tu registro y consentimiento informado.',
      });
    }

    const b = req.body ?? {};
    const { errors, normalized } = validateMemberProfileInput({
      fullName: String(b.fullName ?? sessionUser.fullName ?? ''),
      documentType: String(b.documentType ?? 'C.C.'),
      documentId: String(b.documentId ?? ''),
      documentIssuePlace: String(b.documentIssuePlace ?? ''),
      birthDate: String(b.birthDate ?? ''),
      age: b.age,
      gender: String(b.gender ?? ''),
      city: String(b.city ?? sessionUser.city ?? ''),
      email: String(sessionUser.email || b.email || ''),
      phone: String(b.phone ?? ''),
      eps: String(b.eps ?? ''),
      bloodType: String(b.bloodType ?? ''),
      medicalConditions: String(b.medicalConditions ?? ''),
      emergencyContactName: String(b.emergencyContactName ?? ''),
      emergencyPhone: String(b.emergencyPhone ?? ''),
      nationality: String(b.nationality ?? 'Colombiana'),
      consentSignatureDataUrl: String(b.consentSignatureDataUrl ?? ''),
      consentAccepted: b.consentAccepted === true,
    });

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        message: 'Completa todos tus datos obligatorios, dibuja tu firma y acepta el consentimiento informado.',
        errors,
      });
    }

    let targetUser = sessionUser;
    if (
      targetUser.id === 'admin-panel-root' ||
      targetUser.id.startsWith('staff:') ||
      !db.users.some((u) => u.id === targetUser.id)
    ) {
      const cleanEmail = String(targetUser.email || '').trim().toLowerCase();
      let existingUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (!existingUser) {
        existingUser = {
          ...targetUser,
          id: `user-${crypto.randomUUID().slice(0, 8)}`,
          passwordHash: '',
          passwordSalt: '',
        };
        db.users.push(existingUser);
      }
      targetUser = existingUser;
    }

    const publicUsersForDup = db.users.map((u) => toPublicUser(u));
    const existingDocOwner = findDuplicateProfileDocumentOwner(
      normalized.documentId,
      publicUsersForDup,
      targetUser.id
    );
    if (existingDocOwner) {
      return res.status(409).json({
        message:
          'Este número de documento ya está registrado en otro perfil de Nariño Tribu. Cada perfil debe tener un documento único.',
        errors: {
          documentId: 'Este número de documento ya está registrado en otro perfil.',
        },
      });
    }

    if (
      targetUser.email.toLowerCase() !== INITIAL_ADMIN_EMAIL &&
      findBlockedDocumentEntry(db, normalized.documentId)
    ) {
      clearSessionCookie(req, res);
      return res.status(403).json({
        message:
          'Este número de cédula está bloqueado por el administrador. No tienes permiso para ingresar a Nariño Tribu.',
        errors: {
          documentId: 'Este número de documento se encuentra bloqueado.',
        },
      });
    }

    const nowIso = new Date().toISOString();
    const docKey = normalizeDocumentIdKey(normalized.documentId);
    const matchingUnclaimedGuest = db.guestConsents.find(
      (g) => !g.claimedByUserId && (normalizeDocumentIdKey(g.documentId) === docKey || g.documentKey === docKey)
    );

    const previousUserSnapshot: Partial<MemberUser> = {
      fullName: targetUser.fullName,
      documentType: targetUser.documentType,
      documentId: targetUser.documentId,
      documentIssuePlace: targetUser.documentIssuePlace,
      birthDate: targetUser.birthDate,
      age: targetUser.age,
      gender: targetUser.gender,
      city: targetUser.city,
      email: targetUser.email,
      phone: targetUser.phone,
      eps: targetUser.eps,
      bloodType: targetUser.bloodType,
      medicalConditions: targetUser.medicalConditions,
      emergencyContactName: targetUser.emergencyContactName,
      emergencyPhone: targetUser.emergencyPhone,
      nationality: targetUser.nationality,
      consentAcceptedAt: targetUser.consentAcceptedAt,
      consentSignatureDataUrl: targetUser.consentSignatureDataUrl,
    };

    const nextConsentVersions: ConsentVersion[] = appendConsentVersionHistory({
      existingVersions: targetUser.consentVersions,
      previousUserSnapshot,
      claimedGuestVersions: matchingUnclaimedGuest ? matchingUnclaimedGuest.versions : [],
      newProfile: normalized,
      email: targetUser.email,
      signedAt: nowIso,
      source: 'account_profile',
      makeId: (v) => `cv-v${v}-${crypto.randomUUID().slice(0, 8)}`,
    });

    targetUser.fullName = normalized.fullName;
    targetUser.documentType = normalized.documentType;
    targetUser.documentId = normalized.documentId;
    targetUser.documentIssuePlace = normalized.documentIssuePlace;
    targetUser.birthDate = normalized.birthDate;
    targetUser.age = normalized.age;
    targetUser.gender = normalized.gender;
    targetUser.city = normalized.city;
    targetUser.phone = normalized.phone;
    targetUser.eps = normalized.eps;
    targetUser.bloodType = normalized.bloodType;
    targetUser.medicalConditions = normalized.medicalConditions;
    targetUser.emergencyContactName = normalized.emergencyContactName;
    targetUser.emergencyPhone = normalized.emergencyPhone;
    targetUser.nationality = normalized.nationality;
    targetUser.consentSignatureDataUrl = normalized.consentSignatureDataUrl;
    targetUser.profileCompleted = true;
    targetUser.consentAcceptedAt = nowIso;
    targetUser.consentVersions = nextConsentVersions;

    if (matchingUnclaimedGuest) {
      matchingUnclaimedGuest.claimedByUserId = targetUser.id;
      matchingUnclaimedGuest.claimedAt = nowIso;
    }

    saveDatabase(db);
    return res.json({
      user: toPublicUser(targetUser, adminAccount),
      claimedFromGuestRegistry: Boolean(matchingUnclaimedGuest),
    });
  });

  // Authenticated returning-traveler lookup by document ID (auto-fill & event duplicate check)
  app.get('/api/travelers/lookup', (req, res) => {
    const { user: sessionUser } = getSession(req);
    if (!sessionUser) {
      return res.status(401).json({
        message: 'Debes iniciar sesión para consultar datos previos por documento.',
      });
    }

    const rawDoc = String(req.query.documentId || '').trim();
    const lookupMode = String(req.query.mode || '').trim().toLowerCase();
    if (rawDoc.length < 5 || rawDoc.length > 40) {
      return res.json({
        found: false,
        profile: null,
        alreadyRegisteredInEvent: false,
        ownedByOtherAccount: false,
      });
    }

    const expeditionId = String(req.query.expeditionId || '').trim();
    const departureId = String(req.query.departureId || '').trim();
    const departureDateISO = String(req.query.departureDateISO || '').trim();
    let alreadyRegisteredInEvent = false;
    let existingReservationCode: string | undefined;

    if (expeditionId) {
      const targetExp = db.expeditions.find((e) => e.id === expeditionId);
      if (targetExp) {
        syncExpeditionSummaryFromDepartures(targetExp);
        const deps = targetExp.departures || [];
        const targetDep = departureId
          ? deps.find((d) => d.id === departureId)
          : getPrimaryDeparture(targetExp);
        const dupMatches = findDuplicateTravelerDocumentsInDeparture(
          [{ documentId: rawDoc }],
          db.reservations,
          targetExp.id,
          targetDep?.id || departureId || undefined,
          targetDep?.dateISO || departureDateISO || undefined
        );
        if (dupMatches.length > 0) {
          alreadyRegisteredInEvent = true;
          existingReservationCode = dupMatches[0].existingReservationCode;
        }
      }
    }

    const publicUsers = db.users.map((u) => toPublicUser(u));
    const ownedByOtherAccount = Boolean(
      findDuplicateProfileDocumentOwner(rawDoc, publicUsers, sessionUser.id)
    );

    // During profile claiming on new account setup, never expose another user's private account profile
    if (lookupMode === 'claim' && ownedByOtherAccount) {
      return res.json({
        found: true,
        profile: null,
        alreadyRegisteredInEvent: false,
        ownedByOtherAccount: true,
      });
    }

    const profile = findTravelerProfileByDocumentId(
      rawDoc,
      publicUsers,
      db.reservations,
      db.guestConsents
    );
    if (!profile) {
      return res.json({
        found: false,
        profile: null,
        alreadyRegisteredInEvent,
        ownedByOtherAccount,
        ...(existingReservationCode ? { existingReservationCode } : {}),
      });
    }

    return res.json({
      found: true,
      profile,
      alreadyRegisteredInEvent,
      ownedByOtherAccount,
      ...(existingReservationCode ? { existingReservationCode } : {}),
    });
  });

  // Admin authentication & first-run claim flow
  app.get('/api/admin/status', (req, res) => {
    const session = getSession(req);
    const envPasscode = getEffectiveEnvPasscode();
    res.json({
      isAdmin: session.isAdmin,
      adminRole: session.adminRole,
      needsSetup: !envPasscode && !db.adminAuth,
      usesEnvPasscode: Boolean(envPasscode),
      hasLocalPassword: Boolean(db.adminAuth),
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    if (getEffectiveEnvPasscode()) {
      return res.status(403).json({
        message: 'La clave de administrador ya está configurada por variable de entorno.',
      });
    }
    if (db.adminAuth) {
      return res.status(409).json({
        message: 'El acceso de administrador ya fue configurado. Inicia sesión con tu clave.',
      });
    }

    const { password = '', confirmPassword = '' } = req.body ?? {};
    const pwd = String(password);
    if (pwd.length < 8) {
      return res.status(400).json({ message: 'La clave debe tener al menos 8 caracteres.' });
    }
    if (pwd !== String(confirmPassword)) {
      return res.status(400).json({ message: 'Las claves no coinciden.' });
    }

    const { hash, salt } = hashPassword(pwd);
    db.adminAuth = {
      passwordHash: hash,
      passwordSalt: salt,
      claimedAt: new Date().toISOString(),
    };
    const primaryAcct = findActiveAdminAccount(db, INITIAL_ADMIN_EMAIL);
    if (primaryAcct) {
      primaryAcct.passwordHash = hash;
      primaryAcct.passwordSalt = salt;
      primaryAcct.hasPassword = true;
    }
    saveDatabase(db);

    const sessionToken = setSessionCookie(req, res, 'admin-panel-root', 'admin');
    const primaryUser: StoredUser = {
      id: 'admin-panel-root',
      fullName: primaryAcct?.fullName || 'Administrador Principal',
      email: INITIAL_ADMIN_EMAIL,
      city: 'Pasto, Nariño',
      joinedAt: db.adminAuth.claimedAt,
      role: 'admin',
      adminRole: 'principal',
      linkedGuideId: primaryAcct?.linkedGuideId ?? null,
      passwordHash: '',
      passwordSalt: '',
    };
    return res.status(201).json({
      user: toPublicUser(primaryUser, primaryAcct),
      sessionToken,
      adminOverview: buildAdminOverview({
        user: primaryUser,
        isAdmin: true,
        adminRole: 'principal',
        adminAccount: primaryAcct,
      }),
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const { email = '', password = '' } = req.body ?? {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const pwd = String(password);
    const envPasscode = getEffectiveEnvPasscode();

    // Staff login by email + personal password (Sub-Principal or Editor / Colaborador)
    if (cleanEmail && cleanEmail !== INITIAL_ADMIN_EMAIL) {
      const acct = db.adminAccounts.find((a) => a.email.toLowerCase() === cleanEmail);
      if (!acct) {
        return res.status(401).json({ message: 'Correo o contraseña incorrectos.' });
      }
      if (!acct.active) {
        return res.status(403).json({
          message: 'Tu perfil está desactivado por el Administrador Principal.',
        });
      }
      const userRec = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
      let ok = false;
      if (acct.passwordHash && acct.passwordSalt && verifyPassword(pwd, acct.passwordSalt, acct.passwordHash)) {
        ok = true;
      } else if (
        userRec &&
        userRec.passwordHash &&
        userRec.passwordSalt &&
        verifyPassword(pwd, userRec.passwordSalt, userRec.passwordHash)
      ) {
        ok = true;
      }
      if (!ok) {
        return res.status(401).json({ message: 'Correo o contraseña incorrectos.' });
      }

      const sessionUid = userRec ? userRec.id : `staff:${acct.email}`;
      if (userRec) {
        userRec.role = 'admin';
      }
      const sessionToken = setSessionCookie(req, res, sessionUid, 'admin');
      const staffUser: StoredUser = userRec || {
        id: sessionUid,
        fullName: acct.fullName,
        email: acct.email,
        city: 'Pasto, Nariño',
        joinedAt: acct.addedAt,
        role: 'admin',
        adminRole: acct.role,
        linkedGuideId: acct.linkedGuideId ?? null,
        passwordHash: '',
        passwordSalt: '',
      };
      return res.json({
        user: toPublicUser(staffUser, acct),
        sessionToken,
        adminOverview: buildAdminOverview({
          user: staffUser,
          isAdmin: true,
          adminRole: acct.role,
          adminAccount: acct,
        }),
      });
    }

    // Principal Admin login (with or without explicit email)
    if (!envPasscode && !db.adminAuth) {
      return res.status(400).json({
        message: 'Primero configura tu clave de administrador en la pantalla de configuración inicial.',
      });
    }

    const primaryAcct = findActiveAdminAccount(db, INITIAL_ADMIN_EMAIL);
    const primaryUserRec = db.users.find((u) => u.email.toLowerCase() === INITIAL_ADMIN_EMAIL);
    let ok = false;
    if (db.adminAuth && verifyPassword(pwd, db.adminAuth.passwordSalt, db.adminAuth.passwordHash)) {
      ok = true;
    } else if (
      primaryAcct?.passwordHash &&
      primaryAcct.passwordSalt &&
      verifyPassword(pwd, primaryAcct.passwordSalt, primaryAcct.passwordHash)
    ) {
      ok = true;
    } else if (
      primaryUserRec &&
      primaryUserRec.passwordHash &&
      primaryUserRec.passwordSalt &&
      verifyPassword(pwd, primaryUserRec.passwordSalt, primaryUserRec.passwordHash)
    ) {
      ok = true;
    } else if (envPasscode && constantTimeStringEqual(pwd, envPasscode)) {
      ok = true;
    }

    if (!ok) {
      return res.status(401).json({ message: 'Clave de administrador incorrecta.' });
    }

    const sessionToken = setSessionCookie(
      req,
      res,
      primaryUserRec ? primaryUserRec.id : 'admin-panel-root',
      'admin'
    );
    if (primaryUserRec) {
      primaryUserRec.role = 'admin';
      primaryUserRec.adminRole = 'principal';
    }
    const rootUser: StoredUser = primaryUserRec || {
      id: 'admin-panel-root',
      fullName: primaryAcct?.fullName || 'Administrador Principal',
      email: INITIAL_ADMIN_EMAIL,
      city: 'Pasto, Nariño',
      joinedAt: db.adminAuth?.claimedAt || new Date().toISOString(),
      role: 'admin',
      adminRole: 'principal',
      linkedGuideId: primaryAcct?.linkedGuideId ?? null,
      passwordHash: '',
      passwordSalt: '',
    };
    return res.json({
      user: toPublicUser(rootUser, primaryAcct),
      sessionToken,
      adminOverview: buildAdminOverview({
        user: rootUser,
        isAdmin: true,
        adminRole: 'principal',
        adminAccount: primaryAcct,
      }),
    });
  });

  // Authenticated payment receipt upload for reservations (photo <= 5 MB or short video <= 15 MB)
  app.post('/api/reservations/upload-receipt', (req, res) => {
    const { user: sessionUser, isAdmin } = getSession(req);
    if (!sessionUser && !isAdmin) {
      return res.status(401).json({
        message: 'Debes iniciar sesión para subir tu comprobante de pago.',
      });
    }
    const clientKey = sessionUser ? `u:${sessionUser.id}` : `admin:${req.ip || 'unknown'}`;
    const now = Date.now();
    const recent = (communityUploadHits.get(clientKey) || []).filter(
      (ts) => now - ts < COMMUNITY_UPLOAD_WINDOW_MS
    );
    if (recent.length >= COMMUNITY_UPLOAD_MAX_PER_WINDOW) {
      return res.status(429).json({
        message: 'Has subido varios archivos recientemente. Espera unos minutos antes de subir más.',
      });
    }

    const result = processAndSaveMediaUpload(req.body);
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }
    if (result.asset.kind !== 'image' && result.asset.kind !== 'video') {
      return res.status(400).json({
        message: 'El comprobante debe ser una captura/imagen (JPG, PNG, WebP) o un video corto (MP4, WebM).',
      });
    }

    recent.push(now);
    communityUploadHits.set(clientKey, recent);
    return res.status(201).json({ asset: result.asset });
  });

  // Server-side payment receipt verification via Gemini Interactions API
  interface ReceiptExtractionRaw {
    isPaymentReceipt: boolean;
    amountCOP: number;
    amountRawText: string;
    destinationPhone: string;
    recipientName: string;
    referenceNumber: string;
    detectedPlatform: string;
    transactionDate: string;
    rejectionReason: string;
  }

  let cachedReceiptAiClient: GoogleGenAI | null = null;
  let cachedReceiptAiKey = '';
  const receiptExtractionCache = new Map<
    string,
    { extracted: ReceiptExtractionRaw; cachedAt: number }
  >();
  const RECEIPT_CACHE_MAX_ENTRIES = 200;
  const RECEIPT_CACHE_TTL_MS = 30 * 60 * 1000;
  const receiptModelRateLimitUntil = new Map<string, number>();
  const receiptInFlight = new Map<string, Promise<ReceiptExtractionRaw>>();

  const parseRetryCooldownMs = (err: unknown): number => {
    const msg = err instanceof Error ? err.message : String(err || '');
    const match = /retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i.exec(msg);
    if (match && (match[1] || match[2] || match[3])) {
      const h = Number(match[1] || 0);
      const m = Number(match[2] || 0);
      const s = Number(match[3] || 0);
      const total = (h * 3600 + m * 60 + s) * 1000;
      if (total > 0) return Math.min(total, 6 * 60 * 60 * 1000);
    }
    return 10 * 60 * 1000;
  };

  const isRateLimitError = (err: unknown): boolean => {
    const status = (err as { status?: number })?.status;
    if (status === 429) return true;
    const msg = err instanceof Error ? err.message : String(err || '');
    return /\b429\b|rate\s*limit|resource[_\s]*exhausted|quota/i.test(msg);
  };

  const getReceiptAiClient = (): GoogleGenAI | null => {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (!apiKey) return null;
    if (!cachedReceiptAiClient || cachedReceiptAiKey !== apiKey) {
      cachedReceiptAiClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      cachedReceiptAiKey = apiKey;
    }
    return cachedReceiptAiClient;
  };

  const extractReceiptMimeFromFilename = (filename: string): string => {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    return 'image/jpeg';
  };

  const readLocalReceiptImage = (
    receiptUrl: string
  ): { dataBase64: string; mimeType: string } | null => {
    const clean = String(receiptUrl || '').trim();
    const match = /^\/uploads\/([a-zA-Z0-9._-]+)$/.exec(clean);
    if (!match) return null;
    const filename = match[1];
    for (const dir of [UPLOADS_DIR, LEGACY_UPLOADS_DIR]) {
      const resolved = path.resolve(dir, filename);
      if (resolved.startsWith(dir + path.sep) && fs.existsSync(resolved)) {
        const stat = fs.statSync(resolved);
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_IMAGE_SIZE_BYTES) {
          return null;
        }
        const buf = fs.readFileSync(resolved);
        return {
          dataBase64: buf.toString('base64'),
          mimeType: extractReceiptMimeFromFilename(filename),
        };
      }
    }
    return null;
  };

  const inspectReceiptImageWithGemini = async (params: {
    dataBase64: string;
    mimeType: string;
    totalCOP: number;
    selectedChannel?: PaymentChannel;
  }): Promise<
    | { ok: true; validation: ReceiptValidationSummary; extracted: ReceiptExtractionRaw }
    | { ok: false; status: number; message: string }
  > => {
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const mimeType = String(params.mimeType || '').trim().toLowerCase();
    if (!allowedMimes.has(mimeType)) {
      return {
        ok: false,
        status: 400,
        message: 'Solo se pueden validar imágenes de comprobante en formato JPG, PNG o WebP.',
      };
    }

    const rawData = String(params.dataBase64 || '').trim();
    const cleanBase64 = rawData.includes(',') ? rawData.split(',')[1].trim() : rawData;
    if (!cleanBase64) {
      return {
        ok: false,
        status: 400,
        message: 'No se recibió la imagen del comprobante para validar.',
      };
    }

    const imageBuffer = Buffer.from(cleanBase64, 'base64');
    if (imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_SIZE_BYTES) {
      return {
        ok: false,
        status: 400,
        message: 'La imagen del comprobante está vacía o supera el límite permitido (5 MB).',
      };
    }

    const sha256 = crypto.createHash('sha256').update(imageBuffer).digest('hex');
    const cached = receiptExtractionCache.get(sha256);
    if (cached && Date.now() - cached.cachedAt < RECEIPT_CACHE_TTL_MS) {
      const validation = evaluateReceiptPaymentRule({
        isPaymentReceipt: cached.extracted.isPaymentReceipt,
        amountRaw: cached.extracted.amountCOP || cached.extracted.amountRawText,
        destinationPhone: cached.extracted.destinationPhone,
        recipientName: cached.extracted.recipientName,
        referenceNumber: cached.extracted.referenceNumber,
        detectedPlatform: cached.extracted.detectedPlatform,
        transactionDate: cached.extracted.transactionDate,
        totalCOP: params.totalCOP,
        selectedChannel: params.selectedChannel,
        rejectionReason: cached.extracted.rejectionReason,
        expectedPhone: EXPECTED_PAYMENT_PHONE,
      });
      return { ok: true, validation, extracted: cached.extracted };
    }

    const ai = getReceiptAiClient();
    if (!ai) {
      return {
        ok: false,
        status: 503,
        message:
          'El servicio automático de verificación de comprobantes no está disponible en este momento.',
      };
    }

    const prompt =
      'Comprobante exitoso de transferencia en Colombia (Nequi, DaviPlata, Bancolombia, Nu/Bre-B, BBVA/Llave u otro banco)? ' +
      'Si NO es comprobante real o dice fallida/pendiente/rechazada, ok=false con motivo breve en err. ' +
      'Extrae: val (entero COP sin centavos, ej 140000), tel (celular o llave destino solo dígitos, ej 3162270717), ' +
      'nom (quien recibe), plat (Llave, Nequi, Daviplata o banco), ' +
      'ref (PRIORIZA número de aprobación, comprobante No., referencia, referencia interna, número de comprobante, No. de autorización, ID de transacción o CUS; tal como aparece sin palabras extra). ' +
      'Responde SOLO un objeto JSON con claves: ok (boolean), val (integer), tel (string), nom (string), plat (string), ref (string), err (string).';

    const callModelWithTimeout = async (model: string, timeoutMs: number): Promise<string> => {
      const interaction = await ai.interactions.create(
        {
          model,
          store: false,
          input: [
            { type: 'image', mime_type: mimeType, data: cleanBase64 },
            { type: 'text', text: prompt },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
          },
        },
        {
          timeout_ms: timeoutMs,
          retries: { strategy: 'none' },
        }
      );
      return String(interaction.output_text || '').trim();
    };

    const parseExtractionJson = (rawText: string): ReceiptExtractionRaw => {
      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as Partial<{
        ok: boolean;
        val: number;
        tel: string;
        nom: string;
        plat: string;
        ref: string;
        err: string;
      }>;
      const numericVal = Number(parsed.val) || 0;
      return {
        isPaymentReceipt: Boolean(parsed.ok),
        amountCOP: numericVal,
        amountRawText: numericVal > 0 ? String(numericVal) : '',
        destinationPhone: String(parsed.tel || '').trim(),
        recipientName: String(parsed.nom || '').trim(),
        referenceNumber: String(parsed.ref || '').trim(),
        detectedPlatform: String(parsed.plat || '').trim(),
        transactionDate: '',
        rejectionReason: String(parsed.err || '').trim(),
      };
    };

    const isModelAvailable = (model: string): boolean => {
      const until = receiptModelRateLimitUntil.get(model) || 0;
      return Date.now() >= until;
    };

    const runExtraction = async (): Promise<ReceiptExtractionRaw> => {
      const attempts: Array<{ model: string; timeoutMs: number; delayMs?: number }> = [
        { model: 'gemini-3.5-flash-lite', timeoutMs: 14_000 },
        { model: 'gemini-3.5-flash-lite', timeoutMs: 18_000, delayMs: 300 },
        { model: 'gemini-helium', timeoutMs: 15_000 },
      ];

      let lastErr: unknown = null;
      let triedAny = false;

      for (const attempt of attempts) {
        if (!isModelAvailable(attempt.model)) continue;
        triedAny = true;
        if (attempt.delayMs) {
          await new Promise((r) => setTimeout(r, attempt.delayMs));
        }
        try {
          const rawText = await callModelWithTimeout(attempt.model, attempt.timeoutMs);
          if (!rawText) {
            throw new Error(`Empty response on ${attempt.model}`);
          }
          const extracted = parseExtractionJson(rawText);
          if (receiptExtractionCache.size >= RECEIPT_CACHE_MAX_ENTRIES) {
            const oldestKey = receiptExtractionCache.keys().next().value;
            if (oldestKey) receiptExtractionCache.delete(oldestKey);
          }
          receiptExtractionCache.set(sha256, { extracted, cachedAt: Date.now() });
          return extracted;
        } catch (err) {
          lastErr = err;
          if (isRateLimitError(err)) {
            receiptModelRateLimitUntil.set(
              attempt.model,
              Date.now() + parseRetryCooldownMs(err)
            );
          }
        }
      }

      if (!triedAny) {
        const rateErr = new Error('429 Rate limit exceeded on all receipt verification models.');
        (rateErr as { status?: number }).status = 429;
        throw rateErr;
      }
      throw lastErr || new Error('No se pudo leer la respuesta de verificación del comprobante.');
    };

    try {
      let inFlight = receiptInFlight.get(sha256);
      if (!inFlight) {
        inFlight = runExtraction().finally(() => {
          receiptInFlight.delete(sha256);
        });
        receiptInFlight.set(sha256, inFlight);
      }

      const extracted = await inFlight;

      const validation = evaluateReceiptPaymentRule({
        isPaymentReceipt: extracted.isPaymentReceipt,
        amountRaw: extracted.amountCOP || extracted.amountRawText,
        destinationPhone: extracted.destinationPhone,
        recipientName: extracted.recipientName,
        referenceNumber: extracted.referenceNumber,
        detectedPlatform: extracted.detectedPlatform,
        transactionDate: extracted.transactionDate,
        totalCOP: params.totalCOP,
        selectedChannel: params.selectedChannel,
        rejectionReason: extracted.rejectionReason,
        expectedPhone: EXPECTED_PAYMENT_PHONE,
      });

      return { ok: true, validation, extracted };
    } catch (err) {
      if (isRateLimitError(err)) {
        console.warn('Receipt verification rate-limited:', err instanceof Error ? err.message : err);
        return {
          ok: false,
          status: 429,
          message:
            'El servicio automático de verificación alcanzó temporalmente su límite de solicitudes. Espera un momento e intenta nuevamente.',
        };
      }
      console.error('Receipt verification error:', err instanceof Error ? err.message : err);
      return {
        ok: false,
        status: 502,
        message:
          'La verificación tardó más de lo normal. Por favor intenta subir nuevamente tu comprobante.',
      };
    }
  };

  app.post('/api/reservations/validate-receipt', async (req, res) => {
    const { user: sessionUser, isAdmin } = getSession(req);
    if (!sessionUser && !isAdmin) {
      return res.status(401).json({
        message: 'Debes iniciar sesión para validar tu comprobante de pago.',
      });
    }

    const clientKey = sessionUser ? `u:${sessionUser.id}:val` : `admin:${req.ip || 'unknown'}:val`;
    const now = Date.now();
    const recent = (communityUploadHits.get(clientKey) || []).filter(
      (ts) => now - ts < COMMUNITY_UPLOAD_WINDOW_MS
    );
    if (recent.length >= COMMUNITY_UPLOAD_MAX_PER_WINDOW * 2) {
      return res.status(429).json({
        message: 'Has validado varios comprobantes recientemente. Espera unos minutos.',
      });
    }
    recent.push(now);
    communityUploadHits.set(clientKey, recent);

    const {
      filename = '',
      mimeType = '',
      dataBase64 = '',
      verifyMimeType = '',
      verifyDataBase64 = '',
      totalCOP = 0,
      selectedChannel = '',
      saveOnValid = false,
    } = req.body ?? {};
    const channel = normalizePaymentChannel(selectedChannel);
    if (!channel) {
      return res.status(400).json({
        message: 'Selecciona primero si realizaste el pago por Nequi, Llave o Daviplata.',
      });
    }

    const aiMime = String(verifyMimeType || mimeType || '');
    const aiData = String(verifyDataBase64 || dataBase64 || '');
    const numericTotal = Math.max(0, Math.round(Number(totalCOP) || 0));
    const check = await inspectReceiptImageWithGemini({
      dataBase64: aiData,
      mimeType: aiMime,
      totalCOP: numericTotal,
      selectedChannel: channel,
    });

    if (!check.ok) {
      return res.status(check.status).json({ message: check.message });
    }

    // Global anti-reuse check across expediciones, guías, donaciones and tienda
    if (check.validation.ok && check.validation.referenceNumber) {
      const dupMatch = findDuplicateReceiptReference({
        referenceNumber: check.validation.referenceNumber,
        reservations: db.reservations,
        orders: db.orders,
        inquiries: db.inquiries,
      });
      if (dupMatch) {
        const dupMsg = formatDuplicateReceiptMessage(dupMatch);
        check.validation = {
          ...check.validation,
          ok: false,
          classification: 'invalid',
          referenceNumber: '',
          reasons: [dupMsg],
        };
      }
    }

    // Single round-trip optimization: save original receipt and cache extraction by saved file SHA-256
    let savedAsset: MediaAsset | undefined;
    if (saveOnValid && check.validation.ok && dataBase64 && mimeType) {
      const uploadRes = processAndSaveMediaUpload({ filename, mimeType, dataBase64 });
      if (!uploadRes.ok) {
        return res.status(uploadRes.status).json({ message: uploadRes.message });
      }
      if (uploadRes.asset.kind !== 'image') {
        return res.status(400).json({
          message: 'El comprobante debe ser una imagen JPG, PNG o WebP.',
        });
      }
      savedAsset = uploadRes.asset;
      const rawStore = String(dataBase64).trim();
      const cleanStoreB64 = rawStore.includes(',') ? rawStore.split(',')[1].trim() : rawStore;
      if (cleanStoreB64) {
        const storeSha = crypto
          .createHash('sha256')
          .update(Buffer.from(cleanStoreB64, 'base64'))
          .digest('hex');
        if (receiptExtractionCache.size >= RECEIPT_CACHE_MAX_ENTRIES) {
          const oldestKey = receiptExtractionCache.keys().next().value;
          if (oldestKey) receiptExtractionCache.delete(oldestKey);
        }
        receiptExtractionCache.set(storeSha, { extracted: check.extracted, cachedAt: Date.now() });
      }
    }

    return res.json({
      ok: check.validation.ok,
      validation: check.validation,
      ...(savedAsset ? { asset: savedAsset } : {}),
    });
  });

  app.post('/api/donations/validate-receipt', async (req, res) => {
    const { user: sessionUser } = getSession(req);
    const clientKey = sessionUser
      ? `u:${sessionUser.id}:don-val`
      : `ip:${req.ip || 'unknown'}:don-val`;
    const now = Date.now();
    const recent = (communityUploadHits.get(clientKey) || []).filter(
      (ts) => now - ts < COMMUNITY_UPLOAD_WINDOW_MS
    );
    if (recent.length >= COMMUNITY_UPLOAD_MAX_PER_WINDOW * 2) {
      return res.status(429).json({
        message: 'Has validado varios comprobantes recientemente. Espera unos minutos.',
      });
    }
    recent.push(now);
    communityUploadHits.set(clientKey, recent);

    const {
      filename = '',
      mimeType = '',
      dataBase64 = '',
      verifyMimeType = '',
      verifyDataBase64 = '',
      selectedChannel = '',
      saveOnValid = true,
    } = req.body ?? {};

    const normalizedChannel = normalizePaymentChannel(selectedChannel) || undefined;
    const aiMime = String(verifyMimeType || mimeType || '');
    const aiData = String(verifyDataBase64 || dataBase64 || '');
    const check = await inspectReceiptImageWithGemini({
      dataBase64: aiData,
      mimeType: aiMime,
      totalCOP: 0,
      ...(normalizedChannel ? { selectedChannel: normalizedChannel } : {}),
    });

    if (!check.ok) {
      return res.status(check.status).json({ message: check.message });
    }

    // Global anti-reuse check across expediciones, guías, donaciones and tienda
    if (check.validation.ok && check.validation.referenceNumber) {
      const dupMatch = findDuplicateReceiptReference({
        referenceNumber: check.validation.referenceNumber,
        reservations: db.reservations,
        orders: db.orders,
        inquiries: db.inquiries,
      });
      if (dupMatch) {
        const dupMsg = formatDuplicateReceiptMessage(dupMatch);
        check.validation = {
          ...check.validation,
          ok: false,
          classification: 'invalid',
          referenceNumber: '',
          reasons: [dupMsg],
        };
      }
    }

    let savedAsset: MediaAsset | undefined;
    if (saveOnValid && check.validation.ok && dataBase64 && mimeType) {
      const uploadRes = processAndSaveMediaUpload({ filename, mimeType, dataBase64 });
      if (!uploadRes.ok) {
        return res.status(uploadRes.status).json({ message: uploadRes.message });
      }
      if (uploadRes.asset.kind !== 'image') {
        return res.status(400).json({
          message: 'El comprobante debe ser una imagen JPG, PNG o WebP.',
        });
      }
      savedAsset = uploadRes.asset;
      const rawStore = String(dataBase64).trim();
      const cleanStoreB64 = rawStore.includes(',') ? rawStore.split(',')[1].trim() : rawStore;
      if (cleanStoreB64) {
        const storeSha = crypto
          .createHash('sha256')
          .update(Buffer.from(cleanStoreB64, 'base64'))
          .digest('hex');
        if (receiptExtractionCache.size >= RECEIPT_CACHE_MAX_ENTRIES) {
          const oldestKey = receiptExtractionCache.keys().next().value;
          if (oldestKey) receiptExtractionCache.delete(oldestKey);
        }
        receiptExtractionCache.set(storeSha, { extracted: check.extracted, cachedAt: Date.now() });
      }
    }

    return res.json({
      ok: check.validation.ok,
      validation: check.validation,
      ...(savedAsset ? { asset: savedAsset } : {}),
    });
  });

  // Expeditions & reservations (requires authenticated account via Google or email)
  app.post('/api/reservations', async (req, res) => {
    const { user: sessionUser } = getSession(req);
    if (!sessionUser) {
      return res.status(401).json({
        message: 'Debes iniciar sesión con Google o con tu cuenta Nariño Tribu para reservar.',
      });
    }

    const purchaseConsent = getUserPurchaseConsentStatus(toPublicUser(sessionUser));
    if (!purchaseConsent.canPurchase) {
      return res.status(403).json({
        message: purchaseConsent.message,
        code: 'CONSENT_REQUIRED',
        missingFields: purchaseConsent.missingFields,
        missingLabels: purchaseConsent.missingLabels,
      });
    }

    const {
      expeditionId = '',
      departureId = '',
      bookingFor = 'self',
      emergencyPhone = '',
      spots = 1,
      travelers = [],
      paymentReceiptUrl = '',
      paymentReceiptCloudUrl = '',
      paymentReceiptKind = '',
      paymentReceiptName = '',
      paymentChannel = '',
    } = req.body ?? {};

    const expedition = db.expeditions.find((e) => e.id === expeditionId);
    if (!expedition) {
      return res.status(404).json({ message: 'Expedición no encontrada.' });
    }

    syncExpeditionSummaryFromDepartures(expedition);
    const departures = expedition.departures || [];
    const targetDeparture = departureId
      ? departures.find((d) => d.id === String(departureId))
      : getPrimaryDeparture(expedition);

    if (!targetDeparture) {
      return res.status(404).json({
        message: 'La fecha de salida seleccionada ya no está disponible.',
      });
    }

    if (isDeparturePast(targetDeparture.dateISO)) {
      return res.status(400).json({
        message: 'Esta fecha de salida ya pasó. Selecciona una próxima fecha disponible.',
      });
    }

    if (
      isDepartureRegistrationClosed(targetDeparture.dateISO) &&
      !hasAssignedStaffRole(sessionUser)
    ) {
      const cutoffText = formatDepartureRegistrationCutoff(targetDeparture.dateISO);
      return res.status(400).json({
        message: cutoffText
          ? `Las inscripciones para esta salida cerraron el ${cutoffText} (3 días antes del evento por organización logística).`
          : 'Las inscripciones para esta salida ya cerraron (3 días antes del evento por organización logística).',
      });
    }

    const spotsNum = Number(spots);
    const normalizedBookingFor = bookingFor === 'other' ? 'other' : 'self';
    const mealCfg = getExpeditionMealConfig(expedition);
    const publicUsers = db.users.map((u) => toPublicUser(u));
    const registeredConsentKeys = buildRegisteredConsentDocumentKeys(
      publicUsers,
      db.reservations,
      db.guestConsents
    );

    // Server-side enforcement: when a registered user with a complete signed profile books for
    // themselves, Spot #1 is authoritatively populated from their locked profile (only mealPreference
    // comes from the booking payload).
    const incomingTravelers = Array.isArray(travelers) ? [...travelers] : [];
    const sessionUserPublic = toPublicUser(sessionUser);
    if (
      normalizedBookingFor === 'self' &&
      isMemberProfileLockedForDirectBooking(sessionUserPublic) &&
      incomingTravelers.length > 0
    ) {
      const firstRaw = incomingTravelers[0] && typeof incomingTravelers[0] === 'object'
        ? incomingTravelers[0]
        : {};
      incomingTravelers[0] = {
        ...firstRaw,
        fullName: sessionUser.fullName,
        documentType: sessionUser.documentType || 'C.C.',
        documentId: sessionUser.documentId || '',
        documentIssuePlace: sessionUser.documentIssuePlace || '',
        birthDate: sessionUser.birthDate || '',
        age: sessionUser.age,
        gender: sessionUser.gender || 'Prefiero no decirlo',
        email: sessionUser.email,
        phone: sessionUser.phone || '',
        departureCity: sessionUser.city || '',
        eps: sessionUser.eps || '',
        bloodType: sessionUser.bloodType,
        medicalConditions: sessionUser.medicalConditions,
        emergencyContactName: sessionUser.emergencyContactName || '',
        emergencyPhone: sessionUser.emergencyPhone || '',
        nationality: sessionUser.nationality || 'Colombiana',
        isMinor: false,
        consentAccepted: true,
        consentAcceptedAt: sessionUser.consentAcceptedAt,
        consentSignatureDataUrl: sessionUser.consentSignatureDataUrl,
        mealPreference: String((firstRaw as { mealPreference?: string }).mealPreference || ''),
      };
    }

    const { errors, normalizedTravelers } = validateReservationWithTravelers(
      {
        bookingFor: normalizedBookingFor,
        emergencyPhone:
          String(emergencyPhone || '').trim() ||
          (normalizedBookingFor === 'self' ? String(sessionUser.emergencyPhone || '') : ''),
        spots: spotsNum,
        travelers: incomingTravelers,
      },
      targetDeparture.availableSpots,
      {
        mealEnabled: mealCfg.mealEnabled,
        mealOptions: mealCfg.mealOptions,
        requireMinorConsent: true,
        requireExtendedFields: true,
        requireAdultConsent: true,
        registeredConsentDocumentKeys: registeredConsentKeys,
      }
    );

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        message: 'Verifica los datos, documentos y consentimientos de cada viajero antes de confirmar.',
        errors,
      });
    }

    if (normalizedBookingFor === 'self') {
      const existingSelf = findExistingSelfReservationInDeparture(
        db.reservations,
        sessionUser,
        expedition.id,
        targetDeparture.id,
        targetDeparture.dateISO
      );
      if (existingSelf) {
        return res.status(409).json({
          message: `Ya tienes tu cupo reservado para esta salida (${existingSelf.code}). Solo se permite 1 cupo por persona registrada; usa «Para otra persona» con su propia cédula, correo y consentimiento.`,
        });
      }
    }

    const departureDuplicates = findDuplicateTravelerDocumentsInDeparture(
      normalizedTravelers,
      db.reservations,
      expedition.id,
      targetDeparture.id,
      targetDeparture.dateISO
    );
    if (departureDuplicates.length > 0) {
      const dupErrors: Record<string, string> = {};
      for (const m of departureDuplicates) {
        dupErrors[`traveler_${m.index}_documentId`] =
          `Este documento ya está inscrito en esta fecha de salida (${m.existingReservationCode}). Solo se permite 1 cupo por persona registrada.`;
      }
      return res.status(409).json({
        message:
          'Uno o más participantes ya están inscritos en esta fecha de salida. Solo se permite 1 cupo por persona registrada en el mismo evento.',
        errors: dupErrors,
      });
    }

    const departureEmailDuplicates = findDuplicateTravelerEmailsInDeparture(
      normalizedTravelers,
      db.reservations,
      expedition.id,
      targetDeparture.id,
      targetDeparture.dateISO
    );
    if (departureEmailDuplicates.length > 0) {
      const dupErrors: Record<string, string> = {};
      for (const m of departureEmailDuplicates) {
        dupErrors[`traveler_${m.index}_email`] =
          `Este correo ya está inscrito en este evento (${m.existingReservationCode}). Usa el correo propio de cada participante para que firme su consentimiento.`;
      }
      return res.status(409).json({
        message:
          'El correo indicado ya tiene un cupo registrado en este evento. Solo se permite 1 cupo por persona registrada.',
        errors: dupErrors,
      });
    }

    const receiptCheck = validateReservationPaymentReceipt({
      url: String(paymentReceiptUrl || ''),
      kind: String(paymentReceiptKind || 'image'),
    });
    if (!receiptCheck.ok || !receiptCheck.normalizedUrl) {
      return res.status(400).json({
        message:
          receiptCheck.error ||
          'Debes subir la foto del comprobante de pago antes de confirmar la reserva.',
        errors: {
          paymentReceipt:
            receiptCheck.error ||
            'Debes subir la foto del comprobante de pago antes de confirmar la reserva.',
        },
      });
    }

    const guardianDoc = [sessionUser.documentType, sessionUser.documentId]
      .filter(Boolean)
      .join(' ')
      .trim();
    const reservationNowIso = new Date().toISOString();
    const enrichedTravelers = normalizedTravelers.map((t) => {
      if (t.isMinor) {
        return {
          ...t,
          minorGuardianName: sessionUser.fullName,
          minorGuardianDocumentId: guardianDoc || sessionUser.email,
        };
      }
      const docKey = normalizeDocumentIdKey(t.documentId);
      if (registeredConsentKeys.has(docKey)) {
        const existingProfile = findTravelerProfileByDocumentId(
          t.documentId,
          publicUsers,
          db.reservations,
          db.guestConsents
        );
        const resolvedBloodType = t.bloodType || (existingProfile?.bloodType ? existingProfile.bloodType : undefined);
        return {
          ...t,
          bloodType: resolvedBloodType,
          medicalConditions: t.medicalConditions || existingProfile?.medicalConditions,
          consentAccepted: true,
          consentAcceptedAt: existingProfile?.consentAcceptedAt || t.consentAcceptedAt,
          consentSignatureDataUrl:
            existingProfile?.consentSignatureDataUrl || t.consentSignatureDataUrl,
        };
      }
      return t;
    });

    // Persist unregistered adult companions' signed consent in guestConsents so future cédula lookups
    // recognize them ("Este perfil ya está registrado") and their consent can be claimed when they
    // create their own account later.
    for (const t of enrichedTravelers) {
      if (t.isMinor || !t.consentAccepted) continue;
      const ownedByUser = findDuplicateProfileDocumentOwner(t.documentId, publicUsers);
      if (!ownedByUser) {
        db.guestConsents = upsertGuestConsentProfile(db.guestConsents, t, {
          createdByUserId: sessionUser.id,
          nowIso: t.consentAcceptedAt || reservationNowIso,
          makeId: (prefix) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`,
        });
      }
    }

    const primaryTraveler = enrichedTravelers[0];
    targetDeparture.availableSpots = Math.max(0, targetDeparture.availableSpots - spotsNum);
    syncExpeditionSummaryFromDepartures(expedition);

    const configuredFirstTripPercent = normalizeFirstTripDiscountPercent(
      db.siteConfig.firstTripDiscountPercent
    );
    const applyPreFirstTripMarkup = shouldApplyPreFirstTripBonusMarkup(
      sessionUser,
      db.reservations,
      configuredFirstTripPercent
    );
    const firstTripEligible =
      normalizedBookingFor === 'self' &&
      isUserEligibleForFirstTripDiscount(sessionUser, db.reservations);
    const effectiveUnitPriceCOP = getEffectiveExpeditionPriceCOP(
      expedition.priceCOP,
      applyPreFirstTripMarkup
    );

    const pricing = calculateReservationPricing(effectiveUnitPriceCOP, spotsNum, {
      tiers: expedition.groupDiscountTiers,
      minSpots: expedition.groupDiscountMinSpots,
      percent: expedition.groupDiscountPercent,
      minorDiscountPercent: expedition.minorDiscountPercent,
      minorMaxAge: expedition.minorMaxAge,
      travelers: enrichedTravelers,
      firstTripEligible,
      firstTripDiscountPercent: configuredFirstTripPercent,
      additionalSpotPriceCOP: expedition.priceCOP,
    });
    const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const validReceiptUrl = receiptCheck.normalizedUrl;
    const rawCloudReceipt = String(paymentReceiptCloudUrl || '').trim();
    const validCloudReceiptUrl =
      rawCloudReceipt && (isCloudReceiptRef(rawCloudReceipt) || isCloudMediaRef(rawCloudReceipt))
        ? rawCloudReceipt
        : undefined;
    const validReceiptKind: 'image' = 'image';
    const validReceiptName =
      String(paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago';
    const resolvedEmergencyPhone =
      String(emergencyPhone || '').trim() || primaryTraveler.emergencyPhone || '';

    const normalizedChannel = normalizePaymentChannel(paymentChannel);
    if (!normalizedChannel) {
      // Revert reserved spots before returning 400
      targetDeparture.availableSpots += spotsNum;
      syncExpeditionSummaryFromDepartures(expedition);
      return res.status(400).json({
        message: 'Debes seleccionar el medio de pago (Nequi, Llave o Daviplata) antes de confirmar.',
        errors: {
          paymentChannel: 'Selecciona Nequi, Llave o Daviplata.',
        },
      });
    }

    let verifiedReceiptSummary: ReceiptValidationSummary | undefined;
    const localReceiptImage = readLocalReceiptImage(validReceiptUrl);
    if (localReceiptImage) {
      const receiptCheckAi = await inspectReceiptImageWithGemini({
        dataBase64: localReceiptImage.dataBase64,
        mimeType: localReceiptImage.mimeType,
        totalCOP: pricing.totalCOP,
        selectedChannel: normalizedChannel,
      });
      if (!receiptCheckAi.ok) {
        targetDeparture.availableSpots += spotsNum;
        syncExpeditionSummaryFromDepartures(expedition);
        return res.status(receiptCheckAi.status).json({
          message: receiptCheckAi.message,
          errors: { paymentReceipt: receiptCheckAi.message },
        });
      }
      if (!receiptCheckAi.validation.ok) {
        const msg =
          receiptCheckAi.validation.reasons[0] ||
          'El comprobante de pago no cumple las condiciones requeridas.';
        targetDeparture.availableSpots += spotsNum;
        syncExpeditionSummaryFromDepartures(expedition);
        return res.status(400).json({
          message: msg,
          errors: { paymentReceipt: msg },
          validation: receiptCheckAi.validation,
        });
      }
      verifiedReceiptSummary = receiptCheckAi.validation;
      if (verifiedReceiptSummary.referenceNumber) {
        const dupMatch = findDuplicateReceiptReference({
          referenceNumber: verifiedReceiptSummary.referenceNumber,
          reservations: db.reservations,
          orders: db.orders,
          inquiries: db.inquiries,
        });
        if (dupMatch) {
          const dupMsg = formatDuplicateReceiptMessage(dupMatch);
          targetDeparture.availableSpots += spotsNum;
          syncExpeditionSummaryFromDepartures(expedition);
          return res.status(409).json({
            message: dupMsg,
            errors: { paymentReceipt: dupMsg },
            validation: {
              ...verifiedReceiptSummary,
              ok: false,
              classification: 'invalid',
              referenceNumber: '',
              reasons: [dupMsg],
            },
          });
        }
      }
    }
    const canonicalReceiptRef =
      normalizeReceiptReference(verifiedReceiptSummary?.referenceNumber) || undefined;

    const canonicalReceiptHash =
      String(verifiedReceiptSummary?.receiptHash || req.body?.receiptHash || '').trim() || undefined;

    const reservation: Reservation = {
      id: `res-${crypto.randomUUID().slice(0, 8)}`,
      code: `NT-2026-${randomSuffix}`,
      expeditionId: expedition.id,
      expeditionTitle: expedition.title,
      departureId: targetDeparture.id,
      departureDateISO: targetDeparture.dateISO,
      dateLabel: targetDeparture.dateLabel,
      meetingPoint: expedition.meetingPoint,
      userId: sessionUser.id,
      firebaseUid: sessionUser.googleUid || sessionUser.firebaseUid || null,
      bookedByName: sessionUser.fullName,
      bookedByEmail: sessionUser.email,
      bookingFor: normalizedBookingFor,
      fullName: primaryTraveler.fullName,
      email: primaryTraveler.email,
      documentId: primaryTraveler.documentId,
      emergencyPhone: resolvedEmergencyPhone,
      spots: spotsNum,
      travelers: enrichedTravelers,
      minorCount: pricing.minorCount,
      minorDiscountPercent: pricing.minorApplied ? pricing.minorDiscountPercent : 0,
      minorDiscountAmountCOP: pricing.minorDiscountAmountCOP,
      firstTripDiscountPercent: pricing.firstTripApplied ? pricing.firstTripDiscountPercent : 0,
      firstTripDiscountAmountCOP: pricing.firstTripDiscountAmountCOP,
      specialDiscountAmountCOP: pricing.specialDiscountAmountCOP,
      subtotalCOP: pricing.subtotalCOP,
      discountPercent: pricing.discountPercent,
      discountAmountCOP: pricing.discountAmountCOP,
      totalCOP: pricing.totalCOP,
      createdAt: new Date().toISOString(),
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
      paymentReceiptUrl: validReceiptUrl,
      ...(validCloudReceiptUrl ? { paymentReceiptCloudUrl: validCloudReceiptUrl } : {}),
      paymentReceiptKind: validReceiptKind,
      paymentReceiptName: validReceiptName,
      paymentReceiptUploadedAt: new Date().toISOString(),
      paymentChannel: normalizedChannel,
      ...(canonicalReceiptRef ? { receiptReference: canonicalReceiptRef } : {}),
      ...(canonicalReceiptHash ? { receiptHash: canonicalReceiptHash } : {}),
      ...(verifiedReceiptSummary ? { receiptValidation: verifiedReceiptSummary } : {}),
    };

    const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
      ...db.reservations.map((item) => item.purchaseNumber),
      ...db.orders.map((item) => item.purchaseNumber),
    ]);
    db.billingCounters = {
      purchaseCount: nextPurchaseNumber,
      invoiceCount: db.billingCounters?.invoiceCount || 0,
    };
    reservation.purchaseNumber = nextPurchaseNumber;
    db.reservations.unshift(reservation);
    saveDatabase(db);

    const emailNotification = await sendReservationEmailNotification({
      reservation,
      expedition,
      type: 'reservation_received',
    });

    return res.status(201).json({
      reservation,
      expedition,
      emailNotification,
    });
  });

  // Attach or update payment receipt screenshot/video on an existing reservation (owner or admin)
  app.patch('/api/reservations/:id/receipt', (req, res) => {
    const { user, isAdmin } = getSession(req);
    if (!user && !isAdmin) {
      return res.status(401).json({ message: 'Debes iniciar sesión para adjuntar un comprobante.' });
    }
    const reservation = db.reservations.find((r) => r.id === req.params.id);
    if (!reservation) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }
    const ownsReservation =
      user &&
      (reservation.userId === user.id ||
        reservation.email.toLowerCase() === user.email.toLowerCase() ||
        (reservation.bookedByEmail &&
          reservation.bookedByEmail.toLowerCase() === user.email.toLowerCase()));
    if (!isAdmin && !ownsReservation) {
      return res.status(403).json({ message: 'No tienes permiso para actualizar esta reserva.' });
    }
    if (reservation.status === 'Cancelada') {
      return res.status(400).json({ message: 'No puedes adjuntar comprobantes a una reserva cancelada.' });
    }

    const {
      paymentReceiptUrl = '',
      paymentReceiptCloudUrl = '',
      paymentReceiptKind = 'image',
      paymentReceiptName = '',
    } = req.body ?? {};
    const cleanUrl = String(paymentReceiptUrl || '').trim();
    const cleanCloudUrl = String(paymentReceiptCloudUrl || '').trim();
    if (
      !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(cleanUrl) &&
      !isCloudReceiptRef(cleanUrl) &&
      !isCloudMediaRef(cleanUrl)
    ) {
      return res.status(400).json({ message: 'URL de comprobante de pago no permitida.' });
    }

    reservation.paymentReceiptUrl = cleanUrl;
    if (cleanCloudUrl && (isCloudReceiptRef(cleanCloudUrl) || isCloudMediaRef(cleanCloudUrl))) {
      reservation.paymentReceiptCloudUrl = cleanCloudUrl;
    }
    reservation.paymentReceiptKind = paymentReceiptKind === 'video' ? 'video' : 'image';
    reservation.paymentReceiptName =
      String(paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago';
    reservation.paymentReceiptUploadedAt = new Date().toISOString();
    saveDatabase(db);

    return res.json({ reservation });
  });

  // Upload an additional (2nd, 3rd, ...) payment receipt for an existing reservation with pending balance, keeping the same invoice
  app.post('/api/reservations/:id/additional-payment', async (req, res) => {
    const { user, isAdmin } = getSession(req);
    if (!user && !isAdmin) {
      return res.status(401).json({ message: 'Debes iniciar sesión para subir tu siguiente pago.' });
    }
    const reservation = db.reservations.find((r) => r.id === req.params.id);
    if (!reservation) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }
    const ownsReservation =
      user &&
      (reservation.userId === user.id ||
        reservation.email.toLowerCase() === user.email.toLowerCase() ||
        (reservation.bookedByEmail &&
          reservation.bookedByEmail.toLowerCase() === user.email.toLowerCase()));
    if (!isAdmin && !ownsReservation) {
      return res.status(403).json({ message: 'No tienes permiso para actualizar esta reserva.' });
    }
    if (reservation.status === 'Cancelada') {
      return res.status(400).json({ message: 'No puedes registrar pagos en una reserva cancelada.' });
    }

    const currentSummary = computeReservationPaymentSummary(reservation);
    const remainingBefore = currentSummary.remainingToPayCOP;
    if (remainingBefore <= 0) {
      return res.status(400).json({
        message: 'Esta reserva ya tiene el valor total cubierto con comprobantes registrados.',
      });
    }

    const {
      paymentReceiptUrl = '',
      paymentReceiptCloudUrl = '',
      paymentReceiptKind = 'image',
      paymentReceiptName = '',
      paymentChannel = '',
    } = req.body ?? {};

    const normalizedChannel = normalizePaymentChannel(paymentChannel);
    if (!normalizedChannel) {
      return res.status(400).json({
        message: 'Selecciona primero si realizaste el pago por Nequi, Llave o Daviplata.',
      });
    }

    const cleanUrl = String(paymentReceiptUrl || '').trim();
    const cleanCloudUrl = String(paymentReceiptCloudUrl || '').trim();
    if (
      !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(cleanUrl) &&
      !isCloudReceiptRef(cleanUrl) &&
      !isCloudMediaRef(cleanUrl)
    ) {
      return res.status(400).json({ message: 'URL de comprobante de pago no permitida.' });
    }

    // Block reusing the exact same file URL already attached to this reservation
    const existingUrls = new Set<string>(
      [
        reservation.paymentReceiptUrl,
        ...(Array.isArray(reservation.paymentEntries)
          ? reservation.paymentEntries
              .filter((e) => e.verificationStatus !== 'Rechazado')
              .map((e) => e.receiptUrl)
          : []),
      ].filter((u): u is string => Boolean(u))
    );
    if (existingUrls.has(cleanUrl)) {
      const dupMsg =
        'Este comprobante ya fue registrado en una reserva. No se permite usar el mismo recibo más de una vez.';
      return res.status(409).json({
        message: dupMsg,
        errors: { paymentReceipt: dupMsg },
      });
    }

    const localReceiptImage = readLocalReceiptImage(cleanUrl);
    if (!localReceiptImage) {
      return res.status(400).json({
        message: 'Debes subir la imagen del comprobante de pago para verificarla automáticamente.',
      });
    }

    const receiptCheckAi = await inspectReceiptImageWithGemini({
      dataBase64: localReceiptImage.dataBase64,
      mimeType: localReceiptImage.mimeType,
      totalCOP: remainingBefore,
      selectedChannel: normalizedChannel,
    });
    if (!receiptCheckAi.ok) {
      return res.status(receiptCheckAi.status).json({
        message: receiptCheckAi.message,
        errors: { paymentReceipt: receiptCheckAi.message },
      });
    }
    if (!receiptCheckAi.validation.ok) {
      const msg =
        receiptCheckAi.validation.reasons[0] ||
        'El comprobante de pago no cumple las condiciones requeridas.';
      return res.status(400).json({
        message: msg,
        errors: { paymentReceipt: msg },
        validation: receiptCheckAi.validation,
      });
    }

    const verifiedReceiptSummary = receiptCheckAi.validation;
    if (verifiedReceiptSummary.referenceNumber) {
      // Do NOT pass excludeReservationId so the client cannot reuse their own 1st payment receipt as 2nd payment
      const dupMatch = findDuplicateReceiptReference({
        referenceNumber: verifiedReceiptSummary.referenceNumber,
        reservations: db.reservations,
        orders: db.orders,
        inquiries: db.inquiries,
      });
      if (dupMatch) {
        const dupMsg = formatDuplicateReceiptMessage(dupMatch);
        return res.status(409).json({
          message: dupMsg,
          errors: { paymentReceipt: dupMsg },
          validation: {
            ...verifiedReceiptSummary,
            ok: false,
            classification: 'invalid',
            referenceNumber: '',
            reasons: [dupMsg],
          },
        });
      }
    }

    const canonicalReceiptRef =
      normalizeReceiptReference(verifiedReceiptSummary.referenceNumber) || undefined;
    const nowIso = new Date().toISOString();
    const sharedInvoiceNumber = reservation.invoiceNumber || buildInvoiceNumber(reservation.code);

    const existingEntries = Array.isArray(reservation.paymentEntries)
      ? [...reservation.paymentEntries]
      : [];
    const hasActiveEntry = existingEntries.some(
      (e) => e.kind !== 'no_existe_cancelacion' && e.verificationStatus !== 'Rechazado'
    );

    // Auto-seed entry #1 from the reservation's initial receipt so both payments appear inside the same ledger
    if (!hasActiveEntry && (reservation.paymentReceiptUrl || reservation.receiptValidation?.ok)) {
      const firstAmt = Math.max(
        0,
        Math.round(
          Number(reservation.receiptValidation?.amountCOP) ||
            Number(reservation.paidAmountCOP) ||
            0
        )
      );
      if (firstAmt > 0) {
        const firstEntry: ReservationPaymentEntry = {
          id: `pay-${crypto.randomUUID().slice(0, 8)}`,
          amountCOP: firstAmt,
          sentAt: reservation.paymentReceiptUploadedAt || reservation.createdAt || nowIso,
          kind: firstAmt >= reservation.totalCOP ? 'pago_completo' : 'abono',
          ...(reservation.receiptReference || reservation.receiptValidation?.referenceNumber || reservation.paymentReference
            ? {
                reference:
                  reservation.receiptReference ||
                  reservation.receiptValidation?.referenceNumber ||
                  reservation.paymentReference,
              }
            : {}),
          note: `Primer pago de ${formatCOP(firstAmt)}`,
          recordedAt: reservation.paymentReceiptUploadedAt || reservation.createdAt || nowIso,
          invoiceNumber: sharedInvoiceNumber,
          paymentOrder: 1,
          source: 'client',
          verificationStatus:
            reservation.paymentStatus === 'Verificado' ? 'Verificado' : 'Pendiente',
          ...(reservation.paymentChannel ? { paymentChannel: reservation.paymentChannel } : {}),
          ...(reservation.paymentReceiptUrl ? { receiptUrl: reservation.paymentReceiptUrl } : {}),
          ...(reservation.paymentReceiptCloudUrl
            ? { receiptCloudUrl: reservation.paymentReceiptCloudUrl }
            : {}),
          ...(reservation.paymentReceiptKind ? { receiptKind: reservation.paymentReceiptKind } : {}),
          ...(reservation.paymentReceiptName ? { receiptName: reservation.paymentReceiptName } : {}),
          ...(reservation.receiptValidation
            ? { receiptValidation: reservation.receiptValidation }
            : {}),
        };
        existingEntries.push(firstEntry);
      }
    }

    const orderNum = Math.max(
      existingEntries.reduce(
        (max, e) =>
          e.kind !== 'no_existe_cancelacion' && e.verificationStatus !== 'Rechazado'
            ? Math.max(max, Math.floor(Number(e.paymentOrder) || 0))
            : max,
        0
      ),
      existingEntries.filter(
        (e) => e.kind !== 'no_existe_cancelacion' && e.verificationStatus !== 'Rechazado'
      ).length
    ) + 1;

    const amountCOP = Math.max(0, Math.round(Number(verifiedReceiptSummary.amountCOP) || 0));
    const extraDonationCOP = Math.max(0, amountCOP - remainingBefore);
    const coversRemaining = amountCOP >= remainingBefore;
    const orderLabel = formatPaymentOrderLabel(orderNum);
    const noteParts = [`${orderLabel} de ${formatCOP(amountCOP)}`];
    if (extraDonationCOP > 0) {
      noteParts.push(`Pago extra / donación: ${formatCOP(extraDonationCOP)}`);
    }

    const newEntry: ReservationPaymentEntry = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      amountCOP,
      sentAt: verifiedReceiptSummary.transactionDate
        ? (() => {
            const parsed = new Date(verifiedReceiptSummary.transactionDate);
            return Number.isNaN(parsed.getTime()) ? nowIso : parsed.toISOString();
          })()
        : nowIso,
      kind: coversRemaining ? 'pago_completo' : 'abono',
      ...(canonicalReceiptRef ? { reference: canonicalReceiptRef } : {}),
      note: noteParts.join(' · '),
      recordedAt: nowIso,
      recordedByEmail: user?.email,
      invoiceNumber: sharedInvoiceNumber,
      paymentOrder: orderNum,
      source: 'client',
      verificationStatus: 'Pendiente',
      paymentChannel: normalizedChannel,
      receiptUrl: cleanUrl,
      ...(cleanCloudUrl && (isCloudReceiptRef(cleanCloudUrl) || isCloudMediaRef(cleanCloudUrl))
        ? { receiptCloudUrl: cleanCloudUrl }
        : {}),
      receiptKind: paymentReceiptKind === 'video' ? 'video' : 'image',
      receiptName:
        String(paymentReceiptName || '').trim().slice(0, 80) || `${orderLabel} comprobante`,
      receiptValidation: verifiedReceiptSummary,
      ...(extraDonationCOP > 0 ? { extraDonationCOP } : {}),
    };

    reservation.paymentEntries = [newEntry, ...existingEntries];
    reservation.invoiceNumber = sharedInvoiceNumber;
    reservation.paymentStatus = 'Pendiente';
    reservation.status = 'Pendiente de pago';
    reservation.lastPaymentKind = newEntry.kind;
    saveDatabase(db);

    return res.status(201).json({
      reservation,
      paymentEntry: newEntry,
      summary: computeReservationPaymentSummary(reservation),
    });
  });

  // Private guide hiring booking with server-authoritative route pricing and mandatory viáticos notice
  app.post('/api/guide-bookings', async (req, res) => {
    const b = req.body ?? {};
    const { user } = getSession(req);
    if (!user) {
      return res.status(401).json({
        message: 'Debes iniciar sesión y completar tu consentimiento informado antes de contratar un líder de expedición privado.',
        code: 'AUTH_REQUIRED',
      });
    }
    const purchaseConsent = getUserPurchaseConsentStatus(toPublicUser(user));
    if (!purchaseConsent.canPurchase) {
      return res.status(403).json({
        message: purchaseConsent.message,
        code: 'CONSENT_REQUIRED',
        missingFields: purchaseConsent.missingFields,
        missingLabels: purchaseConsent.missingLabels,
      });
    }

    const guideId = String(b.guideId || '').trim();
    const routeType = b.routeType;
    const days = Math.floor(Number(b.days) || 0);
    const groupSize = Math.floor(Number(b.groupSize) || 1);
    const startDateISO = String(b.startDateISO || '').trim();
    const destinationNote = String(b.destinationNote || '').trim().slice(0, 180);
    const fullName = String(b.fullName || '').trim().slice(0, 100);
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    const documentId = String(b.documentId || '').trim().slice(0, 40);
    const phone = String(b.phone || '').trim().slice(0, 30);
    const viaticosAccepted = b.viaticosAccepted === true;

    const validation = validatePrivateGuideBookingInput({
      guideId,
      routeType,
      days,
      groupSize,
      startDateISO,
      fullName,
      email,
      documentId,
      phone,
      viaticosAccepted,
    });
    if (!validation.valid || !isValidPrivateGuideRouteType(routeType)) {
      return res.status(400).json({
        message: 'Revisa los datos de contratación del líder de expedición privado.',
        errors: validation.errors,
      });
    }

    const todayISO = getTodayISO();
    if (startDateISO < todayISO) {
      return res.status(400).json({
        message: 'La fecha de inicio debe ser hoy o una fecha futura.',
        errors: { startDateISO: 'Selecciona una fecha a partir de hoy.' },
      });
    }

    const guide = db.guides.find((g) => g.id === guideId);
    if (!guide) {
      return res.status(404).json({ message: 'Líder de expedición no encontrado.' });
    }

    // Validate optional payment receipt uploaded via /api/reservations/upload-receipt
    let cleanReceiptUrl: string | undefined;
    let cleanReceiptCloudUrl: string | undefined;
    let cleanReceiptKind: 'image' | 'video' | undefined;
    let cleanReceiptName: string | undefined;
    if (typeof b.paymentReceiptUrl === 'string' && b.paymentReceiptUrl.trim()) {
      const candidateUrl = b.paymentReceiptUrl.trim();
      if (!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(candidateUrl) && !isCloudReceiptRef(candidateUrl) && !isCloudMediaRef(candidateUrl)) {
        return res.status(400).json({ message: 'URL de comprobante de pago no permitida.' });
      }
      cleanReceiptUrl = candidateUrl;
      cleanReceiptKind = b.paymentReceiptKind === 'video' ? 'video' : 'image';
      cleanReceiptName =
        String(b.paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago';
    }
    if (typeof b.paymentReceiptCloudUrl === 'string' && b.paymentReceiptCloudUrl.trim()) {
      const cloudCand = b.paymentReceiptCloudUrl.trim();
      if (isCloudReceiptRef(cloudCand) || isCloudMediaRef(cloudCand)) {
        cleanReceiptCloudUrl = cloudCand;
      }
    }

    const rawSelectedAddonIds = Array.isArray(b.selectedSpecialtyAddonIds)
      ? b.selectedSpecialtyAddonIds
          .map((id: unknown) => String(id || '').trim())
          .filter(Boolean)
          .slice(0, 12)
      : [];

    const rawCompanionIds = Array.isArray(b.companionGuideIds)
      ? Array.from(
          new Set(
            b.companionGuideIds
              .map((id: unknown) => String(id || '').trim())
              .filter(Boolean)
          )
        ).slice(0, MAX_COMPANION_GUIDES)
      : [];

    const companionGuides: Guide[] = [];
    if (rawCompanionIds.length > 0) {
      if (!guide.allowCompanion) {
        return res.status(400).json({
          message: 'Este líder de expedición no tiene habilitada la opción de agregar otro compañero.',
        });
      }
      for (const compId of rawCompanionIds) {
        if (compId === guide.id) continue;
        const found = db.guides.find((g) => g.id === compId);
        if (!found) {
          return res.status(400).json({
            message: 'Uno de los compañeros seleccionados ya no está disponible.',
          });
        }
        companionGuides.push(found);
      }
    }

    // Server-authoritative route pricing * days (including selected specialty addons & companions)
    const pricing = calculatePrivateGuidePricing({
      guide,
      routeType,
      days,
      selectedAddonIds: rawSelectedAddonIds,
      companionGuides,
    });
    const guidePaymentChannel = normalizePaymentChannel(b.paymentChannel);
    if (!guidePaymentChannel) {
      return res.status(400).json({
        message: 'Selecciona primero Nequi, Llave o Daviplata antes de contratar al líder de expedición.',
        errors: { paymentChannel: 'Selecciona un medio de pago válido.' },
      });
    }
    if (!cleanReceiptUrl) {
      return res.status(400).json({
        message: 'Debes subir el comprobante de pago verificado antes de confirmar la contratación del líder de expedición.',
        errors: { paymentReceipt: 'Sube el comprobante de pago antes de continuar.' },
      });
    }
    let guideReceiptValidation: ReceiptValidationSummary | undefined;
    if (cleanReceiptUrl && cleanReceiptKind === 'image') {
      const localGuideImage = readLocalReceiptImage(cleanReceiptUrl);
      if (localGuideImage) {
        const aiCheck = await inspectReceiptImageWithGemini({
          dataBase64: localGuideImage.dataBase64,
          mimeType: localGuideImage.mimeType,
          totalCOP: pricing.totalCOP,
          selectedChannel: guidePaymentChannel,
        });
        if (!aiCheck.ok) {
          return res.status(aiCheck.status).json({ message: aiCheck.message });
        }
        if (!aiCheck.validation.ok) {
          return res.status(400).json({
            message:
              aiCheck.validation.reasons[0] ||
              'El comprobante de pago no cumple las condiciones requeridas.',
            validation: aiCheck.validation,
          });
        }
        guideReceiptValidation = aiCheck.validation;
        if (guideReceiptValidation.referenceNumber) {
          const dupMatch = findDuplicateReceiptReference({
            referenceNumber: guideReceiptValidation.referenceNumber,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
          });
          if (dupMatch) {
            const dupMsg = formatDuplicateReceiptMessage(dupMatch);
            return res.status(409).json({
              message: dupMsg,
              validation: {
                ...guideReceiptValidation,
                ok: false,
                classification: 'invalid',
                referenceNumber: '',
                reasons: [dupMsg],
              },
            });
          }
        }
      }
    }
    const guideCanonicalReceiptRef =
      normalizeReceiptReference(guideReceiptValidation?.referenceNumber) || undefined;

    const daysLabel = pricing.days === 1 ? '1 día' : `${pricing.days} días`;
    const dateLabel = `${formatDateISOToSpanishLabel(startDateISO)} (${daysLabel})`;
    const code = `NT-GUIA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const companionNamesLabel =
      pricing.companions.length > 0
        ? ` + ${pricing.companions.map((c) => c.guideName).join(', ')}`
        : '';

    const reservation: Reservation = {
      id: `res-${crypto.randomUUID().slice(0, 8)}`,
      code,
      expeditionId: `private-guide:${guide.id}`,
      expeditionTitle: `Líder de Expedición Privado · ${guide.name}${companionNamesLabel} (${pricing.routeLabel} · ${daysLabel})`,
      departureDateISO: startDateISO,
      dateLabel,
      meetingPoint: destinationNote || `${pricing.routeLabel} · ${guide.territory}`,
      userId: user ? user.id : null,
      firebaseUid: user ? user.googleUid || user.firebaseUid || null : null,
      bookedByName: user ? user.fullName : fullName,
      bookedByEmail: user ? user.email : email,
      bookingFor: 'self',
      fullName,
      email,
      documentId,
      emergencyPhone: phone,
      spots: groupSize,
      travelers: [
        {
          fullName,
          documentId,
          age: 0,
          gender: 'Prefiero no decirlo',
          phone,
          email,
          nationality: 'Colombia',
        },
      ],
      subtotalCOP: pricing.totalCOP,
      discountPercent: 0,
      discountAmountCOP: 0,
      totalCOP: pricing.totalCOP,
      createdAt: new Date().toISOString(),
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
      paymentReference: `${PRIVATE_GUIDE_VIATICOS_NOTICE}`,
      ...(cleanReceiptUrl
        ? {
            paymentReceiptUrl: cleanReceiptUrl,
            ...(cleanReceiptCloudUrl ? { paymentReceiptCloudUrl: cleanReceiptCloudUrl } : {}),
            paymentReceiptKind: cleanReceiptKind,
            paymentReceiptName: cleanReceiptName,
            paymentReceiptUploadedAt: new Date().toISOString(),
          }
        : {}),
      ...(guidePaymentChannel ? { paymentChannel: guidePaymentChannel } : {}),
      ...(guideCanonicalReceiptRef ? { receiptReference: guideCanonicalReceiptRef } : {}),
      ...(guideReceiptValidation ? { receiptValidation: guideReceiptValidation } : {}),
      bookingCategory: 'private-guide',
      guideId: guide.id,
      guideName: guide.name,
      privateRouteType: pricing.routeType,
      privateRouteLabel: pricing.routeLabel,
      privateDays: pricing.days,
      dailyRateCOP: pricing.dailyRateCOP,
      privateDestination: destinationNote || undefined,
      ...(pricing.companions.length > 0 ? { privateCompanionGuides: pricing.companions } : {}),
      ...(pricing.addons.length > 0 ? { privateSpecialtyAddons: pricing.addons } : {}),
      viaticosAccepted: true,
    };

    const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
      ...db.reservations.map((item) => item.purchaseNumber),
      ...db.orders.map((item) => item.purchaseNumber),
    ]);
    db.billingCounters = {
      purchaseCount: nextPurchaseNumber,
      invoiceCount: db.billingCounters?.invoiceCount || 0,
    };
    reservation.purchaseNumber = nextPurchaseNumber;
    db.reservations.unshift(reservation);
    saveDatabase(db);

    const emailNotification = await sendReservationEmailNotification({
      reservation,
      type: 'reservation_received',
    });

    return res.status(201).json({ reservation, emailNotification });
  });

  // Member self-cancellation (strict 8-day advance policy for members) or admin cancellation
  app.post('/api/reservations/:id/cancel', (req, res) => {
    const { user, isAdmin } = getSession(req);
    const reservation = db.reservations.find((r) => r.id === req.params.id);
    if (!reservation) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }

    const ownsReservation =
      user &&
      (reservation.userId === user.id ||
        reservation.email.toLowerCase() === user.email.toLowerCase() ||
        (reservation.bookedByEmail &&
          reservation.bookedByEmail.toLowerCase() === user.email.toLowerCase()));
    if (!isAdmin && !ownsReservation) {
      return res.status(403).json({ message: 'No tienes permiso para cancelar esta reserva.' });
    }

    if (reservation.status === 'Cancelada') {
      const updatedExpedition = db.expeditions.find((e) => e.id === reservation.expeditionId) || null;
      return res.json({ reservation, expedition: updatedExpedition });
    }

    const effectiveDateISO = resolveReservationDateISO(reservation);
    const policy = getCancellationPolicyStatus(effectiveDateISO);
    if (!isAdmin && !policy.canCancel) {
      return res.status(400).json({
        message:
          policy.reason ||
          'Ya pasó el tiempo de la política de cancelación y esta acción no está habilitada. No se permiten devoluciones ni cancelaciones dentro de los 8 días previos (misma semana) del evento.',
        daysUntilEvent: policy.daysUntilEvent,
        minAdvanceDays: policy.minAdvanceDays,
      });
    }

    const reasonText =
      String(req.body?.reason || '').trim().slice(0, 300) ||
      'Cancelación solicitada por el caminante';
    const wasPaidBeforeCancel =
      reservation.status === 'Pagada' || reservation.paymentStatus === 'Verificado';
    reservation.previousStatusBeforeCancel = wasPaidBeforeCancel ? 'Pagada' : 'Pendiente de pago';
    reservation.previousPaymentStatusBeforeCancel = wasPaidBeforeCancel ? 'Verificado' : 'Pendiente';
    reservation.status = 'Cancelada';
    reservation.cancelledAt = new Date().toISOString();
    reservation.cancellationReason = reasonText;

    const exp = db.expeditions.find((e) => e.id === reservation.expeditionId);
    if (exp) {
      syncExpeditionSummaryFromDepartures(exp);
      const dep =
        exp.departures?.find(
          (d) =>
            (reservation.departureId && d.id === reservation.departureId) ||
            (reservation.departureDateISO && d.dateISO === reservation.departureDateISO) ||
            d.dateLabel === reservation.dateLabel
        ) || exp.departures?.[0];
      if (dep) {
        dep.availableSpots = Math.min(dep.totalSpots, dep.availableSpots + reservation.spots);
        syncExpeditionSummaryFromDepartures(exp);
      } else {
        exp.availableSpots = Math.min(exp.totalSpots, exp.availableSpots + reservation.spots);
      }
    }
    saveDatabase(db);

    const cancelDisplayDate = formatDepartureDisplayDate(
      reservation.departureDateISO,
      reservation.dateLabel
    ).fullText;
    // Push instant URGENTE notification to Admin panel (within the user's single chat thread)
    pushUrgentAdminReservationAlert({
      reservation,
      topic: `Cancelación de reserva · ${reservation.code}`,
      message: `URGENTE · ${reservation.fullName} canceló su reserva ${reservation.code} para "${reservation.expeditionTitle}" (${cancelDisplayDate}) · ${reservation.spots} ${
        reservation.spots === 1 ? 'cupo' : 'cupos'
      } · Total: ${formatCOP(reservation.totalCOP)} (Pago: ${reservation.paymentStatus}). Motivo: ${reasonText}. Por favor gestionar seguimiento con el caminante.`,
    });

    const updatedExpedition = db.expeditions.find((e) => e.id === reservation.expeditionId) || null;
    return res.json({ reservation, expedition: updatedExpedition });
  });

  // Member (or admin) change reservation to another expedition/departure with upgrade balance or no-refund downgrade policy
  app.post('/api/reservations/:id/change-event', (req, res) => {
    const { user, isAdmin } = getSession(req);
    const reservation = db.reservations.find((r) => r.id === req.params.id);
    if (!reservation) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }

    const ownsReservation =
      user &&
      (reservation.userId === user.id ||
        reservation.email.toLowerCase() === user.email.toLowerCase() ||
        (reservation.bookedByEmail &&
          reservation.bookedByEmail.toLowerCase() === user.email.toLowerCase()));
    if (!isAdmin && !ownsReservation) {
      return res.status(403).json({ message: 'No tienes permiso para modificar esta reserva.' });
    }

    if (reservation.status === 'Cancelada') {
      return res.status(400).json({ message: 'Una reserva cancelada no se puede cambiar de evento.' });
    }

    const currentEffectiveDateISO = resolveReservationDateISO(reservation);
    const currentPolicy = getCancellationPolicyStatus(currentEffectiveDateISO);
    if (!isAdmin && currentPolicy.isPast) {
      return res.status(400).json({
        message: 'Este evento ya culminó y la reserva no puede cambiarse.',
      });
    }

    const targetExpeditionId = String(req.body?.targetExpeditionId || '').trim();
    const targetDepartureId = String(req.body?.targetDepartureId || '').trim();
    const acknowledgeNoRefund = req.body?.acknowledgeNoRefund === true;
    const changeReason = String(req.body?.reason || '').trim().slice(0, 300);

    const targetExp = db.expeditions.find((e) => e.id === targetExpeditionId);
    if (!targetExp) {
      return res.status(404).json({ message: 'El evento de destino seleccionado no existe.' });
    }

    syncExpeditionSummaryFromDepartures(targetExp);
    const targetDeps = targetExp.departures || [];
    const targetDep = targetDepartureId
      ? targetDeps.find((d) => d.id === targetDepartureId)
      : getPrimaryDeparture(targetExp);

    if (!targetDep) {
      return res.status(404).json({ message: 'La fecha seleccionada para el nuevo evento no existe.' });
    }

    if (isDeparturePast(targetDep.dateISO)) {
      return res.status(400).json({
        message: 'La fecha del evento de destino ya pasó. Selecciona una fecha futura.',
      });
    }

    const sameEventAndDate =
      reservation.expeditionId === targetExp.id &&
      ((reservation.departureId && reservation.departureId === targetDep.id) ||
        (reservation.departureDateISO && reservation.departureDateISO === targetDep.dateISO));
    if (sameEventAndDate) {
      return res.status(400).json({
        message: 'Ya tienes tu reserva en este mismo evento y fecha. Selecciona un evento o fecha diferente.',
      });
    }

    if (targetDep.availableSpots < reservation.spots) {
      return res.status(400).json({
        message: `El evento "${targetExp.title}" (${targetDep.dateLabel}) solo tiene ${targetDep.availableSpots} cupos libres y tu reserva es de ${reservation.spots} cupos.`,
      });
    }

    const changeTravelersList =
      Array.isArray(reservation.travelers) && reservation.travelers.length > 0
        ? reservation.travelers
        : [{ documentId: reservation.documentId, fullName: reservation.fullName }];
    const targetDepDuplicates = findDuplicateTravelerDocumentsInDeparture(
      changeTravelersList,
      db.reservations,
      targetExp.id,
      targetDep.id,
      targetDep.dateISO,
      reservation.id
    );
    if (targetDepDuplicates.length > 0) {
      const firstDup = targetDepDuplicates[0];
      return res.status(409).json({
        message: `El participante ${firstDup.fullName || firstDup.documentId} ya está registrado en "${targetExp.title}" para la fecha ${targetDep.dateLabel} (reserva ${firstDup.existingReservationCode}). No se permiten registros repetidos en el mismo evento.`,
      });
    }

    // Authoritative server-side recalculation of new event price (preserving group, minor & first-trip discounts)
    const preserveFirstTripPct =
      reservation.firstTripDiscountPercent && reservation.firstTripDiscountPercent > 0
        ? reservation.firstTripDiscountPercent
        : 0;
    const effectiveTargetUnitPriceCOP = getEffectiveExpeditionPriceCOP(
      targetExp.priceCOP,
      preserveFirstTripPct > 0
    );
    const newPricing = calculateReservationPricing(effectiveTargetUnitPriceCOP, reservation.spots, {
      tiers: targetExp.groupDiscountTiers,
      minSpots: targetExp.groupDiscountMinSpots,
      percent: targetExp.groupDiscountPercent,
      minorDiscountPercent: targetExp.minorDiscountPercent,
      minorMaxAge: targetExp.minorMaxAge,
      travelers: reservation.travelers,
      firstTripEligible: preserveFirstTripPct > 0,
      firstTripDiscountPercent: preserveFirstTripPct,
      additionalSpotPriceCOP: targetExp.priceCOP,
    });

    const previousTotalCOP = Math.max(0, Math.round(reservation.totalCOP || 0));
    const changePricing = calculateEventChangePricing(previousTotalCOP, newPricing.totalCOP);

    if (changePricing.differenceType === 'downgrade' && !acknowledgeNoRefund) {
      return res.status(400).json({
        message:
          'Al cambiar a un evento más económico no hay devolución de dinero. Debes aceptar esta condición antes de confirmar el cambio.',
        requiresNoRefundAck: true,
        changePricing,
      });
    }

    // Atomic spot transfer: restore old departure spots, deduct new departure spots
    const oldExpeditionTitle = reservation.expeditionTitle;
    const oldDateLabel = reservation.dateLabel;
    const oldDateISO = reservation.departureDateISO;
    const oldExp = db.expeditions.find((e) => e.id === reservation.expeditionId);
    if (oldExp) {
      syncExpeditionSummaryFromDepartures(oldExp);
      const oldDep =
        oldExp.departures?.find(
          (d) =>
            (reservation.departureId && d.id === reservation.departureId) ||
            (reservation.departureDateISO && d.dateISO === reservation.departureDateISO) ||
            d.dateLabel === reservation.dateLabel
        ) || oldExp.departures?.[0];
      if (oldDep) {
        oldDep.availableSpots = Math.min(oldDep.totalSpots, oldDep.availableSpots + reservation.spots);
        syncExpeditionSummaryFromDepartures(oldExp);
      } else {
        oldExp.availableSpots = Math.min(oldExp.totalSpots, oldExp.availableSpots + reservation.spots);
      }
    }

    targetDep.availableSpots = Math.max(0, targetDep.availableSpots - reservation.spots);
    syncExpeditionSummaryFromDepartures(targetExp);

    // Update reservation record
    reservation.previousExpeditionTitle = oldExpeditionTitle;
    reservation.previousDateLabel = oldDateLabel;
    reservation.previousTotalCOP = previousTotalCOP;
    reservation.expeditionId = targetExp.id;
    reservation.expeditionTitle = targetExp.title;
    reservation.departureId = targetDep.id;
    reservation.departureDateISO = targetDep.dateISO;
    reservation.dateLabel = targetDep.dateLabel;
    reservation.meetingPoint = targetExp.meetingPoint;
    reservation.subtotalCOP = newPricing.subtotalCOP;
    reservation.discountPercent = newPricing.discountPercent;
    reservation.discountAmountCOP = newPricing.discountAmountCOP;
    reservation.minorCount = newPricing.minorCount;
    reservation.minorDiscountPercent = newPricing.minorApplied ? newPricing.minorDiscountPercent : 0;
    reservation.minorDiscountAmountCOP = newPricing.minorDiscountAmountCOP;
    reservation.firstTripDiscountPercent = newPricing.firstTripApplied
      ? newPricing.firstTripDiscountPercent
      : 0;
    reservation.firstTripDiscountAmountCOP = newPricing.firstTripDiscountAmountCOP;
    reservation.specialDiscountAmountCOP = newPricing.specialDiscountAmountCOP;
    reservation.totalCOP = newPricing.totalCOP;
    reservation.balanceDueCOP = changePricing.balanceDueCOP;
    reservation.forfeitedDifferenceCOP = changePricing.forfeitedDifferenceCOP;
    reservation.noRefundAccepted = changePricing.differenceType === 'downgrade';
    reservation.eventChangedAt = new Date().toISOString();

    let financialSummary = '';
    if (changePricing.differenceType === 'upgrade') {
      reservation.status = 'Pendiente de pago';
      reservation.paymentStatus = 'Pendiente';
      financialSummary = `Debe completar el saldo restante de ${formatCOP(
        changePricing.balanceDueCOP
      )} (antes: ${formatCOP(previousTotalCOP)} → nuevo total: ${formatCOP(newPricing.totalCOP)}).`;
    } else if (changePricing.differenceType === 'downgrade') {
      financialSummary = `Evento más económico (antes: ${formatCOP(
        previousTotalCOP
      )} → nuevo total: ${formatCOP(
        newPricing.totalCOP
      )}). El caminante aceptó que NO hay devolución del excedente de ${formatCOP(
        changePricing.forfeitedDifferenceCOP
      )}.`;
    } else {
      financialSummary = `Mismo valor (${formatCOP(newPricing.totalCOP)}). Sin saldo pendiente.`;
    }
    const oldDisplayDate = formatDepartureDisplayDate(
      oldDateISO,
      oldDateLabel
    ).fullText;
    const newDisplayDate = formatDepartureDisplayDate(
      targetDep.dateISO,
      targetDep.dateLabel
    ).fullText;
    reservation.eventChangeNote = `Cambio desde "${oldExpeditionTitle}" (${oldDisplayDate}) hacia "${targetExp.title}" (${newDisplayDate}). ${financialSummary}`;
    // Reset single-use check-in state because the traveler is now booked on a different trip
    reservation.checkedIn = false;
    reservation.checkedInAt = undefined;
    reservation.checkedInByEmail = undefined;
    reservation.checkedInByName = undefined;

    saveDatabase(db);

    // Push instant URGENTE notification to Admin panel (within the user's single chat thread)
    pushUrgentAdminReservationAlert({
      reservation,
      topic: `Cambio de evento · ${reservation.code}`,
      message: `URGENTE · ${reservation.fullName} solicitó cambio de evento en la reserva ${reservation.code} (${reservation.spots} ${
        reservation.spots === 1 ? 'cupo' : 'cupos'
      }): de "${oldExpeditionTitle}" (${oldDisplayDate}) a "${targetExp.title}" (${newDisplayDate}). ${financialSummary}${
        changeReason ? ` Nota del caminante: ${changeReason}` : ''
      }`,
    });

    return res.json({
      reservation,
      expeditions: db.expeditions,
      changePricing,
    });
  });

  app.get('/api/reservations/lookup', requireAdmin, (req, res) => {
    const code = String(req.query.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ message: 'Ingresa un código de reserva.' });
    const found = db.reservations.find((r) => r.code.toUpperCase() === code);
    if (!found) return res.status(404).json({ message: 'No encontramos un pase con ese código.' });
    return res.json({ reservation: found });
  });

  // Shop orders (requires authenticated session + complete signed informed consent + verified receipt)
  app.post('/api/orders', async (req, res) => {
    const { user: sessionUser } = getSession(req);
    if (!sessionUser) {
      return res.status(401).json({
        message: 'Debes iniciar sesión y completar tu consentimiento informado antes de comprar en la tienda.',
        code: 'AUTH_REQUIRED',
      });
    }
    const purchaseConsent = getUserPurchaseConsentStatus(toPublicUser(sessionUser));
    if (!purchaseConsent.canPurchase) {
      return res.status(403).json({
        message: purchaseConsent.message,
        code: 'CONSENT_REQUIRED',
        missingFields: purchaseConsent.missingFields,
        missingLabels: purchaseConsent.missingLabels,
      });
    }

    const {
      customerName = '',
      email = '',
      phone = '',
      city = '',
      address = '',
      paymentChannel = '',
      paymentReceiptUrl = '',
      paymentReceiptCloudUrl = '',
      paymentReceiptKind = '',
      paymentReceiptName = '',
      items = [],
    } = req.body ?? {};

    const errors = validateCheckoutInput({
      customerName: String(customerName),
      email: String(email),
      phone: String(phone),
      city: String(city),
      address: String(address),
    });

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Completa los datos de envío.', errors });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Tu bolsa está vacía.' });
    }

    const validatedItems = [];
    for (const rawItem of items) {
      const product = db.products.find((p) => p.id === rawItem.productId);
      const qty = Math.max(1, Math.floor(Number(rawItem.quantity) || 1));
      if (!product) {
        return res.status(404).json({ message: 'Uno de los productos ya no está disponible.' });
      }
      if (qty > product.stock) {
        return res.status(400).json({
          message: `Solo quedan ${product.stock} unidades de ${product.name}.`,
        });
      }
      validatedItems.push({
        productId: product.id,
        name: product.name,
        variant: String(rawItem.variant || product.variants[0]),
        quantity: qty,
        priceCOP: product.priceCOP,
        imageUrl: product.imageUrl,
        maxStock: product.stock,
      });
    }

    const totals = calculateCartTotals(validatedItems);

    const normalizedChannel = normalizePaymentChannel(paymentChannel);
    if (!normalizedChannel) {
      return res.status(400).json({
        message: 'Debes seleccionar el medio de pago (Nequi, Llave o Daviplata) antes de confirmar.',
        errors: {
          paymentChannel: 'Selecciona Nequi, Llave o Daviplata.',
        },
      });
    }

    const receiptCheck = validateReservationPaymentReceipt({
      url: String(paymentReceiptUrl || ''),
      kind: String(paymentReceiptKind || 'image'),
    });
    if (!receiptCheck.ok || !receiptCheck.normalizedUrl) {
      const msg =
        receiptCheck.error ||
        'Debes subir la foto del comprobante de pago antes de confirmar tu pedido.';
      return res.status(400).json({
        message: msg,
        errors: { paymentReceipt: msg },
      });
    }

    const validReceiptUrl = receiptCheck.normalizedUrl;
    const rawCloudReceipt = String(paymentReceiptCloudUrl || '').trim();
    const validCloudReceiptUrl =
      rawCloudReceipt && (isCloudReceiptRef(rawCloudReceipt) || isCloudMediaRef(rawCloudReceipt))
        ? rawCloudReceipt
        : undefined;
    const validReceiptName =
      String(paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago';

    let verifiedOrderReceipt: ReceiptValidationSummary | undefined;
    const localOrderReceipt = readLocalReceiptImage(validReceiptUrl);
    if (localOrderReceipt) {
      const aiCheck = await inspectReceiptImageWithGemini({
        dataBase64: localOrderReceipt.dataBase64,
        mimeType: localOrderReceipt.mimeType,
        totalCOP: totals.totalCOP,
        selectedChannel: normalizedChannel,
      });
      if (!aiCheck.ok) {
        return res.status(aiCheck.status).json({
          message: aiCheck.message,
          errors: { paymentReceipt: aiCheck.message },
        });
      }
      if (!aiCheck.validation.ok) {
        const msg =
          aiCheck.validation.reasons[0] ||
          'El comprobante de pago no cumple las condiciones requeridas.';
        return res.status(400).json({
          message: msg,
          errors: { paymentReceipt: msg },
          validation: aiCheck.validation,
        });
      }
      verifiedOrderReceipt = aiCheck.validation;
    }

    const rawOrderReceiptRef = String(
      verifiedOrderReceipt?.referenceNumber ||
        req.body?.receiptReference ||
        req.body?.paymentReference ||
        ''
    ).trim();
    const canonicalOrderReceiptRef = normalizeReceiptReference(rawOrderReceiptRef) || undefined;
    if (canonicalOrderReceiptRef) {
      const dupMatch = findDuplicateReceiptReference({
        referenceNumber: canonicalOrderReceiptRef,
        reservations: db.reservations,
        orders: db.orders,
        inquiries: db.inquiries,
      });
      if (dupMatch) {
        const dupMsg = formatDuplicateReceiptMessage(dupMatch);
        return res.status(409).json({
          message: dupMsg,
          errors: { paymentReceipt: dupMsg },
          ...(verifiedOrderReceipt
            ? {
                validation: {
                  ...verifiedOrderReceipt,
                  ok: false,
                  classification: 'invalid',
                  referenceNumber: '',
                  reasons: [dupMsg],
                },
              }
            : {}),
        });
      }
    }

    // Decrement product stock only after every validation (including receipt & duplicate check) passes
    for (const item of validatedItems) {
      const product = db.products.find((p) => p.id === item.productId);
      if (product) {
        product.stock = Math.max(0, product.stock - item.quantity);
      }
    }

    const orderNumber = `PED-${String(1040 + db.orders.length + 1)}`;
    const nowIso = new Date().toISOString();

    const order: Order = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      orderNumber,
      userId: sessionUser ? sessionUser.id : null,
      firebaseUid: sessionUser ? sessionUser.googleUid || sessionUser.firebaseUid || null : null,
      customerName: String(customerName).trim(),
      email: String(email).trim().toLowerCase(),
      phone: String(phone).trim(),
      city: String(city).trim(),
      address: String(address).trim(),
      paymentMethod: 'Transferencia bancaria',
      paymentChannel: normalizedChannel,
      paymentReceiptUrl: validReceiptUrl,
      ...(validCloudReceiptUrl ? { paymentReceiptCloudUrl: validCloudReceiptUrl } : {}),
      paymentReceiptKind: 'image',
      paymentReceiptName: validReceiptName,
      paymentReceiptUploadedAt: nowIso,
      ...(rawOrderReceiptRef ? { paymentReference: rawOrderReceiptRef } : {}),
      ...(canonicalOrderReceiptRef ? { receiptReference: canonicalOrderReceiptRef } : {}),
      ...(verifiedOrderReceipt ? { receiptValidation: verifiedOrderReceipt } : {}),
      items: validatedItems.map(({ productId, name, variant, quantity, priceCOP }) => ({
        productId,
        name,
        variant,
        quantity,
        priceCOP,
      })),
      subtotalCOP: totals.subtotalCOP,
      shippingCOP: totals.shippingCOP,
      totalCOP: totals.totalCOP,
      createdAt: nowIso,
      status: 'Confirmado',
      paymentStatus: 'Pendiente',
    };

    const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
      ...db.reservations.map((item) => item.purchaseNumber),
      ...db.orders.map((item) => item.purchaseNumber),
    ]);
    db.billingCounters = {
      purchaseCount: nextPurchaseNumber,
      invoiceCount: db.billingCounters?.invoiceCount || 0,
    };
    order.purchaseNumber = nextPurchaseNumber;
    db.orders.unshift(order);
    saveDatabase(db);

    return res.status(201).json({
      order,
      products: db.products,
    });
  });

  // Sliding-window upload rate limiter for community media uploads (12 uploads / 10 min per client)
  const communityUploadHits = new Map<string, number[]>();
  const COMMUNITY_UPLOAD_WINDOW_MS = 10 * 60 * 1000;
  const COMMUNITY_UPLOAD_MAX_PER_WINDOW = 12;

  function processAndSaveMediaUpload(body: unknown):
    | { ok: true; asset: MediaAsset }
    | { ok: false; status: number; message: string } {
    const { filename = 'archivo', mimeType = '', dataBase64 = '' } =
      (body as Record<string, unknown>) ?? {};
    if (typeof dataBase64 !== 'string' || !dataBase64.trim()) {
      return { ok: false, status: 400, message: 'No se recibió contenido de archivo.' };
    }

    const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',').pop() || '' : dataBase64;
    let buffer: Buffer;
    try {
      buffer = Buffer.from(cleanBase64, 'base64');
    } catch {
      return { ok: false, status: 400, message: 'Archivo codificado de forma inválida.' };
    }

    const metaCheck = validateMediaFileMeta({
      mimeType: String(mimeType),
      sizeBytes: buffer.length,
    });
    if (!metaCheck.ok) {
      return { ok: false, status: 400, message: metaCheck.error || 'Archivo no permitido.' };
    }

    // Verify magic bytes so spoofed MIME headers or SVG/HTML payloads are strictly rejected
    const detected = detectFileSignature(buffer, String(mimeType));
    if (!detected) {
      return {
        ok: false,
        status: 400,
        message:
          'El archivo no coincide con un formato válido (JPG, PNG, WebP, MP4, WebM, MP3, WAV, OGG o M4A).',
      };
    }

    if (detected.kind === 'image' && buffer.length > MAX_IMAGE_SIZE_BYTES) {
      return { ok: false, status: 400, message: 'La imagen supera el máximo permitido de 5 MB.' };
    }
    if (detected.kind === 'video' && buffer.length > MAX_VIDEO_SIZE_BYTES) {
      return { ok: false, status: 400, message: 'El video corto supera el máximo permitido de 15 MB.' };
    }
    if (detected.kind === 'audio' && buffer.length > MAX_AUDIO_SIZE_BYTES) {
      return { ok: false, status: 400, message: 'El archivo de música supera el máximo permitido de 15 MB.' };
    }

    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }

    const storedName = `${crypto.randomUUID()}.${detected.ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, storedName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      return { ok: false, status: 400, message: 'Ruta de destino inválida.' };
    }

    fs.writeFileSync(targetPath, buffer);
    if (isPostgresReady()) {
      void saveMediaToPostgres(storedName, detected.mime, buffer);
    }

    const safeLabel =
      String(filename)
        .replace(/[^a-zA-Z0-9._\-\s]/g, '')
        .trim()
        .slice(0, 60) || storedName;

    const asset: MediaAsset = {
      id: `med-${crypto.randomUUID().slice(0, 8)}`,
      name: safeLabel,
      kind: detected.kind,
      mimeType: detected.mime,
      sizeBytes: buffer.length,
      url: `/uploads/${storedName}`,
      uploadedAt: new Date().toISOString(),
    };
    return { ok: true, asset };
  }

  // Community media upload (photos <= 5 MB, short videos <= 15 MB, audio/music <= 15 MB)
  app.post('/api/community/upload', (req, res) => {
    const { user: sessionUser } = getSession(req);
    const clientKey = sessionUser ? `u:${sessionUser.id}` : `ip:${req.ip || 'unknown'}`;
    const now = Date.now();
    const recent = (communityUploadHits.get(clientKey) || []).filter(
      (ts) => now - ts < COMMUNITY_UPLOAD_WINDOW_MS
    );
    if (recent.length >= COMMUNITY_UPLOAD_MAX_PER_WINDOW) {
      return res.status(429).json({
        message: 'Has subido varios archivos recientemente. Espera unos minutos antes de subir más.',
      });
    }

    const result = processAndSaveMediaUpload(req.body);
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }

    recent.push(now);
    communityUploadHits.set(clientKey, recent);
    return res.status(201).json({ asset: result.asset });
  });

  // Community posts & comments (public)
  app.post('/api/posts', (req, res) => {
    const {
      title = '',
      category = 'Foro',
      body = '',
      authorName = '',
      imageUrl = '',
      videoUrl = '',
      audioUrl = '',
      audioTitle = '',
    } = req.body ?? {};
    const errors = validatePostInput({ title: String(title), body: String(body) });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Revisa el contenido de tu publicación.', errors });
    }
    const cleanImageUrl = normalizeExternalMediaUrl(String(imageUrl || ''));
    const cleanVideoUrl = normalizeExternalMediaUrl(String(videoUrl || ''));
    const cleanAudioUrl = normalizeExternalMediaUrl(String(audioUrl || ''));
    if (
      !isSafeMediaUrl(cleanImageUrl) ||
      !isSafeMediaUrl(cleanVideoUrl) ||
      !isSafeMediaUrl(cleanAudioUrl)
    ) {
      return res.status(400).json({ message: 'URL de archivo multimedia no permitida.' });
    }

    const { user: sessionUser } = getSession(req);
    const cleanTitle = String(title).trim();
    const paragraphs = String(body)
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    const allowedCategories = new Set(['Crónica', 'Anuncio', 'Foro', 'Bitácora']);
    const safeCategory = allowedCategories.has(String(category))
      ? (String(category) as CommunityPost['category'])
      : 'Foro';

    const cleanAudioTitle = String(audioTitle || '').trim().slice(0, 100);

    const newPost: CommunityPost = {
      id: `post-${crypto.randomUUID().slice(0, 8)}`,
      slug: `${slugify(cleanTitle)}-${Date.now().toString(36).slice(-4)}`,
      title: cleanTitle,
      category: safeCategory,
      author: sessionUser ? sessionUser.fullName : String(authorName || 'Miembro de la Tribu').trim(),
      dateLabel: new Intl.DateTimeFormat('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
      readTime: `${Math.max(1, Math.ceil(String(body).split(/\s+/).length / 180))} min`,
      excerpt: paragraphs[0].slice(0, 160),
      body: paragraphs,
      imageUrl: cleanImageUrl || undefined,
      videoUrl: cleanVideoUrl || undefined,
      audioUrl: cleanAudioUrl || undefined,
      audioTitle: cleanAudioUrl ? cleanAudioTitle || 'Audio adjunto' : undefined,
      comments: [],
    };

    db.posts.unshift(newPost);
    saveDatabase(db);

    return res.status(201).json({ post: newPost });
  });

  app.post('/api/posts/:postId/comments', (req, res) => {
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ message: 'Publicación no encontrada.' });

    const { authorName = '', content = '' } = req.body ?? {};
    const { user: sessionUser } = getSession(req);
    const finalAuthor = sessionUser ? sessionUser.fullName : String(authorName).trim();
    const cleanContent = String(content).trim();

    if (finalAuthor.length < 2) {
      return res.status(400).json({ message: 'Ingresa tu nombre para comentar.' });
    }
    if (cleanContent.length < 4) {
      return res.status(400).json({ message: 'Escribe un comentario de al menos 4 caracteres.' });
    }

    const comment = {
      id: `cmt-${crypto.randomUUID().slice(0, 8)}`,
      authorName: finalAuthor,
      content: cleanContent,
      createdAt: new Date().toISOString(),
    };

    post.comments.push(comment);
    saveDatabase(db);

    return res.status(201).json({ comment, post });
  });

  // Public user reviews (Quiénes Somos) — 1 review per registered account; editable only if rating <= 4
  app.post('/api/reviews', (req, res) => {
    const { originCity = 'Pasto, Nariño', expeditionName = '', rating = 5, comment = '' } =
      req.body ?? {};
    const { user: sessionUser } = getSession(req);
    if (!sessionUser?.id) {
      return res.status(401).json({
        message: 'Inicia sesión con tu cuenta registrada para dejar tu reseña.',
      });
    }

    const existing = db.reviews.find((r) => r.authorUserId && r.authorUserId === sessionUser.id);
    if (existing) {
      return res.status(409).json({
        message:
          existing.rating <= 4
            ? 'Tu cuenta ya tiene una reseña registrada. Puedes modificarla desde el botón «Modificar reseña».'
            : 'Tu cuenta ya publicó una reseña. Solo se permite una reseña por cuenta registrada.',
        existingReviewId: existing.id,
      });
    }

    const finalAuthor = sessionUser.fullName;
    const numericRating = Math.round(Number(rating));
    const errors = validateReviewInput({
      authorName: finalAuthor,
      expeditionName: String(expeditionName),
      rating: numericRating,
      comment: String(comment),
    });

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Completa tu reseña.', errors });
    }

    const review: UserReview = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      authorName: finalAuthor,
      originCity: String(originCity || sessionUser.city || 'Nariño').trim(),
      expeditionName: String(expeditionName).trim(),
      rating: numericRating,
      comment: String(comment).trim(),
      dateLabel: new Intl.DateTimeFormat('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
      featured: false,
      authorUserId: sessionUser.id,
    };

    db.reviews.unshift(review);
    saveDatabase(db);
    return res.status(201).json({ review });
  });

  app.patch('/api/reviews/:id', (req, res) => {
    const { user: sessionUser } = getSession(req);
    if (!sessionUser?.id) {
      return res.status(401).json({
        message: 'Inicia sesión con tu cuenta registrada para modificar tu reseña.',
      });
    }

    const reviewId = String(req.params.id || '').trim();
    const existing = db.reviews.find((r) => r.id === reviewId);
    if (!existing) {
      return res.status(404).json({ message: 'Reseña no encontrada.' });
    }

    if (!existing.authorUserId || existing.authorUserId !== sessionUser.id) {
      return res.status(403).json({ message: 'Solo puedes modificar tu propia reseña.' });
    }

    if (existing.rating > 4) {
      return res.status(403).json({
        message: 'Solo puedes modificar tu reseña si su calificación actual es de 4 estrellas o menos.',
      });
    }

    const {
      originCity = existing.originCity,
      expeditionName = existing.expeditionName,
      rating = existing.rating,
      comment = existing.comment,
    } = req.body ?? {};
    const numericRating = Math.round(Number(rating));
    const errors = validateReviewInput({
      authorName: sessionUser.fullName,
      expeditionName: String(expeditionName),
      rating: numericRating,
      comment: String(comment),
    });

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Revisa los campos de tu reseña.', errors });
    }

    existing.authorName = sessionUser.fullName;
    existing.originCity = String(originCity || sessionUser.city || 'Nariño').trim();
    existing.expeditionName = String(expeditionName).trim();
    existing.rating = numericRating;
    existing.comment = String(comment).trim();
    existing.dateLabel = new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date());
    existing.featured = false;

    saveDatabase(db);
    return res.json({ review: existing });
  });

  // Support media upload (photos for receipts <= 5 MB, videos/audio <= 15 MB)
  app.post('/api/support/upload', (req, res) => {
    const { user: sessionUser } = getSession(req);
    const clientKey = sessionUser ? `u:${sessionUser.id}` : `ip:${req.ip || 'unknown'}`;
    const now = Date.now();
    const recent = (communityUploadHits.get(clientKey) || []).filter(
      (ts) => now - ts < COMMUNITY_UPLOAD_WINDOW_MS
    );
    if (recent.length >= COMMUNITY_UPLOAD_MAX_PER_WINDOW) {
      return res.status(429).json({
        message: 'Has subido varios archivos recientemente. Espera unos minutos antes de subir más.',
      });
    }

    const result = processAndSaveMediaUpload(req.body);
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }

    recent.push(now);
    communityUploadHits.set(clientKey, recent);
    return res.status(201).json({ asset: result.asset });
  });

  // Inquiries (Territorio donations + Support drawer direct chat with receipt uploads)
  app.post('/api/inquiries', (req, res) => {
    const {
      source = 'soporte',
      name = '',
      email = '',
      phone = '',
      organization = '',
      topic = '',
      message = '',
      donationAmount = undefined,
      donationCurrency = 'COP',
      urgent = false,
      attachmentUrl = '',
      attachmentKind = '',
      attachmentName = '',
      attachments = undefined,
    } = req.body ?? {};

    const cleanSource: 'territorio' | 'soporte' =
      source === 'territorio' ? 'territorio' : 'soporte';

    const errors = validateInquiryInput({
      name: String(name),
      email: String(email),
      topic: String(topic),
      message: String(message),
      source: cleanSource,
    });

    const cleanDonationCurrency = normalizeDonationCurrency(donationCurrency);
    const parsedDonation = parseDonationAmount(donationAmount, cleanDonationCurrency);
    if (!parsedDonation.ok) {
      errors.donationAmount = parsedDonation.error || 'Ingresa una cantidad válida para donar.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Completa los campos requeridos.', errors });
    }

    const validatedAttachments: InquiryAttachment[] = [];
    const seenAttachmentUrls = new Set<string>();

    if (Array.isArray(attachments)) {
      for (const rawAtt of attachments.slice(0, MAX_DONATION_ATTACHMENTS)) {
        if (!rawAtt || typeof rawAtt !== 'object') continue;
        const attObj = rawAtt as {
          url?: unknown;
          kind?: unknown;
          name?: unknown;
          referenceNumber?: unknown;
        };
        const cleanUrl = normalizeExternalMediaUrl(String(attObj.url || ''));
        if (!cleanUrl) continue;
        if (!isSafeMediaUrl(cleanUrl)) {
          return res.status(400).json({ message: 'URL de comprobante o archivo no permitida.' });
        }
        if (seenAttachmentUrls.has(cleanUrl)) continue;
        seenAttachmentUrls.add(cleanUrl);
        const cleanKind =
          attObj.kind === 'image' || attObj.kind === 'video' || attObj.kind === 'audio'
            ? attObj.kind
            : 'image';
        const cleanRef =
          normalizeReceiptReference(
            typeof attObj.referenceNumber === 'string' ? attObj.referenceNumber : ''
          ) || undefined;
        validatedAttachments.push({
          url: cleanUrl,
          kind: cleanKind,
          name: String(attObj.name || 'Comprobante adjunto').trim().slice(0, 80),
          ...(cleanRef ? { referenceNumber: cleanRef } : {}),
        });
      }
    }

    const cleanSingleAttachmentUrl = normalizeExternalMediaUrl(String(attachmentUrl || ''));
    if (cleanSingleAttachmentUrl && !isSafeMediaUrl(cleanSingleAttachmentUrl)) {
      return res.status(400).json({ message: 'URL de comprobante o archivo no permitida.' });
    }
    if (
      cleanSingleAttachmentUrl &&
      !seenAttachmentUrls.has(cleanSingleAttachmentUrl) &&
      validatedAttachments.length < MAX_DONATION_ATTACHMENTS
    ) {
      seenAttachmentUrls.add(cleanSingleAttachmentUrl);
      const singleKind =
        attachmentKind === 'image' || attachmentKind === 'video' || attachmentKind === 'audio'
          ? attachmentKind
          : 'image';
      validatedAttachments.unshift({
        url: cleanSingleAttachmentUrl,
        kind: singleKind,
        name: String(attachmentName || 'Comprobante adjunto').trim().slice(0, 80),
      });
    }

    const primaryAttachment = validatedAttachments[0];
    const cleanAttachmentUrl = primaryAttachment?.url || '';
    const cleanAttachmentKind = primaryAttachment?.kind;
    const cleanAttachmentName = primaryAttachment?.name;
    const cleanAttachments = validatedAttachments.length > 0 ? validatedAttachments : undefined;

    const cleanName = String(name).trim();
    const cleanTopic = String(topic).trim();
    const cleanMessage = String(message).trim().slice(0, 2000);
    const cleanPhone = String(phone || '').trim().slice(0, 24) || undefined;
    const now = new Date().toISOString();
    const isUrgent =
      Boolean(urgent) ||
      Boolean(cleanAttachmentUrl) ||
      /comprobante|pago|urgente/i.test(cleanTopic);

    const initialMessage: SupportMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'user',
      senderName: cleanName,
      text: cleanMessage,
      attachmentUrl: cleanAttachmentUrl || undefined,
      attachmentKind: cleanAttachmentKind,
      attachmentName: cleanAttachmentName,
      attachments: cleanAttachments,
      createdAt: now,
    };

    const cleanEmail = String(email).trim().toLowerCase();

    // One persistent support chat per user email (never duplicate conversations)
    if (cleanSource === 'soporte') {
      const existing = findUserSupportThreadByEmail(cleanEmail);
      if (existing) {
        const { user: sessionUser } = getSession(req);
        const suppliedToken = String(req.headers['x-support-token'] || '').trim();
        const ownsThread =
          Boolean(sessionUser && sessionUser.email.toLowerCase() === cleanEmail) ||
          Boolean(
            suppliedToken &&
              existing.clientToken &&
              constantTimeStringEqual(suppliedToken, existing.clientToken)
          );

        const history = getInquiryMessages(existing);
        existing.messages = [...history, initialMessage];
        existing.topic = cleanTopic;
        existing.message = cleanMessage;
        if (cleanName) existing.name = cleanName;
        if (cleanPhone) existing.phone = cleanPhone;
        if (cleanAttachmentUrl) {
          existing.attachmentUrl = cleanAttachmentUrl;
          existing.attachmentKind = cleanAttachmentKind;
          existing.attachmentName = cleanAttachmentName;
          existing.attachments = cleanAttachments;
        }
        if (isUrgent) existing.urgent = true;
        existing.unreadByAdmin = true;
        existing.resolved = false;
        existing.lastMessageAt = now;
        if (!existing.clientToken) existing.clientToken = crypto.randomBytes(24).toString('hex');

        db.inquiries = [existing, ...db.inquiries.filter((i) => i.id !== existing.id)];
        saveDatabase(db);
        broadcastSupportEvent('support:new_message', existing, initialMessage);

        if (ownsThread) {
          return res.status(200).json({
            inquiry: toPublicInquiry(existing),
            threadToken: existing.clientToken,
          });
        }
        // Unauthenticated guest writing to an email that already has a private chat:
        // append safely without leaking prior private chat history or threadToken.
        return res.status(201).json({
          inquiry: {
            ...toPublicInquiry(existing),
            messages: [initialMessage],
          },
          requiresLoginForHistory: true,
        });
      }
    }

    const collectedDonationRefs: string[] = [];
    if (cleanSource === 'territorio') {
      const incomingRefs = new Set<string>();
      const rawRefCandidates = [
        ...validatedAttachments.map((a) => a.referenceNumber),
        ...(Array.isArray(req.body?.receiptReferences) ? req.body.receiptReferences : []),
      ];
      for (const rawRef of rawRefCandidates) {
        const canonicalRef = normalizeReceiptReference(
          typeof rawRef === 'string' || typeof rawRef === 'number' ? rawRef : ''
        );
        if (!canonicalRef) continue;
        if (incomingRefs.has(canonicalRef)) {
          return res.status(409).json({
            message: `Adjuntaste el mismo comprobante (Ref. ${canonicalRef}) más de una vez en esta donación.`,
          });
        }
        incomingRefs.add(canonicalRef);
        const dupMatch = findDuplicateReceiptReference({
          referenceNumber: canonicalRef,
          reservations: db.reservations,
          orders: db.orders,
          inquiries: db.inquiries,
        });
        if (dupMatch) {
          return res.status(409).json({
            message: formatDuplicateReceiptMessage(dupMatch),
          });
        }
        collectedDonationRefs.push(canonicalRef);
      }
    }

    const { user: inquirySessionUser } = getSession(req);
    const clientToken = crypto.randomBytes(24).toString('hex');
    const inquiry: StoredInquiry = {
      id: `inq-${crypto.randomUUID().slice(0, 8)}`,
      source: cleanSource,
      firebaseUid: inquirySessionUser ? inquirySessionUser.googleUid || inquirySessionUser.firebaseUid || null : null,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      organization: String(organization || '').trim() || undefined,
      topic: cleanTopic,
      message: cleanMessage,
      donationAmount: parsedDonation.amount,
      donationCurrency: parsedDonation.amount !== undefined ? cleanDonationCurrency : undefined,
      donationPaymentStatus: cleanSource === 'territorio' ? 'Pendiente' : undefined,
      attachmentUrl: cleanAttachmentUrl || undefined,
      attachmentKind: cleanAttachmentKind,
      attachmentName: cleanAttachmentName,
      attachments: cleanAttachments,
      ...(collectedDonationRefs.length > 0 ? { receiptReferences: collectedDonationRefs } : {}),
      urgent: isUrgent,
      unreadByAdmin: true,
      lastMessageAt: now,
      messages: [initialMessage],
      createdAt: now,
      resolved: false,
      clientToken,
    };

    db.inquiries.unshift(inquiry);
    saveDatabase(db);
    broadcastSupportEvent('support:new_inquiry', inquiry, initialMessage);

    return res.status(201).json({ inquiry: toPublicInquiry(inquiry), threadToken: clientToken });
  });

  // Authenticated user's single persistent support chat
  app.get('/api/inquiries/mine', (req, res) => {
    const { user } = getSession(req);
    if (!user) {
      return res.json({ inquiry: null, threadToken: null });
    }
    const existing = findUserSupportThreadByEmail(user.email);
    if (!existing) {
      return res.json({ inquiry: null, threadToken: null });
    }
    if (!existing.clientToken) {
      existing.clientToken = crypto.randomBytes(24).toString('hex');
      saveDatabase(db);
    }
    return res.json({
      inquiry: toPublicInquiry(existing),
      threadToken: existing.clientToken,
    });
  });

  // User direct support thread fetch (authorized by per-thread token OR authenticated owner session)
  app.get('/api/inquiries/:id/thread', (req, res) => {
    const inq = db.inquiries.find((i) => i.id === req.params.id);
    if (!inq) {
      return res.status(404).json({ message: 'Conversación no encontrada.' });
    }
    const { user } = getSession(req);
    const ownsBySession =
      Boolean(user) &&
      String(inq.email || '').trim().toLowerCase() === user!.email.toLowerCase();
    const suppliedToken =
      String(req.headers['x-support-token'] || req.query.token || '').trim();
    const ownsByToken = Boolean(
      inq.clientToken &&
        suppliedToken &&
        constantTimeStringEqual(suppliedToken, inq.clientToken)
    );

    if (!ownsBySession && !ownsByToken) {
      return res.status(403).json({ message: 'Token de conversación inválido.' });
    }
    return res.json({ inquiry: toPublicInquiry(inq) });
  });

  // User follow-up message / receipt photo on existing support thread
  app.post('/api/inquiries/:id/messages', (req, res) => {
    const inq = db.inquiries.find((i) => i.id === req.params.id);
    if (!inq) {
      return res.status(404).json({ message: 'Conversación no encontrada.' });
    }
    const { user } = getSession(req);
    const ownsBySession =
      Boolean(user) &&
      String(inq.email || '').trim().toLowerCase() === user!.email.toLowerCase();
    const suppliedToken = String(req.headers['x-support-token'] || req.body?.token || '').trim();
    const ownsByToken = Boolean(
      inq.clientToken &&
        suppliedToken &&
        constantTimeStringEqual(suppliedToken, inq.clientToken)
    );

    if (!ownsBySession && !ownsByToken) {
      return res.status(403).json({ message: 'No tienes permiso para escribir en este chat.' });
    }

    const { text = '', attachmentUrl = '', attachmentKind = '', attachmentName = '', urgent } =
      req.body ?? {};
    const cleanText = String(text || '').trim().slice(0, 1500);
    const cleanAttachmentUrl = normalizeExternalMediaUrl(String(attachmentUrl || ''));
    if (cleanAttachmentUrl && !isSafeMediaUrl(cleanAttachmentUrl)) {
      return res.status(400).json({ message: 'URL de archivo adjunto no permitida.' });
    }
    if (!cleanText && !cleanAttachmentUrl) {
      return res.status(400).json({ message: 'Escribe un mensaje o adjunta una foto/archivo.' });
    }

    const now = new Date().toISOString();
    const newMsg: SupportMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'user',
      senderName: inq.name,
      text: cleanText || 'Archivo adjunto',
      attachmentUrl: cleanAttachmentUrl || undefined,
      attachmentKind:
        attachmentKind === 'image' || attachmentKind === 'video' || attachmentKind === 'audio'
          ? attachmentKind
          : cleanAttachmentUrl
          ? 'image'
          : undefined,
      attachmentName: cleanAttachmentUrl
        ? String(attachmentName || 'Comprobante adjunto').trim().slice(0, 80)
        : undefined,
      createdAt: now,
    };

    const existing = getInquiryMessages(inq);
    inq.messages = [...existing, newMsg];
    inq.unreadByAdmin = true;
    inq.resolved = false;
    inq.lastMessageAt = now;
    if (urgent === true || Boolean(cleanAttachmentUrl)) {
      inq.urgent = true;
    }

    saveDatabase(db);
    broadcastSupportEvent('support:new_message', inq, newMsg);
    return res.status(201).json({ inquiry: toPublicInquiry(inq), message: newMsg });
  });

  // Public privacy-safe analytics ingestion (visits & dwell time aggregated into daily buckets)
  const analyticsRateHits = new Map<string, number[]>();
  const ALLOWED_ANALYTICS_TYPES: AnalyticsEntityType[] = ['page', 'expedition', 'post', 'product'];
  const MAX_ANALYTICS_BUCKETS = 25000;

  app.post('/api/analytics/track', (req, res) => {
    const clientIp = String(req.ip || req.socket.remoteAddress || 'anon').slice(0, 64);
    const nowMs = Date.now();
    const recent = (analyticsRateHits.get(clientIp) || []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= 120) {
      return res.status(429).json({ ok: false });
    }
    recent.push(nowMs);
    analyticsRateHits.set(clientIp, recent);

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const kind = body.kind === 'dwell' ? 'dwell' : 'visit';
    const rawType = String(body.entityType || '').trim() as AnalyticsEntityType;
    if (!ALLOWED_ANALYTICS_TYPES.includes(rawType)) {
      return res.status(400).json({ ok: false, message: 'Tipo de métrica inválido.' });
    }

    const entityId = String(body.entityId || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 120);
    if (!entityId || entityId.startsWith('/admin')) {
      return res.status(200).json({ ok: true, skipped: true });
    }

    // Resolve canonical entity title when possible so rankings stay accurate even if client sent fallback
    let resolvedTitle = String(body.entityTitle || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 140);
    if (rawType === 'expedition') {
      const found = db.expeditions.find((e) => e.id === entityId);
      if (found) resolvedTitle = found.title;
    } else if (rawType === 'post') {
      const found = db.posts.find((p) => p.id === entityId);
      if (found) resolvedTitle = found.title;
    } else if (rawType === 'product') {
      const found = db.products.find((p) => p.id === entityId);
      if (found) resolvedTitle = found.name;
    }
    if (!resolvedTitle) resolvedTitle = entityId;

    const rawDuration = Math.round(Number(body.durationSec) || 0);
    const durationSec = Math.max(0, Math.min(1800, rawDuration));
    if (kind === 'dwell' && durationSec < 1) {
      return res.status(200).json({ ok: true, skipped: true });
    }

    const dateISO = getTodayISO();
    let bucket = db.analyticsBuckets.find(
      (b) => b.dateISO === dateISO && b.entityType === rawType && b.entityId === entityId
    );
    if (!bucket) {
      bucket = {
        dateISO,
        entityType: rawType,
        entityId,
        entityTitle: resolvedTitle,
        visits: 0,
        totalDurationSec: 0,
        durationSamples: 0,
      };
      db.analyticsBuckets.push(bucket);
      if (db.analyticsBuckets.length > MAX_ANALYTICS_BUCKETS) {
        db.analyticsBuckets.splice(0, db.analyticsBuckets.length - MAX_ANALYTICS_BUCKETS);
      }
    } else if (resolvedTitle) {
      bucket.entityTitle = resolvedTitle;
    }

    if (kind === 'visit') {
      bucket.visits += 1;
    }
    if (durationSec > 0) {
      bucket.totalDurationSec += durationSec;
      bucket.durationSamples += 1;
    }

    saveDatabase(db);
    return res.status(200).json({ ok: true });
  });

  // ============================================================================
  // ADMIN PROTECTED ROUTES (All guarded by requireAdmin)
  // ============================================================================

  app.get('/api/admin/overview', requireAdmin, (req, res) => {
    const session = getSession(req);
    res.json(buildAdminOverview(session));
  });

  app.get('/api/admin/analytics', requireLeader, (_req, res) => {
    res.json({
      analyticsBuckets: db.analyticsBuckets,
      reservations: db.reservations,
      orders: db.orders,
      expeditions: db.expeditions,
      posts: db.posts,
    });
  });

  // Step 1: Request 6-digit verification code sent by email before changing own password (leaders only; hidden for guía)
  app.post('/api/admin/password/request-code', requireLeader, async (req, res) => {
    const session = getSession(req);
    const callerEmail = (session.user?.email || '').trim().toLowerCase();
    if (!callerEmail) {
      return res.status(400).json({ message: 'No se encontró un correo electrónico asociado a tu cuenta.' });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const { hash, salt } = hashPassword(code);
    pendingPasswordCodes.set(callerEmail, {
      email: callerEmail,
      codeHash: hash,
      codeSalt: salt,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    });

    const notification = await sendSecurityEmailNotification({
      toEmail: callerEmail,
      subject: 'Código de verificación para cambiar tu contraseña · Nariño Tribu',
      message: `Recibimos una solicitud para cambiar la contraseña de tu cuenta (${callerEmail}) en el Panel de Nariño Tribu. Usa este código de 6 dígitos (válido por 10 minutos) para verificar y confirmar el cambio.`,
      verificationCode: code,
    });

    return res.json({
      ok: true,
      toEmail: callerEmail,
      deliveryMode: notification.deliveryMode,
      expiresInMinutes: 10,
      notification,
      securityNotifications: getCallerSecurityNotifications(callerEmail),
    });
  });

  async function applyVerifiedOwnPasswordChange(
    req: express.Request,
    res: express.Response
  ) {
    const session = getSession(req);
    const callerEmail = (session.user?.email || '').trim().toLowerCase();
    const { password = '', confirmPassword = '', verificationCode = '' } = req.body ?? {};
    const pwd = String(password);
    const code = String(verificationCode || '').trim();

    if (!callerEmail) {
      return res.status(400).json({ message: 'No se encontró un correo electrónico asociado a tu cuenta.' });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({
        message: 'Ingresa el código de verificación de 6 dígitos enviado a tu correo.',
      });
    }
    if (pwd.length < 8) {
      return res.status(400).json({ message: 'La nueva contraseña debe tener al menos 8 caracteres.' });
    }
    if (pwd !== String(confirmPassword)) {
      return res.status(400).json({ message: 'Las contraseñas no coinciden.' });
    }

    const pending = pendingPasswordCodes.get(callerEmail);
    if (!pending) {
      return res.status(400).json({
        message: 'Primero solicita el código de verificación a tu correo antes de confirmar el cambio.',
      });
    }
    if (Date.now() > pending.expiresAt) {
      pendingPasswordCodes.delete(callerEmail);
      return res.status(400).json({
        message: 'El código de verificación expiró. Solicita uno nuevo a tu correo.',
      });
    }
    if (pending.attempts >= 5) {
      pendingPasswordCodes.delete(callerEmail);
      return res.status(429).json({
        message: 'Demasiados intentos fallidos. Solicita un nuevo código de verificación.',
      });
    }

    if (!verifyPassword(code, pending.codeSalt, pending.codeHash)) {
      pending.attempts += 1;
      return res.status(400).json({
        message: 'Código de verificación incorrecto. Revisa la notificación enviada a tu correo.',
      });
    }

    pendingPasswordCodes.delete(callerEmail);

    const { hash, salt } = hashPassword(pwd);
    const nowIso = new Date().toISOString();

    // Update ONLY the authenticated caller's own password
    if (session.adminRole === 'principal' && callerEmail === INITIAL_ADMIN_EMAIL) {
      db.adminAuth = {
        passwordHash: hash,
        passwordSalt: salt,
        claimedAt: nowIso,
      };
    }

    const acct = db.adminAccounts.find((a) => a.email.toLowerCase() === callerEmail);
    if (acct) {
      acct.passwordHash = hash;
      acct.passwordSalt = salt;
      acct.hasPassword = true;
      acct.updatedAt = nowIso;
    }

    const userRec = db.users.find((u) => u.email.toLowerCase() === callerEmail);
    if (userRec) {
      userRec.passwordHash = hash;
      userRec.passwordSalt = salt;
    }

    saveDatabase(db);

    const confirmationNotification = await sendSecurityEmailNotification({
      toEmail: callerEmail,
      subject: 'Confirmación de cambio de contraseña · Nariño Tribu',
      message: `Tu contraseña de acceso para ${callerEmail} fue actualizada correctamente el ${new Date(nowIso).toLocaleString('es-CO')}.`,
    });

    return res.json({
      ok: true,
      hasOwnPassword: true,
      hasLocalPassword: Boolean(db.adminAuth),
      notification: confirmationNotification,
      securityNotifications: getCallerSecurityNotifications(callerEmail),
    });
  }

  // Step 2: Confirm own password change with 6-digit email verification code (leaders only)
  app.put('/api/admin/password/confirm', requireLeader, (req, res) => {
    void applyVerifiedOwnPasswordChange(req, res);
  });

  // Backwards-compatible endpoint also requires the verified email code (leaders only)
  app.put('/api/admin/password', requireLeader, (req, res) => {
    void applyVerifiedOwnPasswordChange(req, res);
  });

  // Legacy member request endpoints disabled: role invitations are initiated exclusively by Principal admins
  app.get('/api/staff-requests/mine', (req, res) => {
    const session = getSession(req);
    if (!session.user) {
      return res.status(401).json({ message: 'Inicia sesión para continuar.' });
    }
    return res.json({
      requests: [],
      isAlreadyStaff: session.isAdmin,
      adminRole: session.adminRole,
    });
  });

  app.post('/api/staff-requests', (_req, res) => {
    return res.status(403).json({
      message:
        'Las solicitudes de cargo fueron deshabilitadas. El Administrador Principal te enviará una invitación directa a tu perfil si desea asignarte un rol.',
    });
  });

  // Authenticated member: list invitations sent to own registered email
  app.get('/api/staff-invitations/mine', (req, res) => {
    const session = getSession(req);
    if (!session.user) {
      return res.status(401).json({ message: 'Inicia sesión para consultar tus invitaciones.' });
    }
    const cleanEmail = session.user.email.trim().toLowerCase();
    const invitations = db.staffInvitations
      .filter((inv) => inv.email.toLowerCase() === cleanEmail)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.json({
      invitations,
      isAlreadyStaff: session.isAdmin,
      adminRole: session.adminRole,
    });
  });

  // Authenticated member: accept or reject an invitation sent by Principal
  app.post('/api/staff-invitations/:id/respond', async (req, res) => {
    const session = getSession(req);
    if (!session.user) {
      return res.status(401).json({ message: 'Debes iniciar sesión para responder esta invitación.' });
    }
    const cleanEmail = session.user.email.trim().toLowerCase();
    const invId = String(req.params.id || '').trim();
    const invite = db.staffInvitations.find((inv) => inv.id === invId);
    if (!invite) {
      return res.status(404).json({ message: 'Invitación no encontrada.' });
    }
    if (invite.email.toLowerCase() !== cleanEmail) {
      return res.status(403).json({ message: 'Esta invitación pertenece a otra cuenta.' });
    }
    if (invite.status !== 'pending') {
      return res.status(409).json({ message: 'Esta invitación ya fue respondida o cancelada.' });
    }

    const decision =
      req.body?.decision === 'accept'
        ? 'accept'
        : req.body?.decision === 'reject'
        ? 'reject'
        : null;
    if (!decision) {
      return res.status(400).json({ message: 'Indica una respuesta válida (accept o reject).' });
    }

    const nowIso = new Date().toISOString();
    invite.status = decision === 'accept' ? 'accepted' : 'rejected';
    invite.respondedAt = nowIso;

    let updatedActiveAdmin: StoredAdminAccount | null = null;
    let sessionToken: string | undefined;

    if (decision === 'accept') {
      const targetRole: StaffInvitationRole =
        invite.role === 'principal' || invite.role === 'sub_principal' || invite.role === 'guia'
          ? invite.role
          : 'guia';
      const supportsGuideLink = targetRole === 'guia';
      const existingAcct = db.adminAccounts.find((a) => a.email.toLowerCase() === cleanEmail);
      const matchingUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (existingAcct) {
        existingAcct.role = targetRole;
        existingAcct.active = true;
        existingAcct.fullName = matchingUser?.fullName || existingAcct.fullName || invite.fullName;
        existingAcct.linkedGuideId = supportsGuideLink ? invite.linkedGuideId ?? null : null;
        existingAcct.updatedAt = nowIso;
        updatedActiveAdmin = existingAcct;
      } else {
        updatedActiveAdmin = {
          email: cleanEmail,
          fullName: matchingUser?.fullName || invite.fullName || cleanEmail.split('@')[0],
          role: targetRole,
          active: true,
          linkedGuideId: supportsGuideLink ? invite.linkedGuideId ?? null : null,
          hasPassword: Boolean(matchingUser?.passwordHash && !matchingUser?.googleUid),
          passwordHash: matchingUser?.passwordHash || undefined,
          passwordSalt: matchingUser?.passwordSalt || undefined,
          addedAt: nowIso,
          updatedAt: nowIso,
        };
        db.adminAccounts.push(updatedActiveAdmin);
      }
      db.revokedAdminEmails = (db.revokedAdminEmails || []).filter(
        (e) => e.toLowerCase() !== cleanEmail
      );
      syncLegacyAdminEmails(db);
      for (const u of db.users) {
        if (u.email.toLowerCase() === cleanEmail) {
          u.role = 'admin';
          u.adminRole = targetRole;
          u.linkedGuideId = updatedActiveAdmin.linkedGuideId ?? null;
        }
      }
      sessionToken = setSessionCookie(req, res, session.user.id, 'admin');
    }

    saveDatabase(db);
    broadcastAdminEvent({
      type: 'staff_invitation:updated',
      invitation: invite,
    });

    const roleName = getAdminRoleLabel(invite.role);
    await sendSecurityEmailNotification({
      toEmail: invite.invitedBy || INITIAL_ADMIN_EMAIL,
      subject:
        decision === 'accept'
          ? `${invite.fullName} aceptó el cargo de ${roleName}`
          : `${invite.fullName} rechazó el cargo de ${roleName}`,
      message:
        decision === 'accept'
          ? `${invite.fullName} (${cleanEmail}) aceptó tu invitación y ya tiene acceso activo como ${roleName}.`
          : `${invite.fullName} (${cleanEmail}) rechazó la invitación al cargo de ${roleName}.`,
    }).catch(() => {});

    const invitations = db.staffInvitations
      .filter((inv) => inv.email.toLowerCase() === cleanEmail)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const freshUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail) || session.user;
    return res.json({
      invitation: invite,
      invitations,
      ...(decision === 'accept' && updatedActiveAdmin
        ? {
            user: toPublicUser(freshUser, updatedActiveAdmin),
            sessionToken,
            adminOverview: buildAdminOverview({
              user: freshUser,
              isAdmin: true,
              adminRole: updatedActiveAdmin.role,
              adminAccount: updatedActiveAdmin,
            }),
          }
        : {}),
    });
  });

  // Principal ONLY: Send a role invitation to a registered email (shown inside their profile)
  app.post('/api/admin/staff-invitations', requirePrincipal, async (req, res) => {
    const session = getSession(req);
    const actorEmail = (session.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const actorName = session.user?.fullName || 'Administrador Principal';
    const b = req.body ?? {};
    const rawEmail = String(b.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({ message: 'Ingresa un correo electrónico válido.' });
    }
    if (b.role !== 'guia' && b.role !== 'sub_principal' && b.role !== 'principal') {
      return res.status(400).json({
        message: 'Selecciona un cargo válido: Líder de Expedición, Sub-Principal o Administrador Principal.',
      });
    }
    const role: StaffInvitationRole = b.role;
    const permCheck = canManageStaffAccount({
      actorRole: 'principal',
      actorEmail,
      targetEmail: rawEmail,
      action: 'create',
      nextRole: role,
      primaryEmail: INITIAL_ADMIN_EMAIL,
    });
    if (!permCheck.allowed) {
      return res.status(403).json({ message: permCheck.reason });
    }

    const existingStaff = db.adminAccounts.find(
      (a) => a.email.toLowerCase() === rawEmail && a.active
    );
    if (existingStaff) {
      return res.status(409).json({
        message:
          'Este correo ya tiene un cargo activo en el equipo. Puedes cambiar su rol directamente en la lista.',
      });
    }

    const linkedGuideIdRaw =
      role === 'guia' && typeof b.linkedGuideId === 'string' && b.linkedGuideId.trim()
        ? b.linkedGuideId.trim()
        : null;
    if (linkedGuideIdRaw && !db.guides.some((g) => g.id === linkedGuideIdRaw)) {
      return res.status(400).json({ message: 'El perfil de líder de expedición seleccionado no existe.' });
    }

    const message = typeof b.message === 'string' ? b.message.trim().slice(0, 400) : '';
    const matchingUser = db.users.find((u) => u.email.toLowerCase() === rawEmail);
    const nowIso = new Date().toISOString();

    // Cancel any previous pending invite for the same email so only the newest invite is active
    for (const prev of db.staffInvitations) {
      if (prev.email.toLowerCase() === rawEmail && prev.status === 'pending') {
        prev.status = 'cancelled';
        prev.respondedAt = nowIso;
      }
    }

    const invitation: StaffInvitation = {
      id: `sinv-${crypto.randomUUID().slice(0, 8)}`,
      email: rawEmail,
      fullName:
        typeof b.fullName === 'string' && b.fullName.trim()
          ? b.fullName.trim().slice(0, 80)
          : matchingUser?.fullName || rawEmail.split('@')[0],
      role,
      linkedGuideId: linkedGuideIdRaw,
      ...(message ? { message } : {}),
      invitedBy: actorEmail,
      invitedByName: actorName,
      status: 'pending',
      createdAt: nowIso,
    };

    db.staffInvitations.unshift(invitation);
    db.staffInvitations = db.staffInvitations.slice(0, 200);
    saveDatabase(db);

    broadcastAdminEvent({
      type: 'staff_invitation:created',
      invitation,
    });

    await sendSecurityEmailNotification({
      toEmail: rawEmail,
      subject: `Invitación al cargo de ${getAdminRoleLabel(role)} · Nariño Tribu`,
      message: `${actorName} (${actorEmail}) te invitó a ocupar el cargo de ${getAdminRoleLabel(role)}. Ingresa a tu perfil en Mi Tribu para aceptar o rechazar la invitación.${message ? ` Mensaje: "${message}"` : ''}`,
    }).catch(() => {});

    const sortedInvitations = [...db.staffInvitations].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return res.status(201).json({
      invitation,
      staffInvitations: sortedInvitations,
    });
  });

  // Principal ONLY: Cancel a pending invitation
  app.delete('/api/admin/staff-invitations/:id', requirePrincipal, (req, res) => {
    const invId = String(req.params.id || '').trim();
    const invite = db.staffInvitations.find((inv) => inv.id === invId);
    if (!invite) {
      return res.status(404).json({ message: 'Invitación no encontrada.' });
    }
    if (invite.status !== 'pending') {
      return res.status(409).json({ message: 'Solo se pueden cancelar invitaciones pendientes.' });
    }
    invite.status = 'cancelled';
    invite.respondedAt = new Date().toISOString();
    saveDatabase(db);
    broadcastAdminEvent({
      type: 'staff_invitation:updated',
      invitation: invite,
    });
    const sortedInvitations = [...db.staffInvitations].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return res.json({ staffInvitations: sortedInvitations });
  });

  // Principal ONLY: Block a user/person by their cédula (documentId)
  app.post('/api/admin/blocked-documents', requirePrincipal, (req, res) => {
    const session = getSession(req);
    const actorEmail = (session.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const b = req.body ?? {};
    const rawDoc = String(b.documentId || '').trim();
    const normalized = normalizeBlockedDocumentId(rawDoc);
    if (normalized.length < 4) {
      return res.status(400).json({
        message: 'Ingresa un número de cédula o documento válido (mínimo 4 caracteres).',
      });
    }

    const founderUser = db.users.find((u) => u.email.toLowerCase() === INITIAL_ADMIN_EMAIL);
    if (founderUser?.documentId && normalizeBlockedDocumentId(founderUser.documentId) === normalized) {
      return res.status(403).json({
        message: 'No es posible bloquear la cédula del Administrador Principal fundador.',
      });
    }
    if (session.user?.documentId && normalizeBlockedDocumentId(session.user.documentId) === normalized) {
      return res.status(403).json({
        message: 'No puedes bloquear tu propio número de cédula.',
      });
    }

    const existing = db.blockedDocuments.find((e) => e.documentIdNormalized === normalized);
    if (existing) {
      return res.status(409).json({ message: 'Este número de cédula ya está bloqueado.' });
    }

    const matchedUser = db.users.find(
      (u) => u.documentId && normalizeBlockedDocumentId(u.documentId) === normalized
    );
    const entry: BlockedDocumentEntry = {
      documentIdNormalized: normalized,
      documentIdDisplay: rawDoc.slice(0, 40),
      fullName:
        typeof b.fullName === 'string' && b.fullName.trim()
          ? b.fullName.trim().slice(0, 80)
          : matchedUser?.fullName,
      email:
        typeof b.email === 'string' && b.email.trim()
          ? b.email.trim().toLowerCase().slice(0, 120)
          : matchedUser?.email,
      reason:
        typeof b.reason === 'string' && b.reason.trim()
          ? b.reason.trim().slice(0, 240)
          : undefined,
      blockedByEmail: actorEmail,
      blockedAt: new Date().toISOString(),
    };

    if (matchedUser) {
      matchedUser.disabled = true;
      matchedUser.disabledAt = entry.blockedAt;
    }

    db.blockedDocuments.unshift(entry);
    saveDatabase(db);
    broadcastAdminEvent({
      type: 'blocked_document:updated',
      blockedDocuments: db.blockedDocuments,
    });
    return res.status(201).json({
      blockedDocument: entry,
      blockedDocuments: db.blockedDocuments,
    });
  });

  // Principal ONLY: Unblock a cédula
  app.delete('/api/admin/blocked-documents/:normalizedDocId', requirePrincipal, (req, res) => {
    const targetNorm = normalizeBlockedDocumentId(
      decodeURIComponent(String(req.params.normalizedDocId || ''))
    );
    const before = db.blockedDocuments.length;
    db.blockedDocuments = db.blockedDocuments.filter(
      (e) => e.documentIdNormalized !== targetNorm
    );
    if (db.blockedDocuments.length === before) {
      return res.status(404).json({ message: 'Esa cédula no se encuentra bloqueada.' });
    }
    saveDatabase(db);
    broadcastAdminEvent({
      type: 'blocked_document:updated',
      blockedDocuments: db.blockedDocuments,
    });
    return res.json({ blockedDocuments: db.blockedDocuments });
  });

  // Leader (Principal or Sub-Principal): Mark newly registered users banner as seen
  app.post('/api/admin/users/mark-seen', requireLeader, (_req, res) => {
    db.lastSeenNewUsersAt = new Date().toISOString();
    saveDatabase(db);
    return res.json({
      lastSeenNewUsersAt: db.lastSeenNewUsersAt,
      newRegistrationsCount: 0,
    });
  });

  // Leader (Principal or Sub-Principal): Delete one saved consent version of a user
  app.delete(
    '/api/admin/users/:userId/consent-versions/:versionId',
    requireLeader,
    (req, res) => {
      const userId = String(req.params.userId || '').trim();
      const versionId = String(req.params.versionId || '').trim();
      if (!userId || !versionId) {
        return res.status(400).json({ message: 'Identificador de usuario o versión inválido.' });
      }
      const targetUser = db.users.find((u) => u.id === userId);
      if (!targetUser) {
        return res.status(404).json({ message: 'Usuario no encontrado.' });
      }
      const existingVersions = Array.isArray(targetUser.consentVersions)
        ? targetUser.consentVersions
        : [];
      const targetVersion = existingVersions.find((v) => v.id === versionId);
      if (!targetVersion) {
        return res.status(404).json({ message: 'La versión del consentimiento no existe.' });
      }
      if (existingVersions.length <= 1) {
        return res.status(400).json({
          message: 'Debe permanecer al menos una versión del consentimiento registrada.',
        });
      }

      const sortedBefore = [...existingVersions].sort((a, b) => b.version - a.version);
      const wasLatest = sortedBefore[0]?.id === versionId;
      const remaining = existingVersions
        .filter((v) => v.id !== versionId)
        .sort((a, b) => a.version - b.version);

      targetUser.consentVersions = remaining;

      if (wasLatest && remaining.length > 0) {
        const nextLatest = remaining[remaining.length - 1];
        targetUser.consentAcceptedAt = nextLatest.signedAt;
        targetUser.consentSignatureDataUrl = nextLatest.signatureDataUrl;
        targetUser.fullName = nextLatest.fullName || targetUser.fullName;
        targetUser.documentType = nextLatest.documentType || targetUser.documentType;
        targetUser.documentId = nextLatest.documentId || targetUser.documentId;
        targetUser.documentIssuePlace =
          nextLatest.documentIssuePlace || targetUser.documentIssuePlace;
        targetUser.birthDate = nextLatest.birthDate || targetUser.birthDate;
        targetUser.age = nextLatest.age ?? targetUser.age;
        targetUser.phone = nextLatest.phone || targetUser.phone;
        targetUser.eps = nextLatest.eps || targetUser.eps;
        targetUser.bloodType = nextLatest.bloodType || targetUser.bloodType;
        targetUser.medicalConditions = nextLatest.medicalConditions;
        targetUser.emergencyContactName =
          nextLatest.emergencyContactName || targetUser.emergencyContactName;
        targetUser.emergencyPhone = nextLatest.emergencyPhone || targetUser.emergencyPhone;
        targetUser.city = nextLatest.city || targetUser.city;
      }

      saveDatabase(db);
      const updatedPublicUser = toPublicUser(
        targetUser,
        findActiveAdminAccount(db, targetUser.email)
      );
      return res.json({
        user: updatedPublicUser,
        users: db.users.map((u) => toPublicUser(u, findActiveAdminAccount(db, u.email))),
        deletedVersionId: versionId,
        deletedVersionNumber: targetVersion.version,
      });
    }
  );

  // Principal ONLY: Add a Principal (full access), Sub-Principal, or Guía profile
  app.post('/api/admin/admins', requirePrincipal, (req, res) => {
    const session = getSession(req);
    const actorEmail = (session.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const b = req.body ?? {};
    const rawEmail = String(b.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({ message: 'Ingresa un correo electrónico válido.' });
    }

    const requestedRole: AdminRole =
      b.role === 'guia'
        ? 'guia'
        : b.role === 'principal'
        ? 'principal'
        : 'sub_principal';
    const permCheck = canManageStaffAccount({
      actorRole: 'principal',
      actorEmail,
      targetEmail: rawEmail,
      action: 'create',
      nextRole: requestedRole,
      primaryEmail: INITIAL_ADMIN_EMAIL,
    });
    if (!permCheck.allowed) {
      return res.status(403).json({ message: permCheck.reason });
    }

    if (db.adminAccounts.some((a) => a.email.toLowerCase() === rawEmail)) {
      return res.status(409).json({ message: 'Ese correo ya está registrado en el equipo.' });
    }

    const initialPassword = typeof b.initialPassword === 'string' ? b.initialPassword : '';
    if (initialPassword && initialPassword.length < 8) {
      return res.status(400).json({
        message: 'La contraseña inicial debe tener al menos 8 caracteres (o déjala vacía para acceso con Google).',
      });
    }

    const linkedGuideIdRaw =
      typeof b.linkedGuideId === 'string' && b.linkedGuideId.trim()
        ? b.linkedGuideId.trim()
        : null;
    if (linkedGuideIdRaw && !db.guides.some((g) => g.id === linkedGuideIdRaw)) {
      return res.status(400).json({ message: 'El perfil de líder de expedición seleccionado no existe.' });
    }

    const matchingUser = db.users.find((u) => u.email.toLowerCase() === rawEmail);
    const creds = initialPassword ? hashPassword(initialPassword) : null;
    const nowIso = new Date().toISOString();
    const fullName =
      typeof b.fullName === 'string' && b.fullName.trim()
        ? b.fullName.trim().slice(0, 80)
        : matchingUser?.fullName || rawEmail.split('@')[0];

    const newAcct: StoredAdminAccount = {
      email: rawEmail,
      fullName,
      role: requestedRole,
      active: b.active !== false,
      linkedGuideId:
        requestedRole === 'guia' ? linkedGuideIdRaw : null,
      hasPassword: Boolean(creds || (matchingUser?.passwordHash && !matchingUser?.googleUid)),
      passwordHash: creds?.hash || matchingUser?.passwordHash || undefined,
      passwordSalt: creds?.salt || matchingUser?.passwordSalt || undefined,
      addedAt: nowIso,
      updatedAt: nowIso,
    };

    db.adminAccounts.push(newAcct);
    db.revokedAdminEmails = (db.revokedAdminEmails || []).filter(
      (e) => e.toLowerCase() !== rawEmail
    );
    syncLegacyAdminEmails(db);

    for (const u of db.users) {
      if (u.email.toLowerCase() === rawEmail) {
        u.role = newAcct.active ? 'admin' : 'member';
        if (creds) {
          u.passwordHash = creds.hash;
          u.passwordSalt = creds.salt;
        }
      }
    }

    // Auto-resolve any pending access request for this email
    for (const reqItem of db.staffAccessRequests) {
      if (reqItem.email.toLowerCase() === rawEmail && reqItem.status === 'pending') {
        reqItem.status = 'approved';
        reqItem.assignedRole = requestedRole;
        reqItem.reviewedAt = nowIso;
        reqItem.reviewedBy = actorEmail;
      }
    }

    saveDatabase(db);
    const sortedRequests = [...db.staffAccessRequests].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return res.status(201).json({
      adminEmails: db.adminEmails,
      adminAccounts: db.adminAccounts.map((a) => toPublicAdminAccount(a, db)),
      staffAccessRequests: sortedRequests,
      pendingStaffRequestsCount: sortedRequests.filter((r) => r.status === 'pending').length,
    });
  });

  // Principal ONLY: Activate/deactivate, change role (including granting Principal full access), assign guide profile, or set initial password
  app.patch('/api/admin/admins/:email', requirePrincipal, (req, res) => {
    const session = getSession(req);
    const actorEmail = (session.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
    if (!targetEmail) {
      return res.status(400).json({ message: 'Correo inválido.' });
    }

    const b = req.body ?? {};
    const requestedRole =
      b.role === 'principal' ||
      b.role === 'sub_principal' ||
      b.role === 'guia'
        ? (b.role as AdminRole)
        : undefined;

    const permCheck = canManageStaffAccount({
      actorRole: 'principal',
      actorEmail,
      targetEmail,
      action: b.active !== undefined ? 'toggle_active' : 'update',
      nextRole: requestedRole,
      primaryEmail: INITIAL_ADMIN_EMAIL,
    });
    if (!permCheck.allowed) {
      return res.status(403).json({ message: permCheck.reason });
    }

    const target = db.adminAccounts.find((a) => a.email.toLowerCase() === targetEmail);
    if (!target) {
      return res.status(404).json({ message: 'Perfil no encontrado en el equipo.' });
    }

    if (typeof b.fullName === 'string' && b.fullName.trim()) {
      target.fullName = b.fullName.trim().slice(0, 80);
    }
    if (requestedRole) {
      target.role = requestedRole;
      if (requestedRole !== 'guia') {
        target.linkedGuideId = null;
      }
    }
    if (typeof b.active === 'boolean') {
      target.active = b.active;
    }
    if (b.linkedGuideId !== undefined && target.role === 'guia') {
      const nextGuideId =
        typeof b.linkedGuideId === 'string' && b.linkedGuideId.trim()
          ? b.linkedGuideId.trim()
          : null;
      if (nextGuideId && !db.guides.some((g) => g.id === nextGuideId)) {
        return res.status(400).json({ message: 'El perfil de líder de expedición seleccionado no existe.' });
      }
      target.linkedGuideId = nextGuideId;
    }
    if (typeof b.initialPassword === 'string' && b.initialPassword.length > 0) {
      if (b.initialPassword.length < 8) {
        return res.status(400).json({
          message: 'La contraseña debe tener al menos 8 caracteres.',
        });
      }
      const creds = hashPassword(b.initialPassword);
      target.passwordHash = creds.hash;
      target.passwordSalt = creds.salt;
      target.hasPassword = true;
      for (const u of db.users) {
        if (u.email.toLowerCase() === targetEmail) {
          u.passwordHash = creds.hash;
          u.passwordSalt = creds.salt;
        }
      }
    }

    target.updatedAt = new Date().toISOString();
    syncLegacyAdminEmails(db);

    for (const u of db.users) {
      if (u.email.toLowerCase() === targetEmail) {
        u.role = target.active ? 'admin' : 'member';
      }
    }

    saveDatabase(db);
    return res.json({
      adminEmails: db.adminEmails,
      adminAccounts: db.adminAccounts.map((a) => toPublicAdminAccount(a, db)),
    });
  });

  // Principal ONLY: Remove a non-founder profile (cannot remove founder or self)
  app.delete('/api/admin/admins/:email', requirePrincipal, (req, res) => {
    const session = getSession(req);
    const actorEmail = (session.user?.email || INITIAL_ADMIN_EMAIL).trim().toLowerCase();
    const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
    if (!targetEmail) {
      return res.status(400).json({ message: 'Correo inválido.' });
    }
    const permCheck = canManageStaffAccount({
      actorRole: 'principal',
      actorEmail,
      targetEmail,
      action: 'delete',
      primaryEmail: INITIAL_ADMIN_EMAIL,
    });
    if (!permCheck.allowed) {
      return res.status(403).json({ message: permCheck.reason });
    }

    const beforeLen = db.adminAccounts.length;
    db.adminAccounts = db.adminAccounts.filter((a) => a.email.toLowerCase() !== targetEmail);
    if (db.adminAccounts.length === beforeLen) {
      return res.status(404).json({ message: 'Ese correo no está en la lista del equipo.' });
    }

    db.revokedAdminEmails = Array.from(
      new Set([...(db.revokedAdminEmails || []).map((e) => e.toLowerCase()), targetEmail])
    );
    syncLegacyAdminEmails(db);
    for (const u of db.users) {
      if (u.email.toLowerCase() === targetEmail) {
        u.role = 'member';
      }
    }
    saveDatabase(db);
    return res.json({
      adminEmails: db.adminEmails,
      adminAccounts: db.adminAccounts.map((a) => toPublicAdminAccount(a, db)),
    });
  });

  // Admin: Expeditions CRUD
  app.post('/api/admin/expeditions', requireEditorOrLeader, (req, res) => {
    const b = req.body ?? {};
    const title = String(b.title || '').trim();
    if (title.length < 4) {
      return res.status(400).json({ message: 'El nombre de la expedición es obligatorio.' });
    }
    const imageUrl = normalizeExternalMediaUrl(
      String(b.imageUrl || '/src/assets/images/exp_galeras_paramo_1796165936958.jpg')
    );
    const videoUrl = normalizeExternalMediaUrl(String(b.videoUrl || ''));
    if (!isSafeMediaUrl(imageUrl) || !isSafeMediaUrl(videoUrl)) {
      return res.status(400).json({ message: 'URL de imagen o video no permitida. Usa enlaces https:// seguros.' });
    }

    const mediaGallery: ExpeditionMediaItem[] = [];
    if (Array.isArray(b.mediaGallery)) {
      for (const rawItem of b.mediaGallery.slice(0, 12)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        const normUrl = normalizeExternalMediaUrl(String(item.url || ''));
        if (!normUrl) continue;
        if (!isSafeMediaUrl(normUrl)) {
          return res.status(400).json({
            message: 'Uno de los enlaces multimedia o de redes sociales no es una URL https:// válida.',
          });
        }
        const rawKind = String(item.kind || 'auto');
        const kind: ExpeditionMediaItem['kind'] =
          rawKind === 'image' || rawKind === 'video' || rawKind === 'social' ? rawKind : 'auto';
        const itemTitle = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
        mediaGallery.push({
          id:
            typeof item.id === 'string' && item.id.trim()
              ? item.id.trim().slice(0, 60)
              : `med-${crypto.randomUUID().slice(0, 8)}`,
          url: normUrl,
          kind,
          title: itemTitle || undefined,
        });
      }
    }

    const guide = db.guides.find((g) => g.id === b.guideId) || db.guides[0];
    const totalSpots = Math.max(1, Math.floor(Number(b.totalSpots) || 12));
    const availableSpots = Math.min(totalSpots, Math.max(0, Math.floor(Number(b.availableSpots ?? totalSpots))));
    if (Array.isArray(b.departures)) {
      const seenDates = new Set<string>();
      for (const item of b.departures) {
        const dIso = String(item?.dateISO || '').trim();
        if (dIso) {
          if (seenDates.has(dIso)) {
            return res.status(400).json({
              message: `No repitas la misma fecha de salida (${dIso}).`,
            });
          }
          seenDates.add(dIso);
        }
      }
    }
    const normalizedDepartures = normalizeExpeditionDepartures(
      Array.isArray(b.departures)
        ? b.departures.map((d: Record<string, unknown>) => ({
            id: typeof d?.id === 'string' && d.id.trim() ? d.id.trim() : `dep-${crypto.randomUUID().slice(0, 8)}`,
            dateISO: String(d?.dateISO || '').trim(),
            dateLabel: String(d?.dateLabel || '').trim(),
            totalSpots: Number(d?.totalSpots) || totalSpots,
            availableSpots: d?.availableSpots !== undefined ? Number(d.availableSpots) : Number(d?.totalSpots) || totalSpots,
          }))
        : undefined,
      {
        dateISO: String(b.dateISO || '2027-02-14').trim(),
        dateLabel: String(b.dateLabel || '14 Feb 2027').trim(),
        totalSpots,
        availableSpots,
      }
    );

    if (Array.isArray(b.groupDiscountTiers)) {
      const seenMins = new Set<number>();
      for (const item of b.groupDiscountTiers) {
        const minVal = Number(item?.minSpots);
        if (Number.isInteger(minVal) && minVal >= 2) {
          if (seenMins.has(minVal)) {
            return res.status(400).json({
              message: `No repitas la misma cantidad mínima de cupos (${minVal}) en los niveles de descuento.`,
            });
          }
          seenMins.add(minVal);
        }
      }
    }
    const discountTiers = normalizeGroupDiscountTiers(
      b.groupDiscountTiers,
      b.groupDiscountMinSpots,
      b.groupDiscountPercent
    );
    const minorRule = normalizeMinorDiscountRule(b.minorDiscountPercent, b.minorMaxAge);
    const mealCfg = normalizeExpeditionMealConfig(
      b.mealEnabled !== undefined ? b.mealEnabled : false,
      b.mealOptions
    );

    const exp: Expedition = syncExpeditionSummaryFromDepartures({
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      slug: `${slugify(title)}-${Date.now().toString(36).slice(-3)}`,
      title,
      subtitle: String(b.subtitle || 'Ruta de ecoturismo comunitario en Nariño').trim(),
      ecosystem: (['Páramo', 'Volcán', 'Laguna', 'Bosque de Niebla', 'Cañón'].includes(b.ecosystem)
        ? b.ecosystem
        : 'Páramo') as Expedition['ecosystem'],
      municipality: String(b.municipality || 'Pasto, Nariño').trim(),
      altitudeMeters: Math.max(0, Math.floor(Number(b.altitudeMeters) || 2800)),
      duration: String(b.duration || '1 día · 8 horas').trim(),
      difficulty: (['Baja', 'Media', 'Alta'].includes(b.difficulty)
        ? b.difficulty
        : 'Media') as Expedition['difficulty'],
      dateISO: normalizedDepartures[0].dateISO,
      dateLabel: normalizedDepartures[0].dateLabel,
      priceCOP: Math.max(0, Math.floor(Number(b.priceCOP) || 160000)),
      totalSpots: normalizedDepartures[0].totalSpots,
      availableSpots: normalizedDepartures[0].availableSpots,
      departures: normalizedDepartures,
      groupDiscountTiers: discountTiers,
      groupDiscountMinSpots: discountTiers[0] ? discountTiers[0].minSpots : null,
      groupDiscountPercent: discountTiers[0] ? discountTiers[0].percent : 0,
      minorDiscountPercent: minorRule ? minorRule.percent : 0,
      minorMaxAge: minorRule ? minorRule.maxAge : DEFAULT_MINOR_MAX_AGE,
      mealEnabled: mealCfg.mealEnabled,
      mealOptions: mealCfg.mealOptions,
      guideId: guide ? guide.id : 'guide-custom',
      guideName: String(b.guideName || guide?.name || 'Líder de expedición').trim(),
      meetingPoint: String(b.meetingPoint || 'Plaza de Nariño, Pasto · 06:00').trim(),
      imageUrl,
      videoUrl: videoUrl || undefined,
      mediaGallery: mediaGallery.length > 0 ? mediaGallery : undefined,
      featured: Boolean(b.featured),
      isPromo: Boolean(b.isPromo),
      description: String(
        b.description || 'Recorrido acompañado por líderes de expedición locales de Nariño.'
      ).trim(),
      includes: (() => {
        const cleaned = normalizeExpeditionIncludes(b.includes);
        return cleaned.length > 0 ? cleaned : [...DEFAULT_EXPEDITION_INCLUDES];
      })(),
      itinerary: (() => {
        const cleaned = normalizeExpeditionItinerary(b.itinerary);
        return cleaned.length > 0 ? cleaned : DEFAULT_EXPEDITION_ITINERARY.map((s) => ({ ...s }));
      })(),
    });

    db.expeditions.unshift(exp);
    saveDatabase(db);
    return res.status(201).json({ expedition: exp, expeditions: db.expeditions });
  });

  function collectActiveUploadUrls(database: TribuDatabase): Set<string> {
    const active = new Set<string>();
    const add = (val: unknown) => {
      if (typeof val === 'string' && val.startsWith('/uploads/')) {
        active.add(val.trim());
      }
    };
    const cfg = database.siteConfig;
    add(cfg.logoUrl);
    add(cfg.backgroundMediaUrl);
    if (Array.isArray(cfg.audioTracks)) {
      for (const track of cfg.audioTracks) add(track?.url);
    }
    add(cfg.about?.rntCertificateImageUrl);
    if (Array.isArray(cfg.about?.pastExcursions)) {
      for (const pe of cfg.about.pastExcursions) {
        add(pe?.imageUrl);
        add(pe?.videoUrl);
      }
    }
    for (const exp of database.expeditions) {
      add(exp.imageUrl);
      add(exp.videoUrl);
      if (Array.isArray(exp.mediaGallery)) {
        for (const item of exp.mediaGallery) add(item?.url);
      }
    }
    for (const g of database.guides) add(g.photoUrl);
    for (const p of database.products) add(p.imageUrl);
    for (const post of database.posts) {
      add(post.imageUrl);
      add(post.videoUrl);
      add(post.audioUrl);
    }
    // Always protect payment receipts, attendee records, and inquiries
    for (const res of database.reservations) {
      add(res.paymentReceiptUrl);
      if (Array.isArray(res.paymentEntries)) {
        for (const entry of res.paymentEntries) add(entry?.receiptUrl);
      }
    }
    for (const ord of database.orders) {
      add(ord.paymentReceiptUrl);
    }
    for (const inq of database.inquiries) {
      add(inq.attachmentUrl);
      if (Array.isArray(inq.attachments)) {
        for (const att of inq.attachments) add(att?.url);
      }
      if (Array.isArray(inq.messages)) {
        for (const msg of inq.messages) {
          if (Array.isArray(msg.attachments)) {
            for (const att of msg.attachments) add(att?.url);
          }
        }
      }
    }
    return active;
  }

  function pruneReplacedLocalMedia(
    database: TribuDatabase,
    candidateUrls: Array<string | null | undefined>
  ): void {
    const active = collectActiveUploadUrls(database);
    const seen = new Set<string>();
    for (const raw of candidateUrls) {
      if (typeof raw !== 'string') continue;
      const url = raw.trim();
      if (!url.startsWith('/uploads/') || active.has(url) || seen.has(url)) continue;
      seen.add(url);
      const basename = path.basename(url);
      if (!basename || basename === '.' || basename === '..') continue;
      for (const dir of [UPLOADS_DIR, LEGACY_UPLOADS_DIR]) {
        const targetPath = path.resolve(dir, basename);
        if (targetPath.startsWith(dir + path.sep) && fs.existsSync(targetPath)) {
          try {
            fs.unlinkSync(targetPath);
          } catch {
            // ignore unlink race
          }
        }
      }
      database.mediaLibrary = database.mediaLibrary.filter((m) => m.url !== url);
    }
  }

  app.put('/api/admin/expeditions/:id', requireEditorOrLeader, (req, res) => {
    const exp = db.expeditions.find((e) => e.id === req.params.id);
    if (!exp) return res.status(404).json({ message: 'Expedición no encontrada.' });
    const prevExpMediaUrls: Array<string | undefined> = [
      exp.imageUrl,
      exp.videoUrl,
      ...(Array.isArray(exp.mediaGallery) ? exp.mediaGallery.map((m) => m.url) : []),
    ];

    const b = req.body ?? {};
    const normalizedImgUrl =
      b.imageUrl !== undefined ? normalizeExternalMediaUrl(String(b.imageUrl)) : undefined;
    const normalizedVidUrl =
      b.videoUrl !== undefined ? normalizeExternalMediaUrl(String(b.videoUrl)) : undefined;
    if (normalizedImgUrl !== undefined && !isSafeMediaUrl(normalizedImgUrl)) {
      return res.status(400).json({ message: 'URL de imagen inválida. Usa enlaces https:// seguros.' });
    }
    if (normalizedVidUrl !== undefined && !isSafeMediaUrl(normalizedVidUrl)) {
      return res.status(400).json({ message: 'URL de video inválida. Usa enlaces https:// seguros.' });
    }
    let nextMediaGallery: ExpeditionMediaItem[] | undefined;
    if (Array.isArray(b.mediaGallery)) {
      nextMediaGallery = [];
      for (const rawItem of b.mediaGallery.slice(0, 12)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        const normUrl = normalizeExternalMediaUrl(String(item.url || ''));
        if (!normUrl) continue;
        if (!isSafeMediaUrl(normUrl)) {
          return res.status(400).json({
            message: 'Uno de los enlaces multimedia o de redes sociales no es una URL https:// válida.',
          });
        }
        const rawKind = String(item.kind || 'auto');
        const kind: ExpeditionMediaItem['kind'] =
          rawKind === 'image' || rawKind === 'video' || rawKind === 'social' ? rawKind : 'auto';
        const itemTitle = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
        nextMediaGallery.push({
          id:
            typeof item.id === 'string' && item.id.trim()
              ? item.id.trim().slice(0, 60)
              : `med-${crypto.randomUUID().slice(0, 8)}`,
          url: normUrl,
          kind,
          title: itemTitle || undefined,
        });
      }
    }

    if (typeof b.title === 'string' && b.title.trim()) exp.title = b.title.trim();
    if (typeof b.subtitle === 'string') exp.subtitle = b.subtitle.trim();
    if (['Páramo', 'Volcán', 'Laguna', 'Bosque de Niebla', 'Cañón'].includes(b.ecosystem)) {
      exp.ecosystem = b.ecosystem;
    }
    if (typeof b.municipality === 'string') exp.municipality = b.municipality.trim();
    if (b.altitudeMeters !== undefined) exp.altitudeMeters = Math.max(0, Math.floor(Number(b.altitudeMeters) || 0));
    if (typeof b.duration === 'string') exp.duration = b.duration.trim();
    if (['Baja', 'Media', 'Alta'].includes(b.difficulty)) exp.difficulty = b.difficulty;
    if (typeof b.dateISO === 'string' && b.dateISO.trim()) exp.dateISO = b.dateISO.trim();
    if (typeof b.dateLabel === 'string') exp.dateLabel = b.dateLabel.trim();
    if (b.priceCOP !== undefined) exp.priceCOP = Math.max(0, Math.floor(Number(b.priceCOP) || 0));
    if (Array.isArray(b.departures)) {
      const seenDates = new Set<string>();
      for (const item of b.departures) {
        const dIso = String(item?.dateISO || '').trim();
        if (dIso) {
          if (seenDates.has(dIso)) {
            return res.status(400).json({
              message: `No repitas la misma fecha de salida (${dIso}).`,
            });
          }
          seenDates.add(dIso);
        }
      }
      const normalizedDepartures = normalizeExpeditionDepartures(
        b.departures.map((d: Record<string, unknown>) => ({
          id: typeof d?.id === 'string' && d.id.trim() ? d.id.trim() : `dep-${crypto.randomUUID().slice(0, 8)}`,
          dateISO: String(d?.dateISO || '').trim(),
          dateLabel: String(d?.dateLabel || '').trim(),
          totalSpots: Number(d?.totalSpots) || exp.totalSpots || 12,
          availableSpots:
            d?.availableSpots !== undefined
              ? Number(d.availableSpots)
              : Number(d?.totalSpots) || exp.totalSpots || 12,
        })),
        {
          dateISO: exp.dateISO,
          dateLabel: exp.dateLabel,
          totalSpots: exp.totalSpots,
          availableSpots: exp.availableSpots,
        }
      );
      exp.departures = normalizedDepartures;
      syncExpeditionSummaryFromDepartures(exp);
    } else {
      if (b.totalSpots !== undefined) {
        exp.totalSpots = Math.max(1, Math.floor(Number(b.totalSpots) || 1));
        exp.availableSpots = Math.min(exp.totalSpots, exp.availableSpots);
      }
      if (b.availableSpots !== undefined) {
        exp.availableSpots = Math.min(exp.totalSpots, Math.max(0, Math.floor(Number(b.availableSpots) || 0)));
      }
      // Keep single primary departure in sync if legacy fields updated
      const existingDeps = getExpeditionDepartures(exp);
      if (existingDeps.length === 1) {
        existingDeps[0].dateISO = exp.dateISO;
        existingDeps[0].dateLabel = exp.dateLabel;
        existingDeps[0].totalSpots = exp.totalSpots;
        existingDeps[0].availableSpots = exp.availableSpots;
        exp.departures = existingDeps;
      }
    }
    if (
      b.groupDiscountTiers !== undefined ||
      b.groupDiscountMinSpots !== undefined ||
      b.groupDiscountPercent !== undefined
    ) {
      if (Array.isArray(b.groupDiscountTiers)) {
        const seenMins = new Set<number>();
        for (const item of b.groupDiscountTiers) {
          const minVal = Number(item?.minSpots);
          if (Number.isInteger(minVal) && minVal >= 2) {
            if (seenMins.has(minVal)) {
              return res.status(400).json({
                message: `No repitas la misma cantidad mínima de cupos (${minVal}) en los niveles de descuento.`,
              });
            }
            seenMins.add(minVal);
          }
        }
      }
      const nextMin =
        b.groupDiscountMinSpots !== undefined ? b.groupDiscountMinSpots : exp.groupDiscountMinSpots;
      const nextPct =
        b.groupDiscountPercent !== undefined ? b.groupDiscountPercent : exp.groupDiscountPercent;
      const discountTiers = normalizeGroupDiscountTiers(b.groupDiscountTiers, nextMin, nextPct);
      exp.groupDiscountTiers = discountTiers;
      exp.groupDiscountMinSpots = discountTiers[0] ? discountTiers[0].minSpots : null;
      exp.groupDiscountPercent = discountTiers[0] ? discountTiers[0].percent : 0;
    }
    if (b.minorDiscountPercent !== undefined || b.minorMaxAge !== undefined) {
      const nextMinorPct =
        b.minorDiscountPercent !== undefined ? b.minorDiscountPercent : exp.minorDiscountPercent;
      const nextMinorAge =
        b.minorMaxAge !== undefined ? b.minorMaxAge : exp.minorMaxAge;
      const minorRule = normalizeMinorDiscountRule(nextMinorPct, nextMinorAge);
      exp.minorDiscountPercent = minorRule ? minorRule.percent : 0;
      exp.minorMaxAge = minorRule ? minorRule.maxAge : DEFAULT_MINOR_MAX_AGE;
    }
    if (b.mealEnabled !== undefined || b.mealOptions !== undefined) {
      const nextMealEnabled = b.mealEnabled !== undefined ? Boolean(b.mealEnabled) : Boolean(exp.mealEnabled);
      const nextMealOptions = b.mealOptions !== undefined ? b.mealOptions : exp.mealOptions;
      const mealCfg = normalizeExpeditionMealConfig(nextMealEnabled, nextMealOptions);
      exp.mealEnabled = mealCfg.mealEnabled;
      exp.mealOptions = mealCfg.mealOptions;
    }
    if (typeof b.guideId === 'string') {
      const matchedGuide = db.guides.find((g) => g.id === b.guideId);
      exp.guideId = b.guideId;
      if (matchedGuide) exp.guideName = matchedGuide.name;
    }
    if (typeof b.guideName === 'string' && b.guideName.trim()) exp.guideName = b.guideName.trim();
    if (typeof b.meetingPoint === 'string') exp.meetingPoint = b.meetingPoint.trim();
    if (normalizedImgUrl !== undefined && normalizedImgUrl.trim()) exp.imageUrl = normalizedImgUrl;
    if (normalizedVidUrl !== undefined) exp.videoUrl = normalizedVidUrl || undefined;
    if (nextMediaGallery !== undefined) {
      exp.mediaGallery = nextMediaGallery.length > 0 ? nextMediaGallery : undefined;
    }
    if (typeof b.description === 'string') exp.description = b.description.trim();
    if (typeof b.featured === 'boolean') exp.featured = b.featured;
    if (typeof b.isPromo === 'boolean') exp.isPromo = b.isPromo;
    if (Array.isArray(b.includes)) {
      exp.includes = normalizeExpeditionIncludes(b.includes);
    }
    if (Array.isArray(b.itinerary)) {
      exp.itinerary = normalizeExpeditionItinerary(b.itinerary);
    }

    pruneReplacedLocalMedia(db, prevExpMediaUrls);
    saveDatabase(db);
    return res.json({ expedition: exp, expeditions: db.expeditions });
  });

  app.delete('/api/admin/expeditions/:id', requireEditorOrLeader, (req, res) => {
    const idx = db.expeditions.findIndex((e) => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ message: 'Expedición no encontrada.' });
    const [removed] = db.expeditions.splice(idx, 1);
    const removedExpMediaUrls: Array<string | undefined> = [
      removed.imageUrl,
      removed.videoUrl,
      ...(Array.isArray(removed.mediaGallery) ? removed.mediaGallery.map((m) => m.url) : []),
    ];
    pruneReplacedLocalMedia(db, removedExpMediaUrls);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'expeditions', removed.id);
    saveDatabase(db);
    return res.json({ expeditions: db.expeditions, deletedRecordIds: db.deletedRecordIds });
  });

  // Admin: Guides CRUD (syncs renamed guide into expeditions; editors & guías can only organize their own profile!)
  app.post('/api/admin/guides', requireAdmin, (req, res) => {
    const session = getSession(req);
    const isOwnProfileOnly =
      session.adminRole === 'editor' || session.adminRole === 'guia';
    if (isOwnProfileOnly && session.adminAccount?.linkedGuideId) {
      return res.status(403).json({
        message: 'Ya tienes tu perfil de líder de expedición vinculado. Solo puedes organizar tu propio perfil.',
      });
    }

    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    if (name.length < 2) return res.status(400).json({ message: 'Nombre del líder de expedición obligatorio.' });

    const normalizedSpecs = normalizeGuideSpecialties(b.specialties, b.specialty);
    const rawPhotoUrl = typeof b.photoUrl === 'string' ? b.photoUrl.trim() : '';
    if (rawPhotoUrl && !isSafeMediaUrl(rawPhotoUrl)) {
      return res.status(400).json({ message: 'La URL de la foto del líder de expedición no es válida.' });
    }

    const guide: Guide = {
      id: `guide-${crypto.randomUUID().slice(0, 8)}`,
      name,
      role: String(b.role || 'Líder de Expedición Comunitario').trim(),
      specialty: normalizedSpecs[0],
      specialties: normalizedSpecs,
      territory: String(b.territory || 'Pasto, Nariño').trim(),
      yearsExperience: Math.max(1, Math.floor(Number(b.yearsExperience) || 3)),
      languages: Array.isArray(b.languages) && b.languages.length > 0 ? b.languages : ['Español'],
      certifications:
        Array.isArray(b.certifications) && b.certifications.length > 0
          ? b.certifications
          : ['Liderazgo Comunitario en Expediciones'],
      bio: String(b.bio || 'Líder de expedición local de Nariño Tribu.').trim(),
      initials: initialsFromName(name),
      ...(rawPhotoUrl ? { photoUrl: rawPhotoUrl } : {}),
      expeditionSlugs: [],
      privateRates: normalizeGuidePrivateRates(b.privateRates),
      disabledPrivateRoutes: normalizeDisabledPrivateRoutes(b.disabledPrivateRoutes),
      customSpecialtyRates: normalizeGuideCustomSpecialtyRates(b.customSpecialtyRates),
      allowCompanion: Boolean(b.allowCompanion),
    };
    db.guides.push(guide);
    if (isOwnProfileOnly && session.adminAccount) {
      session.adminAccount.linkedGuideId = guide.id;
      session.adminAccount.updatedAt = new Date().toISOString();
    }
    saveDatabase(db);
    return res.status(201).json({
      guide,
      guides: db.guides,
      linkedGuideId: session.adminAccount?.linkedGuideId ?? null,
    });
  });

  app.put('/api/admin/guides/:id', requireAdmin, (req, res) => {
    const session = getSession(req);
    if (
      (session.adminRole === 'editor' || session.adminRole === 'guia') &&
      !canEditGuideProfile({
        actorRole: session.adminRole,
        linkedGuideId: session.adminAccount?.linkedGuideId,
        targetGuideId: String(req.params.id || ''),
      })
    ) {
      return res.status(403).json({
        message: 'Solo puedes editar tu propio perfil de líder de expedición.',
      });
    }
    const guide = db.guides.find((g) => g.id === req.params.id);
    if (!guide) return res.status(404).json({ message: 'Líder de expedición no encontrado.' });
    const prevGuidePhotoUrl = guide.photoUrl;
    const b = req.body ?? {};
    if (typeof b.name === 'string' && b.name.trim()) {
      guide.name = b.name.trim();
      guide.initials = initialsFromName(guide.name);
      // Keep assigned expeditions synced with the renamed guide
      db.expeditions.forEach((e) => {
        if (e.guideId === guide.id) {
          e.guideName = guide.name;
        }
      });
    }
    if (typeof b.role === 'string') guide.role = b.role.trim();
    if (b.specialties !== undefined || b.specialty !== undefined) {
      const normalizedSpecs = normalizeGuideSpecialties(b.specialties, b.specialty);
      guide.specialties = normalizedSpecs;
      guide.specialty = normalizedSpecs[0];
    }
    if (typeof b.territory === 'string') guide.territory = b.territory.trim();
    if (b.yearsExperience !== undefined) {
      guide.yearsExperience = Math.max(1, Math.floor(Number(b.yearsExperience) || 1));
    }
    if (typeof b.bio === 'string') guide.bio = b.bio.trim();
    if (b.photoUrl !== undefined) {
      const cleanPhoto = typeof b.photoUrl === 'string' ? b.photoUrl.trim() : '';
      if (cleanPhoto && !isSafeMediaUrl(cleanPhoto)) {
        return res.status(400).json({ message: 'La URL de la foto del líder de expedición no es válida.' });
      }
      if (cleanPhoto) {
        guide.photoUrl = cleanPhoto;
      } else {
        delete guide.photoUrl;
      }
    }
    if (b.privateRates !== undefined) {
      guide.privateRates = normalizeGuidePrivateRates(b.privateRates);
    }
    if (b.disabledPrivateRoutes !== undefined) {
      guide.disabledPrivateRoutes = normalizeDisabledPrivateRoutes(b.disabledPrivateRoutes);
    }
    if (b.customSpecialtyRates !== undefined) {
      guide.customSpecialtyRates = normalizeGuideCustomSpecialtyRates(b.customSpecialtyRates);
    }
    if (b.allowCompanion !== undefined) {
      guide.allowCompanion = Boolean(b.allowCompanion);
    }

    if (prevGuidePhotoUrl && prevGuidePhotoUrl !== guide.photoUrl) {
      pruneReplacedLocalMedia(db, [prevGuidePhotoUrl]);
    }
    saveDatabase(db);
    return res.json({ guide, guides: db.guides, expeditions: db.expeditions });
  });

  app.delete('/api/admin/guides/:id', requireLeader, (req, res) => {
    const idx = db.guides.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ message: 'Líder de expedición no encontrado.' });
    const [removed] = db.guides.splice(idx, 1);
    for (const acct of db.adminAccounts) {
      if (acct.linkedGuideId === removed.id) {
        acct.linkedGuideId = null;
      }
    }
    if (removed.photoUrl) {
      pruneReplacedLocalMedia(db, [removed.photoUrl]);
    }
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'guides', removed.id);
    saveDatabase(db);
    return res.json({ guides: db.guides, deletedRecordIds: db.deletedRecordIds });
  });

  // Admin: Products CRUD
  app.post('/api/admin/products', requireEditorOrLeader, (req, res) => {
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    if (name.length < 3) return res.status(400).json({ message: 'Nombre del producto obligatorio.' });
    const imageUrl = String(b.imageUrl || '/src/assets/images/shop_cafe_fique_1796165940307.jpg').trim();
    if (!isSafeMediaUrl(imageUrl)) return res.status(400).json({ message: 'URL de imagen inválida.' });

    const variants =
      typeof b.variants === 'string'
        ? b.variants
            .split(',')
            .map((v: string) => v.trim())
            .filter(Boolean)
        : Array.isArray(b.variants)
        ? b.variants.map((v: unknown) => String(v).trim()).filter(Boolean)
        : ['Estándar'];

    const product: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      slug: `${slugify(name)}-${Date.now().toString(36).slice(-3)}`,
      name,
      category: (['Indumentaria', 'Artesanía', 'Café y Territorio', 'Equipamiento'].includes(b.category)
        ? b.category
        : 'Artesanía') as Product['category'],
      origin: String(b.origin || 'Pasto, Nariño').trim(),
      artisan: String(b.artisan || 'Taller comunitario').trim(),
      priceCOP: Math.max(0, Math.floor(Number(b.priceCOP) || 50000)),
      stock: Math.max(0, Math.floor(Number(b.stock) || 10)),
      variants: variants.length > 0 ? variants : ['Única'],
      imageUrl,
      description: String(b.description || 'Producto artesanal de Nariño Tribu.').trim(),
      tag: String(b.tag || '').trim() || undefined,
    };

    db.products.unshift(product);
    saveDatabase(db);
    return res.status(201).json({ product, products: db.products });
  });

  app.put('/api/admin/products/:id', requireEditorOrLeader, (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) return res.status(404).json({ message: 'Producto no encontrado.' });
    const prevProductImageUrl = prod.imageUrl;
    const b = req.body ?? {};
    if (b.imageUrl !== undefined && !isSafeMediaUrl(String(b.imageUrl))) {
      return res.status(400).json({ message: 'URL de imagen inválida.' });
    }
    if (typeof b.name === 'string' && b.name.trim()) prod.name = b.name.trim();
    if (['Indumentaria', 'Artesanía', 'Café y Territorio', 'Equipamiento'].includes(b.category)) {
      prod.category = b.category;
    }
    if (typeof b.origin === 'string') prod.origin = b.origin.trim();
    if (typeof b.artisan === 'string') prod.artisan = b.artisan.trim();
    if (b.priceCOP !== undefined) prod.priceCOP = Math.max(0, Math.floor(Number(b.priceCOP) || 0));
    if (b.stock !== undefined) prod.stock = Math.max(0, Math.floor(Number(b.stock) || 0));
    if (typeof b.description === 'string') prod.description = b.description.trim();
    if (typeof b.imageUrl === 'string' && b.imageUrl.trim()) prod.imageUrl = b.imageUrl.trim();
    if (typeof b.variants === 'string') {
      const list = b.variants
        .split(',')
        .map((v: string) => v.trim())
        .filter(Boolean);
      if (list.length > 0) prod.variants = list;
    } else if (Array.isArray(b.variants) && b.variants.length > 0) {
      prod.variants = b.variants.map((v: unknown) => String(v).trim()).filter(Boolean);
    }

    if (prevProductImageUrl && prevProductImageUrl !== prod.imageUrl) {
      pruneReplacedLocalMedia(db, [prevProductImageUrl]);
    }
    saveDatabase(db);
    return res.json({ product: prod, products: db.products });
  });

  app.delete('/api/admin/products/:id', requireLeader, (req, res) => {
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ message: 'Producto no encontrado.' });
    const [removed] = db.products.splice(idx, 1);
    if (removed.imageUrl) {
      pruneReplacedLocalMedia(db, [removed.imageUrl]);
    }
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'products', removed.id);
    saveDatabase(db);
    return res.json({ products: db.products, deletedRecordIds: db.deletedRecordIds });
  });

  // Admin: Community posts & comments moderation (editors can ONLY pin/unpin)
  app.put('/api/admin/posts/:id', requireEditorOrLeader, (req, res) => {
    const session = getSession(req);
    const post = db.posts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ message: 'Publicación no encontrada.' });
    const prevPostMediaUrls = [post.imageUrl, post.videoUrl, post.audioUrl];
    const b = req.body ?? {};
    if (session.adminRole === 'editor') {
      if (!isPinOnlyPostUpdate(b)) {
        return res.status(403).json({
          message: 'En Comunidad, los colaboradores y editores solo pueden fijar o desfijar publicaciones.',
        });
      }
      post.pinned = Boolean(b.pinned);
      saveDatabase(db);
      return res.json({ post, posts: db.posts });
    }
    const nextImageUrl =
      b.imageUrl !== undefined ? normalizeExternalMediaUrl(String(b.imageUrl)) : undefined;
    const nextVideoUrl =
      b.videoUrl !== undefined ? normalizeExternalMediaUrl(String(b.videoUrl)) : undefined;
    const nextAudioUrl =
      b.audioUrl !== undefined ? normalizeExternalMediaUrl(String(b.audioUrl)) : undefined;

    if (nextImageUrl !== undefined && !isSafeMediaUrl(nextImageUrl)) {
      return res.status(400).json({ message: 'URL de imagen inválida.' });
    }
    if (nextVideoUrl !== undefined && !isSafeMediaUrl(nextVideoUrl)) {
      return res.status(400).json({ message: 'URL de video inválida.' });
    }
    if (nextAudioUrl !== undefined && !isSafeMediaUrl(nextAudioUrl)) {
      return res.status(400).json({ message: 'URL de audio inválida.' });
    }
    if (typeof b.title === 'string' && b.title.trim()) post.title = b.title.trim();
    if (['Crónica', 'Anuncio', 'Foro', 'Bitácora'].includes(b.category)) post.category = b.category;
    if (typeof b.author === 'string' && b.author.trim()) post.author = b.author.trim();
    if (typeof b.excerpt === 'string') post.excerpt = b.excerpt.trim();
    if (typeof b.bodyText === 'string') {
      const pars = b.bodyText
        .replace(/\r\n?/g, '\n')
        .split(/\n{2,}/)
        .map((s: string) => s.replace(/^\n+|\n+$/g, ''))
        .filter((s: string) => s.trim().length > 0);
      if (pars.length > 0) {
        post.body = pars;
        if (!b.excerpt) post.excerpt = pars[0].slice(0, 160);
      }
    }
    if (typeof b.pinned === 'boolean') post.pinned = b.pinned;
    if (nextImageUrl !== undefined) post.imageUrl = nextImageUrl || undefined;
    if (nextVideoUrl !== undefined) post.videoUrl = nextVideoUrl || undefined;
    if (nextAudioUrl !== undefined) {
      post.audioUrl = nextAudioUrl || undefined;
      if (!nextAudioUrl) post.audioTitle = undefined;
    }
    if (typeof b.audioTitle === 'string') {
      post.audioTitle = b.audioTitle.trim().slice(0, 100) || (post.audioUrl ? 'Audio adjunto' : undefined);
    }

    pruneReplacedLocalMedia(db, prevPostMediaUrls);
    saveDatabase(db);
    return res.json({ post, posts: db.posts });
  });

  app.delete('/api/admin/posts/:id', requireLeader, (req, res) => {
    const idx = db.posts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ message: 'Publicación no encontrada.' });
    const [removed] = db.posts.splice(idx, 1);
    pruneReplacedLocalMedia(db, [removed.imageUrl, removed.videoUrl, removed.audioUrl]);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'posts', removed.id);
    saveDatabase(db);
    return res.json({ posts: db.posts, deletedRecordIds: db.deletedRecordIds });
  });

  app.delete('/api/admin/posts/:postId/comments/:commentId', requireLeader, (req, res) => {
    const post = db.posts.find((p) => p.id === req.params.postId);
    if (!post) return res.status(404).json({ message: 'Publicación no encontrada.' });
    post.comments = post.comments.filter((c) => c.id !== req.params.commentId);
    saveDatabase(db);
    return res.json({ post, posts: db.posts });
  });

  // Admin & Guides: Single-use QR check-in per trip (accessible to principal, sub_principal, and editor/guides)
  app.post('/api/admin/reservations/check-in', requireAdmin, (req, res) => {
    const session = getSession(req);
    const body = req.body ?? {};
    const rawCode = typeof body.rawCode === 'string' ? body.rawCode.slice(0, 512) : '';
    const expeditionId =
      typeof body.expeditionId === 'string' ? body.expeditionId.trim().slice(0, 120) : '';

    const linkedGuide = session.adminAccount?.linkedGuideId
      ? db.guides.find((g) => g.id === session.adminAccount?.linkedGuideId)
      : null;
    const staffEmail = session.adminAccount?.email || session.user?.email || 'staff';
    const staffName =
      linkedGuide?.name ||
      session.adminAccount?.fullName ||
      session.user?.fullName ||
      staffEmail;

    const evaluation = evaluateReservationQrCheckIn({
      rawInput: rawCode,
      reservations: db.reservations,
      expectedExpeditionId: expeditionId || null,
      staffEmail,
      staffName,
    });

    if (!evaluation.ok || !evaluation.checkInPatch) {
      return res.status(evaluation.httpStatus).json({
        ok: false,
        outcome: evaluation.outcome,
        alreadyUsed: evaluation.alreadyUsed,
        code: evaluation.code,
        message: evaluation.message,
        reservation: evaluation.reservation,
      });
    }

    const target = db.reservations.find((item) => item.id === evaluation.reservation?.id);
    if (!target) {
      return res.status(404).json({
        ok: false,
        outcome: 'not_found',
        alreadyUsed: false,
        code: evaluation.code,
        message: 'Reserva no encontrada.',
      });
    }

    target.checkedIn = evaluation.checkInPatch.checkedIn;
    target.checkedInAt = evaluation.checkInPatch.checkedInAt;
    target.checkedInByEmail = evaluation.checkInPatch.checkedInByEmail;
    target.checkedInByName = evaluation.checkInPatch.checkedInByName;
    saveDatabase(db);

    return res.json({
      ok: true,
      outcome: 'checked_in',
      alreadyUsed: false,
      code: target.code,
      message: evaluation.message,
      reservation: target,
      reservations: db.reservations,
    });
  });

  // Admin: Reservations (verify payments, mark paid, handle refunds and cancellations with automatic spot sync)
  app.patch('/api/admin/reservations/:id', requireLeader, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      return res.status(400).json({ message: 'Identificador de reserva inválido.' });
    }
    const r = db.reservations.find((item) => item.id === id);
    if (!r) return res.status(404).json({ message: 'Reserva no encontrada.' });

    const b = req.body ?? {};
    const prevStatus = r.status;
    const prevPaymentStatus = r.paymentStatus;
    const allowedStatuses: ReservationStatus[] = ['Pendiente de pago', 'Pagada', 'Cancelada'];
    const allowedPay: PaymentVerificationStatus[] = ['Pendiente', 'Verificado', 'Reembolsado'];

    if (b.reactivate === true && prevStatus === 'Cancelada') {
      const restoreToPaid =
        r.previousStatusBeforeCancel === 'Pagada' ||
        (!r.previousStatusBeforeCancel &&
          (r.previousPaymentStatusBeforeCancel === 'Verificado' ||
            prevPaymentStatus === 'Verificado' ||
            prevPaymentStatus === 'Reembolsado'));
      r.status = restoreToPaid ? 'Pagada' : 'Pendiente de pago';
      r.paymentStatus = restoreToPaid ? 'Verificado' : 'Pendiente';
      if (restoreToPaid) {
        r.balanceDueCOP = 0;
      }
      r.cancellationReason = undefined;
      r.cancelledAt = undefined;
      r.refundAmountCOP = undefined;
      r.refundMethod = undefined;
      r.refundNote = undefined;
      r.refundedAt = undefined;
      r.previousStatusBeforeCancel = undefined;
      r.previousPaymentStatusBeforeCancel = undefined;
    } else if (b.paymentStatus === 'Reembolsado' || b.refundAmountCOP !== undefined) {
      const maxAllowedCOP = Math.max(r.totalCOP || 0, r.previousTotalCOP || 0, 1);
      const refundCheck = validateReservationRefundInput({
        amountCOP: b.refundAmountCOP ?? r.totalCOP,
        maxAllowedCOP: r.totalCOP > 0 || (r.previousTotalCOP || 0) > 0 ? maxAllowedCOP : 50_000_000,
        method: typeof b.refundMethod === 'string' && b.refundMethod.trim() ? b.refundMethod : 'Transferencia bancaria',
        note: typeof b.refundNote === 'string' ? b.refundNote : '',
      });
      if (!refundCheck.ok) {
        return res.status(400).json({ message: refundCheck.error || 'Datos de devolución inválidos.' });
      }

      if (prevStatus !== 'Cancelada') {
        const wasPaid = prevStatus === 'Pagada' || prevPaymentStatus === 'Verificado';
        r.previousStatusBeforeCancel = wasPaid ? 'Pagada' : 'Pendiente de pago';
        r.previousPaymentStatusBeforeCancel = wasPaid ? 'Verificado' : 'Pendiente';
      }
      r.status = 'Cancelada';
      r.paymentStatus = 'Reembolsado';
      r.refundAmountCOP = refundCheck.amountCOP;
      r.refundMethod = refundCheck.method;
      r.refundNote = refundCheck.note || undefined;
      r.refundedAt = new Date().toISOString();
      r.cancelledAt = r.cancelledAt || r.refundedAt;

      const customReason =
        typeof b.cancellationReason === 'string' && b.cancellationReason.trim()
          ? b.cancellationReason.trim().slice(0, 320)
          : `Devolución de dinero (${formatCOP(refundCheck.amountCOP)} · ${refundCheck.method})${
              refundCheck.note ? ` — ${refundCheck.note}` : ''
            }`;
      r.cancellationReason = customReason;
    } else {
      if (allowedStatuses.includes(b.status)) {
        if (prevStatus !== 'Cancelada' && b.status === 'Cancelada') {
          const wasPaid = prevStatus === 'Pagada' || prevPaymentStatus === 'Verificado';
          r.previousStatusBeforeCancel = wasPaid ? 'Pagada' : 'Pendiente de pago';
          r.previousPaymentStatusBeforeCancel = wasPaid ? 'Verificado' : 'Pendiente';
        }
        r.status = b.status;
        if (b.status === 'Pagada') {
          r.balanceDueCOP = 0;
        }
      }
      if (allowedPay.includes(b.paymentStatus)) {
        r.paymentStatus = b.paymentStatus;
        if (b.paymentStatus === 'Verificado' && r.status !== 'Cancelada') {
          r.status = 'Pagada';
          r.balanceDueCOP = 0;
        }
      }
      if (typeof b.paymentReference === 'string') {
        r.paymentReference = b.paymentReference.trim().slice(0, 120) || undefined;
      }
      if (typeof b.cancellationReason === 'string') {
        r.cancellationReason = b.cancellationReason.trim().slice(0, 320) || undefined;
      }
    }

    // Restore or deduct expedition spots on the exact booked departure when toggling cancellation
    const exp = db.expeditions.find((e) => e.id === r.expeditionId);
    if (exp) {
      syncExpeditionSummaryFromDepartures(exp);
      const dep =
        exp.departures?.find(
          (d) =>
            (r.departureId && d.id === r.departureId) ||
            (r.departureDateISO && d.dateISO === r.departureDateISO) ||
            d.dateLabel === r.dateLabel
        ) || exp.departures?.[0];

      if (prevStatus !== 'Cancelada' && r.status === 'Cancelada') {
        if (dep) {
          dep.availableSpots = Math.min(dep.totalSpots, dep.availableSpots + r.spots);
          syncExpeditionSummaryFromDepartures(exp);
        } else {
          exp.availableSpots = Math.min(exp.totalSpots, exp.availableSpots + r.spots);
        }
        r.cancelledAt = new Date().toISOString();
      } else if (prevStatus === 'Cancelada' && r.status !== 'Cancelada') {
        if (dep) {
          dep.availableSpots = Math.max(0, dep.availableSpots - r.spots);
          syncExpeditionSummaryFromDepartures(exp);
        } else {
          exp.availableSpots = Math.max(0, exp.availableSpots - r.spots);
        }
        r.cancelledAt = undefined;
        r.previousStatusBeforeCancel = undefined;
        r.previousPaymentStatusBeforeCancel = undefined;
      }
    }

    // Keep invoice/ledger fields synced on quick verify
    let quickVerifiedEntry: ReservationPaymentEntry | undefined;
    if (
      prevPaymentStatus !== 'Verificado' &&
      r.paymentStatus === 'Verificado' &&
      r.status !== 'Cancelada'
    ) {
      const currentSummary = computeReservationPaymentSummary(r);
      const invoiceNum = r.invoiceNumber || buildInvoiceNumber(r.code);
      if (!r.invoiceSequence) {
        const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
          ...db.reservations.map((item) => item.invoiceSequence),
          ...db.orders.map((item) => item.invoiceSequence),
        ]);
        r.invoiceSequence = nextInvSeq;
        db.billingCounters = {
          purchaseCount: db.billingCounters?.purchaseCount || 0,
          invoiceCount: nextInvSeq,
        };
      }
      r.invoiceNumber = invoiceNum;
      r.invoiceIssuedAt = new Date().toISOString();
      const verifyNowIso = new Date().toISOString();
      const verifyByEmail = getSession(req).user?.email;
      const hadPendingEntries =
        Array.isArray(r.paymentEntries) &&
        r.paymentEntries.some((entry) => entry.verificationStatus === 'Pendiente');
      if (hadPendingEntries && Array.isArray(r.paymentEntries)) {
        r.paymentEntries = r.paymentEntries.map((entry) =>
          entry.verificationStatus === 'Pendiente'
            ? {
                ...entry,
                verificationStatus: 'Verificado',
                verifiedAt: verifyNowIso,
                verifiedByEmail: verifyByEmail,
                invoiceNumber: invoiceNum,
              }
            : entry
        );
        const afterVerify = computeReservationPaymentSummary(r);
        r.paidAmountCOP = afterVerify.verifiedPaidAmountCOP;
        if (afterVerify.remainingBalanceCOP === 0) {
          r.balanceDueCOP = 0;
          r.lastPaymentKind = 'pago_completo';
        } else {
          r.balanceDueCOP = afterVerify.remainingBalanceCOP;
        }
        quickVerifiedEntry = r.paymentEntries[0];
      } else if (currentSummary.remainingBalanceCOP > 0 || !r.paymentEntries?.length) {
        const payDelta = Math.max(0, r.totalCOP - currentSummary.paidAmountCOP);
        quickVerifiedEntry = {
          id: `pay-${crypto.randomUUID().slice(0, 8)}`,
          amountCOP: payDelta > 0 ? payDelta : r.totalCOP,
          sentAt: r.paymentReceiptUploadedAt || r.createdAt || verifyNowIso,
          kind: 'pago_completo',
          reference: r.paymentReference,
          note: 'Pago completo verificado desde administración',
          recordedAt: verifyNowIso,
          recordedByEmail: verifyByEmail,
          invoiceNumber: invoiceNum,
          paymentOrder: currentSummary.nextPaymentOrder,
          source: 'admin',
          verificationStatus: 'Verificado',
          verifiedAt: verifyNowIso,
          verifiedByEmail: verifyByEmail,
        };
        r.paymentEntries = [quickVerifiedEntry, ...(r.paymentEntries || [])];
        r.paidAmountCOP = r.totalCOP;
        r.lastPaymentKind = 'pago_completo';
        r.balanceDueCOP = 0;
      } else {
        r.balanceDueCOP = 0;
      }
    }

    saveDatabase(db);

    let emailNotification: ReservationEmailRecord | undefined;
    if (
      prevPaymentStatus !== 'Verificado' &&
      r.paymentStatus === 'Verificado' &&
      r.status !== 'Cancelada'
    ) {
      emailNotification = await sendReservationEmailNotification({
        reservation: r,
        latestEntry: quickVerifiedEntry || r.paymentEntries?.[0],
        type: 'payment_verified',
      });
    } else if (
      prevStatus !== 'Cancelada' &&
      r.status === 'Cancelada' &&
      r.paymentStatus === 'Pendiente'
    ) {
      emailNotification = await sendReservationEmailNotification({
        reservation: r,
        type: 'payment_not_found_cancelled',
        reason: r.cancellationReason,
      });
    }

    return res.json({
      reservation: r,
      reservations: db.reservations,
      expeditions: db.expeditions,
      ...(emailNotification ? { emailNotification } : {}),
    });
  });

  // Admin: Record client payment (Abono / Pago completo / No existe el pago - Cancelación), emit Trip Invoice & sync spots
  app.post('/api/admin/reservations/:id/payments', requireLeader, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      return res.status(400).json({ message: 'Identificador de reserva inválido.' });
    }
    const r = db.reservations.find((item) => item.id === id);
    if (!r) return res.status(404).json({ message: 'Reserva no encontrada.' });

    const b = req.body ?? {};
    const check = validatePaymentEntryInput({
      amountCOP: b.amountCOP,
      sentAt: b.sentAt,
      kind: b.kind,
      reference: b.reference,
      note: b.note,
    });
    if (!check.ok) {
      return res.status(400).json({ message: check.error || 'Datos de pago inválidos.' });
    }

    const prevStatus = r.status;
    const nowIso = new Date().toISOString();
    const invoiceNumber =
      check.kind !== 'no_existe_cancelacion'
        ? r.invoiceNumber || buildInvoiceNumber(r.code)
        : undefined;

    const entry: ReservationPaymentEntry = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      amountCOP: check.amountCOP,
      sentAt: check.sentAt,
      kind: check.kind,
      ...(check.reference ? { reference: check.reference } : {}),
      ...(check.note ? { note: check.note } : {}),
      recordedAt: nowIso,
      recordedByEmail: getSession(req).user?.email,
      ...(invoiceNumber ? { invoiceNumber } : {}),
    };

    r.paymentEntries = [entry, ...(Array.isArray(r.paymentEntries) ? r.paymentEntries : [])];
    r.lastPaymentKind = entry.kind;
    if (check.reference) {
      r.paymentReference = check.reference;
    }

    const exp = db.expeditions.find((e) => e.id === r.expeditionId);
    const findDep = () => {
      if (!exp) return null;
      syncExpeditionSummaryFromDepartures(exp);
      return (
        exp.departures?.find(
          (d) =>
            (r.departureId && d.id === r.departureId) ||
            (r.departureDateISO && d.dateISO === r.departureDateISO) ||
            d.dateLabel === r.dateLabel
        ) ||
        exp.departures?.[0] ||
        null
      );
    };

    if (entry.kind === 'no_existe_cancelacion') {
      if (prevStatus !== 'Cancelada') {
        const wasPaid = prevStatus === 'Pagada' || r.paymentStatus === 'Verificado';
        r.previousStatusBeforeCancel = wasPaid ? 'Pagada' : 'Pendiente de pago';
        r.previousPaymentStatusBeforeCancel = wasPaid ? 'Verificado' : 'Pendiente';
        const dep = findDep();
        if (exp) {
          if (dep) {
            dep.availableSpots = Math.min(dep.totalSpots, dep.availableSpots + r.spots);
            syncExpeditionSummaryFromDepartures(exp);
          } else {
            exp.availableSpots = Math.min(exp.totalSpots, exp.availableSpots + r.spots);
          }
        }
      }
      r.status = 'Cancelada';
      r.paymentStatus = 'Pendiente';
      r.cancelledAt = nowIso;
      r.cancellationReason =
        entry.note ||
        'No existe el pago en nuestras cuentas bancarias (Cancelada desde administración)';
    } else {
      if (prevStatus === 'Cancelada') {
        const dep = findDep();
        if (exp) {
          if (dep) {
            dep.availableSpots = Math.max(0, dep.availableSpots - r.spots);
            syncExpeditionSummaryFromDepartures(exp);
          } else {
            exp.availableSpots = Math.max(0, exp.availableSpots - r.spots);
          }
        }
        r.cancelledAt = undefined;
        r.cancellationReason = undefined;
        r.previousStatusBeforeCancel = undefined;
        r.previousPaymentStatusBeforeCancel = undefined;
      }

      const summaryAfter = computeReservationPaymentSummary({
        ...r,
        status: 'Pendiente de pago',
      });
      if (!r.invoiceSequence) {
        const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
          ...db.reservations.map((item) => item.invoiceSequence),
          ...db.orders.map((item) => item.invoiceSequence),
        ]);
        r.invoiceSequence = nextInvSeq;
        db.billingCounters = {
          purchaseCount: db.billingCounters?.purchaseCount || 0,
          invoiceCount: nextInvSeq,
        };
      }
      r.invoiceNumber = invoiceNumber;
      r.invoiceIssuedAt = nowIso;
      r.paidAmountCOP = summaryAfter.paidAmountCOP;
      r.balanceDueCOP = summaryAfter.remainingBalanceCOP;

      if (entry.kind === 'pago_completo' || summaryAfter.remainingBalanceCOP === 0) {
        r.status = 'Pagada';
        r.paymentStatus = 'Verificado';
        r.balanceDueCOP = 0;
        r.lastPaymentKind = 'pago_completo';
      } else {
        r.status = 'Pendiente de pago';
        r.paymentStatus = 'Pendiente';
      }
    }

    saveDatabase(db);

    const emailNotification = await sendReservationEmailNotification({
      reservation: r,
      expedition: exp || null,
      latestEntry: entry,
      reason: entry.note,
      type:
        entry.kind === 'no_existe_cancelacion'
          ? 'payment_not_found_cancelled'
          : 'payment_verified',
    });

    return res.json({
      reservation: r,
      paymentEntry: entry,
      reservations: db.reservations,
      expeditions: db.expeditions,
      emailNotification,
    });
  });

  // Admin: Verify or reject a single client-uploaded payment entry (e.g. 2nd payment) within the same reservation & invoice
  app.patch('/api/admin/reservations/:id/payments/:entryId', requireLeader, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const entryId = typeof req.params.entryId === 'string' ? req.params.entryId.trim() : '';
    if (!id || !entryId) {
      return res.status(400).json({ message: 'Identificador inválido.' });
    }
    const r = db.reservations.find((item) => item.id === id);
    if (!r) return res.status(404).json({ message: 'Reserva no encontrada.' });
    const entries = Array.isArray(r.paymentEntries) ? r.paymentEntries : [];
    const targetEntry = entries.find((e) => e.id === entryId);
    if (!targetEntry) {
      return res.status(404).json({ message: 'Movimiento de pago no encontrado.' });
    }

    const action = String(req.body?.action || '').trim();
    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim().slice(0, 260)
        : '';
    if (action !== 'verify' && action !== 'reject') {
      return res.status(400).json({ message: 'Acción inválida (usa verify o reject).' });
    }

    const nowIso = new Date().toISOString();
    const adminEmail = getSession(req).user?.email;
    const sharedInvoiceNumber = r.invoiceNumber || buildInvoiceNumber(r.code);

    if (action === 'verify') {
      targetEntry.verificationStatus = 'Verificado';
      targetEntry.verifiedAt = nowIso;
      targetEntry.verifiedByEmail = adminEmail;
      targetEntry.invoiceNumber = sharedInvoiceNumber;
      if (note) {
        targetEntry.note = targetEntry.note ? `${targetEntry.note} · ${note}` : note;
      }
      if (!r.invoiceSequence) {
        const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
          ...db.reservations.map((item) => item.invoiceSequence),
          ...db.orders.map((item) => item.invoiceSequence),
        ]);
        r.invoiceSequence = nextInvSeq;
        db.billingCounters = {
          purchaseCount: db.billingCounters?.purchaseCount || 0,
          invoiceCount: nextInvSeq,
        };
      }
      r.invoiceNumber = sharedInvoiceNumber;
      r.invoiceIssuedAt = nowIso;
    } else {
      targetEntry.verificationStatus = 'Rechazado';
      targetEntry.verifiedAt = nowIso;
      targetEntry.verifiedByEmail = adminEmail;
      targetEntry.note = note
        ? `Rechazado: ${note}`
        : `${targetEntry.note ? `${targetEntry.note} · ` : ''}Comprobante rechazado por administración`;
    }

    const summaryAfter = computeReservationPaymentSummary({
      ...r,
      status: r.status === 'Cancelada' ? 'Cancelada' : 'Pendiente de pago',
    });
    r.paidAmountCOP = summaryAfter.verifiedPaidAmountCOP;
    r.balanceDueCOP = summaryAfter.remainingBalanceCOP;
    if (r.status !== 'Cancelada') {
      if (summaryAfter.remainingBalanceCOP === 0 && summaryAfter.verifiedPaidAmountCOP > 0) {
        r.status = 'Pagada';
        r.paymentStatus = 'Verificado';
        r.lastPaymentKind = 'pago_completo';
      } else {
        r.status = 'Pendiente de pago';
        r.paymentStatus = 'Pendiente';
        r.lastPaymentKind = summaryAfter.verifiedPaidAmountCOP > 0 ? 'abono' : undefined;
      }
    }

    saveDatabase(db);

    let emailNotification: ReservationEmailRecord | undefined;
    if (action === 'verify') {
      emailNotification = await sendReservationEmailNotification({
        reservation: r,
        latestEntry: targetEntry,
        type: 'payment_verified',
      });
    }

    return res.json({
      reservation: r,
      paymentEntry: targetEntry,
      reservations: db.reservations,
      expeditions: db.expeditions,
      ...(emailNotification ? { emailNotification } : {}),
    });
  });

  // Admin: Send or re-send 8-day Abono balance reminder email
  app.post('/api/admin/reservations/:id/abono-reminder', requireLeader, async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      return res.status(400).json({ message: 'Identificador de reserva inválido.' });
    }
    const r = db.reservations.find((item) => item.id === id);
    if (!r) return res.status(404).json({ message: 'Reserva no encontrada.' });

    const summary = computeReservationPaymentSummary(r);
    if (r.status === 'Cancelada' || !summary.hasAbono) {
      return res.status(400).json({
        message: 'Esta reserva no tiene un saldo pendiente por abono activo.',
      });
    }

    const emailNotification = await sendReservationEmailNotification({
      reservation: r,
      type: 'abono_8day_reminder',
    });
    r.abonoReminderSentAt = emailNotification.sentAt;
    r.abonoReminderDeliveryMode = emailNotification.deliveryMode;
    saveDatabase(db);

    return res.json({
      reservation: r,
      reservations: db.reservations,
      emailNotification,
    });
  });

  // Manual admin deletion of ANY reservation/sale (restores expedition spots if not cancelled yet, records tombstone)
  app.delete('/api/admin/reservations/:id', requireLeader, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      return res.status(400).json({ message: 'Identificador de reserva inválido.' });
    }
    const idx = db.reservations.findIndex((item) => item.id === id);
    if (idx === -1) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }
    const target = db.reservations[idx];
    if (target.status !== 'Cancelada') {
      const exp = db.expeditions.find((e) => e.id === target.expeditionId);
      if (exp) {
        syncExpeditionSummaryFromDepartures(exp);
        const dep =
          exp.departures?.find(
            (d) =>
              (target.departureId && d.id === target.departureId) ||
              (target.departureDateISO && d.dateISO === target.departureDateISO) ||
              d.dateLabel === target.dateLabel
          ) || exp.departures?.[0];
        if (dep) {
          dep.availableSpots = Math.min(dep.totalSpots, dep.availableSpots + target.spots);
          syncExpeditionSummaryFromDepartures(exp);
        } else {
          exp.availableSpots = Math.min(exp.totalSpots, exp.availableSpots + target.spots);
        }
      }
    }

    db.reservations.splice(idx, 1);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'reservations', target.id);
    saveDatabase(db);
    return res.json({
      deletedId: target.id,
      reservations: db.reservations,
      expeditions: db.expeditions,
      deletedRecordIds: db.deletedRecordIds,
    });
  });

  // Manual admin removal of a reservation's uploaded receipt image/video without deleting the reservation
  app.delete('/api/admin/reservations/:id/receipt', requireLeader, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const r = db.reservations.find((item) => item.id === id);
    if (!r) {
      return res.status(404).json({ message: 'Reserva no encontrada.' });
    }
    r.paymentReceiptUrl = undefined;
    r.paymentReceiptCloudUrl = undefined;
    r.paymentReceiptKind = undefined;
    r.paymentReceiptName = undefined;
    r.paymentReceiptUploadedAt = undefined;
    saveDatabase(db);
    return res.json({
      reservation: r,
      reservations: db.reservations,
    });
  });

  // Manual admin deletion of a store order (restores product stock if not yet cancelled, records tombstone)
  app.delete('/api/admin/orders/:id', requireLeader, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 128) {
      return res.status(400).json({ message: 'Identificador de pedido inválido.' });
    }
    const idx = db.orders.findIndex((item) => item.id === id);
    if (idx === -1) {
      return res.status(404).json({ message: 'Pedido no encontrado.' });
    }
    const target = db.orders[idx];
    if (target.status !== 'Cancelado') {
      for (const it of target.items) {
        const prod = db.products.find((p) => p.id === it.productId);
        if (prod) prod.stock += it.quantity;
      }
    }
    db.orders.splice(idx, 1);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'orders', target.id);
    saveDatabase(db);
    return res.json({
      deletedId: target.id,
      orders: db.orders,
      products: db.products,
      deletedRecordIds: db.deletedRecordIds,
    });
  });

  // Admin: Orders (verify payments, shipping status, cancellations with stock sync)
  app.patch('/api/admin/orders/:id', requireLeader, async (req, res) => {
    const o = db.orders.find((item) => item.id === req.params.id);
    if (!o) return res.status(404).json({ message: 'Pedido no encontrado.' });

    const b = req.body ?? {};
    const prevStatus = o.status;
    const prevPaymentStatus = o.paymentStatus;
    const allowedStatuses: OrderStatus[] = ['Confirmado', 'Pagado', 'Enviado', 'Cancelado'];
    const allowedPay: PaymentVerificationStatus[] = ['Pendiente', 'Verificado', 'Reembolsado'];

    if (allowedStatuses.includes(b.status)) o.status = b.status;
    if (allowedPay.includes(b.paymentStatus)) {
      o.paymentStatus = b.paymentStatus;
      if (b.paymentStatus === 'Verificado' && o.status === 'Confirmado') {
        o.status = 'Pagado';
      }
    }
    if (typeof b.paymentReference === 'string') {
      o.paymentReference = b.paymentReference.trim() || undefined;
    }

    if (prevStatus !== 'Cancelado' && o.status === 'Cancelado') {
      for (const it of o.items) {
        const prod = db.products.find((p) => p.id === it.productId);
        if (prod) prod.stock += it.quantity;
      }
    }

    if (
      o.status !== 'Cancelado' &&
      (o.paymentStatus === 'Verificado' || o.status === 'Pagado' || o.status === 'Enviado') &&
      !o.invoiceSequence
    ) {
      const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
        ...db.reservations.map((item) => item.invoiceSequence),
        ...db.orders.map((item) => item.invoiceSequence),
      ]);
      o.invoiceSequence = nextInvSeq;
      o.invoiceNumber = o.invoiceNumber || buildInvoiceNumber(o.orderNumber);
      o.invoiceIssuedAt = o.invoiceIssuedAt || new Date().toISOString();
      db.billingCounters = {
        purchaseCount: db.billingCounters?.purchaseCount || 0,
        invoiceCount: nextInvSeq,
      };
    }

    saveDatabase(db);

    let emailNotification: ReservationEmailRecord | undefined;
    if (
      prevPaymentStatus !== 'Verificado' &&
      o.paymentStatus === 'Verificado' &&
      o.status !== 'Cancelado'
    ) {
      emailNotification = await sendOrderInvoiceEmailNotification(o);
    }

    return res.json({
      order: o,
      orders: db.orders,
      products: db.products,
      ...(emailNotification ? { emailNotification } : {}),
    });
  });

  // Admin: Inquiries, Donations verification/accounting, Direct Support Chat & Reviews moderation
  app.patch('/api/admin/inquiries/:id', requireEditorOrLeader, (req, res) => {
    const inq = db.inquiries.find((i) => i.id === req.params.id);
    if (!inq) return res.status(404).json({ message: 'Consulta no encontrada.' });
    const b = req.body ?? {};
    const { user: adminUser } = getSession(req);

    if (typeof b.resolved === 'boolean') inq.resolved = b.resolved;
    if (typeof b.urgent === 'boolean') inq.urgent = b.urgent;
    if (typeof b.unreadByAdmin === 'boolean') inq.unreadByAdmin = b.unreadByAdmin;

    if (typeof b.topic === 'string') {
      const cleanTopic = b.topic.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (cleanTopic.length >= 2) {
        inq.topic = cleanTopic;
      }
    }

    if ('donationAmount' in b || 'donationCurrency' in b) {
      const targetCurrency = normalizeDonationCurrency(
        'donationCurrency' in b ? b.donationCurrency : inq.donationCurrency || 'COP'
      );
      if ('donationAmount' in b) {
        if (b.donationAmount === null || b.donationAmount === '') {
          inq.donationAmount = undefined;
          inq.donationCurrency = undefined;
        } else {
          const parsed = parseDonationAmount(b.donationAmount, targetCurrency);
          if (!parsed.ok) {
            return res.status(400).json({
              message: parsed.error || 'Ingresa una cantidad válida para la donación.',
            });
          }
          inq.donationAmount = parsed.amount;
          inq.donationCurrency = parsed.amount !== undefined ? targetCurrency : undefined;
        }
      } else if (inq.donationAmount !== undefined) {
        inq.donationCurrency = targetCurrency;
      }
    }

    if (typeof b.donationPaymentStatus === 'string') {
      const allowedStatuses: DonationPaymentStatus[] = [
        'Pendiente',
        'Verificado',
        'Rechazado',
      ];
      if (!allowedStatuses.includes(b.donationPaymentStatus as DonationPaymentStatus)) {
        return res.status(400).json({ message: 'Estado de verificación de donación no válido.' });
      }
      const nextStatus = b.donationPaymentStatus as DonationPaymentStatus;
      inq.donationPaymentStatus = nextStatus;
      if (nextStatus === 'Verificado') {
        inq.donationVerifiedAt = new Date().toISOString();
        inq.donationVerifiedBy = adminUser?.fullName || adminUser?.email || 'Administrador';
        inq.resolved = true;
        inq.unreadByAdmin = false;
      } else {
        inq.donationVerifiedAt = undefined;
        inq.donationVerifiedBy = undefined;
        if (nextStatus === 'Pendiente' && typeof b.resolved !== 'boolean') {
          inq.resolved = false;
        }
      }
    }

    saveDatabase(db);
    broadcastSupportEvent('support:updated', inq);
    return res.json({
      inquiry: toPublicInquiry(inq),
      inquiries: db.inquiries.map(toPublicInquiry),
    });
  });

  app.delete('/api/admin/inquiries/:id', requireEditorOrLeader, (req, res) => {
    const idx = db.inquiries.findIndex((i) => i.id === req.params.id);
    if (idx < 0) return res.status(404).json({ message: 'Mensaje no encontrado.' });
    const [removed] = db.inquiries.splice(idx, 1);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'inquiries', removed.id);
    saveDatabase(db);
    broadcastSupportEvent('support:deleted', removed);
    return res.json({
      deletedId: removed.id,
      inquiries: db.inquiries.map(toPublicInquiry),
      deletedRecordIds: db.deletedRecordIds,
    });
  });

  app.post('/api/admin/inquiries/:id/reply', requireEditorOrLeader, (req, res) => {
    const inq = db.inquiries.find((i) => i.id === req.params.id);
    if (!inq) return res.status(404).json({ message: 'Conversación no encontrada.' });
    const { text = '', attachmentUrl = '', attachmentKind = '', attachmentName = '' } =
      req.body ?? {};
    const cleanText = String(text || '').trim().slice(0, 1500);
    const cleanAttachmentUrl = normalizeExternalMediaUrl(String(attachmentUrl || ''));
    if (cleanAttachmentUrl && !isSafeMediaUrl(cleanAttachmentUrl)) {
      return res.status(400).json({ message: 'URL de archivo adjunto no permitida.' });
    }
    if (!cleanText && !cleanAttachmentUrl) {
      return res.status(400).json({ message: 'Escribe una respuesta o adjunta un archivo.' });
    }

    const { user: adminUser } = getSession(req);
    const now = new Date().toISOString();
    const replyMsg: SupportMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'admin',
      senderName: adminUser?.fullName || 'Administrador Nariño Tribu',
      text: cleanText || 'Archivo adjunto',
      attachmentUrl: cleanAttachmentUrl || undefined,
      attachmentKind:
        attachmentKind === 'image' || attachmentKind === 'video' || attachmentKind === 'audio'
          ? attachmentKind
          : cleanAttachmentUrl
          ? 'image'
          : undefined,
      attachmentName: cleanAttachmentUrl
        ? String(attachmentName || 'Archivo adjunto').trim().slice(0, 80)
        : undefined,
      createdAt: now,
    };

    const existing = getInquiryMessages(inq);
    inq.messages = [...existing, replyMsg];
    inq.unreadByAdmin = false;
    inq.lastMessageAt = now;
    saveDatabase(db);
    broadcastSupportEvent('support:new_message', inq, replyMsg);

    return res.status(201).json({
      inquiry: toPublicInquiry(inq),
      inquiries: db.inquiries.map(toPublicInquiry),
      message: replyMsg,
    });
  });

  app.patch('/api/admin/reviews/:id', requireLeader, (req, res) => {
    const rev = db.reviews.find((r) => r.id === req.params.id);
    if (!rev) return res.status(404).json({ message: 'Reseña no encontrada.' });
    if (typeof req.body?.featured === 'boolean') rev.featured = req.body.featured;
    saveDatabase(db);
    return res.json({ reviews: db.reviews });
  });

  app.delete('/api/admin/reviews/:id', requireLeader, (req, res) => {
    db.reviews = db.reviews.filter((r) => r.id !== req.params.id);
    db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'reviews', String(req.params.id || ''));
    saveDatabase(db);
    return res.json({ reviews: db.reviews, deletedRecordIds: db.deletedRecordIds });
  });

  // Admin: Site Config (Logo, Background, Quiénes Somos + RNT + Past Excursions, Territorio, DB Archive, Sheets)
  app.put('/api/admin/site-config', requireLeader, (req, res) => {
    const b = req.body ?? {};
    const prevConfigMediaUrls: Array<string | null | undefined> = [
      db.siteConfig.logoUrl,
      db.siteConfig.backgroundMediaUrl,
      ...(Array.isArray(db.siteConfig.audioTracks)
        ? db.siteConfig.audioTracks.map((t) => t?.url)
        : []),
      db.siteConfig.about?.rntCertificateImageUrl,
      ...(Array.isArray(db.siteConfig.about?.pastExcursions)
        ? db.siteConfig.about.pastExcursions.flatMap((pe) => [pe?.imageUrl, pe?.videoUrl])
        : []),
    ];
    const next = structuredClone(db.siteConfig);

    if (typeof b.brandName === 'string' && b.brandName.trim()) {
      next.brandName = b.brandName.trim().slice(0, 60);
    }
    if (b.adminWhatsapp !== undefined) {
      const rawWa = String(b.adminWhatsapp || '').trim();
      if (!rawWa) {
        next.adminWhatsapp = '';
      } else {
        const digits = sanitizeWhatsAppDigits(rawWa);
        if (!digits) {
          return res.status(400).json({
            message: 'Ingresa un número de WhatsApp válido (ej. +57 310 123 4567).',
          });
        }
        next.adminWhatsapp = `+${digits}`;
      }
    }
    if (b.firstTripDiscountPercent !== undefined) {
      const parsed = Math.floor(Number(b.firstTripDiscountPercent));
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 90) {
        return res.status(400).json({
          message: 'El descuento de primer viaje debe ser un porcentaje entre 0% y 90%.',
        });
      }
      next.firstTripDiscountPercent = parsed;
    }
    if (b.logoUrl !== undefined) {
      const logoStr = b.logoUrl ? String(b.logoUrl).trim() : null;
      if (!isSafeMediaUrl(logoStr)) {
        return res.status(400).json({ message: 'URL de logotipo no permitida.' });
      }
      next.logoUrl = logoStr;
    }
    if (
      ['obsidian-volcan', 'bosque-niebla', 'noche-cocha', 'tierra-paramo', 'custom'].includes(
        b.backgroundPreset
      )
    ) {
      next.backgroundPreset = b.backgroundPreset;
    }
    if (b.backgroundPattern !== undefined && isValidBackgroundPatternId(b.backgroundPattern)) {
      next.backgroundPattern = b.backgroundPattern;
    }
    if (b.backgroundPatternOpacity !== undefined) {
      next.backgroundPatternOpacity = clampPatternOpacity(b.backgroundPatternOpacity);
    }
    if (typeof b.backgroundPatternRandomEnabled === 'boolean') {
      next.backgroundPatternRandomEnabled = b.backgroundPatternRandomEnabled;
    }
    if (b.backgroundPatternRandomIntervalSec !== undefined) {
      next.backgroundPatternRandomIntervalSec = clampPatternRandomIntervalSec(
        b.backgroundPatternRandomIntervalSec
      );
    }
    if (typeof b.backgroundPatternMultiSelectEnabled === 'boolean') {
      next.backgroundPatternMultiSelectEnabled = b.backgroundPatternMultiSelectEnabled;
    }
    if (b.backgroundPatternRandomPool !== undefined) {
      next.backgroundPatternRandomPool = normalizeBackgroundPatternPool(
        b.backgroundPatternRandomPool
      ).slice(0, 25);
    }
    if (typeof b.customBgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.customBgColor.trim())) {
      next.customBgColor = b.customBgColor.trim();
    }
    if (b.backgroundMediaUrl !== undefined) {
      const bgUrl = b.backgroundMediaUrl ? String(b.backgroundMediaUrl).trim() : null;
      if (!isSafeMediaUrl(bgUrl)) {
        return res.status(400).json({ message: 'URL de fondo no permitida.' });
      }
      next.backgroundMediaUrl = bgUrl;
    }
    if (['none', 'image', 'video'].includes(b.backgroundMediaType)) {
      next.backgroundMediaType = b.backgroundMediaType;
    }
    if (b.backgroundOpacity !== undefined) {
      next.backgroundOpacity = Math.min(1, Math.max(0.05, Number(b.backgroundOpacity) || 0.35));
    }
    if (Array.isArray(b.audioTracks)) {
      const cleanedTracks: AudioTrack[] = [];
      for (const raw of b.audioTracks.slice(0, MAX_AUDIO_TRACKS)) {
        if (!raw || typeof raw !== 'object') continue;
        const t = raw as Record<string, unknown>;
        const url = typeof t.url === 'string' ? t.url.trim() : '';
        if (!url || !isSafeMediaUrl(url)) {
          return res.status(400).json({ message: 'URL de canción no permitida.' });
        }
        cleanedTracks.push({
          id:
            typeof t.id === 'string' && t.id.trim()
              ? t.id.trim().slice(0, 60)
              : `trk-${crypto.randomUUID().slice(0, 8)}`,
          title:
            typeof t.title === 'string' && t.title.trim()
              ? t.title.trim().slice(0, 80)
              : `Canción ${cleanedTracks.length + 1}`,
          url,
          mimeType:
            typeof t.mimeType === 'string' && t.mimeType.trim()
              ? t.mimeType.trim().slice(0, 60)
              : 'audio/mpeg',
          sizeBytes:
            typeof t.sizeBytes === 'number' && Number.isFinite(t.sizeBytes)
              ? Math.max(0, Math.floor(t.sizeBytes))
              : undefined,
          uploadedAt:
            typeof t.uploadedAt === 'string' && t.uploadedAt.trim()
              ? t.uploadedAt.trim().slice(0, 40)
              : undefined,
        });
      }
      next.audioTracks = cleanedTracks;
    }
    if (Array.isArray(b.guideSpecialties)) {
      const seen = new Set<string>();
      const cleanedSpecs: string[] = [];
      for (const rawSpec of b.guideSpecialties.slice(0, 40)) {
        if (typeof rawSpec !== 'string') continue;
        const clean = rawSpec.trim().replace(/\s+/g, ' ').slice(0, 60);
        if (!clean || clean.toLowerCase() === 'todos') continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        cleanedSpecs.push(clean);
      }
      if (cleanedSpecs.length > 0) {
        next.guideSpecialties = cleanedSpecs;
      }
    }

    if (b.about && typeof b.about === 'object') {
      if (typeof b.about.title === 'string') next.about.title = b.about.title.trim();
      if (typeof b.about.subtitle === 'string') next.about.subtitle = b.about.subtitle.trim();
      if (typeof b.about.description === 'string') next.about.description = b.about.description.trim();
      if (typeof b.about.rntNumber === 'string') next.about.rntNumber = b.about.rntNumber.trim().slice(0, 40);
      if (typeof b.about.rntStatusLabel === 'string') {
        next.about.rntStatusLabel = b.about.rntStatusLabel.trim().slice(0, 120);
      }
      if ('rntCertificateImageUrl' in b.about) {
        const certCheck = sanitizeAboutRntCertificateUrl(b.about.rntCertificateImageUrl);
        if (!certCheck.ok) {
          return res.status(400).json({
            message: 'URL inválida para la foto del registro de Cámara de Comercio / RNT.',
          });
        }
        next.about.rntCertificateImageUrl = certCheck.value;
      }
      const storeHeaderPatch = sanitizeStoreHeaderPatch(b.about);
      if (storeHeaderPatch.storeEyebrow !== undefined) {
        next.about.storeEyebrow = storeHeaderPatch.storeEyebrow;
      }
      if (storeHeaderPatch.storeTitle !== undefined) {
        next.about.storeTitle = storeHeaderPatch.storeTitle;
      }
      if (storeHeaderPatch.storeDescription !== undefined) {
        next.about.storeDescription = storeHeaderPatch.storeDescription;
      }
      if (Array.isArray(b.about.pastExcursions)) {
        for (const pe of b.about.pastExcursions) {
          if (!isSafeMediaUrl(pe?.imageUrl) || !isSafeMediaUrl(pe?.videoUrl)) {
            return res.status(400).json({ message: 'URL multimedia inválida en excursiones realizadas.' });
          }
        }
        next.about.pastExcursions = b.about.pastExcursions.map((pe: Record<string, unknown>) => ({
          id: String(pe.id || `past-${crypto.randomUUID().slice(0, 6)}`),
          title: String(pe.title || '').trim(),
          dateLabel: String(pe.dateLabel || '').trim(),
          location: String(pe.location || '').trim(),
          participantsCount: Math.max(1, Math.floor(Number(pe.participantsCount) || 10)),
          summary: String(pe.summary || '').trim(),
          imageUrl: String(pe.imageUrl || '').trim(),
          videoUrl: pe.videoUrl ? String(pe.videoUrl).trim() : undefined,
        }));
      }
    }

    if (b.territory && typeof b.territory === 'object') {
      next.territory = sanitizeTerritoryPatch(next.territory, b.territory);
    }

    if (b.electronicBilling && typeof b.electronicBilling === 'object') {
      next.electronicBilling = sanitizeElectronicBillingPatch(
        next.electronicBilling,
        b.electronicBilling
      );
    }

    if (b.googleSheets && typeof b.googleSheets === 'object') {
      const gs = b.googleSheets as Record<string, unknown>;
      const rawId = gs.spreadsheetId ? String(gs.spreadsheetId).trim() : null;
      const rawUrl = gs.spreadsheetUrl ? String(gs.spreadsheetUrl).trim() : null;
      const validId = rawId && /^[a-zA-Z0-9-_]{15,100}$/.test(rawId) ? rawId : null;
      const validUrl =
        rawUrl && /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9-_]+/.test(rawUrl)
          ? rawUrl
          : validId
          ? `https://docs.google.com/spreadsheets/d/${validId}/edit`
          : null;
      next.googleSheets = {
        spreadsheetId: validId,
        spreadsheetUrl: validUrl,
        spreadsheetTitle: gs.spreadsheetTitle
          ? String(gs.spreadsheetTitle).trim().slice(0, 120)
          : null,
        lastSyncedAt: gs.lastSyncedAt ? String(gs.lastSyncedAt).trim().slice(0, 40) : null,
      };
    }

    if (Array.isArray(b.archivedEventDatabaseIds)) {
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const rawItem of b.archivedEventDatabaseIds) {
        if (typeof rawItem !== 'string') continue;
        const trimmed = rawItem.trim();
        if (!trimmed || trimmed.length > 120 || seen.has(trimmed)) continue;
        seen.add(trimmed);
        cleaned.push(trimmed);
        if (cleaned.length >= 500) break;
      }
      next.archivedEventDatabaseIds = cleaned;
    }

    db.siteConfig = next;
    pruneReplacedLocalMedia(db, prevConfigMediaUrls);
    saveDatabase(db);
    return res.json({ siteConfig: db.siteConfig });
  });

  // Admin (Principal / Sub-Principal): Save draft message for an event WhatsApp campaign (preserves sent history)
  app.put('/api/admin/events/:eventId/whatsapp-campaign', requireLeader, (req, res) => {
    const rawEventId = String(req.params.eventId || '').trim().slice(0, 140);
    if (!rawEventId) {
      return res.status(400).json({ message: 'Identificador de evento inválido.' });
    }
    const body = req.body ?? {};
    if (typeof body.messageText !== 'string') {
      return res.status(400).json({ message: 'El mensaje debe ser un texto válido.' });
    }
    const messageText = body.messageText.trim().slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH);
    const session = getSession(req);
    const actorEmail = session.user?.email || INITIAL_ADMIN_EMAIL;
    const nowIso = new Date().toISOString();

    if (!db.eventWhatsappDispatches || typeof db.eventWhatsappDispatches !== 'object') {
      db.eventWhatsappDispatches = {};
    }
    const existing = db.eventWhatsappDispatches[rawEventId];
    const nextDispatch: EventWhatsappDispatch = {
      eventId: rawEventId,
      messageText,
      updatedAt: nowIso,
      updatedByEmail: actorEmail,
      sentRecipients: Array.isArray(existing?.sentRecipients) ? existing.sentRecipients : [],
    };
    db.eventWhatsappDispatches[rawEventId] = nextDispatch;
    saveDatabase(db);
    return res.json({
      dispatch: nextDispatch,
      eventWhatsappDispatches: db.eventWhatsappDispatches,
    });
  });

  // Admin (Principal / Sub-Principal): Record WhatsApp numbers sent so future travelers never duplicate prior sends
  app.post('/api/admin/events/:eventId/whatsapp-campaign/send', requireLeader, (req, res) => {
    const rawEventId = String(req.params.eventId || '').trim().slice(0, 140);
    if (!rawEventId) {
      return res.status(400).json({ message: 'Identificador de evento inválido.' });
    }
    const body = req.body ?? {};
    const messageText =
      typeof body.messageText === 'string'
        ? body.messageText.trim().slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH)
        : '';
    if (!messageText) {
      return res.status(400).json({
        message: 'Escribe el mensaje del administrador antes de registrarlo o enviarlo por WhatsApp.',
      });
    }
    if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
      return res.status(400).json({
        message: 'Selecciona al menos un número registrado pendiente para enviar el mensaje.',
      });
    }

    const rawAdditions: Array<{
      phoneDigits: string;
      phoneDisplay?: string;
      travelerName?: string;
      documentId?: string;
    }> = [];
    for (const item of body.recipients.slice(0, 300)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const digits = sanitizeWhatsAppDigits(String(rec.phoneDigits || ''));
      if (!digits) continue;
      rawAdditions.push({
        phoneDigits: digits,
        phoneDisplay:
          typeof rec.phoneDisplay === 'string' ? rec.phoneDisplay.trim().slice(0, 32) : undefined,
        travelerName:
          typeof rec.travelerName === 'string' ? rec.travelerName.trim().slice(0, 120) : undefined,
        documentId:
          typeof rec.documentId === 'string' ? rec.documentId.trim().slice(0, 40) : undefined,
      });
    }
    if (rawAdditions.length === 0) {
      return res.status(400).json({
        message: 'Ninguno de los destinatarios indicados tiene un número WhatsApp válido.',
      });
    }

    const session = getSession(req);
    const actorEmail = session.user?.email || INITIAL_ADMIN_EMAIL;
    const nowIso = new Date().toISOString();
    if (!db.eventWhatsappDispatches || typeof db.eventWhatsappDispatches !== 'object') {
      db.eventWhatsappDispatches = {};
    }
    const existing = db.eventWhatsappDispatches[rawEventId];
    const merged = mergeSentWhatsappRecipients({
      existingLogs: existing?.sentRecipients,
      additions: rawAdditions,
      messageText,
      sentByEmail: actorEmail,
      nowIso,
    });

    const nextDispatch: EventWhatsappDispatch = {
      eventId: rawEventId,
      messageText,
      updatedAt: nowIso,
      updatedByEmail: actorEmail,
      sentRecipients: merged.sentRecipients,
    };
    db.eventWhatsappDispatches[rawEventId] = nextDispatch;
    saveDatabase(db);
    return res.json({
      dispatch: nextDispatch,
      newlyRecordedCount: merged.newlyRecordedCount,
      skippedAlreadySentCount: merged.skippedAlreadySentCount,
      eventWhatsappDispatches: db.eventWhatsappDispatches,
    });
  });

  // Admin (Principal / Sub-Principal): Explicitly reset sent-recipient history for an event when starting a brand-new message
  app.post('/api/admin/events/:eventId/whatsapp-campaign/reset', requireLeader, (req, res) => {
    const rawEventId = String(req.params.eventId || '').trim().slice(0, 140);
    if (!rawEventId) {
      return res.status(400).json({ message: 'Identificador de evento inválido.' });
    }
    const body = req.body ?? {};
    const session = getSession(req);
    const actorEmail = session.user?.email || INITIAL_ADMIN_EMAIL;
    const nowIso = new Date().toISOString();
    if (!db.eventWhatsappDispatches || typeof db.eventWhatsappDispatches !== 'object') {
      db.eventWhatsappDispatches = {};
    }
    const existing = db.eventWhatsappDispatches[rawEventId];
    const nextMessage =
      typeof body.messageText === 'string'
        ? body.messageText.trim().slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH)
        : existing?.messageText || '';

    const nextDispatch: EventWhatsappDispatch = {
      eventId: rawEventId,
      messageText: nextMessage,
      updatedAt: nowIso,
      updatedByEmail: actorEmail,
      sentRecipients: [],
    };
    db.eventWhatsappDispatches[rawEventId] = nextDispatch;
    saveDatabase(db);
    return res.json({
      dispatch: nextDispatch,
      eventWhatsappDispatches: db.eventWhatsappDispatches,
    });
  });

  // Admin & Shop Editor: Update Store Page Header Copy (eyebrow, title, main description)
  app.put('/api/admin/store-header', requireEditorOrLeader, (req, res) => {
    const patch = sanitizeStoreHeaderPatch(req.body ?? {});
    const next = structuredClone(db.siteConfig);
    if (patch.storeEyebrow !== undefined) {
      next.about.storeEyebrow = patch.storeEyebrow;
    }
    if (patch.storeTitle !== undefined) {
      next.about.storeTitle = patch.storeTitle;
    }
    if (patch.storeDescription !== undefined) {
      next.about.storeDescription = patch.storeDescription;
    }
    db.siteConfig = next;
    saveDatabase(db);
    return res.json({ siteConfig: db.siteConfig });
  });

  // Admin: Media Upload (Images <= 5 MB JPG/PNG/WebP, Short Videos <= 15 MB MP4/WebM, Audio <= 15 MB)
  app.post('/api/admin/upload', requireEditorOrLeader, (req, res) => {
    const result = processAndSaveMediaUpload(req.body);
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }
    db.mediaLibrary.unshift(result.asset);
    saveDatabase(db);
    return res.status(201).json({ asset: result.asset, mediaLibrary: db.mediaLibrary });
  });

  // Guides & Editors: Image-only upload for expedition leader profile photo
  app.post('/api/admin/guides/upload-photo', requireAdmin, (req, res) => {
    const result = processAndSaveMediaUpload(req.body);
    if (!result.ok) {
      return res.status(result.status).json({ message: result.message });
    }
    if (result.asset.kind !== 'image') {
      if (result.asset.url.startsWith('/uploads/')) {
        const basename = path.basename(result.asset.url);
        const fp = path.join(UPLOADS_DIR, basename);
        if (fp.startsWith(UPLOADS_DIR) && fs.existsSync(fp)) {
          fs.unlinkSync(fp);
        }
      }
      return res
        .status(400)
        .json({ message: 'La foto del líder de expedición debe ser una imagen JPG, PNG o WebP.' });
    }
    db.mediaLibrary.unshift(result.asset);
    saveDatabase(db);
    return res.status(201).json({ asset: result.asset, mediaLibrary: db.mediaLibrary });
  });

  app.delete('/api/admin/media/:id', requireLeader, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    if (!targetId) return res.status(400).json({ message: 'ID de archivo inválido.' });
    const idx = db.mediaLibrary.findIndex((m) => m.id === targetId);
    if (idx >= 0) {
      const [removed] = db.mediaLibrary.splice(idx, 1);

      if (removed.url.startsWith('/uploads/')) {
        const basename = path.basename(removed.url);
        for (const dir of Array.from(new Set([UPLOADS_DIR, PUBLIC_UPLOADS_DIR, LEGACY_UPLOADS_DIR]))) {
          const targetPath = path.resolve(dir, basename);
          if (targetPath.startsWith(dir + path.sep) && fs.existsSync(targetPath)) {
            try {
              fs.unlinkSync(targetPath);
            } catch {
              // ignore unlink race
            }
          }
        }
        if (isPostgresReady()) {
          void deleteMediaFromPostgres(basename);
        }
      }
      db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'media', removed.id);
    } else {
      // Permanently tombstone ghost/cloud-only IDs so they never reappear
      db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'media', targetId);
    }

    if (Array.isArray(db.siteConfig.audioTracks)) {
      const nextTracks = db.siteConfig.audioTracks.filter((t) => t?.id !== targetId);
      if (nextTracks.length !== db.siteConfig.audioTracks.length) {
        db.siteConfig.audioTracks = nextTracks;
      }
    }

    saveDatabase(db);
    return res.json({ mediaLibrary: db.mediaLibrary, deletedRecordIds: db.deletedRecordIds });
  });

  // Admin: Migrate resolved tribu-media:// / tribu-receipt:// references into permanent /uploads/ + PostgreSQL storage
  app.post('/api/admin/migrate-cloud-media', requireLeader, (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const replacements: Record<string, string> = {};
    let savedCount = 0;

    for (const raw of items.slice(0, 60)) {
      const refUrl = typeof raw?.refUrl === 'string' ? raw.refUrl.trim() : '';
      const dataBase64 = typeof raw?.dataBase64 === 'string' ? raw.dataBase64.trim() : '';
      const mimeType = typeof raw?.mimeType === 'string' ? raw.mimeType.trim() : 'image/jpeg';
      const filename = typeof raw?.filename === 'string' ? raw.filename.trim() : 'migrated.jpg';
      if ((!isCloudMediaRef(refUrl) && !isCloudReceiptRef(refUrl)) || !dataBase64) continue;
      const saved = processAndSaveMediaUpload({ filename, mimeType, dataBase64 });
      if (saved.ok) {
        replacements[refUrl] = saved.asset.url;
        db.mediaLibrary.unshift(saved.asset);
        savedCount += 1;
      }
    }

    const replaceRefs = (value: unknown): unknown => {
      if (typeof value === 'string') return replacements[value] || value;
      if (Array.isArray(value)) return value.map(replaceRefs);
      if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          out[k] = replaceRefs(v);
        }
        return out;
      }
      return value;
    };

    if (savedCount > 0) {
      db.siteConfig = replaceRefs(db.siteConfig) as SiteConfig;
      db.expeditions = replaceRefs(db.expeditions) as Expedition[];
      db.guides = replaceRefs(db.guides) as Guide[];
      db.products = replaceRefs(db.products) as Product[];
      db.posts = replaceRefs(db.posts) as CommunityPost[];
      db.reservations = replaceRefs(db.reservations) as Reservation[];
      db.orders = replaceRefs(db.orders) as Order[];
      saveDatabase(db);
    }

    return res.json({
      ok: true,
      migratedCount: savedCount,
      replacements,
      siteConfig: db.siteConfig,
      expeditions: db.expeditions,
      guides: db.guides,
      products: db.products,
      posts: db.posts,
    });
  });

  // Admin: Non-destructive hydration & union merge from Firestore cloud snapshot after container restart
  app.post('/api/admin/sync-from-cloud', requireLeader, (req, res) => {
    const body = (req.body || {}) as {
      siteConfig?: Partial<SiteConfig> | null;
      expeditions?: Expedition[] | null;
      guides?: Guide[] | null;
      products?: Product[] | null;
      posts?: CommunityPost[] | null;
      reviews?: UserReview[] | null;
      reservations?: Reservation[] | null;
      orders?: Order[] | null;
      inquiries?: Inquiry[] | null;
      guestConsents?: GuestConsentProfile[] | null;
      users?: Partial<MemberUser>[] | null;
      eventWhatsappDispatches?: Record<string, EventWhatsappDispatch> | null;
      deletedRecordIds?: Partial<DeletedRecordIds> | null;
      adminRegistry?: { emails?: string[]; principalEmails?: string[] } | null;
      cloudTimestamps?: Partial<Record<SyncSectionKey, number>>;
    };

    const mergedDeleted = mergeDeletedRecordIds(db.deletedRecordIds, body.deletedRecordIds);
    db.deletedRecordIds = mergedDeleted;
    const deletedMediaSet = new Set(mergedDeleted.media);
    db.mediaLibrary = db.mediaLibrary.filter((m) => !deletedMediaSet.has(m.id));
    const syncedSections: SyncSectionKey[] = [];

    const localSiteConfigTs = Number(db.contentUpdatedAt?.siteConfig ?? 0);
    const cloudSiteConfigTs = Number(body.cloudTimestamps?.siteConfig ?? 0);
    const shouldApplyCloudSiteConfig =
      Boolean(body.siteConfig && typeof body.siteConfig === 'object' && !Array.isArray(body.siteConfig)) &&
      !(localSiteConfigTs > 0 && cloudSiteConfigTs > 0 && localSiteConfigTs > cloudSiteConfigTs);

    if (shouldApplyCloudSiteConfig && body.siteConfig) {
      const sc = body.siteConfig;
      const merged: SiteConfig = {
        ...db.siteConfig,
        ...(typeof sc.brandName === 'string' && sc.brandName.trim()
          ? { brandName: sc.brandName.trim().slice(0, 120) }
          : {}),
        ...(sc.logoUrl === null || (typeof sc.logoUrl === 'string' && isSafeMediaUrl(sc.logoUrl))
          ? { logoUrl: sc.logoUrl ? sc.logoUrl.trim() : null }
          : {}),
        ...(typeof sc.adminWhatsapp === 'string'
          ? { adminWhatsapp: sc.adminWhatsapp.trim().slice(0, 40) }
          : {}),
        ...(typeof sc.firstTripDiscountPercent === 'number' &&
        Number.isFinite(sc.firstTripDiscountPercent)
          ? {
              firstTripDiscountPercent: normalizeFirstTripDiscountPercent(
                sc.firstTripDiscountPercent
              ),
            }
          : {}),
        ...(typeof sc.backgroundPreset === 'string'
          ? { backgroundPreset: sc.backgroundPreset as SiteConfig['backgroundPreset'] }
          : {}),
        ...(typeof sc.customBgColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(sc.customBgColor.trim())
          ? { customBgColor: sc.customBgColor.trim() }
          : {}),
        ...(sc.backgroundMediaUrl === null ||
        (typeof sc.backgroundMediaUrl === 'string' && isSafeMediaUrl(sc.backgroundMediaUrl))
          ? { backgroundMediaUrl: sc.backgroundMediaUrl ? sc.backgroundMediaUrl.trim() : null }
          : {}),
        ...(sc.backgroundMediaType === 'none' ||
        sc.backgroundMediaType === 'image' ||
        sc.backgroundMediaType === 'video'
          ? { backgroundMediaType: sc.backgroundMediaType }
          : {}),
        ...(typeof sc.backgroundOpacity === 'number' && Number.isFinite(sc.backgroundOpacity)
          ? { backgroundOpacity: Math.min(1, Math.max(0, sc.backgroundOpacity)) }
          : {}),
        ...(typeof sc.backgroundPattern === 'string' &&
        isValidBackgroundPatternId(sc.backgroundPattern)
          ? { backgroundPattern: sc.backgroundPattern }
          : {}),
        ...(typeof sc.backgroundPatternOpacity === 'number' &&
        Number.isFinite(sc.backgroundPatternOpacity)
          ? { backgroundPatternOpacity: clampPatternOpacity(sc.backgroundPatternOpacity) }
          : {}),
        ...(typeof sc.backgroundPatternRandomEnabled === 'boolean'
          ? { backgroundPatternRandomEnabled: sc.backgroundPatternRandomEnabled }
          : {}),
        ...(typeof sc.backgroundPatternRandomIntervalSec === 'number' &&
        Number.isFinite(sc.backgroundPatternRandomIntervalSec)
          ? {
              backgroundPatternRandomIntervalSec: clampPatternRandomIntervalSec(
                sc.backgroundPatternRandomIntervalSec
              ),
            }
          : {}),
        ...(typeof sc.backgroundPatternMultiSelectEnabled === 'boolean'
          ? { backgroundPatternMultiSelectEnabled: sc.backgroundPatternMultiSelectEnabled }
          : {}),
        ...(Array.isArray(sc.backgroundPatternRandomPool)
          ? {
              backgroundPatternRandomPool: normalizeBackgroundPatternPool(
                sc.backgroundPatternRandomPool
              ).slice(0, 25),
            }
          : {}),
        ...(Array.isArray(sc.audioTracks)
          ? {
              audioTracks: sc.audioTracks
                .filter((t) => t && (!t.id || !deletedMediaSet.has(String(t.id))))
                .slice(0, MAX_AUDIO_TRACKS),
            }
          : {}),
        ...(sc.about && typeof sc.about === 'object'
          ? {
              about: (() => {
                const mergedAbout = { ...db.siteConfig.about, ...sc.about };
                if ('rntCertificateImageUrl' in sc.about) {
                  const certCheck = sanitizeAboutRntCertificateUrl(sc.about.rntCertificateImageUrl);
                  mergedAbout.rntCertificateImageUrl = certCheck.ok
                    ? certCheck.value
                    : db.siteConfig.about.rntCertificateImageUrl;
                }
                return mergedAbout;
              })(),
            }
          : {}),
        ...(sc.territory && typeof sc.territory === 'object'
          ? {
              territory: sanitizeTerritoryPatch(db.siteConfig.territory, sc.territory),
            }
          : {}),
        ...(sc.electronicBilling && typeof sc.electronicBilling === 'object'
          ? {
              electronicBilling: sanitizeElectronicBillingPatch(
                db.siteConfig.electronicBilling,
                sc.electronicBilling
              ),
            }
          : {}),
        ...(Array.isArray(sc.guideSpecialties)
          ? { guideSpecialties: sc.guideSpecialties.slice(0, 30) }
          : {}),
        ...(sc.googleSheets && typeof sc.googleSheets === 'object'
          ? { googleSheets: { ...db.siteConfig.googleSheets, ...sc.googleSheets } }
          : {}),
        ...(Array.isArray(sc.archivedEventDatabaseIds)
          ? { archivedEventDatabaseIds: sc.archivedEventDatabaseIds.slice(0, 100) }
          : {}),
      };
      db.siteConfig = merged;
      syncedSections.push('siteConfig');
    }

    if (Array.isArray(body.expeditions)) {
      const validCloudExps = body.expeditions
        .slice(0, 100)
        .filter((e) => e && typeof e.id === 'string' && typeof e.title === 'string');
      if (validCloudExps.length > 0 || body.expeditions.length === 0) {
        db.expeditions = mergeRecordsPreservingNonDeleted({
          local: validCloudExps,
          cloud: db.expeditions,
          deletedIds: mergedDeleted.expeditions,
        });
        syncedSections.push('expeditions');
      }
    }
    if (Array.isArray(body.guides)) {
      const validCloudGuides = body.guides
        .slice(0, 100)
        .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string');
      db.guides = mergeRecordsPreservingNonDeleted({
        local: validCloudGuides,
        cloud: db.guides,
        deletedIds: mergedDeleted.guides,
      });
      syncedSections.push('guides');
    }
    if (Array.isArray(body.products)) {
      const validCloudProds = body.products
        .slice(0, 100)
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
      db.products = mergeRecordsPreservingNonDeleted({
        local: validCloudProds,
        cloud: db.products,
        deletedIds: mergedDeleted.products,
      });
      syncedSections.push('products');
    }
    if (Array.isArray(body.posts)) {
      const validCloudPosts = body.posts
        .slice(0, 100)
        .filter((p) => p && typeof p.id === 'string' && typeof p.title === 'string');
      db.posts = mergeRecordsPreservingNonDeleted({
        local: validCloudPosts,
        cloud: db.posts,
        deletedIds: mergedDeleted.posts,
      });
      syncedSections.push('posts');
    }
    if (Array.isArray(body.reviews)) {
      const validCloudReviews = body.reviews
        .slice(0, 100)
        .filter((r) => r && typeof r.id === 'string' && typeof r.authorName === 'string');
      db.reviews = mergeRecordsPreservingNonDeleted({
        local: validCloudReviews,
        cloud: db.reviews,
        deletedIds: mergedDeleted.reviews,
      });
      syncedSections.push('reviews');
    }

    // Non-destructive union merge of all operational records (NEVER drops existing sales/orders/users/receipts)
    if (Array.isArray(body.reservations)) {
      const validCloudRes = body.reservations.filter(
        (r): r is Reservation => Boolean(r && typeof r.id === 'string' && typeof r.code === 'string')
      );
      db.reservations = mergeRecordsPreservingNonDeleted({
        local: db.reservations,
        cloud: validCloudRes,
        deletedIds: mergedDeleted.reservations,
        mergeExisting: mergeReservationPair,
      });
    }
    if (Array.isArray(body.orders)) {
      const validCloudOrders = body.orders.filter(
        (o): o is Order => Boolean(o && typeof o.id === 'string' && typeof o.orderNumber === 'string')
      );
      db.orders = mergeRecordsPreservingNonDeleted({
        local: db.orders,
        cloud: validCloudOrders,
        deletedIds: mergedDeleted.orders,
        mergeExisting: mergeOrderPair,
      });
    }
    if (Array.isArray(body.inquiries)) {
      const validCloudInqs = body.inquiries.filter(
        (i): i is StoredInquiry => Boolean(i && typeof i.id === 'string' && typeof i.email === 'string')
      );
      db.inquiries = consolidateUserSupportThreads(
        mergeRecordsPreservingNonDeleted({
          local: db.inquiries,
          cloud: validCloudInqs,
          deletedIds: mergedDeleted.inquiries,
          mergeExisting: (l, c) => mergeInquiryPair(l, c) as StoredInquiry,
        })
      );
    }
    if (Array.isArray(body.guestConsents)) {
      const validGuests = body.guestConsents.filter(
        (g): g is GuestConsentProfile =>
          Boolean(g && typeof g.id === 'string' && typeof g.documentKey === 'string')
      );
      db.guestConsents = mergeRecordsPreservingNonDeleted({
        local: db.guestConsents,
        cloud: validGuests,
      });
    }
    // Non-destructive union merge of cloud admins_registry (never drops or downgrades existing staff roles)
    if (body.adminRegistry && typeof body.adminRegistry === 'object') {
      const nowIso = new Date().toISOString();
      const cloudPrincipalSet = new Set<string>(
        Array.isArray(body.adminRegistry.principalEmails)
          ? body.adminRegistry.principalEmails
              .map((e) => String(e || '').trim().toLowerCase())
              .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
          : []
      );
      const cloudEmailSet = new Set<string>(
        Array.isArray(body.adminRegistry.emails)
          ? body.adminRegistry.emails
              .map((e) => String(e || '').trim().toLowerCase())
              .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
          : []
      );
      for (const p of cloudPrincipalSet) cloudEmailSet.add(p);

      const lookupNameForEmail = (email: string): string => {
        const fromIncoming = Array.isArray(body.users)
          ? body.users.find((u) => u && String(u.email || '').trim().toLowerCase() === email)
          : undefined;
        if (fromIncoming?.fullName && String(fromIncoming.fullName).trim()) {
          return String(fromIncoming.fullName).trim().slice(0, 120);
        }
        const fromLocal = db.users.find((u) => u.email.toLowerCase() === email);
        if (fromLocal?.fullName) return fromLocal.fullName;
        return email.split('@')[0] || 'Administrador';
      };

      const revokedSet = new Set(
        (db.revokedAdminEmails || []).map((e) => String(e || '').trim().toLowerCase())
      );
      for (const email of cloudEmailSet) {
        if (revokedSet.has(email)) continue;
        const existingAcct = db.adminAccounts.find((a) => a.email.toLowerCase() === email);
        const isPrincipal = email === INITIAL_ADMIN_EMAIL || cloudPrincipalSet.has(email);
        if (existingAcct) {
          existingAcct.active = true;
          if (isPrincipal && existingAcct.role !== 'principal') {
            existingAcct.role = 'principal';
            existingAcct.updatedAt = nowIso;
          }
        } else {
          db.adminAccounts.push({
            email,
            fullName: lookupNameForEmail(email),
            role: isPrincipal ? 'principal' : 'sub_principal',
            active: true,
            linkedGuideId: null,
            hasPassword: false,
            addedAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }
      syncLegacyAdminEmails(db);
    }

    if (Array.isArray(body.users)) {
      const mergedUsers = mergeUserListPreservingConsent(db.users, body.users);
      db.users = mergedUsers.map((u) => {
        const randCreds = u.passwordHash ? null : hashPassword(crypto.randomBytes(24).toString('hex'));
        return applyDemoUserDefaultsPreservingCustom({
          ...u,
          passwordHash: u.passwordHash || randCreds?.hash || '',
          passwordSalt: u.passwordSalt || randCreds?.salt || '',
          role: findActiveAdminAccount(db, u.email) ? 'admin' : u.role === 'admin' ? 'admin' : 'member',
        });
      });
    } else if (body.adminRegistry && typeof body.adminRegistry === 'object') {
      db.users = db.users.map((u) =>
        findActiveAdminAccount(db, u.email) ? { ...u, role: 'admin' } : u
      );
    }
    if (body.eventWhatsappDispatches && typeof body.eventWhatsappDispatches === 'object') {
      db.eventWhatsappDispatches = mergeWhatsappDispatches(
        db.eventWhatsappDispatches,
        body.eventWhatsappDispatches
      );
    }

    saveDatabase(db, {
      fromCloudSync: true,
      cloudTimestamps: body.cloudTimestamps,
      syncedSections,
    });
    return res.json({
      ok: true,
      siteConfig: db.siteConfig,
      expeditions: db.expeditions,
      guides: db.guides,
      products: db.products,
      posts: db.posts,
      reviews: db.reviews,
      reservations: db.reservations,
      orders: db.orders,
      inquiries: db.inquiries.map(toPublicInquiry),
      guestConsents: db.guestConsents,
      users: db.users.map((u) => toPublicUser(u, findActiveAdminAccount(db, u.email))),
      eventWhatsappDispatches: db.eventWhatsappDispatches || {},
      deletedRecordIds: db.deletedRecordIds,
      adminAccounts: db.adminAccounts.map((a) => toPublicAdminAccount(a, db)),
      adminEmails: db.adminEmails,
      contentUpdatedAt: db.contentUpdatedAt || {},
    });
  });

  // Always return structured JSON on unknown /api routes or unexpected API errors
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Ruta de API no encontrada.' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const msg =
        status === 413
          ? 'El archivo supera el tamaño máximo permitido.'
          : 'Error interno al procesar la solicitud en el servidor.';
      res.status(status).json({ message: msg });
    }
  );

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const useStaticDist =
    process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexPath);

  if (!useStaticDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('La aplicación se está actualizando. Recarga en unos segundos.');
        return;
      }
      res.sendFile(distIndexPath, (err) => {
        if (err && !res.headersSent) {
          res.status(503).send('La aplicación se está actualizando. Recarga en unos segundos.');
        }
      });
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws/support') {
      return;
    }

    const role = reqUrl.searchParams.get('role');
    if (role === 'admin') {
      const queryToken = reqUrl.searchParams.get('token') || undefined;
      const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      const parsed = verifySession(queryToken || cookieToken);
      let authorized = false;
      if (parsed) {
        if (parsed.uid === 'admin-panel-root' && parsed.role === 'admin') {
          authorized = true;
        } else if (parsed.uid.startsWith('staff:')) {
          const staffEmail = parsed.uid.slice('staff:'.length).trim().toLowerCase();
          const staffAcct = findActiveAdminAccount(db, staffEmail);
          if (staffAcct && staffAcct.role !== 'guia') {
            authorized = true;
          }
        } else {
          const found = db.users.find((u) => u.id === parsed.uid);
          if (found) {
            const staffAcct = findActiveAdminAccount(db, found.email);
            if (staffAcct && staffAcct.role !== 'guia') {
              authorized = true;
            }
          }
        }
      }
      if (!authorized) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        adminWsClients.add(ws);
        ws.on('close', () => adminWsClients.delete(ws));
        ws.on('error', () => adminWsClients.delete(ws));
        ws.send(JSON.stringify({ type: 'support:connected', role: 'admin' }));
      });
      return;
    }

    if (role === 'user') {
      const inquiryId = reqUrl.searchParams.get('inquiryId') || '';
      const token = reqUrl.searchParams.get('token') || '';
      const inq = db.inquiries.find((i) => i.id === inquiryId);
      if (!inq || !inq.clientToken || !token || !constantTimeStringEqual(token, inq.clientToken)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        let set = threadWsClients.get(inq.id);
        if (!set) {
          set = new Set();
          threadWsClients.set(inq.id, set);
        }
        set.add(ws);
        const cleanup = () => {
          const cur = threadWsClients.get(inq.id);
          if (cur) {
            cur.delete(ws);
            if (cur.size === 0) threadWsClients.delete(inq.id);
          }
        };
        ws.on('close', cleanup);
        ws.on('error', cleanup);
        ws.send(
          JSON.stringify({
            type: 'support:connected',
            role: 'user',
            inquiry: toPublicInquiry(inq),
          })
        );
      });
      return;
    }

    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
  });

  httpServer.listen(port, '0.0.0.0', () => {
    const modeLabel = isPostgresReady()
      ? 'PostgreSQL + disk'
      : isPostgresConfigured()
      ? 'disk (PostgreSQL unavailable)'
      : process.env.DATA_DIR
      ? `volume (${DATA_DIR})`
      : 'local disk (./data)';
    console.log(`Nariño Tribu server listening on http://localhost:${port} · storage: ${modeLabel}`);
    void processDueAbonoReminders();
    setInterval(() => {
      void processDueAbonoReminders();
    }, 60 * 60 * 1000).unref();
  });

  const handleShutdown = async (signal: string) => {
    console.log(`[Server] Received ${signal}, flushing storage...`);
    await closePostgresStore();
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}

startServer();
