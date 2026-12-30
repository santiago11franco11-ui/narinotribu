import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  Loader2,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { SafeImage } from './SafeImage';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { ApiError, tribuApi } from '../utils/api';
import { canWriteToCloud, saveOrderToCloud, uploadReceiptToCloudMedia } from '../utils/cloudStore';
import { isCloudReceiptRef } from '../utils/cloudSyncHelpers';
import { downloadOrderReceiptPdf } from '../utils/pdfReceipt';
import { prepareReceiptForFastVerification } from '../utils/receiptImageOptimize';
import {
  DEEP_VERIFICATION_NOTE,
  EXPECTED_PAYMENT_HOLDER,
  EXPECTED_PAYMENT_PHONE,
  formatPaymentChannelLabel,
  formatReceiptValidationMessage,
  MIN_EVENT_AMOUNT_FOR_ABONO_COP,
  PAYMENT_CHANNEL_OPTIONS,
} from '../utils/receiptValidation';
import {
  calculateCartTotals,
  formatCOP,
  FREE_SHIPPING_THRESHOLD_COP,
  getUserPurchaseConsentStatus,
  validateCheckoutInput,
  validateMediaFileMeta,
} from '../utils/tribuLogic';
import type {
  CartItem,
  MemberUser,
  Order,
  PaymentChannel,
  Product,
  ReceiptValidationSummary,
  RoutePath,
  SiteConfig,
} from '../types/tribu';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  user: MemberUser | null;
  siteConfig?: Partial<SiteConfig> | null;
  suppressDismiss?: boolean;
  onNavigate?: (path: RoutePath) => void;
  onOpenConsentModal?: () => void;
  onUpdateQty: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onOrderConfirmed: (order: Order, updatedProducts: Product[]) => void;
}

export function CartDrawer({
  open,
  onClose,
  items,
  user,
  siteConfig,
  suppressDismiss = false,
  onNavigate,
  onOpenConsentModal,
  onUpdateQty,
  onRemoveItem,
  onOrderConfirmed,
}: CartDrawerProps) {
  const [step, setStep] = useState<'cart' | 'checkout' | 'confirmed'>('cart');
  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || 'Pasto, Nariño');
  const [address, setAddress] = useState('');
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel | ''>('');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptCloudUrl, setReceiptCloudUrl] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState('');
  const [receiptValidation, setReceiptValidation] = useState<ReceiptValidationSummary | null>(null);
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [receiptElapsedMs, setReceiptElapsedMs] = useState(0);
  const [receiptError, setReceiptError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const receiptTimerRef = useRef<number | null>(null);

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

  const resetReceiptState = () => {
    stopReceiptTimer();
    setReceiptUrl('');
    setReceiptCloudUrl('');
    setReceiptName('');
    setReceiptValidation(null);
    setReceiptError('');
    setReceiptUploading(false);
    setReceiptElapsedMs(0);
    setReceiptPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  };

  const handleClose = () => {
    if (step === 'confirmed') {
      setStep('cart');
      setConfirmedOrder(null);
      resetReceiptState();
      setPaymentChannel('');
    }
    onClose();
  };

  useModalDismiss(open && !suppressDismiss, handleClose);

  if (!open) return null;

  const totals = calculateCartTotals(items);
  const purchaseConsentStatus = getUserPurchaseConsentStatus(user);
  const allowPartialAbono = totals.totalCOP >= MIN_EVENT_AMOUNT_FOR_ABONO_COP;
  const receiptMatchesTotal = Boolean(
    receiptValidation?.ok &&
      Math.round(receiptValidation.expectedTotalCOP) === Math.round(totals.totalCOP)
  );
  const hasValidReceipt = Boolean(receiptUrl && receiptMatchesTotal);

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(EXPECTED_PAYMENT_PHONE);
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 2000);
    } catch {
      setCopiedPhone(false);
    }
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!paymentChannel) {
      setReceiptError('Primero selecciona si pagaste por Nequi, Llave o Daviplata.');
      return;
    }

    const mimeType =
      file.type && file.type.trim()
        ? file.type.toLowerCase()
        : file.name.toLowerCase().endsWith('.png')
        ? 'image/png'
        : file.name.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    const metaCheck = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!metaCheck.ok || metaCheck.kind !== 'image') {
      setReceiptError('Solo se permiten imágenes de comprobante (JPG, PNG o WebP, máx. 5 MB).');
      return;
    }

    stopReceiptTimer();
    const startedAt = Date.now();
    setReceiptElapsedMs(0);
    receiptTimerRef.current = window.setInterval(() => {
      setReceiptElapsedMs(Date.now() - startedAt);
    }, 100);

    setReceiptUploading(true);
    setReceiptError('');
    setReceiptValidation(null);
    setReceiptUrl('');
    setReceiptCloudUrl('');
    setReceiptName('');

    try {
      const prepared = await prepareReceiptForFastVerification(file, mimeType);
      setReceiptPreviewUrl((prev) => {
        if (prev && prev !== prepared.previewUrl) URL.revokeObjectURL(prev);
        return prepared.previewUrl;
      });

      const checkRes = await tribuApi.validateReservationReceipt({
        filename: prepared.filename,
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
        verifyMimeType: prepared.verifyMimeType,
        verifyDataBase64: prepared.verifyDataBase64,
        totalCOP: totals.totalCOP,
        selectedChannel: paymentChannel,
        saveOnValid: true,
      });

      if (!checkRes.ok || !checkRes.validation.ok) {
        setReceiptValidation(checkRes.validation);
        setReceiptError(
          checkRes.validation.reasons[0] ||
            `El comprobante no es válido. Sube una captura real de pago al ${EXPECTED_PAYMENT_PHONE}.`
        );
        return;
      }

      let resolvedPrimaryUrl = '';
      if (checkRes.asset) {
        resolvedPrimaryUrl = checkRes.asset.url;
        setReceiptUrl(checkRes.asset.url);
        setReceiptName(checkRes.asset.name);
      } else {
        const uploaded = await tribuApi.uploadReservationReceipt({
          filename: prepared.filename,
          mimeType: prepared.mimeType,
          dataBase64: prepared.dataBase64,
        });
        resolvedPrimaryUrl = uploaded.asset.url;
        setReceiptUrl(uploaded.asset.url);
        setReceiptName(uploaded.asset.name);
      }

      if (isCloudReceiptRef(resolvedPrimaryUrl)) {
        setReceiptCloudUrl(resolvedPrimaryUrl);
      } else {
        void uploadReceiptToCloudMedia(prepared.dataBase64, prepared.filename, prepared.mimeType).then(
          (cloudUrl) => {
            if (cloudUrl) setReceiptCloudUrl(cloudUrl);
          }
        );
      }

      setReceiptValidation(checkRes.validation);
      setErrors((prev) => {
        if (!prev.paymentReceipt && !prev.paymentChannel && !prev.general) return prev;
        const next = { ...prev };
        delete next.paymentReceipt;
        delete next.paymentChannel;
        delete next.general;
        return next;
      });
    } catch (err) {
      setReceiptError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar o subir la foto del comprobante de pago.'
      );
    } finally {
      stopReceiptTimer();
      setReceiptUploading(false);
    }
  };

  const startCheckout = () => {
    if (!purchaseConsentStatus.canPurchase) {
      setErrors({ general: purchaseConsentStatus.message });
      return;
    }
    if (user) {
      if (!customerName) setCustomerName(user.fullName);
      if (!email) setEmail(user.email);
      if (!phone && user.phone) setPhone(user.phone);
      if (user.city) setCity(user.city);
    }
    setErrors({});
    setStep('checkout');
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseConsentStatus.canPurchase) {
      setErrors({ general: purchaseConsentStatus.message });
      return;
    }
    const localErrors = validateCheckoutInput({
      customerName,
      email,
      phone,
      city,
      address,
    });
    if (!paymentChannel) {
      localErrors.paymentChannel = 'Selecciona si pagaste por Nequi, Llave o Daviplata.';
    }
    if (!receiptUrl) {
      localErrors.paymentReceipt =
        'Debes subir y verificar la foto del comprobante de pago antes de confirmar tu pedido.';
    } else if (!receiptMatchesTotal) {
      localErrors.paymentReceipt =
        'El total de tu bolsa cambió. Vuelve a subir o verificar el comprobante para el nuevo valor.';
    }
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const { order, products } = await tribuApi.createOrder({
        customerName,
        email,
        phone,
        city,
        address,
        paymentMethod: 'Transferencia bancaria',
        paymentChannel: paymentChannel as PaymentChannel,
        paymentReceiptUrl: receiptUrl,
        paymentReceiptCloudUrl:
          receiptCloudUrl || (isCloudReceiptRef(receiptUrl) ? receiptUrl : undefined),
        paymentReceiptKind: 'image',
        paymentReceiptName: receiptName || undefined,
        receiptReference: receiptValidation?.referenceNumber || undefined,
        receiptHash: receiptValidation?.receiptHash || undefined,
        items: items.map((i) => ({
          productId: i.productId,
          variant: i.variant,
          quantity: i.quantity,
        })),
      });
      if (canWriteToCloud()) {
        void saveOrderToCloud(order);
      }
      setConfirmedOrder(order);
      onOrderConfirmed(order, Array.isArray(products) ? products : []);
      setStep('confirmed');
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      } else {
        setErrors({ general: err instanceof Error ? err.message : 'No se pudo procesar el pedido.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-[90] flex justify-end bg-black/70 backdrop-blur-sm"
    >
      <div className="w-full max-w-md h-full bg-[#121715] border-l border-[#F3EFE6]/12 flex flex-col">
        <div className="px-6 py-5 border-b border-[#F3EFE6]/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
            <h2 id="cart-drawer-title" className="font-display text-lg font-bold text-[#F3EFE6]">
              {step === 'cart' && `Bolsa de compras (${totals.itemCount})`}
              {step === 'checkout' && 'Confirmar envío'}
              {step === 'confirmed' && 'Pedido confirmado'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar bolsa de compras"
            className="w-9 h-9 rounded-lg border border-[#F3EFE6]/12 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {step === 'confirmed' && confirmedOrder && (
            <div data-testid="order-confirmation" className="space-y-5">
              <div className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] p-5 space-y-2">
                <div className="flex items-center gap-2 text-[#3E9E6E] font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  <span>Pedido {confirmedOrder.orderNumber} confirmado</span>
                </div>
                <p className="text-sm text-[#F3EFE6]/90">
                  Prepararemos tu envío artesanal hacia <span className="font-medium">{confirmedOrder.city}</span>
                  {confirmedOrder.paymentChannel
                    ? ` (${formatPaymentChannelLabel(confirmedOrder.paymentChannel)})`
                    : ` (${confirmedOrder.paymentMethod})`}.
                </p>
                {confirmedOrder.receiptValidation?.ok && (
                  <p
                    className={`mt-2 rounded-lg border px-3 py-2 text-xs font-medium leading-relaxed ${
                      confirmedOrder.receiptValidation.remainingBalanceCOP > 0
                        ? 'border-[#D99B26]/50 bg-[#D99B26]/10 text-[#F4D28A]'
                        : 'border-[#3E9E6E]/45 bg-[#3E9E6E]/10 text-[#A7F3D0]'
                    }`}
                  >
                    {formatReceiptValidationMessage(confirmedOrder.receiptValidation)}
                  </p>
                )}
              </div>

              <div className="space-y-2 text-sm border-t border-[#F3EFE6]/10 pt-4">
                <p className="text-xs text-[#9AA59F]">Resumen del pedido</p>
                {confirmedOrder.items.map((it) => (
                  <div key={`${it.productId}-${it.variant}`} className="flex justify-between gap-3">
                    <span className="text-[#F3EFE6]">
                      {it.quantity}× {it.name} ({it.variant})
                    </span>
                    <span className="font-mono tabular-nums text-[#EAB344]">
                      {formatCOP(it.priceCOP * it.quantity)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-3 border-t border-[#F3EFE6]/10 font-semibold">
                  <span>Total</span>
                  <span className="font-mono tabular-nums text-[#F3EFE6]">
                    {formatCOP(confirmedOrder.totalCOP)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                {confirmedOrder.paymentStatus === 'Verificado' ? (
                  <button
                    type="button"
                    data-testid="download-confirmed-order-pdf"
                    onClick={() => void downloadOrderReceiptPdf(confirmedOrder, { siteConfig })}
                    className="w-full py-2.5 px-4 rounded-lg border border-[#D99B26]/60 bg-[#181F1C] text-[#EAB344] text-sm font-semibold hover:bg-[#D99B26]/15 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <FileDown className="w-4 h-4" aria-hidden="true" />
                    Descargar comprobante de pago PDF
                  </button>
                ) : (
                  <p
                    data-testid="order-invoice-pending"
                    className="rounded-lg border border-[#F3EFE6]/10 bg-[#181F1C] px-3.5 py-2.5 text-xs text-[#9AA59F] leading-relaxed"
                  >
                    Tu comprobante de pago se enviará al correo y quedará disponible para descarga en <strong className="text-[#F3EFE6]">Mi Tribu</strong> cuando verifiquemos el pago.
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344]"
                >
                  Seguir explorando
                </button>
              </div>
            </div>
          )}

          {step === 'cart' && items.length === 0 && (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-[#9AA59F]/50 mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#F3EFE6]">Tu bolsa está vacía</p>
              <p className="text-xs text-[#9AA59F] max-w-xs mx-auto">
                Explora ruanas tejidas, mochilas de fique, café de altura y equipamiento diseñado para Nariño.
              </p>
            </div>
          )}

          {step === 'cart' && items.length > 0 && (
            <>
              {user && (
                <div className="rounded-lg bg-[#181F1C] px-4 py-3 text-xs text-[#9AA59F]">
                  {totals.remainingForFreeShippingCOP === 0 ? (
                    <span className="text-[#3E9E6E] font-medium">
                      Envío gratuito desbloqueado para todo Nariño y Colombia.
                    </span>
                  ) : (
                    <span>
                      Te faltan{' '}
                      <strong className="text-[#F3EFE6] font-mono tabular-nums">
                        {formatCOP(totals.remainingForFreeShippingCOP)}
                      </strong>{' '}
                      para envío sin costo (desde {formatCOP(FREE_SHIPPING_THRESHOLD_COP)}).
                    </span>
                  )}
                </div>
              )}

              <ul className="divide-y divide-[#F3EFE6]/10">
                {items.map((item) => (
                  <li key={`${item.productId}-${item.variant}`} className="py-4 flex gap-4">
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-16 h-16 rounded-lg object-cover shrink-0 border border-[#F3EFE6]/10"
                    />
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-[#F3EFE6] truncate">{item.name}</h3>
                      <p className="text-xs text-[#9AA59F] mt-0.5">{item.variant}</p>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D]">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.variant, -1)}
                            aria-label={`Disminuir cantidad de ${item.name}`}
                            className="w-8 h-8 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6]"
                          >
                            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <span className="px-2.5 font-mono text-xs tabular-nums text-[#F3EFE6]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.variant, 1)}
                            aria-label={`Aumentar cantidad de ${item.name}`}
                            disabled={item.quantity >= item.maxStock}
                            className="w-8 h-8 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          {user && (
                            <span className="font-mono text-sm tabular-nums text-[#F3EFE6]">
                              {formatCOP(item.priceCOP * item.quantity)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId, item.variant)}
                            aria-label={`Eliminar ${item.name} de la bolsa`}
                            className="text-[#9AA59F] hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === 'checkout' && (
            <form id="checkout-form" onSubmit={handlePlaceOrder} noValidate className="space-y-4">
              {errors.general && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                  {errors.general}
                </p>
              )}

              <div>
                <label htmlFor="chk-name" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Nombre completo
                </label>
                <input
                  id="chk-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {errors.customerName && <p className="text-xs text-red-400 mt-1">{errors.customerName}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="chk-email" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Correo electrónico
                  </label>
                  <input
                    id="chk-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {errors.email && <p className="text-xs text-red-400 mt-1">{errors.email}</p>}
                </div>
                <div>
                  <label htmlFor="chk-phone" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Teléfono
                  </label>
                  <input
                    id="chk-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="310 000 0000"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {errors.phone && <p className="text-xs text-red-400 mt-1">{errors.phone}</p>}
                </div>
              </div>

              <div>
                <label htmlFor="chk-city" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Ciudad / Municipio
                </label>
                <input
                  id="chk-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {errors.city && <p className="text-xs text-red-400 mt-1">{errors.city}</p>}
              </div>

              <div>
                <label htmlFor="chk-address" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Dirección de entrega
                </label>
                <input
                  id="chk-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Calle, carrera, barrio o punto de referencia"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {errors.address && <p className="text-xs text-red-400 mt-1">{errors.address}</p>}
              </div>

              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#F3EFE6]">
                    Medio de pago (transferencia obligatoria)
                  </span>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Medio de pago">
                    {PAYMENT_CHANNEL_OPTIONS.map((opt) => {
                      const active = paymentChannel === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`cart-payment-channel-${opt.id}`}
                          onClick={() => {
                            setPaymentChannel(opt.id);
                            if (errors.paymentChannel) {
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.paymentChannel;
                                return next;
                              });
                            }
                          }}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                              : 'border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {errors.paymentChannel && (
                    <p className="text-xs text-red-400">{errors.paymentChannel}</p>
                  )}
                </div>

                {/* Official payment number */}
                <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] p-3.5 space-y-2">
                  <p className="text-xs text-[#F3EFE6]/90 leading-snug">
                    Transfiere <strong className="font-mono text-[#EAB344]">{formatCOP(totals.totalCOP)}</strong> al{' '}
                    <strong className="font-mono text-white">{EXPECTED_PAYMENT_PHONE}</strong> ({EXPECTED_PAYMENT_HOLDER})
                    {paymentChannel ? ` vía ${formatPaymentChannelLabel(paymentChannel)}.` : ' (Nequi, Llave o Daviplata).'}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyPhone()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D99B26]/45 bg-[#121715] text-[11px] font-mono font-semibold text-[#EAB344] hover:border-[#EAB344]"
                    >
                      {copiedPhone ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
                          <span className="text-[#3E9E6E]">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copiar {EXPECTED_PAYMENT_PHONE}</span>
                        </>
                      )}
                    </button>
                    <span className="text-[10px] font-mono text-[#9AA59F]">
                      {allowPartialAbono
                        ? 'Permite pago total o parcial'
                        : 'Solo pago total (< $100.000)'}
                    </span>
                  </div>
                </div>

                {/* Multimedia receipt upload + fast verification */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="chk-receipt" className="text-xs font-medium text-[#F3EFE6]">
                      Foto del comprobante de pago
                    </label>
                    <span className="text-[10px] font-mono text-[#EAB344]">Obligatorio · JPG, PNG, WebP</span>
                  </div>

                  <input
                    ref={fileInputRef}
                    id="chk-receipt"
                    data-testid="cart-receipt-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleReceiptFileChange(e)}
                    className="sr-only"
                  />

                  <button
                    type="button"
                    data-testid="cart-upload-receipt-btn"
                    disabled={receiptUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-3.5 rounded-lg border border-dashed border-[#D99B26]/60 bg-[#0B0E0D] text-xs font-semibold text-[#EAB344] hover:border-[#EAB344] hover:bg-[#D99B26]/10 disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {receiptUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Verificando comprobante... {(receiptElapsedMs / 1000).toFixed(1)}s</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          {receiptUrl
                            ? 'Cambiar foto del comprobante'
                            : 'Subir foto del comprobante de pago'}
                        </span>
                      </>
                    )}
                  </button>

                  {receiptUploading && receiptPreviewUrl && (
                    <div
                      data-testid="cart-receipt-verifying"
                      className="rounded-xl border border-[#D99B26]/40 bg-[#0B0E0D] p-3 flex items-center gap-3"
                    >
                      <img
                        src={receiptPreviewUrl}
                        alt="Verificando comprobante"
                        className="w-11 h-11 rounded-lg object-cover border border-[#F3EFE6]/15 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[#EAB344]">
                            Revisando valor y referencia...
                          </span>
                          <span className="font-mono text-[#9AA59F] tabular-nums">
                            {(receiptElapsedMs / 1000).toFixed(1)}s
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#F3EFE6]/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#D99B26] transition-all duration-150"
                            style={{
                              width: `${Math.min(92, Math.max(14, (receiptElapsedMs / 4500) * 90))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {hasValidReceipt && receiptValidation && (
                    <div
                      data-testid="cart-receipt-validated"
                      className={`rounded-xl border p-3 flex items-start gap-2.5 ${
                        receiptValidation.remainingBalanceCOP > 0
                          ? 'border-[#D99B26]/55 bg-[#D99B26]/10'
                          : 'border-[#3E9E6E]/50 bg-[#3E9E6E]/10'
                      }`}
                    >
                      {receiptPreviewUrl ? (
                        <img
                          src={receiptPreviewUrl}
                          alt="Comprobante verificado"
                          className="w-11 h-11 rounded-lg object-cover border border-[#3E9E6E]/40 shrink-0"
                        />
                      ) : (
                        <CheckCircle2 className="w-5 h-5 text-[#3E9E6E] shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p
                          className={`text-xs font-semibold leading-snug ${
                            receiptValidation.remainingBalanceCOP > 0
                              ? 'text-[#EAB344]'
                              : 'text-[#5EE09F]'
                          }`}
                        >
                          {receiptValidation.classification === 'pago_completo'
                            ? `Tu pago está totalmente pagado (${formatCOP(receiptValidation.amountCOP)}).`
                            : `Comprobante recibido por ${formatCOP(receiptValidation.amountCOP)} · Queda un faltante de ${formatCOP(receiptValidation.remainingBalanceCOP)} por pagar.`}
                        </p>
                        {receiptValidation.expectedTotalCOP > 0 &&
                          receiptValidation.amountCOP > receiptValidation.expectedTotalCOP && (
                            <p
                              data-testid="cart-receipt-extra-donation-message"
                              className="text-[11px] font-semibold text-[#EAB344] leading-snug"
                            >
                              Gracias por tu pago extra, estás donando{' '}
                              {formatCOP(
                                receiptValidation.amountCOP - receiptValidation.expectedTotalCOP
                              )}
                              .
                            </p>
                          )}
                        <p className="text-[11px] text-[#F3EFE6]/85 leading-snug">
                          {DEEP_VERIFICATION_NOTE}
                        </p>
                        <p className="text-[10px] font-mono text-[#9AA59F]">
                          Destino: {receiptValidation.destinationPhone} ·{' '}
                          {formatPaymentChannelLabel(
                            receiptValidation.selectedChannel || paymentChannel
                          )}
                          {receiptValidation.referenceNumber
                            ? ` · Ref. ${receiptValidation.referenceNumber}`
                            : ''}
                        </p>
                        {receiptValidation.channelWarning && (
                          <p className="text-[10px] text-[#EAB344]">
                            Nota: {receiptValidation.channelWarning}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={resetReceiptState}
                        aria-label="Quitar comprobante de pago"
                        className="shrink-0 p-1 rounded text-[#9AA59F] hover:text-red-400"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {receiptUrl && !receiptMatchesTotal && (
                    <p className="text-xs text-[#EAB344] bg-[#D99B26]/10 border border-[#D99B26]/40 rounded-lg px-3 py-2">
                      El total del pedido cambió. Vuelve a subir el comprobante para verificar el nuevo valor ({formatCOP(totals.totalCOP)}).
                    </p>
                  )}

                  {(receiptError || errors.paymentReceipt) && (
                    <p
                      role="alert"
                      data-testid="cart-receipt-error"
                      className="text-xs text-red-400 bg-red-950/35 border border-red-500/35 rounded-lg px-3 py-2 leading-snug"
                    >
                      {receiptError || errors.paymentReceipt}
                    </p>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>

        {step !== 'confirmed' && items.length > 0 && (
          <div className="px-6 py-5 border-t border-[#F3EFE6]/10 bg-[#0B0E0D]/80 space-y-3">
            {user && (
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-[#9AA59F]">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCOP(totals.subtotalCOP)}</span>
                </div>
                <div className="flex justify-between text-[#9AA59F]">
                  <span>Envío</span>
                  <span className="font-mono tabular-nums">
                    {totals.shippingCOP === 0 ? 'Gratis' : formatCOP(totals.shippingCOP)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-[#F3EFE6] pt-2 border-t border-[#F3EFE6]/10">
                  <span>Total</span>
                  <span className="font-mono tabular-nums text-[#EAB344]">{formatCOP(totals.totalCOP)}</span>
                </div>
              </div>
            )}

            {!purchaseConsentStatus.canPurchase ? (
              <div
                data-testid="cart-consent-gate"
                className="rounded-xl border border-[#D99B26]/45 bg-[#D99B26]/10 p-3.5 space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-semibold text-[#F3EFE6]">
                      {!user
                        ? 'Inicia sesión para poder comprar'
                        : 'Consentimiento informado incompleto'}
                    </p>
                    <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                      {!user
                        ? 'Debes iniciar sesión y llenar todos los datos de tu consentimiento informado antes de realizar compras en Nariño Tribu.'
                        : `No puedes finalizar compras hasta completar y firmar todos los datos de tu consentimiento (${purchaseConsentStatus.missingLabels.slice(0, 4).join(', ')}${purchaseConsentStatus.missingLabels.length > 4 ? ` y ${purchaseConsentStatus.missingLabels.length - 4} más` : ''}).`}
                    </p>
                  </div>
                </div>

                {!user ? (
                  <button
                    type="button"
                    data-testid="cart-login-cta"
                    onClick={() => {
                      handleClose();
                      onNavigate?.('/acceso');
                    }}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors flex items-center justify-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Iniciar sesión / Crear cuenta
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="cart-complete-consent-btn"
                    onClick={() => onOpenConsentModal?.()}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors flex items-center justify-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Completar consentimiento informado
                  </button>
                )}
              </div>
            ) : step === 'cart' ? (
              <button
                type="button"
                onClick={startCheckout}
                className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors"
              >
                Continuar al envío
              </button>
            ) : (
              <div className="space-y-2.5">
                {errors.general && (
                  <p
                    role="alert"
                    data-testid="cart-submit-error"
                    className="text-xs text-red-300 bg-red-950/45 border border-red-500/40 rounded-lg px-3 py-2"
                  >
                    {errors.general}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    className="px-4 py-3 rounded-lg border border-[#F3EFE6]/15 text-sm font-medium text-[#F3EFE6] hover:bg-[#181F1C]"
                  >
                    Volver
                  </button>
                  <button
                    type="submit"
                    form="checkout-form"
                    data-cursor-fx="fire"
                    disabled={submitting || receiptUploading}
                    className="flex-1 py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
                  >
                    {submitting ? 'Confirmando...' : 'Confirmar pedido'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
