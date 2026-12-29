import { useEffect, useState } from 'react';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AdminAccount,
  AdminOverviewPayload,
  AdminRole,
  BlockedDocumentEntry,
  CommunityPost,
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
  StaffInvitation,
  StaffInvitationRole,
  StaffInvitationStatus,
  UserReview,
} from '../types/tribu';
import { PRIMARY_ADMIN_EMAIL } from './adminPermissions';
import {
  buildCloudMediaRef,
  buildCloudReceiptRef,
  buildExpeditionPayload,
  buildGuestConsentCloudPayload,
  buildGuidePayload,
  buildInquiryCloudPayload,
  buildOrderCloudPayload,
  buildPostPayload,
  buildProductPayload,
  buildReservationCloudPayload,
  buildReviewPayload,
  buildSiteSettingsPayload,
  buildUserProfilePayload,
  buildWhatsappCampaignCloudPayload,
  CLOUD_COLLECTION_SECTIONS,
  EMPTY_DELETED_RECORD_IDS,
  extractCloudMediaId,
  extractCloudReceiptId,
  extractFirestoreTimestampMs,
  isCloudMediaRef,
  isCloudReceiptRef,
  mergeDeletedRecordIds,
  normalizeForCloudDiff,
  sanitizeDocId,
  sortCloudDocsByOrder,
  stripCloudMetaFields,
  unpackExpeditionFromCloud,
  unpackGuestConsentFromCloud,
  unpackInquiryFromCloud,
  unpackOrderFromCloud,
  unpackReservationFromCloud,
  unpackUserProfileFromCloud,
  unpackWhatsappCampaignFromCloud,
  type CloudSiteStateSnapshot,
  type DeletedRecordIds,
  type DeletedRecordKind,
  type LocalSiteStateSnapshot,
  type SectionTimestamps,
} from './cloudSyncHelpers';

export type CloudSyncState = 'idle' | 'saving' | 'saved' | 'needs_google' | 'error';

export interface CloudSyncStatus {
  state: CloudSyncState;
  lastSavedAt: string | null;
  errorMessage: string | null;
}

const MAX_CLOUD_DATA_URL_LEN = 440_000;
const MAX_CLOUD_SIZE_BYTES = 360_000;
const WRITE_CONCURRENCY = 4;

// Session-wide media resolution cache to keep Firestore reads to 1 per mediaId per session
const mediaCache = new Map<string, string>();
const inFlightMedia = new Map<string, Promise<string | null>>();
const receiptCache = new Map<string, string>();
const inFlightReceipts = new Map<string, Promise<string | null>>();

const FIRESTORE_SYNC_DISABLED_BY_ENV =
  String(import.meta.env?.VITE_DISABLE_FIRESTORE_SYNC || '').toLowerCase() === 'true';
let firestoreQuotaExhausted = false;

function isQuotaError(error: unknown): boolean {
  const msg = String(
    error instanceof Error ? error.message : typeof error === 'object' && error ? JSON.stringify(error) : error
  ).toLowerCase();
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units')
  );
}

export function isFirestoreSyncDisabled(): boolean {
  return FIRESTORE_SYNC_DISABLED_BY_ENV || firestoreQuotaExhausted;
}

export function canWriteToCloud(): boolean {
  if (isFirestoreSyncDisabled()) return false;
  const user = auth.currentUser;
  return Boolean(user && user.uid && user.emailVerified);
}

export function getActiveFirebaseEmail(): string | null {
  return auth.currentUser?.email || null;
}

function assertCloudWriter(): string {
  const user = auth.currentUser;
  if (!user || !user.uid || !user.emailVerified) {
    throw new Error('Conecta tu cuenta de Google verificada para guardar cambios en la nube.');
  }
  return user.uid;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

const LEGACY_SITE_STATE_CACHE_KEY = 'narino_tribu_cloud_site_cache_v1';
const SITE_STATE_CACHE_KEY = 'narino_tribu_cloud_site_cache_v2';
const SITE_STATE_CACHE_TTL_MS = 5 * 60 * 1000;
const MEDIA_SESSION_CACHE_PREFIX = 'nt_media_v1_';

const LEGACY_STARTER_PAST_EXCURSION_TITLES = new Set([
  'amanecer comunitario · isla la corota',
  'amanecer comunitario isla la corota',
  'travesia de paramo · frailejones del galeras',
  'travesia de paramo frailejones del galeras',
  'expedicion aviturismo · bosque de niebla',
  'expedicion aviturismo bosque de niebla',
]);

const LEGACY_DELETED_STARTER_IMAGE_SUBSTRINGS = [
  'exp_bosque_niebla_1796165937937.jpg',
  'exp_canyon_guaitara_1796165939107.jpg',
  'shop_ruana_andina_1796165940532.jpg',
];

const LEGACY_STARTER_EXPEDITION_SLUGS = new Set([
  'sendero-frailejones-galeras',
  'cumbre-laguna-verde-azufral',
  'travesia-laguna-la-cocha-corota',
  'inmersion-bosque-niebla-nambi',
  'ruta-terrazas-canon-guaitara',
]);

function normalizeLegacyTitle(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLegacyStarterPastExcursion(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const rec = item as Record<string, unknown>;
  const titleNorm = normalizeLegacyTitle(rec.title);
  if (LEGACY_STARTER_PAST_EXCURSION_TITLES.has(titleNorm)) return true;
  const img = String(rec.imageUrl || '').toLowerCase();
  if (img && LEGACY_DELETED_STARTER_IMAGE_SUBSTRINGS.some((part) => img.includes(part))) {
    return true;
  }
  return false;
}

function sanitizeLegacyStarterSnapshot(snapshot: CloudSiteStateSnapshot): CloudSiteStateSnapshot {
  const nextSiteConfig = snapshot.siteConfig?.about?.pastExcursions
    ? {
        ...snapshot.siteConfig,
        about: {
          ...snapshot.siteConfig.about,
          pastExcursions: snapshot.siteConfig.about.pastExcursions.filter(
            (item) => !isLegacyStarterPastExcursion(item)
          ),
        },
      }
    : snapshot.siteConfig;

  const nextExpeditions = Array.isArray(snapshot.expeditions)
    ? snapshot.expeditions.filter((exp) => {
        const slug = String(exp?.slug || '').trim().toLowerCase();
        return !LEGACY_STARTER_EXPEDITION_SLUGS.has(slug);
      })
    : snapshot.expeditions;

  const nextGuides = Array.isArray(snapshot.guides)
    ? snapshot.guides.map((guide) => ({
        ...guide,
        expeditionSlugs: Array.isArray(guide.expeditionSlugs)
          ? guide.expeditionSlugs.filter(
              (slug) => !LEGACY_STARTER_EXPEDITION_SLUGS.has(String(slug || '').trim().toLowerCase())
            )
          : [],
      }))
    : snapshot.guides;

  return {
    ...snapshot,
    siteConfig: nextSiteConfig,
    expeditions: nextExpeditions,
    guides: nextGuides,
  };
}

let siteStateMemoryCache: { snapshot: CloudSiteStateSnapshot; cachedAt: number } | null = null;
let inFlightSiteState: Promise<CloudSiteStateSnapshot> | null = null;

function purgeLegacySiteStateCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_SITE_STATE_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

purgeLegacySiteStateCache();

function readSiteStateStorageCache(): { snapshot: CloudSiteStateSnapshot; cachedAt: number } | null {
  purgeLegacySiteStateCache();
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SITE_STATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { snapshot?: CloudSiteStateSnapshot; cachedAt?: number };
    if (!parsed || typeof parsed.cachedAt !== 'number' || !parsed.snapshot?.hasCloudData) {
      return null;
    }
    return {
      snapshot: sanitizeLegacyStarterSnapshot(parsed.snapshot),
      cachedAt: parsed.cachedAt,
    };
  } catch {
    return null;
  }
}

function writeSiteStateStorageCache(snapshot: CloudSiteStateSnapshot): void {
  if (!snapshot.hasCloudData) return;
  const sanitized = sanitizeLegacyStarterSnapshot(snapshot);
  const entry = { snapshot: sanitized, cachedAt: Date.now() };
  siteStateMemoryCache = entry;
  purgeLegacySiteStateCache();
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SITE_STATE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export function invalidateCloudSiteStateCache(): void {
  siteStateMemoryCache = null;
  purgeLegacySiteStateCache();
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SITE_STATE_CACHE_KEY);
  } catch {
    // Ignore
  }
}

export function readCachedCloudSiteState(): CloudSiteStateSnapshot | null {
  if (siteStateMemoryCache?.snapshot.hasCloudData) {
    return sanitizeLegacyStarterSnapshot(siteStateMemoryCache.snapshot);
  }
  const stored = readSiteStateStorageCache();
  if (stored?.snapshot.hasCloudData) {
    siteStateMemoryCache = stored;
    return stored.snapshot;
  }
  return null;
}

export async function loadCloudSiteState(options?: {
  forceRefresh?: boolean;
}): Promise<CloudSiteStateSnapshot> {
  const empty: CloudSiteStateSnapshot = {
    hasCloudData: false,
    siteConfig: null,
    expeditions: null,
    guides: null,
    products: null,
    posts: null,
    reviews: null,
    updatedAtBySection: {},
  };

  if (isFirestoreSyncDisabled()) {
    return empty;
  }

  if (!options?.forceRefresh) {
    if (
      siteStateMemoryCache &&
      siteStateMemoryCache.snapshot.hasCloudData &&
      Date.now() - siteStateMemoryCache.cachedAt < SITE_STATE_CACHE_TTL_MS
    ) {
      return siteStateMemoryCache.snapshot;
    }
    const stored = readSiteStateStorageCache();
    if (stored && Date.now() - stored.cachedAt < SITE_STATE_CACHE_TTL_MS) {
      siteStateMemoryCache = stored;
      return stored.snapshot;
    }
  }

  if (inFlightSiteState) {
    return inFlightSiteState;
  }

  const runFetch = (async (): Promise<CloudSiteStateSnapshot> => {
    try {
    const [settingsSnap, expSnap, guidesSnap, prodSnap, postsSnap, revSnap] = await Promise.all([
      getDoc(doc(db, 'site_settings', 'main')).catch((err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'site_settings/main');
        } catch {
          return null;
        }
      }),
      getDocs(query(collection(db, 'expeditions'), where('published', '==', true), limit(100))).catch(
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'expeditions');
          } catch {
            return null;
          }
        }
      ),
      getDocs(query(collection(db, 'guides'), where('published', '==', true), limit(100))).catch(
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'guides');
          } catch {
            return null;
          }
        }
      ),
      getDocs(query(collection(db, 'products'), where('published', '==', true), limit(100))).catch(
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'products');
          } catch {
            return null;
          }
        }
      ),
      getDocs(query(collection(db, 'posts'), where('published', '==', true), limit(100))).catch(
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'posts');
          } catch {
            return null;
          }
        }
      ),
      getDocs(query(collection(db, 'reviews'), where('published', '==', true), limit(100))).catch(
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'reviews');
          } catch {
            return null;
          }
        }
      ),
    ]);

    const updatedAtBySection: SectionTimestamps = {};
    const syncedCollections = new Set<string>();
    let settingsTs = 0;

    let siteConfig: SiteConfig | null = null;
    if (settingsSnap && settingsSnap.exists()) {
      const raw = settingsSnap.data() as Record<string, unknown>;
      settingsTs = extractFirestoreTimestampMs(raw.updatedAt);
      if (settingsTs > 0) updatedAtBySection.siteConfig = settingsTs;
      if (Array.isArray(raw.syncedCollections)) {
        for (const item of raw.syncedCollections) {
          if (typeof item === 'string' && item.trim()) {
            syncedCollections.add(item.trim());
          }
        }
      }
      const cleaned = stripCloudMetaFields(raw) as Record<string, unknown>;
      delete cleaned.id;
      delete cleaned.syncedCollections;
      siteConfig = cleaned as unknown as SiteConfig;
    }

    const extractList = <T,>(
      snap: typeof expSnap,
      sectionKey: keyof SectionTimestamps,
      mapper?: (raw: Record<string, unknown>) => T
    ): T[] | null => {
      if (!snap) return null;
      if (snap.empty) {
        if (syncedCollections.has(sectionKey)) {
          if (settingsTs > 0) updatedAtBySection[sectionKey] = settingsTs;
          return [];
        }
        return null;
      }
      let maxTs = 0;
      const rows = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const ts = extractFirestoreTimestampMs(data.updatedAt);
        if (ts > maxTs) maxTs = ts;
        return {
          id: d.id,
          ...data,
        };
      });
      if (maxTs > 0) updatedAtBySection[sectionKey] = maxTs;
      return sortCloudDocsByOrder(rows).map((r) =>
        mapper ? mapper(r) : (stripCloudMetaFields(r) as unknown as T)
      );
    };

    const expeditions = extractList<Expedition>(expSnap, 'expeditions', unpackExpeditionFromCloud);
    const guides = extractList<Guide>(guidesSnap, 'guides');
    const products = extractList<Product>(prodSnap, 'products');
    const posts = extractList<CommunityPost>(postsSnap, 'posts');
    const reviews = extractList<UserReview>(revSnap, 'reviews');

    const hasCloudData = Boolean(
      siteConfig ||
        expeditions !== null ||
        guides !== null ||
        products !== null ||
        posts !== null ||
        reviews !== null
    );

    const snapshot: CloudSiteStateSnapshot = {
      hasCloudData,
      siteConfig,
      expeditions,
      guides,
      products,
      posts,
      reviews,
      updatedAtBySection,
    };

    if (hasCloudData) {
      const sanitized = sanitizeLegacyStarterSnapshot(snapshot);
      writeSiteStateStorageCache(sanitized);
      return sanitized;
    }

    return readCachedCloudSiteState() || empty;
  } catch {
    return readCachedCloudSiteState() || empty;
  } finally {
    inFlightSiteState = null;
  }
  })();

  inFlightSiteState = runFetch;
  return runFetch;
}

export async function saveSiteConfigToCloud(
  cfg: SiteConfig,
  syncedCollections?: string[]
): Promise<void> {
  const uid = assertCloudWriter();
  const payload = buildSiteSettingsPayload(
    cfg,
    uid,
    serverTimestamp(),
    syncedCollections ?? [...CLOUD_COLLECTION_SECTIONS]
  );
  try {
    await setDoc(doc(db, 'site_settings', 'main'), payload);
    invalidateCloudSiteStateCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'site_settings/main');
  }
}

/**
 * Syncs a collection to Firestore using per-document setDoc/deleteDoc calls instead of
 * a single multi-document writeBatch. This ensures every request evaluates rules for only
 * one document, preventing Firestore's 1,000-expression per-request rule ceiling from
 * rejecting large batches (e.g. expeditions with 36 validated fields).
 */
async function syncCollectionToCloud<T>(
  collectionName: string,
  items: T[],
  builder: (
    item: T,
    orderIndex: number,
    uid: string,
    updatedAt: unknown
  ) => { docId: string; payload: Record<string, unknown> },
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  const uid = assertCloudWriter();
  const colRef = collection(db, collectionName);
  const forceWriteAll = Boolean(options?.forceWriteAll);

  const existingNormalized = new Map<string, string>();
  try {
    const existingSnap = await getDocs(query(colRef, limit(100)));
    for (const d of existingSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      existingNormalized.set(d.id, normalizeForCloudDiff({ id: d.id, ...data }));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }

  const nextDocs = items.slice(0, 100).map((item, idx) =>
    builder(item, idx, uid, serverTimestamp())
  );
  const nextIdSet = new Set(nextDocs.map((d) => d.docId));
  const idsToDelete = Array.from(existingNormalized.keys()).filter((id) => !nextIdSet.has(id));

  type WriteOp =
    | { kind: 'set'; docId: string; payload: Record<string, unknown> }
    | { kind: 'delete'; docId: string };

  const ops: WriteOp[] = [];
  for (const d of nextDocs) {
    const prevHash = existingNormalized.get(d.docId);
    const nextHash = normalizeForCloudDiff(d.payload);
    if (forceWriteAll || prevHash === undefined || prevHash !== nextHash) {
      ops.push({ kind: 'set', docId: d.docId, payload: d.payload });
    }
  }
  for (const docId of idsToDelete) {
    ops.push({ kind: 'delete', docId });
  }

  await runWithConcurrency(ops, WRITE_CONCURRENCY, async (op) => {
    const ref = doc(db, collectionName, op.docId);
    try {
      if (op.kind === 'set') {
        await setDoc(ref, op.payload);
      } else {
        await deleteDoc(ref);
      }
    } catch (error) {
      handleFirestoreError(
        error,
        op.kind === 'set' ? OperationType.WRITE : OperationType.DELETE,
        `${collectionName}/${op.docId}`
      );
    }
  });
  invalidateCloudSiteStateCache();
}

export async function syncExpeditionsToCloud(
  expeditions: Expedition[],
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  await syncCollectionToCloud('expeditions', expeditions, buildExpeditionPayload, options);
}

export async function syncGuidesToCloud(
  guides: Guide[],
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  await syncCollectionToCloud('guides', guides, buildGuidePayload, options);
}

export async function syncProductsToCloud(
  products: Product[],
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  await syncCollectionToCloud('products', products, buildProductPayload, options);
}

export async function syncPostsToCloud(
  posts: CommunityPost[],
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  await syncCollectionToCloud('posts', posts, buildPostPayload, options);
}

export async function syncReviewsToCloud(
  reviews: UserReview[],
  options?: { forceWriteAll?: boolean }
): Promise<void> {
  await syncCollectionToCloud('reviews', reviews, buildReviewPayload, options);
}

export async function saveAllSiteStateToCloud(snapshot: LocalSiteStateSnapshot): Promise<void> {
  assertCloudWriter();
  const opts = { forceWriteAll: true };
  await Promise.all([
    saveSiteConfigToCloud(snapshot.siteConfig, [...CLOUD_COLLECTION_SECTIONS]),
    syncExpeditionsToCloud(snapshot.expeditions, opts),
    syncGuidesToCloud(snapshot.guides, opts),
    syncProductsToCloud(snapshot.products, opts),
    syncPostsToCloud(snapshot.posts, opts),
    syncReviewsToCloud(snapshot.reviews, opts),
  ]);
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.max(1, Math.floor((b64.length * 3) / 4));
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo procesar la imagen para guardarla en la nube.'));
    img.src = src;
  });
}

export async function compressImageForCloud(
  dataUrl: string,
  preferredMimeType: string
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; sizeBytes: number }> {
  const normalizedMime =
    preferredMimeType === 'image/png' || preferredMimeType === 'image/webp'
      ? preferredMimeType
      : 'image/jpeg';

  const currentBytes = estimateBase64Bytes(dataUrl);
  if (dataUrl.length <= MAX_CLOUD_DATA_URL_LEN && currentBytes <= MAX_CLOUD_SIZE_BYTES) {
    return { dataUrl, mimeType: normalizedMime, sizeBytes: currentBytes };
  }

  const img = await loadImageElement(dataUrl);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de compresión de imagen.');
  }

  const maxDims = [1280, 960, 760, 580];
  const qualities = [0.82, 0.72, 0.62, 0.52];
  const outputMime: 'image/webp' | 'image/jpeg' =
    normalizedMime === 'image/png' ? 'image/webp' : 'image/jpeg';

  for (const maxDim of maxDims) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const q of qualities) {
      const encoded = canvas.toDataURL(outputMime, q);
      const bytes = estimateBase64Bytes(encoded);
      const actualMime: 'image/jpeg' | 'image/png' | 'image/webp' = encoded.startsWith(
        'data:image/webp'
      )
        ? 'image/webp'
        : encoded.startsWith('data:image/png')
        ? 'image/png'
        : 'image/jpeg';

      if (encoded.length <= MAX_CLOUD_DATA_URL_LEN && bytes <= MAX_CLOUD_SIZE_BYTES) {
        return { dataUrl: encoded, mimeType: actualMime, sizeBytes: bytes };
      }
    }
  }

  const fallback = canvas.toDataURL('image/jpeg', 0.45);
  return {
    dataUrl: fallback.slice(0, MAX_CLOUD_DATA_URL_LEN),
    mimeType: 'image/jpeg',
    sizeBytes: Math.min(MAX_CLOUD_SIZE_BYTES, estimateBase64Bytes(fallback)),
  };
}

export async function uploadImageToCloudMedia(
  rawDataUrl: string,
  filename: string,
  mimeType: string
): Promise<string> {
  const uid = assertCloudWriter();
  const normalizedDataUrl = normalizeImageInputDataUrl(rawDataUrl, mimeType);
  const compressed = await compressImageForCloud(normalizedDataUrl, mimeType);
  const rand = Math.random().toString(36).slice(2, 8);
  const mediaId = sanitizeDocId(`img_${Date.now().toString(36)}_${rand}`, 'img');
  const safeFilename = (filename || 'imagen.jpg').trim().slice(0, 160) || 'imagen.jpg';

  const payload = {
    id: mediaId,
    filename: safeFilename,
    mimeType: compressed.mimeType,
    kind: 'image',
    dataUrl: compressed.dataUrl,
    sizeBytes: compressed.sizeBytes,
    uploadedBy: sanitizeDocId(uid, 'admin'),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'site_media', mediaId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `site_media/${mediaId}`);
  }

  mediaCache.set(mediaId, compressed.dataUrl);
  return buildCloudMediaRef(mediaId);
}

/**
 * Collects every media URL actively referenced across site configuration,
 * expeditions (including media galleries), guides, products, and community posts.
 * Intentionally excludes receipts/reservations/orders/users so attendee records are never affected.
 */
export function collectReferencedMediaUrls(state: {
  siteConfig?: Partial<SiteConfig> | null;
  expeditions?: Expedition[] | null;
  guides?: Guide[] | null;
  products?: Product[] | null;
  posts?: CommunityPost[] | null;
}): Set<string> {
  const refs = new Set<string>();
  const add = (val: unknown) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) refs.add(trimmed);
    }
  };

  const cfg = state.siteConfig;
  if (cfg) {
    add(cfg.logoUrl);
    add(cfg.backgroundMediaUrl);
    if (Array.isArray(cfg.audioTracks)) {
      for (const track of cfg.audioTracks) {
        add(track?.url);
      }
    }
    if (cfg.about) {
      add(cfg.about.rntCertificateImageUrl);
      if (Array.isArray(cfg.about.pastExcursions)) {
        for (const pe of cfg.about.pastExcursions) {
          add(pe?.imageUrl);
          add(pe?.videoUrl);
        }
      }
    }
  }

  if (Array.isArray(state.expeditions)) {
    for (const exp of state.expeditions) {
      add(exp?.imageUrl);
      add(exp?.videoUrl);
      if (Array.isArray(exp?.mediaGallery)) {
        for (const item of exp.mediaGallery) {
          add(item?.url);
        }
      }
    }
  }

  if (Array.isArray(state.guides)) {
    for (const g of state.guides) {
      add(g?.photoUrl);
    }
  }

  if (Array.isArray(state.products)) {
    for (const p of state.products) {
      add(p?.imageUrl);
    }
  }

  if (Array.isArray(state.posts)) {
    for (const post of state.posts) {
      add(post?.imageUrl);
      add(post?.videoUrl);
      add(post?.audioUrl);
    }
  }

  return refs;
}

/**
 * Deletes a single `tribu-media://` asset from Firestore `site_media` and local caches.
 * Never touches `receipt_media` or any reservation/order/user document.
 */
export async function deleteCloudMediaByUrl(url: string | null | undefined): Promise<boolean> {
  if (!url || !isCloudMediaRef(url)) return false;
  if (!canWriteToCloud()) return false;
  const mediaId = extractCloudMediaId(url);
  if (!mediaId) return false;

  try {
    await deleteDoc(doc(db, 'site_media', mediaId));
    mediaCache.delete(mediaId);
    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.removeItem(`${MEDIA_SESSION_CACHE_PREFIX}${mediaId}`);
      } catch {
        // Ignore sessionStorage errors
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes any previously referenced `tribu-media://` asset that is no longer referenced
 * anywhere in the updated site state.
 */
export async function pruneReplacedCloudMedia(
  previousUrls: Array<string | null | undefined>,
  nextReferencedUrls: Set<string>
): Promise<number> {
  if (!canWriteToCloud()) return 0;
  const uniqueOrphans = new Set<string>();
  for (const raw of previousUrls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || !isCloudMediaRef(trimmed)) continue;
    if (!nextReferencedUrls.has(trimmed)) {
      uniqueOrphans.add(trimmed);
    }
  }
  let deleted = 0;
  for (const url of uniqueOrphans) {
    const ok = await deleteCloudMediaByUrl(url);
    if (ok) deleted += 1;
  }
  return deleted;
}

export async function resolveCloudMediaUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (!isCloudMediaRef(url)) return url;

  const mediaId = extractCloudMediaId(url);
  if (!mediaId) return null;

  const cached = mediaCache.get(mediaId);
  if (cached) return cached;

  if (isFirestoreSyncDisabled()) return null;

  if (typeof sessionStorage !== 'undefined') {
    try {
      const stored = sessionStorage.getItem(`${MEDIA_SESSION_CACHE_PREFIX}${mediaId}`);
      if (stored && stored.startsWith('data:image/')) {
        mediaCache.set(mediaId, stored);
        return stored;
      }
    } catch {
      // Ignore storage errors
    }
  }

  const pending = inFlightMedia.get(mediaId);
  if (pending) return pending;

  const fetchPromise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'site_media', mediaId));
      if (!snap.exists()) return null;
      const data = snap.data() as { dataUrl?: unknown };
      if (typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:image/')) {
        mediaCache.set(mediaId, data.dataUrl);
        if (typeof sessionStorage !== 'undefined') {
          try {
            sessionStorage.setItem(`${MEDIA_SESSION_CACHE_PREFIX}${mediaId}`, data.dataUrl);
          } catch {
            // Ignore sessionStorage quota errors
          }
        }
        return data.dataUrl;
      }
      return null;
    } catch (error) {
      if (isQuotaError(error)) {
        firestoreQuotaExhausted = true;
      }
      try {
        handleFirestoreError(error, OperationType.GET, `site_media/${mediaId}`);
      } catch {
        return null;
      }
    } finally {
      inFlightMedia.delete(mediaId);
    }
  })();

  inFlightMedia.set(mediaId, fetchPromise);
  return fetchPromise;
}

export function useResolvedMediaState(url: string | null | undefined): {
  src: string;
  pending: boolean;
} {
  const [state, setState] = useState<{ src: string; pending: boolean }>(() => {
    if (!url) return { src: '', pending: false };
    if (!isCloudMediaRef(url)) return { src: url, pending: false };
    const id = extractCloudMediaId(url);
    const cached = id ? mediaCache.get(id) : undefined;
    if (cached) return { src: cached, pending: false };
    if (isFirestoreSyncDisabled()) return { src: '', pending: false };
    return { src: '', pending: true };
  });

  useEffect(() => {
    if (!url) {
      setState({ src: '', pending: false });
      return;
    }
    if (!isCloudMediaRef(url)) {
      setState({ src: url, pending: false });
      return;
    }

    const id = extractCloudMediaId(url);
    if (id && mediaCache.has(id)) {
      setState({ src: mediaCache.get(id) || '', pending: false });
      return;
    }
    if (isFirestoreSyncDisabled()) {
      setState({ src: '', pending: false });
      return;
    }

    let cancelled = false;
    setState({ src: '', pending: true });
    void resolveCloudMediaUrl(url).then((dataUrl) => {
      if (!cancelled) {
        setState({ src: dataUrl || '', pending: false });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return state;
}

export function useResolvedMediaUrl(url: string | null | undefined): string {
  return useResolvedMediaState(url).src;
}

function normalizeImageInputDataUrl(rawDataOrBase64: string, mimeType: string): string {
  const clean = String(rawDataOrBase64 || '').trim();
  if (clean.startsWith('data:')) return clean;
  const safeMime =
    mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';
  return `data:${safeMime};base64,${clean}`;
}

function mapFirestoreSaveError(error: unknown, fallbackLabel: string): string {
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const message = error instanceof Error ? error.message : String(error || '');
  const lower = `${code} ${message}`.toLowerCase();
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return `La base de datos en la nube alcanzó su límite temporal de escritura. Intenta de nuevo en unos minutos al guardar ${fallbackLabel}.`;
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `No se tienen permisos para guardar ${fallbackLabel} en la nube. Cierra sesión, vuelve a ingresar con Google e inténtalo de nuevo.`;
  }
  if (lower.includes('exceeds the maximum allowed size') || lower.includes('larger than')) {
    return `Los datos de ${fallbackLabel} superan el tamaño máximo permitido (1 MB). Intenta con una firma o archivo más liviano.`;
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return `Sin conexión con la base de datos en la nube. Verifica tu internet e intenta guardar ${fallbackLabel} nuevamente.`;
  }
  return `No se pudo guardar ${fallbackLabel} en la nube. Intenta nuevamente.`;
}

export async function saveUserProfileToCloud(
  user: MemberUser,
  options?: { strict?: boolean }
): Promise<void> {
  const strict = Boolean(options?.strict);
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid) {
    if (strict) {
      throw new Error(
        'Tu sesión con Google no está activa. Vuelve a iniciar sesión e inténtalo de nuevo.'
      );
    }
    return;
  }
  if (!fbUser.emailVerified) {
    if (strict) {
      throw new Error(
        'Verifica tu correo electrónico de Google antes de guardar tu perfil y consentimiento.'
      );
    }
    return;
  }
  const targetUid = sanitizeDocId(fbUser.uid, 'user');
  const userDocRef = doc(db, 'users', targetUid);
  const updatedAtIso = new Date().toISOString();
  const payload = buildUserProfilePayload(user, targetUid, updatedAtIso);
  try {
    await setDoc(userDocRef, payload);
  } catch (error) {
    const code =
      typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (code === 'permission-denied') {
      try {
        const existingSnap = await getDoc(userDocRef);
        if (existingSnap.exists()) {
          const existingRole =
            existingSnap.data()?.role === 'admin' ? 'admin' : 'member';
          if (existingRole !== payload.role) {
            await setDoc(userDocRef, { ...payload, role: existingRole });
            return;
          }
        }
      } catch {
        // Fall through to report the original error clearly.
      }
    }
    if (strict) {
      throw new Error(mapFirestoreSaveError(error, 'tu perfil y consentimiento'));
    }
    console.warn('No se pudo guardar el perfil de usuario en Firestore:', error);
  }
}

export async function loadUserProfileFromCloud(
  uid?: string | null
): Promise<MemberUser | null> {
  const targetUid = sanitizeDocId(uid || auth.currentUser?.uid || '', '');
  if (!targetUid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', targetUid));
    if (!snap.exists()) return null;
    return unpackUserProfileFromCloud({
      uid: snap.id,
      ...(snap.data() as Record<string, unknown>),
    });
  } catch {
    return null;
  }
}

export async function uploadReceiptToCloudMedia(
  rawDataOrBase64: string,
  filename: string,
  mimeType: string
): Promise<string | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid || !fbUser.emailVerified) return null;
  try {
    const dataUrl = normalizeImageInputDataUrl(rawDataOrBase64, mimeType);
    const compressed = await compressImageForCloud(dataUrl, mimeType);
    const rand = Math.random().toString(36).slice(2, 8);
    const mediaId = sanitizeDocId(`rcpt_${Date.now().toString(36)}_${rand}`, 'rcpt');
    const safeFilename = (filename || 'comprobante.jpg').trim().slice(0, 160) || 'comprobante.jpg';

    const payload = {
      id: mediaId,
      filename: safeFilename,
      mimeType: compressed.mimeType,
      kind: 'image',
      dataUrl: compressed.dataUrl,
      sizeBytes: compressed.sizeBytes,
      uploadedBy: sanitizeDocId(fbUser.uid, 'user'),
      createdAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'receipt_media', mediaId), payload);
    receiptCache.set(mediaId, compressed.dataUrl);
    return buildCloudReceiptRef(mediaId);
  } catch (error) {
    console.warn('No se pudo respaldar el comprobante en Firestore:', error);
    return null;
  }
}

export async function resolveCloudReceiptUrl(
  url: string | null | undefined
): Promise<string | null> {
  if (!url) return null;
  if (!isCloudReceiptRef(url)) return url;

  const mediaId = extractCloudReceiptId(url);
  if (!mediaId) return null;

  const cached = receiptCache.get(mediaId);
  if (cached) return cached;

  const pending = inFlightReceipts.get(mediaId);
  if (pending) return pending;

  const fetchPromise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'receipt_media', mediaId));
      if (!snap.exists()) return null;
      const data = snap.data() as { dataUrl?: unknown };
      if (typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:image/')) {
        receiptCache.set(mediaId, data.dataUrl);
        return data.dataUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightReceipts.delete(mediaId);
    }
  })();

  inFlightReceipts.set(mediaId, fetchPromise);
  return fetchPromise;
}

export function useResolvedReceiptUrl(
  primaryUrl: string | null | undefined,
  fallbackCloudUrl?: string | null
): { src: string; onError: () => void } {
  const [fallbackMode, setFallbackMode] = useState(false);
  const [resolvedCloud, setResolvedCloud] = useState<string>(() => {
    const candidate = isCloudReceiptRef(primaryUrl) ? primaryUrl : fallbackCloudUrl;
    if (!candidate) return '';
    if (!isCloudReceiptRef(candidate)) return candidate;
    const id = extractCloudReceiptId(candidate);
    return (id && receiptCache.get(id)) || '';
  });

  useEffect(() => {
    setFallbackMode(false);
  }, [primaryUrl, fallbackCloudUrl]);

  useEffect(() => {
    const targetRef = isCloudReceiptRef(primaryUrl)
      ? primaryUrl
      : fallbackMode && fallbackCloudUrl
      ? fallbackCloudUrl
      : null;

    if (!targetRef) {
      setResolvedCloud('');
      return;
    }

    if (!isCloudReceiptRef(targetRef)) {
      setResolvedCloud(targetRef);
      return;
    }

    const id = extractCloudReceiptId(targetRef);
    if (id && receiptCache.has(id)) {
      setResolvedCloud(receiptCache.get(id) || '');
      return;
    }

    let cancelled = false;
    void resolveCloudReceiptUrl(targetRef).then((dataUrl) => {
      if (!cancelled) {
        setResolvedCloud(dataUrl || '');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [primaryUrl, fallbackCloudUrl, fallbackMode]);

  const effectiveSrc = isCloudReceiptRef(primaryUrl)
    ? resolvedCloud
    : fallbackMode && fallbackCloudUrl
    ? resolvedCloud || fallbackCloudUrl
    : primaryUrl || resolvedCloud || '';

  return {
    src: effectiveSrc,
    onError: () => {
      if (!fallbackMode && fallbackCloudUrl && !isCloudReceiptRef(primaryUrl)) {
        setFallbackMode(true);
      }
    },
  };
}

export async function saveReservationToCloud(
  reservation: Reservation,
  options?: { strict?: boolean }
): Promise<void> {
  const strict = Boolean(options?.strict);
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid) {
    if (strict) {
      throw new Error('Tu sesión con Google no está activa. Vuelve a iniciar sesión e inténtalo de nuevo.');
    }
    return;
  }
  if (!fbUser.emailVerified) {
    if (strict) {
      throw new Error('Verifica tu correo electrónico de Google antes de confirmar la reserva.');
    }
    return;
  }
  const enriched: Reservation = {
    ...reservation,
    firebaseUid: reservation.firebaseUid || fbUser.uid,
  };
  const { docId, payload } = buildReservationCloudPayload(
    enriched,
    fbUser.uid,
    serverTimestamp()
  );
  try {
    await setDoc(doc(db, 'reservations', docId), payload);
  } catch (error) {
    if (strict) {
      throw new Error(mapFirestoreSaveError(error, 'la reserva'));
    }
    console.warn(`No se pudo guardar la reserva ${docId} en Firestore:`, error);
  }
}

export async function saveOrderToCloud(
  order: Order,
  options?: { strict?: boolean }
): Promise<void> {
  const strict = Boolean(options?.strict);
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid) {
    if (strict) {
      throw new Error('Tu sesión con Google no está activa. Vuelve a iniciar sesión e inténtalo de nuevo.');
    }
    return;
  }
  if (!fbUser.emailVerified) {
    if (strict) {
      throw new Error('Verifica tu correo electrónico de Google antes de confirmar el pedido.');
    }
    return;
  }
  const enriched: Order = {
    ...order,
    firebaseUid: order.firebaseUid || fbUser.uid,
  };
  const { docId, payload } = buildOrderCloudPayload(enriched, fbUser.uid, serverTimestamp());
  try {
    await setDoc(doc(db, 'orders', docId), payload);
  } catch (error) {
    if (strict) {
      throw new Error(mapFirestoreSaveError(error, 'el pedido'));
    }
    console.warn(`No se pudo guardar el pedido ${docId} en Firestore:`, error);
  }
}

export async function saveInquiryToCloud(inquiry: Inquiry): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid || !fbUser.emailVerified) return;
  const enriched: Inquiry = {
    ...inquiry,
    firebaseUid: inquiry.firebaseUid || fbUser.uid,
  };
  const { docId, payload } = buildInquiryCloudPayload(enriched, fbUser.uid, serverTimestamp());
  try {
    await setDoc(doc(db, 'inquiries', docId), payload);
  } catch (error) {
    console.warn(`No se pudo guardar la consulta ${docId} en Firestore:`, error);
  }
}

export async function saveWhatsappCampaignToCloud(
  dispatch: EventWhatsappDispatch
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid || !fbUser.emailVerified) return;
  const { docId, payload } = buildWhatsappCampaignCloudPayload(
    dispatch,
    fbUser.uid,
    serverTimestamp()
  );
  try {
    await setDoc(doc(db, 'whatsapp_campaigns', docId), payload);
  } catch (error) {
    console.warn(`No se pudo guardar campaña WhatsApp ${docId} en Firestore:`, error);
  }
}

const TOMBSTONE_COLLECTION_MAP: Partial<Record<DeletedRecordKind, string>> = {
  reservations: 'reservations',
  orders: 'orders',
  inquiries: 'inquiries',
  expeditions: 'expeditions',
  guides: 'guides',
  products: 'products',
  posts: 'posts',
  reviews: 'reviews',
};

export async function recordAdminTombstoneInCloud(
  kind: DeletedRecordKind,
  id: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.uid || !fbUser.emailVerified) return;
  const cleanId = String(id || '').trim();
  if (!cleanId) return;
  const docId = sanitizeDocId(`${kind}__${cleanId}`, 'tomb');
  try {
    await setDoc(doc(db, 'admin_tombstones', docId), {
      id: docId,
      kind,
      recordId: cleanId.slice(0, 128),
      deletedBy: sanitizeDocId(fbUser.uid, 'admin'),
      deletedAt: serverTimestamp(),
    });
    const colName = TOMBSTONE_COLLECTION_MAP[kind];
    if (colName) {
      await deleteDoc(doc(db, colName, sanitizeDocId(cleanId, kind))).catch(() => {});
    }
  } catch (error) {
    console.warn(`No se pudo registrar eliminación manual ${kind}/${cleanId} en la nube:`, error);
  }
}

export interface CloudAdminRegistrySnapshot {
  emails: string[];
  principalEmails: string[];
}

export interface OperationalCloudSnapshot {
  hasData: boolean;
  users: MemberUser[];
  reservations: Reservation[];
  orders: Order[];
  inquiries: Inquiry[];
  guestConsents: GuestConsentProfile[];
  eventWhatsappDispatches: Record<string, EventWhatsappDispatch>;
  deletedRecordIds: DeletedRecordIds;
  adminRegistry?: CloudAdminRegistrySnapshot | null;
}

function normalizeRegistryEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      out.add(clean);
    }
  }
  return Array.from(out);
}

export async function loadAdminsRegistryFromCloud(): Promise<CloudAdminRegistrySnapshot | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return null;
  try {
    const snap = await getDoc(doc(db, 'admins_registry', 'main'));
    if (!snap.exists()) return null;
    const data = snap.data() as { emails?: unknown; principalEmails?: unknown };
    const founder = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
    const principalEmails = Array.from(
      new Set([founder, ...normalizeRegistryEmails(data.principalEmails)])
    ).slice(0, 20);
    const emails = Array.from(
      new Set([founder, ...principalEmails, ...normalizeRegistryEmails(data.emails)])
    ).slice(0, 50);
    return { emails, principalEmails };
  } catch {
    // Non-principals cannot read admins_registry/main; return null safely.
    return null;
  }
}

export async function loadOperationalCloudState(params: {
  isAdmin: boolean;
  uid?: string | null;
}): Promise<OperationalCloudSnapshot> {
  const empty: OperationalCloudSnapshot = {
    hasData: false,
    users: [],
    reservations: [],
    orders: [],
    inquiries: [],
    guestConsents: [],
    eventWhatsappDispatches: {},
    deletedRecordIds: { ...EMPTY_DELETED_RECORD_IDS },
    adminRegistry: null,
  };
  const fbUser = auth.currentUser;
  const targetUid = params.uid || fbUser?.uid || null;
  if (isFirestoreSyncDisabled() || !fbUser || !targetUid || !fbUser.emailVerified) return empty;

  try {
    const cleanUid = sanitizeDocId(targetUid, 'user');
    const [
      usersSnap,
      resSnap,
      ordersSnap,
      inquiriesSnap,
      guestsSnap,
      waSnap,
      tombSnap,
      adminRegistry,
    ] = await Promise.all([
      params.isAdmin
        ? getDocs(query(collection(db, 'users'), limit(200))).catch(() => null)
        : getDoc(doc(db, 'users', cleanUid)).catch(() => null),
      params.isAdmin
        ? getDocs(query(collection(db, 'reservations'), limit(300))).catch(() => null)
        : getDocs(
            query(collection(db, 'reservations'), where('firebaseUid', '==', cleanUid), limit(100))
          ).catch(() => null),
      params.isAdmin
        ? getDocs(query(collection(db, 'orders'), limit(200))).catch(() => null)
        : getDocs(
            query(collection(db, 'orders'), where('firebaseUid', '==', cleanUid), limit(100))
          ).catch(() => null),
      params.isAdmin
        ? getDocs(query(collection(db, 'inquiries'), limit(200))).catch(() => null)
        : getDocs(
            query(collection(db, 'inquiries'), where('firebaseUid', '==', cleanUid), limit(100))
          ).catch(() => null),
      params.isAdmin
        ? getDocs(query(collection(db, 'guest_consents'), limit(300))).catch(() => null)
        : Promise.resolve(null),
      params.isAdmin
        ? getDocs(query(collection(db, 'whatsapp_campaigns'), limit(100))).catch(() => null)
        : Promise.resolve(null),
      params.isAdmin
        ? getDocs(query(collection(db, 'admin_tombstones'), limit(500))).catch(() => null)
        : Promise.resolve(null),
      params.isAdmin ? loadAdminsRegistryFromCloud() : Promise.resolve(null),
    ]);

    const users: MemberUser[] = [];
    if (usersSnap && 'docs' in usersSnap) {
      for (const d of usersSnap.docs) {
        users.push(unpackUserProfileFromCloud({ uid: d.id, ...(d.data() as Record<string, unknown>) }));
      }
    } else if (usersSnap && 'exists' in usersSnap && usersSnap.exists()) {
      users.push(
        unpackUserProfileFromCloud({
          uid: usersSnap.id,
          ...(usersSnap.data() as Record<string, unknown>),
        })
      );
    }

    const reservations = resSnap
      ? resSnap.docs.map((d) =>
          unpackReservationFromCloud({ id: d.id, ...(d.data() as Record<string, unknown>) })
        )
      : [];
    const orders = ordersSnap
      ? ordersSnap.docs.map((d) =>
          unpackOrderFromCloud({ id: d.id, ...(d.data() as Record<string, unknown>) })
        )
      : [];
    const inquiries = inquiriesSnap
      ? inquiriesSnap.docs.map((d) =>
          unpackInquiryFromCloud({ id: d.id, ...(d.data() as Record<string, unknown>) })
        )
      : [];
    const guestConsents = guestsSnap
      ? guestsSnap.docs.map((d) =>
          unpackGuestConsentFromCloud({ id: d.id, ...(d.data() as Record<string, unknown>) })
        )
      : [];

    const eventWhatsappDispatches: Record<string, EventWhatsappDispatch> = {};
    if (waSnap) {
      for (const d of waSnap.docs) {
        const unpacked = unpackWhatsappCampaignFromCloud({
          id: d.id,
          ...(d.data() as Record<string, unknown>),
        });
        if (unpacked.eventId) {
          eventWhatsappDispatches[unpacked.eventId] = unpacked;
        }
      }
    }

    let deletedRecordIds: DeletedRecordIds = { ...EMPTY_DELETED_RECORD_IDS };
    if (tombSnap) {
      const collected: Partial<DeletedRecordIds> = {};
      for (const d of tombSnap.docs) {
        const data = d.data() as { kind?: unknown; recordId?: unknown };
        const k = String(data.kind || '') as DeletedRecordKind;
        const rid = String(data.recordId || '').trim();
        if (rid && k in EMPTY_DELETED_RECORD_IDS) {
          if (!collected[k]) collected[k] = [];
          collected[k]!.push(rid);
        }
      }
      deletedRecordIds = mergeDeletedRecordIds(EMPTY_DELETED_RECORD_IDS, collected);
    }

    const hasTombstones = Object.values(deletedRecordIds).some(
      (arr) => Array.isArray(arr) && arr.length > 0
    );
    const hasData =
      users.length > 0 ||
      reservations.length > 0 ||
      orders.length > 0 ||
      inquiries.length > 0 ||
      guestConsents.length > 0 ||
      Object.keys(eventWhatsappDispatches).length > 0 ||
      hasTombstones ||
      Boolean(adminRegistry && adminRegistry.emails.length > 0);

    return {
      hasData,
      users,
      reservations,
      orders,
      inquiries,
      guestConsents,
      eventWhatsappDispatches,
      deletedRecordIds,
      adminRegistry,
    };
  } catch {
    return empty;
  }
}

export async function syncAdminsRegistryToCloud(
  adminAccounts: AdminAccount[],
  options?: { mode?: 'merge' | 'replace' }
): Promise<boolean> {
  if (!canWriteToCloud()) return false;
  const uid = assertCloudWriter();
  const mode = options?.mode === 'replace' ? 'replace' : 'merge';
  const founder = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
  const emailSet = new Set<string>([founder]);
  const principalSet = new Set<string>([founder]);
  let existingEmailsSet: Set<string> | null = null;
  let existingPrincipalsSet: Set<string> | null = null;

  if (mode === 'merge') {
    try {
      const existingSnap = await getDoc(doc(db, 'admins_registry', 'main'));
      if (existingSnap.exists()) {
        const data = existingSnap.data() as { emails?: unknown; principalEmails?: unknown };
        const existingPrincipals = normalizeRegistryEmails(data.principalEmails);
        const existingEmails = normalizeRegistryEmails(data.emails);
        existingPrincipalsSet = new Set([founder, ...existingPrincipals]);
        existingEmailsSet = new Set([founder, ...existingPrincipals, ...existingEmails]);
        for (const p of existingPrincipalsSet) principalSet.add(p);
        for (const e of existingEmailsSet) emailSet.add(e);
      }
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (code.includes('permission-denied') || msg.includes('permission')) {
        return false;
      }
      // In merge mode, never overwrite admins_registry/main if existing data could not be read.
      console.warn('Se omitió la actualización de admins_registry/main para proteger roles existentes:', error);
      return false;
    }
  }

  for (const acc of adminAccounts || []) {
    if (!acc || acc.active === false) continue;
    const cleanEmail = String(acc.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) continue;
    if (acc.role === 'principal') {
      principalSet.add(cleanEmail);
      emailSet.add(cleanEmail);
    } else if (
      acc.role === 'sub_principal' ||
      acc.role === 'editor' ||
      acc.role === 'guia'
    ) {
      emailSet.add(cleanEmail);
    }
  }

  // Skip no-op write in merge mode to conserve Firestore quota and avoid races.
  if (
    mode === 'merge' &&
    existingEmailsSet &&
    existingPrincipalsSet &&
    existingEmailsSet.size === emailSet.size &&
    existingPrincipalsSet.size === principalSet.size &&
    Array.from(emailSet).every((e) => existingEmailsSet!.has(e)) &&
    Array.from(principalSet).every((p) => existingPrincipalsSet!.has(p))
  ) {
    return true;
  }

  const principalEmails = Array.from(principalSet).slice(0, 20);
  const emails = Array.from(emailSet).slice(0, 50);

  try {
    await setDoc(doc(db, 'admins_registry', 'main'), {
      id: 'main',
      emails,
      principalEmails,
      updatedBy: sanitizeDocId(uid, 'admin'),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code.includes('permission-denied') || msg.includes('permission')) {
      return false;
    }
    console.warn('Error sincronizando registro de administradores en Firestore:', error);
    return false;
  }
}

export async function syncOperationalStateToCloud(
  overview: Pick<
    AdminOverviewPayload,
    | 'reservations'
    | 'orders'
    | 'inquiries'
    | 'guestConsents'
    | 'eventWhatsappDispatches'
    | 'users'
    | 'deletedRecordIds'
  > & { adminAccounts?: AdminAccount[] }
): Promise<void> {
  const uid = assertCloudWriter();
  type Op = () => Promise<void>;
  const ops: Op[] = [];

  if (Array.isArray(overview.adminAccounts) && overview.adminAccounts.length > 0) {
    await syncAdminsRegistryToCloud(overview.adminAccounts, { mode: 'merge' });
  }

  for (const res of (overview.reservations || []).slice(0, 300)) {
    const { docId, payload } = buildReservationCloudPayload(res, uid, serverTimestamp());
    ops.push(() => setDoc(doc(db, 'reservations', docId), payload));
  }
  for (const ord of (overview.orders || []).slice(0, 200)) {
    const { docId, payload } = buildOrderCloudPayload(ord, uid, serverTimestamp());
    ops.push(() => setDoc(doc(db, 'orders', docId), payload));
  }
  for (const inq of (overview.inquiries || []).slice(0, 200)) {
    const { docId, payload } = buildInquiryCloudPayload(inq, uid, serverTimestamp());
    ops.push(() => setDoc(doc(db, 'inquiries', docId), payload));
  }
  for (const guest of (overview.guestConsents || []).slice(0, 300)) {
    const { docId, payload } = buildGuestConsentCloudPayload(guest, uid, serverTimestamp());
    ops.push(() => setDoc(doc(db, 'guest_consents', docId), payload));
  }
  for (const dispatch of Object.values(overview.eventWhatsappDispatches || {}).slice(0, 100)) {
    const { docId, payload } = buildWhatsappCampaignCloudPayload(
      dispatch,
      uid,
      serverTimestamp()
    );
    ops.push(() => setDoc(doc(db, 'whatsapp_campaigns', docId), payload));
  }
  for (const u of (overview.users || []).slice(0, 200)) {
    const targetUid = u.firebaseUid ? sanitizeDocId(u.firebaseUid, 'user') : '';
    if (!targetUid) continue;
    const payload = buildUserProfilePayload(u, targetUid, new Date().toISOString());
    ops.push(() => setDoc(doc(db, 'users', targetUid), payload));
  }

  const tombs = overview.deletedRecordIds;
  if (tombs) {
    (Object.keys(EMPTY_DELETED_RECORD_IDS) as DeletedRecordKind[]).forEach((kind) => {
      for (const recordId of (tombs[kind] || []).slice(0, 100)) {
        const docId = sanitizeDocId(`${kind}__${recordId}`, 'tomb');
        ops.push(() =>
          setDoc(doc(db, 'admin_tombstones', docId), {
            id: docId,
            kind,
            recordId: String(recordId).slice(0, 128),
            deletedBy: sanitizeDocId(uid, 'admin'),
            deletedAt: serverTimestamp(),
          })
        );
      }
    });
  }

  await runWithConcurrency(ops, WRITE_CONCURRENCY, async (fn) => {
    try {
      await fn();
    } catch (error) {
      console.warn('Error sincronizando registro operativo con Firestore:', error);
    }
  });
}

// ============================================================================
// Staff Invitations, Staff Accounts (exact roles), Blocked Docs & Campaign API
// ============================================================================

export function buildStaffInviteDocId(email: string): string {
  return `inv_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
}

export function buildStaffAccountDocId(email: string): string {
  return `stf_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
}

function unpackStaffInvitation(id: string, data: Record<string, unknown>): StaffInvitation {
  const email = String(data.email || '').trim().toLowerCase();
  const rawRole = String(data.role || 'sub_principal');
  const role: StaffInvitationRole =
    rawRole === 'principal' || rawRole === 'guia' ? rawRole : 'sub_principal';
  const rawStatus = String(data.status || 'pending');
  const status: StaffInvitationStatus =
    rawStatus === 'accepted' || rawStatus === 'rejected' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';
  return {
    id: String(data.id || id),
    email,
    fullName: String(data.fullName || email.split('@')[0] || 'Caminante'),
    role,
    linkedGuideId:
      typeof data.linkedGuideId === 'string' && data.linkedGuideId.trim()
        ? data.linkedGuideId.trim()
        : null,
    ...(typeof data.message === 'string' && data.message.trim()
      ? { message: data.message.trim() }
      : {}),
    invitedBy: String(data.invitedBy || PRIMARY_ADMIN_EMAIL),
    ...(typeof data.invitedByName === 'string' && data.invitedByName.trim()
      ? { invitedByName: data.invitedByName.trim() }
      : {}),
    status,
    createdAt: String(data.createdAt || new Date().toISOString()),
    ...(typeof data.respondedAt === 'string' && data.respondedAt.trim()
      ? { respondedAt: data.respondedAt.trim() }
      : {}),
  };
}

function unpackStaffAccount(data: Record<string, unknown>): AdminAccount {
  const email = String(data.email || '').trim().toLowerCase();
  const rawRole = String(data.role || 'sub_principal');
  const role: AdminRole =
    rawRole === 'principal' || rawRole === 'editor' || rawRole === 'guia'
      ? rawRole
      : 'sub_principal';
  return {
    email,
    fullName: String(data.fullName || email.split('@')[0] || 'Administrador'),
    role,
    active: data.active !== false,
    linkedGuideId:
      typeof data.linkedGuideId === 'string' && data.linkedGuideId.trim()
        ? data.linkedGuideId.trim()
        : null,
    hasPassword: false,
    addedAt: String(data.addedAt || new Date().toISOString()),
  };
}

function unpackBlockedDocument(id: string, data: Record<string, unknown>): BlockedDocumentEntry {
  return {
    documentIdNormalized: String(data.documentIdNormalized || id),
    documentIdDisplay: String(data.documentIdDisplay || data.documentIdNormalized || id),
    ...(typeof data.fullName === 'string' && data.fullName.trim()
      ? { fullName: data.fullName.trim() }
      : {}),
    ...(typeof data.email === 'string' && data.email.trim()
      ? { email: data.email.trim() }
      : {}),
    ...(typeof data.reason === 'string' && data.reason.trim()
      ? { reason: data.reason.trim() }
      : {}),
    blockedByEmail: String(data.blockedByEmail || PRIMARY_ADMIN_EMAIL),
    blockedAt: String(data.blockedAt || new Date().toISOString()),
  };
}

export async function loadStaffInvitationsFromCloud(): Promise<StaffInvitation[]> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return [];
  try {
    const snap = await getDocs(query(collection(db, 'staff_invitations'), limit(100)));
    return snap.docs
      .map((d) => unpackStaffInvitation(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function loadMyStaffInvitationsFromCloud(email: string): Promise<StaffInvitation[]> {
  const cleanEmail = email.trim().toLowerCase();
  if (!auth.currentUser || !auth.currentUser.emailVerified || !cleanEmail) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'staff_invitations'), where('email', '==', cleanEmail), limit(20))
    );
    return snap.docs
      .map((d) => unpackStaffInvitation(d.id, d.data() as Record<string, unknown>))
      .filter((inv) => inv.status === 'pending')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function saveStaffInvitationToCloud(inv: StaffInvitation): Promise<void> {
  const uid = assertCloudWriter();
  const cleanEmail = inv.email.trim().toLowerCase();
  const docId = buildStaffInviteDocId(cleanEmail);
  const payload: Record<string, unknown> = {
    id: docId,
    email: cleanEmail,
    fullName: (inv.fullName || cleanEmail.split('@')[0] || 'Caminante').trim().slice(0, 120),
    role: inv.role,
    linkedGuideId: inv.linkedGuideId ? String(inv.linkedGuideId).trim().slice(0, 128) : null,
    invitedBy: String(inv.invitedBy || PRIMARY_ADMIN_EMAIL).trim().toLowerCase().slice(0, 160),
    status: inv.status,
    createdAt: String(inv.createdAt || new Date().toISOString()).slice(0, 40),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt: serverTimestamp(),
  };
  if (inv.message && inv.message.trim()) {
    payload.message = inv.message.trim().slice(0, 500);
  }
  if (inv.invitedByName && inv.invitedByName.trim()) {
    payload.invitedByName = inv.invitedByName.trim().slice(0, 120);
  }
  if (inv.respondedAt) {
    payload.respondedAt = String(inv.respondedAt).slice(0, 40);
  }
  await setDoc(doc(db, 'staff_invitations', docId), payload);
}

export async function deleteStaffInvitationFromCloud(inviteId: string): Promise<void> {
  assertCloudWriter();
  await deleteDoc(doc(db, 'staff_invitations', inviteId));
}

export async function acceptOrRejectStaffInvitationInCloud(params: {
  invitation: StaffInvitation;
  decision: 'accept' | 'reject';
  fullName?: string;
}): Promise<StaffInvitation> {
  const uid = assertCloudWriter();
  const cleanUid = sanitizeDocId(uid, 'user');
  const cleanEmail = params.invitation.email.trim().toLowerCase();
  const inviteDocId = buildStaffInviteDocId(cleanEmail);
  const nowIso = new Date().toISOString();
  const nextStatus: StaffInvitationStatus = params.decision === 'accept' ? 'accepted' : 'rejected';

  const inviteRef = doc(db, 'staff_invitations', inviteDocId);
  const updatedInvite: StaffInvitation = {
    ...params.invitation,
    id: inviteDocId,
    status: nextStatus,
    respondedAt: nowIso,
  };

  if (params.decision === 'reject') {
    await setDoc(
      inviteRef,
      {
        status: 'rejected',
        respondedAt: nowIso,
        updatedBy: cleanUid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return updatedInvite;
  }

  const accountDocId = buildStaffAccountDocId(cleanEmail);
  const accountRef = doc(db, 'staff_accounts', accountDocId);
  const registryRef = doc(db, 'admins_registry', 'main');
  const batch = writeBatch(db);

  batch.set(
    inviteRef,
    {
      status: 'accepted',
      respondedAt: nowIso,
      updatedBy: cleanUid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(accountRef, {
    id: accountDocId,
    email: cleanEmail,
    fullName: (params.fullName || params.invitation.fullName || cleanEmail.split('@')[0] || 'Administrador')
      .trim()
      .slice(0, 120),
    role: params.invitation.role,
    active: true,
    linkedGuideId: params.invitation.linkedGuideId
      ? String(params.invitation.linkedGuideId).trim().slice(0, 128)
      : null,
    addedAt: nowIso,
    updatedBy: cleanUid,
    updatedAt: serverTimestamp(),
  });

  batch.update(registryRef, {
    emails: arrayUnion(cleanEmail),
    ...(params.invitation.role === 'principal'
      ? { principalEmails: arrayUnion(cleanEmail) }
      : {}),
    updatedBy: cleanUid,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return updatedInvite;
}

export async function loadStaffAccountsFromCloud(): Promise<AdminAccount[]> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return [];
  try {
    const snap = await getDocs(query(collection(db, 'staff_accounts'), limit(100)));
    return snap.docs.map((d) => unpackStaffAccount(d.data() as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function loadMyStaffAccountFromCloud(email: string): Promise<AdminAccount | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!auth.currentUser || !auth.currentUser.emailVerified || !cleanEmail) return null;
  try {
    const snap = await getDoc(doc(db, 'staff_accounts', buildStaffAccountDocId(cleanEmail)));
    if (!snap.exists()) return null;
    return unpackStaffAccount(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function saveStaffAccountToCloud(account: AdminAccount): Promise<void> {
  const uid = assertCloudWriter();
  const cleanEmail = account.email.trim().toLowerCase();
  if (cleanEmail.length > 120) return;
  const docId = buildStaffAccountDocId(cleanEmail);
  await setDoc(doc(db, 'staff_accounts', docId), {
    id: docId,
    email: cleanEmail,
    fullName: (account.fullName || cleanEmail.split('@')[0] || 'Administrador').trim().slice(0, 120),
    role: account.role,
    active: account.active !== false,
    linkedGuideId: account.linkedGuideId ? String(account.linkedGuideId).trim().slice(0, 128) : null,
    addedAt: String(account.addedAt || new Date().toISOString()).slice(0, 40),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteStaffAccountFromCloud(email: string): Promise<void> {
  assertCloudWriter();
  const cleanEmail = email.trim().toLowerCase();
  await deleteDoc(doc(db, 'staff_accounts', buildStaffAccountDocId(cleanEmail))).catch(() => {});
}

export async function loadBlockedDocumentsFromCloud(): Promise<BlockedDocumentEntry[]> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return [];
  try {
    const snap = await getDocs(query(collection(db, 'blocked_documents'), limit(300)));
    return snap.docs
      .map((d) => unpackBlockedDocument(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.blockedAt.localeCompare(a.blockedAt));
  } catch {
    return [];
  }
}

export async function saveBlockedDocumentToCloud(entry: BlockedDocumentEntry): Promise<void> {
  const uid = assertCloudWriter();
  const docId = sanitizeDocId(entry.documentIdNormalized, 'doc');
  const payload: Record<string, unknown> = {
    id: docId,
    documentIdNormalized: entry.documentIdNormalized.slice(0, 64),
    documentIdDisplay: entry.documentIdDisplay.slice(0, 64),
    blockedByEmail: String(entry.blockedByEmail || PRIMARY_ADMIN_EMAIL).slice(0, 160),
    blockedAt: String(entry.blockedAt || new Date().toISOString()).slice(0, 40),
    updatedBy: sanitizeDocId(uid, 'admin'),
    updatedAt: serverTimestamp(),
  };
  if (entry.fullName && entry.fullName.trim()) {
    payload.fullName = entry.fullName.trim().slice(0, 120);
  }
  if (entry.email && entry.email.trim()) {
    payload.email = entry.email.trim().slice(0, 160);
  }
  if (entry.reason && entry.reason.trim()) {
    payload.reason = entry.reason.trim().slice(0, 400);
  }
  await setDoc(doc(db, 'blocked_documents', docId), payload);
}

export async function deleteBlockedDocumentFromCloud(normalizedDocId: string): Promise<void> {
  assertCloudWriter();
  const docId = sanitizeDocId(normalizedDocId, 'doc');
  await deleteDoc(doc(db, 'blocked_documents', docId));
}

export async function deleteSiteMediaFromCloud(id: string): Promise<void> {
  assertCloudWriter();
  const docId = sanitizeDocId(id, 'media');
  await deleteDoc(doc(db, 'site_media', docId));
}

