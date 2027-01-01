import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOneMonthISO,
  calculateCartTotals,
  calculatePrivateGuidePricing,
  computeDonationMetrics,
  damerauLevenshteinDistance,
  DEFAULT_FIRST_TRIP_DISCOUNT_PERCENT,
  filterExpeditions,
  filterGuides,
  filterPosts,
  filterProducts,
  formatDateISOToSpanishLabel,
  formatDepartureRegistrationCutoff,
  formatDonationAmount,
  formatGroupDiscountSummary,
  formatRntDisplayNumber,
  FREE_SHIPPING_THRESHOLD_COP,
  fuzzySearchScore,
  generateQrMatrix,
  getBookableDepartures,
  getCompanionCandidates,
  getDepartureRegistrationCutoffMs,
  getGuidePrivateRates,
  getPrimaryDeparture,
  hasAssignedStaffRole,
  isDepartureRegistrationClosed,
  isUserEligibleForFirstTripDiscount,
  matchesFuzzyQuery,
  normalizeDonationCurrency,
  normalizeExpeditionDepartures,
  normalizeFirstTripDiscountPercent,
  normalizeGroupDiscountTiers,
  normalizeGuideCustomSpecialtyRates,
  normalizeGuidePrivateRates,
  normalizeSearchText,
  parseDonationAmount,
  resolveAboutDescription,
  resolveStoreHeaderContent,
  resolveTerritoryContent,
  sanitizeAboutRntCertificateUrl,
  sanitizeStoreHeaderPatch,
  sanitizeTerritoryPatch,
  STANDARD_SHIPPING_COP,
  syncExpeditionSummaryFromDepartures,
  validateAuthInput,
  validateCheckoutInput,
  validateInquiryInput,
  validatePrivateGuideBookingInput,
  validateReservationInput,
} from './tribuLogic';
import {
  SEED_EXPEDITIONS,
  SEED_GUIDES,
  SEED_SITE_CONFIG,
} from '../data/seedData';
import type { CommunityPost, Product, Reservation } from '../types/tribu';

const FIXTURE_PRODUCTS: Product[] = [
  {
    id: 'prod-fixture-cafe',
    slug: 'cafe-buesaco-altura',
    name: 'Café de Buesaco',
    category: 'Café y Territorio',
    origin: 'Buesaco, Nariño',
    artisan: 'Finca El Mirador',
    priceCOP: 42000,
    stock: 10,
    variants: ['Grano 340g'],
    imageUrl: '',
    description: 'Café especial de altura cultivado en Nariño.',
  },
  {
    id: 'prod-fixture-artesania',
    slug: 'ruana-artesanal-pasto',
    name: 'Ruana Artesanal',
    category: 'Artesanía',
    origin: 'Pasto, Nariño',
    artisan: 'Tejidos Andinos',
    priceCOP: 220000,
    stock: 5,
    variants: ['Única'],
    imageUrl: '',
    description: 'Artesanía tejida en lana de oveja.',
  },
];

const FIXTURE_POSTS: CommunityPost[] = [
  {
    id: 'post-fixture-foro',
    slug: 'preparacion-volcan-cumbal',
    title: 'Preparación para Volcán Cumbal',
    category: 'Foro',
    author: 'Santiago Franco',
    dateLabel: '10 Dic 2026',
    readTime: '3 min',
    excerpt: 'Consejos de aclimatación y equipo para alta montaña.',
    body: ['Hidrátate bien antes de la salida.'],
    comments: [],
  },
  {
    id: 'post-fixture-cronica',
    slug: 'cronica-cascada-refugio',
    title: 'Crónica de Cascada del Refugio',
    category: 'Crónica',
    author: 'Sara Melo',
    dateLabel: '12 Dic 2026',
    readTime: '4 min',
    excerpt: 'Relato de una jornada entre neblina y páramo.',
    body: ['Caminamos entre frailejones desde el amanecer.'],
    comments: [],
  },
];

test('filterExpeditions filters by ecosystem, difficulty, and text query', () => {
  const paramo = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Páramo',
    difficulty: 'Todas',
    query: '',
  });
  assert.equal(paramo.length, 1);
  assert.equal(paramo[0].slug, 'cascada-del-refugio-asz');

  const highDifficulty = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Alta',
    query: '',
  });
  assert.equal(highDifficulty.length, 2);

  const byQuery = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Todas',
    query: 'cumbal',
  });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].ecosystem, 'Volcán');
});

test('filterProducts, filterGuides, and filterPosts return accurate subsets', () => {
  const coffee = filterProducts(FIXTURE_PRODUCTS, { category: 'Café y Territorio', query: '' });
  assert.equal(coffee.length, 1);

  const guides = filterGuides(SEED_GUIDES, { specialty: 'Aviturismo', query: '' });
  assert.ok(guides.some((g) => g.name === 'Santiago Franco'));

  const forumPosts = filterPosts(FIXTURE_POSTS, { category: 'Foro', query: '' });
  assert.equal(forumPosts.length, 1);
});

test('fuzzy search tolerates missing accents, special characters, phonetic spellings, and typos', () => {
  assert.equal(normalizeSearchText('Volcán · Cañón del Guáitara!'), 'volcan canon del guaitara');
  assert.equal(damerauLevenshteinDistance('volcan', 'volacn'), 1);

  // Missing accent ("volcan" -> "Volcán") ranks direct Volcán match first
  const volcanResults = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Todas',
    query: 'volcan',
  });
  assert.ok(volcanResults.length >= 2);
  assert.ok(normalizeSearchText(volcanResults[0].title).includes('volc'));

  // Misspelled + Spanish phonetic ("bolkan kumbal" -> "Volcán Cumbal")
  const phoneticResults = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Todas',
    query: 'bolkan kumbal',
  });
  assert.ok(phoneticResults.some((e) => e.slug === 'volcan-cumbal-q8w'));

  // Missing accent and phonetic typo ("kaskada refujio" -> "Cascada del Refugio")
  const cascadeResults = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Todas',
    query: 'kaskada refujio',
  });
  assert.ok(cascadeResults.some((e) => e.slug === 'cascada-del-refugio-asz'));

  // Missing accent & typo in Tienda ("kafe", "artezania")
  const cafeProducts = filterProducts(FIXTURE_PRODUCTS, { category: 'Todos', query: 'kafe' });
  assert.ok(cafeProducts.some((p) => p.category === 'Café y Territorio'));
  const craftProducts = filterProducts(FIXTURE_PRODUCTS, { category: 'Todos', query: 'artezania' });
  assert.ok(craftProducts.some((p) => p.category === 'Artesanía'));

  // Missing accent & typo in Líderes de Expedición and Comunidad
  const photoGuides = filterGuides(SEED_GUIDES, { specialty: 'Todos', query: 'fotografa' });
  assert.ok(photoGuides.length >= 1);
  const cronicaPosts = filterPosts(FIXTURE_POSTS, { category: 'Todos', query: 'kronika' });
  assert.ok(cronicaPosts.some((p) => p.category === 'Crónica'));

  // Exact/closer match always scores higher than fuzzy typo match
  assert.ok(
    fuzzySearchScore('Volcán Azufral', 'volcan') > fuzzySearchScore('Volcán Azufral', 'bolkn')
  );

  // Completely unrelated gibberish still returns 0 results
  assert.equal(matchesFuzzyQuery('Sendero de los Frailejones Galeras', 'zzzzzz123'), false);
  const emptyResults = filterExpeditions(SEED_EXPEDITIONS, {
    ecosystem: 'Todos',
    difficulty: 'Todas',
    query: 'zzzzzz123',
  });
  assert.equal(emptyResults.length, 0);
});

test('private guide pricing differs by route type, accumulates per day, and requires viáticos acceptance', () => {
  const customGuide = {
    ...SEED_GUIDES[0],
    privateRates: normalizeGuidePrivateRates({
      volcan: 300000,
      paramo: 240000,
      nevado: 420000,
      cascadas: 180000,
    }),
  };

  const rates = getGuidePrivateRates(customGuide);
  assert.equal(rates.volcan, 300000);
  assert.equal(rates.paramo, 240000);
  assert.equal(rates.nevado, 420000);
  assert.equal(rates.cascadas, 180000);

  // 1 day vs multi-day accumulation per route type
  const volcan1 = calculatePrivateGuidePricing({ guide: customGuide, routeType: 'volcan', days: 1 });
  assert.equal(volcan1.dailyRateCOP, 300000);
  assert.equal(volcan1.additionalDaysCount, 0);
  assert.equal(volcan1.additionalDaysCOP, 0);
  assert.equal(volcan1.totalCOP, 300000);

  const volcan3 = calculatePrivateGuidePricing({ guide: customGuide, routeType: 'volcan', days: 3 });
  assert.equal(volcan3.dailyRateCOP, 300000);
  assert.equal(volcan3.additionalDaysCount, 2);
  assert.equal(volcan3.additionalDaysCOP, 600000);
  assert.equal(volcan3.totalCOP, 900000);

  const nevado2 = calculatePrivateGuidePricing({ guide: customGuide, routeType: 'nevado', days: 2 });
  assert.equal(nevado2.totalCOP, 840000);

  const cascadas2 = calculatePrivateGuidePricing({ guide: customGuide, routeType: 'cascadas', days: 2 });
  assert.equal(cascadas2.totalCOP, 360000);

  // Validation blocks submission without accepting viáticos notice
  const withoutViaticos = validatePrivateGuideBookingInput({
    guideId: customGuide.id,
    routeType: 'paramo',
    days: 2,
    groupSize: 4,
    startDateISO: '2027-01-15',
    fullName: 'Santiago Franco',
    email: 'santiago@ejemplo.co',
    documentId: '1085111222',
    phone: '3105551234',
    viaticosAccepted: false,
  });
  assert.equal(withoutViaticos.valid, false);
  assert.ok(withoutViaticos.errors.viaticosAccepted);

  const validBooking = validatePrivateGuideBookingInput({
    guideId: customGuide.id,
    routeType: 'paramo',
    days: 2,
    groupSize: 4,
    startDateISO: '2027-01-15',
    fullName: 'Santiago Franco',
    email: 'santiago@ejemplo.co',
    documentId: '1085111222',
    phone: '3105551234',
    viaticosAccepted: true,
  });
  assert.equal(validBooking.valid, true);
});

test('private guide pricing supports custom specialty addons and companion co-leaders', () => {
  const customSpecs = normalizeGuideCustomSpecialtyRates([
    { label: 'Bilingüe', dailyRateCOP: 80000 },
    { label: 'bilingüe', dailyRateCOP: 99999 }, // duplicate label dropped
    { label: 'Rutas locales', dailyRateCOP: 0 },
  ]);
  assert.equal(customSpecs.length, 2);
  assert.equal(customSpecs[0].label, 'Bilingüe');
  assert.equal(customSpecs[0].dailyRateCOP, 80000);
  assert.equal(customSpecs[1].dailyRateCOP, 0);

  const primaryGuide = {
    ...SEED_GUIDES[0],
    privateRates: normalizeGuidePrivateRates({
      volcan: 400000,
      paramo: 320000,
      nevado: 1500000,
      cascadas: 240000,
    }),
    customSpecialtyRates: customSpecs,
    allowCompanion: true,
  };
  const companionGuide = {
    ...(SEED_GUIDES[1] || SEED_GUIDES[0]),
    id: 'guide-companion-test',
    name: 'Santiago Bilingüe',
    privateRates: normalizeGuidePrivateRates({
      volcan: 350000,
      paramo: 250000,
      nevado: 900000,
      cascadas: 200000,
    }),
  };

  const candidates = getCompanionCandidates([primaryGuide, companionGuide], primaryGuide.id);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].id, companionGuide.id);

  const combined = calculatePrivateGuidePricing({
    guide: primaryGuide,
    routeType: 'volcan',
    days: 2,
    selectedAddonIds: [customSpecs[0].id, customSpecs[1].id],
    companionGuides: [companionGuide, companionGuide], // duplicate deduped
  });
  assert.equal(combined.dailyRateCOP, 400000);
  assert.equal(combined.addons.length, 2);
  assert.equal(combined.addonsDailyCOP, 80000);
  assert.equal(combined.addonsTotalCOP, 160000);
  assert.equal(combined.companions.length, 1);
  assert.equal(combined.companionsDailyCOP, 350000);
  assert.equal(combined.companionsTotalCOP, 700000);
  assert.equal(combined.combinedDailyRateCOP, 830000);
  assert.equal(combined.additionalDaysCOP, 830000);
  assert.equal(combined.totalCOP, 1660000);
});

test('calculateCartTotals computes subtotal, free shipping threshold, and totals accurately', () => {
  const empty = calculateCartTotals([]);
  assert.equal(empty.itemCount, 0);
  assert.equal(empty.shippingCOP, 0);
  assert.equal(empty.totalCOP, 0);

  const underThreshold = calculateCartTotals([
    {
      productId: 'prod-cafe-buesaco',
      name: 'Café',
      variant: 'Grano',
      priceCOP: 42000,
      quantity: 2,
      imageUrl: '',
      maxStock: 10,
    },
  ]);
  assert.equal(underThreshold.subtotalCOP, 84000);
  assert.equal(underThreshold.shippingCOP, STANDARD_SHIPPING_COP);
  assert.equal(underThreshold.totalCOP, 84000 + STANDARD_SHIPPING_COP);
  assert.equal(underThreshold.remainingForFreeShippingCOP, FREE_SHIPPING_THRESHOLD_COP - 84000);

  const overThreshold = calculateCartTotals([
    {
      productId: 'prod-ruana-galeras',
      name: 'Ruana',
      variant: 'Única',
      priceCOP: 245000,
      quantity: 1,
      imageUrl: '',
      maxStock: 5,
    },
  ]);
  assert.equal(overThreshold.shippingCOP, 0);
  assert.equal(overThreshold.totalCOP, 245000);
});

test('validation helpers reject empty or malformed fields and pass valid input', () => {
  const badRes = validateReservationInput(
    { fullName: 'A', email: 'not-an-email', documentId: '12', emergencyPhone: '123', spots: 10 },
    4
  );
  assert.ok(badRes.fullName);
  assert.ok(badRes.email);
  assert.ok(badRes.documentId);
  assert.ok(badRes.emergencyPhone);
  assert.ok(badRes.spots);

  const goodRes = validateReservationInput(
    {
      fullName: 'Laura Urbano',
      email: 'laura@ejemplo.co',
      documentId: '1085321456',
      emergencyPhone: '3104567890',
      spots: 2,
    },
    4
  );
  assert.equal(Object.keys(goodRes).length, 0);

  const badAuth = validateAuthInput('register', {
    fullName: 'Lu',
    email: 'bad',
    password: 'short',
    confirmPassword: 'other',
  });
  assert.equal(Object.keys(badAuth).length, 4);

  const badCheckout = validateCheckoutInput({
    customerName: '',
    email: 'x',
    phone: '1',
    city: '',
    address: 'abc',
  });
  assert.equal(Object.keys(badCheckout).length, 5);

  const badInquiry = validateInquiryInput({
    name: '',
    email: 'bad',
    topic: '',
    message: 'hola',
  });
  assert.equal(Object.keys(badInquiry).length, 4);

  const validDonationNoNotes = validateInquiryInput({
    name: 'Camila Paz',
    email: 'camila@example.com',
    topic: 'Donación económica para conservación',
    message: '',
    source: 'territorio',
  });
  assert.equal(Object.keys(validDonationNoNotes).length, 0);
});

test('generateQrMatrix produces deterministic 21x21 matrix with finder patterns', () => {
  const m1 = generateQrMatrix('NT-2026-4821');
  const m2 = generateQrMatrix('NT-2026-4821');
  const m3 = generateQrMatrix('NT-2026-9999');

  assert.equal(m1.length, 21);
  assert.equal(m1[0].length, 21);
  assert.deepEqual(m1, m2);
  assert.notDeepEqual(m1, m3);
  // Top-left finder corner must be filled
  assert.equal(m1[0][0], true);
  assert.equal(m1[3][3], true);
  assert.equal(m1[1][1], false);
});

import {
  calculateReservationPricing,
  computeAdminMetrics,
  isSafeMediaUrl,
  MAX_AUDIO_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  normalizeGroupDiscountRule,
  validateMediaFileMeta,
  validateReviewInput,
} from './tribuLogic';

test('validateReservationInput allows booking more than 6 spots up to availableSpots and prevents overselling', () => {
  const largeValid = validateReservationInput(
    {
      fullName: 'Camilo Erazo',
      email: 'camilo@ejemplo.co',
      documentId: '1085999888',
      emergencyPhone: '3125550000',
      spots: 12,
    },
    15
  );
  assert.equal(Object.keys(largeValid).length, 0);

  const oversell = validateReservationInput(
    {
      fullName: 'Camilo Erazo',
      email: 'camilo@ejemplo.co',
      documentId: '1085999888',
      emergencyPhone: '3125550000',
      spots: 16,
    },
    15
  );
  assert.ok(oversell.spots);

  const soldOut = validateReservationInput(
    {
      fullName: 'Camilo Erazo',
      email: 'camilo@ejemplo.co',
      documentId: '1085999888',
      emergencyPhone: '3125550000',
      spots: 1,
    },
    0
  );
  assert.ok(soldOut.spots);
});

test('normalizeGroupDiscountRule validates threshold and percentage bounds', () => {
  assert.deepEqual(normalizeGroupDiscountRule(8, 15), { minSpots: 8, percent: 15 });
  assert.equal(normalizeGroupDiscountRule(1, 15), null);
  assert.equal(normalizeGroupDiscountRule(8, 0), null);
  assert.equal(normalizeGroupDiscountRule(8, 95), null);
  assert.equal(normalizeGroupDiscountRule(null, 15), null);
  assert.equal(normalizeGroupDiscountRule(4.5, 10), null);
});

test('calculateReservationPricing announces before threshold and applies discount at or above threshold', () => {
  const before = calculateReservationPricing(150000, 5, { minSpots: 8, percent: 15 });
  assert.equal(before.applied, false);
  assert.equal(before.subtotalCOP, 750000);
  assert.equal(before.discountPercent, 0);
  assert.equal(before.discountAmountCOP, 0);
  assert.equal(before.totalCOP, 750000);
  assert.equal(before.spotsNeededForDiscount, 3);
  assert.deepEqual(before.rule, { minSpots: 8, percent: 15 });

  const atThreshold = calculateReservationPricing(150000, 8, { minSpots: 8, percent: 15 });
  assert.equal(atThreshold.applied, true);
  assert.equal(atThreshold.subtotalCOP, 1200000);
  assert.equal(atThreshold.discountPercent, 15);
  assert.equal(atThreshold.discountAmountCOP, 180000);
  assert.equal(atThreshold.totalCOP, 1020000);
  assert.equal(atThreshold.spotsNeededForDiscount, 0);

  const aboveThreshold = calculateReservationPricing(150000, 10, { minSpots: 8, percent: 15 });
  assert.equal(aboveThreshold.applied, true);
  assert.equal(aboveThreshold.subtotalCOP, 1500000);
  assert.equal(aboveThreshold.discountAmountCOP, 225000);
  assert.equal(aboveThreshold.totalCOP, 1275000);

  const disabled = calculateReservationPricing(150000, 10, { minSpots: null, percent: 0 });
  assert.equal(disabled.applied, false);
  assert.equal(disabled.rule, null);
  assert.equal(disabled.totalCOP, 1500000);
});

test('validateMediaFileMeta enforces 5 MB image cap, 15 MB video/audio caps, and blocks SVG/executables', () => {
  assert.equal(validateMediaFileMeta({ mimeType: 'image/png', sizeBytes: 1024 * 500 }).ok, true);
  assert.equal(
    validateMediaFileMeta({ mimeType: 'image/jpeg', sizeBytes: MAX_IMAGE_SIZE_BYTES + 1 }).ok,
    false
  );
  assert.equal(validateMediaFileMeta({ mimeType: 'video/mp4', sizeBytes: 10 * 1024 * 1024 }).ok, true);
  assert.equal(
    validateMediaFileMeta({ mimeType: 'video/webm', sizeBytes: MAX_VIDEO_SIZE_BYTES + 1 }).ok,
    false
  );
  const mp3Check = validateMediaFileMeta({ mimeType: 'audio/mpeg', sizeBytes: 4 * 1024 * 1024 });
  assert.equal(mp3Check.ok, true);
  if (mp3Check.ok) assert.equal(mp3Check.kind, 'audio');
  assert.equal(validateMediaFileMeta({ mimeType: 'audio/wav', sizeBytes: 2 * 1024 * 1024 }).ok, true);
  assert.equal(
    validateMediaFileMeta({ mimeType: 'audio/ogg', sizeBytes: MAX_AUDIO_SIZE_BYTES + 1 }).ok,
    false
  );
  assert.equal(validateMediaFileMeta({ mimeType: 'image/svg+xml', sizeBytes: 512 }).ok, false);
});

test('isSafeMediaUrl allows local assets, uploads, and https while blocking javascript and data schemes', () => {
  assert.equal(isSafeMediaUrl('/uploads/abc.png'), true);
  assert.equal(isSafeMediaUrl('/src/assets/images/test.jpg'), true);
  assert.equal(isSafeMediaUrl('https://example.com/photo.jpg'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeMediaUrl('/uploads/../../etc/passwd'), false);
});

test('validateReviewInput validates rating bounds and minimum text length', () => {
  const bad = validateReviewInput({
    authorName: 'A',
    expeditionName: 'x',
    rating: 6,
    comment: 'corto',
  });
  assert.equal(Object.keys(bad).length, 4);

  const ok = validateReviewInput({
    authorName: 'Camila',
    expeditionName: 'Laguna de La Cocha',
    rating: 5,
    comment: 'Una experiencia inolvidable con los guías locales de El Encano.',
  });
  assert.equal(Object.keys(ok).length, 0);
});

test('computeAdminMetrics separates verified revenue, pending revenue, and cancelled reservations', () => {
  const metrics = computeAdminMetrics({
    reservations: [
      { status: 'Pagada', paymentStatus: 'Verificado', totalCOP: 165000, spots: 2 },
      { status: 'Pendiente de pago', paymentStatus: 'Pendiente', totalCOP: 195000, spots: 1 },
      { status: 'Cancelada', paymentStatus: 'Reembolsado', totalCOP: 210000, spots: 1 },
    ],
    orders: [
      { status: 'Pagado', paymentStatus: 'Verificado', totalCOP: 245000 },
      { status: 'Confirmado', paymentStatus: 'Pendiente', totalCOP: 60000 },
      { status: 'Cancelado', paymentStatus: 'Reembolsado', totalCOP: 42000 },
    ],
  });

  assert.equal(metrics.verifiedRevenueCOP, 165000 + 245000);
  assert.equal(metrics.pendingRevenueCOP, 195000 + 60000);
  assert.equal(metrics.activeReservationsCount, 2);
  assert.equal(metrics.cancelledReservationsCount, 1);
  assert.equal(metrics.refundedReservationsCount, 1);
  assert.equal(metrics.refundedTotalCOP, 210000);
  assert.equal(metrics.verifiedOrdersCount, 1);
  assert.equal(metrics.totalBookedSpots, 3);
});

import { validateReservationRefundInput } from './tribuLogic';

test('validateReservationRefundInput accepts valid full/partial refunds and rejects invalid values', () => {
  const full = validateReservationRefundInput({
    amountCOP: 175000,
    maxAllowedCOP: 175000,
    method: 'Nequi',
    note: 'Devolución total acordada',
  });
  assert.equal(full.ok, true);
  assert.equal(full.amountCOP, 175000);
  assert.equal(full.method, 'Nequi');
  assert.equal(full.note, 'Devolución total acordada');

  const partial = validateReservationRefundInput({
    amountCOP: '90000',
    maxAllowedCOP: 175000,
    method: 'Transferencia bancaria',
    note: '  Parcial  ',
  });
  assert.equal(partial.ok, true);
  assert.equal(partial.amountCOP, 90000);
  assert.equal(partial.note, 'Parcial');

  const overCap = validateReservationRefundInput({
    amountCOP: 200000,
    maxAllowedCOP: 175000,
    method: 'Efectivo',
  });
  assert.equal(overCap.ok, false);

  const zero = validateReservationRefundInput({
    amountCOP: 0,
    maxAllowedCOP: 175000,
    method: 'Efectivo',
  });
  assert.equal(zero.ok, false);

  const badMethod = validateReservationRefundInput({
    amountCOP: 50000,
    maxAllowedCOP: 175000,
    method: 'Crypto',
  });
  assert.equal(badMethod.ok, false);
});

import {
  normalizeExpeditionIncludes,
  normalizeExpeditionItinerary,
} from './tribuLogic';

test('normalizeExpeditionIncludes and normalizeExpeditionItinerary trim, deduplicate, and drop empty entries', () => {
  const includes = normalizeExpeditionIncludes([
    '  Transporte ida y regreso  ',
    '',
    'transporte ida y regreso',
    'Guianza certificada',
    42,
  ]);
  assert.deepEqual(includes, ['Transporte ida y regreso', 'Guianza certificada']);

  const itinerary = normalizeExpeditionItinerary([
    { time: ' 05:30 ', activity: '  Salida desde Pasto  ' },
    { time: '   ', activity: '   ' },
    { time: '', activity: 'Almuerzo comunitario' },
    { time: '15:30', activity: '' },
    null,
  ]);
  assert.deepEqual(itinerary, [
    { time: '05:30', activity: 'Salida desde Pasto' },
    { time: 'Por definir', activity: 'Almuerzo comunitario' },
    { time: '15:30', activity: 'Actividad programada' },
  ]);
});

import {
  extractGoogleSpreadsheetId,
  validateReservationWithTravelers,
} from './tribuLogic';
import {
  buildCsvString,
  buildDatabaseSheets,
  buildEventDatabaseGroups,
  buildExcelXlsxBytes,
  EVENT_EXCEL_TRAVELER_HEADERS,
  partitionEventDatabaseGroups,
  sanitizeSpreadsheetCell,
  slugifyFilenamePart,
  toggleArchivedEventDatabaseId,
} from './spreadsheetExport';

test('validateReservationWithTravelers validates self/other and requires all traveler fields including city and meal', () => {
  const incompleteGroup = validateReservationWithTravelers(
    {
      bookingFor: 'other',
      emergencyPhone: '3104445566',
      spots: 2,
      travelers: [
        {
          fullName: 'Sofía Martínez',
          documentId: '1085111222',
          age: 29,
          gender: 'Femenino',
          departureCity: 'Pasto',
          phone: '3101112233',
          mealPreference: 'Vegetariana',
          email: 'sofia@ejemplo.co',
          nationality: 'Colombiana',
        },
        {
          fullName: 'A',
          documentId: '12',
          age: 0,
          gender: '',
          departureCity: '',
          phone: '123',
          mealPreference: '',
          email: 'invalido',
          nationality: '',
        },
      ],
    },
    10
  );
  assert.ok(incompleteGroup.errors.traveler_1_fullName);
  assert.ok(incompleteGroup.errors.traveler_1_documentId);
  assert.ok(incompleteGroup.errors.traveler_1_age);
  assert.ok(incompleteGroup.errors.traveler_1_gender);
  assert.ok(incompleteGroup.errors.traveler_1_departureCity);
  assert.ok(incompleteGroup.errors.traveler_1_phone);
  assert.ok(incompleteGroup.errors.traveler_1_mealPreference);
  assert.ok(incompleteGroup.errors.traveler_1_email);
  assert.ok(incompleteGroup.errors.traveler_1_nationality);

  const completeGroup = validateReservationWithTravelers(
    {
      bookingFor: 'self',
      emergencyPhone: '3104445566',
      spots: 2,
      travelers: [
        {
          fullName: 'Sofía Martínez',
          documentId: '1085111222',
          age: 29,
          gender: 'Femenino',
          departureCity: 'Pasto',
          phone: '3101112233',
          mealPreference: 'Vegetariana',
          email: 'sofia@ejemplo.co',
          nationality: 'Colombiana',
        },
        {
          fullName: 'Andrés Benavides',
          documentId: '1085333444',
          age: 31,
          gender: 'Masculino',
          departureCity: 'Ipiales',
          phone: '3159998877',
          mealPreference: 'Estándar',
          email: 'andres@ejemplo.co',
          nationality: 'Ecuatoriana',
        },
      ],
    },
    10
  );
  assert.equal(Object.keys(completeGroup.errors).length, 0);
  assert.equal(completeGroup.normalizedTravelers.length, 2);
  assert.equal(completeGroup.normalizedTravelers[0].departureCity, 'Pasto');
  assert.equal(completeGroup.normalizedTravelers[0].phone, '3101112233');
  assert.equal(completeGroup.normalizedTravelers[0].mealPreference, 'Vegetariana');
  assert.equal(completeGroup.normalizedTravelers[1].nationality, 'Ecuatoriana');
});

test('extractGoogleSpreadsheetId parses Google Sheets URLs and raw IDs safely', () => {
  assert.equal(
    extractGoogleSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'
    ),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(
    extractGoogleSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(extractGoogleSpreadsheetId('not-a-valid-sheet'), null);
});

test('spreadsheetExport neutralizes formula injection and produces valid multi-sheet XLSX archive', () => {
  assert.equal(sanitizeSpreadsheetCell('=HYPERLINK("http://evil")'), "'=HYPERLINK(\"http://evil\")");
  assert.equal(sanitizeSpreadsheetCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeSpreadsheetCell(195000), 195000);

  const sheets = buildDatabaseSheets({
    users: [
      {
        id: 'u-1',
        fullName: 'Laura Urbano',
        email: 'laura@ejemplo.co',
        city: 'Pasto',
        joinedAt: '2026-12-01T10:00:00.000Z',
        role: 'member',
        authProvider: 'google',
      },
    ],
    reservations: [
      {
        id: 'r-1',
        code: 'NT-2026-TEST1',
        expeditionId: 'exp-1',
        expeditionTitle: 'Volcán Galeras',
        dateLabel: '26 Dic 2026',
        meetingPoint: 'Pasto',
        userId: 'u-1',
        bookedByName: 'Laura Urbano',
        bookedByEmail: 'laura@ejemplo.co',
        bookingFor: 'self',
        fullName: 'Laura Urbano',
        email: 'laura@ejemplo.co',
        documentId: '1085111222',
        emergencyPhone: '3105551111',
        spots: 2,
        travelers: [
          {
            fullName: 'Laura Urbano',
            documentId: '1085111222',
            age: 28,
            gender: 'Femenino',
            email: 'laura@ejemplo.co',
            nationality: 'Colombiana',
          },
          {
            fullName: '=EVIL()',
            documentId: '1085999000',
            age: 30,
            gender: 'Masculino',
            email: 'acomp@ejemplo.co',
            nationality: 'Colombiana',
          },
        ],
        totalCOP: 390000,
        createdAt: '2026-12-01T11:00:00.000Z',
        status: 'Pendiente de pago',
        paymentStatus: 'Pendiente',
      },
    ],
    orders: [],
  });

  assert.equal(sheets.length, 3);
  assert.equal(sheets[0].name, 'Usuarios Registrados');
  assert.equal(sheets[1].name, 'Reservas y Viajeros');
  assert.equal(sheets[1].rows.length, 2);
  // Formula in companion name is neutralized
  const travelerNameCol = sheets[1].headers.indexOf('Nombre viajero');
  assert.ok(travelerNameCol >= 0);
  assert.equal(sheets[1].rows[1][travelerNameCol], "'=EVIL()");

  const csv = buildCsvString(sheets[1]);
  assert.ok(csv.includes('NT-2026-TEST1'));
  assert.ok(csv.includes("'=EVIL()"));

  const xlsxBytes = buildExcelXlsxBytes(sheets);
  // Valid PKZIP signature (0x50 0x4B 0x03 0x04)
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);
  assert.equal(xlsxBytes[2], 0x03);
  assert.equal(xlsxBytes[3], 0x04);
  assert.ok(xlsxBytes.length > 500);
});

test('buildEventDatabaseGroups separates every departure date and exports only the 6 main traveler columns to Excel', () => {
  assert.equal(slugifyFilenamePart('Ruta de las Terrazas · Cañón del Guáitara'), 'Ruta_de_las_Terrazas_Canon_del_Guaitara');

  const expA = {
    ...SEED_EXPEDITIONS[0],
    departures: [
      {
        id: 'dep-a-1',
        dateISO: '2026-12-06',
        dateLabel: '06 Dic 2026',
        totalSpots: 12,
        availableSpots: 10,
      },
      {
        id: 'dep-a-2',
        dateISO: '2026-12-26',
        dateLabel: '26 Dic 2026',
        totalSpots: 12,
        availableSpots: 11,
      },
    ],
  };
  const expB = {
    ...SEED_EXPEDITIONS[1],
    departures: [
      {
        id: 'dep-b-1',
        dateISO: '2027-01-09',
        dateLabel: '09 Ene 2027',
        totalSpots: 10,
        availableSpots: 10,
      },
    ],
  };

  const groups = buildEventDatabaseGroups({
    expeditions: [expA, expB],
    dateStamp: '2026-12-06',
    reservations: [
      {
        id: 'res-a1',
        code: 'NT-2026-A1',
        expeditionId: expA.id,
        expeditionTitle: expA.title,
        departureId: 'dep-a-1',
        departureDateISO: '2026-12-06',
        dateLabel: '06 Dic 2026',
        meetingPoint: expA.meetingPoint,
        userId: 'u-1',
        fullName: 'Sofía Pantoja',
        email: 'sofia@ejemplo.co',
        documentId: '1085000111',
        emergencyPhone: '3101112222',
        spots: 2,
        travelers: [
          {
            fullName: 'Sofía Pantoja',
            documentId: '1085000111',
            age: 29,
            gender: 'Femenino',
            departureCity: 'Pasto',
            phone: '3107778899',
            mealPreference: 'Vegetariana',
            email: 'sofia@ejemplo.co',
            nationality: 'Colombiana',
          },
          {
            fullName: 'Andrés Eraso',
            documentId: '1085000222',
            age: 31,
            gender: 'Masculino',
            departureCity: 'Ipiales',
            phone: '3186665544',
            mealPreference: 'Estándar',
            email: 'andres@ejemplo.co',
            nationality: 'Colombiana',
          },
        ],
        totalCOP: 330000,
        createdAt: '2026-12-01T10:00:00.000Z',
        status: 'Pagada',
        paymentStatus: 'Verificado',
      },
      {
        id: 'res-a2',
        code: 'NT-2026-A2',
        expeditionId: expA.id,
        expeditionTitle: expA.title,
        departureId: 'dep-a-2',
        departureDateISO: '2026-12-26',
        dateLabel: '26 Dic 2026',
        meetingPoint: expA.meetingPoint,
        userId: 'u-3',
        fullName: 'Mateo Díaz',
        email: 'mateo@ejemplo.co',
        documentId: '1085000444',
        emergencyPhone: '3104445555',
        spots: 1,
        travelers: [
          {
            fullName: 'Mateo Díaz',
            documentId: '1085000444',
            age: 25,
            gender: 'Masculino',
            departureCity: 'Cali',
            phone: '3204443322',
            mealPreference: 'Sin gluten',
            email: 'mateo@ejemplo.co',
            nationality: 'Colombiana',
          },
        ],
        totalCOP: 165000,
        createdAt: '2026-12-02T10:00:00.000Z',
        status: 'Pagada',
        paymentStatus: 'Verificado',
      },
      {
        id: 'res-old1',
        code: 'NT-2026-OLD1',
        expeditionId: 'exp-deleted-legacy',
        expeditionTitle: 'Travesía Histórica Azufral',
        dateLabel: '10 Oct 2026',
        meetingPoint: 'Túquerres',
        userId: 'u-2',
        fullName: 'Carlos Luna',
        email: 'carlos@ejemplo.co',
        documentId: '1085000333',
        emergencyPhone: '3103334444',
        spots: 1,
        totalCOP: 180000,
        createdAt: '2026-10-01T10:00:00.000Z',
        status: 'Pendiente de pago',
        paymentStatus: 'Pendiente',
      },
    ],
  });

  // 2 separate date databases for expA + 1 for expB + 1 historical = 4 isolated per-date databases
  assert.equal(groups.length, 4);

  const groupA1 = groups.find((g) => g.eventId === `${expA.id}::2026-12-06`);
  const groupA2 = groups.find((g) => g.eventId === `${expA.id}::2026-12-26`);
  const groupB = groups.find((g) => g.eventId === `${expB.id}::2027-01-09`);
  const groupOld = groups.find((g) => g.expeditionId === 'exp-deleted-legacy');

  assert.ok(groupA1);
  assert.ok(groupA2);
  assert.equal(groupA1.dateLabel, '06 Dic 2026');
  assert.equal(groupA1.totalReservations, 1);
  assert.equal(groupA1.totalTravelers, 2);
  assert.equal(groupA1.verifiedRevenueCOP, 330000);
  assert.ok(groupA1.excelFilename.includes('2026_12_06.xlsx'));

  // Second date of the SAME expedition is strictly isolated — never mixed!
  assert.equal(groupA2.dateLabel, '26 Dic 2026');
  assert.equal(groupA2.totalReservations, 1);
  assert.equal(groupA2.totalTravelers, 1);
  assert.equal(groupA2.verifiedRevenueCOP, 165000);
  assert.ok(groupA2.excelFilename.includes('2026_12_26.xlsx'));

  // Streamlined Excel sheet contains ONLY the 7 requested columns in exact order
  assert.deepEqual(groupA1.excelSheet.headers, EVENT_EXCEL_TRAVELER_HEADERS);
  assert.deepEqual(groupA1.excelSheet.headers, [
    'Nombre completo',
    'Cédula',
    'Edad',
    'Ciudad de salida',
    'Celular',
    'Comida',
    'Género',
  ]);
  assert.deepEqual(groupA1.excelSheet.rows[0], [
    'Sofía Pantoja',
    '1085000111',
    29,
    'Pasto',
    '3107778899',
    'Vegetariana',
    'Femenino',
  ]);
  assert.deepEqual(groupA1.excelSheet.rows[1], [
    'Andrés Eraso',
    '1085000222',
    31,
    'Ipiales',
    '3186665544',
    'Estándar',
    'Masculino',
  ]);

  // Web database table retains ALL operational details (QR code, email, COP, etc.)
  assert.ok(groupA1.sheet.headers.includes('Código QR'));
  assert.ok(groupA1.sheet.headers.includes('Ciudad de salida'));
  assert.ok(groupA1.sheet.headers.includes('Celular'));
  assert.ok(groupA1.sheet.headers.includes('Comida'));
  assert.equal(groupA1.sheet.rows.length, 2);

  // Single-date XLSX export includes ONLY the 7 main columns and NEVER leaks QR/email/other dates
  const singleDateXlsx = buildExcelXlsxBytes([groupA1.excelSheet]);
  assert.equal(singleDateXlsx[0], 0x50);
  assert.equal(singleDateXlsx[1], 0x4b);
  const decodedText = new TextDecoder().decode(singleDateXlsx);
  assert.ok(decodedText.includes('Sofía Pantoja'));
  assert.ok(decodedText.includes('3107778899'));
  assert.ok(decodedText.includes('Vegetariana'));
  assert.ok(decodedText.includes('Pasto'));
  assert.equal(decodedText.includes('NT-2026-A1'), false);
  assert.equal(decodedText.includes('sofia@ejemplo.co'), false);
  assert.equal(decodedText.includes('Mateo Díaz'), false);
  assert.equal(decodedText.includes('NT-2026-OLD1'), false);

  assert.ok(groupB);
  assert.equal(groupB.totalReservations, 0);
  assert.equal(groupB.totalTravelers, 0);
  assert.equal(groupB.isArchived, false);

  assert.ok(groupOld);
  assert.equal(groupOld.isArchived, true);
  assert.equal(groupOld.pendingReservations, 1);
  assert.equal(groupOld.pendingRevenueCOP, 180000);
});

test('toggleArchivedEventDatabaseId and partitionEventDatabaseGroups archive individual date databases without affecting other dates', () => {
  const expA = {
    ...SEED_EXPEDITIONS[0],
    departures: [
      { id: 'd1', dateISO: '2026-12-06', dateLabel: '06 Dic 2026', totalSpots: 10, availableSpots: 9 },
      { id: 'd2', dateISO: '2026-12-26', dateLabel: '26 Dic 2026', totalSpots: 10, availableSpots: 10 },
    ],
  };
  const expB = {
    ...SEED_EXPEDITIONS[1],
    departures: [
      { id: 'db1', dateISO: '2027-01-09', dateLabel: '09 Ene 2027', totalSpots: 10, availableSpots: 10 },
    ],
  };

  const groups = buildEventDatabaseGroups({
    expeditions: [expA, expB],
    dateStamp: '2026-12-06',
    reservations: [
      {
        id: 'res-arch-1',
        code: 'NT-2026-ARCH1',
        expeditionId: expA.id,
        expeditionTitle: expA.title,
        departureId: 'd1',
        departureDateISO: '2026-12-06',
        dateLabel: '06 Dic 2026',
        meetingPoint: expA.meetingPoint,
        userId: 'u-1',
        fullName: 'Lucía Narváez',
        email: 'lucia@ejemplo.co',
        documentId: '1085000999',
        emergencyPhone: '3109998888',
        spots: 1,
        totalCOP: 165000,
        createdAt: '2026-12-01T10:00:00.000Z',
        status: 'Pagada',
        paymentStatus: 'Verificado',
      },
    ],
  });

  const targetDateId = `${expA.id}::2026-12-06`;
  const otherDateId = `${expA.id}::2026-12-26`;

  // Archive ONLY the 06 Dic 2026 departure of expA
  const archivedOnce = toggleArchivedEventDatabaseId([], targetDateId, true);
  assert.deepEqual(archivedOnce, [targetDateId]);
  const archivedTwice = toggleArchivedEventDatabaseId(archivedOnce, targetDateId, true);
  assert.deepEqual(archivedTwice, [targetDateId]);

  // Partition moves ONLY that date into storedGroups while 26 Dic 2026 stays active
  const { activeGroups, storedGroups } = partitionEventDatabaseGroups(groups, archivedTwice);
  assert.equal(activeGroups.length, 2);
  assert.ok(activeGroups.some((g) => g.eventId === otherDateId));
  assert.equal(storedGroups.length, 1);
  assert.equal(storedGroups[0].eventId, targetDateId);
  assert.equal(storedGroups[0].totalTravelers, 1);
  assert.equal(storedGroups[0].sheet.rows.length, 1);

  // Restore returns it to activeGroups with 0 storedGroups
  const restoredIds = toggleArchivedEventDatabaseId(archivedTwice, targetDateId, false);
  assert.deepEqual(restoredIds, []);
  const afterRestore = partitionEventDatabaseGroups(groups, restoredIds);
  assert.equal(afterRestore.activeGroups.length, 3);
  assert.equal(afterRestore.storedGroups.length, 0);
});

test('normalizeGroupDiscountTiers sorts ascending, deduplicates, and preserves legacy fallback', () => {
  const sorted = normalizeGroupDiscountTiers([
    { minSpots: 12, percent: 5 },
    { minSpots: 8, percent: 3 },
    { minSpots: 1, percent: 50 },
    { minSpots: 16, percent: 10 },
  ]);
  assert.deepEqual(sorted, [
    { minSpots: 8, percent: 3 },
    { minSpots: 12, percent: 5 },
    { minSpots: 16, percent: 10 },
  ]);

  const legacyFallback = normalizeGroupDiscountTiers(undefined, 8, 15);
  assert.deepEqual(legacyFallback, [{ minSpots: 8, percent: 15 }]);

  const explicitlyCleared = normalizeGroupDiscountTiers([], 8, 15);
  assert.deepEqual(explicitlyCleared, []);

  assert.equal(formatGroupDiscountSummary(sorted, 'compact'), 'Hasta 10% desde 8 cupos');
  assert.equal(
    formatGroupDiscountSummary(sorted, 'descriptive'),
    'Descuentos hasta 10% desde 8 cupos'
  );
  assert.equal(formatGroupDiscountSummary(legacyFallback, 'compact'), '-15% desde 8 cupos');
  assert.equal(formatGroupDiscountSummary([], 'compact'), null);
});

test('calculateReservationPricing applies progressive discount tiers and tracks next tier', () => {
  const tiers = [
    { minSpots: 8, percent: 3 },
    { minSpots: 12, percent: 5 },
    { minSpots: 16, percent: 8 },
  ];

  // Below first tier (5 spots)
  const p5 = calculateReservationPricing(100000, 5, { tiers });
  assert.equal(p5.applied, false);
  assert.equal(p5.discountPercent, 0);
  assert.equal(p5.activeTier, null);
  assert.deepEqual(p5.nextTier, { minSpots: 8, percent: 3 });
  assert.equal(p5.spotsNeededForNextTier, 3);
  assert.equal(p5.totalCOP, 500000);

  // At first tier (8 spots -> 3%, next tier 12 spots -> 5%)
  const p8 = calculateReservationPricing(100000, 8, { tiers });
  assert.equal(p8.applied, true);
  assert.equal(p8.discountPercent, 3);
  assert.equal(p8.discountAmountCOP, 24000);
  assert.equal(p8.totalCOP, 776000);
  assert.deepEqual(p8.activeTier, { minSpots: 8, percent: 3 });
  assert.deepEqual(p8.nextTier, { minSpots: 12, percent: 5 });
  assert.equal(p8.spotsNeededForNextTier, 4);

  // Between tier 1 and tier 2 (10 spots -> still 3%, needs 2 more for 5%)
  const p10 = calculateReservationPricing(100000, 10, { tiers });
  assert.equal(p10.discountPercent, 3);
  assert.equal(p10.spotsNeededForNextTier, 2);

  // At tier 2 (12 spots -> 5%, next tier 16 spots -> 8%)
  const p12 = calculateReservationPricing(100000, 12, { tiers });
  assert.equal(p12.applied, true);
  assert.equal(p12.discountPercent, 5);
  assert.equal(p12.discountAmountCOP, 60000);
  assert.equal(p12.totalCOP, 1140000);
  assert.deepEqual(p12.activeTier, { minSpots: 12, percent: 5 });
  assert.deepEqual(p12.nextTier, { minSpots: 16, percent: 8 });
  assert.equal(p12.spotsNeededForNextTier, 4);

  // At highest tier (16+ spots -> 8%, no next tier)
  const p18 = calculateReservationPricing(100000, 18, { tiers });
  assert.equal(p18.applied, true);
  assert.equal(p18.discountPercent, 8);
  assert.equal(p18.discountAmountCOP, 144000);
  assert.equal(p18.totalCOP, 1656000);
  assert.deepEqual(p18.activeTier, { minSpots: 16, percent: 8 });
  assert.equal(p18.nextTier, null);
  assert.equal(p18.spotsNeededForNextTier, 0);
});

test('recurring expedition departures sort chronologically, filter past dates, and advance primary summary', () => {
  assert.equal(formatDateISOToSpanishLabel('2027-01-20'), '20 Ene 2027');
  assert.equal(formatDateISOToSpanishLabel('2026-12-26'), '26 Dic 2026');
  assert.equal(addOneMonthISO('2026-12-26'), '2027-01-26');

  const deps = normalizeExpeditionDepartures([
    { id: 'd3', dateISO: '2027-02-20', dateLabel: '', totalSpots: 20, availableSpots: 20 },
    { id: 'd1', dateISO: '2026-11-10', dateLabel: '10 Nov 2026', totalSpots: 20, availableSpots: 4 },
    { id: 'd2', dateISO: '2027-01-20', dateLabel: '', totalSpots: 20, availableSpots: 15 },
  ]);

  assert.equal(deps.length, 3);
  assert.deepEqual(
    deps.map((d) => d.dateISO),
    ['2026-11-10', '2027-01-20', '2027-02-20']
  );
  assert.equal(deps[1].dateLabel, '20 Ene 2027');
  assert.equal(deps[2].dateLabel, '20 Feb 2027');

  const exp = {
    dateISO: '2026-11-10',
    dateLabel: '10 Nov 2026',
    totalSpots: 20,
    availableSpots: 4,
    departures: deps,
  };

  // On 2026-12-01, 2026-11-10 is past, so only Jan & Feb 2027 are bookable
  const bookable = getBookableDepartures(exp, '2026-12-01');
  assert.deepEqual(
    bookable.map((d) => d.dateISO),
    ['2027-01-20', '2027-02-20']
  );

  const primary = getPrimaryDeparture(exp, '2026-12-01');
  assert.equal(primary?.dateISO, '2027-01-20');
  assert.equal(primary?.availableSpots, 15);

  syncExpeditionSummaryFromDepartures(exp, '2026-12-01');
  assert.equal(exp.dateISO, '2027-01-20');
  assert.equal(exp.dateLabel, '20 Ene 2027');
  assert.equal(exp.availableSpots, 15);
});

import {
  BACKGROUND_PATTERNS,
  clampPatternOpacity,
  clampPatternRandomIntervalSec,
  DEFAULT_PATTERN_OPACITY,
  DEFAULT_PATTERN_RANDOM_INTERVAL_SEC,
  formatPatternIntervalLabel,
  isValidBackgroundPatternId,
  normalizeBackgroundPatternPool,
  pickNextRandomBackgroundPattern,
} from './tribuLogic';

test('BACKGROUND_PATTERNS exposes 17 unique nature designs, validates ids/opacity/interval, and honors multi-select pool', () => {
  assert.equal(BACKGROUND_PATTERNS.length, 17);
  const uniqueIds = new Set(BACKGROUND_PATTERNS.map((p) => p.id));
  assert.equal(uniqueIds.size, 17);

  for (const p of BACKGROUND_PATTERNS) {
    assert.equal(isValidBackgroundPatternId(p.id), true);
  }
  // Removed designs must no longer be accepted
  for (const removed of [
    'lagunas-sagradas',
    'cascadas-niebla',
    'condor-andino',
    'fumarolas-azufre',
    'nubes-paramo',
    'huellas-sendero',
  ]) {
    assert.equal(isValidBackgroundPatternId(removed), false);
  }
  // New designs & moon phases must be accepted
  assert.equal(isValidBackgroundPatternId('copos-nieve'), true);
  assert.equal(isValidBackgroundPatternId('hojas-otono'), true);
  assert.equal(isValidBackgroundPatternId('flor-sakura'), true);
  assert.equal(isValidBackgroundPatternId('luna-fases'), true);
  assert.equal(isValidBackgroundPatternId('invalid-pattern'), false);

  assert.equal(clampPatternOpacity(-0.4), 0);
  assert.equal(clampPatternOpacity(0), 0);
  assert.equal(clampPatternOpacity(0.75), 0.75);
  assert.equal(clampPatternOpacity(1.8), 1);
  assert.equal(clampPatternOpacity('not-a-number'), DEFAULT_PATTERN_OPACITY);

  assert.equal(clampPatternRandomIntervalSec(1), 5);
  assert.equal(clampPatternRandomIntervalSec(45), 45);
  assert.equal(clampPatternRandomIntervalSec(999999), 86400);
  assert.equal(clampPatternRandomIntervalSec('invalid'), DEFAULT_PATTERN_RANDOM_INTERVAL_SEC);
  assert.equal(formatPatternIntervalLabel(30), '30 s');
  assert.equal(formatPatternIntervalLabel(300), '5 min');
  assert.equal(formatPatternIntervalLabel(3600), '1 h');

  const picked = pickNextRandomBackgroundPattern('churos-viento', 0.42);
  assert.notEqual(picked, 'churos-viento');
  assert.equal(isValidBackgroundPatternId(picked), true);

  assert.deepEqual(
    normalizeBackgroundPatternPool(['copos-nieve', 'hojas-otono', 'copos-nieve', 'lagunas-sagradas', 'bad']),
    ['copos-nieve', 'hojas-otono']
  );

  const poolPicked = pickNextRandomBackgroundPattern('copos-nieve', 0.1, [
    'copos-nieve',
    'hojas-otono',
    'flor-sakura',
  ]);
  assert.ok(['hojas-otono', 'flor-sakura'].includes(poolPicked));
  assert.equal(pickNextRandomBackgroundPattern('copos-nieve', 0.5, ['flor-sakura']), 'flor-sakura');
});

import {
  getAvailableGuideSpecialties,
  getGuideSpecialties,
  normalizeGuideSpecialties,
} from './tribuLogic';
import { normalizeExternalMediaUrl, resolveSocialMediaEmbed } from './socialMediaEmbed';

test('guide multi-specialties normalize, deduplicate, and match filterGuides accurately', () => {
  assert.deepEqual(
    normalizeGuideSpecialties(['  Alta Montaña ', 'Aviturismo', 'alta montaña', 'Todos', '']),
    ['Alta Montaña', 'Aviturismo']
  );
  assert.deepEqual(normalizeGuideSpecialties([], 'Botánica de Páramo'), ['Botánica de Páramo']);

  const multiGuide = {
    ...SEED_GUIDES[0],
    specialty: 'Alta Montaña',
    specialties: ['Alta Montaña', 'Botánica de Páramo', 'Primeros Auxilios'],
  };
  assert.deepEqual(getGuideSpecialties(multiGuide), [
    'Alta Montaña',
    'Botánica de Páramo',
    'Primeros Auxilios',
  ]);

  const catalog = getAvailableGuideSpecialties([multiGuide], ['Alta Montaña', 'Aviturismo']);
  assert.ok(catalog.includes('Alta Montaña'));
  assert.ok(catalog.includes('Aviturismo'));
  assert.ok(catalog.includes('Botánica de Páramo'));

  const secondGuide = {
    ...SEED_GUIDES[1],
    role: 'Líder de Expedición',
    bio: 'Líder local especializado en aviturismo.',
    specialty: 'Aviturismo',
    specialties: ['Aviturismo'],
    certifications: ['Aviturismo Comunitario'],
  };
  const bySecondSpec = filterGuides([multiGuide, secondGuide], {
    specialty: 'Botánica de Páramo',
    query: '',
  });
  assert.equal(bySecondSpec.length, 1);
  assert.equal(bySecondSpec[0].id, multiGuide.id);

  const byText = filterGuides([multiGuide, secondGuide], {
    specialty: 'Todos',
    query: 'auxilios',
  });
  assert.equal(byText.length, 1);
  assert.equal(byText[0].id, multiGuide.id);
});

test('resolveSocialMediaEmbed builds canonical allowlisted embeds and blocks unsafe URLs', () => {
  assert.equal(
    normalizeExternalMediaUrl('youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://youtube.com/watch?v=dQw4w9WgXcQ'
  );

  const yt = resolveSocialMediaEmbed('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(yt.valid, true);
  assert.equal(yt.platform, 'youtube');
  assert.equal(yt.renderMode, 'iframe');
  assert.equal(yt.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');

  const ytShort = resolveSocialMediaEmbed('https://www.youtube.com/shorts/abcDEF12345');
  assert.equal(ytShort.valid, true);
  assert.equal(ytShort.aspectRatio, 'vertical');

  const ig = resolveSocialMediaEmbed('https://www.instagram.com/reel/Cx9AbCdEf12/?igsh=abc');
  assert.equal(ig.valid, true);
  assert.equal(ig.platform, 'instagram');
  assert.equal(ig.renderMode, 'iframe');
  assert.equal(ig.embedUrl, 'https://www.instagram.com/reel/Cx9AbCdEf12/embed');

  const fbVideo = resolveSocialMediaEmbed('https://www.facebook.com/reel/123456789012345');
  assert.equal(fbVideo.valid, true);
  assert.equal(fbVideo.platform, 'facebook');
  assert.equal(fbVideo.renderMode, 'iframe');
  assert.ok(fbVideo.embedUrl?.startsWith('https://www.facebook.com/plugins/video.php?href='));

  const tiktok = resolveSocialMediaEmbed('https://www.tiktok.com/@narinotribu/video/7234567890123456789');
  assert.equal(tiktok.valid, true);
  assert.equal(tiktok.platform, 'tiktok');
  assert.equal(tiktok.renderMode, 'iframe');
  assert.equal(tiktok.embedUrl, 'https://www.tiktok.com/embed/v2/7234567890123456789');

  const vimeo = resolveSocialMediaEmbed('https://vimeo.com/987654321');
  assert.equal(vimeo.valid, true);
  assert.equal(vimeo.embedUrl, 'https://player.vimeo.com/video/987654321');

  const directImg = resolveSocialMediaEmbed('https://cdn.example.com/fotos/galeras.jpg');
  assert.equal(directImg.valid, true);
  assert.equal(directImg.renderMode, 'image');

  const directVid = resolveSocialMediaEmbed('/uploads/expedicion.mp4');
  assert.equal(directVid.valid, true);
  assert.equal(directVid.renderMode, 'video');

  const xPost = resolveSocialMediaEmbed('https://x.com/narinotribu/status/1234567890');
  assert.equal(xPost.valid, true);
  assert.equal(xPost.platform, 'x');
  assert.equal(xPost.renderMode, 'link-card');
  assert.equal(xPost.embedUrl, undefined);

  assert.equal(resolveSocialMediaEmbed('javascript:alert(1)').valid, false);
  assert.equal(resolveSocialMediaEmbed('data:text/html,<script>alert(1)</script>').valid, false);
  assert.equal(resolveSocialMediaEmbed('http://insecure.example.com/video.mp4').valid, false);
});

import {
  buildWhatsAppUrl,
  getInquiryMessages,
  sanitizeWhatsAppDigits,
} from './tribuLogic';

test('sanitizeWhatsAppDigits and buildWhatsAppUrl normalize numbers and emit safe https://wa.me URLs only', () => {
  // 10-digit Colombian mobile auto-prepends 57
  assert.equal(sanitizeWhatsAppDigits('310 555-1234'), '573105551234');
  // Already has country code
  assert.equal(sanitizeWhatsAppDigits('+57 (311) 222 3344'), '573112223344');
  // International number
  assert.equal(sanitizeWhatsAppDigits('+1 415 555 0199'), '14155550199');
  // Too short / invalid
  assert.equal(sanitizeWhatsAppDigits('12345'), '');
  assert.equal(sanitizeWhatsAppDigits('javascript:alert(1)'), '');

  const url = buildWhatsAppUrl('310 555 1234', 'Hola, adjunto comprobante');
  assert.equal(
    url,
    'https://wa.me/573105551234?text=Hola%2C%20adjunto%20comprobante'
  );
  assert.equal(buildWhatsAppUrl('invalid', 'Hola'), null);
});

test('getInquiryMessages preserves message threads and falls back cleanly for legacy inquiries', () => {
  const legacy = {
    id: 'inq-legacy',
    name: 'Carlos',
    email: 'carlos@ejemplo.co',
    topic: 'Pago de reserva',
    message: 'Adjunto mi comprobante de pago.',
    attachmentUrl: '/uploads/comprobante.png',
    attachmentKind: 'image' as const,
    attachmentName: 'comprobante.png',
    createdAt: '2026-12-01T10:00:00.000Z',
    resolved: false,
  };
  const legacyMsgs = getInquiryMessages(legacy);
  assert.equal(legacyMsgs.length, 1);
  assert.equal(legacyMsgs[0].sender, 'user');
  assert.equal(legacyMsgs[0].attachmentUrl, '/uploads/comprobante.png');

  const threaded = {
    ...legacy,
    messages: [
      {
        id: 'm1',
        sender: 'user' as const,
        senderName: 'Carlos',
        text: 'Hola',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'm2',
        sender: 'admin' as const,
        senderName: 'Administrador',
        text: 'Recibido',
        createdAt: '2026-12-01T10:02:00.000Z',
      },
    ],
  };
  assert.equal(getInquiryMessages(threaded).length, 2);
  assert.equal(getInquiryMessages(threaded)[1].sender, 'admin');
});

import { normalizeMinorDiscountRule } from './tribuLogic';

test('normalizeMinorDiscountRule validates percent 1-100 and maxAge 1-17', () => {
  assert.equal(normalizeMinorDiscountRule(0, 17), null);
  assert.equal(normalizeMinorDiscountRule(-5, 17), null);
  assert.equal(normalizeMinorDiscountRule(105, 17), null);
  assert.deepEqual(normalizeMinorDiscountRule(25), { percent: 25, maxAge: 17 });
  assert.deepEqual(normalizeMinorDiscountRule(50, 12), { percent: 50, maxAge: 12 });
  assert.deepEqual(normalizeMinorDiscountRule(100, 25), { percent: 100, maxAge: 17 });
});

test('calculateReservationPricing computes per-minor discounts and stacks safely with group discounts', () => {
  // 2 spots @ 200,000 COP: 1 adult (30) + 1 minor (11) with 25% minor discount (<= 17)
  const mixed = calculateReservationPricing(200000, 2, {
    minorDiscountPercent: 25,
    minorMaxAge: 17,
    travelers: [
      { age: 30, isMinor: false },
      { age: 11, isMinor: true },
    ],
  });
  assert.equal(mixed.subtotalCOP, 400000);
  assert.equal(mixed.minorCount, 1);
  assert.equal(mixed.minorEligibleCount, 1);
  assert.equal(mixed.minorApplied, true);
  assert.equal(mixed.minorDiscountAmountCOP, 50000);
  assert.equal(mixed.totalCOP, 350000);

  // Minor age 15 is NOT eligible when event sets minorMaxAge = 12
  const ageCapped = calculateReservationPricing(200000, 1, {
    minorDiscountPercent: 30,
    minorMaxAge: 12,
    travelers: [{ age: 15, isMinor: true }],
  });
  assert.equal(ageCapped.minorCount, 1);
  assert.equal(ageCapped.minorEligibleCount, 0);
  assert.equal(ageCapped.minorApplied, false);
  assert.equal(ageCapped.totalCOP, 200000);

  // Combined minor (50% on 1 minor) + group (10% from 2 spots): 400k - 100k minor = 300k; 10% group = 30k; total = 270k
  const combined = calculateReservationPricing(200000, 2, {
    tiers: [{ minSpots: 2, percent: 10 }],
    minorDiscountPercent: 50,
    minorMaxAge: 17,
    travelers: [
      { age: 34, isMinor: false },
      { age: 10, isMinor: true },
    ],
  });
  assert.equal(combined.minorDiscountAmountCOP, 100000);
  assert.equal(combined.discountAmountCOP, 30000);
  assert.equal(combined.totalCOP, 270000);
});

test('validateReservationWithTravelers blocks adult age marked as minor and derives isMinor authoritatively', () => {
  const spoofed = validateReservationWithTravelers(
    {
      bookingFor: 'self',
      emergencyPhone: '3105559999',
      spots: 1,
      travelers: [
        {
          fullName: 'Carlos Adulto',
          documentId: '1085111222',
          age: 26,
          gender: 'Masculino',
          departureCity: 'Pasto',
          phone: '3101112222',
          mealPreference: 'Estándar',
          email: 'carlos@ejemplo.co',
          nationality: 'Colombiana',
          isMinor: true,
        },
      ],
    },
    5
  );
  assert.ok(spoofed.errors.traveler_0_age);

  const validMinor = validateReservationWithTravelers(
    {
      bookingFor: 'other',
      emergencyPhone: '3105559999',
      spots: 1,
      travelers: [
        {
          fullName: 'Sofía Joven',
          documentId: '1085999111',
          age: 14,
          gender: 'Femenino',
          departureCity: 'Ipiales',
          phone: '3123334444',
          mealPreference: 'Vegetariana',
          email: 'sofia@ejemplo.co',
          nationality: 'Colombiana',
          isMinor: false,
        },
      ],
    },
    5
  );
  assert.equal(Object.keys(validMinor.errors).length, 0);
  assert.equal(validMinor.normalizedTravelers[0].isMinor, true);
});

import {
  calculateEventChangePricing,
  CANCELLATION_MIN_ADVANCE_DAYS,
  getCancellationPolicyStatus,
  getDaysUntilDeparture,
} from './tribuLogic';

test('getDaysUntilDeparture and getCancellationPolicyStatus enforce the 8-day cancellation rule', () => {
  assert.equal(CANCELLATION_MIN_ADVANCE_DAYS, 8);
  assert.equal(getDaysUntilDeparture('2026-12-21', '2026-12-12'), 9);
  assert.equal(getDaysUntilDeparture('2026-12-20', '2026-12-12'), 8);
  assert.equal(getDaysUntilDeparture('2026-12-19', '2026-12-12'), 7);
  assert.equal(getDaysUntilDeparture('2026-12-10', '2026-12-12'), -2);

  // 9 days before (outside the 8-day window) -> allowed to cancel AND change event
  const nineDays = getCancellationPolicyStatus('2026-12-21', '2026-12-12');
  assert.equal(nineDays.daysUntilEvent, 9);
  assert.equal(nineDays.canCancel, true);
  assert.equal(nineDays.canChangeEvent, true);
  assert.equal(nineDays.isPast, false);

  // Exactly 8 days before (within the 8 days of the event week) -> blocked from cancelling
  const exactlyEight = getCancellationPolicyStatus('2026-12-20', '2026-12-12');
  assert.equal(exactlyEight.daysUntilEvent, 8);
  assert.equal(exactlyEight.canCancel, false);
  assert.equal(exactlyEight.canChangeEvent, true);
  assert.equal(exactlyEight.isPast, false);
  assert.match(exactlyEight.reason || '', /política de cancelación/i);
  assert.match(exactlyEight.reason || '', /no está habilitada/i);
  assert.match(exactlyEight.reason || '', /devoluciones ni cancelaciones/i);

  // 7 days before and same day (0 days) -> blocked from cancelling
  const sevenDays = getCancellationPolicyStatus('2026-12-19', '2026-12-12');
  assert.equal(sevenDays.daysUntilEvent, 7);
  assert.equal(sevenDays.canCancel, false);
  assert.equal(sevenDays.canChangeEvent, true);
  assert.equal(sevenDays.isPast, false);

  const sameDay = getCancellationPolicyStatus('2026-12-12', '2026-12-12');
  assert.equal(sameDay.daysUntilEvent, 0);
  assert.equal(sameDay.canCancel, false);
  assert.match(sameDay.reason || '', /el evento es hoy/i);

  // Past event -> blocked from both cancel and change
  const past = getCancellationPolicyStatus('2026-12-01', '2026-12-12');
  assert.equal(past.isPast, true);
  assert.equal(past.canCancel, false);
  assert.equal(past.canChangeEvent, false);
  assert.match(past.reason || '', /no está habilitada/i);
});

test('calculateEventChangePricing distinguishes upgrades, no-refund downgrades, and equal-value switches', () => {
  const upgrade = calculateEventChangePricing(165000, 220000);
  assert.equal(upgrade.differenceType, 'upgrade');
  assert.equal(upgrade.balanceDueCOP, 55000);
  assert.equal(upgrade.forfeitedDifferenceCOP, 0);
  assert.equal(upgrade.noRefundWarning, false);

  const downgrade = calculateEventChangePricing(220000, 165000);
  assert.equal(downgrade.differenceType, 'downgrade');
  assert.equal(downgrade.balanceDueCOP, 0);
  assert.equal(downgrade.forfeitedDifferenceCOP, 55000);
  assert.equal(downgrade.noRefundWarning, true);

  const equal = calculateEventChangePricing(195000, 195000);
  assert.equal(equal.differenceType, 'equal');
  assert.equal(equal.balanceDueCOP, 0);
  assert.equal(equal.forfeitedDifferenceCOP, 0);
  assert.equal(equal.noRefundWarning, false);
});

import { formatDepartureDisplayDate } from './tribuLogic';

test('formatDepartureDisplayDate always keeps real calendar dates visible alongside custom labels', () => {
  // Canonical match -> no duplicate subtitle
  assert.deepEqual(formatDepartureDisplayDate('2026-12-26', '26 Dic 2026'), {
    dateText: '26 Dic 2026',
    subtitle: null,
    fullText: '26 Dic 2026',
  });

  // Custom descriptive label -> keeps real calendar date as primary dateText
  assert.deepEqual(formatDepartureDisplayDate('2026-12-06', 'Salida Cercana'), {
    dateText: '06 Dic 2026',
    subtitle: 'Salida Cercana',
    fullText: '06 Dic 2026 · Salida Cercana',
  });

  // Multi-day explicit range -> preserves range cleanly
  assert.deepEqual(formatDepartureDisplayDate('2027-01-09', '09–10 Ene 2027'), {
    dateText: '09–10 Ene 2027',
    subtitle: null,
    fullText: '09–10 Ene 2027',
  });

  // Empty label -> derives Spanish date from ISO
  assert.deepEqual(formatDepartureDisplayDate('2026-12-28', ''), {
    dateText: '28 Dic 2026',
    subtitle: null,
    fullText: '28 Dic 2026',
  });
});

import { validateReservationPaymentReceipt } from './tribuLogic';

test('validateReservationPaymentReceipt requires a valid uploaded photo file before confirming a trip', () => {
  const missing = validateReservationPaymentReceipt({ url: '', kind: 'image' });
  assert.equal(missing.ok, false);
  assert.match(missing.error || '', /foto del comprobante/i);

  const externalUrl = validateReservationPaymentReceipt({
    url: 'https://evil.example/receipt.png',
    kind: 'image',
  });
  assert.equal(externalUrl.ok, false);

  const videoKind = validateReservationPaymentReceipt({
    url: '/uploads/abc123.mp4',
    kind: 'video',
  });
  assert.equal(videoKind.ok, false);

  const videoExtWithImageKind = validateReservationPaymentReceipt({
    url: '/uploads/abc123.webm',
    kind: 'image',
  });
  assert.equal(videoExtWithImageKind.ok, false);

  const validPhoto = validateReservationPaymentReceipt({
    url: '/uploads/receipt-9988.png',
    kind: 'image',
  });
  assert.equal(validPhoto.ok, true);
  assert.equal(validPhoto.normalizedUrl, '/uploads/receipt-9988.png');

  const validCloudReceipt = validateReservationPaymentReceipt({
    url: 'tribu-receipt://rcpt-2026-abc123',
    kind: 'image',
  });
  assert.equal(validCloudReceipt.ok, true);
  assert.equal(validCloudReceipt.normalizedUrl, 'tribu-receipt://rcpt-2026-abc123');

  const validCloudMedia = validateReservationPaymentReceipt({
    url: 'tribu-media://media-2026-xyz789',
    kind: 'image',
  });
  assert.equal(validCloudMedia.ok, true);

  const traversalCloudReceipt = validateReservationPaymentReceipt({
    url: 'tribu-receipt://../hack',
    kind: 'image',
  });
  assert.equal(traversalCloudReceipt.ok, false);
});

import { buildReservationQrValue, extractReservationCodeFromInput } from './tribuLogic';

test('buildReservationQrValue builds scannable verification URL and extractReservationCodeFromInput parses it back', () => {
  const url = buildReservationQrValue('NT-2026-COCHA1', 'https://tribu.example.co/');
  assert.equal(url, 'https://tribu.example.co/expediciones?qr=NT-2026-COCHA1');
  assert.equal(extractReservationCodeFromInput(url), 'NT-2026-COCHA1');

  // Fallback without origin returns raw code
  assert.equal(buildReservationQrValue('NT-2026-COCHA1', ''), 'NT-2026-COCHA1');
  assert.equal(extractReservationCodeFromInput('  NT-2026-COCHA1  '), 'NT-2026-COCHA1');
});

import {
  calculateAgeFromBirthDate,
  findTravelerProfileByDocumentId,
  getExpeditionMealConfig,
  normalizeDocumentIdKey,
  normalizeExpeditionMealConfig,
  sanitizeConsentSignatureDataUrl,
  shouldRequireProfileConsent,
  validateMemberProfileInput,
} from './tribuLogic';
import {
  formatConsentDocumentRows,
  formatConsentSignatureSummary,
} from './consentDocument';

test('calculateAgeFromBirthDate and normalizeDocumentIdKey handle valid and invalid inputs', () => {
  assert.equal(calculateAgeFromBirthDate('1996-05-10', '2026-12-09'), 30);
  assert.equal(calculateAgeFromBirthDate('2012-12-20', '2026-12-09'), 13);
  assert.equal(calculateAgeFromBirthDate('2035-01-01', '2026-12-09'), null);
  assert.equal(calculateAgeFromBirthDate('invalid-date', '2026-12-09'), null);

  assert.equal(normalizeDocumentIdKey('1.085.321.456'), '1085321456');
  assert.equal(normalizeDocumentIdKey(' ab-12 34 '), 'ab1234');
});

test('normalizeExpeditionMealConfig and getExpeditionMealConfig manage per-event custom menus and disabled states', () => {
  const disabled = normalizeExpeditionMealConfig(false, ['Trucha', 'Pollo']);
  assert.equal(disabled.mealEnabled, false);
  assert.deepEqual(disabled.mealOptions, ['Trucha', 'Pollo']);

  const custom = normalizeExpeditionMealConfig(true, [
    '  Trucha a la plancha ',
    'Pollo campesino',
    'trucha a la plancha',
    '',
    'Vegetariano',
  ]);
  assert.equal(custom.mealEnabled, true);
  assert.deepEqual(custom.mealOptions, ['Trucha a la plancha', 'Pollo campesino', 'Vegetariano']);

  // Enabled with empty options falls back to default menu options so selector is never unselectable
  const emptyEnabled = normalizeExpeditionMealConfig(true, []);
  assert.equal(emptyEnabled.mealEnabled, true);
  assert.ok(emptyEnabled.mealOptions.length >= 3);

  // Legacy expeditions without explicit mealEnabled fall back to enabled defaults
  const legacyDefaults = getExpeditionMealConfig({});
  assert.equal(legacyDefaults.mealEnabled, true);
  assert.ok(legacyDefaults.mealOptions.length >= 3);

  // Explicit false hides meals
  const expNoMeal = getExpeditionMealConfig({ mealEnabled: false, mealOptions: [] });
  assert.equal(expNoMeal.mealEnabled, false);
  assert.deepEqual(expNoMeal.mealOptions, []);
});

test('validateMemberProfileInput requires all 11 official consent fields, drawn signature, and consentAccepted checkbox', () => {
  const samplePngSignature = `data:image/png;base64,${'A'.repeat(120)}`;
  const missing = validateMemberProfileInput({
    fullName: 'A',
    documentType: 'C.C.',
    documentId: '12',
    documentIssuePlace: '',
    birthDate: '',
    gender: '',
    city: '',
    email: 'bad',
    phone: '123',
    eps: '',
    bloodType: '',
    emergencyContactName: '',
    emergencyPhone: '1',
    consentSignatureDataUrl: '',
    consentAccepted: false,
  });
  assert.ok(missing.errors.fullName);
  assert.ok(missing.errors.documentId);
  assert.ok(missing.errors.documentIssuePlace);
  assert.ok(missing.errors.birthDate);
  assert.ok(missing.errors.gender);
  assert.ok(missing.errors.city);
  assert.ok(missing.errors.email);
  assert.ok(missing.errors.phone);
  assert.ok(missing.errors.eps);
  assert.ok(missing.errors.bloodType);
  assert.ok(missing.errors.emergencyContactName);
  assert.ok(missing.errors.emergencyPhone);
  assert.ok(missing.errors.consentSignatureDataUrl);
  assert.ok(missing.errors.consentAccepted);

  const valid = validateMemberProfileInput({
    fullName: 'Laura Camila Urbano',
    documentType: 'C.C.',
    documentId: '1085999888',
    documentIssuePlace: 'Pasto, Nariño',
    birthDate: '1995-04-12',
    gender: 'Femenino',
    city: 'Pasto',
    email: 'laura@ejemplo.co',
    phone: '3105551234',
    eps: 'EPS Sura',
    bloodType: 'O+',
    medicalConditions: 'Ninguna',
    emergencyContactName: 'Carlos Urbano (Padre)',
    emergencyPhone: '3112223344',
    nationality: 'Colombiana',
    consentSignatureDataUrl: samplePngSignature,
    consentAccepted: true,
  });
  assert.equal(Object.keys(valid.errors).length, 0);
  assert.equal(valid.normalized.documentId, '1085999888');
  assert.equal(valid.normalized.eps, 'EPS Sura');
  assert.equal(valid.normalized.bloodType, 'O+');
  assert.equal(valid.normalized.consentSignatureDataUrl, samplePngSignature);
  assert.ok(valid.normalized.age >= 20);
});

test('findTravelerProfileByDocumentId auto-fills returning travelers from users and past reservations ignoring dots/spaces', () => {
  const users = [
    {
      id: 'u-ret-1',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      city: 'Pasto',
      joinedAt: '2026-12-01T10:00:00.000Z',
      role: 'member' as const,
      documentType: 'C.C.' as const,
      documentId: '1085321456',
      documentIssuePlace: 'Pasto, Nariño',
      birthDate: '1994-08-20',
      age: 32,
      gender: 'Masculino' as const,
      phone: '3124445566',
      eps: 'Sanitas',
      emergencyContactName: 'Marta Eraso (Madre)',
      emergencyPhone: '3151112233',
      nationality: 'Colombiana',
    },
  ];
  const reservations = [
    {
      id: 'res-hist-1',
      code: 'NT-2026-HIST1',
      expeditionId: 'exp-cocha-corota',
      expeditionTitle: 'Laguna de La Cocha',
      dateLabel: '26 Dic 2026',
      meetingPoint: 'Pasto',
      userId: 'u-ret-1',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      documentId: '1085321456',
      emergencyPhone: '3151112233',
      spots: 1,
      travelers: [
        {
          fullName: 'Andrea Pantoja',
          documentType: 'Pasaporte' as const,
          documentId: 'PA-998877',
          documentIssuePlace: 'Bogotá',
          birthDate: '1998-03-11',
          age: 28,
          gender: 'Femenino' as const,
          departureCity: 'Ipiales',
          phone: '3167778899',
          eps: 'Compensar',
          emergencyContactName: 'Luis Pantoja (Hermano)',
          emergencyPhone: '3176665544',
          email: 'andrea@ejemplo.co',
          nationality: 'Colombiana',
        },
      ],
      totalCOP: 165000,
      createdAt: '2026-12-01T12:00:00.000Z',
      status: 'Pagada' as const,
      paymentStatus: 'Verificado' as const,
    },
  ];

  const fromUser = findTravelerProfileByDocumentId('1.085.321.456', users, reservations);
  assert.ok(fromUser);
  assert.equal(fromUser.fullName, 'Camilo Eraso');
  assert.equal(fromUser.eps, 'Sanitas');
  assert.equal(fromUser.emergencyContactName, 'Marta Eraso (Madre)');

  const fromRes = findTravelerProfileByDocumentId('pa 998877', users, reservations);
  assert.ok(fromRes);
  assert.equal(fromRes.fullName, 'Andrea Pantoja');
  assert.equal(fromRes.documentType, 'Pasaporte');
  assert.equal(fromRes.departureCity, 'Ipiales');

  assert.equal(findTravelerProfileByDocumentId('999999999', users, reservations), null);
});

test('validateReservationWithTravelers enforces event meal config, 9 yellow fields, and minor legal representative consent', () => {
  const baseMinor = {
    fullName: 'Sofía Niño',
    documentType: 'T.I.',
    documentId: '1085111222',
    documentIssuePlace: 'Pasto',
    birthDate: '2014-05-10',
    age: 12,
    gender: 'Femenino',
    departureCity: 'Pasto',
    phone: '3101112233',
    eps: 'EPS Sura',
    emergencyContactName: 'Laura Urbano (Madre)',
    emergencyPhone: '3109998877',
    mealPreference: '',
    email: 'laura@ejemplo.co',
    nationality: 'Colombiana',
    isMinor: true,
    minorConsentAccepted: false,
  };

  // Meal disabled + minor consent missing -> allows empty meal, blocks minor consent
  const blockedMinor = validateReservationWithTravelers(
    { bookingFor: 'other', spots: 1, travelers: [baseMinor] },
    10,
    { mealEnabled: false, mealOptions: [], requireMinorConsent: true, requireExtendedFields: true }
  );
  assert.equal(blockedMinor.errors.traveler_0_mealPreference, undefined);
  assert.ok(blockedMinor.errors.traveler_0_minorConsentAccepted);

  // Meal disabled + minor consent accepted -> passes cleanly
  const validNoMeal = validateReservationWithTravelers(
    {
      bookingFor: 'other',
      spots: 1,
      travelers: [{ ...baseMinor, minorConsentAccepted: true }],
    },
    10,
    { mealEnabled: false, mealOptions: [], requireMinorConsent: true, requireExtendedFields: true }
  );
  assert.equal(Object.keys(validNoMeal.errors).length, 0);
  assert.equal(validNoMeal.normalizedTravelers[0].mealPreference, '');
  assert.equal(validNoMeal.normalizedTravelers[0].minorConsentAccepted, true);

  // Meal enabled with custom route menu -> rejects unlisted meal, accepts configured option
  const badMeal = validateReservationWithTravelers(
    {
      bookingFor: 'other',
      spots: 1,
      travelers: [{ ...baseMinor, minorConsentAccepted: true, mealPreference: 'Hamburguesa' }],
    },
    10,
    {
      mealEnabled: true,
      mealOptions: ['Trucha a la plancha', 'Vegetariano'],
      requireMinorConsent: true,
      requireExtendedFields: true,
    }
  );
  assert.ok(badMeal.errors.traveler_0_mealPreference);

  const goodMeal = validateReservationWithTravelers(
    {
      bookingFor: 'other',
      spots: 1,
      travelers: [
        { ...baseMinor, minorConsentAccepted: true, mealPreference: 'Trucha a la plancha' },
      ],
    },
    10,
    {
      mealEnabled: true,
      mealOptions: ['Trucha a la plancha', 'Vegetariano'],
      requireMinorConsent: true,
      requireExtendedFields: true,
    }
  );
  assert.equal(Object.keys(goodMeal.errors).length, 0);
  assert.equal(goodMeal.normalizedTravelers[0].mealPreference, 'Trucha a la plancha');
});

test('consentDocument formatters fill all 11 official Section 1 rows and minor legal representative signature block', () => {
  const rows = formatConsentDocumentRows({
    fullName: 'Laura Urbano',
    documentType: 'C.C.',
    documentId: '1085999888',
    documentIssuePlace: 'Pasto',
    birthDate: '1995-04-12',
    age: 31,
    email: 'laura@ejemplo.co',
    phone: '3105551234',
    eps: 'EPS Sura',
    bloodType: 'O+',
    medicalConditions: 'Alergia al polen',
    emergencyContactName: 'Carlos Urbano (Padre)',
    emergencyPhone: '3112223344',
  });
  assert.equal(rows.length, 11);
  assert.equal(rows[0].value, 'Laura Urbano');
  assert.equal(rows[1].value, 'C.C. 1085999888');
  assert.equal(rows[3].value, '1995-04-12 / 31 años');
  assert.equal(rows[7].value, 'O+');

  const sig = formatConsentSignatureSummary({
    fullName: 'Laura Urbano',
    documentType: 'C.C.',
    documentId: '1085999888',
    documentIssuePlace: 'Pasto',
    email: 'laura@ejemplo.co',
    phone: '3105551234',
    eps: 'EPS Sura',
    emergencyContactName: 'Carlos Urbano (Padre)',
    emergencyPhone: '3112223344',
    city: 'Pasto',
    isMinorMode: true,
    minorFullName: 'Sofía Niño',
    minorDocumentType: 'T.I.',
    minorDocumentId: '1085111222',
    minorAge: 12,
  });
  assert.equal(sig.guardianName, 'Laura Urbano');
  assert.equal(sig.guardianDocument, 'C.C. 1085999888');
  assert.ok(sig.minorSummary.includes('Sofía Niño'));
  assert.ok(sig.minorSummary.includes('T.I. 1085111222'));
});

test('normalizeFirstTripDiscountPercent defaults to 10, allows 0 to disable, and clamps to 0..90', () => {
  assert.equal(normalizeFirstTripDiscountPercent(undefined), DEFAULT_FIRST_TRIP_DISCOUNT_PERCENT);
  assert.equal(normalizeFirstTripDiscountPercent(null), 10);
  assert.equal(normalizeFirstTripDiscountPercent(''), 10);
  assert.equal(normalizeFirstTripDiscountPercent(0), 0);
  assert.equal(normalizeFirstTripDiscountPercent('15'), 15);
  assert.equal(normalizeFirstTripDiscountPercent(15.9), 15);
  assert.equal(normalizeFirstTripDiscountPercent(-5), 0);
  assert.equal(normalizeFirstTripDiscountPercent(120), 90);
});

test('isUserEligibleForFirstTripDiscount grants bonus until user has an active expedition booking', () => {
  const user = { id: 'usr-1', email: 'caminante@correo.co' };

  assert.equal(isUserEligibleForFirstTripDiscount(null, []), false);
  assert.equal(isUserEligibleForFirstTripDiscount(user, []), true);

  // Cancelled expedition or private-guide booking does NOT consume first expedition bonus
  assert.equal(
    isUserEligibleForFirstTripDiscount(user, [
      { userId: 'usr-1', email: 'caminante@correo.co', status: 'Cancelada', bookingCategory: 'expedition' },
      { userId: 'usr-1', email: 'caminante@correo.co', status: 'Pagada', bookingCategory: 'private-guide' },
      { userId: 'usr-2', email: 'otra@correo.co', status: 'Pagada', bookingCategory: 'expedition' },
    ]),
    true
  );

  // Active Pendiente de pago or Pagada expedition consumes eligibility (matched by userId, email, or bookedByEmail)
  assert.equal(
    isUserEligibleForFirstTripDiscount(user, [
      { userId: 'usr-1', email: 'otro@correo.co', status: 'Pendiente de pago', bookingCategory: 'expedition' },
    ]),
    false
  );
  assert.equal(
    isUserEligibleForFirstTripDiscount(user, [
      { userId: 'usr-99', email: 'CAMINANTE@CORREO.CO', status: 'Pagada', bookingCategory: 'expedition' },
    ]),
    false
  );
  assert.equal(
    isUserEligibleForFirstTripDiscount(user, [
      { userId: 'usr-99', email: 'amigo@correo.co', bookedByEmail: 'caminante@correo.co', status: 'Pagada' },
    ]),
    false
  );
});

test('calculateReservationPricing applies first-trip discount strictly to 1 principal spot only', () => {
  // Single spot: 10% of 200.000 = 20.000
  const single = calculateReservationPricing(200000, 1, {
    firstTripEligible: true,
    firstTripDiscountPercent: 10,
  });
  assert.equal(single.firstTripApplied, true);
  assert.equal(single.firstTripDiscountPercent, 10);
  assert.equal(single.firstTripDiscountAmountCOP, 20000);
  assert.equal(single.totalCOP, 180000);

  // Multiple spots (3 spots = 600.000): still ONLY 10% of 1 principal spot (20.000), NOT 60.000
  const multi = calculateReservationPricing(200000, 3, {
    firstTripEligible: true,
    firstTripDiscountPercent: 10,
  });
  assert.equal(multi.subtotalCOP, 600000);
  assert.equal(multi.firstTripApplied, true);
  assert.equal(multi.firstTripDiscountAmountCOP, 20000);
  assert.equal(multi.totalCOP, 580000);

  // Admin custom percentage (e.g. 25%) on 2 spots = 25% of 1 spot (50.000)
  const customPct = calculateReservationPricing(200000, 2, {
    firstTripEligible: true,
    firstTripDiscountPercent: 25,
  });
  assert.equal(customPct.firstTripDiscountPercent, 25);
  assert.equal(customPct.firstTripDiscountAmountCOP, 50000);
  assert.equal(customPct.totalCOP, 350000);

  // Ineligible (e.g., booking for another person or repeat traveler) -> 0
  const ineligible = calculateReservationPricing(200000, 2, {
    firstTripEligible: false,
    firstTripDiscountPercent: 10,
  });
  assert.equal(ineligible.firstTripApplied, false);
  assert.equal(ineligible.firstTripDiscountAmountCOP, 0);
  assert.equal(ineligible.totalCOP, 400000);

  // Disabled promo (0%) -> 0
  const disabled = calculateReservationPricing(200000, 1, {
    firstTripEligible: true,
    firstTripDiscountPercent: 0,
  });
  assert.equal(disabled.firstTripApplied, false);
  assert.equal(disabled.firstTripDiscountAmountCOP, 0);
  assert.equal(disabled.totalCOP, 200000);

  // Stacking safely with minor discount on principal spot + group tier on 3 spots
  const stacked = calculateReservationPricing(200000, 3, {
    tiers: [{ minSpots: 3, percent: 10 }],
    minorDiscountPercent: 20,
    minorMaxAge: 17,
    travelers: [{ age: 15 }, { age: 30 }, { age: 28 }],
    firstTripEligible: true,
    firstTripDiscountPercent: 10,
  });
  // Principal spot base after 20% minor discount (40.000) = 160.000 -> 10% first-trip = 16.000
  assert.equal(stacked.minorDiscountAmountCOP, 40000);
  assert.equal(stacked.firstTripDiscountAmountCOP, 16000);
  // Remaining after spot discounts = 600.000 - 40.000 - 16.000 = 544.000; 10% group = 54.400 -> 489.600
  assert.equal(stacked.discountAmountCOP, 54400);
  assert.equal(stacked.totalCOP, 489600);
});

import {
  DEFAULT_DONATION_TYPES,
  getInquiryAttachments,
  getTerritoryDonationTypes,
  normalizeDonationTypes,
} from './tribuLogic';

test('normalizeDonationTypes trims, deduplicates case-insensitively, and clamps length', () => {
  const cleaned = normalizeDonationTypes([
    '  Reforestación  de  páramo ',
    'reforestación de páramo',
    '',
    '   ',
    'Apoyo a vivero comunitario',
    'A'.repeat(120),
  ]);
  assert.equal(cleaned.length, 3);
  assert.equal(cleaned[0], 'Reforestación de páramo');
  assert.equal(cleaned[1], 'Apoyo a vivero comunitario');
  assert.equal(cleaned[2].length, 80);
});

test('getTerritoryDonationTypes returns custom list or falls back to defaults', () => {
  assert.deepEqual(getTerritoryDonationTypes(undefined), [...DEFAULT_DONATION_TYPES]);
  assert.deepEqual(getTerritoryDonationTypes({ donationTypes: [] }), [...DEFAULT_DONATION_TYPES]);
  assert.deepEqual(
    getTerritoryDonationTypes({ donationTypes: ['Campaña Agua Viva', 'Semillas Nativas'] }),
    ['Campaña Agua Viva', 'Semillas Nativas']
  );
});

test('getInquiryAttachments merges multi-photo attachments with legacy single attachment and filters unsafe URLs', () => {
  const safe = getInquiryAttachments({
    attachmentUrl: '/uploads/recibo-1.png',
    attachmentKind: 'image',
    attachmentName: 'recibo-1.png',
    attachments: [
      { url: '/uploads/recibo-1.png', kind: 'image', name: 'recibo-1.png' },
      { url: '/uploads/recibo-2.jpg', kind: 'image', name: 'recibo-2.jpg' },
      { url: 'javascript:alert(1)', kind: 'image', name: 'xss.png' },
      { url: 'data:text/html,<script>alert(1)</script>', kind: 'image', name: 'bad.png' },
    ],
  });
  assert.equal(safe.length, 2);
  assert.equal(safe[0].url, '/uploads/recibo-1.png');
  assert.equal(safe[1].url, '/uploads/recibo-2.jpg');
});

test('normalizeDonationCurrency defaults to COP and accepts USD case-insensitively', () => {
  assert.equal(normalizeDonationCurrency('usd'), 'USD');
  assert.equal(normalizeDonationCurrency(' USD '), 'USD');
  assert.equal(normalizeDonationCurrency('COP'), 'COP');
  assert.equal(normalizeDonationCurrency('EUR'), 'COP');
  assert.equal(normalizeDonationCurrency(undefined), 'COP');
});

test('parseDonationAmount handles optional empty values, COP thousands, USD decimals, and rejects invalid inputs', () => {
  assert.deepEqual(parseDonationAmount('', 'COP'), { ok: true, amount: undefined });
  assert.deepEqual(parseDonationAmount(undefined, 'USD'), { ok: true, amount: undefined });

  // COP values with Colombian dot or comma thousands separators
  assert.deepEqual(parseDonationAmount('50.000', 'COP'), { ok: true, amount: 50000 });
  assert.deepEqual(parseDonationAmount('150,000', 'COP'), { ok: true, amount: 150000 });
  assert.deepEqual(parseDonationAmount('1.250.000', 'COP'), { ok: true, amount: 1250000 });
  assert.deepEqual(parseDonationAmount(80000, 'COP'), { ok: true, amount: 80000 });

  // USD values with decimals or thousands separators
  assert.deepEqual(parseDonationAmount('25.50', 'USD'), { ok: true, amount: 25.5 });
  assert.deepEqual(parseDonationAmount('25,75', 'USD'), { ok: true, amount: 25.75 });
  assert.deepEqual(parseDonationAmount('1,200.50', 'USD'), { ok: true, amount: 1200.5 });

  // Reject negatives, zero, non-numeric, and over-limit amounts
  assert.equal(parseDonationAmount('-10000', 'COP').ok, false);
  assert.equal(parseDonationAmount('0', 'COP').ok, false);
  assert.equal(parseDonationAmount('abc', 'USD').ok, false);
  assert.equal(parseDonationAmount('999999999999', 'COP').ok, false);
  assert.equal(parseDonationAmount('5000000', 'USD').ok, false);
});

test('formatDonationAmount formats COP and USD cleanly', () => {
  assert.equal(formatDonationAmount(undefined, 'COP'), '');
  assert.equal(formatDonationAmount(0, 'USD'), '');
  assert.match(formatDonationAmount(50000, 'COP'), /^\$\s50[.,]000\sCOP$/);
  assert.equal(formatDonationAmount(25, 'USD'), 'US$ 25 USD');
  assert.equal(formatDonationAmount(25.5, 'USD'), 'US$ 25.50 USD');
});

test('computeDonationMetrics sums verified and pending donations separately by COP and USD and ignores support chats', () => {
  const metrics = computeDonationMetrics([
    { source: 'territorio', donationAmount: 50000, donationCurrency: 'COP', donationPaymentStatus: 'Verificado' },
    { source: 'territorio', donationAmount: 30000, donationCurrency: 'COP', donationPaymentStatus: 'Verificado' },
    { source: 'territorio', donationAmount: 25.5, donationCurrency: 'USD', donationPaymentStatus: 'Verificado' },
    { source: 'territorio', donationAmount: 100000, donationCurrency: 'COP', donationPaymentStatus: 'Pendiente' },
    { source: 'territorio', donationAmount: 15, donationCurrency: 'USD' },
    { source: 'territorio', donationAmount: 90000, donationCurrency: 'COP', donationPaymentStatus: 'Rechazado' },
    { source: 'soporte', donationAmount: 999999, donationCurrency: 'COP', donationPaymentStatus: 'Verificado' },
  ]);
  assert.equal(metrics.verifiedCOP, 80000);
  assert.equal(metrics.verifiedUSD, 25.5);
  assert.equal(metrics.pendingCOP, 100000);
  assert.equal(metrics.pendingUSD, 15);
  assert.equal(metrics.verifiedCount, 3);
  assert.equal(metrics.pendingCount, 2);
  assert.equal(metrics.rejectedCount, 1);
  assert.equal(metrics.totalCount, 6);
});

import {
  getPublicSalesExpeditions,
  isExpeditionPast,
  sortExpeditionsChronologically,
} from './tribuLogic';

test('getPublicSalesExpeditions hides past events, sorts chronologically, and immediately shifts to next open date when full', () => {
  const base = SEED_EXPEDITIONS[0];
  const today = '2026-12-11';

  const pastExp = {
    ...base,
    id: 'exp-past',
    title: 'Cascada del Refugio',
    dateISO: '2026-02-14',
    dateLabel: '14 Feb 2026',
    totalSpots: 14,
    availableSpots: 14,
    departures: [
      { id: 'd-past', dateISO: '2026-02-14', dateLabel: '14 Feb 2026', totalSpots: 14, availableSpots: 14 },
    ],
  };

  const jan17Exp = {
    ...base,
    id: 'exp-jan17',
    title: 'Volcán Imbabura',
    dateISO: '2027-01-17',
    dateLabel: '17 Ene 2027',
    totalSpots: 20,
    availableSpots: 20,
    departures: [
      { id: 'd-17', dateISO: '2027-01-17', dateLabel: '17 Ene 2027', totalSpots: 20, availableSpots: 20 },
    ],
  };

  const jan02MultiExp = {
    ...base,
    id: 'exp-jan02-multi',
    title: 'Cascada la Esperanza',
    dateISO: '2027-01-02',
    dateLabel: '02 Ene 2027',
    totalSpots: 30,
    availableSpots: 5,
    departures: [
      { id: 'd-02', dateISO: '2027-01-02', dateLabel: '02 Ene 2027', totalSpots: 30, availableSpots: 5 },
      { id: 'd-20', dateISO: '2027-01-20', dateLabel: '20 Ene 2027', totalSpots: 30, availableSpots: 28 },
    ],
  };

  const jan24Exp = {
    ...base,
    id: 'exp-jan24',
    title: 'Visita Nevado Cotopaxi',
    dateISO: '2027-01-24',
    dateLabel: '24 Ene 2027',
    totalSpots: 20,
    availableSpots: 20,
    departures: [
      { id: 'd-24', dateISO: '2027-01-24', dateLabel: '24 Ene 2027', totalSpots: 20, availableSpots: 20 },
    ],
  };

  const jan10Exp = {
    ...base,
    id: 'exp-jan10',
    title: 'Volcán Cumbal',
    dateISO: '2027-01-10',
    dateLabel: '10 Ene 2027',
    totalSpots: 30,
    availableSpots: 30,
    departures: [
      { id: 'd-10', dateISO: '2027-01-10', dateLabel: '10 Ene 2027', totalSpots: 30, availableSpots: 30 },
    ],
  };

  const rawList = [pastExp, jan17Exp, jan24Exp, jan02MultiExp, jan10Exp];

  assert.equal(isExpeditionPast(pastExp, today), true);
  assert.equal(isExpeditionPast(jan17Exp, today), false);

  const publicBeforeSellout = getPublicSalesExpeditions(rawList, today);
  assert.deepEqual(
    publicBeforeSellout.map((e) => `${e.id}:${e.dateISO}`),
    [
      'exp-jan02-multi:2027-01-02',
      'exp-jan10:2027-01-10',
      'exp-jan17:2027-01-17',
      'exp-jan24:2027-01-24',
    ]
  );

  const adminOrdered = sortExpeditionsChronologically(rawList, today);
  assert.deepEqual(
    adminOrdered.map((e) => e.id),
    ['exp-jan02-multi', 'exp-jan10', 'exp-jan17', 'exp-jan24', 'exp-past']
  );

  const jan02SoldOut = {
    ...jan02MultiExp,
    availableSpots: 0,
    departures: [
      { id: 'd-02', dateISO: '2027-01-02', dateLabel: '02 Ene 2027', totalSpots: 30, availableSpots: 0 },
      { id: 'd-20', dateISO: '2027-01-20', dateLabel: '20 Ene 2027', totalSpots: 30, availableSpots: 28 },
    ],
  };
  const publicAfterSellout = getPublicSalesExpeditions(
    [pastExp, jan17Exp, jan24Exp, jan02SoldOut, jan10Exp],
    today
  );
  assert.deepEqual(
    publicAfterSellout.map((e) => `${e.id}:${e.dateISO}:${e.availableSpots}`),
    [
      'exp-jan10:2027-01-10:30',
      'exp-jan17:2027-01-17:20',
      'exp-jan02-multi:2027-01-20:28',
      'exp-jan24:2027-01-24:20',
    ]
  );

  const reactivatedPast = {
    ...pastExp,
    departures: [
      ...pastExp.departures,
      { id: 'd-reactivated', dateISO: '2027-01-05', dateLabel: '05 Ene 2027', totalSpots: 14, availableSpots: 14 },
    ],
  };
  assert.equal(isExpeditionPast(reactivatedPast, today), false);
  const publicAfterReactivation = getPublicSalesExpeditions(
    [reactivatedPast, jan17Exp, jan02MultiExp],
    today
  );
  assert.deepEqual(
    publicAfterReactivation.map((e) => `${e.id}:${e.dateISO}`),
    ['exp-jan02-multi:2027-01-02', 'exp-past:2027-01-05', 'exp-jan17:2027-01-17']
  );
});

test('resolveTerritoryContent fills defaults for legacy configs and sanitizeTerritoryPatch preserves all edited sections', () => {
  const legacy = resolveTerritoryContent(SEED_SITE_CONFIG.territory);
  assert.equal(legacy.primaryCtaLabel, 'Explorar pilares');
  assert.equal(legacy.secondaryCtaLabel, 'Formulario de donación');
  assert.equal(legacy.ecosystems.length, 2);
  assert.equal(legacy.principles.length, 4);
  assert.equal(legacy.donationPaymentCopyValue, '3162270717');
  assert.equal(legacy.donationTypes.length, 6);

  const updated = sanitizeTerritoryPatch(SEED_SITE_CONFIG.territory, {
    eyebrow: '  Red Comunitaria · Nariño  ',
    headline: 'Territorio Vivo del Sur',
    intro: 'Texto personalizado de introducción.',
    primaryCtaLabel: 'Ver pilares',
    secondaryCtaLabel: 'Apoyar ahora',
    manifestoEyebrow: 'Visión',
    manifestoTitle: 'Guardianes del agua',
    manifestoParagraphs: ['Primer párrafo editado.', '  ', 'Segundo párrafo editado.'],
    quote: 'El páramo es nuestra casa común.',
    actionLinesEyebrow: 'Pilares',
    actionLinesTitle: 'Nuestros pilares de trabajo',
    actionLines: [
      {
        index: '01.',
        title: 'Conservación activa',
        summary: 'Protección directa de cuencas.',
        points: ['Monitoreo local', '  ', 'Senderos seguros'],
      },
    ],
    ecosystemsEyebrow: 'Regiones',
    ecosystemsTitle: 'Nuestros ecosistemas',
    ecosystems: [
      {
        title: 'Páramo de Ovejas',
        locations: 'Tangua · Pasto',
        description: 'Corredor de agua y frailejones.',
      },
    ],
    principlesEyebrow: 'Ética',
    principlesTitle: 'Cómo trabajamos',
    principles: [
      {
        title: 'Respeto absoluto',
        body: 'Caminamos cuidando cada especie.',
      },
    ],
    donationEyebrow: 'Aportes',
    donationTitle: 'Súmate al cuidado',
    donationIntro: 'Cada peso respalda procesos reales.',
    donationFormTitle: 'Envía tu aporte',
    donationPaymentLabel: 'Cuenta oficial',
    donationPaymentText: 'Nequi y Daviplata al 3001234567',
    donationPaymentCopyValue: '3001234567',
    donationTypes: ['Fondo de páramos', 'Fondo de páramos', 'Semillas nativas'],
  });

  const resolved = resolveTerritoryContent(updated);
  assert.equal(resolved.eyebrow, 'Red Comunitaria · Nariño');
  assert.equal(resolved.headline, 'Territorio Vivo del Sur');
  assert.equal(resolved.primaryCtaLabel, 'Ver pilares');
  assert.equal(resolved.secondaryCtaLabel, 'Apoyar ahora');
  assert.deepEqual(resolved.manifestoParagraphs, [
    'Primer párrafo editado.',
    'Segundo párrafo editado.',
  ]);
  assert.equal(resolved.actionLines.length, 1);
  assert.deepEqual(resolved.actionLines[0].points, ['Monitoreo local', 'Senderos seguros']);
  assert.equal(resolved.ecosystems.length, 1);
  assert.equal(resolved.ecosystems[0].title, 'Páramo de Ovejas');
  assert.equal(resolved.principles.length, 1);
  assert.equal(resolved.principles[0].title, 'Respeto absoluto');
  assert.equal(resolved.donationPaymentText, 'Nequi y Daviplata al 3001234567');
  assert.equal(resolved.donationPaymentCopyValue, '3001234567');
  assert.deepEqual(resolved.donationTypes, ['Fondo de páramos', 'Semillas nativas']);
});

test('formatRntDisplayNumber avoids duplicate RNT prefixes and handles empty values', () => {
  assert.equal(formatRntDisplayNumber(''), '');
  assert.equal(formatRntDisplayNumber('   '), '');
  assert.equal(formatRntDisplayNumber('299665'), 'RNT 299665');
  assert.equal(formatRntDisplayNumber('RNT 299665'), 'RNT 299665');
  assert.equal(formatRntDisplayNumber('RNT RNT 299665'), 'RNT 299665');
  assert.equal(formatRntDisplayNumber('r.n.t.: 184592'), 'RNT 184592');
});

test('sanitizeAboutRntCertificateUrl accepts safe media URLs, allows clearing, and blocks unsafe schemes', () => {
  assert.deepEqual(sanitizeAboutRntCertificateUrl(undefined), { ok: true, value: undefined });
  assert.deepEqual(sanitizeAboutRntCertificateUrl(''), { ok: true, value: undefined });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('   '), { ok: true, value: undefined });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('/uploads/camara-comercio.png'), {
    ok: true,
    value: '/uploads/camara-comercio.png',
  });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('tribu-media://cert_123'), {
    ok: true,
    value: 'tribu-media://cert_123',
  });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('https://cdn.example.com/rnt.webp'), {
    ok: true,
    value: 'https://cdn.example.com/rnt.webp',
  });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('javascript:alert(1)'), {
    ok: false,
    value: undefined,
  });
  assert.deepEqual(sanitizeAboutRntCertificateUrl('/uploads/../secret.png'), {
    ok: false,
    value: undefined,
  });
  assert.deepEqual(sanitizeAboutRntCertificateUrl(12345), { ok: false, value: undefined });
});

test('resolveAboutDescription upgrades exact legacy copies and preserves custom edits', () => {
  const expectedStart =
    'Nuestra Tribu es una comunidad de caminantes que nos unimos por el amor y el respeto a nuestras montañas';
  assert.ok(resolveAboutDescription('').startsWith(expectedStart));
  assert.ok(
    resolveAboutDescription(
      'Nariño Tribu es una red de viajeros que nos unimos por el amor y el cuidado de las montañas para dar a conocer el ecoturismo, con guías locales, teniendo encanuta el turismo responsable para la sostenibilidad de todos  y llevando la cultura viva en el sur de Colombia. Somos viajeros responsables con reservas naturales campesinas, páramos, humedales y talleres artesanales, garantizando que el turismo proteja el agua y fortalezca la economía del territorio.'
    ).startsWith(expectedStart)
  );
  assert.equal(resolveAboutDescription('Descripción personalizada del equipo.'), 'Descripción personalizada del equipo.');
});

test('resolveStoreHeaderContent falls back to defaults and preserves custom store header copy', () => {
  const defaults = resolveStoreHeaderContent(null);
  assert.equal(defaults.eyebrow, 'Economía local');
  assert.equal(defaults.title, 'Tienda de la Tribu');
  assert.ok(defaults.description.includes('Tejidos de telar andino'));

  const custom = resolveStoreHeaderContent({
    storeEyebrow: '  Artesanía de Nariño  ',
    storeTitle: '  Mercado Comunitario  ',
    storeDescription: '  Piezas hechas por familias guardianas del páramo.  ',
  });
  assert.deepEqual(custom, {
    eyebrow: 'Artesanía de Nariño',
    title: 'Mercado Comunitario',
    description: 'Piezas hechas por familias guardianas del páramo.',
  });
});

test('sanitizeStoreHeaderPatch trims, clamps lengths, and ignores non-string fields', () => {
  const patch = sanitizeStoreHeaderPatch({
    storeEyebrow: `  ${'A'.repeat(120)}  `,
    storeTitle: '  Tienda Andina  ',
    storeDescription: `  ${'B'.repeat(950)}  `,
  });
  assert.equal(patch.storeEyebrow?.length, 80);
  assert.equal(patch.storeTitle, 'Tienda Andina');
  assert.equal(patch.storeDescription?.length, 800);
  assert.deepEqual(sanitizeStoreHeaderPatch({ storeTitle: 123, storeDescription: null }), {});
});

test('shouldRequireProfileConsent triggers for both direct email accounts and Google accounts until completed', () => {
  assert.equal(shouldRequireProfileConsent(null), false);
  assert.equal(
    shouldRequireProfileConsent({
      id: 'u-email-new',
      fullName: 'Norita Rivadeneira',
      email: 'norita@ejemplo.co',
      city: 'Pasto, Nariño',
      joinedAt: '2026-12-14T19:00:00.000Z',
      role: 'member',
      authProvider: 'email',
      profileCompleted: false,
    }),
    true
  );
  assert.equal(
    shouldRequireProfileConsent({
      id: 'u-google-new',
      fullName: 'Google Walker',
      email: 'google@ejemplo.co',
      city: 'Pasto, Nariño',
      joinedAt: '2026-12-14T19:00:00.000Z',
      role: 'member',
      authProvider: 'google',
      profileCompleted: false,
    }),
    true
  );
  assert.equal(
    shouldRequireProfileConsent({
      id: 'u-email-done',
      fullName: 'Norita Rivadeneira',
      email: 'norita@ejemplo.co',
      city: 'Pasto, Nariño',
      joinedAt: '2026-12-14T19:00:00.000Z',
      role: 'member',
      authProvider: 'email',
      profileCompleted: true,
      consentAcceptedAt: '2026-12-14T19:05:00.000Z',
    }),
    false
  );
  assert.equal(
    shouldRequireProfileConsent({
      id: 'u-admin',
      fullName: 'Admin',
      email: 'admin@narinotribu.co',
      city: 'Pasto',
      joinedAt: '2026-12-14T19:00:00.000Z',
      role: 'admin',
      authProvider: 'email',
      profileCompleted: false,
    }),
    false
  );
});

test('sanitizeConsentSignatureDataUrl only accepts bounded PNG base64 signatures and propagates into consent summary', () => {
  const validPng = `data:image/png;base64,${'B'.repeat(140)}`;
  assert.equal(sanitizeConsentSignatureDataUrl(validPng), validPng);
  assert.equal(sanitizeConsentSignatureDataUrl(''), '');
  assert.equal(sanitizeConsentSignatureDataUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeConsentSignatureDataUrl(`data:image/svg+xml;base64,${'C'.repeat(140)}`), '');
  assert.equal(sanitizeConsentSignatureDataUrl(`data:image/jpeg;base64,${'D'.repeat(140)}`), '');
  assert.equal(sanitizeConsentSignatureDataUrl(`data:image/png;base64,${'E'.repeat(130_000)}`), '');

  const sigSummary = formatConsentSignatureSummary({
    fullName: 'Norita Rivadeneira',
    documentType: 'C.C.',
    documentId: '1085123456',
    documentIssuePlace: 'Pasto, Nariño',
    email: 'norita@ejemplo.co',
    phone: '3101234567',
    eps: 'Sanitas',
    emergencyContactName: 'Juan Rivadeneira (Hermano)',
    emergencyPhone: '3119876543',
    signatureDataUrl: validPng,
  });
  assert.equal(sigSummary.signatureDataUrl, validPng);
});

import {
  buildRegisteredConsentDocumentKeys,
  findDuplicateProfileDocumentOwner,
  findDuplicateTravelerDocumentsInDeparture,
  findDuplicateTravelerDocumentsInList,
} from './tribuLogic';

test('findDuplicateProfileDocumentOwner blocks reusing another profile document ID ignoring dots and spaces', () => {
  const users = [
    {
      id: 'u-1',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      city: 'Pasto',
      joinedAt: '2026-12-01T10:00:00.000Z',
      role: 'member' as const,
      documentId: '1085001122',
    },
    {
      id: 'u-2',
      fullName: 'Norita Rivadeneira',
      email: 'norita@ejemplo.co',
      city: 'Pasto',
      joinedAt: '2026-12-02T10:00:00.000Z',
      role: 'member' as const,
      documentId: '1085999777',
    },
  ];

  // Different user trying to register u-1's document with dots -> blocked
  const conflict = findDuplicateProfileDocumentOwner('1.085.001.122', users, 'u-2');
  assert.ok(conflict);
  assert.equal(conflict.id, 'u-1');

  // Same user updating their own profile with their own document -> allowed
  assert.equal(findDuplicateProfileDocumentOwner('1.085.001.122', users, 'u-1'), null);

  // Unused document -> allowed
  assert.equal(findDuplicateProfileDocumentOwner('1085333444', users, 'u-2'), null);
});

test('findDuplicateTravelerDocumentsInList and findDuplicateTravelerDocumentsInDeparture block duplicate documents inside a booking or on the same event date', () => {
  const listDups = findDuplicateTravelerDocumentsInList([
    { documentId: '1085001122' },
    { documentId: '1085444555' },
    { documentId: '1.085.001.122' },
  ]);
  assert.deepEqual(listDups, { 2: 0 });

  const existingReservations = [
    {
      id: 'res-active-1',
      code: 'NT-2026-ACT1',
      expeditionId: 'exp-cocha-corota',
      expeditionTitle: 'Laguna de La Cocha',
      departureId: 'dep-cocha-1',
      departureDateISO: '2026-12-26',
      dateLabel: '26 Dic 2026',
      meetingPoint: 'Pasto',
      userId: 'u-1',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      documentId: '1085001122',
      emergencyPhone: '3101112233',
      spots: 1,
      travelers: [
        {
          fullName: 'Camilo Eraso',
          documentId: '1085001122',
          age: 30,
          gender: 'Masculino' as const,
          phone: '3101112233',
          email: 'camilo@ejemplo.co',
          nationality: 'Colombiana',
        },
      ],
      totalCOP: 165000,
      createdAt: '2026-12-01T12:00:00.000Z',
      status: 'Pagada' as const,
      paymentStatus: 'Verificado' as const,
    },
    {
      id: 'res-cancelled-1',
      code: 'NT-2026-CAN1',
      expeditionId: 'exp-cocha-corota',
      expeditionTitle: 'Laguna de La Cocha',
      departureId: 'dep-cocha-1',
      departureDateISO: '2026-12-26',
      dateLabel: '26 Dic 2026',
      meetingPoint: 'Pasto',
      userId: 'u-2',
      fullName: 'Laura Urbano',
      email: 'laura@ejemplo.co',
      documentId: '1085777888',
      emergencyPhone: '3101112233',
      spots: 1,
      travelers: [
        {
          fullName: 'Laura Urbano',
          documentId: '1085777888',
          age: 28,
          gender: 'Femenino' as const,
          phone: '3101112233',
          email: 'laura@ejemplo.co',
          nationality: 'Colombiana',
        },
      ],
      totalCOP: 165000,
      createdAt: '2026-12-01T12:00:00.000Z',
      status: 'Cancelada' as const,
      paymentStatus: 'Pendiente' as const,
    },
  ];

  // Active booking on same departure -> blocked
  const dupSameDep = findDuplicateTravelerDocumentsInDeparture(
    [{ documentId: '1.085.001.122', fullName: 'Camilo Eraso' }],
    existingReservations,
    'exp-cocha-corota',
    'dep-cocha-1',
    '2026-12-26'
  );
  assert.equal(dupSameDep.length, 1);
  assert.equal(dupSameDep[0].existingReservationCode, 'NT-2026-ACT1');

  // Cancelled booking on same departure -> allowed to rebook
  const cancelledAllowed = findDuplicateTravelerDocumentsInDeparture(
    [{ documentId: '1085777888', fullName: 'Laura Urbano' }],
    existingReservations,
    'exp-cocha-corota',
    'dep-cocha-1',
    '2026-12-26'
  );
  assert.equal(cancelledAllowed.length, 0);

  // Same person on a DIFFERENT departure date of the same expedition -> allowed
  const diffDateAllowed = findDuplicateTravelerDocumentsInDeparture(
    [{ documentId: '1085001122', fullName: 'Camilo Eraso' }],
    existingReservations,
    'exp-cocha-corota',
    'dep-cocha-2',
    '2027-01-10'
  );
  assert.equal(diffDateAllowed.length, 0);
});

test('validateReservationWithTravelers requires signature + consent for unregistered adult companions while recognizing already-registered consents', () => {
  const sampleSig = `data:image/png;base64,${'S'.repeat(140)}`;
  const signedUsers = [
    {
      id: 'u-signed',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      city: 'Pasto',
      joinedAt: '2026-12-01T10:00:00.000Z',
      role: 'member' as const,
      documentType: 'C.C.' as const,
      documentId: '1085001122',
      bloodType: 'O+' as const,
      consentAcceptedAt: '2026-12-01T10:05:00.000Z',
      consentSignatureDataUrl: sampleSig,
    },
  ];
  const signedReservations = [
    {
      id: 'res-prev-companion',
      code: 'NT-2026-PREV',
      expeditionId: 'exp-galeras',
      expeditionTitle: 'Volcán Galeras',
      dateLabel: '10 Ene 2027',
      meetingPoint: 'Pasto',
      userId: 'u-signed',
      fullName: 'Camilo Eraso',
      email: 'camilo@ejemplo.co',
      documentId: '1085001122',
      emergencyPhone: '3101112233',
      spots: 2,
      travelers: [
        {
          fullName: 'Mateo Díaz',
          documentType: 'C.C.' as const,
          documentId: '1085666777',
          documentIssuePlace: 'Pasto',
          birthDate: '1993-02-14',
          age: 33,
          gender: 'Masculino' as const,
          departureCity: 'Pasto',
          phone: '3129990000',
          eps: 'Sura',
          bloodType: 'A+' as const,
          emergencyContactName: 'Ana Díaz (Madre)',
          emergencyPhone: '3120009999',
          email: 'mateo@ejemplo.co',
          nationality: 'Colombiana',
          consentAccepted: true,
          consentAcceptedAt: '2026-12-10T14:00:00.000Z',
          consentSignatureDataUrl: sampleSig,
        },
      ],
      totalCOP: 300000,
      createdAt: '2026-12-10T14:00:00.000Z',
      status: 'Pagada' as const,
      paymentStatus: 'Verificado' as const,
    },
  ];

  const registeredKeys = buildRegisteredConsentDocumentKeys(signedUsers, signedReservations);
  assert.equal(registeredKeys.has('1085001122'), true);
  assert.equal(registeredKeys.has('1085666777'), true);

  // Lookup recognizes companion's previously signed consent from past reservation
  const mateoLookup = findTravelerProfileByDocumentId('1.085.666.777', signedUsers, signedReservations);
  assert.ok(mateoLookup);
  assert.equal(mateoLookup.hasRegisteredConsent, true);
  assert.equal(mateoLookup.bloodType, 'A+');
  assert.equal(mateoLookup.consentSignatureDataUrl, sampleSig);

  const baseSpot1 = {
    fullName: 'Camilo Eraso',
    documentType: 'C.C.',
    documentId: '1085001122',
    documentIssuePlace: 'Pasto',
    birthDate: '1994-05-10',
    age: 32,
    gender: 'Masculino',
    departureCity: 'Pasto',
    phone: '3101112233',
    eps: 'Sura',
    emergencyContactName: 'Marta Eraso (Madre)',
    emergencyPhone: '3151112233',
    email: 'camilo@ejemplo.co',
    nationality: 'Colombiana',
  };
  const unregisteredSpot2 = {
    fullName: 'Andrea Nueva',
    documentType: 'C.C.',
    documentId: '1085888999',
    documentIssuePlace: 'Ipiales',
    birthDate: '1997-07-22',
    age: 29,
    gender: 'Femenino',
    departureCity: 'Pasto',
    phone: '3165554433',
    eps: 'Sanitas',
    emergencyContactName: 'Luis Nuevo (Padre)',
    emergencyPhone: '3160001122',
    email: 'andrea@ejemplo.co',
    nationality: 'Colombiana',
  };

  // Duplicate document between spot 1 and spot 2 -> blocked
  const dupBooking = validateReservationWithTravelers(
    {
      bookingFor: 'self',
      spots: 2,
      travelers: [baseSpot1, { ...unregisteredSpot2, documentId: '1.085.001.122' }],
    },
    10,
    {
      mealEnabled: false,
      requireExtendedFields: true,
      requireAdultConsent: true,
      registeredConsentDocumentKeys: registeredKeys,
    }
  );
  assert.ok(dupBooking.errors.traveler_1_documentId);

  // Unregistered adult companion without signature/checkbox -> blocked on spot 2 only (spot 1 is already registered)
  const missingCompanionConsent = validateReservationWithTravelers(
    {
      bookingFor: 'self',
      spots: 2,
      travelers: [baseSpot1, unregisteredSpot2],
    },
    10,
    {
      mealEnabled: false,
      requireExtendedFields: true,
      requireAdultConsent: true,
      registeredConsentDocumentKeys: registeredKeys,
    }
  );
  assert.equal(missingCompanionConsent.errors.traveler_0_consentSignatureDataUrl, undefined);
  assert.equal(missingCompanionConsent.errors.traveler_0_consentAccepted, undefined);
  assert.ok(missingCompanionConsent.errors.traveler_1_consentSignatureDataUrl);
  assert.ok(missingCompanionConsent.errors.traveler_1_consentAccepted);

  // Unregistered adult companion WITH drawn signature + checkbox -> passes and stores consent timestamp & signature
  const signedCompanion = validateReservationWithTravelers(
    {
      bookingFor: 'self',
      spots: 2,
      travelers: [
        baseSpot1,
        {
          ...unregisteredSpot2,
          bloodType: 'B+',
          medicalConditions: 'Ninguna',
          consentSignatureDataUrl: sampleSig,
          consentAccepted: true,
        },
      ],
    },
    10,
    {
      mealEnabled: false,
      requireExtendedFields: true,
      requireAdultConsent: true,
      registeredConsentDocumentKeys: registeredKeys,
    }
  );
  assert.equal(Object.keys(signedCompanion.errors).length, 0);
  assert.equal(signedCompanion.normalizedTravelers[1].consentAccepted, true);
  assert.ok(signedCompanion.normalizedTravelers[1].consentAcceptedAt);
  assert.equal(signedCompanion.normalizedTravelers[1].consentSignatureDataUrl, sampleSig);
  assert.equal(signedCompanion.normalizedTravelers[1].bloodType, 'B+');
});

import {
  appendConsentVersionHistory,
  isMemberProfileLockedForDirectBooking,
  upsertGuestConsentProfile,
} from './tribuLogic';

test('isMemberProfileLockedForDirectBooking locks checkout only when member profile and consent are complete', () => {
  assert.equal(isMemberProfileLockedForDirectBooking(null), false);
  assert.equal(
    isMemberProfileLockedForDirectBooking({
      id: 'u-incomplete',
      fullName: 'Santiago',
      email: 's@tribu.co',
      city: 'Pasto',
      joinedAt: '2026-12-01T00:00:00.000Z',
      role: 'admin',
      profileCompleted: false,
    }),
    false
  );
  assert.equal(
    isMemberProfileLockedForDirectBooking({
      id: 'u-complete',
      fullName: 'Laura Pasto',
      email: 'laura@tribu.co',
      city: 'Pasto',
      joinedAt: '2026-12-01T00:00:00.000Z',
      role: 'member',
      profileCompleted: true,
      consentAcceptedAt: '2026-12-02T10:00:00.000Z',
      documentType: 'C.C.',
      documentId: '1085111222',
      documentIssuePlace: 'Pasto',
      birthDate: '1995-04-12',
      age: 31,
      gender: 'Femenino',
      phone: '3101112222',
      eps: 'Sura',
      emergencyContactName: 'Ana (Madre)',
      emergencyPhone: '3112223333',
      nationality: 'Colombiana',
    }),
    true
  );
});

test('appendConsentVersionHistory preserves legacy consent and appends every subsequent modification without overwriting', () => {
  const sigV1 = 'data:image/png;base64,' + 'A'.repeat(120);
  const sigV2 = 'data:image/png;base64,' + 'B'.repeat(120);
  const sigV3 = 'data:image/png;base64,' + 'C'.repeat(120);

  // Legacy user modifying consent for the first time: v1 backfilled from prior consent, v2 appended
  const v2History = appendConsentVersionHistory({
    existingVersions: [],
    previousUserSnapshot: {
      fullName: 'Laura Pasto',
      documentType: 'C.C.',
      documentId: '1085111222',
      documentIssuePlace: 'Pasto',
      birthDate: '1995-04-12',
      age: 31,
      gender: 'Femenino',
      city: 'Pasto',
      email: 'laura@tribu.co',
      phone: '3101112222',
      eps: 'Sura',
      emergencyContactName: 'Ana (Madre)',
      emergencyPhone: '3112223333',
      nationality: 'Colombiana',
      consentAcceptedAt: '2026-12-01T10:00:00.000Z',
      consentSignatureDataUrl: sigV1,
    },
    newProfile: {
      fullName: 'Laura Pasto',
      documentType: 'C.C.',
      documentId: '1085111222',
      documentIssuePlace: 'Pasto',
      birthDate: '1995-04-12',
      age: 31,
      gender: 'Femenino',
      city: 'Ipiales',
      phone: '3109998888',
      eps: 'Sanitas',
      bloodType: 'O+',
      medicalConditions: 'Ninguna',
      emergencyContactName: 'Ana (Madre)',
      emergencyPhone: '3112223333',
      nationality: 'Colombiana',
      consentSignatureDataUrl: sigV2,
    },
    email: 'laura@tribu.co',
    signedAt: '2026-12-10T15:00:00.000Z',
  });

  assert.equal(v2History.length, 2);
  assert.equal(v2History[0].version, 1);
  assert.equal(v2History[0].eps, 'Sura');
  assert.equal(v2History[0].signatureDataUrl, sigV1);
  assert.equal(v2History[1].version, 2);
  assert.equal(v2History[1].eps, 'Sanitas');
  assert.equal(v2History[1].phone, '3109998888');
  assert.equal(v2History[1].signatureDataUrl, sigV2);

  // Subsequent edit appends v3 while v1 and v2 stay untouched
  const v3History = appendConsentVersionHistory({
    existingVersions: v2History,
    newProfile: {
      fullName: 'Laura Pasto',
      documentType: 'C.C.',
      documentId: '1085111222',
      documentIssuePlace: 'Pasto',
      birthDate: '1995-04-12',
      age: 31,
      gender: 'Femenino',
      city: 'Cali',
      phone: '3107776666',
      eps: 'Nueva EPS',
      bloodType: 'O+',
      medicalConditions: 'Alergia al polen',
      emergencyContactName: 'Ana (Madre)',
      emergencyPhone: '3112223333',
      nationality: 'Colombiana',
      consentSignatureDataUrl: sigV3,
    },
    email: 'laura@tribu.co',
    signedAt: '2026-12-15T18:00:00.000Z',
  });

  assert.equal(v3History.length, 3);
  assert.equal(v3History[0].eps, 'Sura');
  assert.equal(v3History[1].eps, 'Sanitas');
  assert.equal(v3History[2].version, 3);
  assert.equal(v3History[2].eps, 'Nueva EPS');
});

test('upsertGuestConsentProfile stores unregistered companion consents and allows lookup and future account claiming', () => {
  const sigGuest = 'data:image/png;base64,' + 'D'.repeat(120);
  const guestList = upsertGuestConsentProfile(
    [],
    {
      fullName: 'Camilo Invitado',
      documentType: 'C.C.',
      documentId: '1085777888',
      documentIssuePlace: 'Túquerres',
      birthDate: '1994-07-20',
      age: 32,
      gender: 'Masculino',
      departureCity: 'Pasto',
      phone: '3154445555',
      eps: 'Emssanar',
      bloodType: 'A+',
      medicalConditions: 'Ninguna',
      emergencyContactName: 'Rosa (Madre)',
      emergencyPhone: '3165556666',
      email: 'camilo.invitado@ejemplo.co',
      nationality: 'Colombiana',
      isMinor: false,
      consentAccepted: true,
      consentAcceptedAt: '2026-12-14T12:00:00.000Z',
      consentSignatureDataUrl: sigGuest,
    },
    { createdByUserId: 'u-host-1', nowIso: '2026-12-14T12:00:00.000Z' }
  );

  assert.equal(guestList.length, 1);
  assert.equal(guestList[0].documentKey, '1085777888');
  assert.equal(guestList[0].versions.length, 1);

  // Lookup before account exists finds guest_registry profile with consent
  const guestFound = findTravelerProfileByDocumentId('1.085.777.888', [], [], guestList);
  assert.ok(guestFound);
  assert.equal(guestFound.fullName, 'Camilo Invitado');
  assert.equal(guestFound.hasRegisteredConsent, true);
  assert.equal(guestFound.profileSource, 'guest_registry');
  assert.equal(guestFound.isUnclaimedGuest, true);

  // When Camilo registers his own account and claims that cédula, prior guest consent becomes v1 (claimed_from_booking)
  const claimedHistory = appendConsentVersionHistory({
    existingVersions: [],
    claimedGuestVersions: guestList[0].versions,
    newProfile: {
      fullName: 'Camilo Invitado',
      documentType: 'C.C.',
      documentId: '1085777888',
      documentIssuePlace: 'Túquerres',
      birthDate: '1994-07-20',
      age: 32,
      gender: 'Masculino',
      city: 'Pasto',
      phone: '3154445555',
      eps: 'Emssanar',
      bloodType: 'A+',
      medicalConditions: 'Ninguna',
      emergencyContactName: 'Rosa (Madre)',
      emergencyPhone: '3165556666',
      nationality: 'Colombiana',
      consentSignatureDataUrl: sigGuest,
    },
    email: 'camilo@propia.co',
    signedAt: '2026-12-15T14:00:00.000Z',
  });

  assert.equal(claimedHistory.length, 2);
  assert.equal(claimedHistory[0].version, 1);
  assert.equal(claimedHistory[0].source, 'claimed_from_booking');
  assert.equal(claimedHistory[1].version, 2);
  assert.equal(claimedHistory[1].source, 'account_profile');
});

import { getCompanionDocGateState } from './tribuLogic';

test('getCompanionDocGateState blocks other-person fields until cédula is verified, confirmed, or cleared as new user', () => {
  // Primary self spot without lock -> not gated
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: false,
      isVerifying: false,
      hasDocumentError: false,
      hasPendingFoundProfile: false,
      lookupStatus: 'idle',
      autoFilledFromSystem: false,
    }),
    { state: 'not_required', canFillOtherFields: true }
  );

  // Fresh companion spot -> blocked until lookup completes
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: false,
      hasDocumentError: false,
      hasPendingFoundProfile: false,
      lookupStatus: 'idle',
      autoFilledFromSystem: false,
    }),
    { state: 'unverified', canFillOtherFields: false }
  );

  // Lookup in flight -> stays blocked
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: true,
      hasDocumentError: false,
      hasPendingFoundProfile: false,
      lookupStatus: 'idle',
      autoFilledFromSystem: false,
    }),
    { state: 'verifying', canFillOtherFields: false }
  );

  // Found existing profile awaiting user click on "Rellenar campos" -> stays blocked
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: false,
      hasDocumentError: false,
      hasPendingFoundProfile: true,
      lookupStatus: 'found_with_consent',
      autoFilledFromSystem: false,
    }),
    { state: 'pending_found_confirm', canFillOtherFields: false }
  );

  // Duplicate cédula or already registered in event -> blocked
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: false,
      hasDocumentError: true,
      alreadyInEventCode: 'NT-2026-DUP',
      hasPendingFoundProfile: true,
      lookupStatus: 'found_with_consent',
      autoFilledFromSystem: false,
    }),
    { state: 'duplicate_blocked', canFillOtherFields: false }
  );

  // Not found in system -> unlocks all fields for new participant registration + consent
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: false,
      hasDocumentError: false,
      hasPendingFoundProfile: false,
      lookupStatus: 'not_found',
      autoFilledFromSystem: false,
    }),
    { state: 'unlocked_new_user', canFillOtherFields: true }
  );

  // Found partial profile (no registered consent yet) after clicking "Rellenar campos" -> unlocks pre-filled form
  assert.deepEqual(
    getCompanionDocGateState({
      requiresDocVerificationFirst: true,
      isVerifying: false,
      hasDocumentError: false,
      hasPendingFoundProfile: false,
      lookupStatus: 'found_without_consent',
      autoFilledFromSystem: true,
    }),
    { state: 'unlocked_existing_partial', canFillOtherFields: true }
  );
});

import {
  getEffectiveExpeditionPriceCOP,
  shouldApplyPreFirstTripBonusMarkup,
} from './tribuLogic';

test('getEffectiveExpeditionPriceCOP adds +7% only to events strictly over $120.000 until 10% bonus is redeemed', () => {
  const user = { id: 'u-bonus-1', email: 'caminante@tribu.co' };

  // Anonymous visitor (not yet redeemed) -> markup applies
  assert.equal(shouldApplyPreFirstTripBonusMarkup(null, [], 10), true);
  // New logged-in user with no active expedition -> markup applies
  assert.equal(shouldApplyPreFirstTripBonusMarkup(user, [], 10), true);
  // Cancelled or private-guide reservations do not count as redeeming the 10% bonus
  assert.equal(
    shouldApplyPreFirstTripBonusMarkup(
      user,
      [
        { userId: 'u-bonus-1', status: 'Cancelada', bookingCategory: 'expedition' },
        { userId: 'u-bonus-1', status: 'Confirmada', bookingCategory: 'private-guide' },
      ],
      10
    ),
    true
  );
  // Once user has an active expedition reservation (bonus redeemed) -> markup stops
  assert.equal(
    shouldApplyPreFirstTripBonusMarkup(
      user,
      [{ userId: 'u-bonus-1', status: 'Pendiente de pago', bookingCategory: 'expedition' }],
      10
    ),
    false
  );
  // If admin disables first-trip bonus globally (0%) -> markup never applies
  assert.equal(shouldApplyPreFirstTripBonusMarkup(null, [], 0), false);
  assert.equal(shouldApplyPreFirstTripBonusMarkup(user, [], 0), false);

  // Threshold checks (must strictly exceed $120.000)
  assert.equal(getEffectiveExpeditionPriceCOP(95000, true), 95000);
  assert.equal(getEffectiveExpeditionPriceCOP(120000, true), 120000);
  assert.equal(getEffectiveExpeditionPriceCOP(120001, true), Math.round(120001 * 1.07));
  assert.equal(getEffectiveExpeditionPriceCOP(150000, true), 160500);
  assert.equal(getEffectiveExpeditionPriceCOP(165000, true), 176550);

  // After redeeming bonus -> returns exact real event price
  assert.equal(getEffectiveExpeditionPriceCOP(150000, false), 150000);
  assert.equal(getEffectiveExpeditionPriceCOP(165000, false), 165000);

  // Checkout calculation with 10% welcome bonus applied on $160.500 -> $144.450 (1 spot: no special discount)
  const preRedemptionCheckout = calculateReservationPricing(
    getEffectiveExpeditionPriceCOP(150000, true),
    1,
    { firstTripEligible: true, firstTripDiscountPercent: 10, additionalSpotPriceCOP: 150000 }
  );
  assert.equal(preRedemptionCheckout.subtotalCOP, 160500);
  assert.equal(preRedemptionCheckout.specialDiscountAmountCOP, 0);
  assert.equal(preRedemptionCheckout.specialDiscountApplied, false);
  assert.equal(preRedemptionCheckout.firstTripDiscountAmountCOP, 16050);
  assert.equal(preRedemptionCheckout.totalCOP, 144450);

  // 2 spots pre-redemption: Spot #1 gets +7% ($160.500) minus 10% bonus ($16.050) = $144.450;
  // Spot #2 stays at normal real price ($150.000) via specialDiscountAmountCOP = $10.500 -> $294.450
  const twoSpotsPreRedemption = calculateReservationPricing(
    getEffectiveExpeditionPriceCOP(150000, true),
    2,
    {
      firstTripEligible: true,
      firstTripDiscountPercent: 10,
      additionalSpotPriceCOP: 150000,
    }
  );
  assert.equal(twoSpotsPreRedemption.subtotalCOP, 321000);
  assert.equal(twoSpotsPreRedemption.specialDiscountApplied, true);
  assert.equal(twoSpotsPreRedemption.specialDiscountAmountCOP, 10500);
  assert.equal(twoSpotsPreRedemption.firstTripDiscountAmountCOP, 16050);
  assert.equal(twoSpotsPreRedemption.totalCOP, 294450);

  // 3 spots pre-redemption with minor on Spot #2 (27% minor discount off REAL price $150.000 = $40.500)
  const threeSpotsWithMinor = calculateReservationPricing(
    getEffectiveExpeditionPriceCOP(150000, true),
    3,
    {
      firstTripEligible: true,
      firstTripDiscountPercent: 10,
      additionalSpotPriceCOP: 150000,
      minorDiscountPercent: 27,
      minorMaxAge: 17,
      travelers: [{ age: 28 }, { age: 12, isMinor: true }, { age: 30 }],
    }
  );
  assert.equal(threeSpotsWithMinor.subtotalCOP, 481500);
  assert.equal(threeSpotsWithMinor.specialDiscountAmountCOP, 21000);
  assert.equal(threeSpotsWithMinor.minorDiscountAmountCOP, 40500);
  assert.equal(threeSpotsWithMinor.firstTripDiscountAmountCOP, 16050);
  // 144450 (spot 1) + 109500 (minor spot 2) + 150000 (spot 3) = 403950
  assert.equal(threeSpotsWithMinor.totalCOP, 403950);

  // 2 spots post-redemption: both spots at real $150.000, no special discount, no 10% bonus
  const twoSpotsPostRedemption = calculateReservationPricing(
    getEffectiveExpeditionPriceCOP(150000, false),
    2,
    {
      firstTripEligible: false,
      firstTripDiscountPercent: 10,
      additionalSpotPriceCOP: 150000,
    }
  );
  assert.equal(twoSpotsPostRedemption.subtotalCOP, 300000);
  assert.equal(twoSpotsPostRedemption.specialDiscountApplied, false);
  assert.equal(twoSpotsPostRedemption.specialDiscountAmountCOP, 0);
  assert.equal(twoSpotsPostRedemption.firstTripDiscountAmountCOP, 0);
  assert.equal(twoSpotsPostRedemption.totalCOP, 300000);

  // Post-redemption 1-spot checkout on the exact same $150.000 event -> $150.000
  const postRedemptionCheckout = calculateReservationPricing(
    getEffectiveExpeditionPriceCOP(150000, false),
    1,
    { firstTripEligible: false, firstTripDiscountPercent: 10, additionalSpotPriceCOP: 150000 }
  );
  assert.equal(postRedemptionCheckout.subtotalCOP, 150000);
  assert.equal(postRedemptionCheckout.firstTripDiscountAmountCOP, 0);
  assert.equal(postRedemptionCheckout.totalCOP, 150000);
});

import { getUserPurchaseConsentStatus } from './tribuLogic';

test('getUserPurchaseConsentStatus blocks all purchases until every consent field and handwritten signature are complete', () => {
  const validSignature = `data:image/png;base64,${'A'.repeat(140)}`;
  const completeUser = {
    id: 'u-full-1',
    fullName: 'Laura Camila Urbano',
    email: 'laura@ejemplo.co',
    city: 'Pasto, Nariño',
    joinedAt: '2026-12-01T10:00:00.000Z',
    role: 'member' as const,
    documentType: 'C.C.' as const,
    documentId: '1085999888',
    documentIssuePlace: 'Pasto, Nariño',
    birthDate: '1995-04-12',
    age: 31,
    gender: 'Femenino' as const,
    phone: '3105551234',
    eps: 'EPS Sura',
    bloodType: 'O+' as const,
    medicalConditions: 'Ninguna',
    emergencyContactName: 'Carlos Urbano (Padre)',
    emergencyPhone: '3112223344',
    nationality: 'Colombiana',
    profileCompleted: true,
    consentAcceptedAt: '2026-12-01T10:05:00.000Z',
    consentSignatureDataUrl: validSignature,
  };

  // Unauthenticated visitor -> blocked
  const anonStatus = getUserPurchaseConsentStatus(null);
  assert.equal(anonStatus.canPurchase, false);
  assert.equal(anonStatus.reason, 'unauthenticated');

  // Admin without consent data (Santiago Franco case) -> ALSO blocked from purchasing
  const adminIncompleteStatus = getUserPurchaseConsentStatus({
    id: 'user-0c1527b8',
    fullName: 'Santiago Franco',
    email: 'santiago@tribu.co',
    city: 'Pasto, Nariño',
    joinedAt: '2026-12-01T10:00:00.000Z',
    role: 'admin',
  });
  assert.equal(adminIncompleteStatus.canPurchase, false);
  assert.equal(adminIncompleteStatus.reason, 'incomplete_consent');
  assert.ok(adminIncompleteStatus.missingFields.includes('documentId'));
  assert.ok(adminIncompleteStatus.missingFields.includes('eps'));
  assert.ok(adminIncompleteStatus.missingFields.includes('bloodType'));
  assert.ok(adminIncompleteStatus.missingFields.includes('consentSignatureDataUrl'));

  // Legacy profileCompleted + consentAcceptedAt without handwritten signature -> blocked
  const missingSigStatus = getUserPurchaseConsentStatus({
    ...completeUser,
    consentSignatureDataUrl: '',
  });
  assert.equal(missingSigStatus.canPurchase, false);
  assert.deepEqual(missingSigStatus.missingFields, ['consentSignatureDataUrl']);

  // Missing EPS or RH blood type -> blocked
  const missingMedicalStatus = getUserPurchaseConsentStatus({
    ...completeUser,
    eps: '',
    bloodType: undefined,
  });
  assert.equal(missingMedicalStatus.canPurchase, false);
  assert.deepEqual(missingMedicalStatus.missingFields, ['eps', 'bloodType']);

  // Complete user (member or admin) with all fields + signature + acceptance -> ready
  const readyMember = getUserPurchaseConsentStatus(completeUser);
  assert.equal(readyMember.canPurchase, true);
  assert.equal(readyMember.reason, 'ready');
  assert.deepEqual(readyMember.missingFields, []);

  const readyAdmin = getUserPurchaseConsentStatus({ ...completeUser, role: 'admin' });
  assert.equal(readyAdmin.canPurchase, true);
});

import type { MemberUser } from '../types/tribu';
import {
  DEMO_USER_DEFAULT_PROFILE,
  DEMO_USER_SIGNATURE_DATA_URL,
  applyDemoUserDefaultsPreservingCustom,
} from './tribuLogic';

test('applyDemoUserDefaultsPreservingCustom supplies realistic signature and passes purchase consent without clobbering custom edits', () => {
  assert.ok(sanitizeConsentSignatureDataUrl(DEMO_USER_SIGNATURE_DATA_URL).length > 100);

  const rawDemoUser: MemberUser = {
    id: 'user-demo-1',
    fullName: 'Caminante Invitado',
    email: 'demo@narinotribu.co',
    city: 'Pasto, Nariño',
    joinedAt: '2026-11-20T12:00:00.000Z',
    role: 'member',
    profileCompleted: true,
    consentAcceptedAt: '2026-11-20T12:05:00.000Z',
  };

  const hydratedDemo = applyDemoUserDefaultsPreservingCustom(rawDemoUser);
  assert.equal(hydratedDemo.fullName, DEMO_USER_DEFAULT_PROFILE.fullName);
  assert.equal(hydratedDemo.consentSignatureDataUrl, DEMO_USER_SIGNATURE_DATA_URL);
  assert.ok(Array.isArray(hydratedDemo.consentVersions) && hydratedDemo.consentVersions.length === 1);

  const status = getUserPurchaseConsentStatus(hydratedDemo);
  assert.equal(status.canPurchase, true, `Expected demo ready, missing: ${status.missingFields.join(', ')}`);

  // If user edited phone or EPS on demo user, keep their custom edits intact
  const customizedDemo = applyDemoUserDefaultsPreservingCustom({
    ...rawDemoUser,
    fullName: 'Laura Camila Urbano',
    phone: '3201112233',
    eps: 'Nueva EPS',
  });
  assert.equal(customizedDemo.phone, '3201112233');
  assert.equal(customizedDemo.eps, 'Nueva EPS');
  assert.equal(getUserPurchaseConsentStatus(customizedDemo).canPurchase, true);
});

import {
  findDuplicateTravelerEmailsInDeparture,
  findExistingSelfReservationInDeparture,
} from './tribuLogic';

test('single-cupo enforcement strips doc prefixes and blocks repeat bookings by doc, email, or self account while allowing minors and unique companions', () => {
  assert.equal(normalizeDocumentIdKey('CC 1.085.306.760'), '1085306760');
  assert.equal(normalizeDocumentIdKey('C.C. 1085306760'), '1085306760');
  assert.equal(normalizeDocumentIdKey('TI1085306760'), '1085306760');
  assert.equal(normalizeDocumentIdKey('Pasaporte 1085306760'), '1085306760');

  const reservations: Reservation[] = [
    {
      id: 'res-luis-1',
      code: 'NT-H3GEB9',
      expeditionId: 'exp-cascada',
      expeditionTitle: 'Cascada del Refugio',
      departureId: 'dep-1',
      departureDateISO: '2026-02-14',
      dateLabel: '14 Feb 2026',
      meetingPoint: 'Pasto',
      userId: 'user-luis',
      bookingFor: 'other',
      fullName: 'Luis Guerrero',
      email: 'xplorasinfronteras@gmail.com',
      documentId: 'CC 1.085.306.760',
      emergencyPhone: '3101112233',
      spots: 1,
      travelers: [
        {
          fullName: 'Luis Guerrero',
          documentId: 'CC 1.085.306.760',
          age: 29,
          gender: 'Masculino',
          phone: '3101112233',
          email: 'xplorasinfronteras@gmail.com',
          nationality: 'Colombiana',
        },
      ],
      totalCOP: 120000,
      createdAt: '2026-12-28T10:00:00.000Z',
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
    },
  ];

  // Even when booked under bookingFor: 'other', matching documentId with prefix or email blocks self re-booking
  assert.equal(
    findExistingSelfReservationInDeparture(
      reservations,
      { id: 'user-luis', email: 'otro@correo.co', documentId: '1085306760' },
      'exp-cascada',
      'dep-1',
      '2026-02-14'
    )?.code,
    'NT-H3GEB9'
  );
  assert.equal(
    findExistingSelfReservationInDeparture(
      reservations,
      { id: 'user-other', email: 'XPLORASINFRONTERAS@gmail.com', documentId: '9999999999' },
      'exp-cascada',
      'dep-1',
      '2026-02-14'
    )?.code,
    'NT-H3GEB9'
  );

  // Duplicate doc with prefix blocked
  assert.equal(
    findDuplicateTravelerDocumentsInDeparture(
      [{ documentId: '1085306760', fullName: 'Luis Guerrero' }],
      reservations,
      'exp-cascada',
      'dep-1',
      '2026-02-14'
    ).length,
    1
  );

  // Duplicate adult email blocked; minor with guardian email allowed; unique companion allowed
  assert.equal(
    findDuplicateTravelerEmailsInDeparture(
      [
        { email: 'xplorasinfronteras@gmail.com', isMinor: false },
        { email: 'xplorasinfronteras@gmail.com', isMinor: true },
        { email: 'amigo@correo.co', isMinor: false },
      ],
      reservations,
      'exp-cascada',
      'dep-1',
      '2026-02-14'
    ).length,
    1
  );
});

import {
  containsForbiddenBrandPhrase,
  findForbiddenBrandPhraseInPayload,
  stripForbiddenBrandPhrase,
} from './tribuLogic';

test('forbidden brand phrase helpers detect and strip Nariño Travels variants while ignoring passwords and data URLs', () => {
  assert.equal(containsForbiddenBrandPhrase('Viaja con Nariño Travels hoy'), true);
  assert.equal(containsForbiddenBrandPhrase('narino_travels'), true);
  assert.equal(containsForbiddenBrandPhrase('Nariño Tribu'), false);
  assert.equal(stripForbiddenBrandPhrase('Hola Nariño Travels!'), 'Hola !');
  assert.ok(findForbiddenBrandPhraseInPayload({ nested: [{ title: 'nariño travels' }] }));
  assert.equal(findForbiddenBrandPhraseInPayload({ password: 'nariño travels' }), null);
  assert.equal(findForbiddenBrandPhraseInPayload({ img: 'data:image/png;base64,nariño travels' }), null);
});

import {
  getEnabledPrivateGuideRoutes,
  getGuideMinPrivateRateCOP,
  normalizeDisabledPrivateRoutes,
} from './tribuLogic';

test('removable fixed private guide routes filter enabled routes and adjust minimum and pricing cleanly', () => {
  assert.deepEqual(
    normalizeDisabledPrivateRoutes(['volcan', 'invalid', 'volcan', 'cascadas']),
    ['volcan', 'cascadas']
  );

  const guideSomeRemoved = {
    privateRates: { volcan: 280000, paramo: 220000, nevado: 360000, cascadas: 150000 },
    disabledPrivateRoutes: normalizeDisabledPrivateRoutes(['volcan', 'cascadas']),
    customSpecialtyRates: [{ id: 'spec-bilingue', label: 'Bilingüe', dailyRateCOP: 40000 }],
  };
  assert.deepEqual(
    getEnabledPrivateGuideRoutes(guideSomeRemoved).map((r) => r.id),
    ['paramo', 'nevado']
  );
  assert.equal(getGuideMinPrivateRateCOP(guideSomeRemoved), 220000);

  const pricingFallback = calculatePrivateGuidePricing({
    guide: guideSomeRemoved,
    routeType: 'volcan',
    days: 2,
    selectedAddonIds: ['spec-bilingue'],
  });
  assert.equal(pricingFallback.dailyRateCOP, 220000);
  assert.equal(pricingFallback.totalCOP, (220000 + 40000) * 2);

  const guideAllRemoved = {
    ...guideSomeRemoved,
    disabledPrivateRoutes: normalizeDisabledPrivateRoutes(['volcan', 'paramo', 'nevado', 'cascadas']),
  };
  assert.equal(getEnabledPrivateGuideRoutes(guideAllRemoved).length, 0);
  assert.equal(getGuideMinPrivateRateCOP(guideAllRemoved), 40000);
  const pricingAllRemoved = calculatePrivateGuidePricing({
    guide: guideAllRemoved,
    routeType: 'volcan',
    days: 1,
    selectedAddonIds: ['spec-bilingue'],
  });
  assert.equal(pricingAllRemoved.dailyRateCOP, 0);
  assert.equal(pricingAllRemoved.totalCOP, 40000);
});

test('3-day-before noon cutoff hides closed events from regular users while keeping them visible to assigned staff roles', () => {
  const base = SEED_EXPEDITIONS[0];
  // Sunday 2027-01-17 -> closes Wednesday 2027-01-13 at 12:00:00 COT (17:00:00 UTC)
  const expectedCutoffMs = Date.UTC(2027, 0, 13, 17, 0, 0, 0);
  assert.equal(getDepartureRegistrationCutoffMs('2027-01-17'), expectedCutoffMs);
  assert.match(formatDepartureRegistrationCutoff('2027-01-17'), /12:00 m\./);

  const oneSecondBefore = expectedCutoffMs - 1000;
  const exactCutoff = expectedCutoffMs;
  const thursdayMorning = Date.UTC(2027, 0, 14, 15, 0, 0, 0);

  assert.equal(isDepartureRegistrationClosed('2027-01-17', oneSecondBefore, '2027-01-13'), false);
  assert.equal(isDepartureRegistrationClosed('2027-01-17', exactCutoff, '2027-01-13'), true);
  assert.equal(isDepartureRegistrationClosed('2027-01-17', thursdayMorning, '2027-01-14'), true);

  const sundayExp = {
    ...base,
    id: 'exp-sunday-only',
    title: 'Volcán Galeras',
    dateISO: '2027-01-17',
    dateLabel: '17 Ene 2027',
    totalSpots: 20,
    availableSpots: 7,
    departures: [
      { id: 'd-sun', dateISO: '2027-01-17', dateLabel: '17 Ene 2027', totalSpots: 20, availableSpots: 7 },
    ],
  };

  const multiExp = {
    ...base,
    id: 'exp-multi',
    title: 'Laguna Verde',
    dateISO: '2027-01-17',
    dateLabel: '17 Ene 2027',
    totalSpots: 15,
    availableSpots: 4,
    departures: [
      { id: 'd-sun-1', dateISO: '2027-01-17', dateLabel: '17 Ene 2027', totalSpots: 15, availableSpots: 4 },
      { id: 'd-sun-2', dateISO: '2027-01-31', dateLabel: '31 Ene 2027', totalSpots: 15, availableSpots: 15 },
    ],
  };

  // Before Wednesday noon: regular users see both events on Jan 17
  const publicBefore = getPublicSalesExpeditions([sundayExp, multiExp], '2027-01-13', {
    nowMs: oneSecondBefore,
  });
  assert.deepEqual(
    publicBefore.map((e) => `${e.id}:${e.dateISO}`),
    ['exp-multi:2027-01-17', 'exp-sunday-only:2027-01-17']
  );

  // At Wednesday noon: sunday-only is hidden; multi shifts automatically to Jan 31
  const publicAfter = getPublicSalesExpeditions([sundayExp, multiExp], '2027-01-13', {
    nowMs: exactCutoff,
  });
  assert.deepEqual(
    publicAfter.map((e) => `${e.id}:${e.dateISO}:${e.availableSpots}`),
    ['exp-multi:2027-01-31:15']
  );

  // Staff with any assigned role STILL see closed events with remaining spots
  const staffAfter = getPublicSalesExpeditions([sundayExp, multiExp], '2027-01-13', {
    nowMs: exactCutoff,
    includeClosedForStaff: true,
  });
  assert.deepEqual(
    staffAfter.map((e) => `${e.id}:${e.dateISO}:${e.availableSpots}`),
    ['exp-multi:2027-01-17:4', 'exp-sunday-only:2027-01-17:7']
  );

  assert.equal(hasAssignedStaffRole(null), false);
  assert.equal(hasAssignedStaffRole({ role: 'member' }), false);
  assert.equal(hasAssignedStaffRole({ role: 'admin', adminRole: 'principal' }), true);
  assert.equal(hasAssignedStaffRole({ role: 'admin', adminRole: 'sub_principal' }), true);
  assert.equal(hasAssignedStaffRole({ role: 'admin', adminRole: 'guia' }), true);
  assert.equal(hasAssignedStaffRole({ role: 'member', adminRole: 'editor' }), true);
});



