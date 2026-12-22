import type { BillingCounters, Order, Reservation } from '../types/tribu.ts';

export function formatSequentialInvoiceNumber(
  seq?: number | null,
  padDigits = 4
): string {
  const num = Math.floor(Number(seq) || 0);
  if (num <= 0) return '';
  return String(num).padStart(Math.max(1, padDigits), '0');
}

function getValidPositiveInt(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function getNextSequentialNumber(
  currentMax: number | undefined | null,
  existingNumbers: Array<number | undefined | null>
): number {
  let maxVal = getValidPositiveInt(currentMax);
  for (const raw of existingNumbers) {
    const n = getValidPositiveInt(raw);
    if (n > maxVal) maxVal = n;
  }
  return maxVal + 1;
}

export function shouldAssignInvoiceSequenceToReservation(
  r: Pick<
    Reservation,
    | 'status'
    | 'paymentStatus'
    | 'paidAmountCOP'
    | 'invoiceNumber'
    | 'invoiceSequence'
    | 'paymentEntries'
  >
): boolean {
  if (getValidPositiveInt(r.invoiceSequence) > 0) return true;
  if (r.status === 'Cancelada' && !r.invoiceNumber && !(Number(r.paidAmountCOP) > 0)) {
    return false;
  }
  if (r.paymentStatus === 'Verificado' || r.status === 'Pagada') return true;
  if (Number(r.paidAmountCOP) > 0) return true;
  if (
    Array.isArray(r.paymentEntries) &&
    r.paymentEntries.some(
      (entry) =>
        entry.kind !== 'no_existe_cancelacion' &&
        entry.verificationStatus !== 'Pendiente' &&
        entry.verificationStatus !== 'Rechazado'
    )
  ) {
    return true;
  }
  return Boolean(r.invoiceNumber && r.status !== 'Cancelada');
}

export function shouldAssignInvoiceSequenceToOrder(
  o: Pick<Order, 'status' | 'paymentStatus' | 'invoiceNumber' | 'invoiceSequence'>
): boolean {
  if (getValidPositiveInt(o.invoiceSequence) > 0) return true;
  if (o.status === 'Cancelado' && !o.invoiceNumber) return false;
  if (o.paymentStatus === 'Verificado' || o.status === 'Pagado' || o.status === 'Enviado') {
    return true;
  }
  return Boolean(o.invoiceNumber && o.status !== 'Cancelado');
}

function parseIsoMs(value?: string): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function backfillBillingSequences(
  reservations: Reservation[],
  orders: Order[],
  existingCounters?: Partial<BillingCounters> | null
): {
  reservations: Reservation[];
  orders: Order[];
  counters: BillingCounters;
  changed: boolean;
} {
  let changed = false;

  const nextRes = reservations.map((r) => ({ ...r }));
  const nextOrd = orders.map((o) => ({ ...o }));

  let maxPurchase = getValidPositiveInt(existingCounters?.purchaseCount);
  let maxInvoice = getValidPositiveInt(existingCounters?.invoiceCount);

  for (const r of nextRes) {
    maxPurchase = Math.max(maxPurchase, getValidPositiveInt(r.purchaseNumber));
    maxInvoice = Math.max(maxInvoice, getValidPositiveInt(r.invoiceSequence));
  }
  for (const o of nextOrd) {
    maxPurchase = Math.max(maxPurchase, getValidPositiveInt(o.purchaseNumber));
    maxInvoice = Math.max(maxInvoice, getValidPositiveInt(o.invoiceSequence));
  }

  // Chronologically assign missing purchaseNumber across reservations and orders
  const purchaseRefs: Array<
    | { kind: 'res'; ref: Reservation; ts: number; key: string }
    | { kind: 'ord'; ref: Order; ts: number; key: string }
  > = [];

  for (const r of nextRes) {
    if (getValidPositiveInt(r.purchaseNumber) === 0) {
      purchaseRefs.push({
        kind: 'res',
        ref: r,
        ts: parseIsoMs(r.createdAt),
        key: r.id || r.code,
      });
    }
  }
  for (const o of nextOrd) {
    if (getValidPositiveInt(o.purchaseNumber) === 0) {
      purchaseRefs.push({
        kind: 'ord',
        ref: o,
        ts: parseIsoMs(o.createdAt),
        key: o.id || o.orderNumber,
      });
    }
  }

  purchaseRefs.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.key.localeCompare(b.key)));
  for (const item of purchaseRefs) {
    maxPurchase += 1;
    item.ref.purchaseNumber = maxPurchase;
    changed = true;
  }

  // Chronologically assign missing invoiceSequence across eligible reservations and orders
  const invoiceRefs: Array<
    | { kind: 'res'; ref: Reservation; ts: number; key: string }
    | { kind: 'ord'; ref: Order; ts: number; key: string }
  > = [];

  for (const r of nextRes) {
    if (getValidPositiveInt(r.invoiceSequence) === 0 && shouldAssignInvoiceSequenceToReservation(r)) {
      invoiceRefs.push({
        kind: 'res',
        ref: r,
        ts: parseIsoMs(r.invoiceIssuedAt || r.createdAt),
        key: r.id || r.code,
      });
    }
  }
  for (const o of nextOrd) {
    if (getValidPositiveInt(o.invoiceSequence) === 0 && shouldAssignInvoiceSequenceToOrder(o)) {
      invoiceRefs.push({
        kind: 'ord',
        ref: o,
        ts: parseIsoMs(o.invoiceIssuedAt || o.createdAt),
        key: o.id || o.orderNumber,
      });
    }
  }

  invoiceRefs.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.key.localeCompare(b.key)));
  for (const item of invoiceRefs) {
    maxInvoice += 1;
    item.ref.invoiceSequence = maxInvoice;
    changed = true;
  }

  if (
    getValidPositiveInt(existingCounters?.purchaseCount) !== maxPurchase ||
    getValidPositiveInt(existingCounters?.invoiceCount) !== maxInvoice
  ) {
    changed = true;
  }

  return {
    reservations: nextRes,
    orders: nextOrd,
    counters: {
      purchaseCount: maxPurchase,
      invoiceCount: maxInvoice,
    },
    changed,
  };
}

export function computeBillingCountersSummary(
  reservations: Reservation[],
  orders: Order[],
  counters?: Partial<BillingCounters> | null
): {
  totalPurchases: number;
  totalInvoices: number;
  nextPurchaseNumber: number;
  nextInvoiceNumber: number;
} {
  let maxPurchase = getValidPositiveInt(counters?.purchaseCount);
  let maxInvoice = getValidPositiveInt(counters?.invoiceCount);
  let countedPurchases = 0;
  let countedInvoices = 0;

  for (const r of reservations) {
    countedPurchases += 1;
    maxPurchase = Math.max(maxPurchase, getValidPositiveInt(r.purchaseNumber));
    if (shouldAssignInvoiceSequenceToReservation(r)) {
      countedInvoices += 1;
      maxInvoice = Math.max(maxInvoice, getValidPositiveInt(r.invoiceSequence));
    }
  }
  for (const o of orders) {
    countedPurchases += 1;
    maxPurchase = Math.max(maxPurchase, getValidPositiveInt(o.purchaseNumber));
    if (shouldAssignInvoiceSequenceToOrder(o)) {
      countedInvoices += 1;
      maxInvoice = Math.max(maxInvoice, getValidPositiveInt(o.invoiceSequence));
    }
  }

  const totalPurchases = Math.max(maxPurchase, countedPurchases);
  const totalInvoices = Math.max(maxInvoice, countedInvoices);

  return {
    totalPurchases,
    totalInvoices,
    nextPurchaseNumber: totalPurchases + 1,
    nextInvoiceNumber: totalInvoices + 1,
  };
}
