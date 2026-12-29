import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SEED_EXPEDITIONS,
  SEED_GUIDES,
  SEED_POSTS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
  SEED_SITE_CONFIG,
} from '../data/seedData';
import {
  addDeletedRecordId,
  buildCloudMediaRef,
  buildCloudReceiptRef,
  buildExpeditionPayload,
  buildGuidePayload,
  buildInquiryCloudPayload,
  buildOrderCloudPayload,
  buildPostPayload,
  buildProductPayload,
  buildReservationCloudPayload,
  buildReviewPayload,
  buildSiteSettingsPayload,
  buildUserProfilePayload,
  CLOUD_COLLECTION_SECTIONS,
  extractCloudMediaId,
  extractCloudReceiptId,
  extractFirestoreTimestampMs,
  formatCloudSyncError,
  getCloudSectionsToHydrate,
  isCloudMediaRef,
  isCloudReceiptRef,
  mergeInquiryPair,
  mergeOrderPair,
  mergeRecordsPreservingNonDeleted,
  mergeReservationPair,
  mergeUserListPreservingConsent,
  mergeUserProfilesPreservingConsent,
  mergeWhatsappDispatches,
  mergeCloudWithLocalState,
  normalizeForCloudDiff,
  sanitizeDocId,
  sortCloudDocsByOrder,
  unpackExpeditionFromCloud,
  unpackInquiryFromCloud,
  unpackOrderFromCloud,
  unpackReservationFromCloud,
  unpackUserProfileFromCloud,
} from './cloudSyncHelpers';
import { isSafeMediaUrl } from './tribuLogic';
import type { Inquiry, MemberUser, Order, Reservation } from '../types/tribu';

const FAKE_TS = '__SERVER_TIMESTAMP__';
const VALID_UID = 'YHBKHXva7pM7S99kyXvoL5R1IaS2';

describe('cloudSyncHelpers — media references & ID sanitization', () => {
  it('builds, detects, and extracts tribu-media:// references safely', () => {
    const ref = buildCloudMediaRef('img_logo_2026');
    assert.equal(ref, 'tribu-media://img_logo_2026');
    assert.equal(isCloudMediaRef(ref), true);
    assert.equal(extractCloudMediaId(ref), 'img_logo_2026');
    assert.equal(isSafeMediaUrl(ref), true);

    assert.equal(isCloudMediaRef('tribu-media://../etc/passwd'), false);
    assert.equal(extractCloudMediaId('https://example.com/photo.jpg'), null);
    assert.equal(isSafeMediaUrl('tribu-media://../bad'), false);
  });

  it('sanitizes arbitrary IDs to match Firestore isValidId regex while preserving exact UID casing', () => {
    assert.equal(sanitizeDocId('exp/galeras 2026!'), 'exp-galeras-2026');
    assert.match(sanitizeDocId('   ', 'exp'), /^exp-[a-z0-9]+$/);
    assert.equal(sanitizeDocId('valid_id-123'), 'valid_id-123');
    assert.equal(sanitizeDocId(VALID_UID, 'admin'), VALID_UID);
  });
});

describe('cloudSyncHelpers — strict Firestore rules allowlist compliance', () => {
  it('buildSiteSettingsPayload emits only allowlisted SiteSettings keys with no undefined fields', () => {
    const allowed = new Set([
      'id',
      'brandName',
      'logoUrl',
      'adminWhatsapp',
      'backgroundPreset',
      'customBgColor',
      'backgroundMediaUrl',
      'backgroundMediaType',
      'backgroundOpacity',
      'backgroundPattern',
      'backgroundPatternOpacity',
      'backgroundPatternRandomEnabled',
      'backgroundPatternRandomIntervalSec',
      'backgroundPatternMultiSelectEnabled',
      'backgroundPatternRandomPool',
      'audioTracks',
      'about',
      'territory',
      'electronicBilling',
      'guideSpecialties',
      'googleSheets',
      'archivedEventDatabaseIds',
      'firstTripDiscountPercent',
      'syncedCollections',
      'updatedBy',
      'updatedAt',
    ]);

    const noisyCfg = {
      ...SEED_SITE_CONFIG,
      brandName: 'Nariño Tribu Editado',
      shadowField: 'must-be-stripped',
    } as typeof SEED_SITE_CONFIG & { shadowField: string };

    const payload = buildSiteSettingsPayload(noisyCfg, VALID_UID, FAKE_TS, [
      ...CLOUD_COLLECTION_SECTIONS,
      'ignored-unknown',
    ]);
    for (const key of Object.keys(payload)) {
      assert.ok(allowed.has(key), `Unexpected SiteSettings key: ${key}`);
      assert.notEqual(payload[key], undefined);
    }
    assert.equal(payload.id, 'main');
    assert.equal(payload.brandName, 'Nariño Tribu Editado');
    assert.deepEqual(payload.syncedCollections, [...CLOUD_COLLECTION_SECTIONS]);
    assert.equal(payload.updatedBy, VALID_UID);
    assert.equal(payload.updatedAt, FAKE_TS);
  });

  it('buildExpeditionPayload emits exact 11 compact keys with bounded data map and unpacks losslessly', () => {
    const allowed = new Set([
      'id',
      'published',
      'orderIndex',
      'slug',
      'title',
      'imageUrl',
      'featured',
      'priceCOP',
      'data',
      'updatedBy',
      'updatedAt',
    ]);

    for (let idx = 0; idx < SEED_EXPEDITIONS.length; idx++) {
      const source = SEED_EXPEDITIONS[idx];
      const { docId, payload } = buildExpeditionPayload(source, idx, VALID_UID, FAKE_TS);
      assert.equal(payload.id, docId);
      assert.equal(payload.published, true);
      assert.equal(payload.updatedBy, VALID_UID);
      assert.equal(payload.updatedAt, FAKE_TS);
      assert.equal(typeof payload.imageUrl, 'string');
      assert.ok((payload.imageUrl as string).length <= 2048);
      assert.equal(typeof payload.data, 'object');
      assert.ok(payload.data !== null && !Array.isArray(payload.data));
      assert.ok(Object.keys(payload.data as Record<string, unknown>).length <= 35);
      for (const key of Object.keys(payload)) {
        assert.ok(allowed.has(key), `Unexpected Expedition key: ${key}`);
        assert.notEqual(payload[key], undefined);
      }

      const unpacked = unpackExpeditionFromCloud(payload);
      assert.equal(unpacked.id, docId);
      assert.equal(unpacked.title, source.title);
      assert.equal(unpacked.subtitle, source.subtitle);
      assert.equal(unpacked.ecosystem, source.ecosystem);
      assert.equal(unpacked.municipality, source.municipality);
      assert.equal(unpacked.priceCOP, source.priceCOP);
      assert.equal(unpacked.guideName, source.guideName);
      assert.deepEqual(unpacked.includes, source.includes);
      assert.deepEqual(unpacked.itinerary, source.itinerary);
      assert.equal((unpacked as unknown as Record<string, unknown>).data, undefined);
      assert.equal((unpacked as unknown as Record<string, unknown>).published, undefined);
    }

    // Backwards compatibility with legacy flat Firestore expedition documents
    const legacyFlat = unpackExpeditionFromCloud({
      id: 'exp-legacy',
      published: true,
      orderIndex: 0,
      title: 'Ruta Legacy',
      ecosystem: 'Volcán',
      priceCOP: 195000,
      imageUrl: 'https://example.com/img.jpg',
      updatedBy: VALID_UID,
      updatedAt: FAKE_TS,
    });
    assert.equal(legacyFlat.id, 'exp-legacy');
    assert.equal(legacyFlat.title, 'Ruta Legacy');
    assert.equal(legacyFlat.ecosystem, 'Volcán');
  });

  it('buildGuidePayload, buildProductPayload, buildPostPayload, buildReviewPayload match exact rules allowlists', () => {
    const guideAllowed = new Set([
      'id', 'published', 'orderIndex', 'name', 'role', 'specialty', 'specialties',
      'territory', 'yearsExperience', 'languages', 'certifications', 'bio',
      'initials', 'photoUrl', 'expeditionSlugs', 'privateRates',
      'disabledPrivateRoutes', 'customSpecialtyRates', 'allowCompanion', 'updatedBy', 'updatedAt',
    ]);
    const productAllowed = new Set([
      'id', 'published', 'orderIndex', 'slug', 'name', 'category', 'priceCOP',
      'origin', 'artisan', 'description', 'variants', 'stock', 'imageUrl', 'tag',
      'updatedBy', 'updatedAt',
    ]);
    const postAllowed = new Set([
      'id', 'published', 'orderIndex', 'slug', 'title', 'category', 'author',
      'dateLabel', 'readTime', 'excerpt', 'body', 'imageUrl', 'videoUrl',
      'audioUrl', 'audioTitle', 'pinned', 'comments', 'updatedBy', 'updatedAt',
    ]);
    const reviewAllowed = new Set([
      'id', 'published', 'orderIndex', 'authorName', 'originCity', 'expeditionName',
      'rating', 'comment', 'dateLabel', 'featured', 'updatedBy', 'updatedAt',
    ]);

    const g = buildGuidePayload(SEED_GUIDES[0], 0, VALID_UID, FAKE_TS);
    for (const k of Object.keys(g.payload)) assert.ok(guideAllowed.has(k), `Guide key: ${k}`);

    const pr = buildProductPayload(
      {
        id: 'prod-test-1',
        slug: 'prod-test-1',
        name: 'Producto de prueba',
        category: 'Café y Territorio',
        priceCOP: 35000,
        origin: 'Nariño',
        artisan: 'Comunidad',
        description: 'Descripción de prueba',
        variants: ['250g'],
        stock: 10,
        imageUrl: '/src/assets/images/shop_cafe_fique_1796165940307.jpg',
      },
      0,
      VALID_UID,
      FAKE_TS
    );
    for (const k of Object.keys(pr.payload)) assert.ok(productAllowed.has(k), `Product key: ${k}`);

    const po = buildPostPayload(
      {
        id: 'post-test-1',
        slug: 'post-test-1',
        title: 'Publicación de prueba',
        category: 'Crónica',
        author: 'Nariño Tribu',
        dateLabel: '04 Dic 2026',
        readTime: '2 min',
        excerpt: 'Resumen',
        body: ['Párrafo de prueba'],
        comments: [],
      },
      0,
      VALID_UID,
      FAKE_TS
    );
    for (const k of Object.keys(po.payload)) assert.ok(postAllowed.has(k), `Post key: ${k}`);

    const rv = buildReviewPayload(
      {
        id: 'rev-test-1',
        authorName: 'Caminante',
        originCity: 'Pasto',
        expeditionName: 'Volcán Cumbal',
        rating: 5,
        comment: 'Excelente experiencia en montaña.',
        dateLabel: '04 Dic 2026',
        featured: true,
      },
      0,
      VALID_UID,
      FAKE_TS
    );
    for (const k of Object.keys(rv.payload)) assert.ok(reviewAllowed.has(k), `Review key: ${k}`);
  });
});

describe('cloudSyncHelpers — timestamp extraction, canonical diff & conflict-safe merging', () => {
  it('extracts milliseconds from Firestore Timestamp objects, seconds maps, numbers, and ISO strings', () => {
    assert.equal(extractFirestoreTimestampMs({ toMillis: () => 1765000000000 }), 1765000000000);
    assert.equal(extractFirestoreTimestampMs({ seconds: 1765000000, nanoseconds: 500_000_000 }), 1765000000500);
    assert.equal(extractFirestoreTimestampMs(1765000000123), 1765000000123);
    assert.equal(extractFirestoreTimestampMs('2026-12-10T10:00:00.000Z'), Date.parse('2026-12-10T10:00:00.000Z'));
    assert.equal(extractFirestoreTimestampMs(null), 0);
  });

  it('normalizeForCloudDiff ignores updatedAt/updatedBy and key ordering while catching content edits', () => {
    const a = normalizeForCloudDiff({
      id: 'exp-1',
      title: 'Ruta Galeras',
      includes: ['Transporte', 'Guía'],
      updatedBy: 'uid-1',
      updatedAt: 'ts-1',
    });
    const b = normalizeForCloudDiff({
      includes: ['Transporte', 'Guía'],
      title: 'Ruta Galeras',
      id: 'exp-1',
      updatedBy: 'uid-2',
      updatedAt: 'ts-2',
    });
    const c = normalizeForCloudDiff({
      id: 'exp-1',
      title: 'Ruta Galeras',
      includes: ['Transporte', 'Guía', 'Almuerzo'],
      updatedBy: 'uid-1',
      updatedAt: 'ts-1',
    });
    assert.equal(a, b);
    assert.notEqual(a, c);
  });

  it('sorts cloud docs deterministically by orderIndex', () => {
    const sorted = sortCloudDocsByOrder([
      { id: 'c', orderIndex: 2 },
      { id: 'a', orderIndex: 0 },
      { id: 'b', orderIndex: 1 },
    ]);
    assert.deepEqual(
      sorted.map((d) => d.id),
      ['a', 'b', 'c']
    );
  });

  it('merges cloud overrides on top of fresh local seed state while preserving untouched collections', () => {
    const local = {
      siteConfig: SEED_SITE_CONFIG,
      expeditions: SEED_EXPEDITIONS,
      guides: SEED_GUIDES,
      products: SEED_PRODUCTS,
      posts: SEED_POSTS,
      reviews: SEED_REVIEWS,
      updatedAtBySection: {},
    };

    const editedExpedition = { ...SEED_EXPEDITIONS[0], title: 'Cumbre Galeras Cloud' };
    const merged = mergeCloudWithLocalState(local, {
      hasCloudData: true,
      siteConfig: { ...SEED_SITE_CONFIG, brandName: 'Tribu Nube' },
      expeditions: [editedExpedition],
      guides: null,
      products: null,
      posts: null,
      reviews: null,
      updatedAtBySection: {
        siteConfig: 1765000001000,
        expeditions: 1765000001000,
      },
    });

    assert.equal(merged.siteConfig.brandName, 'Tribu Nube');
    assert.equal(merged.expeditions.length, 1);
    assert.equal(merged.expeditions[0].title, 'Cumbre Galeras Cloud');
    assert.equal(merged.guides.length, SEED_GUIDES.length);
  });

  it('NEVER overwrites newer local admin edits with stale cloud snapshots', () => {
    const newerLocalExp = { ...SEED_EXPEDITIONS[0], title: 'Edición Local Reciente' };
    const staleCloudExp = { ...SEED_EXPEDITIONS[0], title: 'Versión Vieja en Nube' };
    const newerCloudGuide = { ...SEED_GUIDES[0], name: 'Guía Más Reciente en Nube' };

    const local = {
      siteConfig: { ...SEED_SITE_CONFIG, brandName: 'Marca Editada Local' },
      expeditions: [newerLocalExp],
      guides: SEED_GUIDES,
      products: SEED_PRODUCTS,
      posts: SEED_POSTS,
      reviews: SEED_REVIEWS,
      updatedAtBySection: {
        siteConfig: 2000,
        expeditions: 2000,
        guides: 1000,
      },
    };

    const cloud = {
      hasCloudData: true,
      siteConfig: { ...SEED_SITE_CONFIG, brandName: 'Marca Vieja Nube' },
      expeditions: [staleCloudExp],
      guides: [newerCloudGuide],
      products: null,
      posts: null,
      reviews: null,
      updatedAtBySection: {
        siteConfig: 1500,
        expeditions: 1500,
        guides: 2500,
      },
    };

    const merged = mergeCloudWithLocalState(local, cloud);
    assert.equal(merged.siteConfig.brandName, 'Marca Editada Local');
    assert.equal(merged.expeditions[0].title, 'Edición Local Reciente');
    assert.equal(merged.guides[0].name, 'Guía Más Reciente en Nube');

    const toHydrate = getCloudSectionsToHydrate(local.updatedAtBySection, cloud);
    assert.equal(toHydrate.siteConfig, undefined);
    assert.equal(toHydrate.expeditions, undefined);
    assert.ok(Array.isArray(toHydrate.guides));
    assert.equal(toHydrate.guides?.[0].name, 'Guía Más Reciente en Nube');
  });

  it('never returns undefined arrays when local payload is malformed or partial', () => {
    const malformedLocal = {
      siteConfig: SEED_SITE_CONFIG,
      expeditions: undefined,
      guides: undefined,
      products: undefined,
      posts: undefined,
      reviews: undefined,
    } as unknown as Parameters<typeof mergeCloudWithLocalState>[0];

    const merged = mergeCloudWithLocalState(malformedLocal, {
      hasCloudData: false,
      siteConfig: null,
      expeditions: null,
      guides: null,
      products: null,
      posts: null,
      reviews: null,
    });

    assert.ok(Array.isArray(merged.expeditions));
    assert.ok(Array.isArray(merged.guides));
    assert.ok(Array.isArray(merged.products));
    assert.ok(Array.isArray(merged.posts));
    assert.ok(Array.isArray(merged.reviews));
  });

  it('honors intentionally empty cloud collections ([]) so deleted items stay deleted across reloads', () => {
    const local = {
      siteConfig: SEED_SITE_CONFIG,
      expeditions: SEED_EXPEDITIONS,
      guides: SEED_GUIDES,
      products: SEED_PRODUCTS,
      posts: SEED_POSTS,
      reviews: SEED_REVIEWS,
      updatedAtBySection: {},
    };

    const cloud = {
      hasCloudData: true,
      siteConfig: SEED_SITE_CONFIG,
      expeditions: [],
      guides: null,
      products: null,
      posts: null,
      reviews: [],
      updatedAtBySection: {
        siteConfig: 3000,
        expeditions: 3000,
        reviews: 3000,
      },
    };

    const merged = mergeCloudWithLocalState(local, cloud);
    assert.deepEqual(merged.expeditions, []);
    assert.deepEqual(merged.reviews, []);
    assert.equal(merged.guides.length, SEED_GUIDES.length);

    const toHydrate = getCloudSectionsToHydrate(local.updatedAtBySection, cloud);
    assert.deepEqual(toHydrate.expeditions, []);
    assert.deepEqual(toHydrate.reviews, []);
    assert.equal(toHydrate.guides, undefined);
  });

  it('formats Firestore JSON error payloads into clean human-readable Spanish messages', () => {
    const permJson = JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'expeditions/exp-galeras',
    });
    const formatted = formatCloudSyncError(permJson);
    assert.ok(formatted.includes('(expeditions)'));
    assert.ok(formatted.toLowerCase().includes('permiso denegado'));

    const quotaJson = JSON.stringify({
      error: 'Quota exceeded for quota metric',
      path: 'site_settings/main',
    });
    assert.ok(formatCloudSyncError(quotaJson).toLowerCase().includes('límite diario'));
  });

  it('retries only transient proxy/warm-up API responses and never retries 400/401/403 or valid JSON', async () => {
    const { shouldRetryApiResponse } = await import('./api');
    assert.equal(shouldRetryApiResponse(200, false), true);
    assert.equal(shouldRetryApiResponse(502, false), true);
    assert.equal(shouldRetryApiResponse(503, false), true);
    assert.equal(shouldRetryApiResponse(504, false), true);
    assert.equal(shouldRetryApiResponse(0, false), true);

    assert.equal(shouldRetryApiResponse(200, true), false);
    assert.equal(shouldRetryApiResponse(400, true), false);
    assert.equal(shouldRetryApiResponse(401, true), false);
    assert.equal(shouldRetryApiResponse(403, true), false);
    assert.equal(shouldRetryApiResponse(404, true), false);
  });

  it('includes and clamps firstTripDiscountPercent in buildSiteSettingsPayload', () => {
    const defaultPayload = buildSiteSettingsPayload(
      { ...SEED_SITE_CONFIG, firstTripDiscountPercent: undefined },
      VALID_UID,
      FAKE_TS
    );
    assert.equal(defaultPayload.firstTripDiscountPercent, 10);

    const zeroPayload = buildSiteSettingsPayload(
      { ...SEED_SITE_CONFIG, firstTripDiscountPercent: 0 },
      VALID_UID,
      FAKE_TS
    );
    assert.equal(zeroPayload.firstTripDiscountPercent, 0);

    const customPayload = buildSiteSettingsPayload(
      { ...SEED_SITE_CONFIG, firstTripDiscountPercent: 20 },
      VALID_UID,
      FAKE_TS
    );
    assert.equal(customPayload.firstTripDiscountPercent, 20);

    const clampedPayload = buildSiteSettingsPayload(
      { ...SEED_SITE_CONFIG, firstTripDiscountPercent: 150 },
      VALID_UID,
      FAKE_TS
    );
    assert.equal(clampedPayload.firstTripDiscountPercent, 90);
  });

  it('persists and unpacks isPromo flag on expeditions within Firestore rules data size bound', () => {
    const promoExp = { ...SEED_EXPEDITIONS[0], isPromo: true };
    const { payload } = buildExpeditionPayload(promoExp, 0, VALID_UID, FAKE_TS);
    const dataMap = payload.data as Record<string, unknown>;
    assert.equal(dataMap.isPromo, true);
    assert.ok(Object.keys(dataMap).length <= 35);

    const unpacked = unpackExpeditionFromCloud(payload);
    assert.equal(unpacked.isPromo, true);
  });

  it('preserves and clamps territory.donationTypes in buildSiteSettingsPayload', () => {
    const payload = buildSiteSettingsPayload(
      {
        ...SEED_SITE_CONFIG,
        territory: {
          ...SEED_SITE_CONFIG.territory,
          donationTypes: ['Campaña Frailejones 2026', '  ', 'A'.repeat(120)],
        },
      },
      VALID_UID,
      FAKE_TS
    );
    const territoryMap = payload.territory as Record<string, unknown>;
    assert.ok(Array.isArray(territoryMap.donationTypes));
    const types = territoryMap.donationTypes as string[];
    assert.equal(types.length, 2);
    assert.equal(types[0], 'Campaña Frailejones 2026');
    assert.equal(types[1].length, 80);
  });
});

describe('cloudSyncHelpers — non-destructive operational persistence & user consent merge', () => {
  it('handles tribu-receipt:// references safely', () => {
    const ref = buildCloudReceiptRef('rcpt_2026_abc');
    assert.equal(ref, 'tribu-receipt://rcpt_2026_abc');
    assert.equal(isCloudReceiptRef(ref), true);
    assert.equal(extractCloudReceiptId(ref), 'rcpt_2026_abc');
    assert.equal(isCloudReceiptRef('tribu-receipt://../hack'), false);
  });

  it('merges reservations non-destructively, unioning payments and respecting only explicit admin tombstones', () => {
    const localRes: Reservation = {
      id: 'res-local-1',
      code: 'NT-2026-LOCAL',
      expeditionId: 'exp-1',
      expeditionTitle: 'Volcán Cumbal',
      dateLabel: '10 Ene 2027',
      meetingPoint: 'Pasto',
      userId: 'u1',
      fullName: 'Luis Guerrero',
      email: 'luis@correo.co',
      documentId: '1085306760',
      emergencyPhone: '3162270717',
      spots: 1,
      totalCOP: 160500,
      createdAt: '2026-12-16T21:21:00.000Z',
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
      paymentReceiptUrl: '/uploads/r1.png',
    };
    const cloudSharedUpdated: Reservation = {
      ...localRes,
      status: 'Pagada',
      paymentStatus: 'Verificado',
      paymentReceiptCloudUrl: 'tribu-receipt://rcpt_1',
      invoiceNumber: 'FACT-NT-2026-LOCAL',
      invoiceIssuedAt: '2026-12-17T10:00:00.000Z',
      paymentEntries: [
        {
          id: 'pay-1',
          amountCOP: 160500,
          sentAt: '2026-12-16T21:25:00.000Z',
          kind: 'pago_completo',
          recordedAt: '2026-12-17T10:00:00.000Z',
        },
      ],
    };
    const cloudOnlyRes: Reservation = {
      ...localRes,
      id: 'res-cloud-2',
      code: 'NT-2026-CLOUD',
      email: 'ana@correo.co',
    };
    const explicitlyDeletedByAdmin: Reservation = {
      ...localRes,
      id: 'res-deleted-by-admin',
      code: 'NT-2026-DEL',
    };

    const tombstones = addDeletedRecordId(undefined, 'reservations', 'res-deleted-by-admin');
    const merged = mergeRecordsPreservingNonDeleted({
      local: [localRes],
      cloud: [cloudSharedUpdated, cloudOnlyRes, explicitlyDeletedByAdmin],
      deletedIds: tombstones.reservations,
      mergeExisting: mergeReservationPair,
    });

    assert.equal(merged.length, 2);
    assert.equal(merged[0].status, 'Pagada');
    assert.equal(merged[0].paymentStatus, 'Verificado');
    assert.equal(merged[0].paymentReceiptCloudUrl, 'tribu-receipt://rcpt_1');
    assert.equal(merged[0].paidAmountCOP, 160500);
    assert.equal(merged[1].id, 'res-cloud-2');
    assert.equal(merged.some((r) => r.id === 'res-deleted-by-admin'), false);
  });

  it('packs & unpacks user consent profile and never wipes admin completed consent when local disk resets', () => {
    const validSig = `data:image/png;base64,${'B'.repeat(120)}`;
    const cloudAdmin: MemberUser = {
      id: 'user-0c1527b8',
      firebaseUid: VALID_UID,
      fullName: 'Santiago Franco',
      email: 'santiago11franco11@gmail.com',
      city: 'Manizales',
      joinedAt: '2026-12-01T10:00:00.000Z',
      role: 'admin',
      documentType: 'C.C.',
      documentId: '1053845263',
      documentIssuePlace: 'Manizales',
      birthDate: '1994-05-12',
      age: 32,
      gender: 'Masculino',
      phone: '3162270717',
      eps: 'Sura',
      bloodType: 'O+',
      medicalConditions: 'Ninguna',
      emergencyContactName: 'María Franco',
      emergencyPhone: '3109998877',
      nationality: 'Colombiana',
      profileCompleted: true,
      consentAcceptedAt: '2026-12-10T12:00:00.000Z',
      consentSignatureDataUrl: validSig,
    };

    const payload = buildUserProfilePayload(cloudAdmin, VALID_UID, '2026-12-10T12:00:00.000Z');
    const unpackedCloud = unpackUserProfileFromCloud(payload);

    // Simulate local user after server restart where all consent fields were lost
    const wipedLocalAdmin: MemberUser = {
      id: 'user-0c1527b8',
      fullName: 'Santiago Franco',
      email: 'santiago11franco11@gmail.com',
      city: 'Pasto, Nariño',
      joinedAt: '2026-12-17T08:00:00.000Z',
      role: 'admin',
    };

    const restored = mergeUserProfilesPreservingConsent(wipedLocalAdmin, unpackedCloud);
    assert.equal(restored.profileCompleted, true);
    assert.equal(restored.documentId, '1053845263');
    assert.equal(restored.eps, 'Sura');
    assert.equal(restored.bloodType, 'O+');
    assert.equal(restored.consentSignatureDataUrl, validSig);
    assert.equal(restored.consentAcceptedAt, '2026-12-10T12:00:00.000Z');

    const mergedList = mergeUserListPreservingConsent([wipedLocalAdmin], [unpackedCloud]);
    assert.equal(mergedList.length, 1);
    assert.equal(mergedList[0].consentSignatureDataUrl, validSig);
  });

  it('round-trips reservation, order, and inquiry cloud payloads losslessly', () => {
    const order: Order = {
      id: 'ord-1',
      orderNumber: 'ORD-NT-1',
      userId: 'u1',
      firebaseUid: VALID_UID,
      customerName: 'Ana Pérez',
      email: 'ana@correo.co',
      phone: '3110001122',
      city: 'Pasto',
      address: 'Calle 18',
      paymentMethod: 'Transferencia bancaria',
      items: [{ productId: 'p1', name: 'Ruana', variant: 'M', quantity: 1, priceCOP: 120000 }],
      subtotalCOP: 120000,
      shippingCOP: 0,
      totalCOP: 120000,
      createdAt: '2026-12-17T10:00:00.000Z',
      status: 'Confirmado',
      paymentStatus: 'Pendiente',
    };
    const { payload: ordPayload } = buildOrderCloudPayload(order, VALID_UID, FAKE_TS);
    const unpackedOrder = unpackOrderFromCloud(ordPayload);
    assert.equal(unpackedOrder.orderNumber, 'ORD-NT-1');
    assert.equal(unpackedOrder.totalCOP, 120000);
    assert.equal(mergeOrderPair(order, { ...order, status: 'Pagado', paymentStatus: 'Verificado' }).status, 'Pagado');

    const inquiry: Inquiry = {
      id: 'inq-1',
      source: 'soporte',
      firebaseUid: VALID_UID,
      name: 'Ana Pérez',
      email: 'ana@correo.co',
      topic: 'Comprobante',
      message: 'Adjunto',
      createdAt: '2026-12-17T10:00:00.000Z',
      messages: [{ id: 'm1', sender: 'user', senderName: 'Ana', text: 'Hola', createdAt: '2026-12-17T10:00:00.000Z' }],
    };
    const { payload: inqPayload } = buildInquiryCloudPayload(inquiry, VALID_UID, FAKE_TS);
    const unpackedInq = unpackInquiryFromCloud(inqPayload);
    assert.equal(unpackedInq.id, 'inq-1');
    const mergedInq = mergeInquiryPair(inquiry, {
      ...inquiry,
      lastMessageAt: '2026-12-17T10:05:00.000Z',
      messages: [
        { id: 'm1', sender: 'user', senderName: 'Ana', text: 'Hola', createdAt: '2026-12-17T10:00:00.000Z' },
        { id: 'm2', sender: 'admin', senderName: 'Admin', text: 'Listo', createdAt: '2026-12-17T10:05:00.000Z' },
      ],
    });
    assert.equal(mergedInq.messages?.length, 2);

    const res: Reservation = {
      id: 'res-rt',
      code: 'NT-2026-RT',
      expeditionId: 'exp-1',
      expeditionTitle: 'Cumbal',
      dateLabel: '10 Ene 2027',
      meetingPoint: 'Pasto',
      userId: 'u1',
      firebaseUid: VALID_UID,
      fullName: 'Ana',
      email: 'ana@correo.co',
      documentId: '1085111222',
      emergencyPhone: '3001112233',
      spots: 1,
      totalCOP: 160000,
      createdAt: '2026-12-17T10:00:00.000Z',
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
    };
    const { payload: resPayload } = buildReservationCloudPayload(res, VALID_UID, FAKE_TS);
    const unpackedRes = unpackReservationFromCloud(resPayload);
    assert.equal(unpackedRes.code, 'NT-2026-RT');
    assert.equal(unpackedRes.firebaseUid, VALID_UID);

    const dispatches = mergeWhatsappDispatches(
      { e1: { eventId: 'e1', messageText: 'A', updatedAt: '2026-12-17T10:00:00.000Z', sentRecipients: [{ phoneDigits: '573001112233', phoneDisplay: '3001112233', travelerName: 'Ana', sentAt: '2026-12-17T10:00:00.000Z', messageSnapshot: 'A' }] } },
      { e1: { eventId: 'e1', messageText: 'B', updatedAt: '2026-12-17T10:05:00.000Z', sentRecipients: [{ phoneDigits: '573009998877', phoneDisplay: '3009998877', travelerName: 'Luis', sentAt: '2026-12-17T10:05:00.000Z', messageSnapshot: 'B' }] } }
    );
    assert.equal(dispatches.e1.sentRecipients.length, 2);
    assert.equal(dispatches.e1.messageText, 'B');
  });

  it('never downgrades a Verificado/Pagada reservation to Pendiente when timestamps are absent', () => {
    const stalePendingLocal: Reservation = {
      id: 'res-sync-1',
      code: 'NT-2026-SYNC',
      expeditionId: 'exp-1',
      expeditionTitle: 'Volcán Cumbal',
      dateLabel: '10 Ene 2027',
      meetingPoint: 'Pasto',
      userId: 'u1',
      fullName: 'Santiago Franco',
      email: 'santiago11franco11@gmail.com',
      documentId: '1053845263',
      emergencyPhone: '3162270717',
      spots: 1,
      totalCOP: 288900,
      createdAt: '2026-12-17T10:00:00.000Z',
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
    };
    const verifiedNoTsCloud: Reservation = {
      ...stalePendingLocal,
      status: 'Pagada',
      paymentStatus: 'Verificado',
      paidAmountCOP: 288900,
    };

    const merged = mergeReservationPair(stalePendingLocal, verifiedNoTsCloud);
    assert.equal(merged.status, 'Pagada');
    assert.equal(merged.paymentStatus, 'Verificado');
    assert.equal(merged.paidAmountCOP, 288900);
  });
});




