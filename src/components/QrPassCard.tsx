import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  Lock,
  MapPin,
  Receipt,
  RefreshCw,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BrandWordmark } from './BrandWordmark';
import { tribuApi } from '../utils/api';
import {
  canWriteToCloud,
  saveReservationToCloud,
  uploadReceiptToCloudMedia,
  useResolvedReceiptUrl,
} from '../utils/cloudStore';
import { isCloudReceiptRef } from '../utils/cloudSyncHelpers';
import { downloadReservationReceiptPdf } from '../utils/pdfReceipt';
import {
  ImageCropModal,
  type CroppedImageResult,
  type PendingCropImage,
} from './ImageCropModal';
import {
  buildReservationQrValue,
  CANCELLATION_EXPIRED_SHORT,
  CANCELLATION_MIN_ADVANCE_DAYS,
  CANCELLATION_POLICY_SUMMARY,
  formatCOP,
  formatDepartureDisplayDate,
  getCancellationPolicyStatus,
  getTodayISO,
  isSafeMediaUrl,
  validateMediaFileMeta,
} from '../utils/tribuLogic';
import { ComprobantePreviewModal } from './ComprobantePreviewModal';
import {
  computeReservationPaymentSummary,
  formatPaymentOrderActionLabel,
  formatPaymentOrderLabel,
  isReservationReceiptUnlocked,
} from '../utils/paymentLedger';
import { prepareReceiptForFastVerification } from '../utils/receiptImageOptimize';
import {
  EXPECTED_PAYMENT_PHONE,
  formatExtraPaymentDonationMessage,
  PAYMENT_CHANNEL_OPTIONS,
} from '../utils/receiptValidation';
import type {
  PaymentChannel,
  Reservation,
  ReservationPaymentEntry,
  SiteConfig,
} from '../types/tribu';

function PaymentEntryReceiptThumb({
  entry,
  onOpen,
}: {
  entry: ReservationPaymentEntry;
  onOpen: (entry: ReservationPaymentEntry) => void;
}) {
  const hasMedia =
    (Boolean(entry.receiptUrl) && isSafeMediaUrl(entry.receiptUrl!)) ||
    isCloudReceiptRef(entry.receiptCloudUrl);
  if (!hasMedia) return null;
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D99B26]/40 bg-[#181F1C] text-[10px] font-medium text-[#EAB344] hover:border-[#EAB344] shrink-0"
    >
      <Eye className="w-3 h-3" aria-hidden="true" />
      Ver
    </button>
  );
}

function PaymentEntryPreviewMedia({ entry }: { entry: ReservationPaymentEntry }) {
  const resolved = useResolvedReceiptUrl(entry.receiptUrl, entry.receiptCloudUrl);
  const src = resolved.src || entry.receiptUrl;
  if (entry.receiptKind === 'video') {
    return (
      <video
        src={src}
        controls
        className="max-h-[70vh] w-full object-contain"
      />
    );
  }
  return (
    <img
      src={src}
      onError={resolved.onError}
      alt={entry.receiptName || formatPaymentOrderLabel(entry.paymentOrder)}
      className="max-h-[70vh] w-full object-contain"
    />
  );
}

interface QrPassCardProps {
  reservation: Reservation;
  expeditionDateISO?: string;
  siteConfig?: Partial<SiteConfig> | null;
  onCancel?: (reservation: Reservation) => void;
  onChangeEvent?: (reservation: Reservation) => void;
  onReceiptUploaded?: (reservation: Reservation) => void;
  cancelling?: boolean;
}

export function QrPassCard({
  reservation,
  expeditionDateISO,
  siteConfig,
  onCancel,
  onChangeEvent,
  onReceiptUploaded,
  cancelling = false,
}: QrPassCardProps) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [showBlockedCancelNotice, setShowBlockedCancelNotice] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [comprobanteOpen, setComprobanteOpen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pendingCrop, setPendingCrop] = useState<PendingCropImage | null>(null);
  const [additionalChannel, setAdditionalChannel] = useState<PaymentChannel>(
    reservation.paymentChannel || 'nequi'
  );
  const [uploadingAdditional, setUploadingAdditional] = useState(false);
  const [additionalElapsedMs, setAdditionalElapsedMs] = useState(0);
  const [additionalError, setAdditionalError] = useState('');
  const [additionalFeedback, setAdditionalFeedback] = useState('');
  const [previewEntry, setPreviewEntry] = useState<ReservationPaymentEntry | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const additionalFileInputRef = useRef<HTMLInputElement | null>(null);
  const canAccessComprobante = isReservationReceiptUnlocked(reservation);
  const qrValue = buildReservationQrValue(
    reservation.code,
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const isCancelled = reservation.status === 'Cancelada';
  const effectiveDateISO = reservation.departureDateISO || expeditionDateISO || null;
  const policy = getCancellationPolicyStatus(effectiveDateISO);
  const paySummary = computeReservationPaymentSummary(
    { ...reservation, departureDateISO: effectiveDateISO || reservation.departureDateISO },
    getTodayISO()
  );
  const hasSafeReceipt =
    (Boolean(reservation.paymentReceiptUrl) && isSafeMediaUrl(reservation.paymentReceiptUrl!)) ||
    isCloudReceiptRef(reservation.paymentReceiptCloudUrl);
  const resolvedReceipt = useResolvedReceiptUrl(
    reservation.paymentReceiptUrl,
    reservation.paymentReceiptCloudUrl
  );

  const closePendingCrop = () => {
    setPendingCrop((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const uploadReceiptPayload = async (payload: CroppedImageResult) => {
    if (!onReceiptUploaded) return;
    setUploadingReceipt(true);
    setReceiptError('');
    try {
      const [{ asset }, cloudReceiptUrl] = await Promise.all([
        tribuApi.uploadReservationReceipt(payload),
        uploadReceiptToCloudMedia(payload.dataBase64, payload.filename, payload.mimeType),
      ]);
      const { reservation: updated } = await tribuApi.attachReservationReceipt(reservation.id, {
        paymentReceiptUrl: asset.url,
        paymentReceiptCloudUrl: cloudReceiptUrl || undefined,
        paymentReceiptKind: asset.kind === 'video' ? 'video' : 'image',
        paymentReceiptName: asset.name,
      });
      if (canWriteToCloud()) {
        void saveReservationToCloud(updated);
      }
      onReceiptUploaded(updated);
      closePendingCrop();
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : 'No se pudo subir el comprobante.');
      closePendingCrop();
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleUploadReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onReceiptUploaded) return;
    setReceiptError('');

    let mimeType = file.type?.trim() || '';
    if (!mimeType) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
      else if (lower.endsWith('.png')) mimeType = 'image/png';
      else if (lower.endsWith('.webp')) mimeType = 'image/webp';
      else if (lower.endsWith('.mp4')) mimeType = 'video/mp4';
      else if (lower.endsWith('.webm')) mimeType = 'video/webm';
    }
    const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!check.ok || check.kind === 'audio') {
      setReceiptError(
        check.error || 'Sube una imagen (JPG, PNG, WebP máx. 5 MB) o video corto (MP4/WebM máx. 15 MB).'
      );
      e.target.value = '';
      return;
    }

    if (check.kind === 'image') {
      const previewUrl = URL.createObjectURL(file);
      setPendingCrop({ file, mimeType, previewUrl });
      e.target.value = '';
      return;
    }

    setUploadingReceipt(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
        reader.readAsDataURL(file);
      });
      const { asset } = await tribuApi.uploadReservationReceipt({
        filename: file.name,
        mimeType,
        dataBase64,
      });
      const { reservation: updated } = await tribuApi.attachReservationReceipt(reservation.id, {
        paymentReceiptUrl: asset.url,
        paymentReceiptKind: asset.kind === 'video' ? 'video' : 'image',
        paymentReceiptName: asset.name,
      });
      if (canWriteToCloud()) {
        void saveReservationToCloud(updated);
      }
      onReceiptUploaded(updated);
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : 'No se pudo subir el comprobante.');
    } finally {
      setUploadingReceipt(false);
      e.target.value = '';
    }
  };

  const handleUploadAdditionalPaymentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onReceiptUploaded) return;
    setAdditionalError('');
    setAdditionalFeedback('');

    let mimeType = file.type?.trim() || '';
    if (!mimeType) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
      else if (lower.endsWith('.png')) mimeType = 'image/png';
      else if (lower.endsWith('.webp')) mimeType = 'image/webp';
    }
    const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!check.ok || check.kind !== 'image') {
      setAdditionalError('Sube una imagen del comprobante (JPG, PNG o WebP máx. 5 MB).');
      e.target.value = '';
      return;
    }

    const startedAt = Date.now();
    setAdditionalElapsedMs(0);
    const timerId = window.setInterval(() => {
      setAdditionalElapsedMs(Date.now() - startedAt);
    }, 100);
    setUploadingAdditional(true);

    try {
      const prepared = await prepareReceiptForFastVerification(file, mimeType);
      const targetRemaining = paySummary.remainingToPayCOP;

      const checkRes = await tribuApi.validateReservationReceipt({
        filename: prepared.filename,
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
        verifyMimeType: prepared.verifyMimeType,
        verifyDataBase64: prepared.verifyDataBase64,
        totalCOP: targetRemaining,
        selectedChannel: additionalChannel,
        saveOnValid: true,
      });

      if (!checkRes.ok || !checkRes.validation.ok) {
        setAdditionalError(
          checkRes.validation.reasons[0] ||
            `El comprobante no es válido. Sube una captura real de pago al ${EXPECTED_PAYMENT_PHONE}.`
        );
        return;
      }

      const uploadedAsset =
        checkRes.asset ||
        (
          await tribuApi.uploadReservationReceipt({
            filename: prepared.filename,
            mimeType: prepared.mimeType,
            dataBase64: prepared.dataBase64,
          })
        ).asset;

      const cloudUrl = isCloudReceiptRef(uploadedAsset.url)
        ? uploadedAsset.url
        : await uploadReceiptToCloudMedia(
            prepared.dataBase64,
            prepared.filename,
            prepared.mimeType
          );

      const result = await tribuApi.submitAdditionalReservationPayment(reservation.id, {
        paymentReceiptUrl: uploadedAsset.url,
        paymentReceiptCloudUrl: cloudUrl || undefined,
        paymentReceiptKind: 'image',
        paymentReceiptName: uploadedAsset.name,
        paymentChannel: additionalChannel,
      });

      if (canWriteToCloud()) {
        void saveReservationToCloud(result.reservation);
      }

      const paidAmt = result.paymentEntry.amountCOP;
      const orderText = formatPaymentOrderLabel(result.paymentEntry.paymentOrder);
      const extraDonation = result.paymentEntry.extraDonationCOP || 0;
      if (result.summary.remainingToPayCOP > 0) {
        setAdditionalFeedback(
          `${orderText} recibido (${formatCOP(paidAmt)}). Aún queda un saldo de ${formatCOP(
            result.summary.remainingToPayCOP
          )} por completar. Falta la verificación profunda.`
        );
      } else if (extraDonation > 0) {
        setAdditionalFeedback(
          `${orderText} recibido (${formatCOP(paidAmt)}). ¡Total de la reserva cubierto! ${formatExtraPaymentDonationMessage(
            extraDonation
          )} Falta la verificación profunda.`
        );
      } else {
        setAdditionalFeedback(
          `${orderText} recibido (${formatCOP(paidAmt)}). ¡Total de la reserva cubierto! Muy pronto te llegará la factura, falta la verificación profunda.`
        );
      }

      onReceiptUploaded(result.reservation);
    } catch (err) {
      setAdditionalError(
        err instanceof Error ? err.message : 'No se pudo registrar el siguiente pago.'
      );
    } finally {
      window.clearInterval(timerId);
      setUploadingAdditional(false);
      e.target.value = '';
    }
  };

  const orderedEntries = [...paySummary.paymentEntries]
    .filter((entry) => entry.kind !== 'no_existe_cancelacion')
    .sort((a, b) => {
      const ordA = Number(a.paymentOrder) || 0;
      const ordB = Number(b.paymentOrder) || 0;
      if (ordA !== ordB) return ordA - ordB;
      return Date.parse(a.recordedAt || a.sentAt) - Date.parse(b.recordedAt || b.sentAt);
    });

  return (
    <article
      data-testid="qr-pass-card"
      className={`rounded-xl border bg-[#121715] p-5 sm:p-6 flex flex-col sm:flex-row gap-6 items-start sm:items-center justify-between ${
        isCancelled ? 'border-red-500/30 opacity-80' : 'border-[#D99B26]/40'
      }`}
    >
      <div className="space-y-3 flex-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#F3EFE6]/10">
          <BrandWordmark alt="Nariño Tribu" className="h-5" />
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#9AA59F]">
            Pase oficial
          </span>
        </div>
        <div
          className={`flex flex-wrap items-center gap-2 text-xs font-medium ${
            isCancelled ? 'text-red-300' : 'text-[#3E9E6E]'
          }`}
        >
          {isCancelled ? (
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {isCancelled
              ? 'Reserva cancelada'
              : `Pase digital · ${reservation.status}`}
          </span>
          {reservation.paymentStatus && !isCancelled && (
            <span className="font-mono text-[11px] text-[#EAB344]">
              · Pago: {reservation.paymentStatus}
            </span>
          )}
          {reservation.checkedIn && !isCancelled && (
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#3E9E6E]/20 border border-[#3E9E6E]/55 text-[#6EE2A7] font-mono text-[11px]">
              · Asistencia confirmada · QR usado
            </span>
          )}
        </div>

        <div>
          <h3 className="font-display text-lg font-bold text-[#F3EFE6] leading-snug">
            {reservation.expeditionTitle}
          </h3>
          <p className="font-mono text-xs text-[#EAB344] mt-1 tabular-nums">
            Código: {reservation.code}
          </p>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs text-[#9AA59F] pt-2 border-t border-[#F3EFE6]/10">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#D99B26] shrink-0" aria-hidden="true" />
            <span className="text-[#F3EFE6]">
              {formatDepartureDisplayDate(
                reservation.departureDateISO || expeditionDateISO,
                reservation.dateLabel
              ).fullText}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#D99B26] shrink-0" aria-hidden="true" />
            <span className="text-[#F3EFE6] truncate">{reservation.meetingPoint}</span>
          </div>
          <div>
            Titular: <span className="text-[#F3EFE6]">{reservation.fullName}</span>
            {reservation.bookingFor === 'other' && reservation.bookedByName ? (
              <span className="text-[#9AA59F]"> (reservado por {reservation.bookedByName})</span>
            ) : null}
          </div>
          <div className="font-mono tabular-nums">
            {reservation.spots} {reservation.spots === 1 ? 'cupo' : 'cupos'} ·{' '}
            <span className="text-[#F3EFE6]">{formatCOP(reservation.totalCOP)}</span>
            {reservation.firstTripDiscountAmountCOP && reservation.firstTripDiscountAmountCOP > 0 ? (
              <span className="text-[#EAB344]">
                {' '}
                (-{reservation.firstTripDiscountPercent}% primer viaje)
              </span>
            ) : null}
            {reservation.minorDiscountAmountCOP && reservation.minorDiscountAmountCOP > 0 ? (
              <span className="text-[#3E9E6E]">
                {' '}
                (-{reservation.minorDiscountPercent}% menores)
              </span>
            ) : null}
            {reservation.discountPercent && reservation.discountPercent > 0 ? (
              <span className="text-[#3E9E6E]"> (-{reservation.discountPercent}% grupal)</span>
            ) : null}
          </div>
        </dl>

        {!isCancelled &&
          (reservation.paymentStatus === 'Verificado' || reservation.status === 'Pagada') && (
            <div
              data-testid={`qr-payment-verified-banner-${reservation.id}`}
              className="rounded-lg border border-[#3E9E6E]/45 bg-[#0E1B15] px-3.5 py-2.5 text-xs text-[#F3EFE6] flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong className="text-white">¡Tu pago fue verificado!</strong>{' '}
                {paySummary.paidAmountCOP > 0 ? (
                  <>
                    Comprobante <span className="font-mono text-[#EAB344]">{paySummary.invoiceNumber}</span>{' '}
                    emitido por <strong className="font-mono">{formatCOP(paySummary.paidAmountCOP)}</strong>.{' '}
                  </>
                ) : null}
                Ya te encuentras dentro, listo para tu próximo destino con la Tribu.
              </p>
            </div>
          )}

        {paySummary.hasAbono && (
          <div
            data-testid={`qr-abono-deadline-banner-${reservation.id}`}
            className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
              paySummary.deadlinePassed
                ? 'border-red-400/60 bg-red-950/35 text-red-100'
                : paySummary.abonoUrgency === 'due_8_days'
                ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#F3EFE6]'
                : 'border-[#D99B26]/45 bg-[#19160E] text-[#F3EFE6]'
            }`}
          >
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                paySummary.deadlinePassed ? 'text-red-300' : 'text-[#EAB344]'
              }`}
              aria-hidden="true"
            />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-[#F3EFE6]">
                Abono registrado ({paySummary.invoiceNumber}):{' '}
                <span className="font-mono text-[#6EE2A7]">{formatCOP(paySummary.paidAmountCOP)}</span>{' '}
                · Saldo pendiente:{' '}
                <span className="font-mono text-[#EAB344]">
                  {formatCOP(paySummary.remainingBalanceCOP)}
                </span>
              </p>
              <p className="text-[11px] opacity-90">
                Una semana (8 días) antes del evento se te notificará para completar tu viaje.{' '}
                <strong>
                  Fecha límite máxima: {paySummary.deadlineDateLabel} (5 días antes del evento)
                </strong>
                ; si pasa esa fecha perderás tu cupo.
              </p>
            </div>
          </div>
        )}

        {!paySummary.hasAbono &&
          !paySummary.isFullyPaid &&
          !paySummary.isCancelled &&
          paySummary.paymentEntries.length > 0 &&
          paySummary.totalAccumulatedCOP > 0 && (
            <div
              data-testid={`qr-multi-payment-summary-banner-${reservation.id}`}
              className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                paySummary.remainingToPayCOP > 0
                  ? 'border-[#D99B26]/50 bg-[#19160E] text-[#F3EFE6]'
                  : 'border-[#3E9E6E]/45 bg-[#0E1B15] text-[#F3EFE6]'
              }`}
            >
              {paySummary.remainingToPayCOP > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EAB344]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#3E9E6E]" aria-hidden="true" />
              )}
              <div className="space-y-0.5 leading-relaxed">
                {paySummary.remainingToPayCOP > 0 ? (
                  <>
                    <p className="font-semibold text-[#EAB344]">
                      Pagos reportados ({formatCOP(paySummary.totalAccumulatedCOP)} de{' '}
                      {formatCOP(paySummary.totalCOP)}) · Queda un faltante de{' '}
                      {formatCOP(paySummary.remainingToPayCOP)} por pagar
                    </p>
                    <p className="text-[11px] text-[#C2CCC6]">
                      Factura vinculada: <span className="font-mono text-[#EAB344]">{paySummary.invoiceNumber}</span> · Límite: {paySummary.deadlineDateLabel} (5 días antes de la salida).
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-[#6EE2A7]">
                      ¡Pagos recibidos ({formatCOP(paySummary.totalAccumulatedCOP)})! Valor total cubierto
                    </p>
                    {paySummary.extraDonationCOP > 0 && (
                      <p className="text-[11px] font-semibold text-[#EAB344]">
                        {formatExtraPaymentDonationMessage(paySummary.extraDonationCOP)}
                      </p>
                    )}
                    <p className="text-[11px] text-[#C2CCC6]">
                      Todos los pagos están en la misma reserva y factura ({paySummary.invoiceNumber}). Muy pronto te llegará la factura, falta la verificación profunda.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

        {!paySummary.hasAbono &&
          !paySummary.isFullyPaid &&
          !paySummary.isCancelled &&
          paySummary.paymentEntries.length === 0 &&
          reservation.receiptValidation?.ok && (
            <div
              data-testid={`qr-receipt-validation-banner-${reservation.id}`}
              className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                reservation.receiptValidation.remainingBalanceCOP > 0
                  ? 'border-[#D99B26]/50 bg-[#19160E] text-[#F3EFE6]'
                  : 'border-[#3E9E6E]/45 bg-[#0E1B15] text-[#F3EFE6]'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  reservation.receiptValidation.remainingBalanceCOP > 0
                    ? 'text-[#EAB344]'
                    : 'text-[#3E9E6E]'
                }`}
                aria-hidden="true"
              />
              <div className="space-y-0.5 leading-relaxed">
                {reservation.receiptValidation.remainingBalanceCOP > 0 ? (
                  <>
                    <p className="font-semibold text-[#EAB344]">
                      Comprobante recibido ({formatCOP(reservation.receiptValidation.amountCOP)}) · Queda un faltante de{' '}
                      {formatCOP(reservation.receiptValidation.remainingBalanceCOP)} por pagar
                    </p>
                    <p className="text-[11px] text-[#C2CCC6]">
                      Límite para completar el saldo: {paySummary.deadlineDateLabel} (5 días antes de la salida). Muy pronto te llegará la factura, falta la verificación profunda.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-[#6EE2A7]">
                      Tu pago está totalmente pagado
                    </p>
                    {reservation.receiptValidation.expectedTotalCOP > 0 &&
                      reservation.receiptValidation.amountCOP >
                        reservation.receiptValidation.expectedTotalCOP && (
                        <p className="text-[11px] font-semibold text-[#EAB344]">
                          {formatExtraPaymentDonationMessage(
                            reservation.receiptValidation.amountCOP -
                              reservation.receiptValidation.expectedTotalCOP
                          )}
                        </p>
                      )}
                    <p className="text-[11px] text-[#C2CCC6]">
                      Muy pronto te llegará la factura, falta la verificación profunda.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

        {paySummary.isCancelledPaymentMissing && (
          <div
            data-testid={`qr-payment-missing-banner-${reservation.id}`}
            className="rounded-lg border border-red-400/45 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-100 flex items-start gap-2.5"
          >
            <XCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong className="text-white">Pago no encontrado / Reserva cancelada:</strong>{' '}
              {reservation.cancellationReason ||
                'El pago reportado no existe en nuestras cuentas y los cupos quedaron liberados.'}
            </p>
          </div>
        )}

        {reservation.eventChangedAt && (
          <div
            data-testid="qr-event-changed-banner"
            className="rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/10 px-3 py-2 text-xs space-y-1"
          >
            <p className="text-[#F3EFE6] font-medium flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 text-[#EAB344] shrink-0" aria-hidden="true" />
              Cambiado desde {reservation.previousExpeditionTitle} ({reservation.previousDateLabel})
            </p>
            {reservation.balanceDueCOP && reservation.balanceDueCOP > 0 ? (
              <p className="font-mono text-[11px] text-[#EAB344]">
                Saldo restante por completar: {formatCOP(reservation.balanceDueCOP)}
              </p>
            ) : reservation.noRefundAccepted ? (
              <p className="text-[11px] text-[#9AA59F]">
                Cambio a evento más económico aplicado (sin devolución de excedente).
              </p>
            ) : null}
          </div>
        )}

        {reservation.travelers && reservation.travelers.length > 1 && (
          <div className="text-xs text-[#9AA59F] pt-1">
            <span className="text-[#EAB344] font-medium">Acompañantes:</span>{' '}
            {reservation.travelers
              .slice(1)
              .map((t) => `${t.fullName}${t.isMinor || t.age < 18 ? ' [Menor]' : ''} (${t.documentId})`)
              .join(' · ')}
          </div>
        )}

        {/* Policy notice when cancellation window (<= 8 days) has passed */}
        {!isCancelled &&
          (onCancel || onChangeEvent) &&
          !policy.canCancel &&
          policy.reason &&
          !showBlockedCancelNotice && (
            <div
              data-testid={`cancel-policy-locked-${reservation.id}`}
              className="text-xs text-[#F3EFE6]/90 bg-[#D99B26]/10 border border-[#D99B26]/35 rounded-lg px-3.5 py-2.5 flex items-start gap-2.5"
            >
              <Clock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5 leading-relaxed">
                <p className="font-semibold text-[#EAB344]">{CANCELLATION_EXPIRED_SHORT}</p>
                <p className="text-[11px] text-[#F3EFE6]/85">{policy.reason}</p>
              </div>
            </div>
          )}

        {/* Explicit alert when user clicks Cancelar reserva after policy window has passed */}
        {showBlockedCancelNotice && !isCancelled && !policy.canCancel && (
          <div
            role="alert"
            data-testid={`cancel-blocked-feedback-${reservation.id}`}
            className="rounded-lg border border-red-400/50 bg-red-950/40 px-3.5 py-3 text-xs flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 leading-relaxed">
                <p className="font-semibold text-red-200">{CANCELLATION_EXPIRED_SHORT}</p>
                <p className="text-red-100/90">
                  {policy.reason || CANCELLATION_POLICY_SUMMARY}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowBlockedCancelNotice(false)}
              aria-label="Cerrar aviso de política de cancelación"
              className="p-1 rounded text-red-200/80 hover:text-white hover:bg-red-500/20 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Inline cancel confirmation */}
        {confirmingCancel && onCancel && !isCancelled && policy.canCancel && (
          <div
            data-testid={`confirm-cancel-box-${reservation.id}`}
            className="rounded-lg border border-red-400/45 bg-red-950/35 p-3 space-y-2.5 text-xs"
          >
            <p className="text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                ¿Confirmas cancelar tu reserva <strong>{reservation.code}</strong>? Se liberarán
                los cupos y se notificará de manera <strong>urgente</strong> al administrador.
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid={`confirm-cancel-submit-${reservation.id}`}
                data-cursor-fx="fire"
                disabled={cancelling}
                onClick={() => {
                  setConfirmingCancel(false);
                  onCancel(reservation);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-500 text-white font-semibold hover:bg-red-400 disabled:opacity-50"
              >
                {cancelling ? 'Cancelando...' : 'Sí, cancelar y notificar'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-[#9AA59F] hover:text-[#F3EFE6]"
              >
                Volver
              </button>
            </div>
          </div>
        )}

        {/* Comprobante de pago adjunto / botón de carga */}
        {!isCancelled && (hasSafeReceipt || onReceiptUploaded) && (
          <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {hasSafeReceipt && reservation.paymentReceiptKind !== 'video' ? (
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="shrink-0 rounded overflow-hidden border border-[#D99B26]/40 hover:border-[#EAB344]"
                  title="Ver comprobante de pago"
                >
                  <img
                    src={resolvedReceipt.src || reservation.paymentReceiptUrl}
                    onError={resolvedReceipt.onError}
                    alt="Comprobante de pago"
                    className="w-10 h-10 object-cover"
                  />
                </button>
              ) : (
                <Receipt
                  className={`w-4 h-4 shrink-0 ${hasSafeReceipt ? 'text-[#3E9E6E]' : 'text-[#EAB344]'}`}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#F3EFE6]">
                  {hasSafeReceipt
                    ? 'Comprobante de pago adjunto'
                    : 'Sin comprobante de pago adjunto'}
                </p>
                <p className="text-[11px] text-[#9AA59F] truncate">
                  {hasSafeReceipt
                    ? reservation.paymentReceiptName || 'Listo para revisión del administrador'
                    : 'Sube tu captura para agilizar la verificación'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasSafeReceipt && (
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#181F1C] text-[11px] font-medium text-[#EAB344] hover:border-[#EAB344]"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  Ver
                </button>
              )}
              {onReceiptUploaded && reservation.paymentStatus !== 'Verificado' && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                    onChange={handleUploadReceiptFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-cursor-fx="fire"
                    disabled={uploadingReceipt}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#D99B26]/15 border border-[#D99B26]/45 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploadingReceipt
                      ? 'Subiendo...'
                      : hasSafeReceipt
                      ? 'Cambiar comprobante'
                      : 'Subir comprobante'}
                  </button>
                </>
              )}
            </div>
            {receiptError && <p className="w-full text-[11px] text-red-400">{receiptError}</p>}
          </div>
        )}

        {/* Historial de pagos registrados dentro de la misma reserva y factura */}
        {!isCancelled && orderedEntries.length > 0 && (
          <div
            data-testid={`qr-payment-history-${reservation.id}`}
            className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 px-3.5 py-2.5 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#EAB344]">
                Pagos en esta reserva ({orderedEntries.length}) · Factura {paySummary.invoiceNumber}
              </span>
              <span className="font-mono text-[#9AA59F] tabular-nums">
                Acumulado: <strong className="text-[#F3EFE6]">{formatCOP(paySummary.totalAccumulatedCOP)}</strong> / {formatCOP(paySummary.totalCOP)}
              </span>
            </div>
            <ul className="space-y-1.5">
              {orderedEntries.map((entry, idx) => {
                const orderLabel = formatPaymentOrderLabel(entry.paymentOrder || idx + 1);
                const statusBadge =
                  entry.verificationStatus === 'Rechazado'
                    ? { label: 'Rechazado', cls: 'text-red-300 border-red-400/40 bg-red-950/40' }
                    : entry.verificationStatus === 'Pendiente'
                    ? {
                        label: 'Por verificar',
                        cls: 'text-[#EAB344] border-[#D99B26]/40 bg-[#D99B26]/10',
                      }
                    : { label: 'Verificado', cls: 'text-[#6EE2A7] border-[#3E9E6E]/45 bg-[#0E1B15]' };
                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#F3EFE6]/8 bg-[#121715] px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#F3EFE6]">
                          {orderLabel} de <span className="font-mono">{formatCOP(entry.amountCOP)}</span>
                        </span>
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#9AA59F] font-mono truncate">
                        {[
                          entry.paymentChannel || '',
                          entry.reference ? `Ref. ${entry.reference}` : '',
                          entry.extraDonationCOP && entry.extraDonationCOP > 0
                            ? `Donación extra ${formatCOP(entry.extraDonationCOP)}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || entry.note || 'Registrado'}
                      </p>
                    </div>
                    <PaymentEntryReceiptThumb entry={entry} onOpen={setPreviewEntry} />
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Subir siguiente pago (2do, 3ro...) cuando queda saldo pendiente en la misma reserva */}
        {!isCancelled &&
          onReceiptUploaded &&
          (paySummary.canUploadAdditionalPayment || Boolean(additionalFeedback)) && (
            <div
              data-testid={`qr-additional-payment-panel-${reservation.id}`}
              className="rounded-xl border border-[#D99B26]/50 bg-[#19160E]/90 p-3.5 space-y-2.5"
            >
              {paySummary.canUploadAdditionalPayment && (
                <>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#EAB344]">
                      Subir {formatPaymentOrderActionLabel(paySummary.nextPaymentOrder)} · Saldo pendiente:{' '}
                      <span className="font-mono text-[#F3EFE6]">
                        {formatCOP(paySummary.remainingToPayCOP)}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#C2CCC6]">
                      Envía el saldo al <strong className="font-mono text-[#F3EFE6]">{EXPECTED_PAYMENT_PHONE}</strong> y sube la captura aquí. Se agrega a esta misma reserva y factura ({paySummary.invoiceNumber}), sin generar otra factura.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Canal de pago del siguiente comprobante">
                    {PAYMENT_CHANNEL_OPTIONS.map((ch) => {
                      const active = additionalChannel === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          aria-pressed={active}
                          disabled={uploadingAdditional}
                          onClick={() => setAdditionalChannel(ch.id)}
                          title={ch.shortHint}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-[#D99B26] bg-[#D99B26] text-[#0B0E0D]'
                              : 'border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#C2CCC6] hover:border-[#D99B26]/60'
                          }`}
                        >
                          {ch.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={additionalFileInputRef}
                      type="file"
                      data-testid={`qr-additional-payment-input-${reservation.id}`}
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadAdditionalPaymentFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      data-testid={`qr-additional-payment-btn-${reservation.id}`}
                      data-cursor-fx="fire"
                      disabled={uploadingAdditional}
                      onClick={() => additionalFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      {uploadingAdditional
                        ? `Verificando pago (${(additionalElapsedMs / 1000).toFixed(1)}s)...`
                        : `Subir ${formatPaymentOrderActionLabel(paySummary.nextPaymentOrder)}`}
                    </button>
                  </div>
                </>
              )}
              {additionalFeedback && (
                <p
                  data-testid={`qr-additional-payment-feedback-${reservation.id}`}
                  className="text-[11px] font-medium text-[#6EE2A7]"
                >
                  {additionalFeedback}
                </p>
              )}
              {additionalError && (
                <p
                  role="alert"
                  data-testid={`qr-additional-payment-error-${reservation.id}`}
                  className="text-[11px] font-medium text-red-300"
                >
                  {additionalError}
                </p>
              )}
            </div>
          )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {!isCancelled && canAccessComprobante ? (
            <>
              <button
                type="button"
                data-testid={`view-comprobante-btn-${reservation.id}`}
                onClick={() => {
                  setReceiptError('');
                  setComprobanteOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                Ver comprobante de pago
              </button>
              <button
                type="button"
                data-testid={`download-pdf-btn-${reservation.id}`}
                disabled={downloadingPdf}
                onClick={async () => {
                  setDownloadingPdf(true);
                  setReceiptError('');
                  try {
                    await downloadReservationReceiptPdf(reservation, {
                      expeditionDateISO,
                      origin: typeof window !== 'undefined' ? window.location.origin : '',
                      siteConfig,
                    });
                  } catch (err) {
                    setReceiptError(
                      err instanceof Error
                        ? err.message
                        : 'No se pudo descargar el comprobante de pago PDF.'
                    );
                  } finally {
                    setDownloadingPdf(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                {downloadingPdf ? 'Generando comprobante PDF...' : 'Descargar comprobante de pago PDF'}
              </button>
            </>
          ) : !isCancelled ? (
            <span
              data-testid={`invoice-pending-lock-${reservation.id}`}
              className="inline-flex items-center gap-1.5 text-xs text-[#9AA59F]"
            >
              <Lock className="w-3.5 h-3.5 text-[#EAB344] shrink-0" aria-hidden="true" />
              El comprobante de pago se envía y habilita al verificar el pago
            </span>
          ) : null}

          {onChangeEvent && !isCancelled && policy.canChangeEvent && (
            <button
              type="button"
              data-testid={`change-event-btn-${reservation.id}`}
              onClick={() => {
                setConfirmingCancel(false);
                onChangeEvent(reservation);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EAB344] hover:text-[#f5c869] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Cambiar a otro evento
            </button>
          )}

          {onCancel && !isCancelled && (
            <button
              type="button"
              data-testid={`cancel-reservation-btn-${reservation.id}`}
              data-cursor-fx="fire"
              aria-disabled={!policy.canCancel || undefined}
              disabled={cancelling}
              onClick={() => {
                if (!policy.canCancel) {
                  setConfirmingCancel(false);
                  setShowBlockedCancelNotice(true);
                  return;
                }
                setShowBlockedCancelNotice(false);
                setConfirmingCancel(true);
              }}
              title={
                policy.canCancel
                  ? `Cancelación habilitada solo con más de ${CANCELLATION_MIN_ADVANCE_DAYS} días de anticipación al evento`
                  : policy.reason
              }
              className={
                policy.canCancel
                  ? 'inline-flex items-center gap-1.5 text-xs font-medium text-red-300/90 hover:text-red-300 disabled:opacity-40 transition-colors'
                  : 'inline-flex items-center gap-1.5 text-xs font-medium text-[#9AA59F]/70 hover:text-[#EAB344] cursor-not-allowed transition-colors'
              }
            >
              {policy.canCancel ? (
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {cancelling
                ? 'Cancelando...'
                : policy.canCancel
                ? 'Cancelar reserva'
                : 'Cancelar reserva (no habilitada)'}
            </button>
          )}
        </div>
      </div>

      {previewOpen &&
        hasSafeReceipt &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa de comprobante de pago"
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/80 p-4"
            onClick={() => setPreviewOpen(false)}
          >
            <div
              className="relative max-w-2xl w-full rounded-2xl border border-[#F3EFE6]/15 bg-[#121715] p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#F3EFE6] truncate">
                  Comprobante · {reservation.code}
                </p>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
                  aria-label="Cerrar vista previa"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="rounded-xl overflow-hidden bg-black/60 flex items-center justify-center max-h-[75vh]">
                {reservation.paymentReceiptKind === 'video' ? (
                  <video
                    src={resolvedReceipt.src || reservation.paymentReceiptUrl}
                    controls
                    className="max-h-[70vh] w-full object-contain"
                  />
                ) : (
                  <img
                    src={resolvedReceipt.src || reservation.paymentReceiptUrl}
                    onError={resolvedReceipt.onError}
                    alt={`Comprobante de pago ${reservation.code}`}
                    className="max-h-[70vh] w-full object-contain"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {previewEntry &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Vista previa ${formatPaymentOrderLabel(previewEntry.paymentOrder)}`}
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/80 p-4"
            onClick={() => setPreviewEntry(null)}
          >
            <div
              className="relative max-w-2xl w-full rounded-2xl border border-[#F3EFE6]/15 bg-[#121715] p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#F3EFE6] truncate">
                  {formatPaymentOrderLabel(previewEntry.paymentOrder)} · {formatCOP(previewEntry.amountCOP)} · {reservation.code}
                </p>
                <button
                  type="button"
                  onClick={() => setPreviewEntry(null)}
                  className="p-1.5 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
                  aria-label="Cerrar vista previa"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="rounded-xl overflow-hidden bg-black/60 flex items-center justify-center max-h-[75vh]">
                <PaymentEntryPreviewMedia entry={previewEntry} />
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Real scannable QR Code (qrcode.react) */}
      <div
        data-testid={`qr-code-container-${reservation.id}`}
        data-qr-value={qrValue}
        className={`shrink-0 bg-[#F3EFE6] p-2.5 rounded-xl self-center sm:self-auto flex flex-col items-center gap-1.5 ${
          isCancelled ? 'opacity-40 grayscale' : ''
        }`}
      >
        <QRCodeSVG
          value={qrValue || reservation.code}
          size={132}
          level="M"
          marginSize={2}
          bgColor="#F3EFE6"
          fgColor="#0B0E0D"
          title={`Código QR del pase ${reservation.code}`}
          role="img"
          aria-label={`Código QR del pase ${reservation.code}`}
        />
        {!isCancelled &&
          (paySummary.isFullyPaid ||
            reservation.paymentStatus === 'Verificado' ||
            reservation.status === 'Pagada') && (
            <span
              data-testid={`qr-payment-status-inside-${reservation.id}`}
              className="w-full text-center rounded-md border border-[#3E9E6E] bg-[#DCF4E7] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#136F47]"
            >
              {paySummary.hasAbono ? 'ABONO VALIDADO' : 'PAGO VALIDADO'}
            </span>
          )}
      </div>
      <ComprobantePreviewModal
        open={comprobanteOpen}
        reservation={reservation}
        expeditionDateISO={expeditionDateISO}
        siteConfig={siteConfig}
        onClose={() => setComprobanteOpen(false)}
      />
      <ImageCropModal
        pending={pendingCrop}
        defaultAspect="original"
        title="Visualizar y recortar comprobante"
        uploading={uploadingReceipt}
        onCancel={closePendingCrop}
        onConfirm={(res) => void uploadReceiptPayload(res)}
      />
    </article>
  );
}

