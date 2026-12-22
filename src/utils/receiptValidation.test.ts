import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXPECTED_PAYMENT_PHONE,
  evaluateReceiptPaymentRule,
  getPaymentPolicyForTotal,
  matchesDestinationPhone,
  parseColombianPesoAmount,
} from './receiptValidation.ts';

test('parseColombianPesoAmount handles real Colombian bank receipt formats', () => {
  assert.equal(parseColombianPesoAmount('$ 70.000'), 70000);
  assert.equal(parseColombianPesoAmount('$ 780.000,00'), 780000);
  assert.equal(parseColombianPesoAmount('$140.000,00'), 140000);
  assert.equal(parseColombianPesoAmount('$ 100.000,00'), 100000);
  assert.equal(parseColombianPesoAmount('$140.000'), 140000);
  assert.equal(parseColombianPesoAmount(75000), 75000);
  assert.equal(parseColombianPesoAmount('sin valor'), 0);
});

test('matchesDestinationPhone validates official number 3162270717 across formats', () => {
  assert.equal(matchesDestinationPhone('3162270717'), true);
  assert.equal(matchesDestinationPhone('316 227 0717'), true);
  assert.equal(matchesDestinationPhone('316-227-0717'), true);
  assert.equal(matchesDestinationPhone('+57 316 227 0717'), true);
  assert.equal(matchesDestinationPhone('573162270717'), true);
  assert.equal(matchesDestinationPhone('3109998877'), false);
  assert.equal(matchesDestinationPhone(''), false);
});

test('rejects non-receipt images, missing amount, and wrong destination phone', () => {
  const nonReceipt = evaluateReceiptPaymentRule({
    isPaymentReceipt: false,
    amountRaw: null,
    destinationPhone: null,
    totalCOP: 140000,
    selectedChannel: 'nequi',
  });
  assert.equal(nonReceipt.ok, false);
  assert.equal(nonReceipt.classification, 'invalid');
  assert.ok(nonReceipt.reasons.length >= 1);

  const missingAmount = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '',
    destinationPhone: EXPECTED_PAYMENT_PHONE,
    totalCOP: 140000,
    selectedChannel: 'nequi',
  });
  assert.equal(missingAmount.ok, false);
  assert.ok(missingAmount.reasons.some((r) => r.includes('valor válido')));

  const wrongPhone = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$ 140.000',
    destinationPhone: '3001234567',
    totalCOP: 140000,
    selectedChannel: 'daviplata',
  });
  assert.equal(wrongPhone.ok, false);
  assert.equal(wrongPhone.destinationMatches, false);
  assert.ok(wrongPhone.reasons.some((r) => r.includes('3162270717')));
});

test('disallows abonos for events under $100.000 COP and accepts full payment', () => {
  const policy = getPaymentPolicyForTotal(80000);
  assert.equal(policy.abonoAllowed, false);
  assert.equal(policy.maxAbonoCOP, 0);

  const partial = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$ 40.000',
    destinationPhone: '316 227 0717',
    totalCOP: 80000,
    selectedChannel: 'nequi',
  });
  assert.equal(partial.ok, false);
  assert.equal(partial.classification, 'invalid');
  assert.ok(partial.reasons.some((r) => r.includes('menor a')));

  const full = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$ 80.000',
    destinationPhone: '3162270717',
    totalCOP: 80000,
    selectedChannel: 'nequi',
  });
  assert.equal(full.ok, true);
  assert.equal(full.classification, 'pago_completo');
  assert.equal(full.remainingBalanceCOP, 0);
});

test('for events >= $100.000 COP accepts full payment or any partial payment reporting the exact faltante', () => {
  // Bancolombia $70.000 on $140.000 event (50%)
  const exactHalf = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$ 70.000',
    destinationPhone: '3162270717',
    detectedPlatform: 'Nequi',
    referenceNumber: '151522281',
    recipientName: 'Luis Carlos Guerrero Riascos',
    totalCOP: 140000,
    selectedChannel: 'nequi',
  });
  assert.equal(exactHalf.ok, true);
  assert.equal(exactHalf.classification, 'abono');
  assert.equal(exactHalf.amountCOP, 70000);
  assert.equal(exactHalf.remainingBalanceCOP, 70000);

  // $140.000 on $150.000 event -> ACCEPTED with faltante of $10.000!
  const partialClose = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$ 140.000,00',
    destinationPhone: '3162270717',
    detectedPlatform: 'Llave',
    totalCOP: 150000,
    selectedChannel: 'llave',
  });
  assert.equal(partialClose.ok, true);
  assert.equal(partialClose.classification, 'abono');
  assert.equal(partialClose.remainingBalanceCOP, 10000);
  assert.equal(partialClose.reasons.length, 0);

  // Full payment (Nu Bre-B $140.000,00 on $140.000)
  const fullBreB = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$140.000,00',
    destinationPhone: '3162270717',
    detectedPlatform: 'Bre-B',
    totalCOP: 140000,
    selectedChannel: 'llave',
  });
  assert.equal(fullBreB.ok, true);
  assert.equal(fullBreB.classification, 'pago_completo');
  assert.equal(fullBreB.detectedChannel, 'llave');
  assert.equal(fullBreB.channelWarning, undefined);

  // Channel mismatch warning is non-blocking when transfer went to 3162270717
  const mismatch = evaluateReceiptPaymentRule({
    isPaymentReceipt: true,
    amountRaw: '$140.000',
    destinationPhone: '316 227 0717',
    detectedPlatform: 'Daviplata',
    totalCOP: 140000,
    selectedChannel: 'nequi',
  });
  assert.equal(mismatch.ok, true);
  assert.ok(mismatch.channelWarning?.includes('Daviplata'));
});

test('formatDonationReceiptMessage formats the detected donation value clearly', async () => {
  const { formatDonationReceiptMessage } = await import('./receiptValidation.ts');
  const msg = formatDonationReceiptMessage(50000);
  assert.equal(
    msg,
    'Tu donación fue de $ 50.000. Gracias por el aporte que acabas de enviar, es un gran impulso para toda nuestra comunidad.'
  );
});

test('normalizeReceiptReference strips labels and punctuation while rejecting placeholders', async () => {
  const { normalizeReceiptReference } = await import('./receiptValidation.ts');
  assert.equal(normalizeReceiptReference('Comprobante No. M-151 522 281'), 'M151522281');
  assert.equal(normalizeReceiptReference('Referencia interna: 00098765'), '00098765');
  assert.equal(normalizeReceiptReference('Número de aprobación #AB-4412'), 'AB4412');
  assert.equal(normalizeReceiptReference('CUS 123456789'), '123456789');
  assert.equal(normalizeReceiptReference('N/A'), '');
  assert.equal(normalizeReceiptReference('00000'), '');
  assert.equal(normalizeReceiptReference('sin referencia'), '');
});

test('findDuplicateReceiptReference prevents reuse across reservas, guías, donaciones y tienda', async () => {
  const {
    findDuplicateReceiptReference,
    formatDuplicateReceiptMessage,
    matchesInvoiceOrRecordSearch,
  } = await import('./receiptValidation.ts');

  const reservations = [
    {
      id: 'res-1',
      code: 'NT-2026-AAA111',
      status: 'Pagada',
      invoiceNumber: 'FACT-NT-2026-AAA111',
      receiptReference: 'M-151 522 281',
    },
    {
      id: 'res-cancelled',
      code: 'NT-2026-CCC333',
      status: 'Cancelada',
      receiptReference: 'CANCEL9999',
    },
  ];
  const orders = [
    {
      id: 'ord-1',
      orderNumber: 'PED-1041',
      status: 'Pagado',
      invoiceNumber: 'FACT-PED-1041',
      paymentReference: 'Ref. SHOP884422',
    },
  ];
  const inquiries = [
    {
      id: 'inq-1',
      source: 'territorio' as const,
      donationPaymentStatus: 'Pendiente',
      receiptReferences: ['DON778899'],
    },
    {
      id: 'inq-rej',
      source: 'territorio' as const,
      donationPaymentStatus: 'Rechazado',
      receiptReferences: ['REJ112233'],
    },
  ];

  const dupFromRes = findDuplicateReceiptReference({
    referenceNumber: 'Comprobante No. M151522281',
    reservations,
    orders,
    inquiries,
  });
  assert.ok(dupFromRes);
  assert.equal(dupFromRes.source, 'reserva');
  assert.equal(dupFromRes.code, 'NT-2026-AAA111');
  const dupMsg = formatDuplicateReceiptMessage(dupFromRes);
  assert.equal(
    dupMsg,
    'Este comprobante ya fue registrado en una reserva. No se permite usar el mismo recibo más de una vez.'
  );
  assert.doesNotMatch(dupMsg, /NT-2026-AAA111|151522281|FACT-/);

  const dupFromOrder = findDuplicateReceiptReference({
    referenceNumber: 'SHOP-884422',
    reservations,
    orders,
    inquiries,
  });
  assert.ok(dupFromOrder);
  assert.equal(dupFromOrder.source, 'tienda');

  const dupFromDonation = findDuplicateReceiptReference({
    referenceNumber: 'don 778899',
    reservations,
    orders,
    inquiries,
  });
  assert.ok(dupFromDonation);
  assert.equal(dupFromDonation.source, 'donacion');

  // Cancelled reservation & rejected donation should not block reuse
  assert.equal(
    findDuplicateReceiptReference({ referenceNumber: 'CANCEL9999', reservations, orders, inquiries }),
    null
  );
  assert.equal(
    findDuplicateReceiptReference({ referenceNumber: 'REJ112233', reservations, orders, inquiries }),
    null
  );

  // Search helper matches normalized invoice numbers, codes, and references
  assert.equal(matchesInvoiceOrRecordSearch('0001', ['NT-2026-AAA111', '0001', 'M151522281']), true);
  assert.equal(
    matchesInvoiceOrRecordSearch('151 522 281', ['NT-2026-AAA111', 'FACT-0001', 'M-151522281']),
    true
  );
  assert.equal(matchesInvoiceOrRecordSearch('99999', ['NT-2026-AAA111', 'FACT-0001']), false);
});

test('extra payment donation helper reports the exact surplus above expected total', async () => {
  const {
    formatExtraPaymentDonationMessage,
    formatReceiptValidationMessage,
    getReceiptOverpaidAmountCOP,
  } = await import('./receiptValidation.ts');

  assert.equal(getReceiptOverpaidAmountCOP({ amountCOP: 140000, expectedTotalCOP: 20000 }), 120000);
  assert.equal(getReceiptOverpaidAmountCOP({ amountCOP: 140000, expectedTotalCOP: 140000 }), 0);
  assert.equal(getReceiptOverpaidAmountCOP({ amountCOP: 80000, expectedTotalCOP: 140000 }), 0);
  assert.equal(
    formatExtraPaymentDonationMessage(120000),
    'Gracias por tu pago extra, estás donando $ 120.000.'
  );
  const msg = formatReceiptValidationMessage({
    classification: 'pago_completo',
    remainingBalanceCOP: 0,
    amountCOP: 140000,
    expectedTotalCOP: 20000,
  });
  assert.ok(msg.includes('Gracias por tu pago extra, estás donando $ 120.000.'));
  assert.ok(msg.includes('Tu pago está totalmente pagado.'));
});
