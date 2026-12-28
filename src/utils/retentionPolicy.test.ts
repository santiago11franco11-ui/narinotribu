import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRetentionPolicyToState,
  INACTIVE_USER_RETENTION_DAYS,
  INVOICE_POST_EVENT_RETENTION_DAYS,
  pruneInactiveUsers,
  RECEIPT_RETENTION_DAYS,
} from './retentionPolicy.ts';
import { findDuplicateReceiptReference } from './receiptValidation.ts';
import type { MemberUser, Order, Reservation } from '../types/tribu.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeReservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'res_1',
    code: 'NT-ABC123',
    expeditionId: 'exp_1',
    expeditionTitle: 'Volcán Cumbal',
    departureDateISO: '2026-12-20',
    dateLabel: '20 Dic 2026',
    meetingPoint: 'Pasto',
    userId: 'usr_1',
    fullName: 'Camila Rojas',
    email: 'camila@example.com',
    documentId: '1085000111',
    emergencyPhone: '3100000000',
    spots: 1,
    totalCOP: 160000,
    createdAt: '2026-12-01T12:00:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
    paymentReceiptUrl: '/uploads/rec_old.jpg',
    paymentReceiptCloudUrl: '/uploads/rec_old.jpg',
    receiptReference: 'M-99887766',
    receiptHash: 'abc123def456',
    purchaseNumber: 12,
    invoiceSequence: 9,
    invoiceNumber: 'FACT-NT-ABC123',
    invoiceIssuedAt: '2026-12-02T12:00:00.000Z',
    paymentVerifiedAt: '2026-12-02T12:00:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord_1',
    orderNumber: 'NT-PED-001',
    userId: 'usr_1',
    customerName: 'Diego Paz',
    email: 'diego@example.com',
    phone: '3110000000',
    city: 'Pasto',
    address: 'Calle 10',
    paymentMethod: 'Transferencia bancaria',
    items: [
      {
        productId: 'prod_1',
        name: 'Ruana Andina',
        variant: 'Única',
        quantity: 1,
        priceCOP: 120000,
      },
    ],
    subtotalCOP: 120000,
    shippingCOP: 0,
    totalCOP: 120000,
    createdAt: '2026-12-01T12:00:00.000Z',
    status: 'Pagado',
    paymentStatus: 'Verificado',
    paymentReceiptUrl: '/uploads/ord_rec_1.jpg',
    paymentReceiptCloudUrl: '/uploads/ord_rec_1.jpg',
    receiptReference: 'ORD-55443322',
    receiptHash: 'ff00ee11dd22',
    purchaseNumber: 15,
    invoiceSequence: 11,
    invoiceNumber: 'FACT-NT-PED-001',
    invoiceIssuedAt: '2026-12-03T12:00:00.000Z',
    paymentVerifiedAt: '2026-12-03T12:00:00.000Z',
    ...overrides,
  };
}

test('purges verified receipt image 7 days after verification while keeping anti-duplicate hash and reference', () => {
  const verifiedAtMs = Date.parse('2026-12-02T12:00:00.000Z');
  const nowMs = verifiedAtMs + RECEIPT_RETENTION_DAYS * DAY_MS + 1000;
  const result = applyRetentionPolicyToState({
    reservations: [makeReservation({ departureDateISO: '2026-12-25' })],
    orders: [],
    accountingLedger: [],
    billingCounters: { purchaseCount: 12, invoiceCount: 9 },
    nowMs,
  });

  assert.equal(result.reservations.length, 1);
  assert.equal(result.reservations[0].paymentReceiptUrl, undefined);
  assert.equal(result.reservations[0].paymentReceiptCloudUrl, undefined);
  assert.ok(result.reservations[0].receiptPurgedAt);
  assert.equal(result.reservations[0].receiptReference, 'M-99887766');
  assert.equal(result.reservations[0].receiptHash, 'abc123def456');
  assert.deepEqual(result.urlsToDelete, ['/uploads/rec_old.jpg']);
  assert.equal(result.accountingLedger.length, 1);
  assert.deepEqual(result.accountingLedger[0].receiptReferences, ['M-99887766']);
  assert.deepEqual(result.accountingLedger[0].receiptHashes, ['abc123def456']);
});

test('keeps unverified and recent receipts untouched', () => {
  const nowMs = Date.parse('2026-12-05T12:00:00.000Z');
  const pendingRes = makeReservation({
    id: 'res_pending',
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    paymentVerifiedAt: undefined,
    invoiceIssuedAt: undefined,
    invoiceNumber: undefined,
    invoiceSequence: undefined,
  });
  const recentVerifiedRes = makeReservation({
    id: 'res_recent',
    paymentVerifiedAt: '2026-12-03T12:00:00.000Z',
  });
  const result = applyRetentionPolicyToState({
    reservations: [pendingRes, recentVerifiedRes],
    orders: [],
    accountingLedger: [],
    nowMs,
  });

  assert.equal(result.reservations.length, 2);
  assert.equal(result.urlsToDelete.length, 0);
  assert.equal(result.reservations[0].paymentReceiptUrl, '/uploads/rec_old.jpg');
  assert.equal(result.reservations[1].paymentReceiptUrl, '/uploads/rec_old.jpg');
});

test('archives and removes invoices 15 days after event date without losing accounting numbers or duplicate detection', () => {
  const eventEndMs = Date.parse('2026-12-20T23:59:59-05:00');
  const nowMs = eventEndMs + INVOICE_POST_EVENT_RETENTION_DAYS * DAY_MS + 1000;
  const expiredOrder = makeOrder({
    paymentVerifiedAt: '2026-12-10T12:00:00.000Z',
  });

  const result = applyRetentionPolicyToState({
    reservations: [makeReservation()],
    orders: [expiredOrder],
    accountingLedger: [],
    billingCounters: { purchaseCount: 10, invoiceCount: 5 },
    nowMs,
  });

  assert.equal(result.reservations.length, 0);
  assert.equal(result.orders.length, 0);
  assert.equal(result.summary.archivedInvoicesCount, 2);
  assert.equal(result.billingCounters.purchaseCount, 15);
  assert.equal(result.billingCounters.invoiceCount, 11);
  assert.deepEqual(
    result.urlsToDelete.sort(),
    ['/uploads/ord_rec_1.jpg', '/uploads/rec_old.jpg'].sort()
  );

  // Even after original invoices & files are gone, duplicate references remain blocked forever
  const dupReservationRef = findDuplicateReceiptReference({
    referenceNumber: 'm 9988-7766',
    reservations: result.reservations,
    orders: result.orders,
    accountingLedger: result.accountingLedger,
  });
  assert.ok(dupReservationRef);
  assert.equal(dupReservationRef.invoiceNumber, 'FACT-NT-ABC123');
  assert.equal(dupReservationRef.source, 'reserva');

  const dupOrderRef = findDuplicateReceiptReference({
    referenceNumber: 'ORD55443322',
    reservations: result.reservations,
    orders: result.orders,
    accountingLedger: result.accountingLedger,
  });
  assert.ok(dupOrderRef);
  assert.equal(dupOrderRef.invoiceNumber, 'FACT-NT-PED-001');
  assert.equal(dupOrderRef.source, 'tienda');
});

test('prunes users inactive or deactivated for more than 4 months while protecting admins and active travelers', () => {
  const nowMs = Date.parse('2026-12-28T12:00:00.000Z');
  const oldIso = new Date(nowMs - (INACTIVE_USER_RETENTION_DAYS + 5) * DAY_MS).toISOString();
  const recentIso = new Date(nowMs - 30 * DAY_MS).toISOString();

  const users: Array<MemberUser & { blocked?: boolean; disabled?: boolean; disabledAt?: string }> = [
    {
      id: 'u_owner',
      fullName: 'Santiago',
      email: 'santiago11franco11@gmail.com',
      city: 'Pasto',
      joinedAt: oldIso,
      lastActiveAt: oldIso,
      role: 'member',
    },
    {
      id: 'u_admin',
      fullName: 'Staff',
      email: 'staff@narinotribu.com',
      city: 'Pasto',
      joinedAt: oldIso,
      lastActiveAt: oldIso,
      role: 'admin',
    },
    {
      id: 'u_inactive',
      fullName: 'Inactivo',
      email: 'inactivo@example.com',
      city: 'Pasto',
      joinedAt: oldIso,
      lastActiveAt: oldIso,
      role: 'member',
    },
    {
      id: 'u_disabled_old',
      fullName: 'Bloqueado Viejo',
      email: 'bloqueado@example.com',
      city: 'Pasto',
      joinedAt: recentIso,
      blocked: true,
      disabledAt: oldIso,
      role: 'member',
    },
    {
      id: 'u_disabled_recent',
      fullName: 'Bloqueado Reciente',
      email: 'bloq2@example.com',
      city: 'Pasto',
      joinedAt: oldIso,
      blocked: true,
      disabledAt: recentIso,
      role: 'member',
    },
    {
      id: 'u_recent',
      fullName: 'Activo',
      email: 'activo@example.com',
      city: 'Pasto',
      joinedAt: oldIso,
      lastActiveAt: recentIso,
      role: 'member',
    },
    {
      id: 'u_upcoming',
      fullName: 'Con Viaje Futuro',
      email: 'futuro@example.com',
      city: 'Pasto',
      joinedAt: oldIso,
      lastActiveAt: oldIso,
      role: 'member',
    },
  ];

  const upcomingRes = makeReservation({
    id: 'res_future',
    userId: 'u_upcoming',
    email: 'futuro@example.com',
    departureDateISO: '2027-02-15',
    status: 'Pagada',
  });

  const pruned = pruneInactiveUsers({
    users,
    reservations: [upcomingRes],
    orders: [],
    nowMs,
  });

  assert.deepEqual(
    pruned.removedUserIds.sort(),
    ['u_disabled_old', 'u_inactive'].sort()
  );
  assert.deepEqual(
    pruned.users.map((u) => u.id).sort(),
    ['u_admin', 'u_disabled_recent', 'u_owner', 'u_recent', 'u_upcoming'].sort()
  );
});
