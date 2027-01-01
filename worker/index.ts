import {
  SEED_EXPEDITIONS,
  SEED_GUIDES,
  SEED_POSTS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
  SEED_SITE_CONFIG,
} from '../src/data/seedData.ts';
import {
  getAdminPermissions,
  isPinOnlyPostUpdate,
  normalizeAdminAccounts,
  normalizeBlockedDocumentId,
  PRIMARY_ADMIN_EMAIL,
} from '../src/utils/adminPermissions.ts';
import {
  EMPTY_DELETED_RECORD_IDS,
  addDeletedRecordId,
  isCloudMediaRef,
  isCloudReceiptRef,
  mergeDeletedRecordIds,
  mergeInquiryPair,
  mergeOrderPair,
  mergeRecordsPreservingNonDeleted,
  mergeReservationPair,
  mergeUserListPreservingConsent,
  mergeWhatsappDispatches,
  normalizeDeletedRecordIds,
  type DeletedRecordIds,
} from '../src/utils/cloudSyncHelpers.ts';
import { getNextSequentialNumber } from '../src/utils/invoiceSequence.ts';
import {
  buildInvoiceNumber,
  collectReservationNotificationRecipients,
  computeReservationPaymentSummary,
} from '../src/utils/paymentLedger.ts';
import { evaluateReservationQrCheckIn } from '../src/utils/qrCheckInLogic.ts';
import {
  evaluateReceiptPaymentRule,
  EXPECTED_PAYMENT_PHONE,
  findDuplicateReceiptReference,
  formatDuplicateReceiptMessage,
  normalizePaymentChannel,
} from '../src/utils/receiptValidation.ts';
import {
  buildAbono8DayReminderEmail,
  buildPaymentNotFoundEmail,
  buildPaymentVerifiedEmail,
  buildReservationReceivedEmail,
} from '../src/utils/reservationEmails.ts';
import {
  applyRetentionPolicyToState,
  buildLedgerEntryFromOrder,
  buildLedgerEntryFromReservation,
  pruneInactiveUsers,
  upsertAccountingLedgerEntry,
} from '../src/utils/retentionPolicy.ts';
import {
  appendConsentVersionHistory,
  calculateCartTotals,
  calculatePrivateGuidePricing,
  calculateReservationPricing,
  findDuplicateTravelerDocumentsInDeparture,
  findDuplicateTravelerDocumentsInList,
  findDuplicateTravelerEmailsInDeparture,
  findExistingSelfReservationInDeparture,
  findForbiddenBrandPhraseInPayload,
  formatDateISOToSpanishLabel,
  formatDepartureRegistrationCutoff,
  getExpeditionDepartures,
  hasAssignedStaffRole,
  isDepartureRegistrationClosed,
  isSameExpeditionDeparture,
  isSafeMediaUrl,
  isValidPrivateGuideRouteType,
  MAX_AUDIO_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  normalizeDisabledPrivateRoutes,
  normalizeDocumentIdKey,
  PRIVATE_GUIDE_VIATICOS_NOTICE,
  sanitizeAboutRntCertificateUrl,
  sanitizeStoreHeaderPatch,
  syncExpeditionSummaryFromDepartures,
  validateMemberProfileInput,
  validatePrivateGuideBookingInput,
  validateReservationPaymentReceipt,
} from '../src/utils/tribuLogic.ts';
import {
  mergeSentWhatsappRecipients,
  normalizeEventWhatsappDispatches,
} from '../src/utils/whatsappCampaign.ts';
import type {
  AccountingLedgerEntry,
  AdminAccount,
  AdminRole,
  AnalyticsDailyBucket,
  BillingCounters,
  BlockedDocumentEntry,
  BloodType,
  CommunityPost,
  DocumentType,
  EventWhatsappDispatch,
  Expedition,
  GuestConsentProfile,
  Guide,
  Inquiry,
  MediaAsset,
  MemberUser,
  Order,
  PaymentChannel,
  PaymentEntryKind,
  PostComment,
  Product,
  ReceiptValidationSummary,
  Reservation,
  ReservationEmailRecord,
  ReservationPaymentEntry,
  RetentionCleanupSummary,
  SiteConfig,
  StaffInvitation,
  StaffInvitationRole,
  TravelerGender,
  UserReview,
} from '../src/types/tribu.ts';
import {
  constantTimeEqual,
  decodeBase64Data,
  detectFileSignature,
  encodeBytesToBase64,
  hashPassword,
  randomHex,
  signSessionToken,
  verifyFirebaseGoogleIdToken,
  verifyPassword,
  verifySessionToken,
} from './crypto.ts';
import type { D1Database, WorkerEnv } from './types.ts';

interface StoredUser extends MemberUser {
  role: 'member' | 'admin';
  passwordHash: string;
  passwordSalt: string;
  googleUid?: string;
  blocked?: boolean;
}

interface StoredInquiry extends Inquiry {
  clientToken?: string;
}

interface StoredAdminAccount extends AdminAccount {
  passwordHash?: string;
  passwordSalt?: string;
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
  adminEmails: string[];
  adminAccounts: StoredAdminAccount[];
  revokedAdminEmails?: string[];
  staffInvitations: StaffInvitation[];
  blockedDocuments: BlockedDocumentEntry[];
  lastSeenNewUsersAt?: string;
  analyticsBuckets: AnalyticsDailyBucket[];
  eventWhatsappDispatches?: Record<string, EventWhatsappDispatch>;
  deletedRecordIds?: DeletedRecordIds;
  billingCounters?: BillingCounters;
  accountingLedger?: AccountingLedgerEntry[];
  lastRetentionCleanupAt?: string;
  contentUpdatedAt?: Partial<
    Record<'siteConfig' | 'expeditions' | 'guides' | 'products' | 'posts' | 'reviews', number>
  >;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0017772940';
const SESSION_COOKIE = 'tribu_session';
const MAX_D1_BLOB_BYTES = 700_000;
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS tribu_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tribu_config (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tribu_media_meta (filename TEXT PRIMARY KEY, content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, storage TEXT NOT NULL DEFAULT 'r2', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tribu_media_blobs (filename TEXT PRIMARY KEY, content_type TEXT NOT NULL, data_base64 TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
];

let schemaReady = false;
let fallbackMemoryDb: TribuDatabase | null = null;
let fallbackMemorySecret: string | null = null;

function createInitialDb(): TribuDatabase {
  const now = new Date().toISOString();
  const founderAccount: StoredAdminAccount = {
    email: PRIMARY_ADMIN_EMAIL,
    fullName: 'Administrador Principal',
    role: 'principal',
    active: true,
    addedAt: now,
  };
  return {
    expeditions: structuredClone(SEED_EXPEDITIONS),
    products: structuredClone(SEED_PRODUCTS),
    guides: structuredClone(SEED_GUIDES),
    posts: structuredClone(SEED_POSTS),
    reservations: [],
    orders: [],
    inquiries: [],
    reviews: structuredClone(SEED_REVIEWS),
    mediaLibrary: [],
    siteConfig: structuredClone(SEED_SITE_CONFIG),
    users: [],
    guestConsents: [],
    adminEmails: [PRIMARY_ADMIN_EMAIL],
    adminAccounts: [founderAccount],
    staffInvitations: [],
    blockedDocuments: [],
    analyticsBuckets: [],
    eventWhatsappDispatches: {},
    deletedRecordIds: { ...EMPTY_DELETED_RECORD_IDS },
    contentUpdatedAt: {},
  };
}

function normalizeDb(raw: Partial<TribuDatabase> | null | undefined): TribuDatabase {
  const base = createInitialDb();
  if (!raw || typeof raw !== 'object') return base;
  const adminAccounts = normalizeAdminAccounts(
    Array.isArray(raw.adminAccounts) ? raw.adminAccounts : [],
    Array.isArray(raw.adminEmails) ? raw.adminEmails : []
  ) as StoredAdminAccount[];
  if (!adminAccounts.some((a) => a.email.toLowerCase() === PRIMARY_ADMIN_EMAIL)) {
    adminAccounts.unshift({
      email: PRIMARY_ADMIN_EMAIL,
      fullName: 'Administrador Principal',
      role: 'principal',
      active: true,
      addedAt: new Date().toISOString(),
    });
  }
  const activeEmails = Array.from(
    new Set(adminAccounts.filter((a) => a.active).map((a) => a.email.toLowerCase()))
  );
  const deletedRecordIds = normalizeDeletedRecordIds(raw.deletedRecordIds);
  const deletedMediaSet = new Set(deletedRecordIds.media);
  return {
    ...base,
    ...raw,
    expeditions: Array.isArray(raw.expeditions) ? raw.expeditions : base.expeditions,
    products: Array.isArray(raw.products) ? raw.products : base.products,
    guides: Array.isArray(raw.guides) ? raw.guides : base.guides,
    posts: Array.isArray(raw.posts) ? raw.posts : base.posts,
    reservations: Array.isArray(raw.reservations) ? raw.reservations : [],
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    inquiries: Array.isArray(raw.inquiries) ? raw.inquiries : [],
    reviews: Array.isArray(raw.reviews) ? raw.reviews : base.reviews,
    mediaLibrary: (Array.isArray(raw.mediaLibrary) ? raw.mediaLibrary : []).filter(
      (m) => m && typeof m.id === 'string' && !deletedMediaSet.has(m.id)
    ),
    siteConfig: raw.siteConfig ? { ...base.siteConfig, ...raw.siteConfig } : base.siteConfig,
    users: Array.isArray(raw.users) ? raw.users : [],
    guestConsents: Array.isArray(raw.guestConsents) ? raw.guestConsents : [],
    adminAccounts,
    adminEmails: activeEmails,
    staffInvitations: Array.isArray(raw.staffInvitations) ? raw.staffInvitations : [],
    blockedDocuments: Array.isArray(raw.blockedDocuments) ? raw.blockedDocuments : [],
    analyticsBuckets: Array.isArray(raw.analyticsBuckets) ? raw.analyticsBuckets : [],
    eventWhatsappDispatches: normalizeEventWhatsappDispatches(raw.eventWhatsappDispatches),
    deletedRecordIds,
    billingCounters: raw.billingCounters || { purchaseCount: 0, invoiceCount: 0 },
    accountingLedger: Array.isArray(raw.accountingLedger) ? raw.accountingLedger : [],
    lastRetentionCleanupAt: raw.lastRetentionCleanupAt,
    contentUpdatedAt: raw.contentUpdatedAt || {},
  };
}

async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.prepare(stmt).run();
  }
  schemaReady = true;
}

async function loadState(env: WorkerEnv): Promise<TribuDatabase> {
  if (!env.DB) {
    if (!fallbackMemoryDb) fallbackMemoryDb = createInitialDb();
    return fallbackMemoryDb;
  }
  await ensureSchema(env.DB);
  const row = await env.DB.prepare(`SELECT payload FROM tribu_state WHERE id = ? LIMIT 1`)
    .bind('main')
    .first<{ payload: string }>();
  if (row?.payload) {
    try {
      return normalizeDb(JSON.parse(row.payload) as Partial<TribuDatabase>);
    } catch {
      return createInitialDb();
    }
  }
  const initial = createInitialDb();
  await saveState(env, initial);
  return initial;
}

async function saveState(env: WorkerEnv, state: TribuDatabase): Promise<void> {
  const normalized = normalizeDb(state);
  if (!env.DB) {
    fallbackMemoryDb = normalized;
    return;
  }
  await ensureSchema(env.DB);
  await env.DB.prepare(
    `INSERT INTO tribu_state (id, payload, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
  )
    .bind('main', JSON.stringify(normalized), Date.now())
    .run();
}

async function getSessionSecret(env: WorkerEnv): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 16) {
    return env.SESSION_SECRET.trim();
  }
  if (env.DB) {
    await ensureSchema(env.DB);
    const row = await env.DB.prepare(`SELECT value FROM tribu_config WHERE key = ? LIMIT 1`)
      .bind('session_secret')
      .first<{ value: string }>();
    if (row?.value && row.value.length >= 32) return row.value;
    const generated = randomHex(32);
    await env.DB.prepare(
      `INSERT INTO tribu_config (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO NOTHING`
    )
      .bind('session_secret', generated)
      .run();
    const confirm = await env.DB.prepare(`SELECT value FROM tribu_config WHERE key = ? LIMIT 1`)
      .bind('session_secret')
      .first<{ value: string }>();
    return confirm?.value || generated;
  }
  if (!fallbackMemorySecret) fallbackMemorySecret = randomHex(32);
  return fallbackMemorySecret;
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

function fail(message: string, status = 400, errors?: Record<string, string>): Response {
  return json({ message, ...(errors ? { errors } : {}) }, status);
}

function makeShortId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

function makePassCode(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return `${prefix}-${out}`;
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildSessionCookie(token: string, requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2592000',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

function clearSessionCookie(requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const attrs = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = (await request.json()) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function findActiveAdmin(db: TribuDatabase, email: string | undefined): StoredAdminAccount | null {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean === PRIMARY_ADMIN_EMAIL) {
    return (
      db.adminAccounts.find((a) => a.email.toLowerCase() === PRIMARY_ADMIN_EMAIL) || {
        email: PRIMARY_ADMIN_EMAIL,
        fullName: 'Administrador Principal',
        role: 'principal',
        active: true,
        addedAt: new Date().toISOString(),
      }
    );
  }
  return db.adminAccounts.find((a) => a.email.toLowerCase() === clean && a.active) || null;
}

function toPublicUser(user: StoredUser, adminAcct: StoredAdminAccount | null): MemberUser {
  const { passwordHash: _h, passwordSalt: _s, ...pub } = user;
  return {
    ...pub,
    role: adminAcct ? 'admin' : 'member',
    adminRole: adminAcct?.role,
    linkedGuideId: adminAcct?.linkedGuideId ?? pub.linkedGuideId ?? null,
  };
}

function toPublicInquiry(inq: StoredInquiry): Inquiry {
  const { clientToken: _tok, ...pub } = inq;
  return pub;
}

function toPublicAdminAccount(a: StoredAdminAccount): AdminAccount {
  const { passwordHash: _h, passwordSalt: _s, ...pub } = a;
  return pub;
}

async function getSession(
  request: Request,
  env: WorkerEnv,
  db: TribuDatabase
): Promise<{
  user: StoredUser | null;
  isAdmin: boolean;
  adminRole: AdminRole | null;
  adminAccount: StoredAdminAccount | null;
}> {
  const authHeader = request.headers.get('authorization');
  const bearer =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = bearer || cookies[SESSION_COOKIE];
  if (!token) return { user: null, isAdmin: false, adminRole: null, adminAccount: null };

  const secret = await getSessionSecret(env);
  const parsed = await verifySessionToken(token, secret);
  if (!parsed) return { user: null, isAdmin: false, adminRole: null, adminAccount: null };

  const found = db.users.find((u) => u.id === parsed.uid) || null;
  if (!found || found.blocked) {
    return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
  }
  const docNorm = normalizeBlockedDocumentId(found.documentId || '');
  if (docNorm && db.blockedDocuments.some((b) => b.documentIdNormalized === docNorm)) {
    return { user: null, isAdmin: false, adminRole: null, adminAccount: null };
  }
  const acct = findActiveAdmin(db, found.email);
  return {
    user: found,
    isAdmin: Boolean(acct),
    adminRole: acct?.role || null,
    adminAccount: acct,
  };
}

function isCookieCsrfAllowed(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) return true;
  const cookies = request.headers.get('cookie');
  if (!cookies || !cookies.includes(`${SESSION_COOKIE}=`)) return true;
  if (request.headers.get('x-requested-with')) return true;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === url.origin;
  } catch {
    return false;
  }
}

function buildAdminOverview(db: TribuDatabase, adminRole: AdminRole, callerEmail: string) {
  const perms = getAdminPermissions(adminRole);
  return {
    users: perms.canViewPayments
      ? db.users.map((u) => toPublicUser(u, findActiveAdmin(db, u.email)))
      : [],
    reservations: db.reservations,
    orders: perms.canViewPayments ? db.orders : [],
    inquiries: perms.canViewSupport ? db.inquiries.map(toPublicInquiry) : [],
    reviews: perms.canViewBrand ? db.reviews : [],
    mediaLibrary: perms.canUploadMedia ? db.mediaLibrary : [],
    usersCount: perms.canViewPayments ? db.users.length : 0,
    siteConfig: db.siteConfig,
    adminEmails:
      perms.canManageStaff || perms.isSubPrincipal
        ? db.adminAccounts.filter((a) => a.active).map((a) => a.email)
        : [],
    adminAccounts:
      perms.canManageStaff || perms.isSubPrincipal
        ? db.adminAccounts.map(toPublicAdminAccount)
        : [],
    primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
    currentAdminRole: adminRole,
    currentAdminEmail: callerEmail,
    linkedGuideId: findActiveAdmin(db, callerEmail)?.linkedGuideId ?? null,
    permissions: perms,
    hasLocalPassword: false,
    hasOwnPassword: false,
    staffInvitations: perms.canManageStaff ? db.staffInvitations : [],
    blockedDocuments:
      perms.canManageStaff || perms.isSubPrincipal ? db.blockedDocuments : [],
    newRegistrationsCount: 0,
    analyticsBuckets: db.analyticsBuckets || [],
    eventWhatsappDispatches: db.eventWhatsappDispatches || {},
    guestConsents: perms.canViewPayments ? db.guestConsents || [] : [],
    deletedRecordIds: normalizeDeletedRecordIds(db.deletedRecordIds),
  };
}

async function storeUploadedMedia(
  env: WorkerEnv,
  body: Record<string, unknown>,
  options?: { imagesOnly?: boolean }
): Promise<{ ok: true; asset: MediaAsset } | { ok: false; status: number; message: string }> {
  const rawBase64 = String(body.dataBase64 || '');
  const filename = String(body.filename || 'archivo');
  const declaredMime = String(body.mimeType || 'image/jpeg').trim().toLowerCase();
  const bytes = decodeBase64Data(rawBase64);
  if (!bytes || bytes.length === 0) {
    return { ok: false, status: 400, message: 'No se recibió un archivo válido.' };
  }

  const detected = detectFileSignature(bytes, declaredMime);
  if (!detected) {
    return {
      ok: false,
      status: 400,
      message: 'Formato no permitido. Usa JPG, PNG, WebP, MP4, WebM, MP3, WAV, OGG o M4A.',
    };
  }
  if (options?.imagesOnly && detected.kind !== 'image') {
    return {
      ok: false,
      status: 400,
      message: 'Este campo solo admite imágenes (JPG, PNG o WebP).',
    };
  }
  if (detected.kind === 'image' && bytes.length > MAX_IMAGE_SIZE_BYTES) {
    return { ok: false, status: 400, message: 'La imagen supera el máximo de 5 MB.' };
  }
  if (detected.kind === 'video' && bytes.length > MAX_VIDEO_SIZE_BYTES) {
    return { ok: false, status: 400, message: 'El video supera el máximo de 15 MB.' };
  }
  if (detected.kind === 'audio' && bytes.length > MAX_AUDIO_SIZE_BYTES) {
    return { ok: false, status: 400, message: 'El audio supera el máximo de 15 MB.' };
  }

  const storedName = `${crypto.randomUUID()}.${detected.ext}`;
  const now = Date.now();

  if (env.MEDIA) {
    await env.MEDIA.put(storedName, bytes, {
      httpMetadata: {
        contentType: detected.mime,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
    if (env.DB) {
      await ensureSchema(env.DB);
      await env.DB.prepare(
        `INSERT INTO tribu_media_meta (filename, content_type, size_bytes, storage, created_at)
         VALUES (?, ?, ?, 'r2', ?)`
      )
        .bind(storedName, detected.mime, bytes.length, now)
        .run();
    }
  } else if (env.DB && bytes.length <= MAX_D1_BLOB_BYTES) {
    await ensureSchema(env.DB);
    await env.DB.prepare(
      `INSERT INTO tribu_media_blobs (filename, content_type, data_base64, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(storedName, detected.mime, encodeBytesToBase64(bytes), bytes.length, now)
      .run();
  } else {
    return {
      ok: false,
      status: 503,
      message:
        'Activa el bucket Cloudflare R2 (binding MEDIA) para subir archivos grandes o cuando el almacenamiento base esté lleno.',
    };
  }

  const safeLabel =
    filename
      .replace(/[^a-zA-Z0-9._\-\s]/g, '')
      .trim()
      .slice(0, 60) || storedName;

  return {
    ok: true,
    asset: {
      id: makeShortId('med'),
      name: safeLabel,
      kind: detected.kind,
      mimeType: detected.mime,
      sizeBytes: bytes.length,
      url: `/uploads/${storedName}`,
      uploadedAt: new Date(now).toISOString(),
    },
  };
}

async function deleteStoredMedia(env: WorkerEnv, url: string | undefined): Promise<void> {
  if (!url || !url.startsWith('/uploads/')) return;
  const filename = url.slice('/uploads/'.length);
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return;
  if (env.MEDIA) {
    await env.MEDIA.delete(filename).catch(() => {});
  }
  if (env.DB) {
    await env.DB.prepare(`DELETE FROM tribu_media_meta WHERE filename = ?`).bind(filename).run();
    await env.DB.prepare(`DELETE FROM tribu_media_blobs WHERE filename = ?`).bind(filename).run();
  }
}

function parseHttpByteRange(
  rangeHeader: string | null,
  totalSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!rangeHeader || !Number.isFinite(totalSize) || totalSize <= 0) return null;
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }

  const start = Number(startStr);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) return 'unsatisfiable';
  if (!endStr) return { start, end: totalSize - 1 };
  const rawEnd = Number(endStr);
  if (!Number.isFinite(rawEnd) || rawEnd < start) return 'unsatisfiable';
  return { start, end: Math.min(rawEnd, totalSize - 1) };
}

function isPreloadableMediaUrl(raw?: string | null): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('tribu-media://') || trimmed.startsWith('data:')) return false;
  return (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/media/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

function serializeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function serveUpload(
  filename: string,
  env: WorkerEnv,
  request?: Request
): Promise<Response> {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return new Response('Invalid filename', { status: 400 });
  }
  const rangeHeader = request?.headers.get('range') || request?.headers.get('Range') || null;
  const isHead = request?.method?.toUpperCase() === 'HEAD';

  if (env.MEDIA) {
    if (rangeHeader || isHead) {
      const meta = await env.MEDIA.head(filename);
      if (meta) {
        const totalSize = meta.size;
        const baseHeaders: Record<string, string> = {
          'Content-Type': meta.httpMetadata?.contentType || 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Accept-Ranges': 'bytes',
          'X-Content-Type-Options': 'nosniff',
        };
        if (meta.etag) baseHeaders.ETag = meta.etag;

        if (isHead) {
          baseHeaders['Content-Length'] = String(totalSize);
          return new Response(null, { status: 200, headers: baseHeaders });
        }

        const parsedRange = parseHttpByteRange(rangeHeader, totalSize);
        if (parsedRange === 'unsatisfiable') {
          return new Response(null, {
            status: 416,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes */${totalSize}`,
            },
          });
        }
        if (parsedRange) {
          const length = parsedRange.end - parsedRange.start + 1;
          const rangedObj = await env.MEDIA.get(filename, {
            range: { offset: parsedRange.start, length },
          });
          if (rangedObj && rangedObj.body) {
            return new Response(rangedObj.body, {
              status: 206,
              headers: {
                ...baseHeaders,
                'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
                'Content-Length': String(length),
              },
            });
          }
        }
      }
    }

    const obj = await env.MEDIA.get(filename);
    if (obj && obj.body) {
      const headers: Record<string, string> = {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
      };
      if (Number.isFinite(obj.size) && obj.size >= 0) {
        headers['Content-Length'] = String(obj.size);
      }
      if (obj.etag) headers.ETag = obj.etag;
      return new Response(obj.body, { status: 200, headers });
    }
  }
  if (env.DB) {
    await ensureSchema(env.DB);
    const blob = await env.DB.prepare(
      `SELECT content_type, data_base64 FROM tribu_media_blobs WHERE filename = ? LIMIT 1`
    )
      .bind(filename)
      .first<{ content_type: string; data_base64: string }>();
    if (blob?.data_base64) {
      const bytes = decodeBase64Data(blob.data_base64);
      if (bytes) {
        const totalSize = bytes.byteLength;
        const baseHeaders: Record<string, string> = {
          'Content-Type': blob.content_type || 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Accept-Ranges': 'bytes',
          'X-Content-Type-Options': 'nosniff',
        };
        if (isHead) {
          baseHeaders['Content-Length'] = String(totalSize);
          return new Response(null, { status: 200, headers: baseHeaders });
        }
        const parsedRange = parseHttpByteRange(rangeHeader, totalSize);
        if (parsedRange === 'unsatisfiable') {
          return new Response(null, {
            status: 416,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes */${totalSize}`,
            },
          });
        }
        if (parsedRange) {
          const slice = bytes.slice(parsedRange.start, parsedRange.end + 1);
          return new Response(slice.buffer as ArrayBuffer, {
            status: 206,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
              'Content-Length': String(slice.byteLength),
            },
          });
        }
        const bodyBuffer = bytes.slice().buffer as ArrayBuffer;
        return new Response(bodyBuffer, {
          status: 200,
          headers: {
            ...baseHeaders,
            'Content-Length': String(totalSize),
          },
        });
      }
    }
  }
  return new Response('Not found', { status: 404 });
}

const RECEIPT_CACHE_MAX_ENTRIES = 300;
const validatedReceiptByUrl = new Map<
  string,
  { receiptHash: string; referenceNumber: string; validation: ReceiptValidationSummary }
>();

function cacheValidatedReceiptByUrl(
  url: string,
  entry: { receiptHash: string; referenceNumber: string; validation: ReceiptValidationSummary }
): void {
  if (!url) return;
  if (validatedReceiptByUrl.size >= RECEIPT_CACHE_MAX_ENTRIES) {
    const oldest = validatedReceiptByUrl.keys().next().value;
    if (oldest) validatedReceiptByUrl.delete(oldest);
  }
  validatedReceiptByUrl.set(url, entry);
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const buf = bytes.slice().buffer as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function findDuplicateReceiptHash(params: {
  receiptHash?: string;
  reservations: Reservation[];
  orders: Order[];
  accountingLedger?: AccountingLedgerEntry[];
  excludeReservationId?: string;
  excludeOrderId?: string;
}): import('../src/types/tribu.ts').DuplicateReceiptMatch | null {
  const target = String(params.receiptHash || '').trim().toLowerCase();
  if (!target) return null;
  for (const r of params.reservations) {
    if (params.excludeReservationId && r.id === params.excludeReservationId) continue;
    if (r.status === 'Cancelada') continue;
    if (
      r.receiptHash?.toLowerCase() === target ||
      r.receiptValidation?.receiptHash?.toLowerCase() === target ||
      (r.paymentEntries || []).some(
        (e) =>
          e.verificationStatus !== 'Rechazado' &&
          (e.receiptHash?.toLowerCase() === target ||
            e.receiptValidation?.receiptHash?.toLowerCase() === target)
      )
    ) {
      return {
        source: r.bookingCategory === 'private-guide' ? 'guia' : 'reserva',
        code: r.code,
        invoiceNumber: r.invoiceNumber || undefined,
        referenceNumber: r.receiptReference || r.receiptValidation?.referenceNumber || target.slice(0, 12),
        ownerName: r.fullName || undefined,
      };
    }
  }
  for (const o of params.orders) {
    if (params.excludeOrderId && o.id === params.excludeOrderId) continue;
    if (o.status === 'Cancelado') continue;
    if (
      o.receiptHash?.toLowerCase() === target ||
      o.receiptValidation?.receiptHash?.toLowerCase() === target
    ) {
      return {
        source: 'tienda',
        code: o.orderNumber,
        invoiceNumber: o.invoiceNumber || undefined,
        referenceNumber: o.receiptReference || o.receiptValidation?.referenceNumber || target.slice(0, 12),
        ownerName: o.customerName || undefined,
      };
    }
  }
  for (const entry of params.accountingLedger || []) {
    if ((entry.receiptHashes || []).some((h) => h.toLowerCase() === target)) {
      return {
        source: entry.source,
        code: entry.code,
        invoiceNumber: entry.invoiceNumber || undefined,
        referenceNumber: entry.receiptReferences?.[0] || target.slice(0, 12),
        ownerName: entry.customerName || undefined,
      };
    }
  }
  return null;
}

const RETENTION_AUTO_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function runStorageRetentionCleanup(
  env: WorkerEnv,
  db: TribuDatabase,
  nowMs: number = Date.now()
): Promise<RetentionCleanupSummary> {
  const result = applyRetentionPolicyToState({
    reservations: db.reservations,
    orders: db.orders,
    accountingLedger: db.accountingLedger || [],
    billingCounters: db.billingCounters,
    nowMs,
  });

  for (const url of result.urlsToDelete) {
    await deleteStoredMedia(env, url);
  }

  db.reservations = result.reservations;
  db.orders = result.orders;
  db.accountingLedger = result.accountingLedger;
  db.billingCounters = result.billingCounters;
  if (result.urlsToDelete.length > 0) {
    const removedSet = new Set(result.urlsToDelete);
    db.mediaLibrary = db.mediaLibrary.filter((m) => !removedSet.has(m.url));
  }

  const protectedAdminEmails = [
    ...(db.adminEmails || []),
    ...(db.adminAccounts || []).filter((a) => a.active !== false).map((a) => a.email),
  ];
  const userPrune = pruneInactiveUsers({
    users: db.users,
    reservations: db.reservations,
    orders: db.orders,
    protectedAdminEmails,
    nowMs,
  });
  db.users = userPrune.users;
  result.summary.removedInactiveUsersCount = userPrune.removedUsers.length;

  db.lastRetentionCleanupAt = result.summary.ranAt;
  await saveState(env, db);
  return result.summary;
}

function extractInteractionsOutputText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
    steps?: Array<{
      type?: string;
      text?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((item) => item && typeof item.text === 'string')
      .map((item) => String(item.text))
      .join('')
      .trim();
    if (joined) return joined;
  }
  if (Array.isArray(obj.steps)) {
    const chunks: string[] = [];
    for (const step of obj.steps) {
      if (!step || step.type === 'thought') continue;
      if (typeof step.text === 'string' && step.text.trim()) {
        chunks.push(step.text);
      } else if (Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block && block.type === 'text' && typeof block.text === 'string') {
            chunks.push(block.text);
          }
        }
      }
    }
    const joined = chunks.join('').trim();
    if (joined) return joined;
  }
  return '';
}

function parseReceiptJsonPayload(rawText: string): Partial<{
  ok: boolean;
  val: number;
  tel: string;
  nom: string;
  plat: string;
  ref: string;
  err: string;
}> | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

let cachedDiscoveredGeminiModels: { models: string[]; fetchedAt: number; keyHint: string } | null =
  null;
const DISCOVERED_MODELS_TTL_MS = 30 * 60 * 1000;

async function readGeminiErrorSummary(
  res: Response,
  model?: string,
  mode?: string
): Promise<string> {
  const tag = model ? ` [${model}${mode ? `/${mode}` : ''}]` : '';
  let detail = '';
  try {
    const raw = await res.text();
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (trimmed) {
      try {
        const data = JSON.parse(trimmed) as { error?: { message?: string; status?: string } };
        detail = String(data?.error?.message || data?.error?.status || '').trim();
      } catch {
        detail = trimmed.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }
  } catch {
    // Ignore body read error
  }
  if (detail) return `Gemini HTTP ${res.status}${tag}: ${detail.slice(0, 160)}`;
  return `Gemini HTTP ${res.status}${tag}`;
}

function rankDiscoveredGeminiModel(modelId: string): number {
  const m = modelId.toLowerCase();
  if (m === 'gemini-3.5-flash-lite') return 1;
  if (m === 'gemini-helium') return 2;
  if (m.includes('flash-lite')) return 10;
  if (m.includes('flash') && !m.includes('thinking')) return 20;
  if (m.includes('helium')) return 25;
  if (m.includes('pro')) return 40;
  return 60;
}

async function discoverAvailableGeminiModels(
  apiKey: string,
  excludeModels: Set<string>
): Promise<string[]> {
  const keyHint = apiKey.slice(-6);
  if (
    cachedDiscoveredGeminiModels &&
    cachedDiscoveredGeminiModels.keyHint === keyHint &&
    Date.now() - cachedDiscoveredGeminiModels.fetchedAt < DISCOVERED_MODELS_TTL_MS
  ) {
    return cachedDiscoveredGeminiModels.models.filter((m) => !excludeModels.has(m));
  }

  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const candidates = (data.models || [])
      .filter((entry) => {
        const methods = entry.supportedGenerationMethods || [];
        return methods.includes('generateContent');
      })
      .map((entry) => String(entry.name || '').replace(/^models\//i, '').trim())
      .filter((id) => {
        if (!id || !id.toLowerCase().startsWith('gemini-')) return false;
        const lower = id.toLowerCase();
        // Exclude non-vision/specialized models and retired legacy families
        if (
          /embedding|imagen|veo|lyria|tts|audio|transcribe|live|aqa|robotics|computer-use|deep-research|decision|image|gemini-1\.|gemini-2\.0|gemini-pro$/i.test(
            lower
          )
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ra = rankDiscoveredGeminiModel(a);
        const rb = rankDiscoveredGeminiModel(b);
        if (ra !== rb) return ra - rb;
        return b.localeCompare(a);
      });

    const unique = Array.from(new Set(candidates)).slice(0, 6);
    cachedDiscoveredGeminiModels = { models: unique, fetchedAt: Date.now(), keyHint };
    return unique.filter((m) => !excludeModels.has(m));
  } catch {
    return [];
  }
}

async function inspectReceiptImageWithGeminiRest(params: {
  env: WorkerEnv;
  cleanBase64: string;
  mimeType: string;
  totalCOP: number;
  selectedChannel: PaymentChannel;
}): Promise<
  | { ok: true; validation: ReceiptValidationSummary }
  | { ok: false; status: number; message: string }
> {
  const apiKey = String(params.env.GEMINI_API_KEY || '')
    .trim()
    .replace(/^["']+|["']+$/g, '');
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      message:
        'Falta configurar el secreto GEMINI_API_KEY en Cloudflare Worker para verificar que la imagen sea un comprobante real y extraer su código.',
    };
  }

  const prompt =
    'Comprobante exitoso de transferencia en Colombia (Nequi, DaviPlata, Bancolombia, Nu/Bre-B, BBVA/Llave u otro banco)? ' +
    'Si NO es comprobante real o dice fallida/pendiente/rechazada, ok=false con motivo breve en err. ' +
    'Extrae: val (entero COP sin centavos, ej 140000), tel (celular o llave destino solo dígitos, ej 3162270717), ' +
    'nom (quien recibe), plat (Llave, Nequi, Daviplata o banco), ' +
    'ref (PRIORIZA número de aprobación, comprobante No., referencia, referencia interna, número de comprobante, No. de autorización, ID de transacción o CUS; tal como aparece sin palabras extra). ' +
    'Responde SOLO un objeto JSON con claves: ok (boolean), val (integer), tel (string), nom (string), plat (string), ref (string), err (string).';

  const baseModels = ['gemini-3.5-flash-lite', 'gemini-helium'];
  const triedSet = new Set<string>(baseModels);
  const attempts: Array<{ mode: 'interactions' | 'generateContent'; model: string }> = [
    ...baseModels.map((model) => ({ mode: 'interactions' as const, model })),
    ...baseModels.map((model) => ({ mode: 'generateContent' as const, model })),
  ];

  type ParsedReceiptJson = Partial<{
    ok: boolean;
    val: number;
    tel: string;
    nom: string;
    plat: string;
    ref: string;
    err: string;
  }>;

  let parsed: ParsedReceiptJson | null = null;
  let lastErrorMsg = '';
  let lastHttpStatus = 0;
  let sawNotFound = false;

  const tryAttempt = async (attempt: {
    mode: 'interactions' | 'generateContent';
    model: string;
  }): Promise<
    | { status: 'ok'; data: ParsedReceiptJson }
    | { status: 'continue' }
    | { status: 'invalid_key' }
  > => {
    try {
      const isInteractions = attempt.mode === 'interactions';
      const endpoint = isInteractions
        ? 'https://generativelanguage.googleapis.com/v1beta/interactions'
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(attempt.model)}:generateContent`;

      const payload = isInteractions
        ? {
            model: attempt.model,
            store: false,
            input: [
              { type: 'image', mime_type: params.mimeType, data: params.cleanBase64 },
              { type: 'text', text: prompt },
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
          }
        : {
            contents: [
              {
                parts: [
                  { inlineData: { mimeType: params.mimeType, data: params.cleanBase64 } },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
            },
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      });

      if (!res.ok) {
        lastHttpStatus = res.status;
        if (res.status === 404) sawNotFound = true;
        lastErrorMsg = await readGeminiErrorSummary(res, attempt.model, attempt.mode);
        if (
          res.status === 401 ||
          res.status === 403 ||
          (res.status === 400 && /api[_ ]?key/i.test(lastErrorMsg))
        ) {
          return { status: 'invalid_key' };
        }
        return { status: 'continue' };
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = isInteractions
        ? extractInteractionsOutputText(data)
        : String(
            data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
          ).trim();

      if (!rawText) {
        lastErrorMsg = `Respuesta vacía [${attempt.model}/${attempt.mode}]`;
        return { status: 'continue' };
      }

      const candidate = parseReceiptJsonPayload(rawText);
      if (!candidate) {
        lastErrorMsg = `JSON inválido [${attempt.model}/${attempt.mode}]`;
        return { status: 'continue' };
      }
      return { status: 'ok', data: candidate };
    } catch (err) {
      lastErrorMsg = `${err instanceof Error ? err.message : 'Error de red'} [${attempt.model}/${attempt.mode}]`;
      return { status: 'continue' };
    }
  };

  for (const attempt of attempts) {
    const outcome = await tryAttempt(attempt);
    if (outcome.status === 'ok') {
      parsed = outcome.data;
      break;
    }
    if (outcome.status === 'invalid_key') {
      return {
        ok: false,
        status: 503,
        message:
          'La clave GEMINI_API_KEY configurada en Cloudflare Worker no es válida o no tiene permisos. Revísala en Configuración → Variables y secretos.',
      };
    }
  }

  // Self-healing fallback: if default models returned 404 on this specific API key, discover active models dynamically.
  if (!parsed && sawNotFound) {
    const discovered = (await discoverAvailableGeminiModels(apiKey, triedSet)).slice(0, 3);
    for (const model of discovered) {
      const outcome = await tryAttempt({ mode: 'generateContent', model });
      if (outcome.status === 'ok') {
        parsed = outcome.data;
        break;
      }
      if (outcome.status === 'invalid_key') {
        return {
          ok: false,
          status: 503,
          message:
            'La clave GEMINI_API_KEY configurada en Cloudflare Worker no es válida o no tiene permisos. Revísala en Configuración → Variables y secretos.',
        };
      }
    }
  }

  if (!parsed) {
    if (lastHttpStatus === 429) {
      return {
        ok: false,
        status: 429,
        message:
          'El servicio automático de verificación alcanzó temporalmente su límite de solicitudes. Espera un momento e intenta nuevamente.',
      };
    }
    return {
      ok: false,
      status: 503,
      message: `No se pudo leer el comprobante automáticamente en este momento (${lastErrorMsg || 'servicio ocupado'}). Intenta de nuevo en unos segundos.`,
    };
  }

  const numericVal = Math.max(0, Math.round(Number(parsed.val) || 0));
  const validation = evaluateReceiptPaymentRule({
    isPaymentReceipt: Boolean(parsed.ok),
    amountRaw: numericVal > 0 ? String(numericVal) : '',
    destinationPhone: String(parsed.tel || '').trim(),
    recipientName: String(parsed.nom || '').trim(),
    referenceNumber: String(parsed.ref || '').trim(),
    detectedPlatform: String(parsed.plat || '').trim(),
    transactionDate: '',
    totalCOP: params.totalCOP,
    selectedChannel: params.selectedChannel,
    rejectionReason: String(parsed.err || '').trim(),
    expectedPhone: EXPECTED_PAYMENT_PHONE,
  });

  return { ok: true, validation };
}

function assignSequentialInvoiceToReservation(db: TribuDatabase, r: Reservation, nowIso: string): string {
  const invoiceNum = r.invoiceNumber || buildInvoiceNumber(r.code);
  if (!r.invoiceSequence) {
    const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
      ...db.reservations.map((item) => item.invoiceSequence),
      ...db.orders.map((item) => item.invoiceSequence),
      ...(db.accountingLedger || []).map((item) => item.invoiceSequence),
    ]);
    r.invoiceSequence = nextInvSeq;
    db.billingCounters = {
      purchaseCount: db.billingCounters?.purchaseCount || 0,
      invoiceCount: nextInvSeq,
    };
  }
  r.invoiceNumber = invoiceNum;
  r.invoiceIssuedAt = r.invoiceIssuedAt || nowIso;
  r.paymentVerifiedAt = r.paymentVerifiedAt || nowIso;
  return invoiceNum;
}

async function sendReservationEmailNotification(params: {
  env: WorkerEnv;
  db: TribuDatabase;
  reservation: Reservation;
  type:
    | 'reservation_received'
    | 'payment_verified'
    | 'payment_not_found_cancelled'
    | 'abono_8day_reminder';
  latestEntry?: ReservationPaymentEntry | null;
  reason?: string;
}): Promise<ReservationEmailRecord> {
  const { env, db, reservation, type, latestEntry, reason } = params;
  const { allEmails: recipients } = collectReservationNotificationRecipients(reservation);
  const primaryEmail = String(reservation.email || '').trim().toLowerCase();
  const resolvedExpedition =
    db.expeditions.find((e) => e.id === reservation.expeditionId) || null;

  const built =
    type === 'reservation_received'
      ? buildReservationReceivedEmail({
          reservation,
          expedition: resolvedExpedition,
          brandName: db.siteConfig.brandName,
          hasAttachedReceipt: Boolean(reservation.paymentReceiptUrl),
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
  const resendKey = String(env.RESEND_API_KEY || '').trim();
  if (resendKey && resendKey !== 'MY_RESEND_API_KEY' && recipients.length > 0) {
    try {
      const fromAddress = String(env.MAIL_FROM || 'Nariño Tribu <onboarding@resend.dev>').trim();
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: recipients,
          subject: built.subject,
          html: built.html,
          text: built.text,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (emailRes.ok) deliveryMode = 'email';
    } catch {
      deliveryMode = 'preview';
    }
  }

  const record: ReservationEmailRecord = {
    id: makeShortId('eml'),
    type,
    toEmail: primaryEmail || recipients[0] || '',
    toEmails: recipients,
    subject: built.subject,
    previewText: built.previewText,
    deliveryMode,
    sentAt: new Date().toISOString(),
  };
  reservation.emailNotifications = [record, ...(reservation.emailNotifications || [])].slice(0, 30);
  if (type === 'abono_8day_reminder') {
    reservation.abonoReminderSentAt = record.sentAt;
    reservation.abonoReminderDeliveryMode = deliveryMode;
  }
  return record;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async scheduled(_event: unknown, env: WorkerEnv, ctx?: WorkerExecutionContext): Promise<void> {
    const task = (async () => {
      const db = await loadState(env);
      await runStorageRetentionCleanup(env, db);
    })();
    if (ctx?.waitUntil) {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },

  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    // Serve uploaded media directly from R2 (with D1 blob fallback)
    if (path.startsWith('/uploads/') && (method === 'GET' || method === 'HEAD')) {
      const filename = decodeURIComponent(path.slice('/uploads/'.length));
      return serveUpload(filename, env, request);
    }

    // Serve dynamic site icons & search logo directly from uploaded brand logo (R2/D1)
    if (
      (path === '/favicon.ico' ||
        path === '/favicon.png' ||
        path === '/icon-192.png' ||
        path === '/apple-touch-icon.png' ||
        path === '/og-logo.png' ||
        path === '/api/favicon') &&
      (method === 'GET' || method === 'HEAD')
    ) {
      const DEFAULT_FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="40" fill="#181F1C" stroke="#D99B26" stroke-width="6" stroke-opacity="0.7"/><path d="M34 134L82 58L114 108L134 80L158 134H34Z" fill="#D99B26"/><circle cx="136" cy="54" r="14" fill="#3E9E6E"/></svg>`;
      try {
        const dbForFav = await loadState(env);
        const logoUrl = String(dbForFav.siteConfig?.logoUrl || '').trim();
        if (logoUrl.startsWith('/uploads/')) {
          const filename = decodeURIComponent(logoUrl.slice('/uploads/'.length).split('?')[0]);
          const logoRes = await serveUpload(filename, env);
          if (logoRes.ok) {
            const headers = new Headers(logoRes.headers);
            headers.set('Cache-Control', 'public, max-age=3600');
            return new Response(method === 'HEAD' ? null : logoRes.body, {
              status: 200,
              headers,
            });
          }
        } else if (logoUrl.startsWith('data:image/')) {
          const m = logoUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
          if (m) {
            const bytes = decodeBase64Data(m[2]);
            if (bytes) {
              return new Response(method === 'HEAD' ? null : (bytes.slice().buffer as ArrayBuffer), {
                status: 200,
                headers: {
                  'Content-Type': m[1],
                  'Cache-Control': 'public, max-age=3600',
                  'X-Content-Type-Options': 'nosniff',
                },
              });
            }
          }
        } else if (/^https?:\/\//i.test(logoUrl)) {
          const extRes = await fetch(logoUrl).catch(() => null);
          if (extRes && extRes.ok && extRes.body) {
            return new Response(method === 'HEAD' ? null : extRes.body, {
              status: 200,
              headers: {
                'Content-Type': extRes.headers.get('Content-Type') || 'image/png',
                'Cache-Control': 'public, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
        }
      } catch {
        // Fall through to SVG fallback
      }
      return new Response(method === 'HEAD' ? null : DEFAULT_FAVICON_SVG, {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // Search engine crawling manifest: robots.txt
    if (path === '/robots.txt' && (method === 'GET' || method === 'HEAD')) {
      const origin = url.origin;
      const bodyTxt = [
        'User-agent: *',
        'Allow: /',
        'Allow: /favicon.ico',
        'Allow: /favicon.png',
        'Allow: /icon-192.png',
        'Allow: /apple-touch-icon.png',
        'Allow: /og-logo.png',
        'Allow: /uploads/',
        'Disallow: /admin',
        'Disallow: /api/admin/',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n');
      return new Response(method === 'HEAD' ? null : bodyTxt, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // XML sitemap for search engines
    if (path === '/sitemap.xml' && (method === 'GET' || method === 'HEAD')) {
      const origin = url.origin;
      const today = new Date().toISOString().slice(0, 10);
      const routes = [
        { loc: '/', priority: '1.0', changefreq: 'daily' },
        { loc: '/expediciones', priority: '0.9', changefreq: 'daily' },
        { loc: '/tienda', priority: '0.8', changefreq: 'weekly' },
        { loc: '/guias', priority: '0.8', changefreq: 'weekly' },
        { loc: '/comunidad', priority: '0.7', changefreq: 'daily' },
        { loc: '/territorio', priority: '0.7', changefreq: 'monthly' },
      ];
      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        routes
          .map(
            (r) =>
              `  <url><loc>${escapeHtmlAttr(origin + r.loc)}</loc><lastmod>${today}</lastmod><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`
          )
          .join('\n') +
        `\n</urlset>\n`;
      return new Response(method === 'HEAD' ? null : xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // Web App Manifest so mobile browsers & Google Search reliably discover the brand icon
    if (path === '/site.webmanifest' && (method === 'GET' || method === 'HEAD')) {
      const manifest = JSON.stringify(
        {
          name: 'Nariño Tribu',
          short_name: 'Nariño Tribu',
          description: 'Ecoturismo comunitario, rutas ancestrales y cultura viva en Nariño, Colombia.',
          start_url: '/',
          display: 'standalone',
          background_color: '#0B0E0D',
          theme_color: '#0B0E0D',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
            { src: '/favicon.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          ],
        },
        null,
        2
      );
      return new Response(method === 'HEAD' ? null : manifest, {
        status: 200,
        headers: {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // Everything outside /api/* goes to Cloudflare Workers Static Assets (dist/)
    if (!path.startsWith('/api/')) {
      const assetRes = await env.ASSETS.fetch(request);
      const ct = assetRes.headers.get('Content-Type') || '';
      if (method === 'GET' && ct.includes('text/html')) {
        try {
          const dbForHtml = await loadState(env);
          let html = await assetRes.text();
          const origin = url.origin;
          const brandName = String(dbForHtml.siteConfig?.brandName || 'Nariño Tribu').trim();
          const canonicalUrl = `${origin}${path === '/' ? '/' : path}`;
          const absoluteLogoUrl =
            dbForHtml.siteConfig?.logoUrl && /^https?:\/\//i.test(dbForHtml.siteConfig.logoUrl)
              ? dbForHtml.siteConfig.logoUrl.trim()
              : dbForHtml.siteConfig?.logoUrl?.startsWith('/uploads/')
              ? `${origin}${dbForHtml.siteConfig.logoUrl.trim()}`
              : `${origin}/og-logo.png`;

          // Replace static fallback SEO tags so Worker injects single live canonical, og:url, og:image, and JSON-LD
          html = html
            .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
            .replace(/<meta\s+property="og:url"[^>]*>\s*/gi, '')
            .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '')
            .replace(
              /content="(?:https?:\/\/[^"]+)?\/og-logo\.png"/g,
              `content="${escapeHtmlAttr(absoluteLogoUrl)}"`
            );

          // Collect critical media URLs to preload at byte 0 of HTML parsing
          const preloadUrls = new Set<string>();
          if (isPreloadableMediaUrl(dbForHtml.siteConfig?.logoUrl)) {
            preloadUrls.add(dbForHtml.siteConfig.logoUrl.trim());
          }
          if (
            dbForHtml.siteConfig?.backgroundMediaType === 'image' &&
            isPreloadableMediaUrl(dbForHtml.siteConfig?.backgroundMediaUrl)
          ) {
            preloadUrls.add(dbForHtml.siteConfig.backgroundMediaUrl.trim());
          }
          for (const exp of dbForHtml.expeditions.slice(0, 6)) {
            if (isPreloadableMediaUrl(exp?.imageUrl)) {
              preloadUrls.add(exp.imageUrl.trim());
              if (preloadUrls.size >= 6) break;
            }
          }

          const headTags: string[] = [
            `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
            `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
          ];
          for (const href of preloadUrls) {
            headTags.push(
              `<link rel="preload" as="image" href="${escapeHtmlAttr(href)}" fetchpriority="high" />`
            );
          }

          // Honest structured data (JSON-LD) for Google Search logo, rich brand card, and high-trust visibility.
          // Only verified (featured) reviews count, and aggregateRating is emitted only when >= 4.0.
          const verifiedReviews = dbForHtml.reviews.filter((r) => r.featured);
          const avgVerified =
            verifiedReviews.length > 0
              ? verifiedReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
                verifiedReviews.length
              : 0;
          const organizationNode: Record<string, unknown> = {
            '@type': 'TravelAgency',
            '@id': `${origin}/#organization`,
            name: brandName,
            url: origin,
            logo: {
              '@type': 'ImageObject',
              url: absoluteLogoUrl,
            },
            image: absoluteLogoUrl,
            description:
              'Plataforma de ecoturismo comunitario, rutas ancestrales, cultura viva y conservación territorial en Nariño, Colombia.',
            telephone: dbForHtml.siteConfig?.adminWhatsapp || '+573162270717',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Pasto',
              addressRegion: 'Nariño',
              addressCountry: 'CO',
            },
          };
          if (verifiedReviews.length > 0 && avgVerified >= 4.0) {
            organizationNode.aggregateRating = {
              '@type': 'AggregateRating',
              ratingValue: avgVerified.toFixed(1),
              reviewCount: verifiedReviews.length,
              bestRating: 5,
              worstRating: 1,
            };
          }
          const jsonLd = {
            '@context': 'https://schema.org',
            '@graph': [
              organizationNode,
              {
                '@type': 'WebSite',
                '@id': `${origin}/#website`,
                url: origin,
                name: brandName,
                inLanguage: 'es-CO',
                publisher: { '@id': `${origin}/#organization` },
              },
            ],
          };
          headTags.push(
            `<script type="application/ld+json">${serializeJsonForHtmlScript(jsonLd)}</script>`
          );

          // Inject live public catalog state directly into HTML (strictly verified reviews only!)
          const publicSnapshot = {
            expeditions: dbForHtml.expeditions,
            products: dbForHtml.products,
            guides: dbForHtml.guides,
            posts: dbForHtml.posts,
            reviews: verifiedReviews,
            siteConfig: dbForHtml.siteConfig,
            contentUpdatedAt: dbForHtml.contentUpdatedAt || {},
          };
          const serialized = serializeJsonForHtmlScript(publicSnapshot);
          if (serialized.length <= 512_000) {
            headTags.push(`<script>window.__TRIBU_INITIAL_STATE__=${serialized};</script>`);
          }

          if (headTags.length > 0 && html.includes('</head>')) {
            html = html.replace('</head>', `    ${headTags.join('\n    ')}\n  </head>`);
          }

          const headers = new Headers(assetRes.headers);
          headers.delete('content-length');
          headers.set('Cache-Control', 'no-cache, must-revalidate');
          return new Response(html, { status: assetRes.status, headers });
        } catch {
          // Serve original HTML on error
        }
      }
      return assetRes;
    }

    try {
      if (!isCookieCsrfAllowed(request, url)) {
        return fail('Solicitud bloqueada por protección de origen.', 403);
      }

      const db = await loadState(env);

      // Run throttled automatic retention cleanup (7-day receipt purge + 15-day invoice archive)
      const lastCleanupMs = db.lastRetentionCleanupAt ? Date.parse(db.lastRetentionCleanupAt) : 0;
      if (
        method === 'GET' &&
        (path === '/api/bootstrap' || path === '/api/admin/overview') &&
        (!lastCleanupMs || Date.now() - lastCleanupMs >= RETENTION_AUTO_INTERVAL_MS)
      ) {
        const bgCleanup = runStorageRetentionCleanup(env, db).catch((err) => {
          console.error('[Retention cleanup error]', err);
        });
        if (ctx?.waitUntil) {
          ctx.waitUntil(bgCleanup);
        }
      }

      // Health check
      if (path === '/api/health' && method === 'GET') {
        return json({
          ok: true,
          mode: 'cloudflare-worker',
          receiptVerifierVersion: '2026-12-28-v4',
          bookingRulesVersion: 'single-cupo-strict-v4',
          geminiConfigured: Boolean(String(env.GEMINI_API_KEY || '').trim()),
          storage: env.DB ? 'd1' : 'memory',
          mediaStorage: env.MEDIA ? 'r2' : env.DB ? 'd1-fallback' : 'none',
          d1Bound: Boolean(env.DB),
          r2Bound: Boolean(env.MEDIA),
          usersCount: db.users.length,
          expeditionsCount: db.expeditions.length,
          reservationsCount: db.reservations.length,
          timestamp: new Date().toISOString(),
        });
      }

      // Scrub legacy forbidden brand phrase from loaded expeditions so old DB records never display it
      for (const exp of db.expeditions) {
        if (typeof exp.description === 'string' && /nari[ñn]o[\s._-]*travels/i.test(exp.description)) {
          exp.description = exp.description.replace(/nari[ñn]o[\s._-]*travels/gi, 'Nariño Tribu');
        }
      }

      const session = await getSession(request, env, db);
      const body =
        method === 'POST' || method === 'PUT' || method === 'PATCH'
          ? await readJsonBody(request)
          : {};
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        const forbiddenMsg = findForbiddenBrandPhraseInPayload(body);
        if (forbiddenMsg) {
          return fail(forbiddenMsg, 400);
        }
      }
      const secret = await getSessionSecret(env);

      // Bootstrap
      if (path === '/api/bootstrap' && method === 'GET') {
        if (session.user) {
          const prevMs = session.user.lastActiveAt ? Date.parse(session.user.lastActiveAt) : 0;
          if (!prevMs || Date.now() - prevMs >= 12 * 60 * 60 * 1000) {
            session.user.lastActiveAt = new Date().toISOString();
            const bgSave = saveState(env, db).catch(() => {});
            if (ctx?.waitUntil) ctx.waitUntil(bgSave);
          }
        }
        db.expeditions.forEach((exp) => syncExpeditionSummaryFromDepartures(exp));
        const userReservations = session.user
          ? db.reservations.filter(
              (r) =>
                r.userId === session.user!.id ||
                r.email.toLowerCase() === session.user!.email.toLowerCase() ||
                (r.bookedByEmail &&
                  r.bookedByEmail.toLowerCase() === session.user!.email.toLowerCase())
            )
          : [];
        const userOrders = session.user
          ? db.orders.filter(
              (o) =>
                o.userId === session.user!.id ||
                o.email.toLowerCase() === session.user!.email.toLowerCase()
            )
          : [];
        const visibleBootstrapReviews =
          session.user?.role === 'admin'
            ? db.reviews
            : db.reviews.filter(
                (r) => r.featured || (session.user?.id && r.authorUserId === session.user.id)
              );
        return json({
          user: session.user ? toPublicUser(session.user, session.adminAccount) : null,
          expeditions: db.expeditions,
          products: db.products,
          guides: db.guides,
          posts: db.posts,
          reviews: visibleBootstrapReviews,
          siteConfig: db.siteConfig,
          userReservations,
          userOrders,
          adminNeedsSetup: false,
          contentUpdatedAt: db.contentUpdatedAt || {},
        });
      }

      // Google Sign-In (verifies Firebase Auth ID token via Google public JWKS — zero Firestore quota!)
      if (path === '/api/auth/google' && method === 'POST') {
        const idToken = String(body.idToken || '').trim();
        const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
        const verified = await verifyFirebaseGoogleIdToken(idToken, projectId);
        if (!verified || !verified.emailVerified) {
          return fail('No se pudo verificar tu cuenta de Google. Intenta iniciar sesión de nuevo.', 401);
        }

        const email = verified.email;
        let user = db.users.find((u) => u.email.toLowerCase() === email);
        let isNewRegistration = false;
        if (!user) {
          isNewRegistration = true;
          user = {
            id: makeShortId('user'),
            firebaseUid: verified.uid,
            googleUid: verified.uid,
            fullName: verified.name || email.split('@')[0],
            email,
            city: 'Pasto, Nariño',
            joinedAt: new Date().toISOString(),
            role: 'member',
            authProvider: 'google',
            profileCompleted: false,
            passwordHash: '',
            passwordSalt: '',
          };
          db.users.push(user);
        } else {
          user.googleUid = verified.uid;
          user.firebaseUid = verified.uid;
        }

        if (user.blocked) {
          return fail('Tu cuenta se encuentra bloqueada por el equipo administrador.', 403);
        }

        const nowIso = new Date().toISOString();
        user.lastLoginAt = nowIso;
        user.lastActiveAt = nowIso;

        const adminAcct = findActiveAdmin(db, email);
        if (adminAcct) {
          user.role = 'admin';
          user.adminRole = adminAcct.role;
          user.linkedGuideId = adminAcct.linkedGuideId ?? null;
        }

        await saveState(env, db);
        const token = await signSessionToken(
          {
            uid: user.id,
            role: adminAcct ? 'admin' : 'member',
            exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
          },
          secret
        );

        const userReservations = db.reservations.filter(
          (r) => r.userId === user!.id || r.email.toLowerCase() === email
        );
        const userOrders = db.orders.filter(
          (o) => o.userId === user!.id || o.email.toLowerCase() === email
        );
        return json(
          {
            user: toPublicUser(user, adminAcct),
            sessionToken: token,
            userReservations,
            userOrders,
            isNewRegistration,
            ...(adminAcct
              ? { adminOverview: buildAdminOverview(db, adminAcct.role, email) }
              : {}),
          },
          200,
          { 'Set-Cookie': buildSessionCookie(token, request.url) }
        );
      }

      if (path === '/api/auth/hydrate-profile-from-cloud' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión primero.', 401);
        const pub = toPublicUser(session.user, session.adminAccount);
        return json({ user: pub });
      }

      if (path === '/api/auth/register' && method === 'POST') {
        const fullName = String(body.fullName || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const confirmPassword = String(body.confirmPassword || '');
        const city = String(body.city || 'Pasto, Nariño').trim();
        if (fullName.length < 2) return fail('Ingresa tu nombre completo.', 400);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Correo inválido.', 400);
        if (password.length < 6) return fail('La contraseña debe tener al menos 6 caracteres.', 400);
        if (password !== confirmPassword) return fail('Las contraseñas no coinciden.', 400);
        if (db.users.some((u) => u.email.toLowerCase() === email)) {
          return fail('Ya existe una cuenta registrada con este correo.', 409);
        }
        const hashed = await hashPassword(password);
        const regNowIso = new Date().toISOString();
        const newUser: StoredUser = {
          id: makeShortId('user'),
          fullName,
          email,
          city,
          joinedAt: regNowIso,
          lastLoginAt: regNowIso,
          lastActiveAt: regNowIso,
          role: 'member',
          authProvider: 'email',
          profileCompleted: false,
          passwordHash: hashed.hash,
          passwordSalt: hashed.salt,
        };
        db.users.push(newUser);
        await saveState(env, db);
        const token = await signSessionToken(
          { uid: newUser.id, role: 'member', exp: Date.now() + 30 * 24 * 60 * 60 * 1000 },
          secret
        );
        return json(
          {
            user: toPublicUser(newUser, null),
            sessionToken: token,
            userReservations: [],
            userOrders: [],
            isNewRegistration: true,
          },
          201,
          { 'Set-Cookie': buildSessionCookie(token, request.url) }
        );
      }

      if (path === '/api/auth/login' && method === 'POST') {
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const found = db.users.find((u) => u.email.toLowerCase() === email);
        if (!found || !found.passwordHash) {
          return fail('Correo o contraseña incorrectos. Si entraste con Google, usa «Continuar con Google».', 401);
        }
        const okPass = await verifyPassword(password, found.passwordHash, found.passwordSalt);
        if (!okPass) return fail('Correo o contraseña incorrectos.', 401);
        if (found.blocked) return fail('Tu cuenta se encuentra bloqueada.', 403);
        const loginNowIso = new Date().toISOString();
        found.lastLoginAt = loginNowIso;
        found.lastActiveAt = loginNowIso;
        await saveState(env, db);
        const adminAcct = findActiveAdmin(db, email);
        const token = await signSessionToken(
          {
            uid: found.id,
            role: adminAcct ? 'admin' : 'member',
            exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
          },
          secret
        );
        return json(
          {
            user: toPublicUser(found, adminAcct),
            sessionToken: token,
            userReservations: db.reservations.filter(
              (r) => r.userId === found.id || r.email.toLowerCase() === email
            ),
            userOrders: db.orders.filter(
              (o) => o.userId === found.id || o.email.toLowerCase() === email
            ),
          },
          200,
          { 'Set-Cookie': buildSessionCookie(token, request.url) }
        );
      }

      if (path === '/api/auth/logout' && method === 'POST') {
        return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(request.url) });
      }

      if (path === '/api/auth/complete-profile' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión primero.', 401);
        const docId = String(body.documentId || '').trim();
        const normalizedDoc = normalizeBlockedDocumentId(docId);
        if (
          normalizedDoc &&
          db.blockedDocuments.some((b) => b.documentIdNormalized === normalizedDoc)
        ) {
          return fail('Este documento de identidad está bloqueado por administración.', 403);
        }
        const validated = validateMemberProfileInput({
          fullName: String(body.fullName || session.user.fullName || ''),
          email: session.user.email,
          documentType: String(body.documentType || 'C.C.'),
          documentId: docId,
          documentIssuePlace: String(body.documentIssuePlace || ''),
          birthDate: String(body.birthDate || ''),
          age: body.age !== undefined ? Number(body.age) : undefined,
          gender: String(body.gender || ''),
          city: String(body.city || session.user.city || 'Pasto, Nariño'),
          phone: String(body.phone || ''),
          eps: String(body.eps || ''),
          bloodType: String(body.bloodType || ''),
          medicalConditions: String(body.medicalConditions || ''),
          emergencyContactName: String(body.emergencyContactName || ''),
          emergencyPhone: String(body.emergencyPhone || ''),
          nationality: String(body.nationality || 'Colombia'),
          consentSignatureDataUrl: String(body.consentSignatureDataUrl || ''),
          consentAccepted: Boolean(body.consentAccepted !== false),
        });
        if (Object.keys(validated.errors).length > 0) {
          const firstMsg = Object.values(validated.errors)[0] || 'Revisa tus datos de perfil.';
          return fail(firstMsg, 400, validated.errors);
        }
        const signedAt = new Date().toISOString();
        const u = session.user;
        const previousSnapshot = { ...u };
        const norm = validated.normalized;
        u.fullName = norm.fullName;
        u.documentType = norm.documentType as DocumentType;
        u.documentId = norm.documentId;
        u.documentIssuePlace = norm.documentIssuePlace;
        u.birthDate = norm.birthDate;
        u.age = norm.age;
        u.gender = norm.gender as TravelerGender;
        u.city = norm.city;
        u.phone = norm.phone;
        u.eps = norm.eps;
        u.bloodType = norm.bloodType as BloodType;
        u.medicalConditions = norm.medicalConditions;
        u.emergencyContactName = norm.emergencyContactName;
        u.emergencyPhone = norm.emergencyPhone;
        u.nationality = norm.nationality;
        u.profileCompleted = true;
        u.consentAcceptedAt = signedAt;
        if (norm.consentSignatureDataUrl) {
          u.consentSignatureDataUrl = norm.consentSignatureDataUrl;
        }
        u.consentVersions = appendConsentVersionHistory({
          existingVersions: previousSnapshot.consentVersions,
          previousUserSnapshot: previousSnapshot,
          newProfile: norm,
          email: u.email,
          signedAt,
          source: 'account_profile',
          makeId: () => makeShortId('cv'),
        });
        await saveState(env, db);
        return json({ user: toPublicUser(u, session.adminAccount) });
      }

      // Uploads & receipt validation
      if (
        (path === '/api/reservations/upload-receipt' ||
          path === '/api/community/upload' ||
          path === '/api/support/upload') &&
        method === 'POST'
      ) {
        if (!session.user && path !== '/api/support/upload') {
          return fail('Inicia sesión para subir archivos.', 401);
        }
        const uploaded = await storeUploadedMedia(env, body, {
          imagesOnly: path === '/api/reservations/upload-receipt',
        });
        if (!uploaded.ok) return fail(uploaded.message, uploaded.status);
        return json({ asset: uploaded.asset }, 201);
      }

      if (
        (path === '/api/reservations/validate-receipt' ||
          path === '/api/donations/validate-receipt') &&
        method === 'POST'
      ) {
        if (!session.user && path === '/api/reservations/validate-receipt') {
          return fail('Inicia sesión antes de subir tu comprobante.', 401);
        }
        const channel = normalizePaymentChannel(body.selectedChannel);
        if (!channel) {
          return fail('Selecciona primero si realizaste el pago por Nequi, Llave o Daviplata.', 400);
        }
        const aiMime = String(body.verifyMimeType || body.mimeType || '').trim().toLowerCase();
        const aiData = String(body.verifyDataBase64 || body.dataBase64 || '').trim();
        const cleanBase64 = aiData.includes(',') ? aiData.split(',')[1].trim() : aiData;
        if (!cleanBase64) {
          return fail('No se recibió la imagen del comprobante para validar.', 400);
        }
        const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
        if (!allowedMimes.has(aiMime)) {
          return fail('Solo se pueden validar imágenes de comprobante en formato JPG, PNG o WebP.', 400);
        }
        const inspectBytes = decodeBase64Data(cleanBase64);
        if (!inspectBytes || inspectBytes.length === 0 || inspectBytes.length > MAX_IMAGE_SIZE_BYTES) {
          return fail('La imagen del comprobante está vacía o supera el límite permitido (5 MB).', 400);
        }
        const totalCOP = Math.max(0, Math.round(Number(body.totalCOP) || 0));
        const storeRaw = String(body.dataBase64 || '').trim();
        const storeCleanB64 = storeRaw.includes(',') ? storeRaw.split(',')[1].trim() : storeRaw;
        const storeBytes = storeCleanB64 ? decodeBase64Data(storeCleanB64) : null;
        const receiptHash = await sha256HexBytes(storeBytes || inspectBytes);

        // First block exact same image reused across reservations, orders, or payment entries
        const hashDup = findDuplicateReceiptHash({
          receiptHash,
          reservations: db.reservations,
          orders: db.orders,
          accountingLedger: db.accountingLedger,
        });
        if (hashDup) {
          const dupMsg = formatDuplicateReceiptMessage(hashDup);
          const dupValidation: ReceiptValidationSummary = {
            ok: false,
            isPaymentReceipt: false,
            classification: 'invalid',
            amountCOP: 0,
            expectedTotalCOP: totalCOP,
            maxAbonoCOP: totalCOP,
            abonoAllowed: totalCOP >= 100000,
            remainingBalanceCOP: totalCOP,
            destinationMatches: false,
            destinationPhone: EXPECTED_PAYMENT_PHONE,
            selectedChannel: channel,
            receiptHash,
            duplicateOf: hashDup,
            reasons: [dupMsg],
            validatedAt: new Date().toISOString(),
          };
          return json({ ok: false, validation: dupValidation });
        }

        const aiCheck = await inspectReceiptImageWithGeminiRest({
          env,
          cleanBase64,
          mimeType: aiMime,
          totalCOP,
          selectedChannel: channel,
        });
        if (!aiCheck.ok) {
          return fail(aiCheck.message, aiCheck.status);
        }

        const validation: ReceiptValidationSummary = {
          ...aiCheck.validation,
          receiptHash,
        };

        // Block duplicate transaction/approval reference codes across reservations, guides, donations & store orders
        if (validation.ok && validation.referenceNumber) {
          const refDup = findDuplicateReceiptReference({
            referenceNumber: validation.referenceNumber,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
          });
          if (refDup) {
            const dupMsg = formatDuplicateReceiptMessage(refDup);
            validation.ok = false;
            validation.classification = 'invalid';
            validation.duplicateOf = refDup;
            validation.referenceNumber = '';
            validation.reasons = [dupMsg];
          }
        }

        let asset: MediaAsset | undefined;
        if (body.saveOnValid && validation.ok && body.dataBase64) {
          const uploaded = await storeUploadedMedia(env, body, { imagesOnly: true });
          if (!uploaded.ok) return fail(uploaded.message, uploaded.status);
          asset = uploaded.asset;
          cacheValidatedReceiptByUrl(asset.url, {
            receiptHash,
            referenceNumber: validation.referenceNumber || '',
            validation,
          });
        }
        return json({ ok: validation.ok, validation, ...(asset ? { asset } : {}) });
      }

      // Traveler lookup
      if (path === '/api/travelers/lookup' && method === 'GET') {
        const rawDoc = url.searchParams.get('documentId') || '';
        const key = normalizeDocumentIdKey(rawDoc);
        if (!key) return json({ found: false, profile: null });
        const expId = url.searchParams.get('expeditionId') || '';
        const depId = url.searchParams.get('departureId') || '';
        const depDateISO = url.searchParams.get('departureDateISO') || '';

        const matchUser = db.users.find((u) => normalizeDocumentIdKey(u.documentId) === key);
        const matchGuest = db.guestConsents.find(
          (g) => normalizeDocumentIdKey(g.documentId) === key
        );
        const existingRes = expId
          ? db.reservations.find(
              (r) =>
                r.status !== 'Cancelada' &&
                isSameExpeditionDeparture(r, expId, depId || undefined, depDateISO || undefined) &&
                (normalizeDocumentIdKey(r.documentId) === key ||
                  (r.travelers || []).some((t) => normalizeDocumentIdKey(t.documentId) === key))
            )
          : undefined;
        const source = matchUser || matchGuest;
        if (!source) {
          return json({
            found: false,
            profile: null,
            alreadyRegisteredInEvent: Boolean(existingRes),
            existingReservationCode: existingRes?.code,
          });
        }
        const resolvedCity = matchUser ? matchUser.city : matchGuest?.departureCity || '';
        return json({
          found: true,
          profile: {
            fullName: source.fullName,
            documentType: source.documentType || 'C.C.',
            documentId: source.documentId || rawDoc,
            documentIssuePlace: source.documentIssuePlace || '',
            birthDate: source.birthDate || '',
            age: source.age || 0,
            gender: source.gender || '',
            email: source.email || '',
            phone: source.phone || '',
            departureCity: resolvedCity,
            city: resolvedCity,
            eps: source.eps || '',
            bloodType: source.bloodType || '',
            medicalConditions: source.medicalConditions || '',
            emergencyContactName: source.emergencyContactName || '',
            emergencyPhone: source.emergencyPhone || '',
            nationality: source.nationality || 'Colombia',
            hasRegisteredConsent: Boolean(source.consentAcceptedAt),
            consentAcceptedAt: source.consentAcceptedAt,
          },
          alreadyRegisteredInEvent: Boolean(existingRes),
          existingReservationCode: existingRes?.code,
        });
      }

      // Reservations
      if (path === '/api/reservations' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión para confirmar tu reserva.', 401);
        const exp = db.expeditions.find((e) => e.id === String(body.expeditionId || ''));
        if (!exp) return fail('Expedición no encontrada.', 404);
        const departures = getExpeditionDepartures(exp);
        const dep =
          departures.find((d) => d.id === String(body.departureId || '')) || departures[0];
        if (
          dep &&
          isDepartureRegistrationClosed(dep.dateISO) &&
          !hasAssignedStaffRole(session.user)
        ) {
          const cutoffText = formatDepartureRegistrationCutoff(dep.dateISO);
          return fail(
            cutoffText
              ? `Las inscripciones para esta salida cerraron el ${cutoffText} (3 días antes del evento por organización logística).`
              : 'Las inscripciones para esta salida ya cerraron (3 días antes del evento por organización logística).',
            400
          );
        }
        const travelers = Array.isArray(body.travelers)
          ? (body.travelers as NonNullable<Reservation['travelers']>)
          : [];
        const spots = Math.max(1, Number(body.spots) || travelers.length || 1);
        const bookingFor: 'self' | 'other' = body.bookingFor === 'other' ? 'other' : 'self';
        if (bookingFor === 'self') {
          const existingSelf = findExistingSelfReservationInDeparture(
            db.reservations,
            session.user,
            exp.id,
            dep?.id,
            dep?.dateISO
          );
          if (existingSelf) {
            return fail(
              `Ya tienes tu cupo reservado para esta salida (${existingSelf.code}). Solo se permite 1 cupo por persona registrada; usa «Para otra persona» con su propia cédula, correo y consentimiento.`,
              409
            );
          }
        }
        const docsToCheck = [
          ...travelers,
          ...(typeof body.documentId === 'string' && body.documentId.trim()
            ? [{ documentId: body.documentId.trim(), fullName: String(body.fullName || '') }]
            : []),
          ...(bookingFor === 'self' && session.user.documentId
            ? [{ documentId: session.user.documentId, fullName: session.user.fullName }]
            : []),
        ];
        const intraListDups = findDuplicateTravelerDocumentsInList(travelers);
        if (Object.keys(intraListDups).length > 0) {
          const dupErrors: Record<string, string> = {};
          for (const [idxStr, firstIdx] of Object.entries(intraListDups)) {
            dupErrors[`traveler_${idxStr}_documentId`] =
              `Este número de documento está repetido con el cupo ${firstIdx + 1}. Cada participante debe tener su propia cédula y consentimiento.`;
          }
          return fail(
            'Cada participante de la reserva debe tener un número de documento único.',
            400,
            dupErrors
          );
        }
        const departureDuplicates = findDuplicateTravelerDocumentsInDeparture(
          docsToCheck,
          db.reservations,
          exp.id,
          dep?.id,
          dep?.dateISO
        );
        if (departureDuplicates.length > 0) {
          const dupErrors: Record<string, string> = {};
          for (const m of departureDuplicates) {
            dupErrors[`traveler_${m.index}_documentId`] =
              `Este documento ya está inscrito en esta fecha de salida (${m.existingReservationCode}). Solo se permite 1 cupo por persona registrada.`;
          }
          return fail(
            'Uno o más participantes ya están inscritos en esta fecha de salida. Solo se permite 1 cupo por persona registrada en el mismo evento.',
            409,
            dupErrors
          );
        }
        const emailsToCheck = [
          ...travelers.map((t) => ({ email: t.email, isMinor: t.isMinor })),
          ...(travelers.length === 0 && bookingFor === 'self'
            ? [{ email: session.user.email, isMinor: false }]
            : []),
        ];
        const emailDuplicates = findDuplicateTravelerEmailsInDeparture(
          emailsToCheck,
          db.reservations,
          exp.id,
          dep?.id,
          dep?.dateISO
        );
        if (emailDuplicates.length > 0) {
          const dupErrors: Record<string, string> = {};
          for (const m of emailDuplicates) {
            dupErrors[`traveler_${m.index}_email`] =
              `Este correo ya está inscrito en este evento (${m.existingReservationCode}). Usa el correo propio de cada participante para que firme su consentimiento.`;
          }
          return fail(
            'El correo indicado ya tiene un cupo registrado en este evento. Solo se permite 1 cupo por persona registrada.',
            409,
            dupErrors
          );
        }
        const pricing = calculateReservationPricing(exp.priceCOP, spots, {
          travelers,
          tiers: exp.groupDiscountTiers,
          minorDiscountPercent: exp.minorDiscountPercent,
          minorMaxAge: exp.minorMaxAge,
        });
        const receiptUrl = String(body.paymentReceiptUrl || body.paymentReceiptCloudUrl || '').trim();
        const check = validateReservationPaymentReceipt({ url: receiptUrl, kind: 'image' });
        if (!check.ok || !check.normalizedUrl) return fail(check.error || 'Comprobante inválido.', 400);
        const cachedMeta = validatedReceiptByUrl.get(check.normalizedUrl);
        const receiptReference =
          String(body.receiptReference || cachedMeta?.referenceNumber || '').trim() || undefined;
        const receiptHash =
          String(body.receiptHash || cachedMeta?.receiptHash || '').trim() || undefined;
        if (receiptHash) {
          const dupHash = findDuplicateReceiptHash({
            receiptHash,
            reservations: db.reservations,
            orders: db.orders,
            accountingLedger: db.accountingLedger,
          });
          if (dupHash) return fail(formatDuplicateReceiptMessage(dupHash), 409);
        }
        if (receiptReference) {
          const dupRef = findDuplicateReceiptReference({
            referenceNumber: receiptReference,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
          });
          if (dupRef) return fail(formatDuplicateReceiptMessage(dupRef), 409);
        }
        const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
          ...db.reservations.map((r) => r.purchaseNumber),
          ...db.orders.map((o) => o.purchaseNumber),
          ...(db.accountingLedger || []).map((a) => a.purchaseNumber),
        ]);
        db.billingCounters = {
          purchaseCount: nextPurchaseNumber,
          invoiceCount: db.billingCounters?.invoiceCount || 0,
        };
        const nowIso = new Date().toISOString();
        const reservation: Reservation = {
          id: makeShortId('res'),
          code: makePassCode('NT'),
          purchaseNumber: nextPurchaseNumber,
          expeditionId: exp.id,
          expeditionTitle: exp.title,
          departureId: dep?.id,
          departureDateISO: dep?.dateISO || exp.dateISO,
          dateLabel: dep?.dateLabel || exp.dateLabel,
          meetingPoint: exp.meetingPoint,
          userId: session.user.id,
          bookedByName: session.user.fullName,
          bookedByEmail: session.user.email,
          bookingFor,
          fullName: travelers[0]?.fullName || session.user.fullName,
          email: (travelers[0]?.email || session.user.email).toLowerCase(),
          documentId: travelers[0]?.documentId || session.user.documentId || '',
          emergencyPhone: String(body.emergencyPhone || session.user.emergencyPhone || ''),
          spots,
          travelers,
          subtotalCOP: pricing.subtotalCOP,
          discountPercent: pricing.discountPercent,
          discountAmountCOP: pricing.discountAmountCOP,
          totalCOP: pricing.totalCOP,
          createdAt: nowIso,
          status: 'Pendiente de pago',
          paymentStatus: 'Pendiente',
          paymentReceiptUrl: check.normalizedUrl,
          paymentReceiptCloudUrl: check.normalizedUrl,
          paymentReceiptKind: 'image',
          paymentReceiptName: String(body.paymentReceiptName || 'Comprobante de pago').slice(0, 80),
          paymentReceiptUploadedAt: nowIso,
          paymentChannel: normalizePaymentChannel(body.paymentChannel) || undefined,
          receiptReference,
          receiptHash,
          receiptValidation: cachedMeta?.validation,
          bookingCategory: 'expedition',
        };
        db.reservations.unshift(reservation);
        const emailNotification = await sendReservationEmailNotification({
          env,
          db,
          reservation,
          type: 'reservation_received',
        });
        await saveState(env, db);
        return json({ reservation, expedition: exp, emailNotification }, 201);
      }

      if (path === '/api/reservations/lookup' && method === 'GET') {
        const code = (url.searchParams.get('code') || '').trim().toUpperCase();
        const found = db.reservations.find((r) => r.code.toUpperCase() === code);
        if (!found) return fail('Reserva no encontrada.', 404);
        return json({ reservation: found });
      }

      const resReceiptMatch = path.match(/^\/api\/reservations\/([^/]+)\/receipt$/);
      if (resReceiptMatch && (method === 'PATCH' || method === 'POST' || method === 'PUT')) {
        if (!session.user) return fail('Inicia sesión.', 401);
        const id = decodeURIComponent(resReceiptMatch[1]);
        const target = db.reservations.find((r) => r.id === id);
        if (!target) return fail('Reserva no encontrada.', 404);
        const nextUrl = String(body.paymentReceiptUrl || body.paymentReceiptCloudUrl || '').trim();
        const check = validateReservationPaymentReceipt({ url: nextUrl, kind: 'image' });
        if (!check.ok || !check.normalizedUrl) return fail(check.error || 'URL no permitida.', 400);
        const cachedMeta = validatedReceiptByUrl.get(check.normalizedUrl);
        const receiptReference =
          String(body.receiptReference || cachedMeta?.referenceNumber || '').trim() || undefined;
        const receiptHash =
          String(body.receiptHash || cachedMeta?.receiptHash || '').trim() || undefined;
        if (receiptHash) {
          const dupHash = findDuplicateReceiptHash({
            receiptHash,
            reservations: db.reservations,
            orders: db.orders,
            accountingLedger: db.accountingLedger,
            excludeReservationId: target.id,
          });
          if (dupHash) return fail(formatDuplicateReceiptMessage(dupHash), 409);
        }
        if (receiptReference) {
          const dupRef = findDuplicateReceiptReference({
            referenceNumber: receiptReference,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
            excludeReservationId: target.id,
          });
          if (dupRef) return fail(formatDuplicateReceiptMessage(dupRef), 409);
        }
        target.paymentReceiptUrl = check.normalizedUrl;
        target.paymentReceiptCloudUrl = check.normalizedUrl;
        target.paymentReceiptKind = 'image';
        target.paymentReceiptUploadedAt = new Date().toISOString();
        if (receiptReference) target.receiptReference = receiptReference;
        if (receiptHash) target.receiptHash = receiptHash;
        if (cachedMeta?.validation) target.receiptValidation = cachedMeta.validation;
        await saveState(env, db);
        return json({ reservation: target });
      }

      const resAddPayMatch = path.match(/^\/api\/reservations\/([^/]+)\/additional-payment$/);
      if (resAddPayMatch && method === 'POST') {
        if (!session.user) return fail('Inicia sesión.', 401);
        const id = decodeURIComponent(resAddPayMatch[1]);
        const target = db.reservations.find((r) => r.id === id);
        if (!target) return fail('Reserva no encontrada.', 404);
        const receiptUrlRaw =
          typeof body.paymentReceiptUrl === 'string' && body.paymentReceiptUrl.trim()
            ? body.paymentReceiptUrl.trim()
            : typeof body.receiptUrl === 'string' && body.receiptUrl.trim()
            ? body.receiptUrl.trim()
            : undefined;
        const receiptCloudRaw =
          typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
            ? body.paymentReceiptCloudUrl.trim()
            : typeof body.receiptCloudUrl === 'string' && body.receiptCloudUrl.trim()
            ? body.receiptCloudUrl.trim()
            : receiptUrlRaw;
        const cachedMeta = receiptUrlRaw ? validatedReceiptByUrl.get(receiptUrlRaw) : undefined;
        const receiptReference =
          String(body.reference || body.receiptReference || cachedMeta?.referenceNumber || '').trim() ||
          undefined;
        const receiptHash =
          String(body.receiptHash || cachedMeta?.receiptHash || '').trim() || undefined;
        if (receiptHash) {
          const dupHash = findDuplicateReceiptHash({
            receiptHash,
            reservations: db.reservations,
            orders: db.orders,
            accountingLedger: db.accountingLedger,
          });
          if (dupHash) return fail(formatDuplicateReceiptMessage(dupHash), 409);
        }
        if (receiptReference) {
          const dupRef = findDuplicateReceiptReference({
            referenceNumber: receiptReference,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
          });
          if (dupRef) return fail(formatDuplicateReceiptMessage(dupRef), 409);
        }
        const prevSummary = computeReservationPaymentSummary(target);
        const amountCOP = Math.max(
          0,
          Number(body.amountCOP) || cachedMeta?.validation.amountCOP || 0
        );
        const entry: ReservationPaymentEntry = {
          id: makeShortId('pay'),
          amountCOP,
          sentAt: String(body.sentAt || new Date().toISOString()),
          kind: (body.kind as PaymentEntryKind) || 'abono',
          paymentOrder: prevSummary.nextPaymentOrder,
          reference: receiptReference,
          note: typeof body.note === 'string' ? body.note : undefined,
          recordedAt: new Date().toISOString(),
          recordedByEmail: session.user.email,
          source: 'client',
          verificationStatus: 'Pendiente',
          paymentChannel: normalizePaymentChannel(body.paymentChannel) || undefined,
          receiptUrl: receiptUrlRaw,
          receiptCloudUrl: receiptCloudRaw,
          receiptKind: body.paymentReceiptKind === 'video' ? 'video' : 'image',
          receiptName:
            typeof body.paymentReceiptName === 'string' ? body.paymentReceiptName : undefined,
          receiptHash,
          receiptValidation: cachedMeta?.validation,
        };
        target.paymentEntries = [...(target.paymentEntries || []), entry];
        const summary = computeReservationPaymentSummary(target);
        await saveState(env, db);
        return json({ reservation: target, paymentEntry: entry, summary }, 201);
      }

      const resCancelMatch = path.match(/^\/api\/reservations\/([^/]+)\/cancel$/);
      if (resCancelMatch && method === 'POST') {
        if (!session.user) return fail('Inicia sesión.', 401);
        const id = decodeURIComponent(resCancelMatch[1]);
        const target = db.reservations.find((r) => r.id === id);
        if (!target) return fail('Reserva no encontrada.', 404);
        if (!session.isAdmin && target.userId !== session.user.id) {
          return fail('No autorizado.', 403);
        }
        target.status = 'Cancelada';
        target.cancellationReason = String(body.reason || 'Cancelada por el caminante');
        target.cancelledAt = new Date().toISOString();
        await saveState(env, db);
        return json({ reservation: target, reservations: db.reservations });
      }

      const resChangeEventMatch = path.match(/^\/api\/reservations\/([^/]+)\/change-event$/);
      if (resChangeEventMatch && method === 'POST') {
        if (!session.user) return fail('Inicia sesión.', 401);
        const id = decodeURIComponent(resChangeEventMatch[1]);
        const target = db.reservations.find((r) => r.id === id);
        if (!target) return fail('Reserva no encontrada.', 404);
        const owns =
          target.userId === session.user.id ||
          target.email.toLowerCase() === session.user.email.toLowerCase() ||
          (target.bookedByEmail &&
            target.bookedByEmail.toLowerCase() === session.user.email.toLowerCase());
        if (!session.isAdmin && !owns) {
          return fail('No tienes permiso para modificar esta reserva.', 403);
        }
        if (target.status === 'Cancelada') {
          return fail('Una reserva cancelada no se puede cambiar de evento.', 400);
        }
        const targetExpId = String(
          body.targetExpeditionId || body.newExpeditionId || body.expeditionId || ''
        ).trim();
        const targetExp = db.expeditions.find((e) => e.id === targetExpId);
        if (!targetExp) return fail('El evento de destino seleccionado no existe.', 404);
        syncExpeditionSummaryFromDepartures(targetExp);
        const targetDeps = getExpeditionDepartures(targetExp);
        const targetDepId = String(
          body.targetDepartureId || body.newDepartureId || body.departureId || ''
        ).trim();
        const targetDep =
          (targetDepId ? targetDeps.find((d) => d.id === targetDepId) : undefined) ||
          targetDeps[0];
        if (!targetDep) {
          return fail('La fecha seleccionada para el nuevo evento no existe.', 404);
        }
        if (targetDep.availableSpots < target.spots) {
          return fail(
            `El evento "${targetExp.title}" (${targetDep.dateLabel}) solo tiene ${targetDep.availableSpots} cupos libres y tu reserva es de ${target.spots} cupos.`,
            400
          );
        }
        const previousTotalCOP = Number(target.totalCOP) || 0;
        const pricing = calculateReservationPricing(targetExp.priceCOP, target.spots, {
          travelers: target.travelers || [],
          tiers: targetExp.groupDiscountTiers,
          minorDiscountPercent: targetExp.minorDiscountPercent,
          minorMaxAge: targetExp.minorMaxAge,
        });
        const differenceCOP = pricing.totalCOP - previousTotalCOP;
        const differenceType: 'upgrade' | 'downgrade' | 'equal' =
          differenceCOP > 0 ? 'upgrade' : differenceCOP < 0 ? 'downgrade' : 'equal';
        const forfeitedDifferenceCOP = differenceCOP < 0 ? Math.abs(differenceCOP) : 0;
        const prevSummary = computeReservationPaymentSummary(target);
        const balanceDueCOP = Math.max(0, pricing.totalCOP - prevSummary.totalAccumulatedCOP);

        target.expeditionId = targetExp.id;
        target.expeditionTitle = targetExp.title;
        target.departureId = targetDep.id;
        target.departureDateISO = targetDep.dateISO || targetExp.dateISO;
        target.dateLabel = targetDep.dateLabel || targetExp.dateLabel;
        target.meetingPoint = targetExp.meetingPoint;
        target.subtotalCOP = pricing.subtotalCOP;
        target.discountPercent = pricing.discountPercent;
        target.discountAmountCOP = pricing.discountAmountCOP;
        target.totalCOP = pricing.totalCOP;
        target.balanceDueCOP = balanceDueCOP;
        await saveState(env, db);
        return json({
          reservation: target,
          expeditions: db.expeditions,
          changePricing: {
            previousTotalCOP,
            newTotalCOP: pricing.totalCOP,
            differenceCOP,
            differenceType,
            balanceDueCOP,
            forfeitedDifferenceCOP,
            noRefundWarning: differenceType === 'downgrade',
          },
        });
      }

      // Guide bookings
      if (path === '/api/guide-bookings' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión para reservar.', 401);
        const guide = db.guides.find((g) => g.id === String(body.guideId || ''));
        if (!guide) return fail('Líder de expedición no encontrado.', 404);
        const routeType = body.routeType;
        const days = Math.floor(Number(body.days) || 0);
        const groupSize = Math.floor(Number(body.groupSize) || 1);
        const startDateISO = String(body.startDateISO || '');
        const v = validatePrivateGuideBookingInput({
          guideId: guide.id,
          routeType,
          days,
          groupSize,
          startDateISO,
          fullName: String(body.fullName || ''),
          email: String(body.email || ''),
          documentId: String(body.documentId || ''),
          phone: String(body.phone || ''),
          viaticosAccepted: body.viaticosAccepted === true,
        });
        if (!v.valid || !isValidPrivateGuideRouteType(routeType)) {
          return fail('Revisa los datos de contratación.', 400, v.errors);
        }
        const pricing = calculatePrivateGuidePricing({
          guide,
          routeType,
          days,
          selectedAddonIds: Array.isArray(body.selectedSpecialtyAddonIds)
            ? body.selectedSpecialtyAddonIds.map(String)
            : [],
          companionGuides: [],
        });
        const guidePaymentChannel = normalizePaymentChannel(body.paymentChannel);
        if (!guidePaymentChannel) {
          return fail(
            'Selecciona primero Nequi, Llave o Daviplata antes de contratar al líder de expedición.',
            400,
            { paymentChannel: 'Selecciona un medio de pago válido.' }
          );
        }
        const receiptUrlRaw = String(
          body.paymentReceiptUrl || body.paymentReceiptCloudUrl || ''
        ).trim();
        if (!receiptUrlRaw) {
          return fail(
            'Debes subir el comprobante de pago verificado antes de confirmar la contratación del líder de expedición.',
            400,
            { paymentReceipt: 'Sube el comprobante de pago antes de continuar.' }
          );
        }
        const check = validateReservationPaymentReceipt({ url: receiptUrlRaw, kind: 'image' });
        if (!check.ok || !check.normalizedUrl) {
          return fail(check.error || 'Comprobante inválido.', 400, {
            paymentReceipt: check.error || 'Comprobante inválido.',
          });
        }
        const receiptUrl = check.normalizedUrl;
        const cachedMeta = receiptUrl ? validatedReceiptByUrl.get(receiptUrl) : undefined;
        const receiptReference =
          String(body.receiptReference || cachedMeta?.referenceNumber || '').trim() || undefined;
        const receiptHash =
          String(body.receiptHash || cachedMeta?.receiptHash || '').trim() || undefined;
        if (receiptHash) {
          const dupHash = findDuplicateReceiptHash({
            receiptHash,
            reservations: db.reservations,
            orders: db.orders,
            accountingLedger: db.accountingLedger,
          });
          if (dupHash) return fail(formatDuplicateReceiptMessage(dupHash), 409);
        }
        if (receiptReference) {
          const dupRef = findDuplicateReceiptReference({
            referenceNumber: receiptReference,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
          });
          if (dupRef) return fail(formatDuplicateReceiptMessage(dupRef), 409);
        }
        const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
          ...db.reservations.map((r) => r.purchaseNumber),
          ...db.orders.map((o) => o.purchaseNumber),
          ...(db.accountingLedger || []).map((a) => a.purchaseNumber),
        ]);
        db.billingCounters = {
          purchaseCount: nextPurchaseNumber,
          invoiceCount: db.billingCounters?.invoiceCount || 0,
        };
        const nowIso = new Date().toISOString();
        const reservation: Reservation = {
          id: makeShortId('res'),
          code: makePassCode('NT-GUIA'),
          purchaseNumber: nextPurchaseNumber,
          expeditionId: `private-guide:${guide.id}`,
          expeditionTitle: `Líder de Expedición Privado · ${guide.name} (${pricing.routeLabel})`,
          departureDateISO: startDateISO,
          dateLabel: `${formatDateISOToSpanishLabel(startDateISO)} (${pricing.days} día(s))`,
          meetingPoint: String(body.destinationNote || guide.territory),
          userId: session.user.id,
          bookedByName: session.user.fullName,
          bookedByEmail: session.user.email,
          bookingFor: 'self',
          fullName: String(body.fullName || session.user.fullName),
          email: String(body.email || session.user.email).toLowerCase(),
          documentId: String(body.documentId || ''),
          emergencyPhone: String(body.phone || ''),
          spots: groupSize,
          subtotalCOP: pricing.totalCOP,
          discountPercent: 0,
          discountAmountCOP: 0,
          totalCOP: pricing.totalCOP,
          createdAt: nowIso,
          status: 'Pendiente de pago',
          paymentStatus: 'Pendiente',
          paymentReference: PRIVATE_GUIDE_VIATICOS_NOTICE,
          paymentReceiptUrl: receiptUrl,
          paymentReceiptCloudUrl: receiptUrl,
          paymentReceiptKind: 'image',
          paymentReceiptName: String(body.paymentReceiptName || 'Comprobante de pago').slice(0, 80),
          paymentReceiptUploadedAt: nowIso,
          paymentChannel: guidePaymentChannel,
          receiptReference,
          receiptHash,
          receiptValidation: cachedMeta?.validation,
          bookingCategory: 'private-guide',
          guideId: guide.id,
          guideName: guide.name,
          viaticosAccepted: true,
        };
        db.reservations.unshift(reservation);
        const emailNotification = await sendReservationEmailNotification({
          env,
          db,
          reservation,
          type: 'reservation_received',
        });
        await saveState(env, db);
        return json({ reservation, emailNotification }, 201);
      }

      // Orders
      if (path === '/api/orders' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión para confirmar tu pedido.', 401);
        const items = Array.isArray(body.items) ? (body.items as Order['items']) : [];
        if (items.length === 0) {
          return fail('Tu carrito está vacío. Agrega al menos un producto antes de confirmar.', 400);
        }
        const paymentMethod: Order['paymentMethod'] =
          body.paymentMethod === 'Contra entrega' ? 'Contra entrega' : 'Transferencia bancaria';
        const rawReceiptUrl =
          typeof body.paymentReceiptUrl === 'string' && body.paymentReceiptUrl.trim()
            ? body.paymentReceiptUrl.trim()
            : typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
            ? body.paymentReceiptCloudUrl.trim()
            : undefined;
        let normalizedReceiptUrl = rawReceiptUrl;
        if (paymentMethod === 'Transferencia bancaria') {
          const check = validateReservationPaymentReceipt({
            url: rawReceiptUrl || '',
            kind: 'image',
          });
          if (!check.ok) {
            return fail(
              check.error || 'Debes subir la foto del comprobante de pago antes de confirmar el pedido.',
              400
            );
          }
          normalizedReceiptUrl = check.normalizedUrl;
        }
        const cachedMeta = normalizedReceiptUrl
          ? validatedReceiptByUrl.get(normalizedReceiptUrl)
          : undefined;
        const receiptReference =
          String(body.receiptReference || cachedMeta?.referenceNumber || '').trim() || undefined;
        const receiptHash =
          String(body.receiptHash || cachedMeta?.receiptHash || '').trim() || undefined;
        if (receiptHash) {
          const dupHash = findDuplicateReceiptHash({
            receiptHash,
            reservations: db.reservations,
            orders: db.orders,
            accountingLedger: db.accountingLedger,
          });
          if (dupHash) return fail(formatDuplicateReceiptMessage(dupHash), 409);
        }
        if (receiptReference) {
          const dupRef = findDuplicateReceiptReference({
            referenceNumber: receiptReference,
            reservations: db.reservations,
            orders: db.orders,
            inquiries: db.inquiries,
            accountingLedger: db.accountingLedger,
          });
          if (dupRef) return fail(formatDuplicateReceiptMessage(dupRef), 409);
        }
        const nextPurchaseNumber = getNextSequentialNumber(db.billingCounters?.purchaseCount, [
          ...db.reservations.map((r) => r.purchaseNumber),
          ...db.orders.map((o) => o.purchaseNumber),
          ...(db.accountingLedger || []).map((a) => a.purchaseNumber),
        ]);
        db.billingCounters = {
          purchaseCount: nextPurchaseNumber,
          invoiceCount: db.billingCounters?.invoiceCount || 0,
        };
        const totals = calculateCartTotals(
          items.map((item) => ({ ...item, imageUrl: '', maxStock: 99 }))
        );
        const order: Order = {
          id: makeShortId('ord'),
          orderNumber: makePassCode('NT-PED'),
          purchaseNumber: nextPurchaseNumber,
          userId: session.user.id,
          customerName: String(body.customerName || session.user.fullName),
          email: String(body.email || session.user.email).toLowerCase(),
          phone: String(body.phone || ''),
          city: String(body.city || body.shippingCity || 'Pasto, Nariño'),
          address: String(body.address || body.shippingAddress || ''),
          paymentMethod,
          items,
          subtotalCOP: totals.subtotalCOP,
          shippingCOP: totals.shippingCOP,
          totalCOP: totals.totalCOP,
          paymentStatus: 'Pendiente',
          status: 'Confirmado',
          createdAt: new Date().toISOString(),
          paymentReceiptUrl: normalizedReceiptUrl,
          paymentReceiptCloudUrl:
            typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
              ? body.paymentReceiptCloudUrl.trim()
              : normalizedReceiptUrl,
          paymentChannel: normalizePaymentChannel(body.paymentChannel) || undefined,
          receiptReference,
          receiptHash,
          receiptValidation: cachedMeta?.validation,
        };
        for (const item of items) {
          const prod = db.products.find((p) => p.id === item.productId);
          if (prod) {
            const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
            prod.stock = Math.max(0, (Number(prod.stock) || 0) - qty);
          }
        }
        db.orders.unshift(order);
        await saveState(env, db);
        return json({ order, products: db.products }, 201);
      }

      // Community posts & reviews
      if (path === '/api/posts' && method === 'POST') {
        if (!session.user) return fail('Inicia sesión para publicar.', 401);
        const title = String(body.title || '').trim();
        const rawBody = Array.isArray(body.body)
          ? body.body.map((p) => String(p).trim()).filter(Boolean)
          : String(body.body || '')
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean);
        const safeCategory = String(body.category || 'Crónica');
        const category: CommunityPost['category'] =
          safeCategory === 'Anuncio' ||
          safeCategory === 'Foro' ||
          safeCategory === 'Bitácora' ||
          safeCategory === 'Crónica'
            ? safeCategory
            : 'Crónica';
        const id = makeShortId('post');
        const slug = `${title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'publicacion'}-${id.slice(-4)}`;
        const plainExcerpt = rawBody.join(' ').slice(0, 180);
        const readMinutes = Math.max(1, Math.ceil(rawBody.join(' ').split(/\s+/).length / 180));
        const post: CommunityPost = {
          id,
          slug,
          title: title || 'Relato de la Tribu',
          category,
          author: String(body.authorName || session.user.fullName).trim(),
          dateLabel: formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10)),
          readTime: `${readMinutes} min lectura`,
          excerpt: plainExcerpt,
          body: rawBody.length > 0 ? rawBody : [plainExcerpt],
          imageUrl:
            typeof body.imageUrl === 'string' && isSafeMediaUrl(body.imageUrl)
              ? body.imageUrl
              : undefined,
          videoUrl:
            typeof body.videoUrl === 'string' && isSafeMediaUrl(body.videoUrl)
              ? body.videoUrl
              : undefined,
          audioUrl:
            typeof body.audioUrl === 'string' && isSafeMediaUrl(body.audioUrl)
              ? body.audioUrl
              : undefined,
          audioTitle:
            typeof body.audioTitle === 'string' ? body.audioTitle.trim().slice(0, 100) : undefined,
          comments: [],
        };
        db.posts.unshift(post);
        await saveState(env, db);
        return json({ post }, 201);
      }

      const postCommentMatch = path.match(/^\/api\/posts\/([^/]+)\/comments$/);
      if (postCommentMatch && method === 'POST') {
        if (!session.user) return fail('Inicia sesión para comentar.', 401);
        const postId = decodeURIComponent(postCommentMatch[1]);
        const post = db.posts.find((p) => p.id === postId);
        if (!post) return fail('Publicación no encontrada.', 404);
        const content = String(body.content || body.text || '').trim();
        if (!content) return fail('Escribe un comentario.', 400);
        const comment: PostComment = {
          id: makeShortId('cmt'),
          authorName: String(body.authorName || session.user.fullName).trim(),
          content,
          createdAt: new Date().toISOString(),
        };
        post.comments = [...(post.comments || []), comment];
        await saveState(env, db);
        return json({ comment, post }, 201);
      }

      if (path === '/api/reviews' && method === 'POST') {
        if (!session.user?.id) {
          return json(
            { message: 'Inicia sesión con tu cuenta registrada para dejar tu reseña.' },
            401
          );
        }
        const existing = db.reviews.find(
          (r) => r.authorUserId && r.authorUserId === session.user?.id
        );
        if (existing) {
          return json(
            {
              message:
                existing.rating <= 4
                  ? 'Tu cuenta ya tiene una reseña registrada. Puedes modificarla desde el botón «Modificar reseña».'
                  : 'Tu cuenta ya publicó una reseña. Solo se permite una reseña por cuenta registrada.',
              existingReviewId: existing.id,
            },
            409
          );
        }
        const comment = String(body.comment || '').trim();
        const expeditionName = String(body.expeditionName || 'Expedición Nariño Tribu').trim();
        if (comment.length < 10) {
          return json(
            {
              message: 'Completa tu reseña.',
              errors: { comment: 'Cuéntanos un poco más de tu experiencia (mín. 10 caracteres).' },
            },
            400
          );
        }
        if (expeditionName.length < 2) {
          return json(
            {
              message: 'Completa tu reseña.',
              errors: { expeditionName: 'Indica qué expedición realizaste.' },
            },
            400
          );
        }
        const review: UserReview = {
          id: makeShortId('rev'),
          authorName: session.user.fullName || 'Caminante',
          originCity: String(body.originCity || session.user.city || 'Pasto, Nariño').trim(),
          expeditionName,
          rating: Math.min(5, Math.max(1, Math.round(Number(body.rating) || 5))),
          comment,
          dateLabel: formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10)),
          featured: false,
          authorUserId: session.user.id,
        };
        db.reviews.unshift(review);
        await saveState(env, db);
        return json({ review }, 201);
      }

      const ownReviewMatch = path.match(/^\/api\/reviews\/([^/]+)$/);
      if (ownReviewMatch && (method === 'PATCH' || method === 'PUT')) {
        if (!session.user?.id) {
          return json(
            { message: 'Inicia sesión con tu cuenta registrada para modificar tu reseña.' },
            401
          );
        }
        const reviewId = decodeURIComponent(ownReviewMatch[1]);
        const existing = db.reviews.find((r) => r.id === reviewId);
        if (!existing) {
          return json({ message: 'Reseña no encontrada.' }, 404);
        }
        if (!existing.authorUserId || existing.authorUserId !== session.user.id) {
          return json({ message: 'Solo puedes modificar tu propia reseña.' }, 403);
        }
        if (existing.rating > 4) {
          return json(
            {
              message:
                'Solo puedes modificar tu reseña si su calificación actual es de 4 estrellas o menos.',
            },
            403
          );
        }
        const comment = String(body.comment ?? existing.comment).trim();
        const expeditionName = String(body.expeditionName ?? existing.expeditionName).trim();
        if (comment.length < 10) {
          return json(
            {
              message: 'Revisa los campos de tu reseña.',
              errors: { comment: 'Cuéntanos un poco más de tu experiencia (mín. 10 caracteres).' },
            },
            400
          );
        }
        if (expeditionName.length < 2) {
          return json(
            {
              message: 'Revisa los campos de tu reseña.',
              errors: { expeditionName: 'Indica qué expedición realizaste.' },
            },
            400
          );
        }
        existing.authorName = session.user.fullName || existing.authorName;
        existing.originCity = String(
          body.originCity ?? existing.originCity ?? session.user.city ?? 'Pasto, Nariño'
        ).trim();
        existing.expeditionName = expeditionName;
        existing.rating = Math.min(5, Math.max(1, Math.round(Number(body.rating ?? existing.rating) || 5)));
        existing.comment = comment;
        existing.dateLabel = formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10));
        existing.featured = false;
        await saveState(env, db);
        return json({ review: existing });
      }

      // Inquiries & support
      if (path === '/api/inquiries' && method === 'POST') {
        const threadToken = randomHex(16);
        const nowIso = new Date().toISOString();
        const inquiry: StoredInquiry = {
          id: makeShortId('inq'),
          clientToken: threadToken,
          source: body.source === 'soporte' ? 'soporte' : 'territorio',
          name: String(body.name || session.user?.fullName || 'Caminante'),
          email: String(body.email || session.user?.email || '').toLowerCase(),
          phone: typeof body.phone === 'string' ? body.phone : undefined,
          organization: typeof body.organization === 'string' ? body.organization : undefined,
          topic: String(body.topic || 'Consulta'),
          message: String(body.message || ''),
          resolved: false,
          createdAt: nowIso,
          lastMessageAt: nowIso,
          messages: [
            {
              id: makeShortId('msg'),
              sender: 'user',
              senderName: String(body.name || session.user?.fullName || 'Caminante'),
              text: String(body.message || ''),
              createdAt: nowIso,
            },
          ],
        };
        db.inquiries.unshift(inquiry);
        await saveState(env, db);
        return json({ inquiry: toPublicInquiry(inquiry), threadToken }, 201);
      }

      if (path === '/api/inquiries/mine' && method === 'GET') {
        if (!session.user) return json({ inquiry: null, threadToken: null });
        const mine = db.inquiries.find(
          (i) => i.source === 'soporte' && i.email.toLowerCase() === session.user!.email.toLowerCase()
        );
        return json({
          inquiry: mine ? toPublicInquiry(mine) : null,
          threadToken: mine?.clientToken || null,
        });
      }

      const inqThreadMatch = path.match(/^\/api\/inquiries\/([^/]+)\/(thread|messages)$/);
      if (inqThreadMatch) {
        const id = decodeURIComponent(inqThreadMatch[1]);
        const action = inqThreadMatch[2];
        const inq = db.inquiries.find((i) => i.id === id);
        if (!inq) return fail('Consulta no encontrada.', 404);
        const headerToken = request.headers.get('x-support-token') || '';
        const allowed =
          session.isAdmin ||
          (session.user && inq.email.toLowerCase() === session.user.email.toLowerCase()) ||
          Boolean(inq.clientToken && headerToken && constantTimeEqual(inq.clientToken, headerToken));
        if (!allowed) return fail('No autorizado.', 403);
        if (action === 'thread' && method === 'GET') {
          return json({ inquiry: toPublicInquiry(inq) });
        }
        if (action === 'messages' && method === 'POST') {
          const msg = {
            id: makeShortId('msg'),
            sender: 'user' as const,
            senderName: session.user?.fullName || inq.name,
            text: String(body.text || '').trim(),
            createdAt: new Date().toISOString(),
          };
          inq.messages = [...(inq.messages || []), msg];
          inq.lastMessageAt = msg.createdAt;
          inq.unreadByAdmin = true;
          await saveState(env, db);
          return json({ inquiry: toPublicInquiry(inq) }, 201);
        }
      }

      // Staff invitations for current user
      if (path === '/api/staff-invitations/mine' && method === 'GET') {
        if (!session.user) {
          return json({ invitations: [], isAlreadyStaff: false, adminRole: null });
        }
        const email = session.user.email.toLowerCase();
        const invitations = db.staffInvitations.filter(
          (i) => i.email.toLowerCase() === email && i.status === 'pending'
        );
        return json({
          invitations,
          isAlreadyStaff: session.isAdmin,
          adminRole: session.adminRole,
        });
      }

      const invRespondMatch = path.match(/^\/api\/staff-invitations\/([^/]+)\/respond$/);
      if (invRespondMatch && method === 'POST') {
        if (!session.user) return fail('Inicia sesión.', 401);
        const id = decodeURIComponent(invRespondMatch[1]);
        const decision = body.decision === 'accept' ? 'accept' : 'reject';
        const inv = db.staffInvitations.find((i) => i.id === id);
        if (!inv || inv.email.toLowerCase() !== session.user.email.toLowerCase()) {
          return fail('Invitación no encontrada.', 404);
        }
        inv.status = decision === 'accept' ? 'accepted' : 'rejected';
        inv.respondedAt = new Date().toISOString();
        let nextAcct = session.adminAccount;
        if (decision === 'accept') {
          const email = session.user.email.toLowerCase();
          const existing = db.adminAccounts.find((a) => a.email.toLowerCase() === email);
          if (existing) {
            existing.role = inv.role;
            existing.active = true;
            existing.linkedGuideId = inv.linkedGuideId ?? existing.linkedGuideId ?? null;
            nextAcct = existing;
          } else {
            const createdAcct: StoredAdminAccount = {
              email,
              fullName: inv.fullName || session.user.fullName,
              role: inv.role,
              active: true,
              linkedGuideId: inv.linkedGuideId ?? null,
              addedAt: new Date().toISOString(),
            };
            db.adminAccounts.push(createdAcct);
            nextAcct = createdAcct;
          }
          if (nextAcct) {
            session.user.role = 'admin';
            session.user.adminRole = nextAcct.role;
            db.revokedAdminEmails = (db.revokedAdminEmails || []).filter(
              (e) => e.toLowerCase() !== email
            );
          }
        }
        await saveState(env, db);
        const token = await signSessionToken(
          {
            uid: session.user.id,
            role: nextAcct ? 'admin' : 'member',
            exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
          },
          secret
        );
        return json(
          {
            invitation: inv,
            invitations: db.staffInvitations.filter(
              (i) => i.email.toLowerCase() === session.user!.email.toLowerCase() && i.status === 'pending'
            ),
            user: toPublicUser(session.user, nextAcct),
            sessionToken: token,
            ...(nextAcct
              ? { adminOverview: buildAdminOverview(db, nextAcct.role, session.user.email) }
              : {}),
          },
          200,
          { 'Set-Cookie': buildSessionCookie(token, request.url) }
        );
      }

      // Admin status
      if (path === '/api/admin/status' && method === 'GET') {
        return json({
          isAdmin: session.isAdmin,
          adminRole: session.adminRole,
          needsSetup: false,
          usesEnvPasscode: Boolean(env.ADMIN_PASSCODE),
          hasLocalPassword: false,
        });
      }

      // Protected admin routes below
      if (path.startsWith('/api/admin/')) {
        if (!session.isAdmin || !session.adminRole || !session.user) {
          return fail('Acceso restringido al equipo autorizado de Nariño Tribu.', 403);
        }
        const perms = getAdminPermissions(session.adminRole);
        const isLeader = session.adminRole === 'principal' || session.adminRole === 'sub_principal';
        const isPrincipal = session.adminRole === 'principal';

        if (path === '/api/admin/overview' && method === 'GET') {
          return json(buildAdminOverview(db, session.adminRole, session.user.email));
        }

        if (path === '/api/admin/accounting-ledger' && method === 'GET') {
          if (!perms.canViewPayments) return fail('Sin permiso para consultar contabilidad.', 403);
          return json({
            ok: true,
            accountingLedger: db.accountingLedger || [],
            billingCounters: db.billingCounters || { purchaseCount: 0, invoiceCount: 0 },
            lastRetentionCleanupAt: db.lastRetentionCleanupAt || null,
          });
        }

        if (path === '/api/admin/storage/cleanup' && method === 'POST') {
          if (!isLeader) return fail('Solo administradores principales.', 403);
          const summary = await runStorageRetentionCleanup(env, db);
          return json({
            ok: true,
            summary,
            accountingLedgerCount: (db.accountingLedger || []).length,
            billingCounters: db.billingCounters,
          });
        }

        if (path === '/api/admin/analytics' && method === 'GET') {
          return json({
            analyticsBuckets: db.analyticsBuckets || [],
            reservations: db.reservations,
            orders: db.orders,
            expeditions: db.expeditions,
            posts: db.posts,
          });
        }

        if (path === '/api/admin/users/mark-seen' && method === 'POST') {
          db.lastSeenNewUsersAt = new Date().toISOString();
          await saveState(env, db);
          return json({ lastSeenNewUsersAt: db.lastSeenNewUsersAt, newRegistrationsCount: 0 });
        }

        const consentVerDelMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/consent-versions\/([^/]+)$/);
        if (consentVerDelMatch && method === 'DELETE') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const userId = decodeURIComponent(consentVerDelMatch[1]);
          const versionId = decodeURIComponent(consentVerDelMatch[2]);
          const u = db.users.find((x) => x.id === userId);
          if (!u) return fail('Usuario no encontrado.', 404);
          const versions = u.consentVersions || [];
          const targetVer = versions.find((v) => v.id === versionId);
          if (!targetVer) return fail('Versión de consentimiento no encontrada.', 404);
          u.consentVersions = versions
            .filter((v) => v.id !== versionId)
            .map((v, idx) => ({ ...v, version: idx + 1 }));
          await saveState(env, db);
          return json({
            user: toPublicUser(u, findActiveAdmin(db, u.email)),
            users: db.users.map((x) => toPublicUser(x, findActiveAdmin(db, x.email))),
            deletedVersionId: versionId,
            deletedVersionNumber: targetVer.version,
          });
        }

        // Media upload
        if ((path === '/api/admin/upload' || path === '/api/admin/guides/upload-photo') && method === 'POST') {
          const uploaded = await storeUploadedMedia(env, body, {
            imagesOnly: path === '/api/admin/guides/upload-photo',
          });
          if (!uploaded.ok) return fail(uploaded.message, uploaded.status);
          db.mediaLibrary.unshift(uploaded.asset);
          await saveState(env, db);
          return json({ asset: uploaded.asset, mediaLibrary: db.mediaLibrary }, 201);
        }

        const mediaDelMatch = path.match(/^\/api\/admin\/media\/([^/]+)$/);
        if (mediaDelMatch && method === 'DELETE') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const id = decodeURIComponent(mediaDelMatch[1]);
          const idx = db.mediaLibrary.findIndex((m) => m.id === id);
          if (idx >= 0) {
            const [removed] = db.mediaLibrary.splice(idx, 1);
            await deleteStoredMedia(env, removed.url);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'media', removed.id);
          } else {
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'media', id);
          }
          if (Array.isArray(db.siteConfig.audioTracks)) {
            const nextTracks = db.siteConfig.audioTracks.filter((t) => t?.id !== id);
            if (nextTracks.length !== db.siteConfig.audioTracks.length) {
              db.siteConfig.audioTracks = nextTracks;
              db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), siteConfig: Date.now() };
            }
          }
          await saveState(env, db);
          return json({ mediaLibrary: db.mediaLibrary, deletedRecordIds: db.deletedRecordIds });
        }

        // Staff accounts
        if (path === '/api/admin/admins' && method === 'POST') {
          if (!isPrincipal) return fail('Solo el Administrador Principal puede agregar cargos.', 403);
          const email = String(body.email || '').trim().toLowerCase();
          if (!email) return fail('Correo inválido.', 400);
          const acct: StoredAdminAccount = {
            email,
            fullName: String(body.fullName || email.split('@')[0]).trim(),
            role: (body.role as AdminRole) || 'editor',
            active: body.active !== false,
            linkedGuideId: typeof body.linkedGuideId === 'string' ? body.linkedGuideId : null,
            addedAt: new Date().toISOString(),
          };
          const idx = db.adminAccounts.findIndex((a) => a.email.toLowerCase() === email);
          if (idx >= 0) db.adminAccounts[idx] = { ...db.adminAccounts[idx], ...acct };
          else db.adminAccounts.push(acct);
          db.revokedAdminEmails = (db.revokedAdminEmails || []).filter(
            (e) => e.toLowerCase() !== email
          );
          db.adminEmails = db.adminAccounts.filter((a) => a.active).map((a) => a.email);
          await saveState(env, db);
          return json({
            adminEmails: db.adminEmails,
            adminAccounts: db.adminAccounts.map(toPublicAdminAccount),
          });
        }

        const adminEmailMatch = path.match(/^\/api\/admin\/admins\/([^/]+)$/);
        if (adminEmailMatch && (method === 'PATCH' || method === 'DELETE')) {
          if (!isPrincipal) return fail('Solo el Administrador Principal puede modificar cargos.', 403);
          const targetEmail = decodeURIComponent(adminEmailMatch[1]).toLowerCase();
          if (targetEmail === PRIMARY_ADMIN_EMAIL && method === 'DELETE') {
            return fail('La cuenta fundadora está protegida.', 400);
          }
          if (method === 'DELETE') {
            db.adminAccounts = db.adminAccounts.filter((a) => a.email.toLowerCase() !== targetEmail);
            db.revokedAdminEmails = Array.from(
              new Set([...(db.revokedAdminEmails || []).map((e) => e.toLowerCase()), targetEmail])
            );
          } else {
            const acct = db.adminAccounts.find((a) => a.email.toLowerCase() === targetEmail);
            if (!acct) return fail('Cuenta no encontrada.', 404);
            if (typeof body.fullName === 'string') acct.fullName = body.fullName.trim();
            if (typeof body.role === 'string' && targetEmail !== PRIMARY_ADMIN_EMAIL) {
              acct.role = body.role as AdminRole;
            }
            if (typeof body.active === 'boolean' && targetEmail !== PRIMARY_ADMIN_EMAIL) {
              acct.active = body.active;
            }
            if (body.linkedGuideId !== undefined) {
              acct.linkedGuideId =
                typeof body.linkedGuideId === 'string' ? body.linkedGuideId : null;
            }
          }
          db.adminEmails = db.adminAccounts.filter((a) => a.active).map((a) => a.email);
          await saveState(env, db);
          return json({
            adminEmails: db.adminEmails,
            adminAccounts: db.adminAccounts.map(toPublicAdminAccount),
          });
        }

        // Staff invitations
        if (path === '/api/admin/staff-invitations' && method === 'POST') {
          if (!isPrincipal) return fail('Solo el Administrador Principal puede invitar.', 403);
          const email = String(body.email || '').trim().toLowerCase();
          const inv: StaffInvitation = {
            id: makeShortId('inv'),
            email,
            fullName: String(body.fullName || email.split('@')[0]).trim(),
            role: (body.role as StaffInvitationRole) || 'editor',
            linkedGuideId: typeof body.linkedGuideId === 'string' ? body.linkedGuideId : null,
            message: typeof body.message === 'string' ? body.message.trim() : undefined,
            invitedBy: session.user.email,
            invitedByName: session.user.fullName,
            status: 'pending',
            createdAt: new Date().toISOString(),
          };
          db.staffInvitations.unshift(inv);
          await saveState(env, db);
          return json({ invitation: inv, staffInvitations: db.staffInvitations }, 201);
        }

        const invDelMatch = path.match(/^\/api\/admin\/staff-invitations\/([^/]+)$/);
        if (invDelMatch && method === 'DELETE') {
          if (!isPrincipal) return fail('Solo el Administrador Principal.', 403);
          const id = decodeURIComponent(invDelMatch[1]);
          db.staffInvitations = db.staffInvitations.filter((i) => i.id !== id);
          await saveState(env, db);
          return json({ staffInvitations: db.staffInvitations });
        }

        // Blocked documents
        if (path === '/api/admin/blocked-documents' && method === 'POST') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const docId = String(body.documentId || '').trim();
          const norm = normalizeBlockedDocumentId(docId);
          if (!norm) return fail('Número de documento inválido.', 400);
          const entry: BlockedDocumentEntry = {
            documentIdNormalized: norm,
            documentIdDisplay: docId,
            fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
            email: typeof body.email === 'string' ? body.email : undefined,
            reason: typeof body.reason === 'string' ? body.reason : undefined,
            blockedAt: new Date().toISOString(),
            blockedByEmail: session.user.email,
          };
          db.blockedDocuments = [
            entry,
            ...db.blockedDocuments.filter((b) => b.documentIdNormalized !== norm),
          ];
          const blockNowIso = new Date().toISOString();
          for (const u of db.users) {
            if (normalizeBlockedDocumentId(u.documentId || '') === norm) {
              u.blocked = true;
              u.disabled = true;
              u.disabledAt = blockNowIso;
            }
          }
          await saveState(env, db);
          return json({ blockedDocument: entry, blockedDocuments: db.blockedDocuments }, 201);
        }

        const blkDelMatch = path.match(/^\/api\/admin\/blocked-documents\/([^/]+)$/);
        if (blkDelMatch && method === 'DELETE') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const norm = normalizeBlockedDocumentId(decodeURIComponent(blkDelMatch[1]));
          db.blockedDocuments = db.blockedDocuments.filter(
            (b) => b.documentIdNormalized !== norm
          );
          for (const u of db.users) {
            if (normalizeBlockedDocumentId(u.documentId || '') === norm) {
              u.blocked = false;
              u.disabled = false;
              u.disabledAt = undefined;
              u.lastActiveAt = new Date().toISOString();
            }
          }
          await saveState(env, db);
          return json({ blockedDocuments: db.blockedDocuments });
        }

        // Site config & store header
        if (path === '/api/admin/site-config' && method === 'PUT') {
          if (!isLeader && !perms.canEditBrand) return fail('Sin permisos.', 403);
          const patch = { ...body } as Partial<SiteConfig>;
          if (patch.about?.rntCertificateImageUrl !== undefined) {
            const sanitizedRnt = sanitizeAboutRntCertificateUrl(patch.about.rntCertificateImageUrl);
            if (!sanitizedRnt.ok) {
              return fail('URL del certificado RNT no permitida.', 400);
            }
            patch.about = {
              ...db.siteConfig.about,
              ...patch.about,
              rntCertificateImageUrl: sanitizedRnt.value,
            };
          }
          db.siteConfig = { ...db.siteConfig, ...patch };
          db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), siteConfig: Date.now() };
          await saveState(env, db);
          return json({ siteConfig: db.siteConfig });
        }

        if (path === '/api/admin/store-header' && method === 'PUT') {
          const patch = sanitizeStoreHeaderPatch(body);
          db.siteConfig = { ...db.siteConfig, ...patch };
          db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), siteConfig: Date.now() };
          await saveState(env, db);
          return json({ siteConfig: db.siteConfig });
        }

        // Expeditions CRUD
        if (path === '/api/admin/expeditions' && method === 'POST') {
          const exp = {
            ...(body as Partial<Expedition>),
            id: String(body.id || makeShortId('exp')),
          } as Expedition;
          syncExpeditionSummaryFromDepartures(exp);
          db.expeditions.unshift(exp);
          db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), expeditions: Date.now() };
          await saveState(env, db);
          return json({ expedition: exp, expeditions: db.expeditions }, 201);
        }

        const expMatch = path.match(/^\/api\/admin\/expeditions\/([^/]+)$/);
        if (expMatch) {
          const id = decodeURIComponent(expMatch[1]);
          if (method === 'PUT' || method === 'PATCH') {
            const idx = db.expeditions.findIndex((e) => e.id === id);
            if (idx < 0) return fail('Expedición no encontrada.', 404);
            const updated = { ...db.expeditions[idx], ...(body as Partial<Expedition>), id };
            syncExpeditionSummaryFromDepartures(updated);
            db.expeditions[idx] = updated;
            db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), expeditions: Date.now() };
            await saveState(env, db);
            return json({ expedition: updated, expeditions: db.expeditions });
          }
          if (method === 'DELETE') {
            db.expeditions = db.expeditions.filter((e) => e.id !== id);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'expeditions', id);
            db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), expeditions: Date.now() };
            await saveState(env, db);
            return json({ expeditions: db.expeditions });
          }
        }

        // Guides CRUD
        if (path === '/api/admin/guides' && method === 'POST') {
          const guide = {
            ...(body as Partial<Guide>),
            id: String(body.id || makeShortId('guide')),
            disabledPrivateRoutes: normalizeDisabledPrivateRoutes(body.disabledPrivateRoutes),
          } as Guide;
          db.guides.push(guide);
          db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), guides: Date.now() };
          await saveState(env, db);
          return json({ guide, guides: db.guides, linkedGuideId: guide.id }, 201);
        }

        const guideMatch = path.match(/^\/api\/admin\/guides\/([^/]+)$/);
        if (guideMatch) {
          const id = decodeURIComponent(guideMatch[1]);
          if (method === 'PUT' || method === 'PATCH') {
            const idx = db.guides.findIndex((g) => g.id === id);
            if (idx < 0) return fail('Líder no encontrado.', 404);
            const updated: Guide = {
              ...db.guides[idx],
              ...(body as Partial<Guide>),
              id,
              ...(body.disabledPrivateRoutes !== undefined
                ? { disabledPrivateRoutes: normalizeDisabledPrivateRoutes(body.disabledPrivateRoutes) }
                : {}),
            };
            db.guides[idx] = updated;
            db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), guides: Date.now() };
            await saveState(env, db);
            return json({ guide: updated, guides: db.guides, expeditions: db.expeditions });
          }
          if (method === 'DELETE') {
            db.guides = db.guides.filter((g) => g.id !== id);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'guides', id);
            await saveState(env, db);
            return json({ guides: db.guides });
          }
        }

        // Products CRUD
        if (path === '/api/admin/products' && method === 'POST') {
          const prod = {
            ...(body as Partial<Product>),
            id: String(body.id || makeShortId('prod')),
          } as Product;
          if (typeof body.variants === 'string') {
            prod.variants = body.variants
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean);
          }
          db.products.unshift(prod);
          db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), products: Date.now() };
          await saveState(env, db);
          return json({ product: prod, products: db.products }, 201);
        }

        const prodMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
        if (prodMatch) {
          const id = decodeURIComponent(prodMatch[1]);
          if (method === 'PUT' || method === 'PATCH') {
            const idx = db.products.findIndex((p) => p.id === id);
            if (idx < 0) return fail('Producto no encontrado.', 404);
            const updated = { ...db.products[idx], ...(body as Partial<Product>), id };
            if (typeof body.variants === 'string') {
              updated.variants = body.variants
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean);
            }
            db.products[idx] = updated;
            db.contentUpdatedAt = { ...(db.contentUpdatedAt || {}), products: Date.now() };
            await saveState(env, db);
            return json({ product: updated, products: db.products });
          }
          if (method === 'DELETE') {
            db.products = db.products.filter((p) => p.id !== id);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'products', id);
            await saveState(env, db);
            return json({ products: db.products });
          }
        }

        // Posts CRUD
        const postAdminMatch = path.match(/^\/api\/admin\/posts\/([^/]+)$/);
        if (postAdminMatch) {
          const id = decodeURIComponent(postAdminMatch[1]);
          if (method === 'PUT' || method === 'PATCH') {
            if (!isLeader && !perms.canEditCommunity && !isPinOnlyPostUpdate(body)) {
              return fail('Sin permisos.', 403);
            }
            const idx = db.posts.findIndex((p) => p.id === id);
            if (idx < 0) return fail('Publicación no encontrada.', 404);
            const rawBodyUpdate = body.bodyText ?? body.body;
            const normalizedBody: string[] | undefined = Array.isArray(rawBodyUpdate)
              ? rawBodyUpdate.map((p) => String(p).trim()).filter(Boolean)
              : typeof rawBodyUpdate === 'string'
              ? rawBodyUpdate
                  .split(/\n{2,}/)
                  .map((p) => p.trim())
                  .filter(Boolean)
              : undefined;
            const updated: CommunityPost = {
              ...db.posts[idx],
              ...(body as Partial<CommunityPost>),
              body: normalizedBody ?? db.posts[idx].body,
              id,
            };
            db.posts[idx] = updated;
            await saveState(env, db);
            return json({ post: updated, posts: db.posts });
          }
          if (method === 'DELETE') {
            db.posts = db.posts.filter((p) => p.id !== id);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'posts', id);
            await saveState(env, db);
            return json({ posts: db.posts });
          }
        }

        const postCmtDelMatch = path.match(/^\/api\/admin\/posts\/([^/]+)\/comments\/([^/]+)$/);
        if (postCmtDelMatch && method === 'DELETE') {
          const postId = decodeURIComponent(postCmtDelMatch[1]);
          const commentId = decodeURIComponent(postCmtDelMatch[2]);
          const post = db.posts.find((p) => p.id === postId);
          if (!post) return fail('Publicación no encontrada.', 404);
          post.comments = (post.comments || []).filter((c) => c.id !== commentId);
          await saveState(env, db);
          return json({ post, posts: db.posts });
        }

        // Reservations check-in & management
        if (path === '/api/admin/reservations/check-in' && method === 'POST') {
          const rawInput = String(body.rawCode || '');
          const expectedExpeditionId =
            typeof body.expeditionId === 'string' ? body.expeditionId : undefined;
          const result = evaluateReservationQrCheckIn({
            rawInput,
            reservations: db.reservations,
            expectedExpeditionId,
            staffEmail: session.user.email,
            staffName: session.user.fullName,
          });
          if (result.outcome === 'checked_in' && result.reservation && result.checkInPatch) {
            const idx = db.reservations.findIndex((r) => r.id === result.reservation!.id);
            if (idx >= 0) {
              db.reservations[idx] = { ...db.reservations[idx], ...result.checkInPatch };
              result.reservation = db.reservations[idx];
            }
            await saveState(env, db);
          }
          return json(result);
        }

        const resAdminMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)$/);
        if (resAdminMatch) {
          const id = decodeURIComponent(resAdminMatch[1]);
          const idx = db.reservations.findIndex((r) => r.id === id);
          if (idx < 0) return fail('Reserva no encontrada.', 404);
          if (method === 'PATCH') {
            const r = db.reservations[idx];
            const prevStatus = r.status;
            const prevPaymentStatus = r.paymentStatus;
            const updated: Reservation = {
              ...r,
              ...(body as Partial<Reservation>),
            };
            db.reservations[idx] = updated;
            const nowIso = new Date().toISOString();
            const verifyByEmail = session.user.email;
            let quickVerifiedEntry: ReservationPaymentEntry | undefined;
            if (
              prevPaymentStatus !== 'Verificado' &&
              updated.paymentStatus === 'Verificado' &&
              updated.status !== 'Cancelada'
            ) {
              const currentSummary = computeReservationPaymentSummary(updated);
              const invoiceNum = assignSequentialInvoiceToReservation(db, updated, nowIso);
              const hadPendingEntries =
                Array.isArray(updated.paymentEntries) &&
                updated.paymentEntries.some((entry) => entry.verificationStatus === 'Pendiente');
              if (hadPendingEntries && Array.isArray(updated.paymentEntries)) {
                updated.paymentEntries = updated.paymentEntries.map((entry) =>
                  entry.verificationStatus === 'Pendiente'
                    ? {
                        ...entry,
                        verificationStatus: 'Verificado',
                        verifiedAt: nowIso,
                        verifiedByEmail: verifyByEmail,
                        invoiceNumber: invoiceNum,
                      }
                    : entry
                );
                const afterVerify = computeReservationPaymentSummary(updated);
                updated.paidAmountCOP = afterVerify.verifiedPaidAmountCOP;
                updated.balanceDueCOP = afterVerify.remainingBalanceCOP;
                if (afterVerify.remainingBalanceCOP === 0) {
                  updated.lastPaymentKind = 'pago_completo';
                }
                quickVerifiedEntry = updated.paymentEntries[0];
              } else if (currentSummary.remainingBalanceCOP > 0 || !updated.paymentEntries?.length) {
                const payDelta = Math.max(0, updated.totalCOP - currentSummary.paidAmountCOP);
                quickVerifiedEntry = {
                  id: makeShortId('pay'),
                  amountCOP: payDelta > 0 ? payDelta : updated.totalCOP,
                  sentAt: updated.paymentReceiptUploadedAt || updated.createdAt || nowIso,
                  kind: 'pago_completo',
                  reference: updated.receiptReference || updated.paymentReference,
                  note: 'Pago completo verificado desde administración',
                  recordedAt: nowIso,
                  recordedByEmail: verifyByEmail,
                  invoiceNumber: invoiceNum,
                  paymentOrder: currentSummary.nextPaymentOrder,
                  source: 'admin',
                  verificationStatus: 'Verificado',
                  verifiedAt: nowIso,
                  verifiedByEmail: verifyByEmail,
                };
                updated.paymentEntries = [quickVerifiedEntry, ...(updated.paymentEntries || [])];
                updated.paidAmountCOP = updated.totalCOP;
                updated.lastPaymentKind = 'pago_completo';
                updated.balanceDueCOP = 0;
              } else {
                updated.balanceDueCOP = 0;
              }
              updated.paymentVerifiedAt = updated.paymentVerifiedAt || nowIso;
              db.accountingLedger = upsertAccountingLedgerEntry(
                db.accountingLedger || [],
                buildLedgerEntryFromReservation(updated, nowIso)
              );
            }

            let emailNotification: ReservationEmailRecord | undefined;
            if (
              prevPaymentStatus !== 'Verificado' &&
              updated.paymentStatus === 'Verificado' &&
              updated.status !== 'Cancelada'
            ) {
              emailNotification = await sendReservationEmailNotification({
                env,
                db,
                reservation: updated,
                latestEntry: quickVerifiedEntry || updated.paymentEntries?.[0],
                type: 'payment_verified',
              });
            } else if (
              prevStatus !== 'Cancelada' &&
              updated.status === 'Cancelada' &&
              updated.cancellationReason
            ) {
              emailNotification = await sendReservationEmailNotification({
                env,
                db,
                reservation: updated,
                type: 'payment_not_found_cancelled',
                reason: updated.cancellationReason,
              });
            }
            await saveState(env, db);
            return json({
              reservation: updated,
              reservations: db.reservations,
              expeditions: db.expeditions,
              ...(emailNotification ? { emailNotification } : {}),
            });
          }
          if (method === 'DELETE') {
            if (!isLeader) return fail('Solo administradores.', 403);
            db.reservations.splice(idx, 1);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'reservations', id);
            await saveState(env, db);
            return json({
              deletedId: id,
              reservations: db.reservations,
              expeditions: db.expeditions,
              deletedRecordIds: db.deletedRecordIds,
            });
          }
        }

        const resDelReceiptMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/receipt$/);
        if (resDelReceiptMatch && method === 'DELETE') {
          const id = decodeURIComponent(resDelReceiptMatch[1]);
          const r = db.reservations.find((x) => x.id === id);
          if (!r) return fail('Reserva no encontrada.', 404);
          await deleteStoredMedia(env, r.paymentReceiptUrl);
          r.paymentReceiptUrl = undefined;
          r.paymentReceiptCloudUrl = undefined;
          await saveState(env, db);
          return json({ reservation: r, reservations: db.reservations });
        }

        const resAddAdminPayMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/payments$/);
        if (resAddAdminPayMatch && method === 'POST') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const id = decodeURIComponent(resAddAdminPayMatch[1]);
          const target = db.reservations.find((r) => r.id === id);
          if (!target) return fail('Reserva no encontrada.', 404);
          const amountCOP = Math.max(0, Math.round(Number(body.amountCOP) || 0));
          if (amountCOP <= 0 && body.kind !== 'no_existe_cancelacion') {
            return fail('Ingresa un valor de pago mayor a $0 COP.', 400);
          }
          const prevSummary = computeReservationPaymentSummary(target);
          const nowIso = new Date().toISOString();
          const kind = (body.kind as PaymentEntryKind) || 'abono';
          const invoiceNum =
            kind !== 'no_existe_cancelacion'
              ? assignSequentialInvoiceToReservation(db, target, nowIso)
              : undefined;
          const entry: ReservationPaymentEntry = {
            id: makeShortId('pay'),
            amountCOP,
            sentAt: String(body.sentAt || nowIso),
            kind,
            paymentOrder: prevSummary.nextPaymentOrder,
            reference: typeof body.reference === 'string' ? body.reference : undefined,
            note: typeof body.note === 'string' ? body.note : undefined,
            recordedAt: nowIso,
            recordedByEmail: session.user.email,
            ...(invoiceNum ? { invoiceNumber: invoiceNum } : {}),
            source: 'admin',
            verificationStatus: 'Verificado',
            verifiedAt: nowIso,
            verifiedByEmail: session.user.email,
          };
          const nextEntries = [entry, ...(target.paymentEntries || [])];
          target.paymentEntries = nextEntries;
          const totalPaid = nextEntries
            .filter((e) => e.verificationStatus !== 'Rechazado' && e.kind !== 'no_existe_cancelacion')
            .reduce((acc, e) => acc + (Number(e.amountCOP) || 0), 0);
          target.paidAmountCOP = totalPaid;
          target.balanceDueCOP = Math.max(0, target.totalCOP - totalPaid);
          target.lastPaymentKind = entry.kind;
          if (entry.kind === 'no_existe_cancelacion') {
            target.status = 'Cancelada';
          } else if (totalPaid >= target.totalCOP) {
            target.paymentStatus = 'Verificado';
            target.status = 'Pagada';
            target.paymentVerifiedAt = target.paymentVerifiedAt || nowIso;
          }
          if (entry.kind !== 'no_existe_cancelacion') {
            db.accountingLedger = upsertAccountingLedgerEntry(
              db.accountingLedger || [],
              buildLedgerEntryFromReservation(target, nowIso)
            );
          }
          const emailNotification = await sendReservationEmailNotification({
            env,
            db,
            reservation: target,
            latestEntry: entry,
            type:
              entry.kind === 'no_existe_cancelacion'
                ? 'payment_not_found_cancelled'
                : 'payment_verified',
            reason: entry.kind === 'no_existe_cancelacion' ? entry.note : undefined,
          });
          await saveState(env, db);
          return json({
            reservation: target,
            paymentEntry: entry,
            reservations: db.reservations,
            expeditions: db.expeditions,
            emailNotification,
          });
        }

        const resAdminPayEntryMatch = path.match(
          /^\/api\/admin\/reservations\/([^/]+)\/payments\/([^/]+)$/
        );
        if (resAdminPayEntryMatch && method === 'PATCH') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const id = decodeURIComponent(resAdminPayEntryMatch[1]);
          const entryId = decodeURIComponent(resAdminPayEntryMatch[2]);
          const target = db.reservations.find((r) => r.id === id);
          if (!target) return fail('Reserva no encontrada.', 404);
          const action = body.action === 'reject' ? 'reject' : 'verify';
          const adminEmail = session.user.email;
          const nowIso = new Date().toISOString();
          const sharedInvoiceNumber =
            action === 'verify'
              ? assignSequentialInvoiceToReservation(db, target, nowIso)
              : target.invoiceNumber;
          let updatedEntry: ReservationPaymentEntry | undefined;
          const nextEntries = (target.paymentEntries || []).map((e) => {
            if (e.id !== entryId) return e;
            updatedEntry = {
              ...e,
              verificationStatus: action === 'verify' ? 'Verificado' : 'Rechazado',
              verifiedAt: nowIso,
              verifiedByEmail: adminEmail,
              ...(sharedInvoiceNumber && action === 'verify'
                ? { invoiceNumber: sharedInvoiceNumber }
                : {}),
              ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim() } : {}),
            };
            return updatedEntry;
          });
          if (!updatedEntry) return fail('Pago no encontrado.', 404);
          target.paymentEntries = nextEntries;
          const verifiedPaid = nextEntries
            .filter((e) => e.verificationStatus === 'Verificado' && e.kind !== 'no_existe_cancelacion')
            .reduce((acc, e) => acc + (Number(e.amountCOP) || 0), 0);
          target.paidAmountCOP = verifiedPaid;
          target.balanceDueCOP = Math.max(0, target.totalCOP - verifiedPaid);
          if (verifiedPaid >= target.totalCOP) {
            target.paymentStatus = 'Verificado';
            target.status = 'Pagada';
            target.lastPaymentKind = 'pago_completo';
            target.paymentVerifiedAt = target.paymentVerifiedAt || nowIso;
          }
          if (action === 'verify') {
            db.accountingLedger = upsertAccountingLedgerEntry(
              db.accountingLedger || [],
              buildLedgerEntryFromReservation(target, nowIso)
            );
          }
          let emailNotification: ReservationEmailRecord | undefined;
          if (action === 'verify') {
            emailNotification = await sendReservationEmailNotification({
              env,
              db,
              reservation: target,
              latestEntry: updatedEntry,
              type: 'payment_verified',
            });
          }
          await saveState(env, db);
          return json({
            reservation: target,
            paymentEntry: updatedEntry,
            reservations: db.reservations,
            expeditions: db.expeditions,
            ...(emailNotification ? { emailNotification } : {}),
          });
        }

        const resAdminReminderMatch = path.match(
          /^\/api\/admin\/reservations\/([^/]+)\/abono-reminder$/
        );
        if (resAdminReminderMatch && method === 'POST') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const id = decodeURIComponent(resAdminReminderMatch[1]);
          const target = db.reservations.find((r) => r.id === id);
          if (!target) return fail('Reserva no encontrada.', 404);
          const emailNotification = await sendReservationEmailNotification({
            env,
            db,
            reservation: target,
            type: 'abono_8day_reminder',
          });
          await saveState(env, db);
          return json({
            reservation: target,
            reservations: db.reservations,
            emailNotification,
          });
        }

        // Orders admin
        const ordAdminMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
        if (ordAdminMatch) {
          const id = decodeURIComponent(ordAdminMatch[1]);
          const idx = db.orders.findIndex((o) => o.id === id);
          if (idx < 0) return fail('Pedido no encontrado.', 404);
          if (method === 'PATCH') {
            const updated: Order = { ...db.orders[idx], ...(body as Partial<Order>) };
            if (
              updated.status !== 'Cancelado' &&
              (updated.paymentStatus === 'Verificado' ||
                updated.status === 'Pagado' ||
                updated.status === 'Enviado')
            ) {
              if (!updated.invoiceSequence) {
                const nextInvSeq = getNextSequentialNumber(db.billingCounters?.invoiceCount, [
                  ...db.reservations.map((item) => item.invoiceSequence),
                  ...db.orders.map((item) => item.invoiceSequence),
                  ...(db.accountingLedger || []).map((item) => item.invoiceSequence),
                ]);
                updated.invoiceSequence = nextInvSeq;
                db.billingCounters = {
                  purchaseCount: db.billingCounters?.purchaseCount || 0,
                  invoiceCount: nextInvSeq,
                };
              }
              const nowOrderIso = new Date().toISOString();
              updated.invoiceNumber =
                updated.invoiceNumber || buildInvoiceNumber(updated.orderNumber);
              updated.invoiceIssuedAt = updated.invoiceIssuedAt || nowOrderIso;
              if (updated.paymentStatus === 'Verificado') {
                updated.paymentVerifiedAt = updated.paymentVerifiedAt || nowOrderIso;
              }
              db.accountingLedger = upsertAccountingLedgerEntry(
                db.accountingLedger || [],
                buildLedgerEntryFromOrder(updated, nowOrderIso)
              );
            }
            db.orders[idx] = updated;
            await saveState(env, db);
            return json({
              order: updated,
              orders: db.orders,
              products: db.products,
            });
          }
          if (method === 'DELETE') {
            db.orders.splice(idx, 1);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'orders', id);
            await saveState(env, db);
            return json({
              deletedId: id,
              orders: db.orders,
              products: db.products,
              deletedRecordIds: db.deletedRecordIds,
            });
          }
        }

        // Inquiries admin
        const inqAdminMatch = path.match(/^\/api\/admin\/inquiries\/([^/]+)$/);
        if (inqAdminMatch) {
          const id = decodeURIComponent(inqAdminMatch[1]);
          const idx = db.inquiries.findIndex((i) => i.id === id);
          if (idx < 0) return fail('Consulta no encontrada.', 404);
          if (method === 'PATCH') {
            db.inquiries[idx] = { ...db.inquiries[idx], ...(body as Partial<StoredInquiry>) };
            await saveState(env, db);
            return json({
              inquiry: toPublicInquiry(db.inquiries[idx]),
              inquiries: db.inquiries.map(toPublicInquiry),
            });
          }
          if (method === 'DELETE') {
            db.inquiries.splice(idx, 1);
            db.deletedRecordIds = addDeletedRecordId(db.deletedRecordIds, 'inquiries', id);
            await saveState(env, db);
            return json({ deletedId: id, inquiries: db.inquiries.map(toPublicInquiry) });
          }
        }

        const inqReplyMatch = path.match(/^\/api\/admin\/inquiries\/([^/]+)\/reply$/);
        if (inqReplyMatch && method === 'POST') {
          const id = decodeURIComponent(inqReplyMatch[1]);
          const inq = db.inquiries.find((i) => i.id === id);
          if (!inq) return fail('Consulta no encontrada.', 404);
          const msg = {
            id: makeShortId('msg'),
            sender: 'admin' as const,
            senderName: session.user.fullName || 'Equipo Nariño Tribu',
            text: String(body.text || '').trim(),
            createdAt: new Date().toISOString(),
          };
          inq.messages = [...(inq.messages || []), msg];
          inq.lastMessageAt = msg.createdAt;
          inq.unreadByAdmin = false;
          await saveState(env, db);
          return json({
            inquiry: toPublicInquiry(inq),
            inquiries: db.inquiries.map(toPublicInquiry),
          });
        }

        // Reviews admin
        const revAdminMatch = path.match(/^\/api\/admin\/reviews\/([^/]+)$/);
        if (revAdminMatch) {
          const id = decodeURIComponent(revAdminMatch[1]);
          if (method === 'PATCH') {
            const rev = db.reviews.find((r) => r.id === id);
            if (rev && typeof body.featured === 'boolean') rev.featured = body.featured;
            await saveState(env, db);
            return json({ reviews: db.reviews });
          }
          if (method === 'DELETE') {
            db.reviews = db.reviews.filter((r) => r.id !== id);
            await saveState(env, db);
            return json({ reviews: db.reviews });
          }
        }

        // WhatsApp campaign tracking
        const waMatch = path.match(/^\/api\/admin\/events\/([^/]+)\/whatsapp-campaign(\/(send|reset))?$/);
        if (waMatch) {
          const eventId = decodeURIComponent(waMatch[1]);
          const sub = waMatch[3];
          const map = db.eventWhatsappDispatches || {};
          const current: EventWhatsappDispatch = map[eventId] || {
            eventId,
            messageText: '',
            sentRecipients: [],
            updatedAt: new Date().toISOString(),
          };
          if (sub === 'reset' && method === 'POST') {
            current.sentRecipients = [];
            if (typeof body.messageText === 'string') current.messageText = body.messageText;
            current.updatedAt = new Date().toISOString();
            map[eventId] = current;
            db.eventWhatsappDispatches = map;
            await saveState(env, db);
            return json({ dispatch: current, eventWhatsappDispatches: map });
          }
          if (sub === 'send' && method === 'POST') {
            const incoming = Array.isArray(body.recipients)
              ? (body.recipients as Array<{
                  phoneDigits: string;
                  phoneDisplay?: string;
                  travelerName?: string;
                  documentId?: string;
                }>)
              : [];
            const nextMessageText =
              typeof body.messageText === 'string' ? body.messageText : current.messageText;
            const merged = mergeSentWhatsappRecipients({
              existingLogs: current.sentRecipients,
              additions: incoming,
              messageText: nextMessageText,
              sentByEmail: session.user.email,
              nowIso: new Date().toISOString(),
            });
            current.sentRecipients = merged.sentRecipients;
            current.messageText = nextMessageText;
            current.updatedAt = new Date().toISOString();
            map[eventId] = current;
            db.eventWhatsappDispatches = map;
            await saveState(env, db);
            return json({
              dispatch: current,
              newlyRecordedCount: merged.newlyRecordedCount,
              skippedAlreadySentCount: merged.skippedAlreadySentCount,
              eventWhatsappDispatches: map,
            });
          }
          if (method === 'PUT') {
            current.messageText = String(body.messageText || '');
            current.updatedAt = new Date().toISOString();
            map[eventId] = current;
            db.eventWhatsappDispatches = map;
            await saveState(env, db);
            return json({ dispatch: current, eventWhatsappDispatches: map });
          }
        }

        // Non-destructive import/merge from existing Firestore snapshot into D1
        if (path === '/api/admin/sync-from-cloud' && method === 'POST') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const mergedDeleted = mergeDeletedRecordIds(
            db.deletedRecordIds,
            body.deletedRecordIds as Partial<DeletedRecordIds> | undefined
          );
          db.deletedRecordIds = mergedDeleted;
          const deletedMediaSet = new Set(mergedDeleted.media);
          db.mediaLibrary = db.mediaLibrary.filter((m) => !deletedMediaSet.has(m.id));
          if (Array.isArray(db.siteConfig.audioTracks)) {
            db.siteConfig.audioTracks = db.siteConfig.audioTracks.filter(
              (t) => !t?.id || !deletedMediaSet.has(t.id)
            );
          }
          if (Array.isArray(body.reservations)) {
            db.reservations = mergeRecordsPreservingNonDeleted({
              local: db.reservations,
              cloud: body.reservations as Reservation[],
              deletedIds: mergedDeleted.reservations,
              mergeExisting: mergeReservationPair,
            });
          }
          if (Array.isArray(body.orders)) {
            db.orders = mergeRecordsPreservingNonDeleted({
              local: db.orders,
              cloud: body.orders as Order[],
              deletedIds: mergedDeleted.orders,
              mergeExisting: mergeOrderPair,
            });
          }
          if (Array.isArray(body.inquiries)) {
            db.inquiries = mergeRecordsPreservingNonDeleted({
              local: db.inquiries,
              cloud: body.inquiries as StoredInquiry[],
              deletedIds: mergedDeleted.inquiries,
              mergeExisting: mergeInquiryPair,
            });
          }
          if (Array.isArray(body.users)) {
            db.users = mergeUserListPreservingConsent(
              db.users,
              body.users as Partial<MemberUser>[]
            ) as StoredUser[];
          }
          if (body.eventWhatsappDispatches) {
            db.eventWhatsappDispatches = mergeWhatsappDispatches(
              db.eventWhatsappDispatches,
              body.eventWhatsappDispatches as Record<string, EventWhatsappDispatch>
            );
          }
          if (body.adminRegistry && typeof body.adminRegistry === 'object') {
            const reg = body.adminRegistry as { emails?: string[]; principalEmails?: string[] };
            const revokedSet = new Set(
              (db.revokedAdminEmails || []).map((e) => String(e || '').trim().toLowerCase())
            );
            for (const em of reg.principalEmails || []) {
              const clean = String(em || '').trim().toLowerCase();
              if (!clean || revokedSet.has(clean)) continue;
              if (!db.adminAccounts.some((a) => a.email.toLowerCase() === clean)) {
                db.adminAccounts.push({
                  email: clean,
                  fullName: clean.split('@')[0],
                  role: 'principal',
                  active: true,
                  addedAt: new Date().toISOString(),
                });
              }
            }
            for (const em of reg.emails || []) {
              const clean = String(em || '').trim().toLowerCase();
              if (!clean || revokedSet.has(clean)) continue;
              if (!db.adminAccounts.some((a) => a.email.toLowerCase() === clean)) {
                db.adminAccounts.push({
                  email: clean,
                  fullName: clean.split('@')[0],
                  role: 'sub_principal',
                  active: true,
                  addedAt: new Date().toISOString(),
                });
              }
            }
            db.adminEmails = db.adminAccounts.filter((a) => a.active).map((a) => a.email);
          }
          await saveState(env, db);
          return json({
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
            users: db.users.map((u) => toPublicUser(u, findActiveAdmin(db, u.email))),
            eventWhatsappDispatches: db.eventWhatsappDispatches,
            deletedRecordIds: db.deletedRecordIds,
            adminAccounts: db.adminAccounts.map(toPublicAdminAccount),
            adminEmails: db.adminEmails,
            contentUpdatedAt: db.contentUpdatedAt,
          });
        }

        // Migrate tribu-media:// / tribu-receipt:// references to permanent R2/D1 URLs
        if (path === '/api/admin/migrate-cloud-media' && method === 'POST') {
          if (!isLeader) return fail('Solo administradores.', 403);
          const items = Array.isArray(body.items) ? body.items : [];
          const replacements: Record<string, string> = {};
          let migratedCount = 0;
          for (const raw of items.slice(0, 60)) {
            const rec = raw as Record<string, unknown>;
            const refUrl = String(rec.refUrl || '').trim();
            if ((!isCloudMediaRef(refUrl) && !isCloudReceiptRef(refUrl)) || !rec.dataBase64) continue;
            const saved = await storeUploadedMedia(env, rec, { imagesOnly: true });
            if (saved.ok) {
              replacements[refUrl] = saved.asset.url;
              db.mediaLibrary.unshift(saved.asset);
              migratedCount += 1;
            }
          }
          const replaceRefs = (v: unknown): unknown => {
            if (typeof v === 'string') return replacements[v] || v;
            if (Array.isArray(v)) return v.map(replaceRefs);
            if (v && typeof v === 'object') {
              const out: Record<string, unknown> = {};
              for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
                out[k] = replaceRefs(val);
              }
              return out;
            }
            return v;
          };
          if (migratedCount > 0) {
            db.siteConfig = replaceRefs(db.siteConfig) as SiteConfig;
            db.expeditions = replaceRefs(db.expeditions) as Expedition[];
            db.guides = replaceRefs(db.guides) as Guide[];
            db.products = replaceRefs(db.products) as Product[];
            db.posts = replaceRefs(db.posts) as CommunityPost[];
            db.reservations = replaceRefs(db.reservations) as Reservation[];
            db.orders = replaceRefs(db.orders) as Order[];
            await saveState(env, db);
          }
          return json({
            ok: true,
            migratedCount,
            replacements,
            siteConfig: db.siteConfig,
            expeditions: db.expeditions,
            guides: db.guides,
            products: db.products,
            posts: db.posts,
          });
        }
      }

      return fail(`Ruta API no encontrada: ${method} ${path}`, 404);
    } catch (error) {
      console.error('[Worker error]', method, path, error);
      return fail('Error interno en el servidor Cloudflare Worker.', 500);
    }
  },
};
