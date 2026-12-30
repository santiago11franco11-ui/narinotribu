import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Calendar,
  CheckCircle2,
  RefreshCw,
  X,
} from 'lucide-react';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { tribuApi } from '../utils/api';
import {
  calculateEventChangePricing,
  calculateReservationPricing,
  formatCOP,
  formatDepartureDisplayDate,
  getBookableDepartures,
  getEffectiveExpeditionPriceCOP,
} from '../utils/tribuLogic';
import type { Expedition, Reservation } from '../types/tribu';

interface ChangeReservationEventModalProps {
  reservation: Reservation | null;
  expeditions: Expedition[];
  onClose: () => void;
  onChanged: (reservation: Reservation, updatedExpeditions: Expedition[], summaryMessage: string) => void;
}

export function ChangeReservationEventModal({
  reservation,
  expeditions,
  onClose,
  onChanged,
}: ChangeReservationEventModalProps) {
  const [selectedExpId, setSelectedExpId] = useState('');
  const [selectedDepId, setSelectedDepId] = useState('');
  const [acknowledgeNoRefund, setAcknowledgeNoRefund] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useModalDismiss(Boolean(reservation), onClose);

  // Build list of target expeditions that have at least one eligible future departure
  const eligibleOptions = useMemo(() => {
    if (!reservation) return [];
    return expeditions
      .map((exp) => {
        const deps = getBookableDepartures(exp).filter((d) => {
          const isSame =
            exp.id === reservation.expeditionId &&
            ((reservation.departureId && d.id === reservation.departureId) ||
              (reservation.departureDateISO && d.dateISO === reservation.departureDateISO));
          return !isSame && d.availableSpots >= reservation.spots;
        });
        return { expedition: exp, departures: deps };
      })
      .filter((item) => item.departures.length > 0);
  }, [expeditions, reservation]);

  // Reset selections when opening modal for a reservation
  useEffect(() => {
    if (!reservation) return;
    const first = eligibleOptions[0];
    setSelectedExpId(first?.expedition.id || '');
    setSelectedDepId(first?.departures[0]?.id || '');
    setAcknowledgeNoRefund(false);
    setReason('');
    setError('');
  }, [reservation?.id, eligibleOptions.length]);

  const currentOption =
    eligibleOptions.find((o) => o.expedition.id === selectedExpId) || eligibleOptions[0] || null;
  const targetExpedition = currentOption?.expedition || null;
  const targetDepartures = currentOption?.departures || [];
  const targetDeparture =
    targetDepartures.find((d) => d.id === selectedDepId) || targetDepartures[0] || null;

  useEffect(() => {
    if (!currentOption) return;
    if (!currentOption.departures.some((d) => d.id === selectedDepId)) {
      setSelectedDepId(currentOption.departures[0]?.id || '');
    }
  }, [selectedExpId, currentOption]);

  // Reset downgrade acknowledgement whenever target expedition changes
  useEffect(() => {
    setAcknowledgeNoRefund(false);
    setError('');
  }, [selectedExpId, selectedDepId]);

  if (!reservation) return null;

  const preserveFirstTripPct =
    reservation.firstTripDiscountPercent && reservation.firstTripDiscountPercent > 0
      ? reservation.firstTripDiscountPercent
      : 0;
  const effectiveTargetUnitPriceCOP = targetExpedition
    ? getEffectiveExpeditionPriceCOP(targetExpedition.priceCOP, preserveFirstTripPct > 0)
    : 0;
  const newPricing = targetExpedition
    ? calculateReservationPricing(effectiveTargetUnitPriceCOP, reservation.spots, {
        tiers: targetExpedition.groupDiscountTiers,
        minSpots: targetExpedition.groupDiscountMinSpots,
        percent: targetExpedition.groupDiscountPercent,
        minorDiscountPercent: targetExpedition.minorDiscountPercent,
        minorMaxAge: targetExpedition.minorMaxAge,
        travelers: reservation.travelers,
        firstTripEligible: preserveFirstTripPct > 0,
        firstTripDiscountPercent: preserveFirstTripPct,
        additionalSpotPriceCOP: targetExpedition.priceCOP,
      })
    : null;

  const changePricing = newPricing
    ? calculateEventChangePricing(reservation.totalCOP, newPricing.totalCOP)
    : null;

  const requiresAck = Boolean(changePricing?.noRefundWarning);
  const canSubmit =
    Boolean(targetExpedition && targetDeparture) &&
    (!requiresAck || acknowledgeNoRefund) &&
    !submitting;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetExpedition || !targetDeparture) return;
    if (requiresAck && !acknowledgeNoRefund) {
      setError('Debes aceptar la política de no devolución para cambiar a un evento más económico.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const res = await tribuApi.changeReservationEvent(reservation.id, {
        targetExpeditionId: targetExpedition.id,
        targetDepartureId: targetDeparture.id,
        acknowledgeNoRefund,
        reason: reason.trim() || undefined,
      });
      const summary =
        res.changePricing.differenceType === 'upgrade'
          ? `Cambio realizado a "${res.reservation.expeditionTitle}" (${res.reservation.dateLabel}). Completa el saldo restante de ${formatCOP(
              res.changePricing.balanceDueCOP
            )}. Se notificó de manera urgente al administrador.`
          : res.changePricing.differenceType === 'downgrade'
          ? `Cambio realizado a "${res.reservation.expeditionTitle}" (${res.reservation.dateLabel}) sin devolución del excedente. Se notificó de manera urgente al administrador.`
          : `Cambio realizado a "${res.reservation.expeditionTitle}" (${res.reservation.dateLabel}). Se notificó de manera urgente al administrador.`;

      onChanged(res.reservation, res.expeditions, summary);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo completar el cambio de evento.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-event-modal-title"
      data-testid="change-event-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/15 bg-[#121715] shadow-2xl">
        {/* Sticky header with always-visible close X */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 bg-[#0E1311] border-b border-[#F3EFE6]/10">
          <div className="min-w-0">
            <h2
              id="change-event-modal-title"
              className="font-display text-lg sm:text-xl font-bold text-[#F3EFE6] flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4 text-[#EAB344] shrink-0" aria-hidden="true" />
              Cambiar reserva a otro evento
            </h2>
            <p className="text-xs text-[#9AA59F] mt-0.5">
              Pase <span className="font-mono text-[#EAB344]">{reservation.code}</span> ·{' '}
              {reservation.spots} {reservation.spots === 1 ? 'cupo' : 'cupos'} · Se notificará de
              manera urgente al administrador.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cambio de evento"
            className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <form onSubmit={handleConfirm} className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Current event summary */}
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 text-xs space-y-1">
            <p className="font-mono text-[11px] text-[#9AA59F] uppercase tracking-wider">
              Reserva actual
            </p>
            <p className="text-sm font-semibold text-[#F3EFE6]">{reservation.expeditionTitle}</p>
            <p className="text-[#9AA59F] font-mono tabular-nums">
              {formatDepartureDisplayDate(reservation.departureDateISO, reservation.dateLabel).fullText} · {reservation.spots}{' '}
              {reservation.spots === 1 ? 'cupo' : 'cupos'} · Valor actual:{' '}
              <span className="text-[#F3EFE6] font-semibold">
                {formatCOP(reservation.totalCOP)}
              </span>
            </p>
          </div>

          {eligibleOptions.length === 0 ? (
            <div className="rounded-xl border border-[#D99B26]/30 bg-[#181F1C] p-5 text-center space-y-2">
              <p className="text-sm font-semibold text-[#EAB344]">
                No hay otros eventos con cupos disponibles por ahora
              </p>
              <p className="text-xs text-[#9AA59F]">
                Escríbenos desde Soporte Tribu para coordinar directamente con el administrador una
                próxima fecha disponible.
              </p>
            </div>
          ) : (
            <>
              {/* Select target expedition */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="change-exp-select"
                    className="block text-xs font-medium text-[#F3EFE6] mb-1.5"
                  >
                    Selecciona el nuevo evento
                  </label>
                  <select
                    id="change-exp-select"
                    data-testid="change-event-select"
                    value={targetExpedition?.id || ''}
                    onChange={(e) => setSelectedExpId(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2.5 text-sm text-[#F3EFE6]"
                  >
                    {eligibleOptions.map(({ expedition: exp }) => (
                      <option key={exp.id} value={exp.id}>
                        {exp.title} —{' '}
                        {formatCOP(getEffectiveExpeditionPriceCOP(exp.priceCOP, preserveFirstTripPct > 0))}{' '}
                        / cupo ({exp.municipality})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Select target departure */}
                <div>
                  <label
                    htmlFor="change-dep-select"
                    className="block text-xs font-medium text-[#F3EFE6] mb-1.5 flex items-center gap-1.5"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                    Fecha de salida del nuevo evento
                  </label>
                  <select
                    id="change-dep-select"
                    data-testid="change-departure-select"
                    value={targetDeparture?.id || ''}
                    onChange={(e) => setSelectedDepId(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2.5 text-sm font-mono text-[#F3EFE6]"
                  >
                    {targetDepartures.map((dep) => (
                      <option key={dep.id} value={dep.id}>
                        {formatDepartureDisplayDate(dep.dateISO, dep.dateLabel).fullText} ({dep.availableSpots} cupos libres)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Financial difference calculation & policies */}
              {newPricing && changePricing && (
                <div
                  data-testid="change-event-pricing-box"
                  className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs text-[#9AA59F]">
                    <span>Valor actual ({reservation.spots} {reservation.spots === 1 ? 'cupo' : 'cupos'})</span>
                    <span className="font-mono text-[#F3EFE6] tabular-nums">
                      {formatCOP(changePricing.previousTotalCOP)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#9AA59F]">
                    <span className="flex items-center gap-1.5">
                      <ArrowRight className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                      Nuevo evento ({targetExpedition?.title})
                    </span>
                    <span className="font-mono font-semibold text-[#EAB344] tabular-nums">
                      {formatCOP(changePricing.newTotalCOP)}
                    </span>
                  </div>

                  {changePricing.differenceType === 'upgrade' && (
                    <div
                      data-testid="change-upgrade-notice"
                      className="rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/12 p-3 text-xs space-y-1"
                    >
                      <p className="font-semibold text-[#EAB344] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Saldo restante por completar: {formatCOP(changePricing.balanceDueCOP)}
                      </p>
                      <p className="text-[#F3EFE6]/85 leading-relaxed">
                        Como el nuevo evento tiene un valor superior al que ya reservaste, deberás
                        completar el pago restante de{' '}
                        <strong className="font-mono text-[#EAB344]">
                          {formatCOP(changePricing.balanceDueCOP)}
                        </strong>
                        . El administrador recibirá una notificación urgente para validar tu cambio
                        y recibir el comprobante del saldo.
                      </p>
                    </div>
                  )}

                  {changePricing.differenceType === 'downgrade' && (
                    <div
                      data-testid="change-downgrade-warning"
                      className="rounded-lg border border-red-400/50 bg-red-950/35 p-3.5 text-xs space-y-2.5"
                    >
                      <p className="font-semibold text-red-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Advertencia: Cambio a un evento más económico (sin devolución)
                      </p>
                      <p className="text-[#F3EFE6]/90 leading-relaxed">
                        El evento seleccionado cuesta{' '}
                        <strong className="font-mono text-red-200">
                          {formatCOP(changePricing.forfeitedDifferenceCOP)}
                        </strong>{' '}
                        menos que tu reserva actual. Al cambiar a un evento más económico{' '}
                        <strong>no habrá devolución ni reembolso de remuneración</strong> por la
                        diferencia.
                      </p>
                      <label className="flex items-start gap-2.5 text-xs text-[#F3EFE6] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          data-testid="change-no-refund-checkbox"
                          checked={acknowledgeNoRefund}
                          onChange={(e) => setAcknowledgeNoRefund(e.target.checked)}
                          className="mt-0.5 accent-red-500"
                        />
                        <span>
                          Entiendo y acepto que al cambiar a un evento más económico no habrá
                          devolución de dinero por la diferencia de{' '}
                          <span className="font-mono text-red-200">
                            {formatCOP(changePricing.forfeitedDifferenceCOP)}
                          </span>
                          .
                        </span>
                      </label>
                    </div>
                  )}

                  {changePricing.differenceType === 'equal' && (
                    <div
                      data-testid="change-equal-notice"
                      className="rounded-lg border border-[#3E9E6E]/45 bg-[#3E9E6E]/10 p-3 text-xs text-[#F3EFE6] flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
                      <span>
                        El nuevo evento tiene el mismo valor ({formatCOP(changePricing.newTotalCOP)}
                        ). No hay saldo adicional por pagar.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="change-reason" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Motivo o nota para el administrador (opcional)
                </label>
                <input
                  id="change-reason"
                  data-testid="change-reason-input"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ej. Prefiero cambiar de fecha o ruta..."
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6]"
                />
              </div>

              <div className="rounded-lg border border-[#D99B26]/25 bg-[#181F1C] px-3.5 py-2.5 text-[11px] text-[#9AA59F] flex items-center gap-2">
                <BellRing className="w-4 h-4 text-[#EAB344] shrink-0" aria-hidden="true" />
                <span>
                  Al confirmar, el administrador recibirá una alerta <strong className="text-[#F3EFE6]">URGENTE</strong> en su panel y podrá escribirte directo por chat o WhatsApp.
                </span>
              </div>

              {error && (
                <p role="alert" className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-semibold text-[#9AA59F] hover:text-[#F3EFE6]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="confirm-change-event-btn"
                  disabled={!canSubmit}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-45 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {submitting ? 'Procesando cambio...' : 'Confirmar cambio de evento'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
