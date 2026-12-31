import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { ApiError, tribuApi } from '../utils/api';
import { canWriteToCloud, saveInquiryToCloud } from '../utils/cloudStore';
import { prepareReceiptForFastVerification } from '../utils/receiptImageOptimize';
import {
  formatCOPSimple,
  formatDonationReceiptMessage,
  formatPaymentChannelLabel,
  normalizeReceiptReference,
  PAYMENT_CHANNEL_OPTIONS,
} from '../utils/receiptValidation';
import {
  formatDonationAmount,
  isSafeMediaUrl,
  MAX_DONATION_ATTACHMENTS,
  parseDonationAmount,
  resolveTerritoryContent,
  validateInquiryInput,
  validateMediaFileMeta,
} from '../utils/tribuLogic';
import type {
  DonationCurrency,
  InquiryAttachment,
  MemberUser,
  PaymentChannel,
  ReceiptValidationSummary,
  TerritoryContent,
} from '../types/tribu';

interface TerritorioPageProps {
  user: MemberUser | null;
  territory: TerritoryContent;
}

function inferImageMimeType(file: File): string {
  if (file.type && file.type.trim()) return file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return '';
}

export function TerritorioPage({ user, territory }: TerritorioPageProps) {
  const content = useMemo(() => resolveTerritoryContent(territory), [territory]);
  const donationTypes = content.donationTypes;

  const [name, setName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [organization, setOrganization] = useState('');
  const [topic, setTopic] = useState(() => donationTypes[0] || 'Donación económica para conservación');
  const [donationAmountInput, setDonationAmountInput] = useState('');
  const [donationCurrency, setDonationCurrency] = useState<DonationCurrency>('COP');
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel | ''>('');
  const [copiedPaymentNumber, setCopiedPaymentNumber] = useState(false);
  const [message, setMessage] = useState('');
  const [receiptPhotos, setReceiptPhotos] = useState<InquiryAttachment[]>([]);
  const [verifiedByUrl, setVerifiedByUrl] = useState<Record<string, ReceiptValidationSummary>>({});
  const [verifyingPreviewUrl, setVerifyingPreviewUrl] = useState('');
  const [verifyingElapsedMs, setVerifyingElapsedMs] = useState(0);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sentResult, setSentResult] = useState<{
    id: string;
    topic: string;
    donationAmount?: number;
    donationCurrency?: DonationCurrency;
    verifiedTotalCOP?: number;
    attachments: InquiryAttachment[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const receiptTimerRef = useRef<number | null>(null);

  const verifiedDonationTotalCOP = useMemo(
    () =>
      receiptPhotos.reduce((sum, att) => {
        const amt = verifiedByUrl[att.url]?.amountCOP || 0;
        return sum + amt;
      }, 0),
    [receiptPhotos, verifiedByUrl]
  );

  const stopReceiptTimer = () => {
    if (receiptTimerRef.current !== null) {
      window.clearInterval(receiptTimerRef.current);
      receiptTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopReceiptTimer();
    };
  }, []);

  useEffect(() => {
    if (donationTypes.length > 0 && !donationTypes.includes(topic)) {
      setTopic(donationTypes[0]);
    }
  }, [donationTypes, topic]);

  const handleCopyDonationNumber = async () => {
    const valueToCopy = content.donationPaymentCopyValue.trim();
    if (!valueToCopy) return;
    try {
      await navigator.clipboard.writeText(valueToCopy);
      setCopiedPaymentNumber(true);
      window.setTimeout(() => setCopiedPaymentNumber(false), 2200);
    } catch {
      setCopiedPaymentNumber(false);
    }
  };

  const handleReceiptFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setPhotoError('');
    if (!paymentChannel) {
      setPhotoError('Selecciona primero si realizaste el pago por Nequi, Llave o Daviplata.');
      return;
    }
    const remainingSlots = MAX_DONATION_ATTACHMENTS - receiptPhotos.length;
    if (remainingSlots <= 0) {
      setPhotoError(`Puedes adjuntar máximo ${MAX_DONATION_ATTACHMENTS} fotos de comprobantes.`);
      return;
    }

    const filesToUpload = files.slice(0, remainingSlots);
    const ignoredCount = files.length - filesToUpload.length;
    const uploadErrors: string[] = [];
    const uploaded: InquiryAttachment[] = [];
    const nextVerified: Record<string, ReceiptValidationSummary> = { ...verifiedByUrl };

    setUploadingPhotos(true);
    try {
      for (const file of filesToUpload) {
        const mimeType = inferImageMimeType(file);
        const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
        if (!check.ok || check.kind !== 'image') {
          uploadErrors.push(
            `${file.name}: ${
              check.kind && check.kind !== 'image'
                ? 'Solo se permiten fotos (JPG, PNG o WebP).'
                : check.error || 'Formato no válido (usa JPG, PNG o WebP máx. 5 MB).'
            }`
          );
          continue;
        }

        let localPreviewUrl = '';
        stopReceiptTimer();
        const startedAt = Date.now();
        setVerifyingElapsedMs(0);
        receiptTimerRef.current = window.setInterval(() => {
          setVerifyingElapsedMs(Date.now() - startedAt);
        }, 100);

        try {
          const prepared = await prepareReceiptForFastVerification(file, mimeType);
          localPreviewUrl = prepared.previewUrl;
          setVerifyingPreviewUrl(prepared.previewUrl);

          const checkRes = await tribuApi.validateDonationReceipt({
            filename: prepared.filename,
            mimeType: prepared.mimeType,
            dataBase64: prepared.dataBase64,
            verifyMimeType: prepared.verifyMimeType,
            verifyDataBase64: prepared.verifyDataBase64,
            selectedChannel: paymentChannel,
            saveOnValid: true,
          });

          if (!checkRes.ok || !checkRes.validation.ok) {
            uploadErrors.push(
              `${file.name}: ${
                checkRes.validation.reasons[0] ||
                'La imagen no parece ser un comprobante válido al 3162270717.'
              }`
            );
            continue;
          }

          const canonicalRef =
            normalizeReceiptReference(checkRes.validation.referenceNumber) || undefined;
          if (canonicalRef) {
            const alreadyAttachedInForm = [...receiptPhotos, ...uploaded].some(
              (att) => normalizeReceiptReference(att.referenceNumber) === canonicalRef
            );
            if (alreadyAttachedInForm) {
              uploadErrors.push(
                `${file.name}: Este comprobante (Ref. ${canonicalRef}) ya está adjunto en esta donación.`
              );
              continue;
            }
          }

          let savedUrl = checkRes.asset?.url || '';
          let savedName = checkRes.asset?.name || prepared.filename;
          if (!savedUrl) {
            const fallbackUpload = await tribuApi.uploadSupportMedia({
              filename: prepared.filename,
              mimeType: prepared.mimeType,
              dataBase64: prepared.dataBase64,
            });
            savedUrl = fallbackUpload.asset.url;
            savedName = fallbackUpload.asset.name;
          }

          uploaded.push({
            url: savedUrl,
            kind: 'image',
            name: savedName,
            ...(canonicalRef ? { referenceNumber: canonicalRef } : {}),
          });
          nextVerified[savedUrl] = checkRes.validation;
        } catch (err) {
          uploadErrors.push(
            `${file.name}: ${
              err instanceof Error ? err.message : 'No se pudo verificar o subir el comprobante.'
            }`
          );
        } finally {
          stopReceiptTimer();
          setVerifyingPreviewUrl('');
          if (localPreviewUrl) {
            URL.revokeObjectURL(localPreviewUrl);
          }
        }
      }

      if (uploaded.length > 0) {
        const combinedPhotos = [...receiptPhotos, ...uploaded].slice(0, MAX_DONATION_ATTACHMENTS);
        setReceiptPhotos(combinedPhotos);
        setVerifiedByUrl(nextVerified);

        const detectedSum = combinedPhotos.reduce((sum, att) => {
          return sum + (nextVerified[att.url]?.amountCOP || 0);
        }, 0);
        if (detectedSum > 0) {
          setDonationCurrency('COP');
          setDonationAmountInput(detectedSum.toLocaleString('es-CO'));
          if (errors.donationAmount) {
            setErrors((prev) => {
              const next = { ...prev };
              delete next.donationAmount;
              return next;
            });
          }
        }
      }

      if (ignoredCount > 0) {
        uploadErrors.push(
          `Solo se permitieron ${remainingSlots} ${
            remainingSlots === 1 ? 'foto adicional' : 'fotos adicionales'
          } (máximo ${MAX_DONATION_ATTACHMENTS}).`
        );
      }
      if (uploadErrors.length > 0) {
        setPhotoError(uploadErrors.join(' '));
      }
    } finally {
      stopReceiptTimer();
      setVerifyingPreviewUrl('');
      setUploadingPhotos(false);
    }
  };

  const handleRemoveReceiptPhoto = (urlToRemove: string) => {
    const remaining = receiptPhotos.filter((item) => item.url !== urlToRemove);
    const nextVerified = { ...verifiedByUrl };
    delete nextVerified[urlToRemove];
    setReceiptPhotos(remaining);
    setVerifiedByUrl(nextVerified);
    setPhotoError('');

    const remainingSum = remaining.reduce(
      (sum, att) => sum + (nextVerified[att.url]?.amountCOP || 0),
      0
    );
    if (remainingSum > 0) {
      setDonationCurrency('COP');
      setDonationAmountInput(remainingSum.toLocaleString('es-CO'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const localErrors = validateInquiryInput({
      name,
      email,
      topic,
      message,
      source: 'territorio',
    });
    const parsedAmount = parseDonationAmount(donationAmountInput, donationCurrency);
    if (!parsedAmount.ok) {
      localErrors.donationAmount = parsedAmount.error || 'Ingresa una cantidad válida para donar.';
    }
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const primaryReceipt = receiptPhotos[0];
      const receiptReferences = Array.from(
        new Set(
          receiptPhotos
            .map((att) => normalizeReceiptReference(att.referenceNumber || verifiedByUrl[att.url]?.referenceNumber))
            .filter(Boolean)
        )
      );
      const { inquiry } = await tribuApi.sendInquiry({
        source: 'territorio',
        name,
        email,
        organization,
        topic,
        message,
        donationAmount: parsedAmount.amount,
        donationCurrency: parsedAmount.amount !== undefined ? donationCurrency : undefined,
        attachmentUrl: primaryReceipt?.url,
        attachmentKind: primaryReceipt ? 'image' : undefined,
        attachmentName: primaryReceipt?.name,
        attachments: receiptPhotos.length > 0 ? receiptPhotos : undefined,
        receiptReferences: receiptReferences.length > 0 ? receiptReferences : undefined,
      });
      if (canWriteToCloud()) {
        void saveInquiryToCloud(inquiry);
      }
      setSentResult({
        id: inquiry.id,
        topic,
        donationAmount: inquiry.donationAmount ?? parsedAmount.amount,
        donationCurrency:
          inquiry.donationCurrency ?? (parsedAmount.amount !== undefined ? donationCurrency : undefined),
        verifiedTotalCOP: verifiedDonationTotalCOP > 0 ? verifiedDonationTotalCOP : undefined,
        attachments: [...receiptPhotos],
      });
      setMessage('');
      setOrganization('');
      setDonationAmountInput('');
      setReceiptPhotos([]);
      setVerifiedByUrl({});
      setPhotoError('');
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      } else {
        setErrors({ general: err instanceof Error ? err.message : 'No se pudo enviar la donación.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-16">
      {/* Hero Header */}
      <section className="max-w-4xl space-y-6">
        <p className="text-xs font-mono text-[#3E9E6E]">
          {content.eyebrow}
        </p>
        <h1 className="font-display text-4xl sm:text-6xl font-bold text-[#F3EFE6] leading-[1.02]">
          {content.headline}
        </h1>
        <p className="text-base sm:text-lg text-[#9AA59F] leading-relaxed whitespace-pre-line">
          {content.intro}
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <a
            href="#lineas"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors"
          >
            {content.primaryCtaLabel}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
          <a
            href="#donacion"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-sm font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors"
          >
            {content.secondaryCtaLabel}
          </a>
        </div>
      </section>

      {/* Section anchor bar */}
      <nav
        aria-label="Secciones de Nuestro Territorio"
        className="flex flex-wrap items-center gap-y-2 gap-x-4 py-4 border-y border-[#F3EFE6]/10 text-xs font-mono text-[#9AA59F]"
      >
        <a href="#planteamiento" className="hover:text-[#EAB344] transition-colors">
          {content.manifestoEyebrow}
        </a>
        {content.actionLines.length > 0 && (
          <a href="#lineas" className="hover:text-[#EAB344] transition-colors">
            {content.primaryCtaLabel}
          </a>
        )}
        {content.ecosystems.length > 0 && (
          <a href="#ecosistemas" className="hover:text-[#EAB344] transition-colors">
            Ecosistemas
          </a>
        )}
        {content.principles.length > 0 && (
          <a href="#principios" className="hover:text-[#EAB344] transition-colors">
            Principios
          </a>
        )}
        <a href="#donacion" className="hover:text-[#EAB344] transition-colors">
          {content.donationEyebrow}
        </a>
        <a href="#contacto" className="hover:text-[#EAB344] transition-colors">
          Contacto
        </a>
      </nav>

      {/* Planteamiento */}
      <section id="planteamiento" className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-7 space-y-4">
          <p className="text-xs font-mono text-[#EAB344]">{content.manifestoEyebrow}</p>
          <h2 className="font-display text-3xl font-bold text-[#F3EFE6]">
            {content.manifestoTitle}
          </h2>
          <div className="space-y-4 text-sm sm:text-base text-[#9AA59F] leading-relaxed">
            {content.manifestoParagraphs.map((paragraph, idx) => (
              <p key={idx} className="whitespace-pre-line">
                {paragraph}
              </p>
            ))}
          </div>
        </div>
        <aside className="lg:col-span-5 rounded-xl border border-[#F3EFE6]/12 bg-[#121715] p-6 sm:p-8">
          <blockquote className="font-display text-xl sm:text-2xl font-semibold text-[#F3EFE6] leading-snug whitespace-pre-line">
            “{content.quote.replace(/^[“"]|[”"]$/g, '')}”
          </blockquote>
        </aside>
      </section>

      {/* Líneas de acción */}
      {content.actionLines.length > 0 && (
        <section id="lineas" className="space-y-8 pt-6 border-t border-[#F3EFE6]/10">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono text-[#EAB344]">{content.actionLinesEyebrow}</p>
            <h2 className="font-display text-3xl font-bold text-[#F3EFE6]">
              {content.actionLinesTitle}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {content.actionLines.map((line, idx) => (
              <article
                key={`${line.index}-${idx}`}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4"
              >
                <div className="space-y-1.5">
                  <span className="font-mono text-sm text-[#D99B26] font-semibold">
                    {line.index}
                  </span>
                  <h3 className="font-display text-xl font-bold text-[#F3EFE6]">{line.title}</h3>
                </div>
                <p className="text-sm text-[#9AA59F] leading-relaxed whitespace-pre-line">
                  {line.summary}
                </p>
                {line.points.length > 0 && (
                  <ul className="space-y-1.5 pt-2 border-t border-[#F3EFE6]/10 text-xs text-[#F3EFE6]/85">
                    {line.points.map((pt, ptIdx) => (
                      <li key={`${ptIdx}-${pt}`}>· {pt}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Ecosistemas */}
      {content.ecosystems.length > 0 && (
        <section id="ecosistemas" className="space-y-8 pt-6 border-t border-[#F3EFE6]/10">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono text-[#3E9E6E]">{content.ecosystemsEyebrow}</p>
            <h2 className="font-display text-3xl font-bold text-[#F3EFE6]">
              {content.ecosystemsTitle}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {content.ecosystems.map((eco, idx) => (
              <article
                key={`${eco.title}-${idx}`}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-3"
              >
                <h3 className="font-display text-xl font-bold text-[#F3EFE6]">{eco.title}</h3>
                {eco.locations && (
                  <p className="text-xs font-mono text-[#EAB344]">{eco.locations}</p>
                )}
                <p className="text-sm text-[#9AA59F] leading-relaxed whitespace-pre-line">
                  {eco.description}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Principios */}
      {content.principles.length > 0 && (
        <section id="principios" className="space-y-8 pt-6 border-t border-[#F3EFE6]/10">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono text-[#EAB344]">{content.principlesEyebrow}</p>
            <h2 className="font-display text-3xl font-bold text-[#F3EFE6]">
              {content.principlesTitle}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {content.principles.map((p, idx) => (
              <div
                key={`${p.title}-${idx}`}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-2"
              >
                <h3 className="font-display text-base font-bold text-[#F3EFE6]">{p.title}</h3>
                <p className="text-xs text-[#9AA59F] leading-relaxed whitespace-pre-line">
                  {p.body}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Donación y Apoyo Territorial */}
      <section
        id="vinculacion"
        className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-8 border-t border-[#F3EFE6]/10 items-start"
      >
        <div id="donacion" className="lg:col-span-5 space-y-6 scroll-mt-24">
          <div className="space-y-2">
            <p className="text-xs font-mono text-[#3E9E6E]">{content.donationEyebrow}</p>
            <h2 id="contacto" className="font-display text-3xl font-bold text-[#F3EFE6]">
              {content.donationTitle}
            </h2>
            <p className="text-sm text-[#9AA59F] leading-relaxed whitespace-pre-line">
              {content.donationIntro}
            </p>
          </div>

          <ul className="space-y-3 text-sm text-[#F3EFE6]/85">
            {donationTypes.map((item) => (
              <li key={item}>· {item}</li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 sm:p-8">
          {sentResult ? (
            <div data-testid="territory-confirmation" className="space-y-4 py-4">
              <div className="flex items-center gap-2 text-[#3E9E6E] font-semibold">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span>Donación registrada</span>
              </div>
              {sentResult.verifiedTotalCOP ? (
                <p className="rounded-xl border border-[#3E9E6E]/45 bg-[#3E9E6E]/10 px-4 py-3 text-sm font-medium text-[#E4F7EE] leading-relaxed">
                  {formatDonationReceiptMessage(sentResult.verifiedTotalCOP)}
                </p>
              ) : null}
              <p className="text-sm text-[#F3EFE6]/90">
                Registramos tu aporte en la categoría{' '}
                <span className="font-semibold text-[#F3EFE6]">{sentResult.topic}</span>
                {sentResult.donationAmount ? (
                  <>
                    {' '}por valor de{' '}
                    <span className="font-mono font-semibold text-[#EAB344]">
                      {formatDonationAmount(sentResult.donationAmount, sentResult.donationCurrency)}
                    </span>
                  </>
                ) : null}{' '}
                bajo el código <span className="font-mono text-[#EAB344]">{sentResult.id}</span>. El
                equipo de Nariño Tribu realizará la verificación final y se comunicará contigo por correo.
              </p>

              {sentResult.attachments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-mono text-[#9AA59F]">
                    Comprobantes adjuntos ({sentResult.attachments.length})
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {sentResult.attachments.map((att) =>
                      isSafeMediaUrl(att.url) ? (
                        <a
                          key={att.url}
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block rounded-lg overflow-hidden border border-[#F3EFE6]/15 hover:border-[#D99B26] transition-colors bg-[#0B0E0D]"
                        >
                          <img
                            src={att.url}
                            alt={att.name || 'Comprobante de donación'}
                            className="w-full h-16 object-cover"
                          />
                        </a>
                      ) : null
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSentResult(null)}
                className="px-4 py-2 rounded-lg border border-[#F3EFE6]/15 text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]"
              >
                Registrar otra donación
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
                {content.donationFormTitle}
              </h3>

              {errors.general && <p className="text-xs text-red-400">{errors.general}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ter-name" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Nombre completo
                  </label>
                  <input
                    id="ter-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Tu nombre"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {errors.name && <p className="text-xs text-red-400 mt-1">{errors.name}</p>}
                </div>
                <div>
                  <label htmlFor="ter-email" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Correo electrónico
                  </label>
                  <input
                    id="ter-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@organizacion.org"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {errors.email && <p className="text-xs text-red-400 mt-1">{errors.email}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ter-org" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Organización o colectivo (opcional)
                  </label>
                  <input
                    id="ter-org"
                    type="text"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="Ej. Reserva Natural El Mirador"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                </div>
                <div>
                  <label htmlFor="ter-topic" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Tipo de donación
                  </label>
                  <select
                    id="ter-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  >
                    {donationTypes.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Medios de pago para donaciones */}
              <div
                data-testid="donation-payment-info"
                className="rounded-xl border border-[#F3EFE6]/15 bg-[#0B0E0D] px-4 py-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-mono uppercase tracking-wide text-[#EAB344]">
                      {content.donationPaymentLabel}
                    </p>
                    <p className="text-sm sm:text-base font-semibold text-white">
                      {content.donationPaymentText}
                    </p>
                  </div>
                  {content.donationPaymentCopyValue && (
                    <button
                      type="button"
                      onClick={() => void handleCopyDonationNumber()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/45 bg-[#121715] text-xs font-mono font-semibold text-[#EAB344] hover:border-[#EAB344] hover:bg-[#D99B26]/10 transition-colors"
                    >
                      {copiedPaymentNumber ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
                          <span className="text-[#3E9E6E]">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copiar {content.donationPaymentCopyValue}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#F3EFE6]">
                    Selecciona el medio por el que realizaste la transferencia:
                  </span>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Medio de pago de la donación"
                  >
                    {PAYMENT_CHANNEL_OPTIONS.map((opt) => {
                      const active = paymentChannel === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`donation-payment-channel-${opt.id}`}
                          onClick={() => {
                            setPaymentChannel(opt.id);
                            if (photoError.toLowerCase().includes('nequi')) {
                              setPhotoError('');
                            }
                          }}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                              : 'border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#F3EFE6]/25'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {paymentChannel && (
                    <p className="text-[11px] text-[#3E9E6E]">
                      Medio seleccionado: {formatPaymentChannelLabel(paymentChannel)}. Ya puedes subir la captura del comprobante.
                    </p>
                  )}
                </div>
              </div>

              {/* Comprobantes de donación (fotos) + Cantidad a donar (COP / USD) lado a lado */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  {/* Columna izquierda: Comprobantes de donación */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 min-h-[26px]">
                      <label
                        htmlFor="ter-receipts"
                        className="block text-xs font-medium text-[#F3EFE6]"
                      >
                        Comprobantes de donación (fotos)
                      </label>
                      <span className="text-[11px] font-mono text-[#9AA59F]">
                        {receiptPhotos.length}/{MAX_DONATION_ATTACHMENTS} fotos
                      </span>
                    </div>

                    <input
                      ref={fileInputRef}
                      id="ter-receipts"
                      data-testid="donation-receipt-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={(e) => void handleReceiptFilesChange(e)}
                      className="sr-only"
                    />

                    <button
                      type="button"
                      disabled={uploadingPhotos || receiptPhotos.length >= MAX_DONATION_ATTACHMENTS}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-[42px] inline-flex items-center justify-center gap-2 px-4 rounded-lg border border-dashed border-[#D99B26]/55 bg-[#0B0E0D] text-xs font-semibold text-[#EAB344] hover:border-[#EAB344] hover:bg-[#D99B26]/10 disabled:opacity-50 transition-colors"
                    >
                      {uploadingPhotos ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>
                            Verificando comprobante... {(verifyingElapsedMs / 1000).toFixed(1)}s
                          </span>
                        </>
                      ) : (
                        <>
                          <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {receiptPhotos.length > 0
                              ? 'Agregar más fotos'
                              : 'Agregar fotos de comprobantes'}
                          </span>
                        </>
                      )}
                    </button>

                    <p className="text-[11px] text-[#9AA59F] leading-snug">
                      JPG, PNG o WebP (máx. 5 MB). Adjunta la captura o foto de tu transferencia o entrega.
                    </p>

                    {photoError && (
                      <p role="alert" className="text-xs text-red-400">
                        {photoError}
                      </p>
                    )}
                  </div>

                  {/* Columna derecha: Cantidad a donar en Pesos (COP) o Dólares (USD) */}
                  <div className="space-y-2" data-testid="donation-amount-field">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="ter-amount"
                        className="block text-xs font-medium text-[#F3EFE6]"
                      >
                        Cantidad a donar
                      </label>
                      <div
                        role="group"
                        aria-label="Moneda de donación"
                        className="inline-flex rounded-md border border-[#F3EFE6]/15 bg-[#0B0E0D] p-0.5"
                      >
                        <button
                          type="button"
                          data-testid="donation-currency-cop"
                          aria-pressed={donationCurrency === 'COP'}
                          onClick={() => {
                            setDonationCurrency('COP');
                            if (errors.donationAmount) {
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.donationAmount;
                                return next;
                              });
                            }
                          }}
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                            donationCurrency === 'COP'
                              ? 'bg-[#D99B26] text-[#0B0E0D]'
                              : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                          }`}
                        >
                          COP
                        </button>
                        <button
                          type="button"
                          data-testid="donation-currency-usd"
                          aria-pressed={donationCurrency === 'USD'}
                          onClick={() => {
                            setDonationCurrency('USD');
                            if (errors.donationAmount) {
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.donationAmount;
                                return next;
                              });
                            }
                          }}
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                            donationCurrency === 'USD'
                              ? 'bg-[#D99B26] text-[#0B0E0D]'
                              : 'text-[#9AA59F] hover:text-[#F3EFE6]'
                          }`}
                        >
                          USD
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-xs font-semibold text-[#EAB344]"
                      >
                        {donationCurrency === 'USD' ? 'US$' : '$'}
                      </span>
                      <input
                        id="ter-amount"
                        data-testid="donation-amount-input"
                        type="text"
                        inputMode="decimal"
                        value={donationAmountInput}
                        onChange={(e) => {
                          setDonationAmountInput(e.target.value);
                          if (errors.donationAmount) {
                            setErrors((prev) => {
                              const next = { ...prev };
                              delete next.donationAmount;
                              return next;
                            });
                          }
                        }}
                        placeholder={donationCurrency === 'USD' ? 'Ej. 25.00' : 'Ej. 50.000'}
                        aria-describedby="ter-amount-help"
                        className={`w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] ${
                          donationCurrency === 'USD' ? 'pl-11' : 'pl-7'
                        } pr-14 py-2.5 text-sm text-[#F3EFE6] font-mono placeholder:font-sans placeholder:text-[#9AA59F]/60`}
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-[11px] text-[#9AA59F]"
                      >
                        {donationCurrency}
                      </span>
                    </div>

                    {(() => {
                      if (errors.donationAmount) {
                        return (
                          <p role="alert" className="text-xs text-red-400">
                            {errors.donationAmount}
                          </p>
                        );
                      }
                      const liveParsed = parseDonationAmount(donationAmountInput, donationCurrency);
                      if (liveParsed.ok && liveParsed.amount !== undefined) {
                        return (
                          <p
                            id="ter-amount-help"
                            data-testid="donation-amount-preview"
                            className="text-[11px] font-mono text-[#3E9E6E]"
                          >
                            Aporte: {formatDonationAmount(liveParsed.amount, donationCurrency)}
                          </p>
                        );
                      }
                      return (
                        <p id="ter-amount-help" className="text-[11px] text-[#9AA59F] leading-snug">
                          {donationCurrency === 'USD'
                            ? 'Ingresa el valor en dólares (USD) que deseas donar.'
                            : 'Ingresa el valor en pesos colombianos (COP) que deseas donar.'}
                        </p>
                      );
                    })()}
                  </div>
                </div>

                {uploadingPhotos && verifyingPreviewUrl && (
                  <div
                    data-testid="donation-receipt-verifying"
                    className="rounded-xl border border-[#D99B26]/40 bg-[#0B0E0D] p-3 flex items-center gap-3"
                  >
                    <img
                      src={verifyingPreviewUrl}
                      alt="Verificando comprobante"
                      className="w-12 h-12 rounded-lg object-cover border border-[#F3EFE6]/15 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#EAB344] inline-flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                          Verificando valor de la factura...
                        </span>
                        <span className="font-mono text-[11px] text-[#9AA59F] tabular-nums">
                          {(verifyingElapsedMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#F3EFE6]/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#D99B26] transition-all duration-150"
                          style={{
                            width: `${Math.min(92, Math.max(14, (verifyingElapsedMs / 4500) * 90))}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {verifiedDonationTotalCOP > 0 && (
                  <div
                    data-testid="donation-receipt-validated"
                    className="rounded-xl border border-[#3E9E6E]/45 bg-[#3E9E6E]/10 px-4 py-3 flex items-start gap-2.5"
                  >
                    <CheckCircle2
                      className="w-4 h-4 text-[#3E9E6E] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <p
                      data-testid="donation-receipt-validation-message"
                      className="text-xs sm:text-sm font-medium text-[#E4F7EE] leading-relaxed"
                    >
                      {formatDonationReceiptMessage(verifiedDonationTotalCOP)}
                    </p>
                  </div>
                )}

                {receiptPhotos.length > 0 && (
                  <div
                    data-testid="donation-receipt-previews"
                    className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1"
                  >
                    {receiptPhotos.map((att, idx) => {
                      const detectedAmt = verifiedByUrl[att.url]?.amountCOP || 0;
                      return (
                        <div
                          key={att.url}
                          className="relative rounded-xl border border-[#3E9E6E]/35 bg-[#0B0E0D] overflow-hidden"
                        >
                          {isSafeMediaUrl(att.url) ? (
                            <img
                              src={att.url}
                              alt={att.name || `Comprobante ${idx + 1}`}
                              className="w-full h-24 object-cover bg-black/40"
                            />
                          ) : (
                            <div className="w-full h-24 flex items-center justify-center text-[#9AA59F]">
                              <ImageIcon className="w-5 h-5" aria-hidden="true" />
                            </div>
                          )}
                          {detectedAmt > 0 && (
                            <span className="absolute top-1.5 left-1.5 rounded-md bg-[#0B0E0D]/85 border border-[#3E9E6E]/60 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#5EE09F]">
                              {formatCOPSimple(detectedAmt)}
                              {att.referenceNumber ? ` · Ref. ${att.referenceNumber}` : ''}
                            </span>
                          )}
                          <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#9AA59F] truncate">
                              {att.name || `Comprobante ${idx + 1}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveReceiptPhoto(att.url)}
                              aria-label={`Quitar comprobante ${att.name || idx + 1}`}
                              className="shrink-0 p-1 rounded text-[#9AA59F] hover:text-red-400 hover:bg-red-950/40 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="ter-msg" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Detalles de tu donación (opcional)
                </label>
                <textarea
                  id="ter-msg"
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Cuéntanos el destino de tu aporte, valor o notas sobre los comprobantes adjuntos..."
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {errors.message && <p className="text-xs text-red-400 mt-1">{errors.message}</p>}
              </div>

              <button
                type="submit"
                data-cursor-fx="fire"
                disabled={submitting || uploadingPhotos}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Enviando...' : 'Enviar donación'}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

