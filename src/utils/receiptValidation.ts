import type {
  PaymentChannel,
  ReceiptPaymentClassification,
  ReceiptValidationSummary,
} from '../types/tribu.ts';

export const EXPECTED_PAYMENT_PHONE = '3162270717';
export const EXPECTED_PAYMENT_HOLDER = 'Luis Guerrero';
export const MIN_EVENT_AMOUNT_FOR_ABONO_COP = 100_000;
export const PAYMENT_DEADLINE_DAYS = 5;

export interface PaymentChannelOption {
  id: PaymentChannel;
  label: string;
  shortHint: string;
}

export const PAYMENT_CHANNEL_OPTIONS: PaymentChannelOption[] = [
  { id: 'nequi', label: 'Nequi', shortHint: 'Envío Nequi al 3162270717' },
  { id: 'llave', label: 'Llave', shortHint: 'Bre-B / Llave 3162270717' },
  { id: 'daviplata', label: 'Daviplata', shortHint: 'DaviPlata al 3162270717' },
];

export function formatCOPSimple(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `$ ${rounded.toLocaleString('es-CO')}`;
}

export function normalizeDigits(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/\D/g, '');
}

export function normalizePaymentChannel(raw?: unknown): PaymentChannel | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (cleaned === 'nequi') return 'nequi';
  if (cleaned === 'daviplata') return 'daviplata';
  if (
    cleaned === 'llave' ||
    cleaned === 'bre-b' ||
    cleaned === 'breb' ||
    cleaned === 'llavebre-b' ||
    cleaned === 'llavecelular'
  ) {
    return 'llave';
  }
  return undefined;
}

export function formatPaymentChannelLabel(channel?: PaymentChannel | string | null): string {
  const normalized = normalizePaymentChannel(channel);
  if (normalized === 'nequi') return 'Nequi';
  if (normalized === 'llave') return 'Llave (Bre-B)';
  if (normalized === 'daviplata') return 'Daviplata';
  return '';
}

/**
 * Parses Colombian peso currency strings such as:
 * "$ 780.000,00", "$140.000,00", "$ 70.000", "$140.000", "100000", 70000
 */
export function parseColombianPesoAmount(raw?: string | number | null): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.round(raw);
  }
  let text = String(raw).trim();
  if (!text) return 0;
  // Remove currency symbols and spaces
  text = text.replace(/[^\d.,]/g, '');
  if (!text) return 0;

  // Colombian format with comma decimals: e.g. 780.000,00 or 140000,50
  if (text.includes(',') && text.includes('.')) {
    const lastComma = text.lastIndexOf(',');
    const lastDot = text.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Dot = thousands, comma = decimals
      text = text.slice(0, lastComma).replace(/\./g, '');
    } else {
      // Comma = thousands, dot = decimals
      text = text.slice(0, lastDot).replace(/,/g, '');
    }
  } else if (text.includes(',')) {
    const parts = text.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      text = parts[0];
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (text.includes('.')) {
    const parts = text.split('.');
    // e.g. 70.000 or 1.250.000 -> thousands separator
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      text = text.replace(/\./g, '');
    } else if (parts.length === 2 && parts[1].length <= 2) {
      text = parts[0];
    }
  }

  const parsed = Number.parseInt(text.replace(/\D/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function matchesDestinationPhone(
  raw?: string | null,
  expected: string = EXPECTED_PAYMENT_PHONE
): boolean {
  const expectedDigits = normalizeDigits(expected);
  const candidateDigits = normalizeDigits(raw);
  if (!expectedDigits || !candidateDigits) return false;
  if (candidateDigits === expectedDigits) return true;
  if (candidateDigits === `57${expectedDigits}`) return true;
  return candidateDigits.length >= expectedDigits.length && candidateDigits.endsWith(expectedDigits);
}

export interface PaymentPolicy {
  totalCOP: number;
  abonoAllowed: boolean;
  maxAbonoCOP: number;
  deadlineDays: number;
}

export function getPaymentPolicyForTotal(totalCOP: number): PaymentPolicy {
  const cleanTotal = Math.max(0, Math.round(Number(totalCOP) || 0));
  const abonoAllowed = cleanTotal >= MIN_EVENT_AMOUNT_FOR_ABONO_COP;
  const maxAbonoCOP = abonoAllowed ? Math.floor(cleanTotal / 2) : 0;
  return {
    totalCOP: cleanTotal,
    abonoAllowed,
    maxAbonoCOP,
    deadlineDays: PAYMENT_DEADLINE_DAYS,
  };
}

export interface ReceiptEvaluationInput {
  isPaymentReceipt: boolean;
  amountRaw?: string | number | null;
  destinationPhone?: string | null;
  recipientName?: string | null;
  referenceNumber?: string | null;
  detectedPlatform?: string | null;
  transactionDate?: string | null;
  totalCOP: number;
  selectedChannel?: PaymentChannel | null;
  rejectionReason?: string | null;
  expectedPhone?: string;
}

export const DEEP_VERIFICATION_NOTE =
  'Muy pronto te llegará la factura, falta la verificación profunda.';

export function getReceiptOverpaidAmountCOP(validation: {
  amountCOP?: number;
  expectedTotalCOP?: number;
}): number {
  const paid = Math.round(Number(validation.amountCOP) || 0);
  const expected = Math.round(Number(validation.expectedTotalCOP) || 0);
  if (paid <= 0 || expected <= 0 || paid <= expected) return 0;
  return paid - expected;
}

export function formatExtraPaymentDonationMessage(extraAmountCOP: number): string {
  return `Gracias por tu pago extra, estás donando ${formatCOPSimple(extraAmountCOP)}.`;
}

export function formatReceiptValidationMessage(validation: {
  classification: ReceiptPaymentClassification;
  remainingBalanceCOP: number;
  amountCOP?: number;
  expectedTotalCOP?: number;
}): string {
  if (validation.classification === 'pago_completo') {
    const extraCOP = getReceiptOverpaidAmountCOP(validation);
    if (extraCOP > 0) {
      return `Tu pago está totalmente pagado. ${formatExtraPaymentDonationMessage(
        extraCOP
      )} ${DEEP_VERIFICATION_NOTE}`;
    }
    return `Tu pago está totalmente pagado. ${DEEP_VERIFICATION_NOTE}`;
  }
  if (validation.classification === 'abono' && validation.remainingBalanceCOP > 0) {
    return `Queda un faltante de ${formatCOPSimple(
      validation.remainingBalanceCOP
    )} por pagar (límite ${PAYMENT_DEADLINE_DAYS} días antes de la salida). ${DEEP_VERIFICATION_NOTE}`;
  }
  return DEEP_VERIFICATION_NOTE;
}

export function formatDonationReceiptMessage(amountCOP: number): string {
  return `Tu donación fue de ${formatCOPSimple(
    amountCOP
  )}. Gracias por el aporte que acabas de enviar, es un gran impulso para toda nuestra comunidad.`;
}

export function evaluateReceiptPaymentRule(
  input: ReceiptEvaluationInput
): ReceiptValidationSummary {
  const expectedPhone = input.expectedPhone || EXPECTED_PAYMENT_PHONE;
  const policy = getPaymentPolicyForTotal(input.totalCOP);
  const amountCOP = parseColombianPesoAmount(input.amountRaw);
  const destinationDigits = normalizeDigits(input.destinationPhone);
  const destinationMatches = matchesDestinationPhone(input.destinationPhone, expectedPhone);
  const detectedChannel = normalizePaymentChannel(input.detectedPlatform);
  const selectedChannel = normalizePaymentChannel(input.selectedChannel);
  const reasons: string[] = [];

  if (!input.isPaymentReceipt) {
    reasons.push(
      input.rejectionReason?.trim() ||
        'La imagen subida no parece ser un comprobante de pago o factura de transferencia válida.'
    );
  }

  if (input.isPaymentReceipt && amountCOP <= 0) {
    reasons.push('No se detectó un valor válido en el comprobante de pago.');
  }

  if (input.isPaymentReceipt && !destinationMatches) {
    reasons.push(
      destinationDigits
        ? `El número destino detectado (${input.destinationPhone}) no coincide con el número oficial ${expectedPhone}.`
        : `No se pudo confirmar que la transferencia fue enviada al número oficial ${expectedPhone}.`
    );
  }

  let classification: ReceiptPaymentClassification = 'invalid';
  let remainingBalanceCOP = policy.totalCOP;

  if (reasons.length === 0 && policy.totalCOP > 0) {
    if (amountCOP >= policy.totalCOP) {
      classification = 'pago_completo';
      remainingBalanceCOP = 0;
    } else if (!policy.abonoAllowed) {
      classification = 'invalid';
      reasons.push(
        `Este evento es menor a ${formatCOPSimple(
          MIN_EVENT_AMOUNT_FOR_ABONO_COP
        )} y no permite abonos. Debes enviar el pago total (${formatCOPSimple(policy.totalCOP)}).`
      );
    } else {
      // Allow any valid partial payment on events >= $100.000 COP and report the exact faltante
      classification = 'abono';
      remainingBalanceCOP = Math.max(0, policy.totalCOP - amountCOP);
    }
  } else if (reasons.length === 0 && amountCOP > 0) {
    classification = 'pago_completo';
    remainingBalanceCOP = 0;
  }

  let channelWarning: string | undefined;
  if (
    reasons.length === 0 &&
    selectedChannel &&
    detectedChannel &&
    selectedChannel !== detectedChannel
  ) {
    channelWarning = `Seleccionaste ${formatPaymentChannelLabel(
      selectedChannel
    )}, pero el comprobante muestra ${formatPaymentChannelLabel(detectedChannel)}.`;
  }

  return {
    ok: reasons.length === 0 && classification !== 'invalid',
    isPaymentReceipt: Boolean(input.isPaymentReceipt),
    classification,
    amountCOP,
    expectedTotalCOP: policy.totalCOP,
    maxAbonoCOP: policy.maxAbonoCOP,
    abonoAllowed: policy.abonoAllowed,
    remainingBalanceCOP,
    destinationPhone: destinationDigits || undefined,
    destinationMatches,
    recipientName: input.recipientName?.trim() || undefined,
    referenceNumber: input.referenceNumber?.trim() || undefined,
    detectedPlatform: input.detectedPlatform?.trim() || undefined,
    detectedChannel,
    selectedChannel,
    channelWarning,
    transactionDate: input.transactionDate?.trim() || undefined,
    reasons,
    validatedAt: new Date().toISOString(),
  };
}

const RECEIPT_LABEL_PREFIX_RE =
  /^(?:comprobante(?:\s+no\.?|\s+n[°º]\.?|\s+numero|\s+número)?|referencia(?:\s+interna)?|ref\.?|n[°º]\.?\s*(?:de\s*)?(?:comprobante|aprobaci[oó]n|autorizaci[oó]n|operaci[oó]n|transacci[oó]n|referencia)|numero\s*(?:de\s*)?(?:comprobante|aprobaci[oó]n|autorizaci[oó]n|operaci[oó]n|transacci[oó]n)|n[úu]mero\s*(?:de\s*)?(?:comprobante|aprobaci[oó]n|autorizaci[oó]n|operaci[oó]n|transacci[oó]n)|aprobaci[oó]n|autorizaci[oó]n|cus|id\s*(?:de\s*)?transacci[oó]n|no\.?)[\s:#.-]*/i;

const INVALID_REF_TOKENS = new Set([
  'NA',
  'NONE',
  'NULL',
  'NINGUNA',
  'NINGUNO',
  'SINREF',
  'SINREFERENCIA',
  'PENDIENTE',
  'SINDATO',
]);

/**
 * Normalizes a receipt/approval/reference number extracted from a payment voucher
 * so formatting differences ("M-151 522 281", "Comprobante No. M151522281") match identically.
 * Returns empty string if the candidate does not look like a real receipt identifier.
 */
export function normalizeReceiptReference(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).trim();
  if (!text) return '';
  // Strip repeated leading label words such as "Comprobante No.", "Referencia interna:", "CUS"
  for (let i = 0; i < 3; i += 1) {
    const next = text.replace(RECEIPT_LABEL_PREFIX_RE, '').trim();
    if (next === text) break;
    text = next;
  }
  const canonical = text.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (canonical.length < 4) return '';
  if (!/\d/.test(canonical)) return '';
  if (INVALID_REF_TOKENS.has(canonical)) return '';
  if (/^0+$/.test(canonical)) return '';
  return canonical;
}

export interface DuplicateLookupReservationLike {
  id?: string;
  code: string;
  status: string;
  bookingCategory?: 'expedition' | 'private-guide';
  invoiceNumber?: string;
  fullName?: string;
  receiptReference?: string;
  paymentReference?: string;
  receiptValidation?: { referenceNumber?: string };
  paymentEntries?: Array<{ reference?: string }>;
}

export interface DuplicateLookupOrderLike {
  id?: string;
  orderNumber: string;
  status: string;
  invoiceNumber?: string;
  customerName?: string;
  receiptReference?: string;
  paymentReference?: string;
}

export interface DuplicateLookupInquiryLike {
  id: string;
  source?: 'territorio' | 'soporte';
  name?: string;
  donationPaymentStatus?: string;
  receiptReferences?: string[];
  attachments?: Array<{ referenceNumber?: string }>;
}

export interface DuplicateLookupLedgerLike {
  source: 'reserva' | 'guia' | 'tienda';
  code: string;
  invoiceNumber?: string;
  customerName?: string;
  receiptReferences?: string[];
}

export function findDuplicateReceiptReference(params: {
  referenceNumber?: string | null;
  reservations?: DuplicateLookupReservationLike[];
  orders?: DuplicateLookupOrderLike[];
  inquiries?: DuplicateLookupInquiryLike[];
  accountingLedger?: DuplicateLookupLedgerLike[];
  excludeReservationId?: string;
  excludeOrderId?: string;
  excludeInquiryId?: string;
}): import('../types/tribu.ts').DuplicateReceiptMatch | null {
  const target = normalizeReceiptReference(params.referenceNumber);
  if (!target) return null;

  for (const r of params.reservations || []) {
    if (params.excludeReservationId && r.id === params.excludeReservationId) continue;
    if (r.status === 'Cancelada') continue;
    const candidates: Array<string | undefined> = [
      r.receiptReference,
      r.receiptValidation?.referenceNumber,
      r.paymentReference,
      ...(Array.isArray(r.paymentEntries) ? r.paymentEntries.map((e) => e.reference) : []),
    ];
    for (const c of candidates) {
      if (normalizeReceiptReference(c) === target) {
        return {
          source: r.bookingCategory === 'private-guide' ? 'guia' : 'reserva',
          code: r.code,
          invoiceNumber: r.invoiceNumber || undefined,
          referenceNumber: target,
          ownerName: r.fullName || undefined,
        };
      }
    }
  }

  for (const o of params.orders || []) {
    if (params.excludeOrderId && o.id === params.excludeOrderId) continue;
    if (o.status === 'Cancelado') continue;
    const candidates: Array<string | undefined> = [o.receiptReference, o.paymentReference];
    for (const c of candidates) {
      if (normalizeReceiptReference(c) === target) {
        return {
          source: 'tienda',
          code: o.orderNumber,
          invoiceNumber: o.invoiceNumber || undefined,
          referenceNumber: target,
          ownerName: o.customerName || undefined,
        };
      }
    }
  }

  for (const inq of params.inquiries || []) {
    if (params.excludeInquiryId && inq.id === params.excludeInquiryId) continue;
    if (inq.source !== 'territorio') continue;
    if (inq.donationPaymentStatus === 'Rechazado') continue;
    const candidates: Array<string | undefined> = [
      ...(Array.isArray(inq.receiptReferences) ? inq.receiptReferences : []),
      ...(Array.isArray(inq.attachments) ? inq.attachments.map((a) => a.referenceNumber) : []),
    ];
    for (const c of candidates) {
      if (normalizeReceiptReference(c) === target) {
        return {
          source: 'donacion',
          code: inq.id,
          referenceNumber: target,
          ownerName: inq.name || undefined,
        };
      }
    }
  }

  for (const entry of params.accountingLedger || []) {
    for (const ref of entry.receiptReferences || []) {
      if (normalizeReceiptReference(ref) === target) {
        return {
          source: entry.source,
          code: entry.code,
          invoiceNumber: entry.invoiceNumber || undefined,
          referenceNumber: target,
          ownerName: entry.customerName || undefined,
        };
      }
    }
  }

  return null;
}

export function formatDuplicateReceiptMessage(
  match: import('../types/tribu.ts').DuplicateReceiptMatch
): string {
  const sourceLabel =
    match.source === 'donacion'
      ? 'una donación'
      : match.source === 'tienda'
      ? 'un pedido de la tienda'
      : match.source === 'guia'
      ? 'una reserva de líder de expedición privado'
      : 'una reserva';
  return `Este comprobante ya fue registrado en ${sourceLabel}. No se permite usar el mismo recibo más de una vez.`;
}

export function matchesInvoiceOrRecordSearch(
  rawQuery: string,
  fields: Array<string | number | undefined | null>
): boolean {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  const qCompact = q.replace(/[^a-z0-9]/g, '');
  for (const field of fields) {
    if (field === null || field === undefined) continue;
    const text = String(field).trim().toLowerCase();
    if (!text) continue;
    if (text.includes(q)) return true;
    if (qCompact.length >= 2) {
      const textCompact = text.replace(/[^a-z0-9]/g, '');
      if (textCompact && textCompact.includes(qCompact)) return true;
    }
  }
  return false;
}
