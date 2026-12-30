import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  FileDown,
  Flame,
  Lock,
  MessageCircle,
  Minus,
  Mountain,
  Plus,
  Snowflake,
  Upload,
  UserCheck,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { SafeImage } from './SafeImage';
import {
  ImageCropModal,
  type CroppedImageResult,
  type PendingCropImage,
} from './ImageCropModal';
import { ApiError, tribuApi } from '../utils/api';
import {
  canWriteToCloud,
  saveReservationToCloud,
  uploadReceiptToCloudMedia,
} from '../utils/cloudStore';
import { isCloudReceiptRef } from '../utils/cloudSyncHelpers';
import { downloadReservationReceiptPdf } from '../utils/pdfReceipt';
import {
  buildWhatsAppUrl,
  calculatePrivateGuidePricing,
  CANCELLATION_POLICY_SUMMARY,
  formatCOP,
  getCompanionCandidates,
  getEnabledPrivateGuideRoutes,
  getGuideCustomSpecialtyRates,
  getGuidePrivateRates,
  getGuideSpecialties,
  getTodayISO,
  getUserPurchaseConsentStatus,
  MAX_COMPANION_GUIDES,
  PRIVATE_GUIDE_VIATICOS_NOTICE,
  validateMediaFileMeta,
  validatePrivateGuideBookingInput,
  validateReservationPaymentReceipt,
} from '../utils/tribuLogic';
import type {
  Guide,
  MemberUser,
  PaymentChannel,
  PrivateGuideRouteType,
  ReceiptValidationSummary,
  Reservation,
  RoutePath,
  SiteConfig,
} from '../types/tribu';
import {
  DEEP_VERIFICATION_NOTE,
  formatPaymentChannelLabel,
  getPaymentPolicyForTotal,
  MIN_EVENT_AMOUNT_FOR_ABONO_COP,
  PAYMENT_CHANNEL_OPTIONS,
} from '../utils/receiptValidation';
import { prepareReceiptForFastVerification } from '../utils/receiptImageOptimize';

interface PrivateGuideBookingModalProps {
  guide: Guide | null;
  allGuides?: Guide[];
  currentUser: MemberUser | null;
  adminWhatsapp?: string;
  siteConfig?: Partial<SiteConfig> | null;
  suppressDismiss?: boolean;
  onClose: () => void;
  onNavigate?: (path: RoutePath) => void;
  onOpenConsentModal?: () => void;
  onBookingCreated?: (reservation: Reservation) => void;
}

function RouteTypeIcon({ type }: { type: PrivateGuideRouteType }) {
  switch (type) {
    case 'volcan':
      return <Flame className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />;
    case 'paramo':
      return <Mountain className="w-4 h-4 text-[#3E9E6E]" aria-hidden="true" />;
    case 'nevado':
      return <Snowflake className="w-4 h-4 text-sky-300" aria-hidden="true" />;
    case 'cascadas':
      return <Waves className="w-4 h-4 text-teal-300" aria-hidden="true" />;
  }
}

export function PrivateGuideBookingModal({
  guide,
  allGuides = [],
  currentUser,
  adminWhatsapp,
  siteConfig,
  suppressDismiss = false,
  onClose,
  onNavigate,
  onOpenConsentModal,
  onBookingCreated,
}: PrivateGuideBookingModalProps) {
  const todayISO = getTodayISO();
  const [routeType, setRouteType] = useState<PrivateGuideRouteType>('volcan');
  const [days, setDays] = useState(1);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [selectedCompanionIds, setSelectedCompanionIds] = useState<string[]>([]);
  const [groupSize, setGroupSize] = useState(2);
  const [startDateISO, setStartDateISO] = useState(todayISO);
  const [destinationNote, setDestinationNote] = useState('');
  const [fullName, setFullName] = useState(currentUser?.fullName || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [documentId, setDocumentId] = useState(currentUser?.documentId || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [viaticosAccepted, setViaticosAccepted] = useState(false);

  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptCloudUrl, setReceiptCloudUrl] = useState('');
  const [receiptKind, setReceiptKind] = useState<'image' | 'video'>('image');
  const [receiptName, setReceiptName] = useState('');
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel | ''>('');
  const [receiptValidation, setReceiptValidation] = useState<ReceiptValidationSummary | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [pendingCrop, setPendingCrop] = useState<PendingCropImage | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmedReservation, setConfirmedReservation] = useState<Reservation | null>(null);

  useModalDismiss(Boolean(guide) && !pendingCrop && !suppressDismiss, onClose);

  useEffect(() => {
    if (!guide) return;
    const enabled = getEnabledPrivateGuideRoutes(guide);
    setRouteType(enabled[0]?.id || 'volcan');
    setDays(1);
    setSelectedAddonIds([]);
    setSelectedCompanionIds([]);
    setGroupSize(2);
    setStartDateISO(getTodayISO());
    setDestinationNote('');
    setFullName(currentUser?.fullName || '');
    setEmail(currentUser?.email || '');
    setDocumentId(currentUser?.documentId || '');
    setPhone(currentUser?.phone || '');
    setViaticosAccepted(false);
    setReceiptUrl('');
    setReceiptCloudUrl('');
    setReceiptKind('image');
    setReceiptName('');
    setPaymentChannel('');
    setReceiptValidation(null);
    setErrors({});
    setSubmitError('');
    setConfirmedReservation(null);
  }, [
    guide?.id,
    currentUser?.fullName,
    currentUser?.email,
    currentUser?.documentId,
    currentUser?.phone,
    currentUser?.profileCompleted,
    currentUser?.consentAcceptedAt,
  ]);

  if (!guide) return null;

  const rates = getGuidePrivateRates(guide);
  const enabledRoutes = getEnabledPrivateGuideRoutes(guide);
  const customSpecialtyRates = getGuideCustomSpecialtyRates(guide);
  const companionCandidates = guide.allowCompanion
    ? getCompanionCandidates(allGuides, guide.id)
    : [];
  const selectedCompanions = companionCandidates.filter((c) =>
    selectedCompanionIds.includes(c.id)
  );
  const pricing = calculatePrivateGuidePricing({
    guide,
    routeType,
    days,
    selectedAddonIds,
    companionGuides: selectedCompanions,
  });
  const purchaseConsentStatus = getUserPurchaseConsentStatus(currentUser);

  const runFastGuideReceiptVerification = async (params: {
    filename: string;
    mimeType: string;
    dataBase64: string;
    verifyMimeType: string;
    verifyDataBase64: string;
  }) => {
    if (!paymentChannel) {
      setSubmitError('Primero selecciona si realizaste el pago por Nequi, Llave o Daviplata.');
      if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
      setPendingCrop(null);
      return;
    }
    setUploadingReceipt(true);
    setSubmitError('');
    setReceiptValidation(null);
    try {
      const checkRes = await tribuApi.validateReservationReceipt({
        filename: params.filename,
        mimeType: params.mimeType,
        dataBase64: params.dataBase64,
        verifyMimeType: params.verifyMimeType,
        verifyDataBase64: params.verifyDataBase64,
        totalCOP: pricing.totalCOP,
        selectedChannel: paymentChannel,
        saveOnValid: true,
      });
      if (!checkRes.ok || !checkRes.validation.ok) {
        setReceiptUrl('');
        setReceiptCloudUrl('');
        setReceiptName('');
        setReceiptValidation(checkRes.validation);
        setSubmitError(
          checkRes.validation.reasons[0] ||
            'El comprobante no es válido. Sube una captura real de pago al 3162270717.'
        );
        if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
        setPendingCrop(null);
        return;
      }

      let resolvedPrimaryUrl = '';
      if (checkRes.asset) {
        resolvedPrimaryUrl = checkRes.asset.url;
        setReceiptUrl(checkRes.asset.url);
        setReceiptKind('image');
        setReceiptName(checkRes.asset.name);
      } else {
        const uploaded = await tribuApi.uploadReservationReceipt({
          filename: params.filename,
          mimeType: params.mimeType,
          dataBase64: params.dataBase64,
        });
        resolvedPrimaryUrl = uploaded.asset.url;
        setReceiptUrl(uploaded.asset.url);
        setReceiptKind('image');
        setReceiptName(uploaded.asset.name);
      }

      if (isCloudReceiptRef(resolvedPrimaryUrl)) {
        setReceiptCloudUrl(resolvedPrimaryUrl);
      } else {
        void uploadReceiptToCloudMedia(params.dataBase64, params.filename, params.mimeType).then(
          (cloudUrl) => {
            if (cloudUrl) setReceiptCloudUrl(cloudUrl);
          }
        );
      }

      setReceiptValidation(checkRes.validation);
      if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
      setPendingCrop(null);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar o subir la captura del comprobante.'
      );
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleReceiptFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSubmitError('');

    const check = validateMediaFileMeta({ mimeType: file.type, sizeBytes: file.size });
    if (!check.ok || check.kind !== 'image') {
      setSubmitError(
        check.error || 'Formato no permitido. Sube una imagen JPG, PNG o WebP.'
      );
      return;
    }

    try {
      const prepared = await prepareReceiptForFastVerification(file, file.type);
      await runFastGuideReceiptVerification(prepared);
      URL.revokeObjectURL(prepared.previewUrl);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'No se pudo preparar la imagen del comprobante.'
      );
    }
  };

  const handleConfirmCroppedReceipt = async (cropped: CroppedImageResult) => {
    await runFastGuideReceiptVerification({
      filename: cropped.filename,
      mimeType: cropped.mimeType,
      dataBase64: cropped.dataBase64,
      verifyMimeType: cropped.mimeType,
      verifyDataBase64: cropped.dataBase64,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!purchaseConsentStatus.canPurchase) {
      setSubmitError(purchaseConsentStatus.message);
      return;
    }
    const validation = validatePrivateGuideBookingInput({
      guideId: guide.id,
      routeType,
      days,
      groupSize,
      startDateISO,
      fullName,
      email,
      documentId,
      phone,
      viaticosAccepted,
    });
    const receiptCheck = validateReservationPaymentReceipt({
      url: receiptUrl || receiptCloudUrl,
      kind: receiptKind,
    });
    const receiptMatchesTotal = Boolean(
      receiptValidation?.ok &&
        Math.round(receiptValidation.expectedTotalCOP) === Math.round(pricing.totalCOP)
    );
    if (
      !validation.valid ||
      !paymentChannel ||
      !receiptCheck.ok ||
      !receiptMatchesTotal
    ) {
      const mergedErrors: Record<string, string> = { ...validation.errors };
      if (!paymentChannel) {
        mergedErrors.paymentChannel =
          'Selecciona primero Nequi, Llave o Daviplata antes de contratar.';
      }
      if (!receiptCheck.ok) {
        mergedErrors.paymentReceipt =
          'Debes subir el comprobante de pago verificado para contratar al líder de expedición.';
      } else if (receiptValidation?.ok && !receiptMatchesTotal) {
        mergedErrors.paymentReceipt =
          'El valor total de la contratación cambió. Vuelve a subir y verificar el comprobante para el nuevo total.';
      } else if (!receiptValidation?.ok) {
        mergedErrors.paymentReceipt =
          receiptValidation?.reasons[0] ||
          'El comprobante no ha sido verificado. Sube una captura real de pago al 3162270717.';
      }
      setErrors(mergedErrors);
      setSubmitError(
        !validation.valid
          ? 'Revisa los campos marcados antes de confirmar la contratación.'
          : !paymentChannel
          ? 'Selecciona si realizaste el pago por Nequi, Llave o Daviplata.'
          : mergedErrors.paymentReceipt ||
            'Sube un comprobante de pago válido antes de contratar al líder de expedición.'
      );
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const res = await tribuApi.createPrivateGuideBooking({
        guideId: guide.id,
        routeType,
        days,
        groupSize,
        startDateISO,
        destinationNote: destinationNote.trim() || undefined,
        fullName: fullName.trim(),
        email: email.trim(),
        documentId: documentId.trim(),
        phone: phone.trim(),
        viaticosAccepted: true,
        ...(selectedAddonIds.length > 0 ? { selectedSpecialtyAddonIds: selectedAddonIds } : {}),
        ...(guide.allowCompanion && selectedCompanionIds.length > 0
          ? { companionGuideIds: selectedCompanionIds }
          : {}),
        paymentReceiptUrl: receiptCheck.normalizedUrl,
        paymentReceiptCloudUrl:
          receiptCloudUrl ||
          (isCloudReceiptRef(receiptCheck.normalizedUrl)
            ? receiptCheck.normalizedUrl
            : undefined),
        paymentReceiptKind: receiptKind,
        paymentReceiptName: receiptName || 'Comprobante de pago',
        paymentChannel,
        ...(receiptValidation?.referenceNumber
          ? { receiptReference: receiptValidation.referenceNumber }
          : {}),
        ...(receiptValidation?.receiptHash
          ? { receiptHash: receiptValidation.receiptHash }
          : {}),
      });
      if (canWriteToCloud()) {
        void saveReservationToCloud(res.reservation);
      }
      setConfirmedReservation(res.reservation);
      onBookingCreated?.(res.reservation);
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      }
      setSubmitError(
        err instanceof Error ? err.message : 'No se pudo registrar la contratación del líder de expedición.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappCompanionNote =
    confirmedReservation?.privateCompanionGuides && confirmedReservation.privateCompanionGuides.length > 0
      ? ` + compañero(s): ${confirmedReservation.privateCompanionGuides.map((c) => c.guideName).join(', ')}`
      : '';
  const whatsappAddonNote =
    confirmedReservation?.privateSpecialtyAddons && confirmedReservation.privateSpecialtyAddons.length > 0
      ? ` · Especialidades: ${confirmedReservation.privateSpecialtyAddons.map((a) => a.label).join(', ')}`
      : '';
  const whatsappUrl =
    confirmedReservation && adminWhatsapp
      ? buildWhatsAppUrl(
          adminWhatsapp,
          `Hola Nariño Tribu, registré la contratación privada ${confirmedReservation.code} con el líder de expedición ${guide.name}${whatsappCompanionNote}${whatsappAddonNote} para ruta de ${pricing.routeLabel} por ${pricing.days} ${pricing.days === 1 ? 'día' : 'días'} (${formatCOP(confirmedReservation.totalCOP)}).`
        )
      : null;

  const modalContent = (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="private-guide-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !pendingCrop) onClose();
        }}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-3 sm:p-4"
      >
        <div className="w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] shadow-2xl">
          {/* Header */}
          <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 bg-[#0E1311] border-b border-[#F3EFE6]/10">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-1.5 text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Volver</span>
            </button>
            <p className="text-xs font-mono text-[#EAB344] hidden sm:block">
              Contratación de líder de expedición · Ruta privada
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar contratación de líder de expedición"
              className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
            {/* Guide Banner */}
            <div className="flex items-center gap-4 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4">
              <div className="w-12 h-14 rounded-xl overflow-hidden bg-[#181F1C] border border-[#D99B26]/40 flex items-center justify-center font-display text-base font-bold text-[#EAB344] shrink-0">
                {guide.photoUrl ? (
                  <SafeImage
                    src={guide.photoUrl}
                    alt={guide.name}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  guide.initials
                )}
              </div>
              <div className="min-w-0">
                <h2
                  id="private-guide-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-[#F3EFE6] truncate"
                >
                  Contratar a {guide.name}
                </h2>
                <p className="text-xs text-[#3E9E6E] truncate">
                  {getGuideSpecialties(guide).join(' · ')}
                </p>
                <p className="text-xs text-[#9AA59F] truncate">
                  {guide.role} · {guide.territory}
                </p>
              </div>
            </div>

            {confirmedReservation ? (
              <div
                data-testid="private-guide-confirmation"
                className="rounded-xl border border-[#3E9E6E]/45 bg-[#0B0E0D] p-6 space-y-5"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#3E9E6E] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
                      ¡Contratación privada registrada!
                    </h3>
                    <p className="text-xs text-[#9AA59F] leading-relaxed">
                      Tu solicitud quedó registrada para verificación de pago con el código{' '}
                      <strong className="font-mono text-[#EAB344]">
                        {confirmedReservation.code}
                      </strong>
                      .
                    </p>
                  </div>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#F3EFE6]/10 bg-[#121715] p-4 text-xs">
                  <div>
                    <dt className="text-[#9AA59F]">Líder de expedición asignado</dt>
                    <dd className="font-semibold text-[#F3EFE6] mt-0.5">{guide.name}</dd>
                  </div>
                  {confirmedReservation.privateCompanionGuides &&
                    confirmedReservation.privateCompanionGuides.length > 0 && (
                      <div>
                        <dt className="text-[#9AA59F]">Compañero(s) adicional(es)</dt>
                        <dd className="font-semibold text-[#3E9E6E] mt-0.5">
                          {confirmedReservation.privateCompanionGuides
                            .map((c) => c.guideName)
                            .join(', ')}
                        </dd>
                      </div>
                    )}
                  {confirmedReservation.privateSpecialtyAddons &&
                    confirmedReservation.privateSpecialtyAddons.length > 0 && (
                      <div className="sm:col-span-2">
                        <dt className="text-[#9AA59F]">Especialidades adicionales</dt>
                        <dd className="font-semibold text-[#F3EFE6] mt-0.5">
                          {confirmedReservation.privateSpecialtyAddons
                            .map((a) =>
                              a.dailyRateCOP > 0
                                ? `${a.label} (${formatCOP(a.dailyRateCOP)}/día)`
                                : `${a.label} (Incluido)`
                            )
                            .join(' · ')}
                        </dd>
                      </div>
                    )}
                  <div>
                    <dt className="text-[#9AA59F]">Tipo de ruta</dt>
                    <dd className="font-semibold text-[#F3EFE6] mt-0.5">{pricing.routeLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-[#9AA59F]">Duración y fecha</dt>
                    <dd className="font-mono text-[#F3EFE6] mt-0.5">
                      {confirmedReservation.dateLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9AA59F]">Total honorarios</dt>
                    <dd className="font-mono text-base font-bold text-[#EAB344] mt-0.5">
                      {formatCOP(confirmedReservation.totalCOP)}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/10 px-4 py-3 text-xs text-[#F3EFE6]/90 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{PRIVATE_GUIDE_VIATICOS_NOTICE}</span>
                </div>

                {confirmedReservation.paymentStatus !== 'Verificado' && (
                  <p
                    data-testid="private-guide-invoice-pending"
                    className="rounded-lg border border-[#F3EFE6]/10 bg-[#121715] px-4 py-2.5 text-xs text-[#9AA59F]"
                  >
                    El comprobante de pago en PDF se enviará a tu correo y se habilitará para descarga en <strong className="text-[#F3EFE6]">Mi Tribu</strong> cuando verifiquemos tu pago.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                  {confirmedReservation.paymentStatus === 'Verificado' && (
                    <button
                      type="button"
                      data-testid="private-guide-download-pdf"
                      onClick={() =>
                        void downloadReservationReceiptPdf(confirmedReservation, {
                          origin: typeof window !== 'undefined' ? window.location.origin : '',
                          siteConfig,
                        })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D99B26]/60 bg-[#181F1C] text-[#EAB344] text-xs font-semibold hover:bg-[#D99B26]/15 transition-colors"
                    >
                      <FileDown className="w-4 h-4" aria-hidden="true" />
                      Descargar comprobante de pago PDF
                    </button>
                  )}
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4cb47f] transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                      Coordinar por WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors"
                  >
                    Finalizar
                  </button>
                </div>
              </div>
            ) : !purchaseConsentStatus.canPurchase ? (
              <div
                data-testid="private-guide-consent-gate"
                className="rounded-xl border border-[#D99B26]/45 bg-[#0B0E0D] p-5 sm:p-6 space-y-4"
              >
                {currentUser && (
                  <div className="flex items-center gap-2 text-xs bg-[#121715] border border-[#3E9E6E]/30 rounded-lg px-3 py-2">
                    <UserCheck className="w-3.5 h-3.5 text-[#3E9E6E] shrink-0" aria-hidden="true" />
                    <span className="text-[#9AA59F] truncate">
                      Cuenta: <strong className="text-[#F3EFE6]">{currentUser.fullName}</strong>
                    </span>
                  </div>
                )}

                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#D99B26]/15 border border-[#D99B26]/40 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5 text-[#EAB344]" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <h3 className="font-display text-base sm:text-lg font-bold text-[#F3EFE6]">
                      {!currentUser
                        ? 'Inicia sesión y completa tu consentimiento para contratar'
                        : 'Completa tu consentimiento informado para contratar'}
                    </h3>
                    <p className="text-xs text-[#9AA59F] leading-relaxed">
                      {!currentUser
                        ? 'Para contratar un líder de expedición privado o realizar cualquier compra en Nariño Tribu debes iniciar sesión y llenar todos los datos de tu consentimiento informado.'
                        : 'No puedes contratar ni realizar pagos hasta tener llenos y firmados todos los datos de tu consentimiento informado.'}
                    </p>
                  </div>
                </div>

                {currentUser && purchaseConsentStatus.missingLabels.length > 0 && (
                  <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#121715] p-3 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#EAB344]">
                      Datos pendientes en tu consentimiento ({purchaseConsentStatus.missingLabels.length}):
                    </p>
                    <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                      {purchaseConsentStatus.missingLabels.join(' · ')}
                    </p>
                  </div>
                )}

                {currentUser && enabledRoutes.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                    {enabledRoutes.map((rt) => (
                      <div
                        key={rt.id}
                        className="rounded-lg border border-[#F3EFE6]/10 bg-[#121715] px-3 py-2 space-y-0.5"
                      >
                        <p className="text-[11px] text-[#9AA59F]">{rt.label}</p>
                        <p className="font-mono font-semibold text-[#EAB344] tabular-nums">
                          {formatCOP(rates[rt.id])} / día
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {submitError && (
                  <p role="alert" className="text-xs text-red-300 bg-red-950/30 border border-red-500/35 rounded-lg px-3 py-2">
                    {submitError}
                  </p>
                )}

                {!currentUser ? (
                  <button
                    type="button"
                    data-testid="private-guide-login-cta"
                    onClick={() => {
                      onClose();
                      onNavigate?.('/acceso');
                    }}
                    className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs sm:text-sm font-semibold hover:bg-[#EAB344] transition-colors flex items-center justify-center gap-2"
                  >
                    <UserCheck className="w-4 h-4" aria-hidden="true" />
                    Iniciar sesión / Crear cuenta
                  </button>
                ) : (
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      data-testid="private-guide-complete-consent-btn"
                      onClick={() => onOpenConsentModal?.()}
                      className="flex-1 py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs sm:text-sm font-semibold hover:bg-[#EAB344] transition-colors flex items-center justify-center gap-2"
                    >
                      <UserCheck className="w-4 h-4" aria-hidden="true" />
                      Completar consentimiento informado
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate?.('/acceso');
                      }}
                      className="px-4 py-3 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]"
                    >
                      Ir a Mi Tribu
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                {/* Step 1: Route Type Selection */}
                {enabledRoutes.length > 0 ? (
                  <fieldset className="space-y-3">
                    <legend className="text-xs font-mono uppercase tracking-wider text-[#EAB344]">
                      1. Selecciona el tipo de ruta (tarifa diaria del líder de expedición)
                    </legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {enabledRoutes.map((route) => {
                        const selected = routeType === route.id;
                        const rateCOP = rates[route.id];
                        return (
                          <button
                            key={route.id}
                            type="button"
                            data-testid={`private-route-${route.id}`}
                            aria-pressed={selected}
                            onClick={() => setRouteType(route.id)}
                            className={`text-left rounded-xl border p-3.5 transition-all space-y-1.5 ${
                              selected
                                ? 'border-[#D99B26] bg-[#D99B26]/12 shadow-[0_0_0_1px_rgba(217,155,38,0.45)]'
                                : 'border-[#F3EFE6]/12 bg-[#0B0E0D] hover:border-[#F3EFE6]/30'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-[#F3EFE6]">
                                <RouteTypeIcon type={route.id} />
                                {route.label}
                              </span>
                              <span className="font-mono text-xs font-bold text-[#EAB344] tabular-nums">
                                {formatCOP(rateCOP)} / día
                              </span>
                            </div>
                            <p className="text-[11px] text-[#9AA59F] leading-snug">
                              {route.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                ) : (
                  <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] p-4 text-xs text-[#9AA59F]">
                    Este líder de expedición no tiene rutas estándar activas en este momento.
                    {customSpecialtyRates.length > 0
                      ? ' Selecciona abajo alguna de sus especialidades disponibles.'
                      : ''}
                  </div>
                )}

                {/* Optional Custom Specialties */}
                {customSpecialtyRates.length > 0 && (
                  <fieldset className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] p-4 space-y-3">
                    <legend className="text-xs font-mono uppercase tracking-wider text-[#EAB344] px-1">
                      Especialidades adicionales (opcional)
                    </legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {customSpecialtyRates.map((addon) => {
                        const checked = selectedAddonIds.includes(addon.id);
                        return (
                          <label
                            key={addon.id}
                            data-testid={`private-addon-${addon.id}`}
                            className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                              checked
                                ? 'border-[#D99B26] bg-[#D99B26]/12 text-[#F3EFE6]'
                                : 'border-[#F3EFE6]/12 bg-[#121715] text-[#CBD5D0] hover:border-[#F3EFE6]/30'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedAddonIds((prev) =>
                                    e.target.checked
                                      ? [...prev, addon.id]
                                      : prev.filter((id) => id !== addon.id)
                                  )
                                }
                                className="h-4 w-4 rounded border-[#D99B26]/60 bg-[#0B0E0D] accent-[#D99B26] shrink-0"
                              />
                              <span className="text-xs font-medium truncate">{addon.label}</span>
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-[#EAB344] whitespace-nowrap shrink-0 tabular-nums">
                              {addon.dailyRateCOP > 0
                                ? `+${formatCOP(addon.dailyRateCOP)} / día`
                                : 'Incluido'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Optional Companion Co-Leader Selection */}
                {guide.allowCompanion && companionCandidates.length > 0 && (
                  <fieldset
                    data-testid="private-companions-section"
                    className="rounded-xl border border-[#3E9E6E]/35 bg-[#0B0E0D] p-4 space-y-3"
                  >
                    <div className="space-y-0.5">
                      <legend className="text-xs font-mono uppercase tracking-wider text-[#6EE2A7] px-1">
                        Agregar otro compañero (opcional)
                      </legend>
                      <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                        ¿Necesitas sumar otro compañero del equipo (por ejemplo, alguien bilingüe o que conozca más rutas)? Selecciónalo aquí para incluirlo en esta misma contratación.
                      </p>
                    </div>
                    <div className="space-y-2">
                      {companionCandidates.map((cand) => {
                        const checked = selectedCompanionIds.includes(cand.id);
                        const atLimit =
                          !checked && selectedCompanionIds.length >= MAX_COMPANION_GUIDES;
                        const compRates = getGuidePrivateRates(cand);
                        const compDaily = compRates[routeType];
                        const compSpecs = getGuideSpecialties(cand);
                        return (
                          <label
                            key={cand.id}
                            data-testid={`private-companion-${cand.id}`}
                            className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                              atLimit
                                ? 'opacity-50 cursor-not-allowed border-[#F3EFE6]/10 bg-[#121715]'
                                : checked
                                ? 'cursor-pointer border-[#D99B26] bg-[#D99B26]/12 shadow-[0_0_0_1px_rgba(217,155,38,0.35)]'
                                : 'cursor-pointer border-[#F3EFE6]/12 bg-[#121715] hover:border-[#F3EFE6]/30'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={atLimit}
                                onChange={(e) =>
                                  setSelectedCompanionIds((prev) =>
                                    e.target.checked
                                      ? [...prev, cand.id]
                                      : prev.filter((id) => id !== cand.id)
                                  )
                                }
                                className="h-4 w-4 rounded border-[#D99B26]/60 bg-[#0B0E0D] accent-[#D99B26] shrink-0"
                              />
                              <div className="w-10 h-12 rounded-lg overflow-hidden bg-[#181F1C] border border-[#D99B26]/35 flex items-center justify-center font-display text-xs font-bold text-[#EAB344] shrink-0">
                                {cand.photoUrl ? (
                                  <SafeImage
                                    src={cand.photoUrl}
                                    alt={cand.name}
                                    className="w-full h-full object-cover object-top"
                                  />
                                ) : (
                                  cand.initials
                                )}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-xs sm:text-sm font-semibold text-[#F3EFE6] truncate">
                                  {cand.name}
                                </p>
                                <p className="text-[11px] text-[#6EE2A7] truncate">
                                  {compSpecs.join(' · ')}
                                </p>
                                <p className="text-[11px] text-[#9AA59F] truncate">
                                  {cand.languages.join(' · ')} · {cand.territory}
                                </p>
                              </div>
                            </div>
                            <span className="font-mono text-xs font-bold text-[#EAB344] whitespace-nowrap shrink-0 tabular-nums">
                              +{formatCOP(compDaily)} / día
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Step 2: Day Incrementer / Cost Stepper */}
                <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#EAB344]">
                        2. Días de contratación
                      </p>
                      <p className="text-xs text-[#9AA59F]">
                        Cada día adicional suma{' '}
                        <strong className="font-mono text-[#F3EFE6]">
                          +{formatCOP(pricing.combinedDailyRateCOP)}
                        </strong>{' '}
                        al valor total.
                      </p>
                    </div>

                    <div className="inline-flex items-center gap-2 self-start sm:self-auto">
                      <button
                        type="button"
                        data-testid="private-days-minus"
                        aria-label="Restar un día"
                        disabled={days <= 1}
                        onClick={() => setDays((d) => Math.max(1, d - 1))}
                        className="w-9 h-9 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-40 transition-colors"
                      >
                        <Minus className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <div
                        data-testid="private-days-count"
                        className="min-w-[84px] text-center font-mono text-sm font-bold text-[#F3EFE6] tabular-nums"
                      >
                        {pricing.days} {pricing.days === 1 ? 'día' : 'días'}
                      </div>
                      <button
                        type="button"
                        data-testid="private-days-plus"
                        aria-label="Sumar un día"
                        disabled={days >= 15}
                        onClick={() => setDays((d) => Math.min(15, d + 1))}
                        className="w-9 h-9 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 flex items-center justify-center text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-40 transition-colors"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Live Price Breakdown */}
                  <div className="pt-3 border-t border-[#F3EFE6]/10 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[#9AA59F]">
                      <span>
                        {guide.name} · día 1 ({pricing.routeLabel})
                      </span>
                      <span className="font-mono text-[#F3EFE6] tabular-nums">
                        {formatCOP(pricing.dailyRateCOP)}
                      </span>
                    </div>
                    {pricing.addons.map((addon) => (
                      <div key={addon.id} className="flex items-center justify-between text-[#9AA59F]">
                        <span>Especialidad: {addon.label} (día 1)</span>
                        <span className="font-mono text-[#F3EFE6] tabular-nums">
                          {addon.dailyRateCOP > 0 ? `+${formatCOP(addon.dailyRateCOP)}` : 'Incluido'}
                        </span>
                      </div>
                    ))}
                    {pricing.companions.map((comp) => (
                      <div
                        key={comp.guideId}
                        className="flex items-center justify-between text-[#9AA59F]"
                      >
                        <span>
                          Compañero: {comp.guideName} · día 1 ({pricing.routeLabel})
                        </span>
                        <span className="font-mono text-[#6EE2A7] tabular-nums">
                          +{formatCOP(comp.dailyRateCOP)}
                        </span>
                      </div>
                    ))}
                    {pricing.additionalDaysCount > 0 && (
                      <div className="flex items-center justify-between text-[#9AA59F]">
                        <span>
                          Aumento por {pricing.additionalDaysCount}{' '}
                          {pricing.additionalDaysCount === 1 ? 'día adicional' : 'días adicionales'}{' '}
                          ({formatCOP(pricing.combinedDailyRateCOP)} × {pricing.additionalDaysCount})
                        </span>
                        <span className="font-mono text-[#3E9E6E] tabular-nums">
                          +{formatCOP(pricing.additionalDaysCOP)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-2 border-t border-[#F3EFE6]/10">
                      <span className="font-semibold text-[#F3EFE6]">
                        Total honorarios ({pricing.companions.length > 0 ? `${pricing.companions.length + 1} líderes · ` : ''}
                        {pricing.days} {pricing.days === 1 ? 'día' : 'días'})
                      </span>
                      <span
                        data-testid="private-guide-total"
                        className="font-mono text-lg font-bold text-[#EAB344] tabular-nums"
                      >
                        {formatCOP(pricing.totalCOP)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Step 3: Schedule & Contractor Details */}
                <div className="space-y-4">
                  <p className="text-xs font-mono uppercase tracking-wider text-[#EAB344]">
                    3. Fecha y datos del contratante
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="pg-date"
                        className="flex items-center gap-1.5 text-xs text-[#9AA59F] mb-1"
                      >
                        <Calendar className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" />
                        Fecha de inicio
                      </label>
                      <input
                        id="pg-date"
                        type="date"
                        min={todayISO}
                        value={startDateISO}
                        onChange={(e) => setStartDateISO(e.target.value)}
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                      />
                      {errors.startDateISO && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.startDateISO}</p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="pg-group"
                        className="flex items-center gap-1.5 text-xs text-[#9AA59F] mb-1"
                      >
                        <Users className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" />
                        Personas en tu grupo
                      </label>
                      <input
                        id="pg-group"
                        type="number"
                        min={1}
                        max={20}
                        value={groupSize}
                        onChange={(e) =>
                          setGroupSize(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                        }
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                      />
                      {errors.groupSize && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.groupSize}</p>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="pg-dest" className="block text-xs text-[#9AA59F] mb-1">
                        Destino o ruta específica (opcional)
                      </label>
                      <input
                        id="pg-dest"
                        type="text"
                        value={destinationNote}
                        onChange={(e) => setDestinationNote(e.target.value)}
                        placeholder={`Ej. ${pricing.routeLabel} en ${guide.territory}`}
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                      />
                    </div>

                    <div>
                      <label htmlFor="pg-name" className="block text-xs text-[#9AA59F] mb-1">
                        Nombre completo del contratante *
                      </label>
                      <input
                        id="pg-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ej. Santiago Franco"
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                      />
                      {errors.fullName && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.fullName}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="pg-email" className="block text-xs text-[#9AA59F] mb-1">
                        Correo electrónico *
                      </label>
                      <input
                        id="pg-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="correo@ejemplo.com"
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                      />
                      {errors.email && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.email}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="pg-doc" className="block text-xs text-[#9AA59F] mb-1">
                        Documento de identidad *
                      </label>
                      <input
                        id="pg-doc"
                        type="text"
                        required
                        value={documentId}
                        onChange={(e) => setDocumentId(e.target.value)}
                        placeholder="C.C. / Pasaporte"
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                      />
                      {errors.documentId && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.documentId}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="pg-phone" className="block text-xs text-[#9AA59F] mb-1">
                        WhatsApp / Teléfono *
                      </label>
                      <input
                        id="pg-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Ej. 310 000 0000"
                        className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6]"
                      />
                      {errors.phone && (
                        <p className="text-[11px] text-red-300 mt-1">{errors.phone}</p>
                      )}
                    </div>
                  </div>

                  {/* Mandatory Receipt Upload */}
                  {(() => {
                    const guidePolicy = getPaymentPolicyForTotal(pricing.totalCOP);
                    const receiptMatchesTotal = Boolean(
                      receiptValidation?.ok &&
                        Math.round(receiptValidation.expectedTotalCOP) ===
                          Math.round(pricing.totalCOP)
                    );
                    return (
                      <div className="rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] p-4 space-y-3">
                        <div className="space-y-1.5 border-b border-[#F3EFE6]/12 pb-3">
                          <p className="text-sm sm:text-base font-semibold text-white leading-snug">
                            Transferencias al{' '}
                            <span className="font-mono font-bold text-white">3162270717</span> a nombre de{' '}
                            <span className="font-bold text-white">Luis Guerrero</span>.
                          </p>
                          <p className="text-xs text-[#C2CCC6] leading-relaxed">
                            {guidePolicy.abonoAllowed
                              ? `Puedes enviar pago total (${formatCOP(pricing.totalCOP)}) o un abono. Si envías menos te indicaremos cuánto falta por pagar (límite saldo: 5 días antes).`
                              : `Solo pago total (${formatCOP(pricing.totalCOP)}): eventos menores a ${formatCOP(MIN_EVENT_AMOUNT_FOR_ABONO_COP)} no permiten abonos.`}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Medio de pago">
                          {PAYMENT_CHANNEL_OPTIONS.map((opt) => {
                            const active = paymentChannel === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => {
                                  setPaymentChannel(opt.id);
                                  setSubmitError('');
                                  if (errors.paymentChannel) {
                                    setErrors((prev) => {
                                      const next = { ...prev };
                                      delete next.paymentChannel;
                                      return next;
                                    });
                                  }
                                }}
                                className={`rounded-lg border px-2 py-2 text-center text-xs font-bold transition-colors ${
                                  active
                                    ? 'border-[#D99B26] bg-[#D99B26]/18 text-[#EAB344]'
                                    : 'border-[#F3EFE6]/15 bg-[#121715] text-[#F3EFE6] hover:border-[#F3EFE6]/35'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {errors.paymentChannel && (
                          <p role="alert" className="text-[11px] text-red-300">
                            {errors.paymentChannel}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-medium text-[#F3EFE6]">
                            Comprobante de pago <span className="text-[#EAB344]">* obligatorio</span>
                          </p>
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/50 bg-[#121715] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] cursor-pointer transition-colors">
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {uploadingReceipt
                                ? 'Verificando...'
                                : paymentChannel
                                ? `Subir ${formatPaymentChannelLabel(paymentChannel)}`
                                : 'Subir captura'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={(e) => {
                                if (!paymentChannel) {
                                  e.target.value = '';
                                  setSubmitError('Elige primero Nequi, Llave o Daviplata antes de subir el comprobante.');
                                  return;
                                }
                                handleReceiptFileSelected(e);
                              }}
                              disabled={uploadingReceipt}
                              className="sr-only"
                            />
                          </label>
                        </div>
                        {uploadingReceipt && (
                          <div className="rounded-lg border border-[#D99B26]/50 bg-[#121715] px-3 py-2.5 space-y-1.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#EAB344]">
                              <span className="w-3.5 h-3.5 rounded-full border-2 border-[#EAB344]/30 border-t-[#EAB344] animate-spin shrink-0" />
                              Verificando comprobante...
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#1D2522] overflow-hidden">
                              <div className="h-full w-2/3 rounded-full bg-[#D99B26] animate-pulse" />
                            </div>
                          </div>
                        )}
                        {receiptUrl && !uploadingReceipt && (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#3E9E6E]/35 bg-[#121715] px-3 py-2 text-xs">
                            <div className="space-y-0.5">
                              <span className="block text-[#3E9E6E]">
                                {receiptValidation?.ok
                                  ? receiptValidation.classification === 'pago_completo'
                                    ? `Tu pago está totalmente pagado (${formatCOP(receiptValidation.amountCOP)}). ${DEEP_VERIFICATION_NOTE}`
                                    : `Queda un faltante de ${formatCOP(receiptValidation.remainingBalanceCOP)} por pagar (límite 5 días antes). ${DEEP_VERIFICATION_NOTE}`
                                  : `Comprobante adjunto: ${receiptName}`}
                              </span>
                              {receiptValidation?.ok &&
                                receiptValidation.expectedTotalCOP > 0 &&
                                receiptValidation.amountCOP >
                                  receiptValidation.expectedTotalCOP && (
                                  <span className="block font-semibold text-[#EAB344]">
                                    Gracias por tu pago extra, estás donando{' '}
                                    {formatCOP(
                                      receiptValidation.amountCOP -
                                        receiptValidation.expectedTotalCOP
                                    )}
                                    .
                                  </span>
                                )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setReceiptUrl('');
                                setReceiptCloudUrl('');
                                setReceiptName('');
                                setReceiptValidation(null);
                              }}
                              className="text-[11px] text-[#9AA59F] hover:text-red-300 shrink-0"
                            >
                              Quitar
                            </button>
                          </div>
                        )}
                        {receiptUrl && receiptValidation?.ok && !receiptMatchesTotal && (
                          <p role="alert" className="text-[11px] text-[#EAB344]">
                            El total de la contratación cambió. Vuelve a subir el comprobante para
                            verificarlo con el nuevo valor ({formatCOP(pricing.totalCOP)}).
                          </p>
                        )}
                        {errors.paymentReceipt && (
                          <p role="alert" className="text-[11px] text-red-300">
                            {errors.paymentReceipt}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Mandatory Notice BEFORE completing payment */}
                <div
                  data-testid="viaticos-notice"
                  role="note"
                  className="rounded-xl border border-[#D99B26]/55 bg-[#D99B26]/12 p-4 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="w-5 h-5 text-[#EAB344] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#EAB344]">
                        Aviso importante antes de finalizar el pago
                      </p>
                      <p className="text-xs sm:text-sm text-[#F3EFE6] leading-relaxed">
                        {PRIVATE_GUIDE_VIATICOS_NOTICE}
                      </p>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-[#D99B26]/25">
                    <input
                      type="checkbox"
                      data-testid="viaticos-accept-checkbox"
                      checked={viaticosAccepted}
                      onChange={(e) => {
                        setViaticosAccepted(e.target.checked);
                        if (e.target.checked && errors.viaticosAccepted) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.viaticosAccepted;
                            return next;
                          });
                        }
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-[#D99B26]/60 bg-[#0B0E0D] accent-[#D99B26]"
                    />
                    <span className="text-xs text-[#F3EFE6]/95 leading-snug">
                      Confirmo que entiendo y acepto que los{' '}
                      <strong className="text-[#EAB344]">
                        viáticos y gastos adicionales del líder de expedición corren por cuenta del contratante
                      </strong>
                      .
                    </span>
                  </label>

                  {errors.viaticosAccepted && (
                    <p role="alert" className="text-xs text-red-300 font-medium">
                      {errors.viaticosAccepted}
                    </p>
                  )}
                </div>

                <div
                  data-testid="private-guide-cancellation-policy"
                  className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] px-3.5 py-2.5 text-[11px] text-[#9AA59F] leading-relaxed flex items-start gap-2.5"
                >
                  <Clock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                  <p>
                    <strong className="text-[#EAB344]">Política de cancelaciones:</strong>{' '}
                    {CANCELLATION_POLICY_SUMMARY}
                  </p>
                </div>

                {submitError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-500/40 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200"
                  >
                    {submitError}
                  </p>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#F3EFE6]/10">
                  <div className="text-xs text-[#9AA59F]">
                    <span>Total a pagar por acompañamiento: </span>
                    <strong className="font-mono text-base text-[#EAB344] tabular-nums">
                      {formatCOP(pricing.totalCOP)}
                    </strong>
                  </div>
                  <button
                    type="submit"
                    data-testid="private-guide-submit"
                    data-cursor-fx="fire"
                    disabled={submitting || uploadingReceipt}
                    className="px-5 py-3 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs sm:text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
                  >
                    {submitting
                      ? 'Registrando contratación...'
                      : `Confirmar contratación (${formatCOP(pricing.totalCOP)})`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <ImageCropModal
        pending={pendingCrop}
        defaultAspect="original"
        title="Ajustar captura del comprobante"
        uploading={uploadingReceipt}
        onCancel={() => {
          if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
          setPendingCrop(null);
        }}
        onConfirm={handleConfirmCroppedReceipt}
      />
    </>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}
