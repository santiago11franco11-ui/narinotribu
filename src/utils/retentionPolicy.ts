import type {
  AccountingLedgerEntry,
  BillingCounters,
  MemberUser,
  Order,
  Reservation,
  RetentionCleanupSummary,
} from '../types/tribu.ts';
import { PRIMARY_ADMIN_EMAIL } from './adminPermissions.ts';

export const RECEIPT_RETENTION_DAYS = 7;
export const INVOICE_POST_EVENT_RETENTION_DAYS = 15;
export const INACTIVE_USER_RETENTION_DAYS = 120; // ~4 meses

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseTimestampMs(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  // Treat YYYY-MM-DD as end of day Colombia time (-05:00) so an event isn't considered past before it finishes
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T23:59:59-05:00`);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function collectUniqueStrings(values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

export function buildLedgerEntryFromReservation(
  r: Reservation,
  archivedAtIso: string
): AccountingLedgerEntry {
  const refs = collectUniqueStrings([
    r.receiptReference,
    r.receiptValidation?.referenceNumber,
    ...(r.paymentEntries || []).map((e) => e.reference),
    ...(r.paymentEntries || []).map((e) => e.receiptValidation?.referenceNumber),
  ]);
  const hashes = collectUniqueStrings([
    r.receiptHash,
    r.receiptValidation?.receiptHash,
    ...(r.paymentEntries || []).map((e) => e.receiptHash),
    ...(r.paymentEntries || []).map((e) => e.receiptValidation?.receiptHash),
  ]).map((h) => h.toLowerCase());
  const verifiedAt =
    r.paymentVerifiedAt ||
    (r.paymentEntries || []).find((e) => e.verificationStatus === 'Verificado' && e.verifiedAt)
      ?.verifiedAt ||
    r.invoiceIssuedAt;
  const totalPaidCOP =
    typeof r.paidAmountCOP === 'number'
      ? r.paidAmountCOP
      : r.paymentStatus === 'Verificado'
      ? r.totalCOP
      : 0;
  return {
    id: `led_res_${r.id}`,
    source: r.bookingCategory === 'private-guide' ? 'guia' : 'reserva',
    sourceId: r.id,
    code: r.code,
    purchaseNumber: r.purchaseNumber,
    invoiceSequence: r.invoiceSequence,
    invoiceNumber: r.invoiceNumber,
    invoiceIssuedAt: r.invoiceIssuedAt,
    eventTitle: r.expeditionTitle,
    eventDateISO: r.departureDateISO,
    customerName: r.fullName,
    customerDocumentId: r.documentId || undefined,
    customerEmail: r.email,
    totalCOP: r.totalCOP,
    totalPaidCOP,
    paymentStatus: r.paymentStatus,
    verifiedAt,
    receiptReferences: refs,
    receiptHashes: hashes,
    archivedAt: archivedAtIso,
  };
}

export function buildLedgerEntryFromOrder(
  o: Order,
  archivedAtIso: string
): AccountingLedgerEntry {
  const refs = collectUniqueStrings([o.receiptReference, o.receiptValidation?.referenceNumber]);
  const hashes = collectUniqueStrings([o.receiptHash, o.receiptValidation?.receiptHash]).map((h) =>
    h.toLowerCase()
  );
  const verifiedAt = o.paymentVerifiedAt || o.invoiceIssuedAt;
  return {
    id: `led_ord_${o.id}`,
    source: 'tienda',
    sourceId: o.id,
    code: o.orderNumber,
    purchaseNumber: o.purchaseNumber,
    invoiceSequence: o.invoiceSequence,
    invoiceNumber: o.invoiceNumber,
    invoiceIssuedAt: o.invoiceIssuedAt,
    eventTitle: `Pedido tienda (${o.items.map((i) => i.name).join(', ').slice(0, 120)})`,
    eventDateISO: o.createdAt.slice(0, 10),
    customerName: o.customerName,
    customerEmail: o.email,
    totalCOP: o.totalCOP,
    totalPaidCOP: o.paymentStatus === 'Verificado' ? o.totalCOP : 0,
    paymentStatus: o.paymentStatus,
    verifiedAt,
    receiptReferences: refs,
    receiptHashes: hashes,
    archivedAt: archivedAtIso,
  };
}

export function upsertAccountingLedgerEntry(
  ledger: AccountingLedgerEntry[],
  next: AccountingLedgerEntry
): AccountingLedgerEntry[] {
  const idx = ledger.findIndex(
    (item) => item.id === next.id || (item.source === next.source && item.sourceId === next.sourceId)
  );
  if (idx < 0) return [next, ...ledger];
  const prev = ledger[idx];
  const merged: AccountingLedgerEntry = {
    ...prev,
    ...next,
    purchaseNumber: next.purchaseNumber ?? prev.purchaseNumber,
    invoiceSequence: next.invoiceSequence ?? prev.invoiceSequence,
    invoiceNumber: next.invoiceNumber || prev.invoiceNumber,
    invoiceIssuedAt: next.invoiceIssuedAt || prev.invoiceIssuedAt,
    verifiedAt: next.verifiedAt || prev.verifiedAt,
    receiptReferences: collectUniqueStrings([...prev.receiptReferences, ...next.receiptReferences]),
    receiptHashes: collectUniqueStrings([...prev.receiptHashes, ...next.receiptHashes]).map((h) =>
      h.toLowerCase()
    ),
  };
  const copy = ledger.slice();
  copy[idx] = merged;
  return copy;
}

export function applyRetentionPolicyToState(params: {
  reservations: Reservation[];
  orders: Order[];
  accountingLedger: AccountingLedgerEntry[];
  billingCounters?: BillingCounters;
  nowMs?: number;
}): {
  reservations: Reservation[];
  orders: Order[];
  accountingLedger: AccountingLedgerEntry[];
  billingCounters: BillingCounters;
  urlsToDelete: string[];
  summary: RetentionCleanupSummary;
} {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const receiptCutoffMs = RECEIPT_RETENTION_DAYS * MS_PER_DAY;
  const invoiceCutoffMs = INVOICE_POST_EVENT_RETENTION_DAYS * MS_PER_DAY;

  let ledger = Array.isArray(params.accountingLedger) ? [...params.accountingLedger] : [];
  let maxPurchaseCount = params.billingCounters?.purchaseCount || 0;
  let maxInvoiceCount = params.billingCounters?.invoiceCount || 0;
  for (const item of ledger) {
    if (item.purchaseNumber && item.purchaseNumber > maxPurchaseCount) {
      maxPurchaseCount = item.purchaseNumber;
    }
    if (item.invoiceSequence && item.invoiceSequence > maxInvoiceCount) {
      maxInvoiceCount = item.invoiceSequence;
    }
  }

  const urlsToDeleteSet = new Set<string>();
  const addUrl = (url?: string) => {
    if (url && typeof url === 'string' && url.startsWith('/uploads/')) {
      urlsToDeleteSet.add(url);
    }
  };

  let purgedReservationReceiptsCount = 0;
  let purgedOrderReceiptsCount = 0;
  let purgedPaymentEntryReceiptsCount = 0;
  let archivedInvoicesCount = 0;

  const nextReservations: Reservation[] = [];
  for (const original of params.reservations) {
    if (original.purchaseNumber && original.purchaseNumber > maxPurchaseCount) {
      maxPurchaseCount = original.purchaseNumber;
    }
    if (original.invoiceSequence && original.invoiceSequence > maxInvoiceCount) {
      maxInvoiceCount = original.invoiceSequence;
    }

    const r: Reservation = {
      ...original,
      paymentEntries: Array.isArray(original.paymentEntries)
        ? original.paymentEntries.map((e) => ({ ...e }))
        : undefined,
    };

    // 1. Archive & remove invoice/reservation 15 days after the event date
    const eventMs = parseTimestampMs(r.departureDateISO);
    const eventExpired =
      eventMs !== null &&
      nowMs - eventMs >= invoiceCutoffMs &&
      (r.paymentStatus === 'Verificado' ||
        Boolean(r.invoiceNumber) ||
        r.status === 'Pagada' ||
        r.status === 'Cancelada');

    if (eventExpired) {
      // Preserve invoice sequence, number, and receipt hashes/refs forever
      ledger = upsertAccountingLedgerEntry(ledger, buildLedgerEntryFromReservation(r, nowIso));
      addUrl(r.paymentReceiptUrl);
      addUrl(r.paymentReceiptCloudUrl);
      for (const entry of r.paymentEntries || []) {
        addUrl(entry.receiptUrl);
        addUrl(entry.receiptCloudUrl);
      }
      archivedInvoicesCount += 1;
      continue;
    }

    // 2. Purge verified payment receipt images 7 days after verification
    const verifiedMs = parseTimestampMs(
      r.paymentVerifiedAt ||
        (r.paymentStatus === 'Verificado' ? r.invoiceIssuedAt : undefined)
    );
    const canPurgeReservationReceipt =
      r.paymentStatus === 'Verificado' && verifiedMs !== null && nowMs - verifiedMs >= receiptCutoffMs;

    if (canPurgeReservationReceipt) {
      const hasUrl = Boolean(r.paymentReceiptUrl || r.paymentReceiptCloudUrl);
      if (hasUrl) {
        ledger = upsertAccountingLedgerEntry(ledger, buildLedgerEntryFromReservation(r, nowIso));
        addUrl(r.paymentReceiptUrl);
        addUrl(r.paymentReceiptCloudUrl);
        r.paymentReceiptUrl = undefined;
        r.paymentReceiptCloudUrl = undefined;
        r.receiptPurgedAt = nowIso;
        purgedReservationReceiptsCount += 1;
      }
    }

    if (Array.isArray(r.paymentEntries)) {
      for (const entry of r.paymentEntries) {
        const entryVerifiedMs = parseTimestampMs(entry.verifiedAt);
        const shouldPurgeEntry =
          entry.verificationStatus === 'Verificado' &&
          entryVerifiedMs !== null &&
          nowMs - entryVerifiedMs >= receiptCutoffMs;
        if (shouldPurgeEntry && (entry.receiptUrl || entry.receiptCloudUrl)) {
          ledger = upsertAccountingLedgerEntry(ledger, buildLedgerEntryFromReservation(r, nowIso));
          addUrl(entry.receiptUrl);
          addUrl(entry.receiptCloudUrl);
          entry.receiptUrl = undefined;
          entry.receiptCloudUrl = undefined;
          entry.receiptPurgedAt = nowIso;
          purgedPaymentEntryReceiptsCount += 1;
        }
      }
    }

    nextReservations.push(r);
  }

  const nextOrders: Order[] = [];
  for (const original of params.orders) {
    if (original.purchaseNumber && original.purchaseNumber > maxPurchaseCount) {
      maxPurchaseCount = original.purchaseNumber;
    }
    if (original.invoiceSequence && original.invoiceSequence > maxInvoiceCount) {
      maxInvoiceCount = original.invoiceSequence;
    }

    const o: Order = { ...original };
    const orderVerifiedMs = parseTimestampMs(
      o.paymentVerifiedAt || (o.paymentStatus === 'Verificado' ? o.invoiceIssuedAt : undefined)
    );
    const orderRefMs = orderVerifiedMs ?? parseTimestampMs(o.createdAt);

    // 1. Archive & remove store invoice 15 days after verification/completion
    const orderExpired =
      orderRefMs !== null &&
      nowMs - orderRefMs >= invoiceCutoffMs &&
      (o.paymentStatus === 'Verificado' ||
        o.status === 'Pagado' ||
        o.status === 'Enviado' ||
        o.status === 'Cancelado');

    if (orderExpired) {
      ledger = upsertAccountingLedgerEntry(ledger, buildLedgerEntryFromOrder(o, nowIso));
      addUrl(o.paymentReceiptUrl);
      addUrl(o.paymentReceiptCloudUrl);
      archivedInvoicesCount += 1;
      continue;
    }

    // 2. Purge verified order receipt image 7 days after verification
    if (
      o.paymentStatus === 'Verificado' &&
      orderVerifiedMs !== null &&
      nowMs - orderVerifiedMs >= receiptCutoffMs &&
      (o.paymentReceiptUrl || o.paymentReceiptCloudUrl)
    ) {
      ledger = upsertAccountingLedgerEntry(ledger, buildLedgerEntryFromOrder(o, nowIso));
      addUrl(o.paymentReceiptUrl);
      addUrl(o.paymentReceiptCloudUrl);
      o.paymentReceiptUrl = undefined;
      o.paymentReceiptCloudUrl = undefined;
      o.receiptPurgedAt = nowIso;
      purgedOrderReceiptsCount += 1;
    }

    nextOrders.push(o);
  }

  const urlsToDelete = Array.from(urlsToDeleteSet);
  return {
    reservations: nextReservations,
    orders: nextOrders,
    accountingLedger: ledger,
    billingCounters: {
      purchaseCount: maxPurchaseCount,
      invoiceCount: maxInvoiceCount,
    },
    urlsToDelete,
    summary: {
      ranAt: nowIso,
      purgedReceiptFilesCount: urlsToDelete.length,
      purgedReservationReceiptsCount,
      purgedOrderReceiptsCount,
      purgedPaymentEntryReceiptsCount,
      archivedInvoicesCount,
      preservedAccountingRecordsCount: ledger.length,
    },
  };
}

export interface PrunableUser extends MemberUser {
  blocked?: boolean;
  disabled?: boolean;
  disabledAt?: string;
}

export function pruneInactiveUsers<T extends PrunableUser>(params: {
  users: T[];
  reservations: Reservation[];
  orders: Order[];
  protectedAdminEmails?: string[];
  nowMs?: number;
}): {
  users: T[];
  removedUsers: T[];
  removedUserIds: string[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const cutoffMs = INACTIVE_USER_RETENTION_DAYS * MS_PER_DAY;
  const protectedEmails = new Set<string>([PRIMARY_ADMIN_EMAIL.toLowerCase()]);
  for (const e of params.protectedAdminEmails || []) {
    const clean = String(e || '').trim().toLowerCase();
    if (clean) protectedEmails.add(clean);
  }

  // Precompute latest activity timestamps & active reservations per user ID / email
  const latestActivityByUserKey = new Map<string, number>();
  const hasUpcomingActiveRes = new Set<string>();

  const bumpActivity = (key: string, ts: number | null) => {
    if (!key || ts === null) return;
    const prev = latestActivityByUserKey.get(key) ?? 0;
    if (ts > prev) latestActivityByUserKey.set(key, ts);
  };

  for (const r of params.reservations) {
    const resMs = parseTimestampMs(r.createdAt);
    const eventMs = parseTimestampMs(r.departureDateISO);
    const uidKey = r.userId ? `id:${r.userId}` : '';
    const emailKey = r.email ? `em:${r.email.trim().toLowerCase()}` : '';
    const bookedEmailKey = r.bookedByEmail ? `em:${r.bookedByEmail.trim().toLowerCase()}` : '';

    bumpActivity(uidKey, resMs);
    bumpActivity(emailKey, resMs);
    bumpActivity(bookedEmailKey, resMs);

    if (r.status !== 'Cancelada' && eventMs !== null && eventMs >= nowMs) {
      if (uidKey) hasUpcomingActiveRes.add(uidKey);
      if (emailKey) hasUpcomingActiveRes.add(emailKey);
      if (bookedEmailKey) hasUpcomingActiveRes.add(bookedEmailKey);
    }
  }

  for (const o of params.orders) {
    const ordMs = parseTimestampMs(o.createdAt);
    const uidKey = o.userId ? `id:${o.userId}` : '';
    const emailKey = o.email ? `em:${o.email.trim().toLowerCase()}` : '';
    bumpActivity(uidKey, ordMs);
    bumpActivity(emailKey, ordMs);
  }

  const kept: T[] = [];
  const removedUsers: T[] = [];
  const removedUserIds: string[] = [];

  for (const u of params.users) {
    const email = String(u.email || '').trim().toLowerCase();
    const isProtectedAdmin =
      u.role === 'admin' || (Boolean(email) && protectedEmails.has(email));
    if (isProtectedAdmin) {
      kept.push(u);
      continue;
    }

    const uidKey = `id:${u.id}`;
    const emailKey = email ? `em:${email}` : '';
    const isDeactivated = Boolean(u.blocked || u.disabled);

    // Keep active users who have an upcoming non-cancelled reservation
    if (!isDeactivated && (hasUpcomingActiveRes.has(uidKey) || (emailKey && hasUpcomingActiveRes.has(emailKey)))) {
      kept.push(u);
      continue;
    }

    let lastSeenMs: number | null = null;
    if (isDeactivated) {
      lastSeenMs =
        parseTimestampMs(u.disabledAt) ??
        parseTimestampMs(u.lastActiveAt) ??
        parseTimestampMs(u.lastLoginAt) ??
        parseTimestampMs(u.joinedAt);
    } else {
      const candidates: Array<number | null> = [
        parseTimestampMs(u.lastActiveAt),
        parseTimestampMs(u.lastLoginAt),
        latestActivityByUserKey.get(uidKey) ?? null,
        emailKey ? latestActivityByUserKey.get(emailKey) ?? null : null,
        parseTimestampMs(u.joinedAt),
      ];
      for (const c of candidates) {
        if (c !== null && (lastSeenMs === null || c > lastSeenMs)) {
          lastSeenMs = c;
        }
      }
    }

    if (lastSeenMs !== null && nowMs - lastSeenMs >= cutoffMs) {
      removedUsers.push(u);
      removedUserIds.push(u.id);
    } else {
      kept.push(u);
    }
  }

  return { users: kept, removedUsers, removedUserIds };
}
