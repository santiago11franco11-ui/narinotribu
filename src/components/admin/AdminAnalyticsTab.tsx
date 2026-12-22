import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Eye,
  GitCompare,
  RefreshCw,
} from 'lucide-react';
import { tribuApi } from '../../utils/api';
import {
  addDaysISO,
  buildAnalyticsRulerSeries,
  buildEventComparison,
  formatDurationSpanish,
  getAvailableAnalyticsYears,
  rankMostTimeSpent,
  rankMostViewedPosts,
  SPANISH_FULL_MONTH_LABELS,
} from '../../utils/analyticsLogic';
import { formatCOP, getTodayISO } from '../../utils/tribuLogic';
import type {
  AnalyticsDailyBucket,
  AnalyticsEntityType,
  AnalyticsGranularity,
  CommunityPost,
  Expedition,
  Order,
  Reservation,
} from '../../types/tribu';

interface AdminAnalyticsTabProps {
  initialBuckets: AnalyticsDailyBucket[];
  reservations: Reservation[];
  orders: Order[];
  expeditions: Expedition[];
  posts: CommunityPost[];
  onBucketsUpdated?: (buckets: AnalyticsDailyBucket[]) => void;
}

const SCALE_OPTIONS: { id: AnalyticsGranularity; label: string }[] = [
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mes' },
  { id: 'months', label: 'Meses' },
  { id: 'year', label: 'Año' },
  { id: 'years', label: 'Años' },
];

const ENTITY_TYPE_LABELS: Record<AnalyticsEntityType, string> = {
  page: 'Sección',
  expedition: 'Evento',
  post: 'Publicación',
  product: 'Producto',
};

type CompareMetricKey = 'revenue' | 'visits' | 'bookings' | 'dwell' | 'conversion';

const COMPARE_METRIC_OPTIONS: { id: CompareMetricKey; label: string }[] = [
  { id: 'revenue', label: 'Ingresos' },
  { id: 'visits', label: 'Visitas' },
  { id: 'bookings', label: 'Compras / cupos' },
  { id: 'dwell', label: 'Tiempo promedio' },
  { id: 'conversion', label: 'Conversión %' },
];

const EVENT_COLORS = ['#D99B26', '#3E9E6E', '#60A5FA', '#E07A5F'];

export function AdminAnalyticsTab({
  initialBuckets,
  reservations,
  orders,
  expeditions,
  posts,
  onBucketsUpdated,
}: AdminAnalyticsTabProps) {
  const todayISO = useMemo(() => getTodayISO(), []);
  const currentYear = Number(todayISO.slice(0, 4)) || new Date().getFullYear();
  const currentMonth0 = Math.max(0, Math.min(11, (Number(todayISO.slice(5, 7)) || 1) - 1));

  const [buckets, setBuckets] = useState<AnalyticsDailyBucket[]>(initialBuckets);
  const [refreshing, setRefreshing] = useState(false);

  // Time-scale ruler controls
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('months');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth0);
  const [monthsSpan, setMonthsSpan] = useState<3 | 6 | 12>(12);
  const [weekAnchorISO, setWeekAnchorISO] = useState<string>(todayISO);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  // Ruler series visibility toggles
  const [showVisits, setShowVisits] = useState(true);
  const [showEvents, setShowEvents] = useState(true);
  const [showStore, setShowStore] = useState(true);

  // Dwell-time filter
  const [dwellFilter, setDwellFilter] = useState<'all' | AnalyticsEntityType>('all');

  // Event comparator state
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    expeditions.slice(0, Math.min(3, expeditions.length)).map((e) => e.id)
  );
  const [compareMetric, setCompareMetric] = useState<CompareMetricKey>('revenue');
  const [compareAllTime, setCompareAllTime] = useState(false);

  useEffect(() => {
    setBuckets(initialBuckets);
  }, [initialBuckets]);

  useEffect(() => {
    // Keep compareIds valid if expeditions list changes
    setCompareIds((prev) => {
      const valid = prev.filter((id) => expeditions.some((e) => e.id === id));
      if (valid.length >= 2 || expeditions.length <= 2) {
        return valid.length > 0
          ? valid
          : expeditions.slice(0, Math.min(3, expeditions.length)).map((e) => e.id);
      }
      const next = [...valid];
      for (const exp of expeditions) {
        if (!next.includes(exp.id)) next.push(exp.id);
        if (next.length >= Math.min(3, expeditions.length)) break;
      }
      return next;
    });
  }, [expeditions]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const data = await tribuApi.adminAnalytics();
      setBuckets(data.analyticsBuckets);
      onBucketsUpdated?.(data.analyticsBuckets);
    } catch {
      // Non-blocking refresh
    } finally {
      setRefreshing(false);
    }
  };

  // Auto-refresh on first mount so admin always sees latest live visits
  useEffect(() => {
    void handleRefresh();
  }, []);

  const availableYears = useMemo(
    () => getAvailableAnalyticsYears(buckets, reservations, orders, todayISO),
    [buckets, reservations, orders, todayISO]
  );

  const ruler = useMemo(
    () =>
      buildAnalyticsRulerSeries({
        buckets,
        reservations,
        orders,
        granularity,
        year: selectedYear,
        month: selectedMonth,
        monthsSpan,
        weekAnchorISO,
        todayISO,
      }),
    [buckets, reservations, orders, granularity, selectedYear, selectedMonth, monthsSpan, weekAnchorISO, todayISO]
  );

  // Keep active ruler scrubber index clamped to latest active slot or end of ruler
  useEffect(() => {
    if (ruler.points.length === 0) {
      setActiveIndex(0);
      return;
    }
    // Highlight the most recent slot that has activity, or the last slot containing today
    const todayIdx = ruler.points.findIndex((p) => todayISO >= p.startISO && todayISO <= p.endISO);
    if (todayIdx >= 0) {
      setActiveIndex(todayIdx);
      return;
    }
    const lastNonZero = [...ruler.points]
      .reverse()
      .findIndex((p) => p.visits > 0 || p.eventPurchases > 0 || p.storePurchases > 0);
    if (lastNonZero >= 0) {
      setActiveIndex(ruler.points.length - 1 - lastNonZero);
    } else {
      setActiveIndex(ruler.points.length - 1);
    }
  }, [granularity, selectedYear, selectedMonth, monthsSpan, weekAnchorISO, ruler.points.length]);

  const activePoint = ruler.points[Math.min(activeIndex, Math.max(0, ruler.points.length - 1))] || null;

  const maxVisits = useMemo(
    () => Math.max(1, ...ruler.points.map((p) => p.visits)),
    [ruler.points]
  );
  const maxPurchases = useMemo(
    () => Math.max(1, ...ruler.points.map((p) => Math.max(p.eventPurchases, p.storePurchases))),
    [ruler.points]
  );

  const postRankings = useMemo(
    () => rankMostViewedPosts(buckets, posts, ruler.rangeStartISO, ruler.rangeEndISO),
    [buckets, posts, ruler.rangeStartISO, ruler.rangeEndISO]
  );

  const dwellRankings = useMemo(
    () => rankMostTimeSpent(buckets, ruler.rangeStartISO, ruler.rangeEndISO, dwellFilter),
    [buckets, ruler.rangeStartISO, ruler.rangeEndISO, dwellFilter]
  );

  const compareRangeStart = compareAllTime ? '2020-01-01' : ruler.rangeStartISO;
  const compareRangeEnd = compareAllTime ? '2100-12-31' : ruler.rangeEndISO;

  const comparisonRows = useMemo(
    () =>
      buildEventComparison({
        expeditionIds: compareIds,
        expeditions,
        buckets,
        reservations,
        rangeStartISO: compareRangeStart,
        rangeEndISO: compareRangeEnd,
      }),
    [compareIds, expeditions, buckets, reservations, compareRangeStart, compareRangeEnd]
  );

  const toggleCompareEvent = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const getCompareValue = (row: (typeof comparisonRows)[number], metric: CompareMetricKey): number => {
    if (metric === 'revenue') return row.totalRevenueCOP;
    if (metric === 'visits') return row.visits;
    if (metric === 'bookings') return row.spotsSold;
    if (metric === 'dwell') return row.avgDurationSec;
    return row.conversionRatePct;
  };

  const formatCompareValue = (row: (typeof comparisonRows)[number], metric: CompareMetricKey): string => {
    if (metric === 'revenue') return formatCOP(row.totalRevenueCOP);
    if (metric === 'visits') return `${row.visits} visitas`;
    if (metric === 'bookings') return `${row.activeReservations} reservas · ${row.spotsSold} cupos`;
    if (metric === 'dwell') return formatDurationSpanish(row.avgDurationSec);
    return `${row.conversionRatePct}%`;
  };

  const maxCompareVal = useMemo(
    () => Math.max(1, ...comparisonRows.map((r) => getCompareValue(r, compareMetric))),
    [comparisonRows, compareMetric]
  );

  const topPost = postRankings[0] || null;
  const topDwell = dwellRankings[0] || null;

  return (
    <div data-testid="admin-analytics-tab" className="space-y-8">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-[#F3EFE6]">
            Analítica del Año y Comparativa de Eventos
          </h2>
          <p className="text-xs text-[#9AA59F]">
            Regleta interactiva de visitas reales, compras de eventos y tienda, publicaciones más vistas y tiempo de permanencia.
          </p>
        </div>
        <button
          type="button"
          data-testid="analytics-refresh-btn"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          {refreshing ? 'Actualizando...' : 'Actualizar métricas'}
        </button>
      </div>

      {/* Interactive Time-Scale Ruler Section */}
      <section className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 sm:p-6 space-y-6">
        {/* Controls Row: Scale Segmented Buttons + Period Picker */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#F3EFE6]/10">
          {/* Scale selector: Semana / Mes / Meses / Año / Años */}
          <div
            role="group"
            aria-label="Escala de tiempo de la regleta"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0B0E0D] border border-[#F3EFE6]/10 self-start"
          >
            {SCALE_OPTIONS.map((opt) => {
              const active = granularity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`analytics-scale-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setGranularity(opt.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#D99B26] text-[#0B0E0D]'
                      : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Sub-period navigation controls */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {granularity === 'week' && (
              <>
                <button
                  type="button"
                  onClick={() => setWeekAnchorISO((prev) => addDaysISO(prev, -7))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#F3EFE6] hover:border-[#D99B26]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorISO(todayISO)}
                  className="px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#EAB344] hover:border-[#D99B26]"
                >
                  Esta semana
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorISO((prev) => addDaysISO(prev, 7))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#F3EFE6] hover:border-[#D99B26]"
                >
                  Siguiente
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}

            {granularity === 'month' && (
              <>
                <select
                  aria-label="Seleccionar mes"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                >
                  {SPANISH_FULL_MONTH_LABELS.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Seleccionar año"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </>
            )}

            {granularity === 'months' && (
              <>
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0B0E0D] border border-[#F3EFE6]/10">
                  {([3, 6, 12] as const).map((span) => (
                    <button
                      key={span}
                      type="button"
                      onClick={() => setMonthsSpan(span)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono ${
                        monthsSpan === span
                          ? 'bg-[#3E9E6E] text-[#0B0E0D] font-bold'
                          : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                      }`}
                    >
                      {span === 12 ? 'Todo el año' : `${span} meses`}
                    </button>
                  ))}
                </div>
                {monthsSpan !== 12 && (
                  <select
                    aria-label="Mes final del rango"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                  >
                    {SPANISH_FULL_MONTH_LABELS.map((name, idx) => (
                      <option key={name} value={idx}>
                        Hasta {name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Seleccionar año"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </>
            )}

            {granularity === 'year' && (
              <select
                aria-label="Seleccionar año"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6]"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    Año {y}
                  </option>
                ))}
              </select>
            )}

            {granularity === 'years' && (
              <span className="font-mono text-xs text-[#9AA59F] px-2">
                {ruler.periodLabel}
              </span>
            )}
          </div>
        </div>

        {/* Period KPI Strip (Clean hairline dividers, zero pill clutter) */}
        <div
          data-testid="analytics-kpi-strip"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-[#F3EFE6]/10"
        >
          <div className="space-y-1">
            <p className="text-xs text-[#9AA59F]">Visitas · {ruler.periodLabel}</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-[#3E9E6E] tabular-nums">
              {ruler.totals.visits.toLocaleString('es-CO')}
            </p>
            <p className="text-[11px] font-mono text-[#9AA59F]">
              Registros de navegación en el sitio
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-[#9AA59F]">Compras de eventos</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-[#EAB344] tabular-nums">
              {ruler.totals.eventPurchases}
            </p>
            <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
              {ruler.totals.eventSpots} {ruler.totals.eventSpots === 1 ? 'cupo' : 'cupos'} ·{' '}
              {formatCOP(ruler.totals.eventRevenueCOP)}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-[#9AA59F]">Compras de tienda</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-[#60A5FA] tabular-nums">
              {ruler.totals.storePurchases}
            </p>
            <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
              {formatCOP(ruler.totals.storeRevenueCOP)}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-[#9AA59F]">Tiempo de permanencia</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-[#F3EFE6] tabular-nums">
              {formatDurationSpanish(ruler.totals.avgDurationSec)}
            </p>
            <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
              Promedio · Total acumulado: {formatDurationSpanish(ruler.totals.totalDurationSec)}
            </p>
          </div>
        </div>

        {/* Series Legend / Interactive Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              aria-pressed={showVisits}
              onClick={() => setShowVisits((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                showVisits
                  ? 'border-[#3E9E6E]/60 bg-[#3E9E6E]/15 text-[#F3EFE6]'
                  : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] opacity-60'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-[#3E9E6E]" aria-hidden="true" />
              Visitas
            </button>
            <button
              type="button"
              aria-pressed={showEvents}
              onClick={() => setShowEvents((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                showEvents
                  ? 'border-[#D99B26]/60 bg-[#D99B26]/15 text-[#F3EFE6]'
                  : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] opacity-60'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-[#D99B26]" aria-hidden="true" />
              Compras de eventos
            </button>
            <button
              type="button"
              aria-pressed={showStore}
              onClick={() => setShowStore((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                showStore
                  ? 'border-[#60A5FA]/60 bg-[#60A5FA]/15 text-[#F3EFE6]'
                  : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] opacity-60'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-[#60A5FA]" aria-hidden="true" />
              Compras de tienda
            </button>
          </div>
          <p className="text-[11px] font-mono text-[#9AA59F]">
            Haz clic en cualquier barra o desliza la regleta para inspeccionar el detalle
          </p>
        </div>

        {/* Visual Bar Chart + Interactive Ruler Scrubber */}
        <div className="space-y-4">
          <div
            data-testid="analytics-ruler-chart"
            className="rounded-xl bg-[#0B0E0D] border border-[#F3EFE6]/10 p-4 overflow-x-auto"
          >
            <div
              className="flex items-end gap-1.5 sm:gap-2 h-52 min-w-[540px]"
              role="list"
              aria-label={`Gráfico de ${ruler.periodLabel}`}
            >
              {ruler.points.map((pt, idx) => {
                const isSelected = idx === activeIndex;
                const visitsPct = pt.visits > 0 ? Math.max(6, Math.round((pt.visits / maxVisits) * 100)) : 0;
                const eventsPct =
                  pt.eventPurchases > 0
                    ? Math.max(8, Math.round((pt.eventPurchases / maxPurchases) * 100))
                    : 0;
                const storePct =
                  pt.storePurchases > 0
                    ? Math.max(8, Math.round((pt.storePurchases / maxPurchases) * 100))
                    : 0;

                return (
                  <button
                    key={pt.key}
                    type="button"
                    role="listitem"
                    onClick={() => setActiveIndex(idx)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    aria-label={`${pt.fullLabel}: ${pt.visits} visitas, ${pt.eventPurchases} compras de eventos, ${pt.storePurchases} compras de tienda`}
                    className={`flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5 rounded-lg px-0.5 pt-2 pb-1 transition-colors ${
                      isSelected ? 'bg-[#F3EFE6]/[0.06] ring-1 ring-[#D99B26]/50' : 'hover:bg-[#F3EFE6]/[0.03]'
                    }`}
                  >
                    <div className="w-full flex-1 flex items-end justify-center gap-0.5 sm:gap-1 px-0.5">
                      {showVisits && (
                        <div
                          className="flex-1 max-w-[16px] rounded-t-sm bg-[#3E9E6E] transition-all duration-300"
                          style={{ height: `${visitsPct}%`, minHeight: pt.visits > 0 ? '4px' : '2px', opacity: pt.visits > 0 ? 1 : 0.16 }}
                        />
                      )}
                      {showEvents && (
                        <div
                          className="flex-1 max-w-[16px] rounded-t-sm bg-[#D99B26] transition-all duration-300"
                          style={{ height: `${eventsPct}%`, minHeight: pt.eventPurchases > 0 ? '4px' : '2px', opacity: pt.eventPurchases > 0 ? 1 : 0.16 }}
                        />
                      )}
                      {showStore && (
                        <div
                          className="flex-1 max-w-[16px] rounded-t-sm bg-[#60A5FA] transition-all duration-300"
                          style={{ height: `${storePct}%`, minHeight: pt.storePurchases > 0 ? '4px' : '2px', opacity: pt.storePurchases > 0 ? 1 : 0.16 }}
                        />
                      )}
                    </div>
                    <span
                      className={`font-mono text-[10px] sm:text-[11px] truncate max-w-full tabular-nums ${
                        isSelected ? 'text-[#EAB344] font-bold' : 'text-[#9AA59F]'
                      }`}
                    >
                      {pt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive Regleta Slider */}
          {ruler.points.length > 1 && (
            <div className="space-y-2 px-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#9AA59F]">
                <span>{ruler.points[0]?.label}</span>
                <span className="text-[#EAB344] font-semibold">
                  Regleta activa: {activePoint?.fullLabel}
                </span>
                <span>{ruler.points[ruler.points.length - 1]?.label}</span>
              </div>
              <input
                type="range"
                data-testid="analytics-ruler-slider"
                min={0}
                max={ruler.points.length - 1}
                step={1}
                value={Math.min(activeIndex, ruler.points.length - 1)}
                onChange={(e) => setActiveIndex(Number(e.target.value))}
                aria-label="Deslizar regleta de período"
                className="w-full accent-[#D99B26] cursor-pointer"
              />
            </div>
          )}

          {/* Selected Ruler Slot Readout */}
          {activePoint && (
            <div
              data-testid="analytics-ruler-readout"
              className="rounded-xl border border-[#D99B26]/30 bg-[#0B0E0D] px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs"
            >
              <div>
                <p className="font-mono text-[11px] text-[#9AA59F]">Detalle del punto seleccionado</p>
                <p className="font-display text-base font-bold text-[#F3EFE6]">
                  {activePoint.fullLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono tabular-nums">
                <div>
                  <span className="text-[#9AA59F] block text-[11px]">Visitas</span>
                  <span className="text-sm font-bold text-[#3E9E6E]">{activePoint.visits}</span>
                </div>
                <div>
                  <span className="text-[#9AA59F] block text-[11px]">Compras eventos</span>
                  <span className="text-sm font-bold text-[#EAB344]">
                    {activePoint.eventPurchases} ({activePoint.eventSpots} cupos ·{' '}
                    {formatCOP(activePoint.eventRevenueCOP)})
                  </span>
                </div>
                <div>
                  <span className="text-[#9AA59F] block text-[11px]">Compras tienda</span>
                  <span className="text-sm font-bold text-[#60A5FA]">
                    {activePoint.storePurchases} ({formatCOP(activePoint.storeRevenueCOP)})
                  </span>
                </div>
                <div>
                  <span className="text-[#9AA59F] block text-[11px]">Tiempo acumulado</span>
                  <span className="text-sm font-bold text-[#F3EFE6]">
                    {formatDurationSpanish(activePoint.totalDurationSec)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Two-Column Insights: Most Viewed Posts & Most Time Spent */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Most Viewed Posts */}
        <section
          data-testid="analytics-top-posts"
          className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#3E9E6E]" aria-hidden="true" />
                Publicaciones más vistas
              </h3>
              <p className="text-xs text-[#9AA59F]">
                Ranking de lecturas en Comunidad ({ruler.periodLabel})
              </p>
            </div>
          </div>

          {topPost && topPost.views > 0 ? (
            <div className="rounded-xl bg-[#0B0E0D] border border-[#3E9E6E]/35 p-4 space-y-1.5">
              <p className="text-[11px] font-mono text-[#3E9E6E]">
                Publicación #1 más vista del período
              </p>
              <p className="font-display text-base font-bold text-[#F3EFE6] leading-snug">
                {topPost.title}
              </p>
              <p className="text-xs font-mono text-[#9AA59F] tabular-nums">
                {topPost.views} {topPost.views === 1 ? 'vista' : 'vistas'} · Tiempo prom.{' '}
                {formatDurationSpanish(topPost.avgDurationSec)} · Total{' '}
                {formatDurationSpanish(topPost.totalDurationSec)} · {topPost.commentsCount} comentarios
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#9AA59F] bg-[#0B0E0D] rounded-xl p-4 border border-[#F3EFE6]/10">
              Aún no hay vistas registradas en publicaciones durante este período. En cuanto los visitantes abran una publicación en Comunidad, aparecerá aquí automáticamente.
            </p>
          )}

          <div className="space-y-3">
            {postRankings.slice(0, 8).map((row, idx) => {
              const maxViews = Math.max(1, postRankings[0]?.views || 1);
              const barPct = row.views > 0 ? Math.max(4, Math.round((row.views / maxViews) * 100)) : 0;
              return (
                <div key={row.postId} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="text-[#F3EFE6] font-medium truncate">
                      <span className="font-mono text-[#9AA59F] mr-2 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {row.title}
                    </span>
                    <span className="font-mono text-[#3E9E6E] font-semibold shrink-0 tabular-nums">
                      {row.views} {row.views === 1 ? 'vista' : 'vistas'}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#0B0E0D] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#3E9E6E]"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                    {row.category} · {row.author} · Tiempo en lectura:{' '}
                    {formatDurationSpanish(row.totalDurationSec)} (prom.{' '}
                    {formatDurationSpanish(row.avgDurationSec)})
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Most Time Spent (Dwell Time Ranking) */}
        <section
          data-testid="analytics-top-dwell"
          className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />
                Dónde gastan más tiempo
              </h3>
              <p className="text-xs text-[#9AA59F]">
                Tiempo activo de permanencia ({ruler.periodLabel})
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0B0E0D] border border-[#F3EFE6]/10 self-start">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'expedition', label: 'Eventos' },
                  { id: 'post', label: 'Publicaciones' },
                  { id: 'page', label: 'Secciones' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDwellFilter(f.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    dwellFilter === f.id
                      ? 'bg-[#D99B26] text-[#0B0E0D]'
                      : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {topDwell && topDwell.totalDurationSec > 0 ? (
            <div className="rounded-xl bg-[#0B0E0D] border border-[#D99B26]/35 p-4 space-y-1.5">
              <p className="text-[11px] font-mono text-[#EAB344]">
                Mayor permanencia · {ENTITY_TYPE_LABELS[topDwell.entityType]}
              </p>
              <p className="font-display text-base font-bold text-[#F3EFE6] leading-snug">
                {topDwell.title}
              </p>
              <p className="text-xs font-mono text-[#9AA59F] tabular-nums">
                Total: <span className="text-[#F3EFE6] font-semibold">{formatDurationSpanish(topDwell.totalDurationSec)}</span> · Promedio:{' '}
                {formatDurationSpanish(topDwell.avgDurationSec)} · {topDwell.visits}{' '}
                {topDwell.visits === 1 ? 'visita' : 'visitas'}
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#9AA59F] bg-[#0B0E0D] rounded-xl p-4 border border-[#F3EFE6]/10">
              Aún no hay registros de tiempo de permanencia para este filtro y período. El tiempo activo se guarda automáticamente al explorar rutas, secciones y publicaciones.
            </p>
          )}

          <div className="space-y-3">
            {dwellRankings.slice(0, 8).map((row, idx) => {
              const maxDur = Math.max(1, dwellRankings[0]?.totalDurationSec || 1);
              const barPct =
                row.totalDurationSec > 0
                  ? Math.max(4, Math.round((row.totalDurationSec / maxDur) * 100))
                  : 0;
              return (
                <div key={`${row.entityType}-${row.entityId}`} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="text-[#F3EFE6] font-medium truncate">
                      <span className="font-mono text-[#9AA59F] mr-2 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {row.title}
                    </span>
                    <span className="font-mono text-[#EAB344] font-semibold shrink-0 tabular-nums">
                      {formatDurationSpanish(row.totalDurationSec)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#0B0E0D] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#D99B26]"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                    {ENTITY_TYPE_LABELS[row.entityType]} · Promedio:{' '}
                    {formatDurationSpanish(row.avgDurationSec)} · {row.visits}{' '}
                    {row.visits === 1 ? 'visita' : 'visitas'}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Interactive Event-vs-Event Comparison Studio */}
      <section
        data-testid="analytics-event-comparison"
        className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 sm:p-6 space-y-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#F3EFE6]/10">
          <div className="space-y-1">
            <h3 className="font-display text-xl font-bold text-[#F3EFE6] flex items-center gap-2">
              <GitCompare className="w-5 h-5 text-[#EAB344]" aria-hidden="true" />
              Comparativa entre eventos
            </h3>
            <p className="text-xs text-[#9AA59F]">
              Selecciona entre 2 y 4 expediciones para comparar visitas, tiempo invertido, reservas, conversión e ingresos ({compareAllTime ? 'Todo el historial' : ruler.periodLabel}).
            </p>
          </div>

          <button
            type="button"
            aria-pressed={compareAllTime}
            onClick={() => setCompareAllTime((v) => !v)}
            className={`px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors self-start lg:self-auto ${
              compareAllTime
                ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
            }`}
          >
            {compareAllTime ? 'Mostrando todo el historial' : 'Comparar todo el historial'}
          </button>
        </div>

        {/* Expedition multi-selector */}
        <div className="space-y-2">
          <p className="text-xs text-[#9AA59F]">
            Eventos seleccionados ({compareIds.length}/4):
          </p>
          <div className="flex flex-wrap gap-2">
            {expeditions.map((exp) => {
              const idx = compareIds.indexOf(exp.id);
              const selected = idx >= 0;
              const swatch = selected ? EVENT_COLORS[idx % EVENT_COLORS.length] : undefined;
              return (
                <button
                  key={exp.id}
                  type="button"
                  data-testid={`compare-event-toggle-${exp.id}`}
                  aria-pressed={selected}
                  onClick={() => toggleCompareEvent(exp.id)}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#D99B26]/65 bg-[#0B0E0D] text-[#F3EFE6]'
                      : 'border-[#F3EFE6]/12 bg-[#0B0E0D]/50 text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: swatch || 'rgba(243,239,230,0.2)' }}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-[230px]">{exp.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Metric Comparison Bars */}
        {comparisonRows.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {COMPARE_METRIC_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`compare-metric-${m.id}`}
                  aria-pressed={compareMetric === m.id}
                  onClick={() => setCompareMetric(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    compareMetric === m.id
                      ? 'bg-[#D99B26] text-[#0B0E0D]'
                      : 'bg-[#0B0E0D] border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-[#0B0E0D] border border-[#F3EFE6]/10 p-4 space-y-3.5">
              {comparisonRows.map((row, idx) => {
                const val = getCompareValue(row, compareMetric);
                const pct = val > 0 ? Math.max(5, Math.round((val / maxCompareVal) * 100)) : 0;
                const color = EVENT_COLORS[idx % EVENT_COLORS.length];
                return (
                  <div key={row.expeditionId} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-4 text-xs">
                      <span className="font-semibold text-[#F3EFE6] truncate">{row.title}</span>
                      <span className="font-mono font-semibold text-[#F3EFE6] shrink-0 tabular-nums">
                        {formatCompareValue(row, compareMetric)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#181F1C] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%`, backgroundColor: color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Side-by-side Detailed Comparison Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#F3EFE6]/12 text-[#9AA59F] font-mono">
                    <th className="py-2.5 pr-4 font-medium">Evento</th>
                    <th className="py-2.5 px-3 font-medium text-right">Visitas</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tiempo prom. / total</th>
                    <th className="py-2.5 px-3 font-medium text-right">Compras / cupos</th>
                    <th className="py-2.5 px-3 font-medium text-right">Conversión</th>
                    <th className="py-2.5 px-3 font-medium text-right">Ingresos totales</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Ocupación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EFE6]/8 font-mono tabular-nums">
                  {comparisonRows.map((row, idx) => (
                    <tr key={row.expeditionId} className="hover:bg-[#0B0E0D]/60">
                      <td className="py-3 pr-4 font-sans">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: EVENT_COLORS[idx % EVENT_COLORS.length] }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#F3EFE6] truncate max-w-[260px]">
                              {row.title}
                            </p>
                            <p className="text-[11px] font-mono text-[#9AA59F]">
                              {row.ecosystem} · {formatCOP(row.priceCOP)} / cupo
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right text-[#3E9E6E] font-semibold">
                        {row.visits}
                      </td>
                      <td className="py-3 px-3 text-right text-[#F3EFE6]">
                        {formatDurationSpanish(row.avgDurationSec)}
                        <span className="block text-[10px] text-[#9AA59F]">
                          Total: {formatDurationSpanish(row.totalDurationSec)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right text-[#EAB344] font-semibold">
                        {row.activeReservations} res · {row.spotsSold} cupos
                        {row.cancelledReservations > 0 && (
                          <span className="block text-[10px] text-red-400">
                            {row.cancelledReservations} canceladas
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right text-[#F3EFE6]">
                        {row.conversionRatePct}%
                      </td>
                      <td className="py-3 px-3 text-right text-[#F3EFE6] font-semibold">
                        {formatCOP(row.totalRevenueCOP)}
                        <span className="block text-[10px] text-[#9AA59F]">
                          Verif.: {formatCOP(row.verifiedRevenueCOP)}
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right text-[#F3EFE6]">
                        {row.occupancyPct}%
                        <span className="block text-[10px] text-[#9AA59F]">
                          {row.spotsSold}/{row.totalCapacity}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
