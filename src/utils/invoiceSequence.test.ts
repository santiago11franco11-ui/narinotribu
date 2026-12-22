import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backfillBillingSequences,
  computeBillingCountersSummary,
  formatSequentialInvoiceNumber,
  getNextSequentialNumber,
} from './invoiceSequence.ts';
import type { Order, Reservation } from '../types/tribu.ts';

function makeRes(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'res-1',
    code: 'NT-2026-0001',
    expeditionId: 'exp-1',
    expeditionTitle: 'Volcán Cumbal',
    dateLabel: '10 Ene 2027',
    meetingPoint: 'Pasto',
    userId: 'usr-1',
    fullName: 'Santiago Franco',
    email: 'test@example.com',
    documentId: '1053845263',
    emergencyPhone: '3000000000',
    spots: 1,
    totalCOP: 150000,
    createdAt: '2026-12-10T10:00:00.000Z',
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    orderNumber: 'PED-1041',
    userId: 'usr-1',
    customerName: 'Ana Pérez',
    email: 'ana@example.com',
    phone: '3111111111',
    city: 'Pasto',
    address: 'Calle 18',
    paymentMethod: 'Transferencia bancaria',
    items: [],
    subtotalCOP: 90000,
    shippingCOP: 0,
    totalCOP: 90000,
    createdAt: '2026-12-11T10:00:00.000Z',
    status: 'Confirmado',
    paymentStatus: 'Pendiente',
    ...overrides,
  };
}

test('formatSequentialInvoiceNumber formats positive integers with zero-padding and leaves invalid empty', () => {
  assert.equal(formatSequentialInvoiceNumber(undefined), '');
  assert.equal(formatSequentialInvoiceNumber(0), '');
  assert.equal(formatSequentialInvoiceNumber(1), '0001');
  assert.equal(formatSequentialInvoiceNumber(42), '0042');
  assert.equal(formatSequentialInvoiceNumber(12345), '12345');
});

test('getNextSequentialNumber is strictly monotonic above counters and existing records', () => {
  assert.equal(getNextSequentialNumber(undefined, []), 1);
  assert.equal(getNextSequentialNumber(5, [1, 3, 2]), 6);
  assert.equal(getNextSequentialNumber(2, [7, 4]), 8);
});

test('backfillBillingSequences assigns purchase and invoice numbers chronologically without overwriting existing values', () => {
  const res1 = makeRes({
    id: 'res-a',
    createdAt: '2026-12-01T10:00:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
    invoiceIssuedAt: '2026-12-02T10:00:00.000Z',
  });
  const res2 = makeRes({
    id: 'res-b',
    createdAt: '2026-12-03T10:00:00.000Z',
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
  });
  const ord1 = makeOrder({
    id: 'ord-a',
    createdAt: '2026-12-02T08:00:00.000Z',
    status: 'Pagado',
    paymentStatus: 'Verificado',
    invoiceIssuedAt: '2026-12-02T09:00:00.000Z',
  });

  const firstPass = backfillBillingSequences([res2, res1], [ord1], null);
  assert.equal(firstPass.changed, true);
  assert.deepEqual(firstPass.counters, { purchaseCount: 3, invoiceCount: 2 });

  const outResA = firstPass.reservations.find((r) => r.id === 'res-a')!;
  const outResB = firstPass.reservations.find((r) => r.id === 'res-b')!;
  const outOrdA = firstPass.orders.find((o) => o.id === 'ord-a')!;

  assert.equal(outResA.purchaseNumber, 1);
  assert.equal(outOrdA.purchaseNumber, 2);
  assert.equal(outResB.purchaseNumber, 3);

  // Invoice sequence follows invoiceIssuedAt: ord-a (09:00) before res-a (10:00); res-b is pending
  assert.equal(outOrdA.invoiceSequence, 1);
  assert.equal(outResA.invoiceSequence, 2);
  assert.equal(outResB.invoiceSequence, undefined);

  // Re-running is idempotent and never changes existing numbers
  const secondPass = backfillBillingSequences(
    firstPass.reservations,
    firstPass.orders,
    firstPass.counters
  );
  assert.equal(secondPass.changed, false);
  assert.deepEqual(secondPass.counters, { purchaseCount: 3, invoiceCount: 2 });
});

test('computeBillingCountersSummary accounts for deleted records via persisted counters', () => {
  const summary = computeBillingCountersSummary(
    [makeRes({ purchaseNumber: 5, invoiceSequence: 4, status: 'Pagada', paymentStatus: 'Verificado' })],
    [],
    { purchaseCount: 8, invoiceCount: 6 }
  );
  assert.deepEqual(summary, {
    totalPurchases: 8,
    totalInvoices: 6,
    nextPurchaseNumber: 9,
    nextInvoiceNumber: 7,
  });
});
