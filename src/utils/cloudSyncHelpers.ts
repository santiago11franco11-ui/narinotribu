import type {
  CommunityPost,
  ConsentVersion,
  EventWhatsappDispatch,
  Expedition,
  GuestConsentProfile,
  Guide,
  Inquiry,
  MemberUser,
  Order,
  Product,
  Reservation,
  SiteConfig,
  UserReview,
} from '../types/tribu';

export const CLOUD_MEDIA_PREFIX = 'tribu-media://';
export const CLOUD_RECEIPT_PREFIX = 'tribu-receipt://';
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isCloudMediaRef(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith(CLOUD_MEDIA_PREFIX)) return false;
  const id = trimmed.slice(CLOUD_MEDIA_PREFIX.length);
  return VALID_DOC_ID_RE.test(id);
}

export function extractCloudMediaId(url: string | null | undefined): string | null {
  if (!isCloudMediaRef(url)) return null;
  return (url as string).trim().slice(CLOUD_MEDIA_PREFIX.length);
}

export function buildCloudMediaRef(mediaId: string): string {
  const safeId = sanitizeDocId(mediaId, 'media');
  return `${CLOUD_MEDIA_PREFIX}${safeId}`;
}

export function isCloudReceiptRef(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith(CLOUD_RECEIPT_PREFIX)) return false;
  const id = trimmed.slice(CLOUD_RECEIPT_PREFIX.length);
  return VALID_DOC_ID_RE.test(id);
}

export function extractCloudReceiptId(url: string | null | undefined): string | null {
  if (!isCloudReceiptRef(url)) return null;
  return (url as string).trim().slice(CLOUD_RECEIPT_PREFIX.length);
}

export function buildCloudReceiptRef(mediaId: string): string {
  const safeId = sanitizeDocId(mediaId, 'rcpt');
  return `${CLOUD_RECEIPT_PREFIX}${safeId}`;
}

export function sanitizeDocId(rawId: string | null | undefined, fallbackPrefix = 'doc'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128);
  if (cleaned && VALID_DOC_ID_RE.test(cleaned)) {
    return cleaned;
  }
  const safePrefix = fallbackPrefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'doc';
  return `${safePrefix}-${Date.now().toString(36)}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function optString(val: unknown, maxLen: number): string | null {
  if (val == null || typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function finiteNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeArray<T>(val: unknown, maxLen: number): T[] {
  if (!Array.isArray(val)) return [];
  return val.slice(0, maxLen) as T[];
}

/**
 * Removes undefined values recursively so Firestore setDoc never rejects payloads
 * containing undefined nested properties.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export const CLOUD_COLLECTION_SECTIONS: readonly Exclude<SyncSectionKey, 'siteConfig'>[] = [
  'expeditions',
  'guides',
  'products',
  'posts',
  'reviews',
] as const;

export function buildSiteSettingsPayload(
  cfg: SiteConfig,
  uid: string,
  updatedAt: unknown,
  syncedCollections?: string[]
): Record<string, unknown> {
  const mediaType =
    cfg.backgroundMediaType === 'image' || cfg.backgroundMediaType === 'video'
      ? cfg.backgroundMediaType
      : 'none';

  const cleanSyncedCollections = Array.isArray(syncedCollections)
    ? Array.from(
        new Set(
          syncedCollections
            .map((s) => clampString(s, 32))
            .filter((s) => (CLOUD_COLLECTION_SECTIONS as readonly string[]).includes(s))
        )
      ).slice(0, 10)
    : undefined;

  return stripUndefinedDeep({
    id: 'main',
    brandName: clampString(cfg.brandName, 120, 'Nariño Tribu') || 'Nariño Tribu',
    logoUrl: optString(cfg.logoUrl, 2048),
    adminWhatsapp: optString(cfg.adminWhatsapp, 40),
    firstTripDiscountPercent: Math.max(
      0,
      Math.min(
        90,
        Math.floor(
          cfg.firstTripDiscountPercent !== undefined && cfg.firstTripDiscountPercent !== null
            ? finiteNumber(cfg.firstTripDiscountPercent, 10)
            : 10
        )
      )
    ),
    backgroundPreset: clampString(cfg.backgroundPreset, 40, 'obsidian-volcan'),
    customBgColor: clampString(cfg.customBgColor, 32, '#0B0E0D'),
    backgroundMediaUrl: optString(cfg.backgroundMediaUrl, 2048),
    backgroundMediaType: mediaType,
    backgroundOpacity: finiteNumber(cfg.backgroundOpacity, 0.35),
    backgroundPattern: optString(cfg.backgroundPattern, 64),
    backgroundPatternOpacity:
      cfg.backgroundPatternOpacity !== undefined
        ? finiteNumber(cfg.backgroundPatternOpacity, 0.28)
        : 0.28,
    backgroundPatternRandomEnabled: Boolean(cfg.backgroundPatternRandomEnabled),
    backgroundPatternRandomIntervalSec:
      cfg.backgroundPatternRandomIntervalSec !== undefined
        ? Math.min(86400, Math.max(5, Math.round(finiteNumber(cfg.backgroundPatternRandomIntervalSec, 30))))
        : 30,
    backgroundPatternMultiSelectEnabled: Boolean(cfg.backgroundPatternMultiSelectEnabled),
    backgroundPatternRandomPool: safeArray(cfg.backgroundPatternRandomPool, 25)
      .map((s) => clampString(s, 64))
      .filter(Boolean),
    audioTracks: safeArray(cfg.audioTracks, 10),
    about: cfg.about ? stripUndefinedDeep(cfg.about) : null,
    territory: cfg.territory
      ? stripUndefinedDeep({
          ...cfg.territory,
          ...(Array.isArray(cfg.territory.donationTypes)
            ? {
                donationTypes: safeArray(cfg.territory.donationTypes, 25)
                  .map((s) => clampString(s, 80))
                  .filter(Boolean),
              }
            : {}),
        })
      : null,
    guideSpecialties: safeArray(cfg.guideSpecialties, 30).map((s) => clampString(s, 80)),
    electronicBilling: cfg.electronicBilling ? stripUndefinedDeep(cfg.electronicBilling) : null,
    googleSheets: cfg.googleSheets ? stripUndefinedDeep(cfg.googleSheets) : null,
    archivedEventDatabaseIds: safeArray(cfg.archivedEventDatabaseIds, 100).map((s) =>
      clampString(s, 120)
    ),
    ...(cleanSyncedCollections ? { syncedCollections: cleanSyncedCollections } : {}),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
}

export function buildExpeditionPayload(
  exp: Expedition,
  orderIndex: number,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(exp.id, 'exp');
  const difficulty =
    exp.difficulty === 'Baja' || exp.difficulty === 'Media' || exp.difficulty === 'Alta'
      ? exp.difficulty
      : 'Media';

  const detailsMap = stripUndefinedDeep({
    subtitle: clampString(exp.subtitle, 320, ''),
    ecosystem: clampString(exp.ecosystem, 64, 'Páramo'),
    municipality: clampString(exp.municipality, 120, 'Pasto, Nariño'),
    altitudeMeters: finiteNumber(exp.altitudeMeters, 2800),
    duration: clampString(exp.duration, 80, '1 día'),
    difficulty,
    dateISO: clampString(exp.dateISO, 32, ''),
    dateLabel: clampString(exp.dateLabel, 80, ''),
    totalSpots: finiteNumber(exp.totalSpots, 12),
    availableSpots: finiteNumber(exp.availableSpots, 0),
    guideId: clampString(exp.guideId, 128, ''),
    guideName: clampString(exp.guideName, 120, ''),
    meetingPoint: clampString(exp.meetingPoint, 200, ''),
    videoUrl: optString(exp.videoUrl, 2048),
    description: clampString(exp.description, 4000, ''),
    includes: safeArray(exp.includes, 30),
    itinerary: safeArray(exp.itinerary, 30),
    departures: safeArray(exp.departures, 40),
    mediaGallery: safeArray(exp.mediaGallery, 30),
    groupDiscountMinSpots:
      exp.groupDiscountMinSpots != null ? finiteNumber(exp.groupDiscountMinSpots, 0) : null,
    groupDiscountPercent:
      exp.groupDiscountPercent != null ? finiteNumber(exp.groupDiscountPercent, 0) : null,
    groupDiscountTiers: safeArray(exp.groupDiscountTiers, 12),
    minorDiscountPercent:
      exp.minorDiscountPercent != null ? finiteNumber(exp.minorDiscountPercent, 0) : null,
    minorMaxAge: exp.minorMaxAge != null ? finiteNumber(exp.minorMaxAge, 17) : null,
    mealEnabled: Boolean(exp.mealEnabled),
    mealOptions: safeArray(exp.mealOptions, 25),
    isPromo: Boolean(exp.isPromo),
  });

  const payload = stripUndefinedDeep({
    id: docId,
    published: true,
    orderIndex: finiteNumber(orderIndex, 0),
    slug: clampString(exp.slug, 128, docId),
    title: clampString(exp.title, 160, 'Expedición Nariño Tribu') || 'Expedición Nariño Tribu',
    imageUrl: clampString(exp.imageUrl, 2048, ''),
    featured: Boolean(exp.featured),
    priceCOP: finiteNumber(exp.priceCOP, 0),
    data: detailsMap,
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });

  return { docId, payload };
}

/**
 * Unpacks a Firestore Expedition document (supporting both the compact 11-key `data` map
 * format and legacy flat documents) back into a standard flat Expedition object.
 */
export function unpackExpeditionFromCloud(raw: Record<string, unknown>): Expedition {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  const nested =
    cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)
      ? (cleaned.data as Record<string, unknown>)
      : null;

  const restTop: Record<string, unknown> = { ...cleaned };
  delete restTop.data;

  const merged: Record<string, unknown> = {
    ...(nested || {}),
    ...restTop,
  };

  if (merged.videoUrl === null) delete merged.videoUrl;
  if (Array.isArray(merged.mediaGallery) && merged.mediaGallery.length === 0) {
    delete merged.mediaGallery;
  }

  return merged as unknown as Expedition;
}

export function buildGuidePayload(
  guide: Guide,
  orderIndex: number,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(guide.id, 'guide');
  const payload = stripUndefinedDeep({
    id: docId,
    published: true,
    orderIndex: finiteNumber(orderIndex, 0),
    name: clampString(guide.name, 120, 'Líder de Expedición') || 'Líder de Expedición',
    role: clampString(guide.role, 120, 'Líder de Expedición Comunitario'),
    specialty: clampString(guide.specialty, 80, 'Alta Montaña'),
    specialties: safeArray(guide.specialties, 20),
    territory: clampString(guide.territory, 120, 'Nariño'),
    yearsExperience: finiteNumber(guide.yearsExperience, 1),
    languages: safeArray(guide.languages, 12),
    certifications: safeArray(guide.certifications, 20),
    bio: clampString(guide.bio, 2000, ''),
    initials: clampString(guide.initials, 8, 'NT'),
    photoUrl: optString(guide.photoUrl, 2048),
    expeditionSlugs: safeArray(guide.expeditionSlugs, 40),
    privateRates: guide.privateRates ? stripUndefinedDeep(guide.privateRates) : null,
    disabledPrivateRoutes: safeArray(guide.disabledPrivateRoutes, 4),
    customSpecialtyRates: safeArray(guide.customSpecialtyRates, 12),
    allowCompanion: Boolean(guide.allowCompanion),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function buildProductPayload(
  product: Product,
  orderIndex: number,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(product.id, 'prod');
  const payload = stripUndefinedDeep({
    id: docId,
    published: true,
    orderIndex: finiteNumber(orderIndex, 0),
    slug: clampString(product.slug, 128, docId),
    name: clampString(product.name, 140, 'Producto Nariño Tribu') || 'Producto Nariño Tribu',
    category: clampString(product.category, 64, 'Artesanía'),
    priceCOP: finiteNumber(product.priceCOP, 0),
    origin: clampString(product.origin, 140, 'Pasto, Nariño'),
    artisan: clampString(product.artisan, 140, 'Taller comunitario'),
    description: clampString(product.description, 2000, ''),
    variants: safeArray(product.variants, 20),
    stock: finiteNumber(product.stock, 0),
    imageUrl: clampString(product.imageUrl, 2048, ''),
    tag: optString(product.tag, 64),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function buildPostPayload(
  post: CommunityPost,
  orderIndex: number,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(post.id, 'post');
  const payload = stripUndefinedDeep({
    id: docId,
    published: true,
    orderIndex: finiteNumber(orderIndex, 0),
    slug: clampString(post.slug, 128, docId),
    title: clampString(post.title, 180, 'Publicación Tribu') || 'Publicación Tribu',
    category: clampString(post.category, 40, 'Anuncio'),
    author: clampString(post.author, 120, 'Equipo Nariño Tribu'),
    dateLabel: clampString(post.dateLabel, 60, ''),
    readTime: clampString(post.readTime, 40, '3 min'),
    excerpt: clampString(post.excerpt, 600, ''),
    body: safeArray(post.body, 50),
    imageUrl: optString(post.imageUrl, 2048),
    videoUrl: optString(post.videoUrl, 2048),
    audioUrl: optString(post.audioUrl, 2048),
    audioTitle: optString(post.audioTitle, 140),
    pinned: Boolean(post.pinned),
    comments: safeArray(post.comments, 100),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function buildReviewPayload(
  review: UserReview,
  orderIndex: number,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(review.id, 'rev');
  const safeRating = Math.min(5, Math.max(1, Math.round(finiteNumber(review.rating, 5))));
  const rawComment = clampString(review.comment, 1200, '');
  const safeComment = rawComment.length >= 4 ? rawComment : 'Excelente experiencia.';
  const payload = stripUndefinedDeep({
    id: docId,
    published: Boolean(review.featured),
    orderIndex: finiteNumber(orderIndex, 0),
    authorName: clampString(review.authorName, 120, 'Viajero') || 'Viajero',
    originCity: clampString(review.originCity, 100, 'Pasto'),
    expeditionName: clampString(review.expeditionName, 160, 'Expedición Nariño Tribu'),
    rating: safeRating,
    comment: safeComment,
    dateLabel: clampString(review.dateLabel, 60, ''),
    featured: Boolean(review.featured),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export type SyncSectionKey =
  | 'siteConfig'
  | 'expeditions'
  | 'guides'
  | 'products'
  | 'posts'
  | 'reviews';

export type SectionTimestamps = Partial<Record<SyncSectionKey, number>>;

export interface CloudSiteStateSnapshot {
  hasCloudData: boolean;
  siteConfig: SiteConfig | null;
  expeditions: Expedition[] | null;
  guides: Guide[] | null;
  products: Product[] | null;
  posts: CommunityPost[] | null;
  reviews: UserReview[] | null;
  updatedAtBySection?: SectionTimestamps;
}

export interface LocalSiteStateSnapshot {
  siteConfig: SiteConfig;
  expeditions: Expedition[];
  guides: Guide[];
  products: Product[];
  posts: CommunityPost[];
  reviews: UserReview[];
  updatedAtBySection?: SectionTimestamps;
}

export function extractFirestoreTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as {
      toMillis?: () => number;
      seconds?: number;
      _seconds?: number;
      nanoseconds?: number;
      _nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : obj._nanoseconds ?? 0;
      return Math.round(secs * 1000 + nanos / 1_000_000);
    }
  }
  return 0;
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        sorted[key] = canonicalizeValue(v);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Produces a stable canonical JSON representation of a Firestore document payload
 * excluding server metadata (updatedAt, updatedBy) so unchanged documents can be
 * skipped safely during cloud sync.
 */
export function normalizeForCloudDiff(raw: Record<string, unknown>): string {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'updatedAt' || k === 'updatedBy' || v === undefined) continue;
    copy[k] = v;
  }
  return JSON.stringify(canonicalizeValue(copy));
}

export function sortCloudDocsByOrder<T extends { orderIndex?: number; id?: string }>(
  docs: T[]
): T[] {
  return [...docs].sort((a, b) => {
    const ao = typeof a.orderIndex === 'number' ? a.orderIndex : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.orderIndex === 'number' ? b.orderIndex : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

export function stripCloudMetaFields<T extends Record<string, unknown>>(
  raw: T
): Omit<T, 'published' | 'orderIndex' | 'updatedBy' | 'updatedAt'> {
  const copy = { ...raw };
  delete copy.published;
  delete copy.orderIndex;
  delete copy.updatedBy;
  delete copy.updatedAt;
  return copy;
}

export function isCloudSectionNewer(
  section: SyncSectionKey,
  localTimestamps?: SectionTimestamps,
  cloudTimestamps?: SectionTimestamps
): boolean {
  const localTs = Number(localTimestamps?.[section] ?? 0);
  const cloudTs = Number(cloudTimestamps?.[section] ?? 0);
  if (localTs > 0 && localTs > cloudTs) {
    return false;
  }
  return true;
}

export function formatCloudSyncError(rawError: string | null | undefined): string {
  if (!rawError) {
    return 'Error al guardar en la nube · reintenta (tus cambios locales siguen intactos)';
  }
  let message = rawError;
  let path = '';
  try {
    const parsed = JSON.parse(rawError) as { error?: unknown; path?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      message = parsed.error.trim();
    }
    if (typeof parsed.path === 'string' && parsed.path.trim()) {
      path = parsed.path.trim();
    }
  } catch {
    // Raw message is plain text
  }

  const lower = message.toLowerCase();
  const sectionLabel = path ? ` (${path.split('/')[0]})` : '';
  if (lower.includes('quota')) {
    return `Límite diario de Firebase alcanzado${sectionLabel}. Tus cambios locales siguen guardados.`;
  }
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return `Permiso denegado en la nube${sectionLabel}. Verifica tu cuenta Google de administrador e intenta de nuevo.`;
  }
  if (lower.includes('offline') || lower.includes('network')) {
    return 'Sin conexión con la nube. Tus cambios locales siguen intactos; reintenta al recuperar internet.';
  }
  return `${message.slice(0, 120)}${sectionLabel}`;
}

export function getCloudSectionsToHydrate(
  localTimestamps: SectionTimestamps | undefined,
  cloud: CloudSiteStateSnapshot
): Partial<{
  siteConfig: SiteConfig;
  expeditions: Expedition[];
  guides: Guide[];
  products: Product[];
  posts: CommunityPost[];
  reviews: UserReview[];
}> {
  const result: Partial<{
    siteConfig: SiteConfig;
    expeditions: Expedition[];
    guides: Guide[];
    products: Product[];
    posts: CommunityPost[];
    reviews: UserReview[];
  }> = {};

  if (!cloud.hasCloudData) return result;

  if (cloud.siteConfig && isCloudSectionNewer('siteConfig', localTimestamps, cloud.updatedAtBySection)) {
    result.siteConfig = cloud.siteConfig;
  }
  if (
    Array.isArray(cloud.expeditions) &&
    isCloudSectionNewer('expeditions', localTimestamps, cloud.updatedAtBySection)
  ) {
    result.expeditions = cloud.expeditions;
  }
  if (
    Array.isArray(cloud.guides) &&
    isCloudSectionNewer('guides', localTimestamps, cloud.updatedAtBySection)
  ) {
    result.guides = cloud.guides;
  }
  if (
    Array.isArray(cloud.products) &&
    isCloudSectionNewer('products', localTimestamps, cloud.updatedAtBySection)
  ) {
    result.products = cloud.products;
  }
  if (
    Array.isArray(cloud.posts) &&
    isCloudSectionNewer('posts', localTimestamps, cloud.updatedAtBySection)
  ) {
    result.posts = cloud.posts;
  }
  if (
    Array.isArray(cloud.reviews) &&
    isCloudSectionNewer('reviews', localTimestamps, cloud.updatedAtBySection)
  ) {
    result.reviews = cloud.reviews;
  }

  return result;
}

export function mergeCloudWithLocalState(
  local: LocalSiteStateSnapshot,
  cloud: CloudSiteStateSnapshot
): LocalSiteStateSnapshot {
  const safeLocal: LocalSiteStateSnapshot = {
    siteConfig: local.siteConfig,
    expeditions: Array.isArray(local.expeditions) ? local.expeditions : [],
    guides: Array.isArray(local.guides) ? local.guides : [],
    products: Array.isArray(local.products) ? local.products : [],
    posts: Array.isArray(local.posts) ? local.posts : [],
    reviews: Array.isArray(local.reviews) ? local.reviews : [],
    updatedAtBySection: local.updatedAtBySection,
  };
  if (!cloud.hasCloudData) return safeLocal;

  const useSiteConfig =
    Boolean(cloud.siteConfig) &&
    isCloudSectionNewer('siteConfig', safeLocal.updatedAtBySection, cloud.updatedAtBySection);
  const useExpeditions =
    Array.isArray(cloud.expeditions) &&
    isCloudSectionNewer('expeditions', safeLocal.updatedAtBySection, cloud.updatedAtBySection);
  const useGuides =
    Array.isArray(cloud.guides) &&
    isCloudSectionNewer('guides', safeLocal.updatedAtBySection, cloud.updatedAtBySection);
  const useProducts =
    Array.isArray(cloud.products) &&
    isCloudSectionNewer('products', safeLocal.updatedAtBySection, cloud.updatedAtBySection);
  const usePosts =
    Array.isArray(cloud.posts) &&
    isCloudSectionNewer('posts', safeLocal.updatedAtBySection, cloud.updatedAtBySection);
  const useReviews =
    Array.isArray(cloud.reviews) &&
    isCloudSectionNewer('reviews', safeLocal.updatedAtBySection, cloud.updatedAtBySection);

  return {
    siteConfig:
      useSiteConfig && cloud.siteConfig
        ? {
            ...safeLocal.siteConfig,
            ...cloud.siteConfig,
            about: cloud.siteConfig.about
              ? { ...safeLocal.siteConfig.about, ...cloud.siteConfig.about }
              : safeLocal.siteConfig.about,
            territory: cloud.siteConfig.territory
              ? { ...safeLocal.siteConfig.territory, ...cloud.siteConfig.territory }
              : safeLocal.siteConfig.territory,
            electronicBilling: cloud.siteConfig.electronicBilling
              ? {
                  ...(safeLocal.siteConfig.electronicBilling || {}),
                  ...cloud.siteConfig.electronicBilling,
                }
              : safeLocal.siteConfig.electronicBilling,
          }
        : safeLocal.siteConfig,
    expeditions: useExpeditions && cloud.expeditions ? cloud.expeditions : safeLocal.expeditions,
    guides: useGuides && cloud.guides ? cloud.guides : safeLocal.guides,
    products: useProducts && cloud.products ? cloud.products : safeLocal.products,
    posts: usePosts && cloud.posts ? cloud.posts : safeLocal.posts,
    reviews: useReviews && cloud.reviews ? cloud.reviews : safeLocal.reviews,
    updatedAtBySection: safeLocal.updatedAtBySection,
  };
}

export interface DeletedRecordIds {
  reservations: string[];
  orders: string[];
  inquiries: string[];
  media: string[];
  expeditions: string[];
  guides: string[];
  products: string[];
  posts: string[];
  reviews: string[];
}

export type DeletedRecordKind = keyof DeletedRecordIds;

export const EMPTY_DELETED_RECORD_IDS: DeletedRecordIds = {
  reservations: [],
  orders: [],
  inquiries: [],
  media: [],
  expeditions: [],
  guides: [],
  products: [],
  posts: [],
  reviews: [],
};

const DELETED_RECORD_KINDS: readonly DeletedRecordKind[] = [
  'reservations',
  'orders',
  'inquiries',
  'media',
  'expeditions',
  'guides',
  'products',
  'posts',
  'reviews',
] as const;

export function normalizeDeletedRecordIds(
  raw?: Partial<DeletedRecordIds> | null
): DeletedRecordIds {
  const out: DeletedRecordIds = {
    reservations: [],
    orders: [],
    inquiries: [],
    media: [],
    expeditions: [],
    guides: [],
    products: [],
    posts: [],
    reviews: [],
  };
  if (!raw || typeof raw !== 'object') return out;
  for (const kind of DELETED_RECORD_KINDS) {
    const arr = raw[kind];
    if (Array.isArray(arr)) {
      out[kind] = Array.from(
        new Set(arr.map((v) => String(v || '').trim()).filter(Boolean))
      ).slice(0, 500);
    }
  }
  return out;
}

export function mergeDeletedRecordIds(
  a?: Partial<DeletedRecordIds> | null,
  b?: Partial<DeletedRecordIds> | null
): DeletedRecordIds {
  const na = normalizeDeletedRecordIds(a);
  const nb = normalizeDeletedRecordIds(b);
  const out: DeletedRecordIds = { ...EMPTY_DELETED_RECORD_IDS };
  for (const kind of DELETED_RECORD_KINDS) {
    out[kind] = Array.from(new Set([...na[kind], ...nb[kind]])).slice(0, 500);
  }
  return out;
}

export function addDeletedRecordId(
  current: Partial<DeletedRecordIds> | null | undefined,
  kind: DeletedRecordKind,
  id: string
): DeletedRecordIds {
  const cleanId = String(id || '').trim();
  const base = normalizeDeletedRecordIds(current);
  if (!cleanId) return base;
  return {
    ...base,
    [kind]: Array.from(new Set([cleanId, ...base[kind]])).slice(0, 500),
  };
}

export function mergeRecordsPreservingNonDeleted<T extends { id: string }>(params: {
  local: T[];
  cloud: T[];
  deletedIds?: string[];
  mergeExisting?: (localItem: T, cloudItem: T) => T;
}): T[] {
  const deletedSet = new Set((params.deletedIds || []).map((id) => String(id || '').trim()).filter(Boolean));
  const byId = new Map<string, T>();
  const order: string[] = [];

  for (const item of params.local || []) {
    if (!item || !item.id || deletedSet.has(item.id)) continue;
    if (!byId.has(item.id)) {
      order.push(item.id);
      byId.set(item.id, item);
    }
  }

  for (const cloudItem of params.cloud || []) {
    if (!cloudItem || !cloudItem.id || deletedSet.has(cloudItem.id)) continue;
    const existing = byId.get(cloudItem.id);
    if (!existing) {
      order.push(cloudItem.id);
      byId.set(cloudItem.id, cloudItem);
    } else if (params.mergeExisting) {
      byId.set(cloudItem.id, params.mergeExisting(existing, cloudItem));
    }
  }

  return order.map((id) => byId.get(id)!).filter(Boolean);
}

function isoTimeMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(String(iso));
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeReservationPair(local: Reservation, cloud: Reservation): Reservation {
  const entryRank = (entry?: NonNullable<Reservation['paymentEntries']>[number]): number => {
    if (!entry) return -1;
    if (entry.verificationStatus === 'Verificado') return 3;
    if (entry.verificationStatus === 'Rechazado') return 2;
    if (!entry.verificationStatus) return 3;
    return 1;
  };
  const localPayMap = new Map<string, NonNullable<Reservation['paymentEntries']>[number]>();
  for (const entry of [...(local.paymentEntries || []), ...(cloud.paymentEntries || [])]) {
    if (!entry?.id) continue;
    const prev = localPayMap.get(entry.id);
    if (!prev || entryRank(entry) >= entryRank(prev)) {
      localPayMap.set(entry.id, { ...(prev || {}), ...entry });
    }
  }
  const paymentEntries = Array.from(localPayMap.values()).sort(
    (a, b) => isoTimeMs(b.recordedAt || b.sentAt) - isoTimeMs(a.recordedAt || a.sentAt)
  );

  const emailMap = new Map<string, NonNullable<Reservation['emailNotifications']>[number]>();
  for (const em of [...(local.emailNotifications || []), ...(cloud.emailNotifications || [])]) {
    if (em?.id && !emailMap.has(em.id)) {
      emailMap.set(em.id, em);
    }
  }
  const emailNotifications = Array.from(emailMap.values()).sort(
    (a, b) => isoTimeMs(a.sentAt) - isoTimeMs(b.sentAt)
  );

  const latestEntryTs = (entries?: Reservation['paymentEntries']): number => {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    return Math.max(0, ...entries.map((e) => Math.max(isoTimeMs(e.verifiedAt), isoTimeMs(e.recordedAt), isoTimeMs(e.sentAt))));
  };

  const localChangeTs = Math.max(
    isoTimeMs(local.cancelledAt),
    isoTimeMs(local.refundedAt),
    isoTimeMs(local.invoiceIssuedAt),
    isoTimeMs(local.eventChangedAt),
    isoTimeMs(local.checkedInAt),
    isoTimeMs(local.paymentReceiptUploadedAt),
    latestEntryTs(local.paymentEntries)
  );
  const cloudChangeTs = Math.max(
    isoTimeMs(cloud.cancelledAt),
    isoTimeMs(cloud.refundedAt),
    isoTimeMs(cloud.invoiceIssuedAt),
    isoTimeMs(cloud.eventChangedAt),
    isoTimeMs(cloud.checkedInAt),
    isoTimeMs(cloud.paymentReceiptUploadedAt),
    latestEntryTs(cloud.paymentEntries)
  );

  const statusRank = (r: Reservation): number => {
    if (r.paymentStatus === 'Reembolsado') return 4;
    if (r.status === 'Cancelada') return 3;
    if (o_isVerified(r)) return 2;
    if ((Number(r.paidAmountCOP) || 0) > 0 || (r.paymentEntries?.length || 0) > 0) return 1;
    return 0;
  };
  function o_isVerified(r: Reservation): boolean {
    return r.paymentStatus === 'Verificado' || r.status === 'Pagada';
  }

  let cloudWins = cloudChangeTs > localChangeTs;
  if (cloudChangeTs === localChangeTs && statusRank(cloud) !== statusRank(local)) {
    cloudWins = statusRank(cloud) > statusRank(local);
  }

  const primary = cloudWins ? cloud : local;
  const secondary = cloudWins ? local : cloud;

  const mergedPaidAmount =
    paymentEntries.length > 0
      ? paymentEntries
          .filter(
            (p) =>
              p.kind !== 'no_existe_cancelacion' &&
              p.verificationStatus !== 'Pendiente' &&
              p.verificationStatus !== 'Rechazado'
          )
          .reduce((acc, p) => acc + (Number(p.amountCOP) || 0), 0)
      : Math.max(Number(local.paidAmountCOP) || 0, Number(cloud.paidAmountCOP) || 0);

  return {
    ...secondary,
    ...primary,
    firebaseUid: primary.firebaseUid || secondary.firebaseUid || null,
    paymentReceiptUrl: primary.paymentReceiptUrl || secondary.paymentReceiptUrl,
    paymentReceiptCloudUrl: primary.paymentReceiptCloudUrl || secondary.paymentReceiptCloudUrl,
    paymentReceiptKind: primary.paymentReceiptKind || secondary.paymentReceiptKind,
    paymentReceiptName: primary.paymentReceiptName || secondary.paymentReceiptName,
    paymentReceiptUploadedAt: primary.paymentReceiptUploadedAt || secondary.paymentReceiptUploadedAt,
    paymentChannel: primary.paymentChannel || secondary.paymentChannel,
    receiptReference: primary.receiptReference || secondary.receiptReference,
    receiptValidation: primary.receiptValidation || secondary.receiptValidation,
    checkedIn: Boolean(local.checkedIn || cloud.checkedIn),
    checkedInAt: primary.checkedInAt || secondary.checkedInAt,
    checkedInByEmail: primary.checkedInByEmail || secondary.checkedInByEmail,
    checkedInByName: primary.checkedInByName || secondary.checkedInByName,
    purchaseNumber: primary.purchaseNumber || secondary.purchaseNumber,
    invoiceSequence: primary.invoiceSequence || secondary.invoiceSequence,
    invoiceNumber: primary.invoiceNumber || secondary.invoiceNumber,
    invoiceIssuedAt: primary.invoiceIssuedAt || secondary.invoiceIssuedAt,
    paymentEntries,
    paidAmountCOP: mergedPaidAmount,
    emailNotifications,
    travelers:
      (primary.travelers && primary.travelers.length > 0 ? primary.travelers : secondary.travelers) ||
      undefined,
  };
}

export function mergeOrderPair(local: Order, cloud: Order): Order {
  const rank = (o: Order): number => {
    let score = 0;
    if (o.paymentStatus === 'Verificado') score += 4;
    if (o.paymentStatus === 'Reembolsado') score += 5;
    if (o.status === 'Pagado') score += 3;
    if (o.status === 'Enviado') score += 4;
    if (o.status === 'Cancelado') score += 5;
    return score;
  };
  const primary = rank(cloud) > rank(local) ? cloud : local;
  const secondary = primary === cloud ? local : cloud;
  return {
    ...secondary,
    ...primary,
    firebaseUid: primary.firebaseUid || secondary.firebaseUid || null,
    paymentReference: primary.paymentReference || secondary.paymentReference,
    receiptReference: primary.receiptReference || secondary.receiptReference,
    paymentChannel: primary.paymentChannel || secondary.paymentChannel,
    paymentReceiptUrl: primary.paymentReceiptUrl || secondary.paymentReceiptUrl,
    paymentReceiptCloudUrl: primary.paymentReceiptCloudUrl || secondary.paymentReceiptCloudUrl,
    paymentReceiptKind: primary.paymentReceiptKind || secondary.paymentReceiptKind,
    paymentReceiptName: primary.paymentReceiptName || secondary.paymentReceiptName,
    paymentReceiptUploadedAt: primary.paymentReceiptUploadedAt || secondary.paymentReceiptUploadedAt,
    receiptValidation: primary.receiptValidation || secondary.receiptValidation,
    purchaseNumber: primary.purchaseNumber || secondary.purchaseNumber,
    invoiceSequence: primary.invoiceSequence || secondary.invoiceSequence,
    invoiceNumber: primary.invoiceNumber || secondary.invoiceNumber,
    invoiceIssuedAt: primary.invoiceIssuedAt || secondary.invoiceIssuedAt,
  };
}

export function mergeInquiryPair(local: Inquiry, cloud: Inquiry): Inquiry {
  const msgMap = new Map<string, NonNullable<Inquiry['messages']>[number]>();
  for (const m of [...(local.messages || []), ...(cloud.messages || [])]) {
    if (m?.id && !msgMap.has(m.id)) {
      msgMap.set(m.id, m);
    }
  }
  const messages = Array.from(msgMap.values()).sort(
    (a, b) => isoTimeMs(a.createdAt) - isoTimeMs(b.createdAt)
  );

  const attachMap = new Map<string, NonNullable<Inquiry['attachments']>[number]>();
  for (const att of [...(local.attachments || []), ...(cloud.attachments || [])]) {
    if (att?.url && !attachMap.has(att.url)) {
      attachMap.set(att.url, att);
    }
  }

  const localTs = isoTimeMs(local.lastMessageAt || local.createdAt);
  const cloudTs = isoTimeMs(cloud.lastMessageAt || cloud.createdAt);
  const primary = cloudTs > localTs ? cloud : local;
  const secondary = primary === cloud ? local : cloud;

  return {
    ...secondary,
    ...primary,
    firebaseUid: primary.firebaseUid || secondary.firebaseUid || null,
    messages: messages.length > 0 ? messages : undefined,
    attachments: attachMap.size > 0 ? Array.from(attachMap.values()) : undefined,
    receiptReferences: Array.from(
      new Set([...(local.receiptReferences || []), ...(cloud.receiptReferences || [])])
    ).filter(Boolean),
    resolved: Boolean(primary.resolved ?? secondary.resolved),
    donationPaymentStatus: primary.donationPaymentStatus || secondary.donationPaymentStatus,
    donationVerifiedAt: primary.donationVerifiedAt || secondary.donationVerifiedAt,
    donationVerifiedBy: primary.donationVerifiedBy || secondary.donationVerifiedBy,
  };
}

export function mergeWhatsappDispatches(
  local: Record<string, EventWhatsappDispatch> | undefined | null,
  cloud: Record<string, EventWhatsappDispatch> | undefined | null
): Record<string, EventWhatsappDispatch> {
  const merged: Record<string, EventWhatsappDispatch> = {};
  const allKeys = new Set([
    ...Object.keys(local || {}),
    ...Object.keys(cloud || {}),
  ]);

  for (const key of allKeys) {
    const l = local?.[key];
    const c = cloud?.[key];
    if (!l && !c) continue;
    if (!l && c) {
      merged[key] = c;
      continue;
    }
    if (l && !c) {
      merged[key] = l;
      continue;
    }
    if (l && c) {
      const recipMap = new Map<string, EventWhatsappDispatch['sentRecipients'][number]>();
      for (const rec of [...(l.sentRecipients || []), ...(c.sentRecipients || [])]) {
        if (rec?.phoneDigits && !recipMap.has(rec.phoneDigits)) {
          recipMap.set(rec.phoneDigits, rec);
        }
      }
      const primary = isoTimeMs(c.updatedAt) > isoTimeMs(l.updatedAt) ? c : l;
      const secondary = primary === c ? l : c;
      merged[key] = {
        ...secondary,
        ...primary,
        sentRecipients: Array.from(recipMap.values()),
      };
    }
  }
  return merged;
}

export function mergeUserProfilesPreservingConsent<T extends MemberUser>(
  localUser: T,
  cloudUser: Partial<MemberUser> | null | undefined
): T {
  if (!cloudUser) return localUser;

  const versionsMap = new Map<string, ConsentVersion>();
  for (const v of [...(localUser.consentVersions || []), ...(cloudUser.consentVersions || [])]) {
    if (v?.id && !versionsMap.has(v.id)) {
      versionsMap.set(v.id, v);
    }
  }
  const mergedVersions = Array.from(versionsMap.values())
    .sort((a, b) => isoTimeMs(a.signedAt) - isoTimeMs(b.signedAt))
    .map((v, idx) => ({ ...v, version: idx + 1 }));

  const localHasSig = Boolean(String(localUser.consentSignatureDataUrl || '').trim());
  const cloudHasSig = Boolean(String(cloudUser.consentSignatureDataUrl || '').trim());
  const localCompleted = Boolean(localUser.profileCompleted && localUser.consentAcceptedAt && localHasSig);
  const cloudCompleted = Boolean(cloudUser.profileCompleted && cloudUser.consentAcceptedAt && cloudHasSig);

  // Choose whichever source has complete consent; if both complete, prefer the newer signature timestamp
  const cloudConsentTs = isoTimeMs(cloudUser.consentAcceptedAt);
  const localConsentTs = isoTimeMs(localUser.consentAcceptedAt);
  const preferCloudConsent =
    (!localCompleted && cloudCompleted) ||
    (cloudCompleted && localCompleted && cloudConsentTs > localConsentTs) ||
    (!localUser.consentSignatureDataUrl && cloudHasSig);

  const pick = <K extends keyof MemberUser>(key: K): MemberUser[K] | undefined => {
    const lv = localUser[key];
    const cv = cloudUser[key];
    if (preferCloudConsent) {
      return cv !== undefined && cv !== null && cv !== '' ? cv : lv;
    }
    return lv !== undefined && lv !== null && lv !== '' ? lv : cv;
  };

  return {
    ...localUser,
    firebaseUid: localUser.firebaseUid || cloudUser.firebaseUid || null,
    fullName: (pick('fullName') as string) || localUser.fullName,
    city: (pick('city') as string) || localUser.city,
    documentType: pick('documentType') as MemberUser['documentType'],
    documentId: pick('documentId') as string | undefined,
    documentIssuePlace: pick('documentIssuePlace') as string | undefined,
    birthDate: pick('birthDate') as string | undefined,
    age: (pick('age') as number | undefined) ?? localUser.age,
    gender: pick('gender') as MemberUser['gender'],
    phone: pick('phone') as string | undefined,
    eps: pick('eps') as string | undefined,
    bloodType: pick('bloodType') as MemberUser['bloodType'],
    medicalConditions: pick('medicalConditions') as string | undefined,
    emergencyContactName: pick('emergencyContactName') as string | undefined,
    emergencyPhone: pick('emergencyPhone') as string | undefined,
    nationality: pick('nationality') as string | undefined,
    profileCompleted: Boolean(localUser.profileCompleted || cloudUser.profileCompleted),
    consentAcceptedAt:
      (preferCloudConsent ? cloudUser.consentAcceptedAt : localUser.consentAcceptedAt) ||
      localUser.consentAcceptedAt ||
      cloudUser.consentAcceptedAt,
    consentSignatureDataUrl:
      (preferCloudConsent
        ? cloudUser.consentSignatureDataUrl
        : localUser.consentSignatureDataUrl) ||
      localUser.consentSignatureDataUrl ||
      cloudUser.consentSignatureDataUrl,
    consentVersions: mergedVersions.length > 0 ? mergedVersions : localUser.consentVersions,
  };
}

export function mergeUserListPreservingConsent<T extends MemberUser>(
  localUsers: T[],
  cloudUsers: Partial<MemberUser>[]
): T[] {
  const byEmail = new Map<string, T>();
  const orderedEmails: string[] = [];

  for (const u of localUsers) {
    const emailKey = String(u.email || '').trim().toLowerCase();
    if (!emailKey) continue;
    orderedEmails.push(emailKey);
    byEmail.set(emailKey, u);
  }

  for (const cu of cloudUsers) {
    const emailKey = String(cu.email || '').trim().toLowerCase();
    if (!emailKey) continue;
    const existing = byEmail.get(emailKey);
    if (existing) {
      byEmail.set(emailKey, mergeUserProfilesPreservingConsent(existing, cu));
    } else {
      orderedEmails.push(emailKey);
      byEmail.set(emailKey, {
        ...(cu as T),
        id: String(cu.id || `user-${sanitizeDocId(emailKey.split('@')[0], 'u')}`),
        joinedAt: (cu.joinedAt as string) || new Date().toISOString(),
        role: cu.role === 'admin' ? 'admin' : 'member',
      });
    }
  }

  return orderedEmails.map((k) => byEmail.get(k)!).filter(Boolean);
}

export function buildUserProfilePayload(
  user: MemberUser,
  uid: string,
  updatedAtIso: string
): Record<string, unknown> {
  const cleanUid = sanitizeDocId(uid, 'user');
  const safeRole = user.role === 'admin' ? 'admin' : 'member';
  const rawVersions = safeArray<ConsentVersion>(user.consentVersions, 20);
  const MAX_TOTAL_SIGNATURE_CHARS = 500000;
  let remainingSigChars = MAX_TOTAL_SIGNATURE_CHARS;
  const keepIndices = new Set<number>();
  for (let i = rawVersions.length - 1; i >= 0; i -= 1) {
    const sig = optString(rawVersions[i]?.signatureDataUrl, 120000);
    if (!sig) continue;
    if (keepIndices.size < 2 || remainingSigChars - sig.length >= 0) {
      if (remainingSigChars - sig.length >= 0) {
        keepIndices.add(i);
        remainingSigChars -= sig.length;
      }
    }
  }
  const versions = rawVersions.map((v, idx) => ({
    ...v,
    signatureDataUrl: keepIndices.has(idx)
      ? optString(v.signatureDataUrl, 120000) || undefined
      : undefined,
  }));
  return stripUndefinedDeep({
    uid: cleanUid,
    id: sanitizeDocId(user.id || cleanUid, 'user'),
    fullName: clampString(user.fullName, 120, 'Caminante') || 'Caminante',
    email: clampString(user.email, 160, '').toLowerCase(),
    city: clampString(user.city, 100, 'Pasto, Nariño'),
    role: safeRole,
    documentType: optString(user.documentType, 20),
    documentId: optString(user.documentId, 40),
    documentIssuePlace: optString(user.documentIssuePlace, 120),
    birthDate: optString(user.birthDate, 20),
    age: user.age != null && Number.isFinite(Number(user.age)) ? Math.round(Number(user.age)) : null,
    gender: optString(user.gender, 40),
    phone: optString(user.phone, 40),
    eps: optString(user.eps, 120),
    bloodType: optString(user.bloodType, 20),
    medicalConditions: optString(user.medicalConditions, 300),
    emergencyContactName: optString(user.emergencyContactName, 120),
    emergencyPhone: optString(user.emergencyPhone, 40),
    nationality: optString(user.nationality, 80),
    profileCompleted: Boolean(user.profileCompleted),
    consentAcceptedAt: optString(user.consentAcceptedAt, 40),
    consentSignatureDataUrl: optString(user.consentSignatureDataUrl, 125000),
    consentVersions: versions,
    updatedAt: clampString(updatedAtIso, 40, new Date().toISOString()),
  });
}

export function unpackUserProfileFromCloud(raw: Record<string, unknown>): MemberUser {
  return stripUndefinedDeep({
    id: String(raw.id || raw.uid || ''),
    firebaseUid: typeof raw.uid === 'string' ? raw.uid : null,
    fullName: String(raw.fullName || 'Caminante'),
    email: String(raw.email || '').toLowerCase(),
    city: String(raw.city || 'Pasto, Nariño'),
    joinedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    role: raw.role === 'admin' ? 'admin' : 'member',
    documentType: (raw.documentType || undefined) as MemberUser['documentType'],
    documentId: (raw.documentId || undefined) as string | undefined,
    documentIssuePlace: (raw.documentIssuePlace || undefined) as string | undefined,
    birthDate: (raw.birthDate || undefined) as string | undefined,
    age: typeof raw.age === 'number' ? raw.age : undefined,
    gender: (raw.gender || undefined) as MemberUser['gender'],
    phone: (raw.phone || undefined) as string | undefined,
    eps: (raw.eps || undefined) as string | undefined,
    bloodType: (raw.bloodType || undefined) as MemberUser['bloodType'],
    medicalConditions: (raw.medicalConditions || undefined) as string | undefined,
    emergencyContactName: (raw.emergencyContactName || undefined) as string | undefined,
    emergencyPhone: (raw.emergencyPhone || undefined) as string | undefined,
    nationality: (raw.nationality || undefined) as string | undefined,
    profileCompleted: Boolean(raw.profileCompleted),
    consentAcceptedAt: (raw.consentAcceptedAt || undefined) as string | undefined,
    consentSignatureDataUrl: (raw.consentSignatureDataUrl || undefined) as string | undefined,
    consentVersions: Array.isArray(raw.consentVersions)
      ? (raw.consentVersions as ConsentVersion[])
      : undefined,
  });
}

export function buildReservationCloudPayload(
  res: Reservation,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(res.id, 'res');
  const firebaseUid = res.firebaseUid ? sanitizeDocId(res.firebaseUid, 'user') : null;
  const dataMap: Record<string, unknown> = stripUndefinedDeep({ ...res }) as Record<
    string,
    unknown
  >;
  delete dataMap.id;
  delete dataMap.code;
  delete dataMap.userId;
  delete dataMap.firebaseUid;
  delete dataMap.email;
  delete dataMap.expeditionId;
  delete dataMap.status;
  delete dataMap.paymentStatus;
  delete dataMap.createdAt;

  const payload = stripUndefinedDeep({
    id: docId,
    code: clampString(res.code, 64, docId),
    userId: optString(res.userId, 128),
    firebaseUid,
    email: clampString(res.email, 160, '').toLowerCase(),
    expeditionId: clampString(res.expeditionId, 128, ''),
    status: clampString(res.status, 40, 'Pendiente de pago'),
    paymentStatus: clampString(res.paymentStatus, 40, 'Pendiente'),
    createdAt: clampString(res.createdAt, 40, new Date().toISOString()),
    data: dataMap,
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function unpackReservationFromCloud(raw: Record<string, unknown>): Reservation {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  const nested =
    cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)
      ? (cleaned.data as Record<string, unknown>)
      : {};
  const restTop = { ...cleaned };
  delete restTop.data;
  return {
    ...nested,
    ...restTop,
  } as unknown as Reservation;
}

export function buildOrderCloudPayload(
  order: Order,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(order.id, 'ord');
  const firebaseUid = order.firebaseUid ? sanitizeDocId(order.firebaseUid, 'user') : null;
  const dataMap: Record<string, unknown> = stripUndefinedDeep({ ...order }) as Record<
    string,
    unknown
  >;
  delete dataMap.id;
  delete dataMap.orderNumber;
  delete dataMap.userId;
  delete dataMap.firebaseUid;
  delete dataMap.email;
  delete dataMap.status;
  delete dataMap.paymentStatus;
  delete dataMap.totalCOP;
  delete dataMap.createdAt;

  const payload = stripUndefinedDeep({
    id: docId,
    orderNumber: clampString(order.orderNumber, 64, docId),
    userId: optString(order.userId, 128),
    firebaseUid,
    email: clampString(order.email, 160, '').toLowerCase(),
    status: clampString(order.status, 40, 'Confirmado'),
    paymentStatus: clampString(order.paymentStatus, 40, 'Pendiente'),
    totalCOP: finiteNumber(order.totalCOP, 0),
    createdAt: clampString(order.createdAt, 40, new Date().toISOString()),
    data: dataMap,
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function unpackOrderFromCloud(raw: Record<string, unknown>): Order {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  const nested =
    cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)
      ? (cleaned.data as Record<string, unknown>)
      : {};
  const restTop = { ...cleaned };
  delete restTop.data;
  return {
    ...nested,
    ...restTop,
  } as unknown as Order;
}

export function buildInquiryCloudPayload(
  inquiry: Inquiry,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(inquiry.id, 'inq');
  const firebaseUid = inquiry.firebaseUid ? sanitizeDocId(inquiry.firebaseUid, 'user') : null;
  const dataMap: Record<string, unknown> = stripUndefinedDeep({ ...inquiry }) as Record<
    string,
    unknown
  >;
  delete dataMap.id;
  delete dataMap.source;
  delete dataMap.firebaseUid;
  delete dataMap.email;
  delete dataMap.createdAt;

  const payload = stripUndefinedDeep({
    id: docId,
    source: inquiry.source === 'territorio' ? 'territorio' : 'soporte',
    firebaseUid,
    email: clampString(inquiry.email, 160, '').toLowerCase(),
    createdAt: clampString(inquiry.createdAt, 40, new Date().toISOString()),
    data: dataMap,
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function unpackInquiryFromCloud(raw: Record<string, unknown>): Inquiry {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  const nested =
    cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)
      ? (cleaned.data as Record<string, unknown>)
      : {};
  const restTop = { ...cleaned };
  delete restTop.data;
  return {
    ...nested,
    ...restTop,
  } as unknown as Inquiry;
}

export function buildGuestConsentCloudPayload(
  guest: GuestConsentProfile,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(guest.id || guest.documentKey, 'guest');
  const dataMap: Record<string, unknown> = stripUndefinedDeep({ ...guest }) as Record<
    string,
    unknown
  >;
  delete dataMap.id;
  delete dataMap.documentKey;

  const payload = stripUndefinedDeep({
    id: docId,
    documentKey: clampString(guest.documentKey, 64, docId),
    data: dataMap,
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function unpackGuestConsentFromCloud(raw: Record<string, unknown>): GuestConsentProfile {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  const nested =
    cleaned.data && typeof cleaned.data === 'object' && !Array.isArray(cleaned.data)
      ? (cleaned.data as Record<string, unknown>)
      : {};
  const restTop = { ...cleaned };
  delete restTop.data;
  return {
    ...nested,
    ...restTop,
  } as unknown as GuestConsentProfile;
}

export function buildWhatsappCampaignCloudPayload(
  campaign: EventWhatsappDispatch,
  uid: string,
  updatedAt: unknown
): { docId: string; payload: Record<string, unknown> } {
  const docId = sanitizeDocId(campaign.eventId, 'evt');
  const payload = stripUndefinedDeep({
    id: docId,
    eventId: clampString(campaign.eventId, 128, docId),
    messageText: clampString(campaign.messageText, 2500, ''),
    campaignUpdatedAt: clampString(campaign.updatedAt, 40, new Date().toISOString()),
    updatedByEmail: optString(campaign.updatedByEmail, 160),
    sentRecipients: safeArray(campaign.sentRecipients, 400),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt,
  });
  return { docId, payload };
}

export function unpackWhatsappCampaignFromCloud(
  raw: Record<string, unknown>
): EventWhatsappDispatch {
  const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
  return {
    eventId: String(cleaned.eventId || cleaned.id || ''),
    messageText: String(cleaned.messageText || ''),
    updatedAt: String(cleaned.campaignUpdatedAt || new Date().toISOString()),
    updatedByEmail:
      typeof cleaned.updatedByEmail === 'string' ? cleaned.updatedByEmail : undefined,
    sentRecipients: Array.isArray(cleaned.sentRecipients)
      ? (cleaned.sentRecipients as EventWhatsappDispatch['sentRecipients'])
      : [],
  };
}

