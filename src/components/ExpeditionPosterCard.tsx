import { ArrowUpRight, EyeOff, Lock } from 'lucide-react';
import { SafeImage } from './SafeImage';
import {
  formatCOP,
  formatDepartureDisplayDate,
  formatDepartureRegistrationCutoff,
  formatGroupDiscountSummary,
  getBookableDepartures,
  getEffectiveExpeditionPriceCOP,
  getExpeditionDiscountTiers,
  isDepartureRegistrationClosed,
} from '../utils/tribuLogic';
import type { Expedition } from '../types/tribu';

interface ExpeditionPosterFaceProps {
  expedition: Expedition;
  applyPreFirstTripMarkup?: boolean;
  showPrices?: boolean;
  isStaff?: boolean;
  onSelect: (expedition: Expedition) => void;
  priceTestId?: string;
  promoTestId?: string;
  compact?: boolean;
  showExtraMeta?: boolean;
  showNextDepartureLabel?: boolean;
  ctaLabel?: string;
  headingTag?: 'h2' | 'h3';
  priority?: boolean;
}

export function ExpeditionPosterFace({
  expedition: exp,
  applyPreFirstTripMarkup = false,
  showPrices = false,
  isStaff = false,
  onSelect,
  priceTestId,
  promoTestId,
  compact = false,
  showExtraMeta = false,
  showNextDepartureLabel = true,
  ctaLabel = 'Reservar',
  headingTag = 'h3',
  priority = false,
}: ExpeditionPosterFaceProps) {
  const displayDate = formatDepartureDisplayDate(exp.dateISO, exp.dateLabel);
  const openUpcoming = showExtraMeta
    ? getBookableDepartures(exp).filter(
        (d) => d.availableSpots > 0 && (isStaff || !isDepartureRegistrationClosed(d.dateISO))
      )
    : [];
  const extraDatesCount = openUpcoming.length > 1 ? openUpcoming.length - 1 : 0;
  const isSoldOut = exp.availableSpots <= 0;
  const isClosedForPublic = isDepartureRegistrationClosed(exp.dateISO);
  const cutoffLabel = isClosedForPublic ? formatDepartureRegistrationCutoff(exp.dateISO) : '';
  const groupDiscountSummary =
    !isSoldOut && showPrices && showExtraMeta
      ? formatGroupDiscountSummary(getExpeditionDiscountTiers(exp), 'compact')
      : '';
  const hasMinorDiscount = Boolean(
    !isSoldOut && showPrices && showExtraMeta && exp.minorDiscountPercent && exp.minorDiscountPercent > 0
  );
  const spotsLabel = isSoldOut
    ? `0 de ${exp.totalSpots} cupos`
    : `${exp.availableSpots} de ${exp.totalSpots} cupos`;
  const effectiveCtaLabel = isSoldOut ? 'Ver detalles' : showPrices ? ctaLabel : 'Ver detalles';

  return (
    <>
      <SafeImage
        src={exp.imageUrl}
        alt={exp.title}
        priority={priority}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none transition-transform duration-500 group-hover:scale-105"
      />
      <span
        className="flyer-glare absolute inset-0 pointer-events-none"
        aria-hidden="true"
      />
      <span
        className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#0B0E0D]/72 via-[#0B0E0D]/28 to-transparent pointer-events-none"
        aria-hidden="true"
      />
      <span
        className="absolute inset-0 bg-gradient-to-t from-[#0B0E0D] via-[#0B0E0D]/65 via-[34%] to-transparent pointer-events-none"
        aria-hidden="true"
      />

      <div
        className={`relative z-10 h-full flex flex-col justify-between ${
          compact ? 'p-4' : 'p-4 sm:p-6'
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-mono text-[#F3EFE6]/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            <span className="truncate">
              {showNextDepartureLabel && (
                <span className="hidden sm:inline">Próxima salida · </span>
              )}
              {displayDate.dateText}
              {extraDatesCount > 0 && (
                <span className="text-[#EAB344] ml-1.5">
                  (+{extraDatesCount} {extraDatesCount === 1 ? 'fecha' : 'fechas'})
                </span>
              )}
            </span>
            <span className="tabular-nums shrink-0">
              {exp.altitudeMeters.toLocaleString('es-CO')} m
            </span>
          </div>

          {isClosedForPublic && isStaff && (
            <div
              data-testid={`staff-hidden-badge-${exp.id}`}
              title={
                cutoffLabel
                  ? `Inscripciones públicas cerradas desde ${cutoffLabel}`
                  : 'Inscripciones públicas cerradas'
              }
              className="inline-flex items-center gap-1 rounded border border-[#D99B26]/65 bg-[#0B0E0D]/85 px-2 py-0.5 text-[10px] font-mono text-[#EAB344] backdrop-blur-sm"
            >
              <EyeOff className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Oculto al público · {exp.availableSpots} cupos sobran</span>
            </div>
          )}
        </div>

        <div className={compact ? 'space-y-2' : 'space-y-2.5 sm:space-y-3'}>
          <p className="text-xs text-[#EAB344] font-medium truncate drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
            {exp.ecosystem} · {exp.municipality}
          </p>
          {headingTag === 'h2' ? (
            <h2
              className={`font-display font-bold leading-tight text-[#F3EFE6] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
                compact
                  ? 'text-lg sm:text-xl line-clamp-2'
                  : 'text-xl sm:text-[1.65rem]'
              }`}
            >
              {exp.title}
            </h2>
          ) : (
            <h3
              className={`font-display font-bold leading-tight text-[#F3EFE6] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
                compact
                  ? 'text-lg sm:text-xl line-clamp-2'
                  : 'text-xl sm:text-[1.65rem]'
              }`}
            >
              {exp.title}
            </h3>
          )}

          <div
            className={`${
              compact ? 'pt-2.5' : 'pt-2.5 sm:pt-3'
            } border-t border-[#F3EFE6]/15 flex items-end justify-between gap-2.5`}
          >
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] sm:text-xs text-[#CBD5D0] font-mono tabular-nums truncate">
                {spotsLabel}
              </p>
              {isSoldOut ? (
                <p
                  data-testid={priceTestId}
                  className={`font-mono font-bold uppercase tracking-wide text-red-500 whitespace-nowrap drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] ${
                    compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                  }`}
                >
                  CUPOS COMPLETOS
                </p>
              ) : showPrices ? (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <p
                      data-testid={priceTestId}
                      className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                        compact ? 'text-sm sm:text-[15px]' : 'text-sm sm:text-base'
                      } ${exp.isPromo ? 'text-[#FACC15]' : 'text-[#F3EFE6]'}`}
                    >
                      {formatCOP(
                        getEffectiveExpeditionPriceCOP(exp.priceCOP, applyPreFirstTripMarkup)
                      )}
                    </p>
                    {exp.isPromo && (
                      <span
                        data-testid={promoTestId}
                        className="font-mono text-[10px] sm:text-[11px] font-bold tracking-wide text-[#FACC15] whitespace-nowrap"
                      >
                        En PROMO
                      </span>
                    )}
                  </div>
                  {groupDiscountSummary && (
                    <p className="text-[10px] font-mono text-[#EAB344] tabular-nums truncate">
                      {groupDiscountSummary}
                    </p>
                  )}
                  {hasMinorDiscount && (
                    <p className="text-[10px] font-mono text-[#4ADE80] tabular-nums truncate">
                      Menores -{exp.minorDiscountPercent}% (≤ {exp.minorMaxAge || 17} años)
                    </p>
                  )}
                </>
              ) : (
                <p
                  data-testid={priceTestId}
                  className="inline-flex items-center gap-1 text-[11px] text-[#EAB344]/95 font-medium truncate"
                >
                  <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">Inicia sesión para ver precio</span>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(exp);
              }}
              className={`inline-flex items-center gap-1 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] active:scale-[0.97] transition-all whitespace-nowrap shrink-0 ${
                compact
                  ? 'min-h-[38px] px-3 py-1.5'
                  : 'min-h-[40px] sm:min-h-0 px-3.5 py-2'
              }`}
            >
              {effectiveCtaLabel}
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

interface ExpeditionPosterCardProps {
  expedition: Expedition;
  applyPreFirstTripMarkup?: boolean;
  showPrices?: boolean;
  isStaff?: boolean;
  onSelect: (expedition: Expedition) => void;
  testId: string;
  priceTestId: string;
  promoTestId: string;
  compact?: boolean;
  headingTag?: 'h2' | 'h3';
  priority?: boolean;
}

export function ExpeditionPosterCard({
  expedition: exp,
  applyPreFirstTripMarkup = false,
  showPrices = false,
  isStaff = false,
  onSelect,
  testId,
  priceTestId,
  promoTestId,
  compact = true,
  headingTag = 'h3',
  priority = false,
}: ExpeditionPosterCardProps) {
  return (
    <article
      role="button"
      tabIndex={0}
      data-testid={testId}
      data-cursor-fx="heart"
      data-expedition-id={exp.id}
      data-date-iso={exp.dateISO}
      aria-label={`Ver detalles ${showPrices ? 'y reservar ' : 'de '}${exp.title}`}
      onClick={() => onSelect(exp)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(exp);
        }
      }}
      className="tilt-card tribu-reveal flyer-3d group relative w-full aspect-[4/5] rounded-2xl overflow-hidden border border-[#D99B26]/45 bg-[#121715] text-left shadow-[0_18px_44px_rgba(0,0,0,0.58)] hover:border-[#EAB344]/80 hover:shadow-[0_24px_60px_rgba(0,0,0,0.72),0_0_24px_rgba(217,155,38,0.16)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB344]"
    >
      <ExpeditionPosterFace
        expedition={exp}
        applyPreFirstTripMarkup={applyPreFirstTripMarkup}
        showPrices={showPrices}
        isStaff={isStaff}
        onSelect={onSelect}
        priceTestId={priceTestId}
        promoTestId={promoTestId}
        compact={compact}
        showExtraMeta
        showNextDepartureLabel={false}
        ctaLabel="Reservar"
        headingTag={headingTag}
        priority={priority}
      />
    </article>
  );
}
