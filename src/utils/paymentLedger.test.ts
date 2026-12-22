import test from 'node:test';
import assert from 'node:assert/strict';
import type { Expedition, Reservation } from '../types/tribu';
import {
  ABONO_DEADLINE_DAYS,
  ABONO_REMINDER_DAYS,
  buildInvoiceNumber,
  buildReservationWhatsappLinks,
  collectReservationNotificationRecipients,
  computeReservationPaymentSummary,
  formatPaymentOrderLabel,
  isReservationReceiptUnlocked,
  subtractDaysFromISO,
  validatePaymentEntryInput,
} from './paymentLedger';
import { findDuplicateReceiptReference } from './receiptValidation';
import {
  buildAbono8DayReminderEmail,
  buildOrderPaymentVerifiedEmail,
  buildPaymentNotFoundEmail,
  buildPaymentVerifiedEmail,
  buildReservationReceivedEmail,
} from './reservationEmails';
import { buildEventDatabaseGroups, buildPaymentExcelSheets } from './spreadsheetExport';
import { computeAdminMetrics } from './tribuLogic';

const sampleExpedition: Expedition = {
  id: 'exp-cumbal',
  slug: 'volcan-cumbal',
  title: 'Volcán Cumbal',
  subtitle: 'Cumbre sur y laguna de la Bolsa',
  ecosystem: 'Volcán',
  municipality: 'Cumbal, Nariño',
  altitudeMeters: 4764,
  duration: '12 horas',
  difficulty: 'Alta',
  dateISO: '2027-01-20',
  dateLabel: '20 Ene 2027',
  priceCOP: 150000,
  totalSpots: 20,
  availableSpots: 18,
  guideId: 'guide-1',
  guideName: 'Luis Guerrero',
  meetingPoint: 'Parque Nariño · 4:30 a.m.',
  imageUrl: '/assets/cumbal.jpg',
  description: 'Caminata de alta montaña.\nRecomendaciones:\n- Llevar abrigo térmico\n- Hidratación',
  includes: ['Guía certificado', 'Seguro de asistencia'],
  itinerary: [
    { time: '4:30 a.m.', activity: 'Encuentro y salida' },
    { time: '11:00 a.m.', activity: 'Cumbre Norte' },
  ],
};

function makeReservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'res-test-1',
    code: 'NT-2026-AB12CD',
    expeditionId: 'exp-cumbal',
    expeditionTitle: 'Volcán Cumbal',
    departureDateISO: '2027-01-20',
    dateLabel: '20 Ene 2027',
    meetingPoint: 'Parque Nariño · 4:30 a.m.',
    userId: 'usr-1',
    bookedByName: 'Camila Urbano',
    bookedByEmail: 'camila@correo.co',
    bookingFor: 'self',
    fullName: 'Camila Urbano',
    email: 'camila@correo.co',
    documentId: '1085123456',
    emergencyPhone: '3162270717',
    spots: 2,
    travelers: [
      {
        fullName: 'Camila Urbano',
        documentId: '1085123456',
        age: 28,
        gender: 'Femenino',
        email: 'camila@correo.co',
        phone: '3162270717',
        nationality: 'Colombiana',
      },
      {
        fullName: 'Mateo Narváez',
        documentId: '1085654321',
        age: 30,
        gender: 'Masculino',
        email: 'mateo@correo.co',
        phone: '3109998877',
        nationality: 'Colombiana',
      },
    ],
    totalCOP: 300000,
    createdAt: '2027-01-01T10:00:00.000Z',
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    ...overrides,
  };
}

test('collectReservationNotificationRecipients deduplicates all traveler emails and preserves WhatsApp numbers', () => {
  const res = makeReservation({ bookedByEmail: 'comprador@correo.co' });
  const collected = collectReservationNotificationRecipients(res);
  assert.deepEqual(collected.allEmails, [
    'camila@correo.co',
    'comprador@correo.co',
    'mateo@correo.co',
  ]);
  assert.equal(collected.travelerContacts.length, 2);
  assert.equal(collected.travelerContacts[0].phoneDigits, '573162270717');
  assert.equal(collected.travelerContacts[1].phoneDigits, '573109998877');

  const links = buildReservationWhatsappLinks(res, sampleExpedition);
  assert.equal(links.length, 2);
  assert.ok(links[0].whatsappUrl?.startsWith('https://wa.me/573162270717?text='));
  assert.ok(links[1].messageText.includes('4.764 m'));
  assert.ok(links[1].messageText.includes('Parque Nariño'));
  assert.ok(links[1].messageText.includes('Llevar abrigo térmico'));
  assert.ok(links[1].messageText.includes('Mateo Narváez'));
});

test('abono 8-day reminder window and 5-day deadline dates calculate accurately', () => {
  assert.equal(ABONO_REMINDER_DAYS, 8);
  assert.equal(ABONO_DEADLINE_DAYS, 5);
  assert.equal(subtractDaysFromISO('2027-01-20', 5), '2027-01-15');
  assert.equal(subtractDaysFromISO('2027-01-20', 8), '2027-01-12');

  const resWithAbono = makeReservation({
    paidAmountCOP: 100000,
    lastPaymentKind: 'abono',
    paymentEntries: [
      {
        id: 'pay-1',
        amountCOP: 100000,
        sentAt: '2027-01-05T15:00:00.000Z',
        kind: 'abono',
        recordedAt: '2027-01-05T16:00:00.000Z',
      },
    ],
  });

  // 10 days before event: scheduled, not yet 8-day window
  const early = computeReservationPaymentSummary(resWithAbono, '2027-01-10');
  assert.equal(early.paidAmountCOP, 100000);
  assert.equal(early.remainingBalanceCOP, 200000);
  assert.equal(early.hasAbono, true);
  assert.equal(early.abonoUrgency, 'scheduled');
  assert.equal(early.deadlineDateISO, '2027-01-15');

  // 8 days before event: 8-day reminder active
  const weekBefore = computeReservationPaymentSummary(resWithAbono, '2027-01-12');
  assert.equal(weekBefore.abonoUrgency, 'due_8_days');
  assert.equal(weekBefore.reminderWindowActive, true);
  assert.equal(weekBefore.deadlinePassed, false);

  // 4 days before event (< 5 days): deadline passed!
  const pastDeadline = computeReservationPaymentSummary(resWithAbono, '2027-01-16');
  assert.equal(pastDeadline.abonoUrgency, 'deadline_passed');
  assert.equal(pastDeadline.deadlinePassed, true);
});

test('validatePaymentEntryInput validates amount, sentAt date, and movement kinds', () => {
  const badZeroAbono = validatePaymentEntryInput({
    amountCOP: 0,
    sentAt: '2027-01-05T15:00',
    kind: 'abono',
  });
  assert.equal(badZeroAbono.ok, false);

  const validAbono = validatePaymentEntryInput({
    amountCOP: '120000',
    sentAt: '2027-01-05T15:30',
    kind: 'abono',
    reference: 'NEQUI-8899',
  });
  assert.equal(validAbono.ok, true);
  assert.equal(validAbono.amountCOP, 120000);
  assert.equal(validAbono.kind, 'abono');

  const validCancelZero = validatePaymentEntryInput({
    amountCOP: 0,
    sentAt: '2027-01-05T16:00',
    kind: 'no_existe_cancelacion',
    note: 'No llegó la transferencia a Nequi',
  });
  assert.equal(validCancelZero.ok, true);
  assert.equal(validCancelZero.kind, 'no_existe_cancelacion');
});

test('transactional emails include full event details, invoice data, cancellation notice, and 8-day reminder', () => {
  const res = makeReservation({
    paidAmountCOP: 120000,
    lastPaymentKind: 'abono',
    invoiceNumber: buildInvoiceNumber('NT-2026-AB12CD'),
    paymentEntries: [
      {
        id: 'pay-1',
        amountCOP: 120000,
        sentAt: '2027-01-05T14:00:00.000Z',
        kind: 'abono',
        recordedAt: '2027-01-05T14:30:00.000Z',
        invoiceNumber: 'FACT-NT-2026-AB12CD',
      },
    ],
  });

  const regEmail = buildReservationReceivedEmail({
    reservation: res,
    expedition: sampleExpedition,
  });
  assert.ok(regEmail.html.includes('4.764 m'));
  assert.ok(regEmail.html.includes('Cumbal, Nariño'));
  assert.ok(regEmail.html.includes('Mateo Narváez'));
  assert.ok(regEmail.text.includes('Llevar abrigo térmico'));

  const invoiceEmail = buildPaymentVerifiedEmail({
    reservation: res,
    expedition: sampleExpedition,
    latestEntry: res.paymentEntries![0],
    todayISO: '2027-01-12',
  });
  assert.ok(invoiceEmail.subject.includes('FACT-NT-2026-AB12CD'));
  assert.ok(invoiceEmail.html.includes('Resumen del viaje'));
  assert.ok(invoiceEmail.html.includes('15 Ene 2027'));

  const notFoundEmail = buildPaymentNotFoundEmail({
    reservation: res,
    reason: 'No existe transferencia registrada',
  });
  assert.ok(notFoundEmail.subject.includes('Pago no encontrado'));
  assert.ok(notFoundEmail.html.includes('No existe el pago'));

  const reminderEmail = buildAbono8DayReminderEmail({
    reservation: res,
    todayISO: '2027-01-12',
  });
  assert.ok(reminderEmail.html.includes('8 días') || reminderEmail.html.includes('en 8 días'));
  assert.ok(reminderEmail.html.includes('perderías tu cupo'));
  assert.ok(reminderEmail.html.includes('15 Ene 2027'));
});

test('payment Excel sheets and computeAdminMetrics reflect abonos, formula injection safety, and balances', () => {
  const resAbono = makeReservation({
    fullName: '=HYPERLINK("bad")',
    paidAmountCOP: 100000,
    lastPaymentKind: 'abono',
    invoiceNumber: 'FACT-NT-2026-AB12CD',
    paymentEntries: [
      {
        id: 'pay-1',
        amountCOP: 100000,
        sentAt: '2027-01-05T14:00:00.000Z',
        kind: 'abono',
        recordedAt: '2027-01-05T14:15:00.000Z',
        note: '+FORMULA()',
        invoiceNumber: 'FACT-NT-2026-AB12CD',
      },
    ],
  });

  const sheets = buildPaymentExcelSheets({
    reservations: [resAbono],
    todayISO: '2027-01-12',
  });
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, 'Pagos Registrados');
  assert.equal(sheets[0].rows.length, 1);
  assert.equal(sheets[0].rows[0][4], '\'=HYPERLINK("bad")');
  assert.equal(sheets[0].rows[0][8], 'Abono');
  assert.equal(sheets[0].rows[0][9], 100000);
  assert.equal(sheets[0].rows[0][13], 100000);
  assert.equal(sheets[0].rows[0][14], 200000);
  assert.equal(sheets[0].rows[0][17], '\'+FORMULA()');

  const metrics = computeAdminMetrics({
    reservations: [resAbono],
    orders: [],
  });
  assert.equal(metrics.verifiedRevenueCOP, 100000);
  assert.equal(metrics.pendingRevenueCOP, 200000);

  const groups = buildEventDatabaseGroups({
    expeditions: [sampleExpedition],
    reservations: [resAbono],
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].verifiedRevenueCOP, 100000);
  assert.equal(groups[0].pendingRevenueCOP, 200000);
  assert.ok(groups[0].paymentsExcelFilename.startsWith('NarinoTribu_Pagos_'));
  assert.equal(groups[0].paymentsSheets.length, 2);
});

test('verified reservation and order emails use NARIÑO TRIBU + Cr28a Calle 17 - 22 Oficina 101 and omit Nayibe/IVA/Persona natural', () => {
  const res = makeReservation({
    status: 'Pagada',
    paymentStatus: 'Verificado',
    paidAmountCOP: 300000,
    invoiceNumber: 'FACT-NT-2026-AB12CD',
  });

  const regEmail = buildReservationReceivedEmail({
    reservation: res,
    expedition: sampleExpedition,
  });
  assert.match(regEmail.html, /únicamente cuando verifiquemos el pago/i);

  const verifiedEmail = buildPaymentVerifiedEmail({
    reservation: res,
    expedition: sampleExpedition,
  });
  assert.ok(verifiedEmail.html.includes('NARIÑO TRIBU'));
  assert.ok(verifiedEmail.html.includes('Cr28a Calle 17 - 22 Oficina 101'));
  assert.doesNotMatch(verifiedEmail.html, /NAYIBE|GUERRERO RIASCOS|MARIDIAZ|Persona natural|\bIVA\b/i);
  assert.doesNotMatch(verifiedEmail.text, /NAYIBE|GUERRERO RIASCOS|MARIDIAZ|Persona natural|\bIVA\b/i);

  const orderEmail = buildOrderPaymentVerifiedEmail({
    order: {
      id: 'ord-test-1',
      orderNumber: 'PED-1041',
      userId: 'usr-1',
      customerName: 'Camila Urbano',
      email: 'camila@correo.co',
      phone: '3162270717',
      city: 'Pasto, Nariño',
      address: 'Calle 19 #25-10',
      paymentMethod: 'Transferencia bancaria',
      items: [
        {
          productId: 'prod-1',
          name: 'Ruana Nariñense',
          variant: 'Única',
          quantity: 1,
          priceCOP: 160000,
        },
      ],
      subtotalCOP: 160000,
      shippingCOP: 0,
      totalCOP: 160000,
      createdAt: '2026-12-17T10:00:00.000Z',
      status: 'Pagado',
      paymentStatus: 'Verificado',
    },
  });
  assert.ok(orderEmail.subject.includes('FACT-PED-1041'));
  assert.ok(orderEmail.html.includes('NARIÑO TRIBU'));
  assert.ok(orderEmail.html.includes('Cr28a Calle 17 - 22 Oficina 101'));
  assert.doesNotMatch(orderEmail.html, /NAYIBE|GUERRERO RIASCOS|MARIDIAZ|Persona natural|\bIVA\b/i);
});

test('isReservationReceiptUnlocked unlocks verified full payments and verified abonos while keeping unverified/cancelled locked', () => {
  const pendingUnpaid = makeReservation({
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    paidAmountCOP: 0,
    paymentEntries: [],
  });
  assert.equal(isReservationReceiptUnlocked(pendingUnpaid), false);

  const verifiedFull = makeReservation({
    status: 'Pagada',
    paymentStatus: 'Verificado',
    paidAmountCOP: 300000,
    invoiceNumber: 'FACT-NT-2026-AB12CD',
  });
  assert.equal(isReservationReceiptUnlocked(verifiedFull), true);

  const verifiedAbono = makeReservation({
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    paidAmountCOP: 120000,
    lastPaymentKind: 'abono',
    invoiceNumber: 'FACT-NT-2026-AB12CD',
    paymentEntries: [
      {
        id: 'pay-abono-1',
        amountCOP: 120000,
        sentAt: '2027-01-05T15:00:00.000Z',
        kind: 'abono',
        recordedAt: '2027-01-05T15:10:00.000Z',
        invoiceNumber: 'FACT-NT-2026-AB12CD',
      },
    ],
  });
  assert.equal(isReservationReceiptUnlocked(verifiedAbono), true);

  const cancelledNotFound = makeReservation({
    status: 'Cancelada',
    paymentStatus: 'Pendiente',
    paidAmountCOP: 0,
    paymentEntries: [
      {
        id: 'pay-cancel-1',
        amountCOP: 0,
        sentAt: '2027-01-05T16:00:00.000Z',
        kind: 'no_existe_cancelacion',
        recordedAt: '2027-01-05T16:05:00.000Z',
      },
    ],
  });
  assert.equal(isReservationReceiptUnlocked(cancelledNotFound), false);
});

test('multi-payment flow: partial initial receipt unlocks 2nd payment upload, keeps single invoice, tracks verified vs pending, exports to Excel, and blocks duplicate reference', () => {
  // 1. Initial partial booking receipt ($100.000 of $270.000) — no admin paymentEntries yet
  const partialInitial = makeReservation({
    code: 'NT-2026-16D3E9',
    totalCOP: 270000,
    status: 'Pendiente de pago',
    paymentStatus: 'Pendiente',
    paidAmountCOP: 0,
    receiptReference: 'REF-11111',
    receiptValidation: {
      ok: true,
      isPaymentReceipt: true,
      classification: 'abono',
      amountCOP: 100000,
      expectedTotalCOP: 270000,
      maxAbonoCOP: 270000,
      abonoAllowed: true,
      remainingBalanceCOP: 170000,
      destinationPhone: '3162270717',
      destinationMatches: true,
      referenceNumber: 'REF-11111',
      reasons: [],
      validatedAt: '2027-01-10T10:05:00.000Z',
    },
  });

  const s1 = computeReservationPaymentSummary(partialInitial);
  assert.equal(s1.verifiedPaidAmountCOP, 0);
  assert.equal(s1.pendingReportedAmountCOP, 100000);
  assert.equal(s1.totalAccumulatedCOP, 100000);
  assert.equal(s1.remainingToPayCOP, 170000);
  assert.equal(s1.canUploadAdditionalPayment, true);
  assert.equal(s1.nextPaymentOrder, 2);
  assert.equal(isReservationReceiptUnlocked(partialInitial), false);

  // Attempting to reuse 1st payment reference inside the same reservation must be blocked
  const selfDup = findDuplicateReceiptReference({
    referenceNumber: 'REF-11111',
    reservations: [partialInitial],
  });
  assert.ok(selfDup);
  assert.equal(selfDup?.code, 'NT-2026-16D3E9');

  // 2. Client uploads 2nd payment ($170.000) — both pending admin deep verification on the SAME invoice
  const sharedInvoice = buildInvoiceNumber(partialInitial.code);
  const withSecondPending = makeReservation({
    ...partialInitial,
    invoiceNumber: sharedInvoice,
    paymentEntries: [
      {
        id: 'pay-2',
        amountCOP: 170000,
        sentAt: '2027-01-12T12:00:00.000Z',
        kind: 'pago_completo',
        reference: 'REF-22222',
        note: 'Segundo pago de $ 170.000',
        recordedAt: '2027-01-12T12:05:00.000Z',
        invoiceNumber: sharedInvoice,
        paymentOrder: 2,
        source: 'client',
        verificationStatus: 'Pendiente',
        paymentChannel: 'daviplata',
      },
      {
        id: 'pay-1',
        amountCOP: 100000,
        sentAt: '2027-01-10T10:00:00.000Z',
        kind: 'abono',
        reference: 'REF-11111',
        note: 'Primer pago de $ 100.000',
        recordedAt: '2027-01-10T10:05:00.000Z',
        invoiceNumber: sharedInvoice,
        paymentOrder: 1,
        source: 'client',
        verificationStatus: 'Pendiente',
        paymentChannel: 'nequi',
      },
    ],
  });

  const s2 = computeReservationPaymentSummary(withSecondPending);
  assert.equal(s2.verifiedPaidAmountCOP, 0);
  assert.equal(s2.pendingReportedAmountCOP, 270000);
  assert.equal(s2.totalAccumulatedCOP, 270000);
  assert.equal(s2.remainingToPayCOP, 0);
  assert.equal(s2.canUploadAdditionalPayment, false);
  assert.equal(s2.hasPendingClientPayment, true);
  assert.equal(s2.pendingClientPaymentsCount, 2);
  assert.equal(formatPaymentOrderLabel(1), 'Primer pago');
  assert.equal(formatPaymentOrderLabel(2), 'Segundo pago');
  assert.equal(formatPaymentOrderLabel(3), 'Tercer pago');

  // Revenue KPIs must NOT count unverified client payments as verified revenue
  const kpisPending = computeAdminMetrics({
    reservations: [withSecondPending],
    orders: [],
  });
  assert.equal(kpisPending.verifiedRevenueCOP, 0);
  assert.equal(kpisPending.pendingRevenueCOP, 270000);

  // Excel exports list both payments under the same invoiceNumber with both references and pending status
  const [movSheet, balSheet] = buildPaymentExcelSheets({
    reservations: [withSecondPending],
    todayISO: '2027-01-12',
  });
  assert.equal(movSheet.rows.length, 2);
  const invIdx = movSheet.headers.indexOf('Factura N.º');
  const orderIdx = movSheet.headers.indexOf('Pago N.º');
  const verIdx = movSheet.headers.indexOf('Estado verificación');
  const refIdx = movSheet.headers.indexOf('N.º Comprobante / Ref.');
  assert.equal(movSheet.rows[0][invIdx], sharedInvoice);
  assert.equal(movSheet.rows[1][invIdx], sharedInvoice);
  assert.equal(movSheet.rows[0][orderIdx], 'Primer pago');
  assert.equal(movSheet.rows[1][orderIdx], 'Segundo pago');
  assert.equal(movSheet.rows[0][verIdx], 'Pendiente verificación');
  assert.equal(movSheet.rows[1][verIdx], 'Pendiente verificación');
  assert.equal(movSheet.rows[0][refIdx], 'REF-11111');
  assert.equal(movSheet.rows[1][refIdx], 'REF-22222');

  const balRefsIdx = balSheet.headers.indexOf('N.º Comprobante / Ref.');
  const balAccumIdx = balSheet.headers.indexOf('Total reportado acumulado (COP)');
  assert.equal(balSheet.rows[0][balAccumIdx], 270000);
  assert.ok(String(balSheet.rows[0][balRefsIdx]).includes('REF-11111'));
  assert.ok(String(balSheet.rows[0][balRefsIdx]).includes('REF-22222'));

  // 3. Overpayment on 2nd payment reports extra donation
  const overpaid = makeReservation({
    ...withSecondPending,
    paymentEntries: [
      { ...withSecondPending.paymentEntries![0], amountCOP: 200000, extraDonationCOP: 30000 },
      withSecondPending.paymentEntries![1],
    ],
  });
  const sOver = computeReservationPaymentSummary(overpaid);
  assert.equal(sOver.extraDonationCOP, 30000);
  assert.equal(sOver.remainingToPayCOP, 0);

  // 4. After admin verifies both entries, verifiedPaidAmountCOP becomes $270.000
  const allVerified = makeReservation({
    ...withSecondPending,
    status: 'Pagada',
    paymentStatus: 'Verificado',
    paymentEntries: withSecondPending.paymentEntries!.map((e) => ({
      ...e,
      verificationStatus: 'Verificado' as const,
    })),
  });
  const sVer = computeReservationPaymentSummary(allVerified);
  assert.equal(sVer.verifiedPaidAmountCOP, 270000);
  assert.equal(sVer.remainingBalanceCOP, 0);
  assert.equal(sVer.isFullyPaid, true);
  assert.equal(sVer.hasPendingClientPayment, false);
});
