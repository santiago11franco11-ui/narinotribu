import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsRulerSeries,
  buildEventComparison,
  formatDurationSpanish,
  rankMostTimeSpent,
  rankMostViewedPosts,
} from './analyticsLogic';
import { SEED_EXPEDITIONS } from '../data/seedData';
import type { AnalyticsDailyBucket, CommunityPost, Order, Reservation } from '../types/tribu';

const TEST_POSTS: CommunityPost[] = [
  {
    id: 'post-test-1',
    slug: 'post-test-1',
    title: 'Crónica de prueba 1',
    category: 'Crónica',
    author: 'Nariño Tribu',
    dateLabel: '04 Dic 2026',
    readTime: '3 min',
    excerpt: 'Resumen de prueba 1',
    body: ['Contenido de prueba 1'],
    comments: [],
  },
  {
    id: 'post-test-2',
    slug: 'post-test-2',
    title: 'Crónica de prueba 2',
    category: 'Crónica',
    author: 'Nariño Tribu',
    dateLabel: '15 Nov 2026',
    readTime: '2 min',
    excerpt: 'Resumen de prueba 2',
    body: ['Contenido de prueba 2'],
    comments: [],
  },
];

const SAMPLE_BUCKETS: AnalyticsDailyBucket[] = [
  {
    dateISO: '2026-12-01',
    entityType: 'page',
    entityId: '/',
    entityTitle: 'Inicio',
    visits: 14,
    totalDurationSec: 420,
    durationSamples: 14,
  },
  {
    dateISO: '2026-12-03',
    entityType: 'expedition',
    entityId: SEED_EXPEDITIONS[0].id,
    entityTitle: SEED_EXPEDITIONS[0].title,
    visits: 10,
    totalDurationSec: 900,
    durationSamples: 10,
  },
  {
    dateISO: '2026-12-04',
    entityType: 'expedition',
    entityId: SEED_EXPEDITIONS[1].id,
    entityTitle: SEED_EXPEDITIONS[1].title,
    visits: 4,
    totalDurationSec: 180,
    durationSamples: 4,
  },
  {
    dateISO: '2026-12-04',
    entityType: 'post',
    entityId: TEST_POSTS[0].id,
    entityTitle: TEST_POSTS[0].title,
    visits: 22,
    totalDurationSec: 1320,
    durationSamples: 22,
  },
  {
    dateISO: '2026-11-15',
    entityType: 'post',
    entityId: TEST_POSTS[1].id,
    entityTitle: TEST_POSTS[1].title,
    visits: 5,
    totalDurationSec: 200,
    durationSamples: 5,
  },
  {
    dateISO: '2025-08-10',
    entityType: 'page',
    entityId: '/expediciones',
    entityTitle: 'Expediciones',
    visits: 30,
    totalDurationSec: 1200,
    durationSamples: 30,
  },
];

const SAMPLE_RESERVATIONS: Reservation[] = [
  {
    id: 'r1',
    userId: 'u1',
    code: 'NT-1',
    expeditionId: SEED_EXPEDITIONS[0].id,
    expeditionTitle: SEED_EXPEDITIONS[0].title,
    dateLabel: '26 Dic 2026',
    meetingPoint: 'Pasto',
    fullName: 'Ana',
    email: 'ana@tribu.co',
    documentId: '123',
    emergencyPhone: '3001112233',
    spots: 2,
    totalCOP: 390000,
    createdAt: '2026-12-03T15:00:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
  },
  {
    id: 'r2',
    userId: 'u2',
    code: 'NT-2',
    expeditionId: SEED_EXPEDITIONS[1].id,
    expeditionTitle: SEED_EXPEDITIONS[1].title,
    dateLabel: '19 Dic 2026',
    meetingPoint: 'Pasto',
    fullName: 'Luis',
    email: 'luis@tribu.co',
    documentId: '456',
    emergencyPhone: '3002223344',
    spots: 1,
    totalCOP: 165000,
    createdAt: '2026-12-04T12:00:00.000Z',
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
  },
  {
    id: 'r3-cancelled',
    userId: 'u3',
    code: 'NT-3',
    expeditionId: SEED_EXPEDITIONS[0].id,
    expeditionTitle: SEED_EXPEDITIONS[0].title,
    dateLabel: '26 Dic 2026',
    meetingPoint: 'Pasto',
    fullName: 'Pedro',
    email: 'pedro@tribu.co',
    documentId: '789',
    emergencyPhone: '3003334455',
    spots: 1,
    totalCOP: 195000,
    createdAt: '2026-12-04T13:00:00.000Z',
    status: 'Cancelada',
    paymentStatus: 'Pendiente',
  },
];

const SAMPLE_ORDERS: Order[] = [
  {
    id: 'ord-1',
    orderNumber: 'ORD-1',
    userId: 'u1',
    customerName: 'Ana',
    email: 'ana@tribu.co',
    phone: '300',
    city: 'Pasto',
    address: 'Calle 1',
    paymentMethod: 'Transferencia bancaria',
    items: [],
    subtotalCOP: 90000,
    shippingCOP: 15000,
    totalCOP: 105000,
    createdAt: '2026-12-04T14:00:00.000Z',
    status: 'Pagado',
    paymentStatus: 'Verificado',
  },
];

test('formatDurationSpanish formats seconds, minutes, and hours clearly', () => {
  assert.equal(formatDurationSpanish(42), '42s');
  assert.equal(formatDurationSpanish(125), '2m 5s');
  assert.equal(formatDurationSpanish(3660), '1h 1m');
});

test('buildAnalyticsRulerSeries aggregates Semana, Mes, Meses, Año, and Años accurately', () => {
  const week = buildAnalyticsRulerSeries({
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    orders: SAMPLE_ORDERS,
    granularity: 'week',
    year: 2026,
    month: 11,
    weekAnchorISO: '2026-12-04',
    todayISO: '2026-12-04',
  });
  assert.equal(week.points.length, 7);
  assert.equal(week.totals.visits, 50); // 14 + 10 + 4 + 22
  assert.equal(week.totals.eventPurchases, 2); // excludes cancelled
  assert.equal(week.totals.eventSpots, 3);
  assert.equal(week.totals.storePurchases, 1);

  const month = buildAnalyticsRulerSeries({
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    orders: SAMPLE_ORDERS,
    granularity: 'month',
    year: 2026,
    month: 11,
    todayISO: '2026-12-04',
  });
  assert.equal(month.points.length, 31);
  assert.equal(month.totals.visits, 50);

  const months = buildAnalyticsRulerSeries({
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    orders: SAMPLE_ORDERS,
    granularity: 'months',
    year: 2026,
    month: 11,
    monthsSpan: 12,
    todayISO: '2026-12-04',
  });
  assert.equal(months.points.length, 12);
  assert.equal(months.totals.visits, 55); // includes Nov 15 (5)

  const year = buildAnalyticsRulerSeries({
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    orders: SAMPLE_ORDERS,
    granularity: 'year',
    year: 2026,
    month: 11,
    todayISO: '2026-12-04',
  });
  assert.equal(year.points.length, 4);
  assert.equal(year.points[3].visits, 55); // Q4

  const years = buildAnalyticsRulerSeries({
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    orders: SAMPLE_ORDERS,
    granularity: 'years',
    year: 2026,
    month: 11,
    todayISO: '2026-12-04',
  });
  assert.ok(years.points.some((p) => p.key === '2025' && p.visits === 30));
  assert.ok(years.points.some((p) => p.key === '2026' && p.visits === 55));
});

test('rankMostViewedPosts and rankMostTimeSpent identify top post and top dwell-time entity', () => {
  const topPosts = rankMostViewedPosts(SAMPLE_BUCKETS, TEST_POSTS, '2026-01-01', '2026-12-31');
  assert.equal(topPosts[0].postId, TEST_POSTS[0].id);
  assert.equal(topPosts[0].views, 22);
  assert.equal(topPosts[0].avgDurationSec, 60);

  const topDwell = rankMostTimeSpent(SAMPLE_BUCKETS, '2026-01-01', '2026-12-31', 'all');
  assert.equal(topDwell[0].entityId, TEST_POSTS[0].id);
  assert.equal(topDwell[0].totalDurationSec, 1320);

  const topExpeditionDwell = rankMostTimeSpent(SAMPLE_BUCKETS, '2026-01-01', '2026-12-31', 'expedition');
  assert.equal(topExpeditionDwell[0].entityId, SEED_EXPEDITIONS[0].id);
  assert.equal(topExpeditionDwell[0].totalDurationSec, 900);
});

test('buildEventComparison compares visits, dwell time, bookings, revenue, and conversion side by side', () => {
  const rows = buildEventComparison({
    expeditionIds: [SEED_EXPEDITIONS[0].id, SEED_EXPEDITIONS[1].id],
    expeditions: SEED_EXPEDITIONS,
    buckets: SAMPLE_BUCKETS,
    reservations: SAMPLE_RESERVATIONS,
    rangeStartISO: '2026-01-01',
    rangeEndISO: '2026-12-31',
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].visits, 10);
  assert.equal(rows[0].activeReservations, 1);
  assert.equal(rows[0].cancelledReservations, 1);
  assert.equal(rows[0].spotsSold, 2);
  assert.equal(rows[0].verifiedRevenueCOP, 390000);
  assert.equal(rows[0].conversionRatePct, 10);

  assert.equal(rows[1].visits, 4);
  assert.equal(rows[1].activeReservations, 1);
  assert.equal(rows[1].pendingRevenueCOP, 165000);
  assert.equal(rows[1].conversionRatePct, 25);
});
