import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, FileDown, Lock, Receipt, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  buildOrderElectronicInvoice,
  buildReservationElectronicInvoice,
} from '../utils/electronicInvoice';
import {
  computeReservationPaymentSummary,
  formatPaymentKindLabel,
  formatPaymentOrderLabel,
  isReservationReceiptUnlocked,
} from '../utils/paymentLedger';
import { downloadOrderReceiptPdf, downloadReservationReceiptPdf } from '../utils/pdfReceipt';
import {
  buildReservationQrValue,
  CANCELLATION_POLICY_SUMMARY,
  formatCOP,
  formatDepartureDisplayDate,
} from '../utils/tribuLogic';
import type { Order, Reservation, SiteConfig } from '../types/tribu';

interface ComprobantePreviewModalProps {
  open: boolean;
  reservation?: Reservation | null;
  order?: Order | null;
  expeditionDateISO?: string;
  siteConfig?: Partial<SiteConfig> | null;
  isAdminView?: boolean;
  onClose: () => void;
}

function formatSafeDateTime(raw?: string | null, dateOnly = false): string {
  const clean = String(raw || '').trim();
  if (!clean) return '—';
  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return clean;
  return dateOnly
    ? parsed.toLocaleDateString('es-CO')
    : parsed.toLocaleString('es-CO');
}

export function ComprobantePreviewModal({
  open,
  reservation,
  order,
  expeditionDateISO,
  siteConfig,
  isAdminView = false,
  onClose,
}: ComprobantePreviewModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [downloadSuccess, setDownloadSuccess] = useState('');

  useEffect(() => {
    setDownloading(false);
    setDownloadError('');
    setDownloadSuccess('');
  }, [open, reservation?.id, order?.id]);

  if (!open || (!reservation && !order)) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const qrValue = reservation
    ? buildReservationQrValue(reservation.code, origin) || reservation.code
    : order
    ? order.orderNumber
    : '';

  const docData = reservation
    ? buildReservationElectronicInvoice(reservation, {
        siteConfig,
        expeditionDateISO,
        portalQrUrl: qrValue,
      })
    : buildOrderElectronicInvoice(order!, {
        siteConfig,
      });

  const cleanRnt = docData.rntNumber.replace(/^RNT\s*/i, '').trim();
  const displayDate = reservation
    ? formatDepartureDisplayDate(
        reservation.departureDateISO || expeditionDateISO,
        reservation.dateLabel
      ).fullText
    : '';

  const paySummary = reservation ? computeReservationPaymentSummary(reservation) : null;
  const canDownloadOfficialPdf = reservation
    ? isReservationReceiptUnlocked(reservation)
    : Boolean(
        order &&
          order.status !== 'Cancelado' &&
          (order.paymentStatus === 'Verificado' ||
            order.status === 'Pagado' ||
            order.status === 'Enviado')
      );

  const showEmergencyPhone =
    Boolean(reservation?.emergencyPhone) &&
    reservation?.emergencyPhone?.trim() !== docData.customer.phone.trim();

  const handleDownload = async () => {
    if (!canDownloadOfficialPdf) return;
    setDownloading(true);
    setDownloadError('');
    setDownloadSuccess('');
    try {
      const filename = reservation
        ? await downloadReservationReceiptPdf(reservation, {
            expeditionDateISO,
            origin,
            siteConfig,
          })
        : await downloadOrderReceiptPdf(order!, { siteConfig });
      setDownloadSuccess(`Descargado: ${filename}`);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el PDF del comprobante de pago.'
      );
    } finally {
      setDownloading(false);
    }
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="comprobante-preview-title"
      data-testid="comprobante-preview-modal"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl my-auto rounded-2xl border border-[#D99B26]/45 bg-[#121715] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#F3EFE6]/10 bg-[#0B0E0D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#D99B26]/15 border border-[#D99B26]/40 flex items-center justify-center text-[#EAB344] shrink-0">
              <Receipt className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="comprobante-preview-title"
                className="font-display text-sm sm:text-base font-bold text-[#F3EFE6] truncate"
              >
                {canDownloadOfficialPdf
                  ? `Comprobante de pago · N.º ${docData.invoiceSequenceNumber || docData.referenceCode}`
                  : reservation
                  ? `Documento de reserva · ${docData.referenceCode}`
                  : `Documento de pedido · ${docData.referenceCode}`}
              </h3>
              <p className="text-[11px] font-mono text-[#9AA59F] truncate">
                Ref. {docData.referenceCode} · Emitido {docData.issueDateDisplay}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canDownloadOfficialPdf ? (
              <button
                type="button"
                data-testid="comprobante-modal-download-pdf-btn"
                disabled={downloading}
                onClick={() => void handleDownload()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                {downloading ? 'Generando PDF...' : 'Descargar PDF'}
              </button>
            ) : (
              <span
                data-testid="comprobante-modal-locked-badge"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#181F1C] text-[11px] font-semibold text-[#EAB344] whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Pendiente de verificación
              </span>
            )}
            <button
              type="button"
              data-testid="comprobante-modal-close-btn"
              aria-label="Cerrar comprobante de pago"
              onClick={onClose}
              className="p-2 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable document body */}
        <div className="p-3 sm:p-6 overflow-y-auto bg-[#0D110F] space-y-3">
          {!canDownloadOfficialPdf && isAdminView && (
            <div
              data-testid="comprobante-pending-notice"
              className="rounded-lg border border-[#D99B26]/40 bg-[#181F1C] px-3.5 py-2.5 text-xs text-[#EAB344] flex items-center gap-2"
            >
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Vista administrativa de la información completa. El comprobante de pago oficial y su
                descarga PDF se habilitan al verificar el pago o registrar un abono.
              </span>
            </div>
          )}

          {downloadSuccess && (
            <div
              data-testid="comprobante-download-success"
              className="rounded-lg border border-[#3E9E6E]/45 bg-[#0E1B15] px-3.5 py-2 text-xs text-[#6EE2A7] flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{downloadSuccess}</span>
            </div>
          )}
          {downloadError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/45 bg-red-950/40 px-3.5 py-2 text-xs text-red-200"
            >
              {downloadError}
            </div>
          )}

          {/* Crisp light document card */}
          <div className="rounded-xl bg-[#FAF8F3] text-[#111614] border border-[#D99B26]/35 shadow-lg overflow-hidden">
            {/* Document Dark Band */}
            <div className="bg-[#0B0E0D] text-[#F3EFE6] p-4 sm:p-5 border-b-2 border-[#D99B26] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 text-xs min-w-0">
                <p className="font-display text-base sm:text-lg font-extrabold tracking-wide text-[#EAB344]">
                  {docData.emitter.commercialName.toUpperCase()}
                  {cleanRnt ? ` · RNT ${cleanRnt}` : ''}
                </p>
                {docData.emitter.legalName &&
                  docData.emitter.legalName.trim().toUpperCase() !==
                    docData.emitter.commercialName.trim().toUpperCase() && (
                    <p className="font-bold text-white">{docData.emitter.legalName}</p>
                  )}
                <p className="text-[#C8CFCB]">
                  NIT {docData.emitterNitWithDv}
                  {docData.emitter.taxpayerType ? ` · ${docData.emitter.taxpayerType}` : ''} · CIIU{' '}
                  {docData.emitter.ciiuCode}
                </p>
                <p className="text-[#C8CFCB]">
                  {docData.emitter.address} · {docData.emitter.city}, {docData.emitter.department} —{' '}
                  {docData.emitter.country}
                </p>
                <p className="text-[#C8CFCB]">
                  Tel: {docData.emitter.phone} · Correo: {docData.emitter.email}
                </p>
                {docData.emitter.taxResponsibilities.trim() && (
                  <p className="text-[#EAB344] font-semibold text-[11px] pt-0.5">
                    {docData.emitter.taxResponsibilities}
                  </p>
                )}
              </div>

              <div
                data-testid="comprobante-header-invoice-number"
                className="text-left sm:text-right shrink-0 space-y-0.5"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#EAB344]">
                  Número de factura
                </p>
                <p className="font-mono text-2xl sm:text-3xl font-extrabold leading-tight tracking-wide text-[#EAB344] tabular-nums">
                  {docData.invoiceSequenceNumber || 'Pendiente'}
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4 text-xs">
              {/* Customer + QR */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-stretch">
                <div className="space-y-3">
                  <div className="rounded-lg border border-[#D6DBD8] bg-white p-3.5 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#8C6010]">
                      Adquirente / Cliente
                    </p>
                    <p className="font-bold text-sm text-[#0F1412]">{docData.customer.name}</p>
                    <p className="text-[#3C4440]">
                      Identificación: {docData.customer.documentType} {docData.customer.documentId} ·{' '}
                      Régimen: {docData.customer.taxRegime}
                    </p>
                    <p className="text-[#3C4440]">
                      Correo: {docData.customer.email} · Tel.: {docData.customer.phone}
                      {showEmergencyPhone
                        ? ` · Tel. emergencia: ${reservation?.emergencyPhone}`
                        : ''}
                    </p>
                    <p className="text-[#3C4440]">Dirección / Ciudad: {docData.customer.address}</p>
                    {reservation?.bookingFor === 'other' && reservation.bookedByName && (
                      <p className="text-[#8C6010] font-semibold pt-0.5">
                        Reserva para otra persona · Comprador: {reservation.bookedByName}
                        {reservation.bookedByEmail ? ` (${reservation.bookedByEmail})` : ''}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#E1D9C6] bg-[#FBFAF6] p-3.5 space-y-1">
                    {reservation ? (
                      <>
                        <p>
                          <strong className="text-[#5F6864]">Expedición / Servicio:</strong>{' '}
                          <span className="font-semibold text-[#141816]">
                            {reservation.expeditionTitle}
                          </span>
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Fecha de salida:</strong> {displayDate}
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Punto de encuentro:</strong>{' '}
                          {reservation.meetingPoint || 'Por confirmar con el líder de expedición'}
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Estado / Cupos:</strong>{' '}
                          {reservation.status} · Pago {reservation.paymentStatus} ·{' '}
                          {reservation.spots} {reservation.spots === 1 ? 'cupo' : 'cupos'}
                        </p>
                        {reservation.checkedIn && (
                          <p className="text-[#136F47] font-semibold">
                            Asistencia QR: Asistió · Puesto asignado
                            {reservation.checkedInAt
                              ? ` (${formatSafeDateTime(reservation.checkedInAt)})`
                              : ''}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p>
                          <strong className="text-[#5F6864]">Pedido Tienda:</strong>{' '}
                          <span className="font-semibold text-[#141816]">{order!.orderNumber}</span>
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Estado pedido:</strong> {order!.status}{' '}
                          · Pago {order!.paymentStatus}
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Método de pago:</strong>{' '}
                          {order!.paymentMethod}
                        </p>
                        <p>
                          <strong className="text-[#5F6864]">Destino de entrega:</strong>{' '}
                          {order!.address}, {order!.city}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#D99B26] bg-[#F3EFE6] p-3 flex flex-col items-center justify-center gap-1.5 shrink-0">
                  <QRCodeSVG
                    value={qrValue || docData.dianQrValue}
                    size={126}
                    level="M"
                    marginSize={2}
                    bgColor="#F3EFE6"
                    fgColor="#0B0E0D"
                    title={`QR Comprobante ${docData.referenceCode}`}
                  />
                  <p className="font-mono font-bold text-[11px] text-[#0B0E0D]">
                    {docData.referenceCode}
                  </p>
                  <p className="text-[10px] text-[#5A605C]">
                    {reservation ? 'Pase Digital QR' : 'QR Comprobante'}
                  </p>
                  {docData.invoiceStatusBadge && (
                    <span
                      data-testid="comprobante-qr-payment-status"
                      className={`mt-0.5 inline-flex items-center justify-center rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                        /VALIDADO|PAGAD/i.test(docData.invoiceStatusBadge)
                          ? 'border-[#3E9E6E] bg-[#DCF4E7] text-[#136F47]'
                          : /ANULAD|CANCELAD/i.test(docData.invoiceStatusBadge)
                          ? 'border-[#C84B46] bg-[#FDE8E8] text-[#962320]'
                          : 'border-[#D99B26] bg-[#F8F0DA] text-[#8C6010]'
                      }`}
                    >
                      {docData.invoiceStatusBadge}
                    </span>
                  )}
                </div>
              </div>

              {/* Event change block */}
              {reservation?.eventChangedAt && (
                <div className="rounded-lg border border-[#D99B26]/60 bg-[#F8F4EB] px-3.5 py-2.5 text-[11px] text-[#373E3A] space-y-0.5">
                  <p className="font-bold text-[#8C6010]">
                    CAMBIO DE EVENTO REGISTRADO
                    {reservation.previousExpeditionTitle
                      ? ` · Antes: ${reservation.previousExpeditionTitle}${
                          reservation.previousDateLabel ? ` (${reservation.previousDateLabel})` : ''
                        }`
                      : ''}
                  </p>
                  {reservation.balanceDueCOP && reservation.balanceDueCOP > 0 ? (
                    <p className="font-mono font-semibold text-[#8C6010]">
                      Saldo restante por pagar tras cambio: {formatCOP(reservation.balanceDueCOP)}
                    </p>
                  ) : reservation.forfeitedDifferenceCOP &&
                    reservation.forfeitedDifferenceCOP > 0 ? (
                    <p>
                      Cambio a evento más económico (diferencia de{' '}
                      <span className="font-mono font-semibold">
                        {formatCOP(reservation.forfeitedDifferenceCOP)}
                      </span>{' '}
                      sin devolución aceptada por el caminante).
                    </p>
                  ) : null}
                  {reservation.eventChangeNote && <p>{reservation.eventChangeNote}</p>}
                </div>
              )}

              {/* Refund & cancellation details */}
              {reservation &&
                (reservation.paymentStatus === 'Reembolsado' || reservation.cancellationReason) && (
                  <div className="rounded-lg border border-red-400/50 bg-[#FDF3F2] px-3.5 py-2.5 text-[11px] text-[#4E1A18] space-y-1">
                    {reservation.paymentStatus === 'Reembolsado' && (
                      <>
                        <p className="font-bold text-[#8C6010]">
                          DEVOLUCIÓN DE DINERO REGISTRADA:{' '}
                          <span className="font-mono">
                            {formatCOP(reservation.refundAmountCOP || reservation.totalCOP)}
                          </span>
                          {reservation.refundMethod ? ` · ${reservation.refundMethod}` : ''}
                        </p>
                        {reservation.refundNote && <p>{reservation.refundNote}</p>}
                        {reservation.refundedAt && (
                          <p className="font-mono text-[10px] text-[#6E5649]">
                            Registrada el {formatSafeDateTime(reservation.refundedAt, true)}
                          </p>
                        )}
                      </>
                    )}
                    {reservation.cancellationReason && (
                      <p>
                        <strong>Motivo de cancelación:</strong> {reservation.cancellationReason}
                      </p>
                    )}
                  </div>
                )}

              {/* Resolution / NIT strip */}
              <div className="rounded-lg border border-[#D2D8D5] bg-[#EEF1EF] px-3 py-2 text-[11px] font-semibold text-[#2D3632]">
                {docData.dianResolutionSummary}
              </div>

              {/* Items table */}
              <div className="overflow-x-auto rounded-lg border border-[#D6DBD8]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#141A17] text-[#F3EFE6] text-[10px] uppercase">
                      <th className="py-2 px-2.5">Cód.</th>
                      <th className="py-2 px-2.5">Descripción</th>
                      <th className="py-2 px-2.5 text-right">Cant.</th>
                      <th className="py-2 px-2.5 text-right">Vr. Unit.</th>
                      <th className="py-2 px-2.5 text-right">Dcto.</th>
                      <th className="py-2 px-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docData.lines.map((line, i) => (
                      <tr key={`${line.code}-${i}`} className="border-t border-[#E1E5E3] bg-white">
                        <td className="py-2 px-2.5 font-mono text-[11px] font-bold text-[#3C4440]">
                          {line.code}
                        </td>
                        <td className="py-2 px-2.5 text-[#141816]">{line.description}</td>
                        <td className="py-2 px-2.5 text-right font-mono">{line.quantity}</td>
                        <td className="py-2 px-2.5 text-right font-mono">
                          {formatCOP(line.unitPriceCOP)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono">
                          {line.discountCOP > 0 ? `-${formatCOP(line.discountCOP)}` : '$ 0'}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono font-bold text-[#0F1412]">
                          {formatCOP(line.lineTotalCOP)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Payment summary */}
              <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-3">
                <div className="rounded-lg border border-[#D6DBD8] bg-white p-3.5 space-y-1.5 text-[11px] text-[#373E3A]">
                  <p className="font-bold text-[#0F1412]">SON: {docData.totalInWords}</p>
                  <p>
                    Forma de pago: {docData.paymentForm} · Vence: {docData.dueDateISO}
                  </p>
                  <p>Medio de pago: {docData.paymentMeans}</p>
                  <p>
                    Total abonado / recaudado:{' '}
                    <strong className="font-mono text-[#136F47]">
                      {formatCOP(docData.paidAmountCOP)}
                    </strong>
                  </p>
                  {docData.remainingBalanceCOP > 0 ? (
                    <p className="text-[#9A5B0B] font-semibold">
                      Saldo pendiente: {formatCOP(docData.remainingBalanceCOP)} (Límite 5 días antes)
                    </p>
                  ) : docData.paidAmountCOP > 0 ? (
                    <p className="text-[#136F47] font-semibold">
                      Saldo pendiente: $ 0 · Pago completo verificado
                    </p>
                  ) : reservation?.receiptValidation?.ok ? (
                    reservation.receiptValidation.remainingBalanceCOP > 0 ? (
                      <div className="space-y-0.5">
                        <p className="text-[#9A5B0B] font-semibold">
                          Comprobante por {formatCOP(reservation.receiptValidation.amountCOP)} · Faltante por pagar:{' '}
                          {formatCOP(reservation.receiptValidation.remainingBalanceCOP)} (Límite 5 días antes)
                        </p>
                        <p className="text-[10px] text-[#5A605C]">
                          Muy pronto te llegará la factura, falta la verificación profunda.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="text-[#136F47] font-semibold">
                          Tu pago está totalmente pagado. Muy pronto te llegará la factura, falta la verificación profunda.
                        </p>
                        {reservation.receiptValidation.expectedTotalCOP > 0 &&
                          reservation.receiptValidation.amountCOP >
                            reservation.receiptValidation.expectedTotalCOP && (
                            <p className="text-[#9A5B0B] font-semibold">
                              Gracias por tu pago extra, estás donando{' '}
                              {formatCOP(
                                reservation.receiptValidation.amountCOP -
                                  reservation.receiptValidation.expectedTotalCOP
                              )}
                              .
                            </p>
                          )}
                      </div>
                    )
                  ) : null}
                  {paySummary?.hasAbono && (
                    <div className="pt-1 border-t border-[#E6E9E7] space-y-0.5 text-[10px] text-[#5A605C]">
                      <p>
                        <strong className="text-[#8C6010]">Límite saldo (5 días antes):</strong>{' '}
                        {paySummary.deadlineDateLabel} — si pasa esa fecha perdería su cupo.
                      </p>
                      <p>
                        {reservation?.abonoReminderSentAt
                          ? `Recordatorio de 8 días enviado el ${formatSafeDateTime(
                              reservation.abonoReminderSentAt,
                              true
                            )}`
                          : paySummary.reminderWindowActive
                          ? 'Ventana de 8 días antes del evento ACTIVA (pendiente enviar aviso).'
                          : `Aviso automático programado 8 días antes (${paySummary.reminderDateLabel}).`}
                      </p>
                    </div>
                  )}
                  {reservation?.paymentReceiptName && (
                    <p className="text-[#5F6864]">
                      Soporte adjunto: {reservation.paymentReceiptName}
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-[#D6DBD8] bg-white p-3.5 space-y-2 flex flex-col justify-between">
                  <div className="space-y-1 text-[11px] text-[#3A403D]">
                    <div className="flex justify-between">
                      <span>Subtotal Bruto</span>
                      <span className="font-mono">{formatCOP(docData.grossSubtotalCOP)}</span>
                    </div>
                    {docData.discountBreakdown.map((disc, idx) => (
                      <div key={idx} className="flex justify-between text-[#6E7470]">
                        <span className="pr-2">{disc.label}</span>
                        <span className="font-mono shrink-0">-{formatCOP(disc.amountCOP)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-md bg-[#0E1311] px-3 py-2 flex items-center justify-between text-xs font-bold">
                    <span className="text-[#F3EFE6]">TOTAL COMPROBANTE</span>
                    <span className="font-mono text-[#EAB344]">{formatCOP(docData.totalCOP)}</span>
                  </div>
                </div>
              </div>

              {/* Recorded payment movements */}
              {paySummary && paySummary.paymentEntries.length > 0 && (
                <div data-testid="comprobante-payment-entries" className="space-y-1.5">
                  <p className="font-bold text-[11px] uppercase tracking-wider text-[#0B0E0D]">
                    Movimientos de pago registrados ({paySummary.paymentEntries.length})
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-[#D6DBD8]">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-[#EEF1EF] text-[#2D3632]">
                          <th className="py-1.5 px-2.5">Tipo</th>
                          <th className="py-1.5 px-2.5 text-right">Monto</th>
                          <th className="py-1.5 px-2.5">Referencia / Nota</th>
                          <th className="py-1.5 px-2.5 text-right">Fecha envío</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paySummary.paymentEntries.map((entry, idx) => {
                          const rawTs =
                            entry.sentAt ||
                            (entry as { paidAt?: string }).paidAt ||
                            entry.recordedAt;
                          const ordLabel =
                            entry.kind !== 'no_existe_cancelacion'
                              ? formatPaymentOrderLabel(entry.paymentOrder || paySummary.paymentEntries.length - idx)
                              : '';
                          const statusTag =
                            entry.verificationStatus === 'Pendiente'
                              ? 'Por verificar'
                              : entry.verificationStatus === 'Rechazado'
                              ? 'Rechazado'
                              : 'Verificado';
                          return (
                            <tr key={entry.id} className="border-t border-[#E6E9E7] bg-white">
                              <td className="py-1.5 px-2.5 font-semibold text-[#141816]">
                                {ordLabel ? `${ordLabel} · ` : ''}
                                {formatPaymentKindLabel(entry.kind)}
                                {entry.paymentChannel ? ` (${entry.paymentChannel})` : ''}
                                <span className="ml-1.5 text-[9px] font-mono text-[#5A605C]">
                                  [{statusTag}]
                                </span>
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono font-semibold">
                                {formatCOP(entry.amountCOP)}
                              </td>
                              <td className="py-1.5 px-2.5 text-[#3C4440]">
                                {[
                                  entry.reference ? `Ref: ${entry.reference}` : '',
                                  entry.extraDonationCOP && entry.extraDonationCOP > 0
                                    ? `Donación extra: ${formatCOP(entry.extraDonationCOP)}`
                                    : '',
                                  entry.note || '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono text-[10px] text-[#5A605C]">
                                {formatSafeDateTime(rawTs)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {reservation && (
                <div className="rounded-lg border border-[#D99B26]/60 bg-[#F8F4EB] px-3 py-2 text-[11px] text-[#373E3A]">
                  <p className="font-bold text-[#8C6010]">POLÍTICA DE CANCELACIONES Y REEMBOLSO:</p>
                  <p>{CANCELLATION_POLICY_SUMMARY}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
