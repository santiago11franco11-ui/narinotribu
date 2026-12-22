import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  Banknote,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  FileSpreadsheet,
  HeartHandshake,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { tribuApi } from '../../utils/api';
import {
  canWriteToCloud,
  recordAdminTombstoneInCloud,
  saveInquiryToCloud,
  saveOrderToCloud,
  saveReservationToCloud,
  useResolvedReceiptUrl,
} from '../../utils/cloudStore';
import { isCloudReceiptRef } from '../../utils/cloudSyncHelpers';
import { ComprobantePreviewModal } from '../ComprobantePreviewModal';
import {
  buildAbonoReminderWhatsappText,
  buildInvoiceWhatsappText,
  buildPaymentNotFoundWhatsappText,
  computeReservationPaymentSummary,
  formatPaymentOrderLabel,
  isReservationReceiptUnlocked,
  validatePaymentEntryInput,
} from '../../utils/paymentLedger';
import { computeBillingCountersSummary, formatSequentialInvoiceNumber } from '../../utils/invoiceSequence';
import { matchesInvoiceOrRecordSearch } from '../../utils/receiptValidation';
import { getReservationTravelerIdentity } from '../../utils/qrCheckInLogic';
import { downloadOrderReceiptPdf, downloadReservationReceiptPdf } from '../../utils/pdfReceipt';
import {
  buildExcelXlsxBytes,
  buildPaymentExcelSheets,
  triggerBrowserDownload,
} from '../../utils/spreadsheetExport';
import {
  buildWhatsAppUrl,
  computeAdminMetrics,
  computeDonationMetrics,
  formatCOP,
  formatDepartureDisplayDate,
  formatDonationAmount,
  getInquiryAttachments,
  getTerritoryDonationTypes,
  isSafeMediaUrl,
  MAX_DONATION_TYPES,
  normalizeDonationCurrency,
  normalizeDonationTypes,
  parseDonationAmount,
  REFUND_METHODS,
  validateReservationRefundInput,
} from '../../utils/tribuLogic';
import type {
  DonationCurrency,
  DonationPaymentStatus,
  Expedition,
  Inquiry,
  Order,
  OrderStatus,
  PaymentEntryKind,
  PaymentVerificationStatus,
  Product,
  RefundMethod,
  Reservation,
  ReservationStatus,
  SiteConfig,
} from '../../types/tribu';

function toLocalDateTimeInput(date = new Date()): string {
  const tzOffsetMs = date.getTimezoneOffset() * 60_000;
  const local = new Date(date.getTime() - tzOffsetMs);
  return local.toISOString().slice(0, 16);
}

function hasReservationReceipt(r: Reservation | null | undefined): boolean {
  if (!r) return false;
  return (
    (Boolean(r.paymentReceiptUrl) && isSafeMediaUrl(r.paymentReceiptUrl!)) ||
    isCloudReceiptRef(r.paymentReceiptCloudUrl)
  );
}

function AdminReceiptViewerMedia({
  reservation,
  zoomed,
  onToggleZoom,
}: {
  reservation: Reservation;
  zoomed: boolean;
  onToggleZoom: () => void;
}) {
  const resolved = useResolvedReceiptUrl(
    reservation.paymentReceiptUrl,
    reservation.paymentReceiptCloudUrl
  );
  const src = resolved.src || reservation.paymentReceiptUrl;
  if (reservation.paymentReceiptKind === 'video') {
    return (
      <video
        src={src}
        controls
        className="max-h-[60vh] w-full object-contain"
      />
    );
  }
  return (
    <img
      src={src}
      onError={resolved.onError}
      alt={`Comprobante de pago ${reservation.code}`}
      onClick={onToggleZoom}
      className={
        zoomed
          ? 'w-auto max-w-none cursor-zoom-out mx-auto'
          : 'max-h-[60vh] w-full object-contain cursor-zoom-in'
      }
    />
  );
}

function AdminPaymentEntryViewerMedia({
  entry,
}: {
  entry: import('../../types/tribu').ReservationPaymentEntry;
}) {
  const resolved = useResolvedReceiptUrl(entry.receiptUrl, entry.receiptCloudUrl);
  const src = resolved.src || entry.receiptUrl;
  if (entry.receiptKind === 'video') {
    return (
      <video
        src={src}
        controls
        className="max-h-[60vh] w-full object-contain"
      />
    );
  }
  return (
    <img
      src={src}
      onError={resolved.onError}
      alt={entry.receiptName || formatPaymentOrderLabel(entry.paymentOrder)}
      className="max-h-[60vh] w-full object-contain"
    />
  );
}

interface AdminFinanceTabProps {
  reservations: Reservation[];
  orders: Order[];
  inquiries: Inquiry[];
  siteConfig?: SiteConfig;
  canEditDonationTypes?: boolean;
  onSiteConfigUpdated?: (cfg: SiteConfig) => void;
  onReservationsUpdated: (reservations: Reservation[], expeditions: Expedition[]) => void;
  onOrdersUpdated: (orders: Order[], products: Product[]) => void;
  onInquiriesUpdated: (inquiries: Inquiry[]) => void;
}

export function AdminFinanceTab({
  reservations,
  orders,
  inquiries,
  siteConfig,
  canEditDonationTypes = false,
  onSiteConfigUpdated,
  onReservationsUpdated,
  onOrdersUpdated,
  onInquiriesUpdated,
}: AdminFinanceTabProps) {
  const [resFilter, setResFilter] = useState<'Todas' | ReservationStatus>('Todas');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [inspectingReceipt, setInspectingReceipt] = useState<Reservation | null>(null);
  const [inspectingPaymentEntry, setInspectingPaymentEntry] = useState<{
    reservation: Reservation;
    entry: import('../../types/tribu').ReservationPaymentEntry;
  } | null>(null);
  const [inspectingOrderReceipt, setInspectingOrderReceipt] = useState<Order | null>(null);
  const [receiptZoomed, setReceiptZoomed] = useState(false);
  const [confirmingDeleteReceipt, setConfirmingDeleteReceipt] = useState(false);
  const [pendingDeleteReservation, setPendingDeleteReservation] = useState<Reservation | null>(null);
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState<Order | null>(null);
  const [pendingDeleteInquiry, setPendingDeleteInquiry] = useState<Inquiry | null>(null);
  const [pendingRefundReservation, setPendingRefundReservation] = useState<Reservation | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundMethodInput, setRefundMethodInput] = useState<RefundMethod>('Transferencia bancaria');
  const [refundNoteInput, setRefundNoteInput] = useState('');
  const [refundFormError, setRefundFormError] = useState('');
  const [lastWhatsappNotice, setLastWhatsappNotice] = useState<{
    label: string;
    url: string;
  } | null>(null);
  const [pendingPaymentReservation, setPendingPaymentReservation] = useState<Reservation | null>(null);
  const [payKindInput, setPayKindInput] = useState<PaymentEntryKind>('abono');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [paySentAtInput, setPaySentAtInput] = useState(() => toLocalDateTimeInput());
  const [payRefInput, setPayRefInput] = useState('');
  const [payNoteInput, setPayNoteInput] = useState('');
  const [payFormError, setPayFormError] = useState('');
  const [previewComprobante, setPreviewComprobante] = useState<{
    reservation?: Reservation;
    order?: Order;
  } | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  // Donation inspection, inline amount edit & admin-only donation types editor
  const [inspectingDonation, setInspectingDonation] = useState<{
    inquiry: Inquiry;
    photoIdx: number;
  } | null>(null);
  const [donationPhotoZoomed, setDonationPhotoZoomed] = useState(false);
  const [editingDonationId, setEditingDonationId] = useState<string | null>(null);
  const [editDonationAmount, setEditDonationAmount] = useState('');
  const [editDonationCurrency, setEditDonationCurrency] = useState<DonationCurrency>('COP');
  const [editDonationError, setEditDonationError] = useState('');
  const [managingDonationTypes, setManagingDonationTypes] = useState(false);
  const [newDonationTypeInput, setNewDonationTypeInput] = useState('');
  const [savingDonationTypes, setSavingDonationTypes] = useState(false);
  const [donationTypesError, setDonationTypesError] = useState('');

  const metrics = computeAdminMetrics({ reservations, orders });
  const billingSummary = computeBillingCountersSummary(reservations, orders);
  const donationMetrics = computeDonationMetrics(inquiries);
  const donationInquiries = inquiries.filter((i) => i.source === 'territorio');
  const supportInquiries = inquiries.filter((i) => i.source !== 'territorio');
  const donationTypes = getTerritoryDonationTypes(siteConfig?.territory);
  const showDonationTypesManager = Boolean(
    canEditDonationTypes && siteConfig && onSiteConfigUpdated
  );

  const pendingPaymentQueueCount = reservations.filter((r) => r.status === 'Pendiente de pago').length;
  const cancelledReservationsCount = metrics.cancelledReservationsCount;
  const pendingOrdersQueueCount = orders.filter(
    (o) => o.status !== 'Cancelado' && o.paymentStatus !== 'Verificado'
  ).length;
  const totalVerificationQueueCount =
    pendingPaymentQueueCount + pendingOrdersQueueCount + donationMetrics.pendingCount;
  const totalVerifiedRevenueWithDonationsCOP =
    metrics.verifiedRevenueCOP + donationMetrics.verifiedCOP;
  const totalPendingRevenueWithDonationsCOP =
    metrics.pendingRevenueCOP + donationMetrics.pendingCOP;

  const filteredReservations = (
    resFilter === 'Todas' ? reservations : reservations.filter((r) => r.status === resFilter)
  ).filter((r) => {
    if (!invoiceSearch.trim()) return true;
    const summary = computeReservationPaymentSummary(r);
    const seqFormatted = formatSequentialInvoiceNumber(r.invoiceSequence);
    return matchesInvoiceOrRecordSearch(invoiceSearch, [
      r.code,
      summary.invoiceNumber,
      r.invoiceNumber,
      seqFormatted,
      r.invoiceSequence,
      r.purchaseNumber,
      r.receiptReference,
      r.receiptValidation?.referenceNumber,
      r.paymentReference,
      r.fullName,
      r.documentId,
      r.expeditionTitle,
      ...(Array.isArray(r.paymentEntries)
        ? r.paymentEntries.flatMap((entry) => [entry.invoiceNumber, entry.reference])
        : []),
    ]);
  });

  const filteredOrders = orders.filter((ord) => {
    if (!invoiceSearch.trim()) return true;
    const seqFormatted = formatSequentialInvoiceNumber(ord.invoiceSequence);
    return matchesInvoiceOrRecordSearch(invoiceSearch, [
      ord.orderNumber,
      ord.invoiceNumber,
      seqFormatted,
      ord.invoiceSequence,
      ord.purchaseNumber,
      ord.receiptReference,
      ord.paymentReference,
      ord.customerName,
      ord.email,
    ]);
  });

  const filteredDonations = donationInquiries.filter((inq) => {
    if (!invoiceSearch.trim()) return true;
    return matchesInvoiceOrRecordSearch(invoiceSearch, [
      inq.id,
      inq.name,
      inq.email,
      inq.topic,
      inq.organization,
      ...(Array.isArray(inq.receiptReferences) ? inq.receiptReferences : []),
      ...(Array.isArray(inq.attachments) ? inq.attachments.map((a) => a.referenceNumber) : []),
    ]);
  });

  const openRefundModal = (reservation: Reservation) => {
    setErrorMsg('');
    setRefundFormError('');
    setRefundAmountInput(String(Math.max(0, Math.round(reservation.totalCOP || 0))));
    setRefundMethodInput(reservation.refundMethod || 'Transferencia bancaria');
    setRefundNoteInput(reservation.refundNote || '');
    setPendingRefundReservation(reservation);
  };

  const openPaymentLedgerModal = (reservation: Reservation) => {
    const summary = computeReservationPaymentSummary(reservation);
    const remaining = Math.max(0, summary.remainingBalanceCOP || reservation.totalCOP || 0);
    setErrorMsg('');
    setPayFormError('');
    setPayKindInput(summary.hasAbono ? 'abono' : 'pago_completo');
    setPayAmountInput(remaining > 0 ? String(remaining) : '');
    setPaySentAtInput(toLocalDateTimeInput());
    setPayRefInput(
      reservation.receiptReference ||
        reservation.receiptValidation?.referenceNumber ||
        reservation.paymentReference ||
        ''
    );
    setPayNoteInput('');
    setPendingPaymentReservation(reservation);
  };

  const handleReviewPaymentEntry = async (
    reservation: Reservation,
    entry: import('../../types/tribu').ReservationPaymentEntry,
    action: 'verify' | 'reject'
  ) => {
    setBusyId(reservation.id);
    setFeedback('');
    setErrorMsg('');
    setLastWhatsappNotice(null);
    try {
      const res = await tribuApi.adminReviewReservationPaymentEntry(reservation.id, entry.id, {
        action,
      });
      onReservationsUpdated(res.reservations, res.expeditions);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      const orderText = formatPaymentOrderLabel(entry.paymentOrder);
      if (action === 'verify') {
        const updated = res.reservation;
        const sum = computeReservationPaymentSummary(updated);
        const waText = buildInvoiceWhatsappText(updated, sum, res.paymentEntry);
        const waUrl = buildWhatsAppUrl(updated.emergencyPhone, waText, 2400);
        if (waUrl) {
          setLastWhatsappNotice({
            label: `Enviar factura ${sum.invoiceNumber} por WhatsApp a ${updated.fullName}`,
            url: waUrl,
          });
        }
        setFeedback(
          `${orderText} (${formatCOP(entry.amountCOP)}) verificado en la factura ${sum.invoiceNumber}. Total verificado: ${formatCOP(sum.verifiedPaidAmountCOP)} / ${formatCOP(sum.totalCOP)}.`
        );
      } else {
        setFeedback(
          `${orderText} (${formatCOP(entry.amountCOP)}) rechazado. El cliente podrá volver a subir un comprobante válido.`
        );
      }
      setInspectingPaymentEntry(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo procesar la revisión del pago.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPaymentLedger = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingPaymentReservation) return;
    const target = pendingPaymentReservation;
    const check = validatePaymentEntryInput({
      amountCOP: payKindInput === 'no_existe_cancelacion' ? payAmountInput || '0' : payAmountInput,
      sentAt: paySentAtInput,
      kind: payKindInput,
      reference: payRefInput,
      note: payNoteInput,
    });
    if (!check.ok) {
      setPayFormError(check.error || 'Verifica los datos del pago.');
      return;
    }

    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    setLastWhatsappNotice(null);
    setPayFormError('');
    try {
      const res = await tribuApi.adminRecordReservationPayment(target.id, {
        amountCOP: check.amountCOP,
        sentAt: check.sentAt,
        kind: check.kind,
        reference: check.reference,
        note: check.note,
      });
      onReservationsUpdated(res.reservations, res.expeditions);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      setPendingPaymentReservation(null);
      const updated = res.reservation;
      const summary = computeReservationPaymentSummary(updated);
      const recipientsLabel =
        res.emailNotification?.toEmails && res.emailNotification.toEmails.length > 0
          ? res.emailNotification.toEmails.join(', ')
          : updated.email;

      if (check.kind === 'no_existe_cancelacion') {
        const waText = buildPaymentNotFoundWhatsappText(updated, check.note || check.reference);
        const waUrl = buildWhatsAppUrl(updated.emergencyPhone, waText, 2400);
        if (waUrl) {
          setLastWhatsappNotice({
            label: `Notificar por WhatsApp a ${updated.fullName} (pago no existe / cancelación)`,
            url: waUrl,
          });
        }
        setResFilter('Cancelada');
        setFeedback(
          `Pago inexistente / cancelación registrada para ${updated.code}. Cupos liberados y notificación enviada a: ${recipientsLabel}.`
        );
      } else {
        const waText = buildInvoiceWhatsappText(updated, summary, res.paymentEntry);
        const waUrl = buildWhatsAppUrl(updated.emergencyPhone, waText, 2400);
        if (waUrl) {
          setLastWhatsappNotice({
            label: `Enviar factura ${summary.invoiceNumber} por WhatsApp a ${updated.fullName}`,
            url: waUrl,
          });
        }
        const invoiceLine =
          check.kind === 'abono'
            ? `Abono de ${formatCOP(check.amountCOP)} registrado para ${updated.code}. Factura ${summary.invoiceNumber} generada (saldo pendiente: ${formatCOP(
                summary.remainingBalanceCOP
              )} · límite ${summary.deadlineDateLabel}).`
            : `Pago completo de ${formatCOP(check.amountCOP)} registrado para ${updated.code}. Factura ${summary.invoiceNumber} emitida.`;
        setFeedback(`${invoiceLine} Correo enviado a: ${recipientsLabel}.`);
      }
    } catch (err) {
      setPayFormError(
        err instanceof Error ? err.message : 'No se pudo registrar el movimiento de pago.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAbonoReminder = async (reservation: Reservation) => {
    setBusyId(reservation.id);
    setFeedback('');
    setErrorMsg('');
    setLastWhatsappNotice(null);
    try {
      const res = await tribuApi.adminSendAbonoReminder(reservation.id);
      onReservationsUpdated(res.reservations, []);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      const updated = res.reservation;
      const summary = computeReservationPaymentSummary(updated);
      const recipientsLabel =
        res.emailNotification?.toEmails && res.emailNotification.toEmails.length > 0
          ? res.emailNotification.toEmails.join(', ')
          : updated.email;
      const waText = buildAbonoReminderWhatsappText(updated, summary);
      const waUrl = buildWhatsAppUrl(updated.emergencyPhone, waText, 2400);
      if (waUrl) {
        setLastWhatsappNotice({
          label: `Enviar recordatorio de saldo (8 días / límite 3 días) por WhatsApp a ${updated.fullName}`,
          url: waUrl,
        });
      }
      setFeedback(
        `Recordatorio de saldo de abono (${formatCOP(summary.remainingBalanceCOP)}) enviado por correo a: ${recipientsLabel}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo enviar el recordatorio de abono.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExportGeneralPaymentsExcel = () => {
    const sheets = buildPaymentExcelSheets({ reservations });
    const bytes = buildExcelXlsxBytes(sheets);
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(
      bytes as unknown as BlobPart,
      `NarinoTribu_Pagos_General_${dateStamp}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  };

  const handleReservationPatch = async (
    id: string,
    patch: {
      status?: ReservationStatus;
      paymentStatus?: PaymentVerificationStatus;
      cancellationReason?: string;
      refundAmountCOP?: number;
      refundMethod?: RefundMethod;
      refundNote?: string;
      reactivate?: boolean;
    },
    msg: string
  ) => {
    setBusyId(id);
    setFeedback('');
    setErrorMsg('');
    setLastWhatsappNotice(null);
    try {
      const res = await tribuApi.adminUpdateReservation(id, patch);
      onReservationsUpdated(res.reservations, res.expeditions);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      if (res.emailNotification?.type === 'payment_verified') {
        const recipients =
          res.emailNotification.toEmails && res.emailNotification.toEmails.length > 0
            ? res.emailNotification.toEmails.join(', ')
            : res.emailNotification.toEmail;
        const emailSuffix =
          res.emailNotification.deliveryMode === 'email'
            ? ` Factura de viaje enviada al correo de: ${recipients}.`
            : ` Factura de viaje registrada para ${recipients} (configura RESEND_API_KEY en Secretos para entrega directa al correo).`;
        setFeedback(`${msg}${emailSuffix}`);
      } else if (res.emailNotification?.type === 'payment_not_found_cancelled') {
        const recipients =
          res.emailNotification.toEmails && res.emailNotification.toEmails.length > 0
            ? res.emailNotification.toEmails.join(', ')
            : res.emailNotification.toEmail;
        setFeedback(`${msg} Aviso de cancelación generado para ${recipients}.`);
      } else {
        setFeedback(msg);
      }
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo actualizar la reserva.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRefundReservation = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingRefundReservation) return;
    const target = pendingRefundReservation;
    const maxAllowedCOP = Math.max(target.totalCOP || 0, target.previousTotalCOP || 0);
    const check = validateReservationRefundInput({
      amountCOP: refundAmountInput,
      maxAllowedCOP,
      method: refundMethodInput,
      note: refundNoteInput,
    });
    if (!check.ok) {
      setRefundFormError(check.error || 'Verifica los datos de la devolución.');
      return;
    }

    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    setRefundFormError('');
    try {
      const reasonText = `Devolución de dinero (${formatCOP(check.amountCOP)} · ${check.method})${
        check.note ? ` — ${check.note}` : ''
      }`;
      const res = await tribuApi.adminUpdateReservation(target.id, {
        status: 'Cancelada',
        paymentStatus: 'Reembolsado',
        refundAmountCOP: check.amountCOP,
        refundMethod: check.method,
        refundNote: check.note,
        cancellationReason: reasonText,
      });
      onReservationsUpdated(res.reservations, res.expeditions);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      setPendingRefundReservation(null);
      setResFilter('Cancelada');
      setFeedback(
        `Devolución de ${formatCOP(check.amountCOP)} registrada para ${target.code} (${target.fullName}). Guardada en la pestaña Cancelada.`
      );
    } catch (err) {
      setRefundFormError(
        err instanceof Error ? err.message : 'No se pudo registrar la devolución de dinero.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteReservation = async () => {
    if (!pendingDeleteReservation) return;
    const target = pendingDeleteReservation;
    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminDeleteReservation(target.id);
      onReservationsUpdated(res.reservations, res.expeditions);
      if (canWriteToCloud()) {
        void recordAdminTombstoneInCloud('reservations', target.id);
      }
      setPendingDeleteReservation(null);
      setFeedback(`Registro ${target.code} (${target.fullName}) eliminado completamente.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteReceipt = async (target: Reservation) => {
    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminDeleteReservationReceipt(target.id);
      onReservationsUpdated(res.reservations, []);
      if (canWriteToCloud() && res.reservation) {
        void saveReservationToCloud(res.reservation);
      }
      setConfirmingDeleteReceipt(false);
      setInspectingReceipt(null);
      setFeedback(`Comprobante de pago eliminado de la reserva ${target.code}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el comprobante.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!pendingDeleteOrder) return;
    const target = pendingDeleteOrder;
    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminDeleteOrder(target.id);
      onOrdersUpdated(res.orders, res.products);
      if (canWriteToCloud()) {
        void recordAdminTombstoneInCloud('orders', target.id);
      }
      setPendingDeleteOrder(null);
      setFeedback(`Pedido ${target.orderNumber} (${target.customerName}) eliminado manualmente.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el pedido.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOrderPatch = async (
    id: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentVerificationStatus },
    msg: string
  ) => {
    setBusyId(id);
    setFeedback('');
    try {
      const res = await tribuApi.adminUpdateOrder(id, patch);
      onOrdersUpdated(res.orders, res.products);
      if (canWriteToCloud() && res.order) {
        void saveOrderToCloud(res.order);
      }
      setFeedback(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleInquiry = async (id: string, resolved: boolean) => {
    setBusyId(id);
    try {
      const res = await tribuApi.adminUpdateInquiry(id, resolved);
      onInquiriesUpdated(res.inquiries);
      const updated = res.inquiries.find((i) => i.id === id);
      if (canWriteToCloud() && updated) {
        void saveInquiryToCloud(updated);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDonationStatusPatch = async (
    inq: Inquiry,
    nextStatus: DonationPaymentStatus
  ) => {
    setBusyId(inq.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminUpdateInquiry(inq.id, {
        donationPaymentStatus: nextStatus,
      });
      onInquiriesUpdated(res.inquiries);
      if (canWriteToCloud() && res.inquiry) {
        void saveInquiryToCloud(res.inquiry);
      }
      if (inspectingDonation && inspectingDonation.inquiry.id === inq.id && res.inquiry) {
        setInspectingDonation({ ...inspectingDonation, inquiry: res.inquiry });
      }
      if (nextStatus === 'Verificado') {
        const amtLabel = inq.donationAmount
          ? ` (${formatDonationAmount(inq.donationAmount, inq.donationCurrency)})`
          : '';
        setFeedback(
          `Donación de ${inq.name}${amtLabel} verificada y registrada en la cuenta.`
        );
      } else if (nextStatus === 'Rechazado') {
        setFeedback(`Donación de ${inq.name} marcada como rechazada.`);
      } else {
        setFeedback(`Donación de ${inq.name} devuelta a estado Pendiente.`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado de la donación.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const startEditingDonationAmount = (inq: Inquiry) => {
    setEditingDonationId(inq.id);
    setEditDonationAmount(inq.donationAmount ? String(inq.donationAmount) : '');
    setEditDonationCurrency(normalizeDonationCurrency(inq.donationCurrency));
    setEditDonationError('');
    setErrorMsg('');
  };

  const handleSaveDonationAmount = async (inq: Inquiry) => {
    const parsed = parseDonationAmount(editDonationAmount, editDonationCurrency);
    if (!parsed.ok) {
      setEditDonationError(parsed.error || 'Ingresa una cantidad válida.');
      return;
    }
    setBusyId(inq.id);
    setEditDonationError('');
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminUpdateInquiry(inq.id, {
        donationAmount: parsed.amount === undefined ? null : parsed.amount,
        donationCurrency: editDonationCurrency,
      });
      onInquiriesUpdated(res.inquiries);
      if (canWriteToCloud() && res.inquiry) {
        void saveInquiryToCloud(res.inquiry);
      }
      if (inspectingDonation && inspectingDonation.inquiry.id === inq.id && res.inquiry) {
        setInspectingDonation({ ...inspectingDonation, inquiry: res.inquiry });
      }
      setEditingDonationId(null);
      setFeedback(
        parsed.amount !== undefined
          ? `Monto de la donación de ${inq.name} actualizado a ${formatDonationAmount(
              parsed.amount,
              editDonationCurrency
            )}.`
          : `Monto de la donación de ${inq.name} limpiado.`
      );
    } catch (err) {
      setEditDonationError(
        err instanceof Error ? err.message : 'No se pudo modificar el monto de la donación.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePersistDonationTypes = async (nextTypes: string[], feedbackText: string) => {
    if (!siteConfig || !onSiteConfigUpdated) return;
    const cleaned = normalizeDonationTypes(nextTypes);
    if (cleaned.length === 0) {
      setDonationTypesError('Debe quedar al menos una opción de tipo de donación.');
      return;
    }
    setSavingDonationTypes(true);
    setDonationTypesError('');
    setFeedback('');
    try {
      const { siteConfig: updated } = await tribuApi.adminUpdateSiteConfig({
        territory: {
          ...siteConfig.territory,
          donationTypes: cleaned,
        },
      });
      onSiteConfigUpdated(updated);
      setFeedback(feedbackText);
    } catch (err) {
      setDonationTypesError(
        err instanceof Error ? err.message : 'No se pudieron guardar los tipos de donación.'
      );
    } finally {
      setSavingDonationTypes(false);
    }
  };

  const handleAddDonationType = async () => {
    const trimmed = newDonationTypeInput.replace(/\s+/g, ' ').trim();
    if (!trimmed) {
      setDonationTypesError('Escribe el nombre del tipo de donación que deseas agregar.');
      return;
    }
    if (
      donationTypes.some(
        (item) => item.toLocaleLowerCase('es-CO') === trimmed.toLocaleLowerCase('es-CO')
      )
    ) {
      setDonationTypesError('Ese tipo de donación ya existe en la lista.');
      return;
    }
    if (donationTypes.length >= MAX_DONATION_TYPES) {
      setDonationTypesError(`Máximo ${MAX_DONATION_TYPES} tipos de donación permitidos.`);
      return;
    }
    await handlePersistDonationTypes(
      [...donationTypes, trimmed],
      `Tipo de donación "${trimmed}" agregado.`
    );
    setNewDonationTypeInput('');
  };

  const handleRemoveDonationType = async (itemToRemove: string) => {
    const nextList = donationTypes.filter((item) => item !== itemToRemove);
    if (nextList.length === 0) {
      setDonationTypesError('Debe quedar al menos una opción disponible.');
      return;
    }
    await handlePersistDonationTypes(nextList, `Tipo de donación "${itemToRemove}" eliminado.`);
  };

  const handleConfirmDeleteInquiry = async () => {
    if (!pendingDeleteInquiry) return;
    const target = pendingDeleteInquiry;
    setBusyId(target.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await tribuApi.adminDeleteInquiry(target.id);
      onInquiriesUpdated(res.inquiries);
      if (canWriteToCloud()) {
        void recordAdminTombstoneInCloud('inquiries', target.id);
      }
      setPendingDeleteInquiry(null);
      if (inspectingDonation?.inquiry.id === target.id) {
        setInspectingDonation(null);
      }
      setFeedback(
        target.source === 'territorio'
          ? `Donación de ${target.name} eliminada correctamente.`
          : `Mensaje de ${target.name} eliminado correctamente.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-10">
      {/* KPI Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
          <p className="text-xs text-[#9AA59F]">Pagos verificados en cuenta</p>
          <p
            data-testid="admin-verified-revenue"
            className="font-mono text-2xl font-bold text-[#3E9E6E] tabular-nums"
          >
            {formatCOP(totalVerifiedRevenueWithDonationsCOP)}
          </p>
          {(donationMetrics.verifiedCOP > 0 || donationMetrics.verifiedUSD > 0) && (
            <p
              data-testid="admin-verified-donations-kpi-sub"
              className="text-[11px] font-mono text-[#3E9E6E]/90 tabular-nums"
            >
              Incluye donaciones: {donationMetrics.verifiedCOP > 0 ? formatDonationAmount(donationMetrics.verifiedCOP, 'COP') : ''}
              {donationMetrics.verifiedCOP > 0 && donationMetrics.verifiedUSD > 0 ? ' · ' : ''}
              {donationMetrics.verifiedUSD > 0 ? formatDonationAmount(donationMetrics.verifiedUSD, 'USD') : ''}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#9AA59F]">Por verificar</p>
            {totalVerificationQueueCount > 0 && (
              <span
                data-testid="admin-pending-verification-kpi-badge"
                className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-red-500 text-white font-mono text-[10px] font-bold tabular-nums"
              >
                {totalVerificationQueueCount}
              </span>
            )}
          </div>
          <p className="font-mono text-2xl font-bold text-[#EAB344] tabular-nums">
            {formatCOP(totalPendingRevenueWithDonationsCOP)}
          </p>
          <p className="text-[11px] text-[#9AA59F]">
            {totalVerificationQueueCount === 0
              ? 'Sin pagos en cola'
              : `${totalVerificationQueueCount} ${
                  totalVerificationQueueCount === 1
                    ? 'pago en cola de verificación'
                    : 'pagos en cola de verificación'
                }`}
            {donationMetrics.pendingUSD > 0
              ? ` · + ${formatDonationAmount(donationMetrics.pendingUSD, 'USD')}`
              : ''}
          </p>
        </div>
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
          <p className="text-xs text-[#9AA59F]">Compras / Facturas</p>
          <p
            data-testid="admin-billing-counters-kpi"
            className="font-mono text-2xl font-bold text-[#EAB344] tabular-nums"
          >
            {billingSummary.totalPurchases} / {billingSummary.totalInvoices}
          </p>
          <p className="text-[11px] text-[#9AA59F]">
            Próxima factura: N.º {String(billingSummary.nextInvoiceNumber).padStart(4, '0')}
          </p>
        </div>
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
          <p className="text-xs text-[#9AA59F]">Reservas activas / cupos</p>
          <p className="font-mono text-2xl font-bold text-[#F3EFE6] tabular-nums">
            {metrics.activeReservationsCount} · {metrics.totalBookedSpots} cupos
          </p>
        </div>
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-1">
          <p className="text-xs text-[#9AA59F]">Cancelaciones registradas</p>
          <p
            data-testid="admin-cancelled-count"
            className="font-mono text-2xl font-bold text-red-400 tabular-nums"
          >
            {metrics.cancelledReservationsCount}
          </p>
          {metrics.refundedReservationsCount > 0 && (
            <p
              data-testid="admin-refunded-kpi-summary"
              className="text-[11px] text-[#EAB344] font-mono tabular-nums"
            >
              Devoluciones: {metrics.refundedReservationsCount} · {formatCOP(metrics.refundedTotalCOP)}
            </p>
          )}
        </div>
      </div>

      {/* Buscador global de facturas, códigos de reserva y números de comprobante */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-xl">
          <Search
            className="w-4 h-4 text-[#9AA59F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="admin-invoice-search-input"
            value={invoiceSearch}
            onChange={(e) => setInvoiceSearch(e.target.value)}
            placeholder="Buscar factura por N.º, código de reserva, comprobante o cliente..."
            aria-label="Buscar factura por número, código de reserva o comprobante"
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] pl-10 pr-9 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/70 focus:outline-none focus:border-[#D99B26]/65 transition-colors"
          />
          {invoiceSearch.trim() && (
            <button
              type="button"
              data-testid="admin-invoice-search-clear"
              onClick={() => setInvoiceSearch('')}
              aria-label="Limpiar búsqueda de facturas"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#9AA59F] hover:text-[#F3EFE6] transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {invoiceSearch.trim() && (
          <p
            data-testid="admin-invoice-search-summary"
            className="text-xs font-mono text-[#EAB344] whitespace-nowrap"
          >
            {filteredReservations.length} reservas · {filteredOrders.length} pedidos ·{' '}
            {filteredDonations.length} donaciones
          </p>
        )}
      </div>

      {feedback && (
        <div
          data-testid="admin-finance-feedback"
          className="rounded-lg border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-2.5 text-xs text-[#F3EFE6] space-y-2"
        >
          <p>{feedback}</p>
          {lastWhatsappNotice && (
            <a
              data-testid="admin-finance-whatsapp-notice"
              href={lastWhatsappNotice.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3E9E6E]/55 bg-[#0F241A] px-3 py-1.5 text-xs font-semibold text-[#6ee7b7] hover:bg-[#173628] transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              {lastWhatsappNotice.label}
            </a>
          )}
        </div>
      )}

      {errorMsg &&
        !pendingDeleteReservation &&
        !pendingRefundReservation &&
        !pendingPaymentReservation && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-950/35 px-4 py-2.5 text-xs text-red-200"
        >
          {errorMsg}
        </div>
      )}

      {/* Listado de Reservas, Pagos y Cancelaciones */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[#F3EFE6] flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
            Personas agendadas en expediciones ({reservations.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="admin-finance-export-payments-excel"
              onClick={handleExportGeneralPaymentsExcel}
              disabled={reservations.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Excel Pagos (.xlsx)
            </button>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar reservas por estado">
              {(['Todas', 'Pendiente de pago', 'Pagada', 'Cancelada'] as const).map((st) => {
                const queueCount = st === 'Pendiente de pago' ? pendingPaymentQueueCount : 0;
                const cancelledCount = st === 'Cancelada' ? cancelledReservationsCount : 0;
                const isSelected = resFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setResFilter(st)}
                    aria-pressed={isSelected}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      isSelected
                        ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                        : 'border border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
                    }`}
                  >
                    <span>{st}</span>
                    {queueCount > 0 && (
                      <span
                        data-testid="admin-filter-badge-pendiente"
                        aria-label={`${queueCount} en cola`}
                        className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full font-mono text-[10px] font-bold tabular-nums ${
                          isSelected ? 'bg-[#0B0E0D] text-[#EAB344]' : 'bg-red-500 text-white'
                        }`}
                      >
                        {queueCount}
                      </span>
                    )}
                    {cancelledCount > 0 && (
                      <span
                        data-testid="admin-filter-badge-cancelada"
                        aria-label={`${cancelledCount} canceladas`}
                        className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full font-mono text-[10px] font-bold tabular-nums ${
                          isSelected
                            ? 'bg-[#0B0E0D] text-[#EAB344]'
                            : 'bg-[#181F1C] text-[#9AA59F] border border-[#F3EFE6]/15'
                        }`}
                      >
                        {cancelledCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {filteredReservations.length === 0 ? (
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-8 text-center text-sm text-[#9AA59F]">
            {invoiceSearch.trim()
              ? `No se encontraron reservas o facturas para «${invoiceSearch.trim()}».`
              : 'No hay reservas en este estado.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredReservations.map((r) => {
              const paySummary = computeReservationPaymentSummary(r);
              const abonoWaUrl = paySummary.hasAbono
                ? buildWhatsAppUrl(
                    r.emergencyPhone,
                    buildAbonoReminderWhatsappText(r, paySummary),
                    2400
                  )
                : null;
              const missingPayWaUrl = paySummary.isCancelledPaymentMissing
                ? buildWhatsAppUrl(
                    r.emergencyPhone,
                    buildPaymentNotFoundWhatsappText(r, r.cancellationReason),
                    2400
                  )
                : null;
              const receiptUnlocked = isReservationReceiptUnlocked(r);
              const isPendingVerification =
                r.status !== 'Cancelada' &&
                (r.paymentStatus !== 'Verificado' || paySummary.hasPendingClientPayment);

              return (
                <article
                  key={r.id}
                  data-testid="admin-reservation-row"
                  data-checked-in={r.checkedIn ? 'true' : 'false'}
                  data-pending-verification={isPendingVerification ? 'true' : 'false'}
                  className={`relative rounded-xl p-4 sm:p-5 flex flex-col gap-3.5 transition-colors ${
                    r.checkedIn
                      ? 'border border-[#3E9E6E]/70 bg-[#10271D]'
                      : isPendingVerification
                      ? 'border-2 border-red-500 bg-[#121715] shadow-[0_0_16px_rgba(239,68,68,0.18)]'
                      : 'border border-[#F3EFE6]/10 bg-[#121715]'
                  }`}
                >
                  {isPendingVerification && (
                    <span
                      data-testid={`admin-reservation-pending-dot-${r.code}`}
                      aria-label={`${Math.max(1, paySummary.pendingClientPaymentsCount)} verificación pendiente`}
                      className="absolute top-3.5 right-3.5 inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-500 text-white font-mono text-xs font-bold shadow-md tabular-nums"
                    >
                      {Math.max(1, paySummary.pendingClientPaymentsCount)}
                    </span>
                  )}
                  <div className={`space-y-1.5 min-w-0 ${isPendingVerification ? 'pr-9' : ''}`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono">
                      {r.checkedIn && (
                        <>
                          <span className="text-[#3E9E6E] font-semibold">
                            Asistió · Puesto asignado
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span
                        className={
                          r.status === 'Cancelada'
                            ? 'text-red-400 font-semibold'
                            : r.status === 'Pagada'
                            ? 'text-[#3E9E6E] font-semibold'
                            : 'text-[#F3EFE6]'
                        }
                      >
                        Estado: {r.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          r.paymentStatus === 'Verificado'
                            ? 'text-[#3E9E6E]'
                            : 'text-[#EAB344] font-semibold'
                        }
                      >
                        Pago: {r.paymentStatus}
                      </span>
                      {r.paymentStatus === 'Reembolsado' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#EAB344] font-semibold">
                            Devolución registrada
                          </span>
                        </>
                      )}
                    </div>

                    <h3
                      data-testid={`admin-reservation-person-${r.code}`}
                      className="font-display text-base sm:text-lg font-bold text-[#F3EFE6] leading-snug"
                    >
                      {r.fullName}
                    </h3>

                    <p
                      data-testid={`admin-reservation-event-${r.code}`}
                      className="text-sm text-[#9AA59F] leading-snug"
                    >
                      {r.expeditionTitle}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] font-mono">
                      <span className="text-[#9AA59F]">
                        Código Reserva:{' '}
                        <span className="text-[#F3EFE6] font-semibold">{r.code}</span>
                      </span>
                      <span className="text-[#9AA59F]">
                        Factura N.º:{' '}
                        <span className="text-[#EAB344] font-semibold">
                          {paySummary.invoiceNumber}
                          {formatSequentialInvoiceNumber(r.invoiceSequence)
                            ? ` (#${formatSequentialInvoiceNumber(r.invoiceSequence)})`
                            : ''}
                        </span>
                      </span>
                      {(r.receiptReference || r.receiptValidation?.referenceNumber) && (
                        <span
                          data-testid={`admin-reservation-receipt-ref-${r.code}`}
                          className="text-[#9AA59F]"
                        >
                          Comprobante / Ref.:{' '}
                          <span className="text-[#6EE2A7] font-semibold">
                            {r.receiptReference || r.receiptValidation?.referenceNumber}
                          </span>
                        </span>
                      )}
                    </div>

                    {/* Desglose de pagos múltiples (1er pago, 2do pago...) dentro de la misma reserva */}
                    {paySummary.paymentEntries.filter((e) => e.kind !== 'no_existe_cancelacion')
                      .length > 0 && (
                      <div
                        data-testid={`admin-payment-entries-${r.code}`}
                        className="mt-2 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 p-2.5 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                          <span className="text-[#EAB344] font-semibold">
                            Movimientos en factura {paySummary.invoiceNumber}
                          </span>
                          <span className="text-[#9AA59F] tabular-nums">
                            Verificado: <strong className="text-[#6EE2A7]">{formatCOP(paySummary.verifiedPaidAmountCOP)}</strong>
                            {paySummary.pendingReportedAmountCOP > 0
                              ? ` · Por verificar: ${formatCOP(paySummary.pendingReportedAmountCOP)}`
                              : ''}
                            {paySummary.remainingToPayCOP > 0
                              ? ` · Faltante: ${formatCOP(paySummary.remainingToPayCOP)}`
                              : ''}
                          </span>
                        </div>
                        <ul className="space-y-1">
                          {[...paySummary.paymentEntries]
                            .filter((e) => e.kind !== 'no_existe_cancelacion')
                            .sort((a, b) => {
                              const ordA = Number(a.paymentOrder) || 0;
                              const ordB = Number(b.paymentOrder) || 0;
                              if (ordA !== ordB) return ordA - ordB;
                              return (
                                Date.parse(a.recordedAt || a.sentAt) -
                                Date.parse(b.recordedAt || b.sentAt)
                              );
                            })
                            .map((entry, idx) => {
                              const orderLabel = formatPaymentOrderLabel(
                                entry.paymentOrder || idx + 1
                              );
                              const hasMedia =
                                (Boolean(entry.receiptUrl) && isSafeMediaUrl(entry.receiptUrl!)) ||
                                isCloudReceiptRef(entry.receiptCloudUrl);
                              const isPend = entry.verificationStatus === 'Pendiente';
                              const isRej = entry.verificationStatus === 'Rechazado';
                              return (
                                <li
                                  key={entry.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#F3EFE6]/8 bg-[#121715] px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-[#F3EFE6]">
                                        {orderLabel} ·{' '}
                                        <span className="font-mono">{formatCOP(entry.amountCOP)}</span>
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded border text-[9px] font-mono ${
                                          isRej
                                            ? 'border-red-400/45 bg-red-950/40 text-red-300'
                                            : isPend
                                            ? 'border-[#D99B26]/50 bg-[#D99B26]/15 text-[#EAB344]'
                                            : 'border-[#3E9E6E]/45 bg-[#0E1B15] text-[#6EE2A7]'
                                        }`}
                                      >
                                        {isRej
                                          ? 'Rechazado'
                                          : isPend
                                          ? 'Por verificar'
                                          : 'Verificado'}
                                      </span>
                                    </div>
                                    <p className="text-[10px] font-mono text-[#9AA59F] truncate">
                                      {[
                                        entry.paymentChannel || '',
                                        entry.reference ? `Ref. ${entry.reference}` : '',
                                        entry.extraDonationCOP && entry.extraDonationCOP > 0
                                          ? `Donación extra ${formatCOP(entry.extraDonationCOP)}`
                                          : '',
                                        entry.note || '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    {hasMedia && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setInspectingPaymentEntry({ reservation: r, entry })
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D99B26]/45 bg-[#181F1C] text-[10px] font-medium text-[#EAB344] hover:border-[#EAB344]"
                                      >
                                        <Eye className="w-3 h-3" aria-hidden="true" />
                                        Ver captura
                                      </button>
                                    )}
                                    {isPend && r.status !== 'Cancelada' && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busyId === r.id}
                                          onClick={() =>
                                            void handleReviewPaymentEntry(r, entry, 'verify')
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#3E9E6E] text-[#0B0E0D] text-[10px] font-bold hover:bg-[#4cb47f] disabled:opacity-60"
                                        >
                                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                          Verificar
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busyId === r.id}
                                          onClick={() =>
                                            void handleReviewPaymentEntry(r, entry, 'reject')
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-500/45 bg-red-950/35 text-[10px] font-semibold text-red-300 hover:bg-red-900/50 disabled:opacity-60"
                                        >
                                          <Ban className="w-3 h-3" aria-hidden="true" />
                                          Rechazar
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                        </ul>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#F3EFE6]/10 flex flex-wrap items-center gap-2">
                    {receiptUnlocked ? (
                      <>
                        <button
                          type="button"
                          data-testid={`admin-view-official-comprobante-btn-${r.code}`}
                          onClick={() => {
                            setErrorMsg('');
                            setPreviewComprobante({ reservation: r });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#3E9E6E]/15 text-[#6EE2A7] text-xs font-semibold hover:bg-[#3E9E6E]/25 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Ver comprobante oficial
                        </button>
                        <button
                          type="button"
                          data-testid={`admin-download-pdf-btn-${r.code}`}
                          disabled={downloadingPdfId === r.id}
                          onClick={async () => {
                            setDownloadingPdfId(r.id);
                            setErrorMsg('');
                            try {
                              await downloadReservationReceiptPdf(r, {
                                origin:
                                  typeof window !== 'undefined' ? window.location.origin : '',
                                siteConfig,
                              });
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo descargar el comprobante de pago PDF.'
                              );
                            } finally {
                              setDownloadingPdfId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                        >
                          <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                          {downloadingPdfId === r.id ? 'Generando...' : 'Descargar PDF'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid={`admin-view-document-btn-${r.code}`}
                        onClick={() => {
                          setErrorMsg('');
                          setPreviewComprobante({ reservation: r });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/25 bg-[#181F1C] text-[#F3EFE6] text-xs font-semibold hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver documento
                      </button>
                    )}

                    {hasReservationReceipt(r) && (
                      <button
                        type="button"
                        data-testid="admin-view-receipt-btn"
                        onClick={() => {
                          setReceiptZoomed(false);
                          setConfirmingDeleteReceipt(false);
                          setInspectingReceipt(r);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 text-[#EAB344] text-xs font-semibold hover:bg-[#D99B26]/25 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver captura adjunta
                      </button>
                    )}

                    {r.status !== 'Cancelada' && (
                      <button
                        type="button"
                        data-testid={`admin-record-payment-btn-${r.code}`}
                        disabled={busyId === r.id}
                        onClick={() => openPaymentLedgerModal(r)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/65 bg-[#D99B26]/15 text-[#EAB344] text-xs font-semibold hover:bg-[#D99B26]/25 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                        Registrar pago / abono
                      </button>
                    )}

                    {paySummary.hasAbono && (
                      <>
                        <button
                          type="button"
                          data-testid={`admin-send-abono-reminder-${r.code}`}
                          disabled={busyId === r.id}
                          onClick={() => void handleSendAbonoReminder(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/60 bg-[#0B0E0D] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/20 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                          Aviso 8 días (Correo)
                        </button>
                        {abonoWaUrl && (
                          <a
                            data-testid={`admin-abono-whatsapp-${r.code}`}
                            href={abonoWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#0F241A] text-xs font-semibold text-[#6ee7b7] hover:bg-[#173628] whitespace-nowrap shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            WhatsApp saldo
                          </a>
                        )}
                      </>
                    )}

                    {paySummary.isCancelledPaymentMissing && missingPayWaUrl && (
                      <a
                        data-testid={`admin-missing-payment-whatsapp-${r.code}`}
                        href={missingPayWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#0F241A] text-xs font-semibold text-[#6ee7b7] hover:bg-[#173628] whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Notificar por WhatsApp
                      </a>
                    )}

                    {r.status !== 'Cancelada' && r.paymentStatus !== 'Verificado' && (
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => {
                          const idInfo = getReservationTravelerIdentity(r).primary;
                          return handleReservationPatch(
                            r.id,
                            { status: 'Pagada', paymentStatus: 'Verificado' },
                            `Pago verificado para ${r.code} (${r.fullName} · ${idInfo.documentDisplay} · Edad: ${idInfo.ageDisplay}).`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Verificar pago
                      </button>
                    )}

                    {r.status !== 'Cancelada' && r.paymentStatus === 'Verificado' && (
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() =>
                          handleReservationPatch(
                            r.id,
                            { status: 'Pendiente de pago', paymentStatus: 'Pendiente' },
                            `Reserva ${r.code} marcada como pendiente de pago.`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs text-[#F3EFE6] hover:border-[#D99B26] whitespace-nowrap shrink-0"
                      >
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        Marcar pendiente
                      </button>
                    )}

                    {r.status !== 'Cancelada' ? (
                      <>
                        <button
                          type="button"
                          data-testid={`admin-refund-btn-${r.code}`}
                          data-cursor-fx="fire"
                          disabled={busyId === r.id}
                          onClick={() => openRefundModal(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/55 bg-[#D99B26]/15 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 hover:border-[#EAB344] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                          Devolución de dinero
                        </button>
                        <button
                          type="button"
                          data-cursor-fx="fire"
                          disabled={busyId === r.id}
                          onClick={() =>
                            handleReservationPatch(
                              r.id,
                              {
                                status: 'Cancelada',
                                paymentStatus:
                                  r.paymentStatus === 'Verificado' ? 'Verificado' : 'Pendiente',
                                cancellationReason:
                                  'Cancelada desde administración (cupos liberados)',
                              },
                              `Reserva ${r.code} cancelada y cupos liberados.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/40 bg-red-950/30 text-xs font-semibold text-red-300 hover:bg-red-950/60 whitespace-nowrap shrink-0"
                        >
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          Cancelar reserva
                        </button>
                      </>
                    ) : (() => {
                      const willRestoreToPaid =
                        r.previousStatusBeforeCancel === 'Pagada' ||
                        (!r.previousStatusBeforeCancel &&
                          (r.previousPaymentStatusBeforeCancel === 'Verificado' ||
                            r.paymentStatus === 'Verificado' ||
                            r.paymentStatus === 'Reembolsado'));
                      const targetLabel = willRestoreToPaid ? 'Pagada' : 'Pendiente de pago';
                      return (
                        <>
                          {r.paymentStatus !== 'Reembolsado' && (
                            <button
                              type="button"
                              data-testid={`admin-refund-btn-${r.code}`}
                              disabled={busyId === r.id}
                              onClick={() => openRefundModal(r)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/55 bg-[#D99B26]/15 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 hover:border-[#EAB344] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                            >
                              <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                              Devolución de dinero
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() =>
                              handleReservationPatch(
                                r.id,
                                { reactivate: true, cancellationReason: '' },
                                `Reserva ${r.code} reactivada en ${targetLabel}.`
                              )
                            }
                            title={`Volverá a ${targetLabel}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs text-[#F3EFE6] hover:border-[#3E9E6E] whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            Reactivar ({willRestoreToPaid ? 'Pagada' : 'Pendiente'})
                          </button>
                        </>
                      );
                    })()}

                    <button
                      type="button"
                      data-testid={
                        r.status === 'Cancelada'
                          ? `admin-delete-cancelled-btn-${r.code}`
                          : `admin-delete-reservation-btn-${r.code}`
                      }
                      disabled={busyId === r.id}
                      onClick={() => {
                        setErrorMsg('');
                        setPendingDeleteReservation(r);
                      }}
                      title="Eliminar manualmente este registro"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/45 bg-red-950/35 text-xs font-semibold text-red-300 hover:bg-red-900/55 hover:border-red-400 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Eliminar registro
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Compras realizadas en Tienda */}
      <section className="space-y-4 pt-6 border-t border-[#F3EFE6]/10">
        <h2 className="font-display text-xl font-bold text-[#F3EFE6] flex flex-wrap items-center gap-2">
          <Package className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
          <span>Compras realizadas en la Tienda ({orders.length})</span>
          {pendingOrdersQueueCount > 0 && (
            <span
              data-testid="admin-orders-pending-badge"
              className="inline-flex items-center justify-center h-5 px-2 rounded-full bg-red-500 text-white font-mono text-[10px] font-bold tabular-nums"
            >
              {pendingOrdersQueueCount} por verificar
            </span>
          )}
        </h2>

        {filteredOrders.length === 0 ? (
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-8 text-center text-sm text-[#9AA59F]">
            {invoiceSearch.trim()
              ? `No se encontraron pedidos de tienda para «${invoiceSearch.trim()}».`
              : 'Aún no hay pedidos registrados en la tienda.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((ord) => {
              const orderUnlocked =
                ord.status !== 'Cancelado' &&
                (ord.paymentStatus === 'Verificado' ||
                  ord.status === 'Pagado' ||
                  ord.status === 'Enviado');
              const isOrderPendingVerification =
                ord.status !== 'Cancelado' && ord.paymentStatus !== 'Verificado';
              return (
                <article
                  key={ord.id}
                  data-testid="admin-order-row"
                  data-pending-verification={isOrderPendingVerification ? 'true' : 'false'}
                  className={`relative rounded-xl p-4 sm:p-5 flex flex-col gap-3.5 transition-colors ${
                    isOrderPendingVerification
                      ? 'border-2 border-red-500 bg-[#121715] shadow-[0_0_16px_rgba(239,68,68,0.18)]'
                      : 'border border-[#F3EFE6]/10 bg-[#121715]'
                  }`}
                >
                  {isOrderPendingVerification && (
                    <span
                      data-testid={`admin-order-pending-dot-${ord.orderNumber}`}
                      aria-label="1 verificación pendiente"
                      className="absolute top-3.5 right-3.5 inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-500 text-white font-mono text-xs font-bold shadow-md tabular-nums"
                    >
                      1
                    </span>
                  )}
                  <div className={`space-y-1.5 min-w-0 ${isOrderPendingVerification ? 'pr-9' : ''}`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono">
                      <span className="text-[#F3EFE6]">{ord.status}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          ord.paymentStatus === 'Verificado'
                            ? 'text-[#3E9E6E]'
                            : 'text-[#EAB344] font-semibold'
                        }
                      >
                        Pago: {ord.paymentStatus}
                      </span>
                    </div>
                    <h3 className="font-display text-base sm:text-lg font-bold text-[#F3EFE6] leading-snug">
                      {ord.customerName}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                      <span className="text-[#9AA59F]">
                        Pedido Tienda:{' '}
                        <span className="text-[#F3EFE6] font-semibold">{ord.orderNumber}</span>
                      </span>
                      {ord.invoiceNumber && (
                        <span className="text-[#9AA59F]">
                          Factura N.º:{' '}
                          <span className="text-[#EAB344] font-semibold">
                            {ord.invoiceNumber}
                            {formatSequentialInvoiceNumber(ord.invoiceSequence)
                              ? ` (#${formatSequentialInvoiceNumber(ord.invoiceSequence)})`
                              : ''}
                          </span>
                        </span>
                      )}
                      {(ord.receiptReference || ord.paymentReference) && (
                        <span className="text-[#9AA59F]">
                          Comprobante / Ref.:{' '}
                          <span className="text-[#6EE2A7] font-semibold">
                            {ord.receiptReference || ord.paymentReference}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#F3EFE6]/10 flex flex-wrap items-center gap-2">
                    {orderUnlocked ? (
                      <>
                        <button
                          type="button"
                          data-testid={`admin-view-order-comprobante-btn-${ord.orderNumber}`}
                          onClick={() => setPreviewComprobante({ order: ord })}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E9E6E]/55 bg-[#3E9E6E]/15 text-[#6EE2A7] text-xs font-semibold hover:bg-[#3E9E6E]/25 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Ver comprobante
                        </button>
                        <button
                          type="button"
                          data-testid={`admin-download-order-pdf-btn-${ord.orderNumber}`}
                          disabled={downloadingPdfId === ord.id}
                          onClick={async () => {
                            setDownloadingPdfId(ord.id);
                            setErrorMsg('');
                            try {
                              await downloadOrderReceiptPdf(ord, { siteConfig });
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo descargar el comprobante PDF.'
                              );
                            } finally {
                              setDownloadingPdfId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                        >
                          <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                          {downloadingPdfId === ord.id ? 'Generando...' : 'Descargar PDF'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid={`admin-view-order-document-btn-${ord.orderNumber}`}
                        onClick={() => setPreviewComprobante({ order: ord })}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/25 bg-[#181F1C] text-[#F3EFE6] text-xs font-semibold hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver documento
                      </button>
                    )}

                    {(ord.paymentReceiptUrl || ord.paymentReceiptCloudUrl) && (
                      <button
                        type="button"
                        data-testid={`admin-view-order-receipt-btn-${ord.orderNumber}`}
                        onClick={() => {
                          setReceiptZoomed(false);
                          setInspectingOrderReceipt(ord);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/10 text-[#EAB344] text-xs font-semibold hover:bg-[#D99B26]/20 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver captura adjunta
                      </button>
                    )}

                    {ord.paymentStatus !== 'Verificado' && ord.status !== 'Cancelado' && (
                      <button
                        type="button"
                        disabled={busyId === ord.id}
                        onClick={() =>
                          handleOrderPatch(
                            ord.id,
                            { status: 'Pagado', paymentStatus: 'Verificado' },
                            `Pago verificado para pedido ${ord.orderNumber}.`
                          )
                        }
                        className="px-3 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] whitespace-nowrap shrink-0"
                      >
                        Verificar pago
                      </button>
                    )}
                    {ord.status !== 'Enviado' && ord.status !== 'Cancelado' && (
                      <button
                        type="button"
                        disabled={busyId === ord.id}
                        onClick={() =>
                          handleOrderPatch(
                            ord.id,
                            { status: 'Enviado', paymentStatus: 'Verificado' },
                            `Pedido ${ord.orderNumber} marcado como enviado.`
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] whitespace-nowrap shrink-0"
                      >
                        Marcar enviado
                      </button>
                    )}
                    {ord.status !== 'Cancelado' && (
                      <button
                        type="button"
                        data-cursor-fx="fire"
                        disabled={busyId === ord.id}
                        onClick={() =>
                          handleOrderPatch(
                            ord.id,
                            { status: 'Cancelado', paymentStatus: 'Reembolsado' },
                            `Pedido ${ord.orderNumber} cancelado y stock restaurado.`
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-red-500/40 bg-red-950/30 text-xs font-semibold text-red-300 whitespace-nowrap shrink-0"
                      >
                        Cancelar pedido
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`admin-delete-order-btn-${ord.orderNumber}`}
                      disabled={busyId === ord.id}
                      onClick={() => {
                        setErrorMsg('');
                        setPendingDeleteOrder(ord);
                      }}
                      title="Eliminar manualmente este pedido"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/45 bg-red-950/35 text-xs font-semibold text-red-300 hover:bg-red-900/55 hover:border-red-400 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Eliminar pedido
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Donaciones recibidas: Verificación, Cuenta, Modificación de monto y Eliminación */}
      <section
        data-testid="admin-donations-section"
        className="space-y-4 pt-6 border-t border-[#F3EFE6]/10"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[#F3EFE6] flex items-center gap-2">
            <HeartHandshake className="w-5 h-5 text-[#3E9E6E]" aria-hidden="true" />
            Donaciones recibidas y verificación ({donationInquiries.length})
          </h2>
          {showDonationTypesManager && (
            <button
              type="button"
              data-testid="admin-toggle-donation-types-editor"
              onClick={() => {
                setManagingDonationTypes((prev) => !prev);
                setDonationTypesError('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#D99B26]/10 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/20 transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
              {managingDonationTypes ? 'Cerrar gestión de tipos' : 'Gestionar tipos de donación'}
            </button>
          )}
        </div>

        {/* Admin-only Donation Types Editor */}
        {showDonationTypesManager && managingDonationTypes && (
          <div
            data-testid="admin-donation-types-manager"
            className="rounded-xl border border-[#D99B26]/35 bg-[#0B0E0D] p-4 space-y-3"
          >
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#EAB344]">
                Opciones del desplegable “Tipo de donación” (Solo Administrador)
              </p>
              <p className="text-[11px] text-[#9AA59F]">
                Agrega o quita tipos de donación según el marco o campaña activa en Nuestro Territorio.
              </p>
            </div>

            {donationTypesError && (
              <p role="alert" className="text-xs text-red-400">
                {donationTypesError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {donationTypes.map((opt) => (
                <span
                  key={opt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-1 text-xs text-[#F3EFE6]"
                >
                  <span>{opt}</span>
                  <button
                    type="button"
                    disabled={savingDonationTypes || donationTypes.length <= 1}
                    onClick={() => void handleRemoveDonationType(opt)}
                    aria-label={`Quitar tipo de donación ${opt}`}
                    className="text-[#9AA59F] hover:text-red-400 disabled:opacity-35 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newDonationTypeInput}
                onChange={(e) => setNewDonationTypeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddDonationType();
                  }
                }}
                placeholder="Ej. Fondo de semillas y vivero comunitario"
                maxLength={80}
                aria-label="Nuevo tipo de donación"
                className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <button
                type="button"
                disabled={savingDonationTypes}
                onClick={() => void handleAddDonationType()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar tipo
              </button>
            </div>
          </div>
        )}

        {/* Cuenta de donaciones summary bar */}
        <div
          data-testid="admin-donations-account-summary"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <div className="rounded-xl border border-[#3E9E6E]/30 bg-[#0F1E17] px-4 py-3 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-[11px] font-mono uppercase tracking-wide text-[#3E9E6E]">
                Donaciones verificadas en cuenta ({donationMetrics.verifiedCount})
              </p>
              <p
                data-testid="admin-donations-verified-totals"
                className="font-mono text-lg font-bold text-[#F3EFE6] tabular-nums"
              >
                {formatDonationAmount(donationMetrics.verifiedCOP, 'COP') || '$ 0 COP'}
                {donationMetrics.verifiedUSD > 0
                  ? ` · ${formatDonationAmount(donationMetrics.verifiedUSD, 'USD')}`
                  : ''}
              </p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-[#3E9E6E] shrink-0" aria-hidden="true" />
          </div>

          <div className="rounded-xl border border-[#D99B26]/30 bg-[#1B1810] px-4 py-3 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-[11px] font-mono uppercase tracking-wide text-[#EAB344]">
                Donaciones pendientes por verificar ({donationMetrics.pendingCount})
              </p>
              <p
                data-testid="admin-donations-pending-totals"
                className="font-mono text-lg font-bold text-[#F3EFE6] tabular-nums"
              >
                {formatDonationAmount(donationMetrics.pendingCOP, 'COP') || '$ 0 COP'}
                {donationMetrics.pendingUSD > 0
                  ? ` · ${formatDonationAmount(donationMetrics.pendingUSD, 'USD')}`
                  : ''}
              </p>
            </div>
            <Clock className="w-5 h-5 text-[#EAB344] shrink-0" aria-hidden="true" />
          </div>
        </div>

        {filteredDonations.length === 0 ? (
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 text-center text-sm text-[#9AA59F]">
            {invoiceSearch.trim()
              ? `No se encontraron donaciones para «${invoiceSearch.trim()}».`
              : 'Aún no se han registrado donaciones desde Nuestro Territorio.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredDonations.map((inq) => {
              const inqAttachments = getInquiryAttachments(inq);
              const paymentStatus: DonationPaymentStatus =
                inq.donationPaymentStatus || 'Pendiente';
              const isVerified = paymentStatus === 'Verificado';
              const isRejected = paymentStatus === 'Rechazado';
              const isEditing = editingDonationId === inq.id;

              return (
                <article
                  key={inq.id}
                  data-testid={`admin-donation-card-${inq.id}`}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isVerified
                      ? 'border-[#3E9E6E]/35 bg-[#111916]'
                      : isRejected
                      ? 'border-red-500/30 bg-[#181212]'
                      : 'border-[#D99B26]/30 bg-[#121715]'
                  }`}
                >
                  {/* Header: status badge + topic + delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid={`admin-donation-status-${inq.id}`}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-mono font-semibold ${
                          isVerified
                            ? 'bg-[#3E9E6E]/20 text-[#3E9E6E] border border-[#3E9E6E]/40'
                            : isRejected
                            ? 'bg-red-950/60 text-red-300 border border-red-500/40'
                            : 'bg-[#D99B26]/15 text-[#EAB344] border border-[#D99B26]/40'
                        }`}
                      >
                        {isVerified
                          ? 'Pago verificado en cuenta'
                          : isRejected
                          ? 'Pago rechazado'
                          : 'Pendiente de verificación'}
                      </span>
                      <span className="text-[11px] font-mono text-[#9AA59F]">{inq.id}</span>
                    </div>

                    <button
                      type="button"
                      data-testid={`admin-delete-donation-btn-${inq.id}`}
                      aria-label={`Eliminar donación de ${inq.name}`}
                      disabled={busyId === inq.id}
                      onClick={() => {
                        setErrorMsg('');
                        setPendingDeleteInquiry(inq);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/40 bg-red-950/30 text-[11px] font-semibold text-red-300 hover:bg-red-900/45 hover:border-red-400/70 transition-colors disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Eliminar
                    </button>
                  </div>

                  {/* Donor info & Category */}
                  <div className="space-y-0.5">
                    <p className="text-xs font-mono text-[#EAB344]">{inq.topic}</p>
                    <p className="text-sm font-semibold text-[#F3EFE6]">
                      {inq.name} {inq.organization ? `(${inq.organization})` : ''}
                    </p>
                    <p className="text-xs text-[#9AA59F]">{inq.email}</p>
                    {Array.isArray(inq.receiptReferences) && inq.receiptReferences.length > 0 && (
                      <p className="text-[11px] font-mono text-[#9AA59F] pt-0.5">
                        Comprobante / Ref.:{' '}
                        <span className="text-[#6EE2A7] font-semibold">
                          {inq.receiptReferences.join(', ')}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Amount row with inline edit capability */}
                  <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3 space-y-2">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#F3EFE6]">
                            Corregir monto de donación
                          </span>
                          <div
                            role="group"
                            aria-label="Moneda de donación"
                            className="inline-flex rounded-md border border-[#F3EFE6]/15 bg-[#121715] p-0.5"
                          >
                            <button
                              type="button"
                              data-testid={`admin-edit-donation-cop-${inq.id}`}
                              onClick={() => setEditDonationCurrency('COP')}
                              className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                                editDonationCurrency === 'COP'
                                  ? 'bg-[#D99B26] text-[#0B0E0D]'
                                  : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                              }`}
                            >
                              COP
                            </button>
                            <button
                              type="button"
                              data-testid={`admin-edit-donation-usd-${inq.id}`}
                              onClick={() => setEditDonationCurrency('USD')}
                              className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                                editDonationCurrency === 'USD'
                                  ? 'bg-[#D99B26] text-[#0B0E0D]'
                                  : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                              }`}
                            >
                              USD
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            data-testid={`admin-edit-donation-input-${inq.id}`}
                            value={editDonationAmount}
                            onChange={(e) => {
                              setEditDonationAmount(e.target.value);
                              if (editDonationError) setEditDonationError('');
                            }}
                            placeholder={
                              editDonationCurrency === 'USD' ? 'Ej. 25.00' : 'Ej. 50.000'
                            }
                            aria-label="Nuevo monto de donación"
                            className="flex-1 min-w-[140px] rounded-lg border border-[#F3EFE6]/20 bg-[#121715] px-3 py-1.5 text-sm font-mono text-[#F3EFE6]"
                          />
                          <button
                            type="button"
                            data-testid={`admin-save-donation-amount-${inq.id}`}
                            disabled={busyId === inq.id}
                            onClick={() => void handleSaveDonationAmount(inq)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
                          >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDonationId(null);
                              setEditDonationError('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#9AA59F] hover:text-[#F3EFE6]"
                          >
                            Cancelar
                          </button>
                        </div>

                        {editDonationError && (
                          <p role="alert" className="text-xs text-red-400">
                            {editDonationError}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-mono uppercase tracking-wide text-[#9AA59F]">
                            Monto registrado
                          </p>
                          <p
                            data-testid={`admin-donation-amount-${inq.id}`}
                            className="font-mono text-base font-bold text-[#F3EFE6] tabular-nums"
                          >
                            {inq.donationAmount
                              ? formatDonationAmount(inq.donationAmount, inq.donationCurrency)
                              : 'Sin monto especificado'}
                          </p>
                        </div>
                        <button
                          type="button"
                          data-testid={`admin-modify-donation-btn-${inq.id}`}
                          disabled={busyId === inq.id}
                          onClick={() => startEditingDonationAmount(inq)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors disabled:opacity-60"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Modificar monto
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Donor notes */}
                  {inq.message && inq.message.trim().length > 0 && (
                    <p className="text-xs text-[#F3EFE6]/85 leading-relaxed whitespace-pre-wrap">
                      {inq.message}
                    </p>
                  )}

                  {/* Comprobantes adjuntos with click-to-inspect modal */}
                  {inqAttachments.length > 0 ? (
                    <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-mono text-[#EAB344]">
                          Comprobantes de pago ({inqAttachments.length})
                        </p>
                        <button
                          type="button"
                          data-testid={`admin-inspect-donation-photo-${inq.id}`}
                          onClick={() => {
                            setDonationPhotoZoomed(false);
                            setInspectingDonation({ inquiry: inq, photoIdx: 0 });
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EAB344] hover:underline"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Revisar foto
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {inqAttachments.map((att, idx) => (
                          <button
                            key={`${inq.id}-att-${idx}`}
                            type="button"
                            onClick={() => {
                              setDonationPhotoZoomed(false);
                              setInspectingDonation({ inquiry: inq, photoIdx: idx });
                            }}
                            className="group block w-20 rounded-lg overflow-hidden border border-[#D99B26]/35 hover:border-[#EAB344] bg-[#0B0E0D] transition-colors focus:outline-none focus:ring-2 focus:ring-[#D99B26]"
                            title={`Revisar ${att.name || `Comprobante ${idx + 1}`}`}
                          >
                            <img
                              src={att.url}
                              alt={att.name || `Comprobante ${idx + 1}`}
                              className="w-20 h-16 object-cover group-hover:scale-105 transition-transform"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#9AA59F] italic">
                      Sin foto de comprobante adjunta.
                    </p>
                  )}

                  {/* Payment verification actions */}
                  <div className="pt-2 border-t border-[#F3EFE6]/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isVerified ? (
                        <button
                          type="button"
                          data-testid={`admin-verify-donation-btn-${inq.id}`}
                          disabled={busyId === inq.id}
                          onClick={() => void handleDonationStatusPatch(inq, 'Verificado')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-bold hover:brightness-110 transition-all disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Verificar pago
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === inq.id}
                          onClick={() => void handleDonationStatusPatch(inq, 'Pendiente')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-[11px] font-medium text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          Marcar pendiente
                        </button>
                      )}

                      {!isRejected && (
                        <button
                          type="button"
                          disabled={busyId === inq.id}
                          onClick={() => void handleDonationStatusPatch(inq, 'Rechazado')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/30 text-[11px] font-medium text-red-300/90 hover:bg-red-950/40 disabled:opacity-60"
                        >
                          <Ban className="w-3 h-3" aria-hidden="true" />
                          Rechazar
                        </button>
                      )}
                    </div>

                    {isVerified && inq.donationVerifiedBy && (
                      <span className="text-[10px] font-mono text-[#3E9E6E]/85">
                        Verificado por {inq.donationVerifiedBy}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Consultas de Soporte recibidas */}
      <section className="space-y-4 pt-6 border-t border-[#F3EFE6]/10">
        <h2 className="font-display text-xl font-bold text-[#F3EFE6] flex items-center gap-2">
          <Mail className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
          Mensajes de Soporte ({supportInquiries.length})
        </h2>
        {supportInquiries.length === 0 ? (
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 text-center text-sm text-[#9AA59F]">
            Sin mensajes de soporte pendientes.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {supportInquiries.map((inq) => {
              const inqAttachments = getInquiryAttachments(inq);
              return (
                <article
                  key={inq.id}
                  className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-[#EAB344] uppercase">
                      {inq.source} · {inq.topic}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === inq.id}
                        onClick={() => handleToggleInquiry(inq.id, !inq.resolved)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                          inq.resolved
                            ? 'bg-[#3E9E6E]/20 text-[#3E9E6E]'
                            : 'border border-[#F3EFE6]/15 text-[#9AA59F] hover:text-[#F3EFE6]'
                        }`}
                      >
                        {inq.resolved ? 'Atendida' : 'Marcar atendida'}
                      </button>
                      <button
                        type="button"
                        data-testid="admin-delete-inquiry-btn"
                        aria-label={`Eliminar mensaje de ${inq.name}`}
                        disabled={busyId === inq.id}
                        onClick={() => {
                          setErrorMsg('');
                          setPendingDeleteInquiry(inq);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/40 bg-red-950/30 text-[11px] font-semibold text-red-300 hover:bg-red-900/45 hover:border-red-400/70 transition-colors disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Eliminar
                      </button>
                    </div>
                  </div>
                  <p className="text-sm font-semibold text-[#F3EFE6]">
                    {inq.name} {inq.organization ? `(${inq.organization})` : ''}
                  </p>
                  <p className="text-xs text-[#9AA59F]">{inq.email}</p>
                  <p className="text-xs text-[#F3EFE6]/85 leading-relaxed whitespace-pre-wrap">
                    {inq.message}
                  </p>

                  {inqAttachments.length > 0 && (
                    <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-1.5">
                      <p className="text-[11px] font-mono text-[#EAB344]">
                        Archivos adjuntos ({inqAttachments.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {inqAttachments.map((att, idx) => (
                          <a
                            key={`${inq.id}-att-${idx}`}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group block w-20 rounded-lg overflow-hidden border border-[#D99B26]/35 hover:border-[#EAB344] bg-[#0B0E0D] transition-colors"
                            title={att.name || `Adjunto ${idx + 1}`}
                          >
                            <img
                              src={att.url}
                              alt={att.name || `Adjunto ${idx + 1}`}
                              className="w-20 h-16 object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      {/* Modal de inspección de comprobante de pago antes de verificar */}
      {inspectingOrderReceipt && (inspectingOrderReceipt.paymentReceiptUrl || inspectingOrderReceipt.paymentReceiptCloudUrl) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Comprobante de pago ${inspectingOrderReceipt.orderNumber}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setInspectingOrderReceipt(null);
              setReceiptZoomed(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-[#F3EFE6]/15 bg-[#121715] overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-[#F3EFE6]/10 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-mono text-[#EAB344]">
                  Comprobante de pedido · {inspectingOrderReceipt.orderNumber}
                </p>
                <h3 className="font-display text-lg font-bold text-[#F3EFE6]">
                  {inspectingOrderReceipt.customerName}
                </h3>
                <p className="text-xs text-[#9AA59F]">
                  Total esperado:{' '}
                  <strong className="font-mono text-[#F3EFE6]">
                    {formatCOP(inspectingOrderReceipt.totalCOP)}
                  </strong>
                  {inspectingOrderReceipt.receiptValidation?.amountCOP ? (
                    <>
                      {' '}· Detectado:{' '}
                      <strong className="font-mono text-[#5EE09F]">
                        {formatCOP(inspectingOrderReceipt.receiptValidation.amountCOP)}
                      </strong>
                    </>
                  ) : null}
                  {inspectingOrderReceipt.receiptReference ? (
                    <>
                      {' '}· Ref.:{' '}
                      <strong className="font-mono text-[#6EE2A7]">
                        {inspectingOrderReceipt.receiptReference}
                      </strong>
                    </>
                  ) : null}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspectingOrderReceipt(null);
                  setReceiptZoomed(false);
                }}
                aria-label="Cerrar comprobante de pedido"
                className="p-1.5 rounded-lg border border-[#F3EFE6]/15 text-[#9AA59F] hover:text-[#F3EFE6]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#0B0E0D] p-4 flex items-center justify-center">
              <AdminReceiptViewerMedia
                reservation={
                  {
                    code: inspectingOrderReceipt.orderNumber,
                    paymentReceiptUrl: inspectingOrderReceipt.paymentReceiptUrl,
                    paymentReceiptCloudUrl: inspectingOrderReceipt.paymentReceiptCloudUrl,
                    paymentReceiptKind: 'image',
                  } as Reservation
                }
                zoomed={receiptZoomed}
                onToggleZoom={() => setReceiptZoomed((z) => !z)}
              />
            </div>
          </div>
        </div>
      )}

      {inspectingPaymentEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Comprobante ${formatPaymentOrderLabel(inspectingPaymentEntry.entry.paymentOrder)}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setInspectingPaymentEntry(null)}
        >
          <div
            className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D99B26]/40 bg-[#121715] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#F3EFE6]/10 pb-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-mono text-[#EAB344]">
                  {formatPaymentOrderLabel(inspectingPaymentEntry.entry.paymentOrder)} ·{' '}
                  {inspectingPaymentEntry.reservation.code}
                </p>
                <h3 className="font-display text-lg font-bold text-[#F3EFE6]">
                  {inspectingPaymentEntry.reservation.fullName} —{' '}
                  {formatCOP(inspectingPaymentEntry.entry.amountCOP)}
                </h3>
                <p className="text-xs text-[#9AA59F] font-mono">
                  {[
                    inspectingPaymentEntry.entry.paymentChannel || '',
                    inspectingPaymentEntry.entry.reference
                      ? `Ref. ${inspectingPaymentEntry.entry.reference}`
                      : '',
                    `Factura ${inspectingPaymentEntry.entry.invoiceNumber || computeReservationPaymentSummary(inspectingPaymentEntry.reservation).invoiceNumber}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingPaymentEntry(null)}
                aria-label="Cerrar visor de pago"
                className="p-2 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-black/70 overflow-auto max-h-[62vh] flex items-center justify-center">
              <AdminPaymentEntryViewerMedia entry={inspectingPaymentEntry.entry} />
            </div>
            {inspectingPaymentEntry.entry.verificationStatus === 'Pendiente' &&
              inspectingPaymentEntry.reservation.status !== 'Cancelada' && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#F3EFE6]/10">
                  <button
                    type="button"
                    disabled={busyId === inspectingPaymentEntry.reservation.id}
                    onClick={() =>
                      void handleReviewPaymentEntry(
                        inspectingPaymentEntry.reservation,
                        inspectingPaymentEntry.entry,
                        'reject'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/45 bg-red-950/35 text-xs font-semibold text-red-300 hover:bg-red-900/55 disabled:opacity-60"
                  >
                    <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                    Rechazar este pago
                  </button>
                  <button
                    type="button"
                    disabled={busyId === inspectingPaymentEntry.reservation.id}
                    onClick={() =>
                      void handleReviewPaymentEntry(
                        inspectingPaymentEntry.reservation,
                        inspectingPaymentEntry.entry,
                        'verify'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Verificar este pago
                  </button>
                </div>
              )}
          </div>
        </div>
      )}
      {inspectingReceipt && hasReservationReceipt(inspectingReceipt) && (
        <div
          data-testid="admin-receipt-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`Comprobante de pago ${inspectingReceipt.code}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => {
            setConfirmingDeleteReceipt(false);
            setInspectingReceipt(null);
          }}
        >
          <div
            className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D99B26]/40 bg-[#121715] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#F3EFE6]/10 pb-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-mono text-[#EAB344]">
                  Revisión de comprobante · {inspectingReceipt.code}
                </p>
                <h3 className="font-display text-lg font-bold text-[#F3EFE6]">
                  {inspectingReceipt.fullName} — {inspectingReceipt.expeditionTitle}
                </h3>
                <p className="text-xs text-[#9AA59F] font-mono tabular-nums">
                  {inspectingReceipt.spots}{' '}
                  {inspectingReceipt.spots === 1 ? 'cupo' : 'cupos'} · Total esperado:{' '}
                  <span className="text-[#F3EFE6] font-semibold">
                    {formatCOP(inspectingReceipt.totalCOP)}
                  </span>
                  {inspectingReceipt.balanceDueCOP && inspectingReceipt.balanceDueCOP > 0 ? (
                    <span className="text-[#EAB344]">
                      {' '}
                      · Saldo restante: {formatCOP(inspectingReceipt.balanceDueCOP)}
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {inspectingReceipt.paymentReceiptKind !== 'video' && (
                  <button
                    type="button"
                    onClick={() => setReceiptZoomed((z) => !z)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
                  >
                    {receiptZoomed ? (
                      <>
                        <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                        Ajustar
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                        Ampliar
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingDeleteReceipt(false);
                    setInspectingReceipt(null);
                  }}
                  aria-label="Cerrar visor de comprobante"
                  className="p-2 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className={`rounded-xl border border-[#F3EFE6]/10 bg-black/70 overflow-auto ${
                receiptZoomed ? 'max-h-[65vh]' : 'max-h-[62vh] flex items-center justify-center'
              }`}
            >
              <AdminReceiptViewerMedia
                reservation={inspectingReceipt}
                zoomed={receiptZoomed}
                onToggleZoom={() => setReceiptZoomed((z) => !z)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F3EFE6]/10">
              <p className="text-[11px] font-mono text-[#9AA59F] truncate">
                Archivo: {inspectingReceipt.paymentReceiptName || 'comprobante'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {confirmingDeleteReceipt ? (
                  <>
                    <button
                      type="button"
                      data-testid="admin-confirm-delete-receipt-btn"
                      disabled={busyId === inspectingReceipt.id}
                      onClick={() => void handleConfirmDeleteReceipt(inspectingReceipt)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {busyId === inspectingReceipt.id ? 'Quitando...' : 'Sí, quitar comprobante'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inspectingReceipt.id}
                      onClick={() => setConfirmingDeleteReceipt(false)}
                      className="px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6]"
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid="admin-delete-receipt-btn"
                    disabled={busyId === inspectingReceipt.id}
                    onClick={() => setConfirmingDeleteReceipt(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/45 bg-red-950/35 text-xs font-semibold text-red-300 hover:bg-red-900/55 disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Quitar comprobante
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingDeleteReceipt(false);
                    setInspectingReceipt(null);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]"
                >
                  Cerrar
                </button>
                {inspectingReceipt.status !== 'Cancelada' &&
                  inspectingReceipt.paymentStatus !== 'Verificado' && (
                    <button
                      type="button"
                      disabled={busyId === inspectingReceipt.id}
                      onClick={async () => {
                        const target = inspectingReceipt;
                        const idInfo = getReservationTravelerIdentity(target).primary;
                        await handleReservationPatch(
                          target.id,
                          { status: 'Pagada', paymentStatus: 'Verificado' },
                          `Pago verificado para ${target.code} (${target.fullName} · ${idInfo.documentDisplay} · Edad: ${idInfo.ageDisplay}).`
                        );
                        setConfirmingDeleteReceipt(false);
                        setInspectingReceipt(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Verificar pago ahora
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para eliminar completamente un registro de reserva */}
      {pendingDeleteReservation && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-reservation-modal-title"
          aria-describedby="delete-reservation-modal-desc"
          data-testid="admin-delete-reservation-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => {
            if (busyId !== pendingDeleteReservation.id) setPendingDeleteReservation(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#121715] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h3
                  id="delete-reservation-modal-title"
                  className="font-display text-lg font-bold text-[#F3EFE6]"
                >
                  ¿Estás seguro de eliminar completamente este registro?
                </h3>
                <p
                  id="delete-reservation-modal-desc"
                  className="text-sm text-red-300 font-medium"
                >
                  No podrás recuperarlo.
                  {pendingDeleteReservation.status !== 'Cancelada'
                    ? ` Los cupos (${pendingDeleteReservation.spots}) serán restaurados automáticamente al evento.`
                    : ''}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 space-y-1 text-xs">
              <p className="font-mono text-[#EAB344] font-semibold">
                {pendingDeleteReservation.code}
              </p>
              <p className="text-[#F3EFE6] font-semibold">
                {pendingDeleteReservation.fullName} — {pendingDeleteReservation.expeditionTitle}
              </p>
              <p className="text-[#9AA59F]">
                {pendingDeleteReservation.email} ·{' '}
                {formatDepartureDisplayDate(
                  pendingDeleteReservation.departureDateISO,
                  pendingDeleteReservation.dateLabel
                ).fullText}{' '}
                · {pendingDeleteReservation.spots}{' '}
                {pendingDeleteReservation.spots === 1 ? 'cupo' : 'cupos'}
              </p>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#F3EFE6]/10">
              <button
                type="button"
                data-testid="admin-cancel-delete-reservation-btn"
                disabled={busyId === pendingDeleteReservation.id}
                onClick={() => setPendingDeleteReservation(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-confirm-delete-reservation-btn"
                disabled={busyId === pendingDeleteReservation.id}
                onClick={handleConfirmDeleteReservation}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 transition-colors disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {busyId === pendingDeleteReservation.id
                  ? 'Eliminando...'
                  : 'Sí, eliminar completamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para eliminar un mensaje de Territorio o Soporte */}
      {pendingDeleteInquiry && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-inquiry-modal-title"
          aria-describedby="delete-inquiry-modal-desc"
          data-testid="admin-delete-inquiry-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => {
            if (busyId !== pendingDeleteInquiry.id) setPendingDeleteInquiry(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#121715] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h3
                  id="delete-inquiry-modal-title"
                  className="font-display text-lg font-bold text-[#F3EFE6]"
                >
                  ¿Estás seguro de eliminar completamente este mensaje?
                </h3>
                <p
                  id="delete-inquiry-modal-desc"
                  className="text-sm text-red-300 font-medium"
                >
                  No podrás recuperarlo.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 space-y-1 text-xs">
              <p className="font-mono text-[#EAB344] font-semibold uppercase">
                {pendingDeleteInquiry.source} · {pendingDeleteInquiry.topic}
              </p>
              <p className="text-[#F3EFE6] font-semibold">
                {pendingDeleteInquiry.name}{' '}
                {pendingDeleteInquiry.organization ? `(${pendingDeleteInquiry.organization})` : ''}
              </p>
              <p className="text-[#9AA59F]">{pendingDeleteInquiry.email}</p>
              <p className="text-[#F3EFE6]/80 line-clamp-3 pt-1">{pendingDeleteInquiry.message}</p>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#F3EFE6]/10">
              <button
                type="button"
                data-testid="admin-cancel-delete-inquiry-btn"
                disabled={busyId === pendingDeleteInquiry.id}
                onClick={() => setPendingDeleteInquiry(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-confirm-delete-inquiry-btn"
                disabled={busyId === pendingDeleteInquiry.id}
                onClick={handleConfirmDeleteInquiry}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 transition-colors disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {busyId === pendingDeleteInquiry.id ? 'Eliminando...' : 'Sí, eliminar completamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para registrar devolución de dinero y guardar el registro en Cancelada */}
      {pendingRefundReservation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-reservation-modal-title"
          data-testid="admin-refund-reservation-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => {
            if (busyId !== pendingRefundReservation.id) setPendingRefundReservation(null);
          }}
        >
          <form
            noValidate
            onSubmit={handleConfirmRefundReservation}
            className="w-full max-w-lg rounded-2xl border border-[#D99B26]/45 bg-[#121715] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#D99B26]/15 border border-[#D99B26]/45 flex items-center justify-center text-[#EAB344] shrink-0">
                  <Banknote className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3
                    id="refund-reservation-modal-title"
                    className="font-display text-lg font-bold text-[#F3EFE6]"
                  >
                    Devolución de dinero
                  </h3>
                  <p className="text-xs text-[#9AA59F] leading-relaxed">
                    Al confirmar, se liberarán los cupos y el registro quedará guardado en la
                    pestaña <span className="text-[#EAB344] font-semibold">Cancelada</span> con el
                    detalle de la devolución.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar ventana de devolución"
                disabled={busyId === pendingRefundReservation.id}
                onClick={() => setPendingRefundReservation(null)}
                className="p-1.5 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 space-y-1 text-xs">
              <p className="font-mono text-[#EAB344] font-semibold">
                {pendingRefundReservation.code}
              </p>
              <p className="text-[#F3EFE6] font-semibold">
                {pendingRefundReservation.fullName} — {pendingRefundReservation.expeditionTitle}
              </p>
              <p className="text-[#9AA59F]">
                {pendingRefundReservation.email} ·{' '}
                {formatDepartureDisplayDate(
                  pendingRefundReservation.departureDateISO,
                  pendingRefundReservation.dateLabel
                ).fullText}{' '}
                · {pendingRefundReservation.spots}{' '}
                {pendingRefundReservation.spots === 1 ? 'cupo' : 'cupos'} · Total:{' '}
                <span className="font-mono text-[#F3EFE6] font-semibold">
                  {formatCOP(pendingRefundReservation.totalCOP)}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-refund-amount"
                  className="block text-xs font-medium text-[#F3EFE6]"
                >
                  Monto a devolver (COP)
                </label>
                <input
                  id="admin-refund-amount"
                  data-testid="admin-refund-amount-input"
                  type="number"
                  min={1}
                  max={Math.max(
                    pendingRefundReservation.totalCOP || 0,
                    pendingRefundReservation.previousTotalCOP || 0,
                    1
                  )}
                  step={1}
                  required
                  value={refundAmountInput}
                  onChange={(e) => {
                    setRefundAmountInput(e.target.value);
                    if (refundFormError) setRefundFormError('');
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-refund-method"
                  className="block text-xs font-medium text-[#F3EFE6]"
                >
                  Método de devolución
                </label>
                <select
                  id="admin-refund-method"
                  data-testid="admin-refund-method-select"
                  value={refundMethodInput}
                  onChange={(e) => setRefundMethodInput(e.target.value as RefundMethod)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
                >
                  {REFUND_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-refund-note"
                className="block text-xs font-medium text-[#F3EFE6]"
              >
                Motivo o referencia de devolución (opcional)
              </label>
              <textarea
                id="admin-refund-note"
                data-testid="admin-refund-note-input"
                rows={2}
                maxLength={300}
                placeholder="Ej. Devolución por Nequi solicitada por el caminante · Comprobante #..."
                value={refundNoteInput}
                onChange={(e) => setRefundNoteInput(e.target.value)}
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#9AA59F]/60 focus:border-[#D99B26] focus:outline-none resize-none"
              />
            </div>

            {refundFormError && (
              <p
                role="alert"
                className="text-xs text-red-300 bg-red-950/40 border border-red-500/35 rounded-lg px-3 py-2"
              >
                {refundFormError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#F3EFE6]/10">
              <button
                type="button"
                data-testid="admin-cancel-refund-reservation-btn"
                disabled={busyId === pendingRefundReservation.id}
                onClick={() => setPendingRefundReservation(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="admin-confirm-refund-reservation-btn"
                disabled={busyId === pendingRefundReservation.id}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] transition-colors disabled:opacity-60"
              >
                <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                {busyId === pendingRefundReservation.id
                  ? 'Guardando...'
                  : 'Confirmar devolución y guardar en Cancelada'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de inspección de foto de comprobante de donación */}
      {inspectingDonation &&
        (() => {
          const photos = getInquiryAttachments(inspectingDonation.inquiry);
          const activePhoto = photos[inspectingDonation.photoIdx] || photos[0];
          if (!activePhoto || !isSafeMediaUrl(activePhoto.url)) return null;
          const dInq = inspectingDonation.inquiry;
          const isVerified = dInq.donationPaymentStatus === 'Verificado';

          return (
            <div
              data-testid="admin-donation-receipt-modal"
              role="dialog"
              aria-modal="true"
              aria-label={`Comprobante de donación ${dInq.name}`}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
              onClick={() => setInspectingDonation(null)}
            >
              <div
                className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D99B26]/40 bg-[#121715] p-5 space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4 border-b border-[#F3EFE6]/10 pb-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-mono text-[#EAB344]">
                      Revisión de comprobante de donación · {dInq.id}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#F3EFE6]">
                      {dInq.name} — {dInq.topic}
                    </h3>
                    <p className="text-xs text-[#9AA59F] font-mono tabular-nums">
                      Monto declarado:{' '}
                      <span className="text-[#F3EFE6] font-semibold">
                        {dInq.donationAmount
                          ? formatDonationAmount(dInq.donationAmount, dInq.donationCurrency)
                          : 'Sin monto especificado'}
                      </span>
                      {' · '}
                      Estado:{' '}
                      <span className={isVerified ? 'text-[#3E9E6E]' : 'text-[#EAB344]'}>
                        {dInq.donationPaymentStatus || 'Pendiente'}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDonationPhotoZoomed((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
                    >
                      {donationPhotoZoomed ? (
                        <>
                          <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                          Ajustar
                        </>
                      ) : (
                        <>
                          <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                          Ampliar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectingDonation(null)}
                      aria-label="Cerrar visor de comprobante de donación"
                      className="p-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3 flex items-center justify-center overflow-auto max-h-[60vh]">
                  <img
                    src={activePhoto.url}
                    alt={activePhoto.name || 'Comprobante de donación'}
                    className={
                      donationPhotoZoomed
                        ? 'max-w-none w-auto h-auto rounded-lg'
                        : 'max-w-full max-h-[54vh] object-contain rounded-lg'
                    }
                  />
                </div>

                {photos.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {photos.map((att, idx) => (
                      <button
                        key={att.url}
                        type="button"
                        onClick={() =>
                          setInspectingDonation({ inquiry: dInq, photoIdx: idx })
                        }
                        className={`px-2.5 py-1 rounded text-xs font-mono border transition-colors ${
                          idx === inspectingDonation.photoIdx
                            ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                            : 'border-[#F3EFE6]/15 text-[#9AA59F] hover:text-[#F3EFE6]'
                        }`}
                      >
                        Foto {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F3EFE6]/10">
                  <button
                    type="button"
                    onClick={() => {
                      setInspectingDonation(null);
                      startEditingDonationAmount(dInq);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Corregir monto
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isVerified && (
                      <button
                        type="button"
                        data-testid="admin-modal-verify-donation-btn"
                        disabled={busyId === dInq.id}
                        onClick={() => void handleDonationStatusPatch(dInq, 'Verificado')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-bold hover:brightness-110 disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Verificar pago y registrar en cuenta
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setInspectingDonation(null)}
                      className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]"
                    >
                      Cerrar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Modal de confirmación para eliminar manualmente un pedido de la Tienda */}
      {pendingDeleteOrder && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-order-modal-title"
          aria-describedby="delete-order-modal-desc"
          data-testid="admin-delete-order-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => {
            if (busyId !== pendingDeleteOrder.id) setPendingDeleteOrder(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#121715] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h3
                  id="delete-order-modal-title"
                  className="font-display text-lg font-bold text-[#F3EFE6]"
                >
                  ¿Eliminar este pedido de la tienda?
                </h3>
                <p
                  id="delete-order-modal-desc"
                  className="text-sm text-red-300 font-medium"
                >
                  El registro desaparecerá manualmente y no volverá a aparecer en la página.
                  {pendingDeleteOrder.status !== 'Cancelado'
                    ? ' El inventario de los artículos se restaurará automáticamente.'
                    : ''}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 space-y-1 text-xs">
              <p className="font-mono text-[#EAB344] font-semibold">
                {pendingDeleteOrder.orderNumber}
              </p>
              <p className="text-[#F3EFE6] font-semibold">
                {pendingDeleteOrder.customerName} — {formatCOP(pendingDeleteOrder.totalCOP)}
              </p>
              <p className="text-[#9AA59F]">{pendingDeleteOrder.email}</p>
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2"
              >
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#F3EFE6]/10">
              <button
                type="button"
                data-testid="admin-cancel-delete-order-btn"
                disabled={busyId === pendingDeleteOrder.id}
                onClick={() => setPendingDeleteOrder(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="admin-confirm-delete-order-btn"
                disabled={busyId === pendingDeleteOrder.id}
                onClick={handleConfirmDeleteOrder}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 transition-colors disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                {busyId === pendingDeleteOrder.id ? 'Eliminando...' : 'Sí, eliminar pedido'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para registrar abono, pago completo o no existe el pago / cancelación */}
      {pendingPaymentReservation &&
        (() => {
          const target = pendingPaymentReservation;
          const currentSummary = computeReservationPaymentSummary(target);
          const parsedAmt = Math.max(
            0,
            Math.round(Number(String(payAmountInput || '').replace(/[^\d.-]/g, '')) || 0)
          );
          const projectedPaid =
            payKindInput === 'no_existe_cancelacion'
              ? currentSummary.paidAmountCOP
              : currentSummary.paidAmountCOP + parsedAmt;
          const projectedRemaining = Math.max(0, target.totalCOP - projectedPaid);

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="payment-ledger-modal-title"
              data-testid="admin-payment-ledger-modal"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
              onClick={() => {
                if (busyId !== target.id) setPendingPaymentReservation(null);
              }}
            >
              <form
                noValidate
                onSubmit={handleConfirmPaymentLedger}
                className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D99B26]/45 bg-[#121715] p-6 space-y-5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#D99B26]/15 border border-[#D99B26]/45 flex items-center justify-center text-[#EAB344] shrink-0">
                      <Receipt className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3
                        id="payment-ledger-modal-title"
                        className="font-display text-lg font-bold text-[#F3EFE6]"
                      >
                        Registrar pago, abono o cancelación
                      </h3>
                      <p className="text-xs text-[#9AA59F] leading-relaxed">
                        Registra el monto y la fecha en que el cliente envió el pago para generar la{' '}
                        <span className="text-[#EAB344] font-semibold">Factura del viaje</span> o
                        notificar si el pago no existe.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar ventana de registro de pagos"
                    disabled={busyId === target.id}
                    onClick={() => setPendingPaymentReservation(null)}
                    className="p-1.5 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[#EAB344] font-semibold">{target.code}</span>
                    <span className="font-mono text-[#9AA59F]">
                      Factura: {currentSummary.invoiceNumber}
                    </span>
                  </div>
                  <p className="text-[#F3EFE6] font-semibold">
                    {target.fullName} — {target.expeditionTitle}
                  </p>
                  <p className="text-[#9AA59F] font-mono tabular-nums">
                    Total viaje: {formatCOP(target.totalCOP)} · Abonado previo:{' '}
                    {formatCOP(currentSummary.paidAmountCOP)} · Saldo actual:{' '}
                    <span className="text-[#EAB344] font-semibold">
                      {formatCOP(currentSummary.remainingBalanceCOP)}
                    </span>
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#F3EFE6]">Tipo de movimiento</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'abono',
                          label: 'Abono',
                          hint: 'Pago parcial con saldo pendiente',
                        },
                        {
                          id: 'pago_completo',
                          label: 'Pago completo',
                          hint: 'Cubre el valor total del viaje',
                        },
                        {
                          id: 'no_existe_cancelacion',
                          label: 'No existe / Cancelación',
                          hint: 'Cancela, libera cupos y avisa',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = payKindInput === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`admin-pay-kind-${opt.id}`}
                          onClick={() => {
                            setPayKindInput(opt.id);
                            setPayFormError('');
                            if (opt.id === 'pago_completo') {
                              const rem = Math.max(
                                0,
                                currentSummary.remainingBalanceCOP || target.totalCOP
                              );
                              if (rem > 0) setPayAmountInput(String(rem));
                            } else if (opt.id === 'no_existe_cancelacion') {
                              setPayAmountInput('0');
                            }
                          }}
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? opt.id === 'no_existe_cancelacion'
                                ? 'border-red-500 bg-red-950/45 text-red-100'
                                : 'border-[#D99B26] bg-[#D99B26]/15 text-[#F3EFE6]'
                              : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
                          }`}
                        >
                          <p className="text-xs font-bold">{opt.label}</p>
                          <p className="text-[10px] opacity-80 mt-0.5">{opt.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-pay-amount"
                      className="block text-xs font-medium text-[#F3EFE6]"
                    >
                      Monto que envió el cliente (COP)
                    </label>
                    <input
                      id="admin-pay-amount"
                      data-testid="admin-pay-amount-input"
                      type="number"
                      min={payKindInput === 'no_existe_cancelacion' ? 0 : 1}
                      max={100000000}
                      step={1}
                      value={payAmountInput}
                      onChange={(e) => {
                        setPayAmountInput(e.target.value);
                        if (payFormError) setPayFormError('');
                      }}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-pay-sent-at"
                      className="block text-xs font-medium text-[#F3EFE6]"
                    >
                      Cuándo envió el pago el cliente
                    </label>
                    <input
                      id="admin-pay-sent-at"
                      data-testid="admin-pay-sent-at-input"
                      type="datetime-local"
                      required
                      value={paySentAtInput}
                      onChange={(e) => {
                        setPaySentAtInput(e.target.value);
                        if (payFormError) setPayFormError('');
                      }}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-pay-ref"
                      className="block text-xs font-medium text-[#F3EFE6]"
                    >
                      Referencia / Nequi / Banco (opcional)
                    </label>
                    <input
                      id="admin-pay-ref"
                      data-testid="admin-pay-ref-input"
                      type="text"
                      maxLength={120}
                      placeholder="Ej. Nequi #884210"
                      value={payRefInput}
                      onChange={(e) => setPayRefInput(e.target.value)}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#9AA59F]/60 focus:border-[#D99B26] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-pay-note"
                      className="block text-xs font-medium text-[#F3EFE6]"
                    >
                      Observación / Motivo (opcional)
                    </label>
                    <input
                      id="admin-pay-note"
                      data-testid="admin-pay-note-input"
                      type="text"
                      maxLength={300}
                      placeholder={
                        payKindInput === 'no_existe_cancelacion'
                          ? 'Ej. Transferencia no reflejada en banco'
                          : 'Ej. Primer abono 50% validado'
                      }
                      value={payNoteInput}
                      onChange={(e) => setPayNoteInput(e.target.value)}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] placeholder:text-[#9AA59F]/60 focus:border-[#D99B26] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Vista previa del efecto */}
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
                    payKindInput === 'no_existe_cancelacion'
                      ? 'border-red-500/40 bg-red-950/30 text-red-100'
                      : 'border-[#3E9E6E]/35 bg-[#0F1E17] text-[#F3EFE6]'
                  }`}
                >
                  {payKindInput === 'no_existe_cancelacion' ? (
                    <p>
                      Al guardar se cancelará la reserva <strong>{target.code}</strong>, se liberarán{' '}
                      <strong>{target.spots}</strong> cupo(s) y se notificará al cliente que el
                      pago no existe / fue cancelado.
                    </p>
                  ) : (
                    <>
                      <p>
                        Total acumulado tras registro:{' '}
                        <strong className="font-mono text-[#3E9E6E]">
                          {formatCOP(projectedPaid)}
                        </strong>{' '}
                        · Saldo restante:{' '}
                        <strong className="font-mono text-[#EAB344]">
                          {formatCOP(projectedRemaining)}
                        </strong>
                      </p>
                      <p className="text-[11px] text-[#9AA59F]">
                        Se enviará automáticamente la Factura del viaje ({currentSummary.invoiceNumber})
                        por correo a todos los inscritos.
                        {projectedRemaining > 0
                          ? ` Se incluirá el aviso del límite (${currentSummary.deadlineDateLabel}, 5 días antes del evento) para no perder el cupo.`
                          : ''}
                      </p>
                    </>
                  )}
                </div>

                {payFormError && (
                  <p
                    role="alert"
                    className="text-xs text-red-300 bg-red-950/40 border border-red-500/35 rounded-lg px-3 py-2"
                  >
                    {payFormError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#F3EFE6]/10">
                  <button
                    type="button"
                    data-testid="admin-cancel-payment-ledger-btn"
                    disabled={busyId === target.id}
                    onClick={() => setPendingPaymentReservation(null)}
                    className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    data-testid="admin-confirm-payment-ledger-btn"
                    disabled={busyId === target.id}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-60 ${
                      payKindInput === 'no_existe_cancelacion'
                        ? 'bg-red-600 text-white hover:bg-red-500'
                        : 'bg-[#3E9E6E] text-[#0B0E0D] hover:bg-[#4cb47f]'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    {busyId === target.id
                      ? 'Registrando...'
                      : payKindInput === 'no_existe_cancelacion'
                      ? 'Confirmar pago inexistente y cancelar'
                      : 'Registrar movimiento y enviar factura'}
                  </button>
                </div>
              </form>
            </div>
          );
        })()}
      <ComprobantePreviewModal
        open={Boolean(previewComprobante)}
        reservation={previewComprobante?.reservation}
        order={previewComprobante?.order}
        siteConfig={siteConfig}
        isAdminView
        onClose={() => setPreviewComprobante(null)}
      />
    </div>
  );
}
