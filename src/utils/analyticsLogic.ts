import type {
  AnalyticsDailyBucket,
  AnalyticsEntityType,
  AnalyticsGranularity,
  CommunityPost,
  Expedition,
  Order,
  Reservation,
} from '../types/tribu';
import { getExpeditionDepartures, getTodayISO } from './tribuLogic';

export const SPANISH_MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

export const SPANISH_FULL_MONTH_LABELS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

const SPANISH_WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function extractDateISO(isoOrTimestamp?: string | null): string | null {
  const raw = String(isoOrTimestamp || '').trim();
  if (!raw) return null;
  const prefix = raw.slice(0, 10);
  if (ISO_DATE_RE.test(prefix)) return prefix;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDurationSpanish(totalSeconds: number): string {
  const clean = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (clean < 60) return `${clean}s`;
  const hours = Math.floor(clean / 3600);
  const mins = Math.floor((clean % 3600) / 60);
  const secs = clean % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function addDaysISO(baseISO: string, deltaDays: number): string {
  const clean = ISO_DATE_RE.test(baseISO) ? baseISO : getTodayISO();
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getDaysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function getAvailableAnalyticsYears(
  buckets: ReadonlyArray<AnalyticsDailyBucket>,
  reservations: ReadonlyArray<Reservation>,
  orders: ReadonlyArray<Order>,
  todayISO: string = getTodayISO()
): number[] {
  const currentYear = Number(todayISO.slice(0, 4)) || new Date().getFullYear();
  const years = new Set<number>([currentYear]);

  for (const b of buckets) {
    const y = Number(String(b.dateISO || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const r of reservations) {
    const iso = extractDateISO(r.createdAt);
    const y = iso ? Number(iso.slice(0, 4)) : 0;
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const o of orders) {
    const iso = extractDateISO(o.createdAt);
    const y = iso ? Number(iso.slice(0, 4)) : 0;
    if (y >= 2020 && y <= 2100) years.add(y);
  }

  return Array.from(years).sort((a, b) => a - b);
}

export interface AnalyticsRulerPoint {
  key: string;
  label: string;
  fullLabel: string;
  startISO: string;
  endISO: string;
  visits: number;
  eventPurchases: number;
  eventSpots: number;
  eventRevenueCOP: number;
  storePurchases: number;
  storeRevenueCOP: number;
  totalDurationSec: number;
}

export interface AnalyticsRulerSummary {
  granularity: AnalyticsGranularity;
  periodLabel: string;
  rangeStartISO: string;
  rangeEndISO: string;
  points: AnalyticsRulerPoint[];
  totals: {
    visits: number;
    eventPurchases: number;
    eventSpots: number;
    eventRevenueCOP: number;
    storePurchases: number;
    storeRevenueCOP: number;
    totalDurationSec: number;
    avgDurationSec: number;
  };
}

export interface BuildRulerOptions {
  buckets: ReadonlyArray<AnalyticsDailyBucket>;
  reservations: ReadonlyArray<Reservation>;
  orders: ReadonlyArray<Order>;
  granularity: AnalyticsGranularity;
  year: number;
  month: number; // 0..11
  monthsSpan?: 3 | 6 | 12;
  weekAnchorISO?: string;
  todayISO?: string;
}

export function buildAnalyticsRulerSeries(opts: BuildRulerOptions): AnalyticsRulerSummary {
  const todayISO = opts.todayISO || getTodayISO();
  const year = Math.max(2020, Math.min(2100, Math.floor(opts.year || Number(todayISO.slice(0, 4)))));
  const month = Math.max(0, Math.min(11, Math.floor(opts.month ?? Number(todayISO.slice(5, 7)) - 1)));
  const monthsSpan = opts.monthsSpan || 12;

  const points: AnalyticsRulerPoint[] = [];
  let periodLabel = '';
  let rangeStartISO = todayISO;
  let rangeEndISO = todayISO;

  if (opts.granularity === 'week') {
    const anchor = ISO_DATE_RE.test(String(opts.weekAnchorISO || ''))
      ? String(opts.weekAnchorISO)
      : todayISO;
    // 7-day window ending at anchor
    rangeStartISO = addDaysISO(anchor, -6);
    rangeEndISO = anchor;
    periodLabel = `Semana (${rangeStartISO} a ${rangeEndISO})`;
    for (let i = 0; i < 7; i++) {
      const iso = addDaysISO(rangeStartISO, i);
      const [y, m, d] = iso.split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      points.push({
        key: iso,
        label: `${SPANISH_WEEKDAY_SHORT[dow]} ${String(d).padStart(2, '0')}`,
        fullLabel: `${SPANISH_WEEKDAY_SHORT[dow]} ${String(d).padStart(2, '0')} ${SPANISH_MONTH_LABELS[m - 1]} ${y}`,
        startISO: iso,
        endISO: iso,
        visits: 0,
        eventPurchases: 0,
        eventSpots: 0,
        eventRevenueCOP: 0,
        storePurchases: 0,
        storeRevenueCOP: 0,
        totalDurationSec: 0,
      });
    }
  } else if (opts.granularity === 'month') {
    const days = getDaysInMonth(year, month);
    const mStr = String(month + 1).padStart(2, '0');
    rangeStartISO = `${year}-${mStr}-01`;
    rangeEndISO = `${year}-${mStr}-${String(days).padStart(2, '0')}`;
    periodLabel = `${SPANISH_FULL_MONTH_LABELS[month]} ${year}`;
    for (let d = 1; d <= days; d++) {
      const iso = `${year}-${mStr}-${String(d).padStart(2, '0')}`;
      points.push({
        key: iso,
        label: String(d).padStart(2, '0'),
        fullLabel: `${String(d).padStart(2, '0')} ${SPANISH_MONTH_LABELS[month]} ${year}`,
        startISO: iso,
        endISO: iso,
        visits: 0,
        eventPurchases: 0,
        eventSpots: 0,
        eventRevenueCOP: 0,
        storePurchases: 0,
        storeRevenueCOP: 0,
        totalDurationSec: 0,
      });
    }
  } else if (opts.granularity === 'months') {
    const endMonth = monthsSpan === 12 ? 11 : month;
    const startIdx = monthsSpan === 12 ? 0 : Math.max(0, endMonth - (monthsSpan - 1));
    const endIdx = monthsSpan === 12 ? 11 : endMonth;
    const startMonthStr = String(startIdx + 1).padStart(2, '0');
    const endMonthStr = String(endIdx + 1).padStart(2, '0');
    const endDays = getDaysInMonth(year, endIdx);
    rangeStartISO = `${year}-${startMonthStr}-01`;
    rangeEndISO = `${year}-${endMonthStr}-${String(endDays).padStart(2, '0')}`;
    periodLabel =
      monthsSpan === 12
        ? `Meses de ${year} (Ene – Dic)`
        : `${SPANISH_MONTH_LABELS[startIdx]} – ${SPANISH_MONTH_LABELS[endIdx]} ${year}`;

    for (let m = startIdx; m <= endIdx; m++) {
      const mStr = String(m + 1).padStart(2, '0');
      const dCount = getDaysInMonth(year, m);
      points.push({
        key: `${year}-${mStr}`,
        label: SPANISH_MONTH_LABELS[m],
        fullLabel: `${SPANISH_FULL_MONTH_LABELS[m]} ${year}`,
        startISO: `${year}-${mStr}-01`,
        endISO: `${year}-${mStr}-${String(dCount).padStart(2, '0')}`,
        visits: 0,
        eventPurchases: 0,
        eventSpots: 0,
        eventRevenueCOP: 0,
        storePurchases: 0,
        storeRevenueCOP: 0,
        totalDurationSec: 0,
      });
    }
  } else if (opts.granularity === 'year') {
    rangeStartISO = `${year}-01-01`;
    rangeEndISO = `${year}-12-31`;
    periodLabel = `Año ${year} (Trimestres T1 – T4)`;
    const quarters = [
      { key: `${year}-Q1`, label: 'T1 (Ene–Mar)', fullLabel: `Trimestre 1 · Ene–Mar ${year}`, startISO: `${year}-01-01`, endISO: `${year}-03-31` },
      { key: `${year}-Q2`, label: 'T2 (Abr–Jun)', fullLabel: `Trimestre 2 · Abr–Jun ${year}`, startISO: `${year}-04-01`, endISO: `${year}-06-30` },
      { key: `${year}-Q3`, label: 'T3 (Jul–Sep)', fullLabel: `Trimestre 3 · Jul–Sep ${year}`, startISO: `${year}-07-01`, endISO: `${year}-09-30` },
      { key: `${year}-Q4`, label: 'T4 (Oct–Dic)', fullLabel: `Trimestre 4 · Oct–Dic ${year}`, startISO: `${year}-10-01`, endISO: `${year}-12-31` },
    ];
    for (const q of quarters) {
      points.push({
        ...q,
        visits: 0,
        eventPurchases: 0,
        eventSpots: 0,
        eventRevenueCOP: 0,
        storePurchases: 0,
        storeRevenueCOP: 0,
        totalDurationSec: 0,
      });
    }
  } else {
    // 'years' multi-year view
    const available = getAvailableAnalyticsYears(opts.buckets, opts.reservations, opts.orders, todayISO);
    const minY = Math.min(available[0] ?? year, year - 2);
    const maxY = Math.max(available[available.length - 1] ?? year, year);
    rangeStartISO = `${minY}-01-01`;
    rangeEndISO = `${maxY}-12-31`;
    periodLabel = `Comparativa de años (${minY} – ${maxY})`;
    for (let y = minY; y <= maxY; y++) {
      points.push({
        key: String(y),
        label: String(y),
        fullLabel: `Año ${y}`,
        startISO: `${y}-01-01`,
        endISO: `${y}-12-31`,
        visits: 0,
        eventPurchases: 0,
        eventSpots: 0,
        eventRevenueCOP: 0,
        storePurchases: 0,
        storeRevenueCOP: 0,
        totalDurationSec: 0,
      });
    }
  }

  // Helper to locate matching point by dateISO
  const findPoint = (iso: string | null): AnalyticsRulerPoint | undefined => {
    if (!iso || iso < rangeStartISO || iso > rangeEndISO) return undefined;
    return points.find((p) => iso >= p.startISO && iso <= p.endISO);
  };

  let totalDurationSamples = 0;

  // Aggregate visits & dwell time from daily buckets
  // Count 'page' visits for top-level site visits (so opening a modal on a page doesn't double-count page visits),
  // OR if a bucket has no 'page' entries on a day, still accumulate duration across all buckets accurately.
  for (const b of opts.buckets) {
    const pt = findPoint(b.dateISO);
    if (!pt) continue;
    pt.visits += Math.max(0, Number(b.visits) || 0);
    pt.totalDurationSec += Math.max(0, Number(b.totalDurationSec) || 0);
    totalDurationSamples += Math.max(0, Number(b.durationSamples) || 0);
  }

  // Aggregate event purchases (non-cancelled reservations)
  for (const r of opts.reservations) {
    if (r.status === 'Cancelada') continue;
    const iso = extractDateISO(r.createdAt);
    const pt = findPoint(iso);
    if (!pt) continue;
    pt.eventPurchases += 1;
    pt.eventSpots += Math.max(1, Number(r.spots) || 1);
    pt.eventRevenueCOP += Math.max(0, Number(r.totalCOP) || 0);
  }

  // Aggregate store orders (non-cancelled)
  for (const o of opts.orders) {
    if (o.status === 'Cancelado') continue;
    const iso = extractDateISO(o.createdAt);
    const pt = findPoint(iso);
    if (!pt) continue;
    pt.storePurchases += 1;
    pt.storeRevenueCOP += Math.max(0, Number(o.totalCOP) || 0);
  }

  const totals = points.reduce(
    (acc, p) => {
      acc.visits += p.visits;
      acc.eventPurchases += p.eventPurchases;
      acc.eventSpots += p.eventSpots;
      acc.eventRevenueCOP += p.eventRevenueCOP;
      acc.storePurchases += p.storePurchases;
      acc.storeRevenueCOP += p.storeRevenueCOP;
      acc.totalDurationSec += p.totalDurationSec;
      return acc;
    },
    {
      visits: 0,
      eventPurchases: 0,
      eventSpots: 0,
      eventRevenueCOP: 0,
      storePurchases: 0,
      storeRevenueCOP: 0,
      totalDurationSec: 0,
      avgDurationSec: 0,
    }
  );

  const denom = totalDurationSamples > 0 ? totalDurationSamples : totals.visits;
  totals.avgDurationSec = denom > 0 ? Math.round(totals.totalDurationSec / denom) : 0;

  return {
    granularity: opts.granularity,
    periodLabel,
    rangeStartISO,
    rangeEndISO,
    points,
    totals,
  };
}

export interface PostViewRankingRow {
  postId: string;
  title: string;
  category: string;
  author: string;
  views: number;
  totalDurationSec: number;
  avgDurationSec: number;
  commentsCount: number;
}

export function rankMostViewedPosts(
  buckets: ReadonlyArray<AnalyticsDailyBucket>,
  posts: ReadonlyArray<CommunityPost>,
  rangeStartISO: string,
  rangeEndISO: string
): PostViewRankingRow[] {
  const stats = new Map<string, { views: number; durationSec: number; samples: number; title: string }>();

  for (const b of buckets) {
    if (b.entityType !== 'post') continue;
    if (b.dateISO < rangeStartISO || b.dateISO > rangeEndISO) continue;
    const cur = stats.get(b.entityId) || { views: 0, durationSec: 0, samples: 0, title: b.entityTitle };
    cur.views += Math.max(0, Number(b.visits) || 0);
    cur.durationSec += Math.max(0, Number(b.totalDurationSec) || 0);
    cur.samples += Math.max(0, Number(b.durationSamples) || 0);
    if (b.entityTitle) cur.title = b.entityTitle;
    stats.set(b.entityId, cur);
  }

  const rows: PostViewRankingRow[] = posts.map((p) => {
    const s = stats.get(p.id);
    const views = s?.views || 0;
    const totalDurationSec = s?.durationSec || 0;
    const denom = (s?.samples || 0) > 0 ? s!.samples : views;
    return {
      postId: p.id,
      title: p.title,
      category: p.category,
      author: p.author,
      views,
      totalDurationSec,
      avgDurationSec: denom > 0 ? Math.round(totalDurationSec / denom) : 0,
      commentsCount: Array.isArray(p.comments) ? p.comments.length : 0,
    };
  });

  // Include deleted/archived posts if they still have tracked views in range
  const knownIds = new Set(posts.map((p) => p.id));
  for (const [postId, s] of stats) {
    if (knownIds.has(postId)) continue;
    const denom = s.samples > 0 ? s.samples : s.views;
    rows.push({
      postId,
      title: s.title || 'Publicación archivada',
      category: 'Comunidad',
      author: 'Comunidad',
      views: s.views,
      totalDurationSec: s.durationSec,
      avgDurationSec: denom > 0 ? Math.round(s.durationSec / denom) : 0,
      commentsCount: 0,
    });
  }

  return rows.sort((a, b) => {
    if (b.views !== a.views) return b.views - a.views;
    if (b.totalDurationSec !== a.totalDurationSec) return b.totalDurationSec - a.totalDurationSec;
    return b.commentsCount - a.commentsCount;
  });
}

export interface DwellTimeRankingRow {
  entityType: AnalyticsEntityType;
  entityId: string;
  title: string;
  visits: number;
  totalDurationSec: number;
  avgDurationSec: number;
}

export function rankMostTimeSpent(
  buckets: ReadonlyArray<AnalyticsDailyBucket>,
  rangeStartISO: string,
  rangeEndISO: string,
  filterType: 'all' | AnalyticsEntityType = 'all'
): DwellTimeRankingRow[] {
  const agg = new Map<
    string,
    { entityType: AnalyticsEntityType; entityId: string; title: string; visits: number; totalDurationSec: number; samples: number }
  >();

  for (const b of buckets) {
    if (b.dateISO < rangeStartISO || b.dateISO > rangeEndISO) continue;
    if (filterType !== 'all' && b.entityType !== filterType) continue;
    const key = `${b.entityType}:${b.entityId}`;
    const cur = agg.get(key) || {
      entityType: b.entityType,
      entityId: b.entityId,
      title: b.entityTitle || b.entityId,
      visits: 0,
      totalDurationSec: 0,
      samples: 0,
    };
    cur.visits += Math.max(0, Number(b.visits) || 0);
    cur.totalDurationSec += Math.max(0, Number(b.totalDurationSec) || 0);
    cur.samples += Math.max(0, Number(b.durationSamples) || 0);
    if (b.entityTitle) cur.title = b.entityTitle;
    agg.set(key, cur);
  }

  return Array.from(agg.values())
    .map((item) => {
      const denom = item.samples > 0 ? item.samples : item.visits;
      return {
        entityType: item.entityType,
        entityId: item.entityId,
        title: item.title,
        visits: item.visits,
        totalDurationSec: item.totalDurationSec,
        avgDurationSec: denom > 0 ? Math.round(item.totalDurationSec / denom) : 0,
      };
    })
    .sort((a, b) => {
      if (b.totalDurationSec !== a.totalDurationSec) return b.totalDurationSec - a.totalDurationSec;
      return b.visits - a.visits;
    });
}

export interface EventComparisonRow {
  expeditionId: string;
  title: string;
  ecosystem: string;
  priceCOP: number;
  visits: number;
  totalDurationSec: number;
  avgDurationSec: number;
  activeReservations: number;
  cancelledReservations: number;
  spotsSold: number;
  totalCapacity: number;
  occupancyPct: number;
  verifiedRevenueCOP: number;
  pendingRevenueCOP: number;
  totalRevenueCOP: number;
  conversionRatePct: number;
}

export function buildEventComparison(params: {
  expeditionIds: ReadonlyArray<string>;
  expeditions: ReadonlyArray<Expedition>;
  buckets: ReadonlyArray<AnalyticsDailyBucket>;
  reservations: ReadonlyArray<Reservation>;
  rangeStartISO: string;
  rangeEndISO: string;
}): EventComparisonRow[] {
  const uniqueIds = Array.from(new Set(params.expeditionIds));
  const selected = uniqueIds
    .map((id) => params.expeditions.find((e) => e.id === id))
    .filter((e): e is Expedition => Boolean(e));

  return selected.map((exp) => {
    let visits = 0;
    let totalDurationSec = 0;
    let samples = 0;

    for (const b of params.buckets) {
      if (b.entityType !== 'expedition' || b.entityId !== exp.id) continue;
      if (b.dateISO < params.rangeStartISO || b.dateISO > params.rangeEndISO) continue;
      visits += Math.max(0, Number(b.visits) || 0);
      totalDurationSec += Math.max(0, Number(b.totalDurationSec) || 0);
      samples += Math.max(0, Number(b.durationSamples) || 0);
    }

    let activeReservations = 0;
    let cancelledReservations = 0;
    let spotsSold = 0;
    let verifiedRevenueCOP = 0;
    let pendingRevenueCOP = 0;

    for (const r of params.reservations) {
      if (r.expeditionId !== exp.id) continue;
      const iso = extractDateISO(r.createdAt);
      if (!iso || iso < params.rangeStartISO || iso > params.rangeEndISO) continue;
      if (r.status === 'Cancelada') {
        cancelledReservations += 1;
        continue;
      }
      activeReservations += 1;
      spotsSold += Math.max(1, Number(r.spots) || 1);
      const amt = Math.max(0, Number(r.totalCOP) || 0);
      if (r.paymentStatus === 'Verificado' || r.status === 'Pagada') {
        verifiedRevenueCOP += amt;
      } else {
        pendingRevenueCOP += amt;
      }
    }

    const departures = getExpeditionDepartures(exp);
    const totalCapacity = departures.reduce((acc, d) => acc + Math.max(1, d.totalSpots), 0);
    const occupancyPct =
      totalCapacity > 0 ? Math.min(100, Math.round((spotsSold / totalCapacity) * 100)) : 0;
    const denom = samples > 0 ? samples : visits;
    const avgDurationSec = denom > 0 ? Math.round(totalDurationSec / denom) : 0;
    const conversionRatePct =
      visits > 0 ? Math.min(100, Math.round((activeReservations / visits) * 1000) / 10) : 0;

    return {
      expeditionId: exp.id,
      title: exp.title,
      ecosystem: exp.ecosystem,
      priceCOP: exp.priceCOP,
      visits,
      totalDurationSec,
      avgDurationSec,
      activeReservations,
      cancelledReservations,
      spotsSold,
      totalCapacity,
      occupancyPct,
      verifiedRevenueCOP,
      pendingRevenueCOP,
      totalRevenueCOP: verifiedRevenueCOP + pendingRevenueCOP,
      conversionRatePct,
    };
  });
}
