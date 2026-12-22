import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildOrderElectronicInvoice,
  buildReservationElectronicInvoice,
  computeInvoiceCufe,
  DEFAULT_ELECTRONIC_BILLING_CONFIG,
  numberToSpanishWordsCOP,
  resolveElectronicBillingConfig,
  sanitizeElectronicBillingPatch,
  sha384Hex,
} from './electronicInvoice.ts';
import type { Order, Reservation } from '../types/tribu.ts';

test('sha384Hex matches Node built-in FIPS 180-4 SHA-384 digest', () => {
  const vectors = [
    '',
    'abc',
    'FACT-NT-2026-884469|1085271483|160500.00|0.00',
    'Nariño Tribu · Factura Electrónica DIAN · CIIU 4799 · Responsabilidad 49',
  ];
  for (const input of vectors) {
    const expected = crypto.createHash('sha384').update(input, 'utf8').digest('hex');
    assert.equal(sha384Hex(input), expected);
    assert.equal(sha384Hex(input).length, 96);
  }
});

test('DEFAULT_ELECTRONIC_BILLING_CONFIG reflects updated emitter, address, and no IVA/Persona natural', () => {
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.legalName, 'NARIÑO TRIBU');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.nit, '1085271483');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.dv, '6');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.address, 'Cr28a Calle 17 - 22 Oficina 101');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.phone, '3178510777');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.email, 'santiago11franco11@gmail.com');
  assert.equal(DEFAULT_ELECTRONIC_BILLING_CONFIG.ciiuCode, '4799');
  assert.match(DEFAULT_ELECTRONIC_BILLING_CONFIG.taxResponsibilities, /05/);
  assert.doesNotMatch(DEFAULT_ELECTRONIC_BILLING_CONFIG.taxResponsibilities, /49|IVA/i);
  assert.doesNotMatch(DEFAULT_ELECTRONIC_BILLING_CONFIG.taxpayerType, /persona\s+natural/i);
  assert.doesNotMatch(DEFAULT_ELECTRONIC_BILLING_CONFIG.taxRegime, /iva/i);
});

test('numberToSpanishWordsCOP formats Colombian peso amounts cleanly in words', () => {
  assert.equal(numberToSpanishWordsCOP(0), 'CERO PESOS M/CTE');
  assert.equal(numberToSpanishWordsCOP(160500), 'CIENTO SESENTA MIL QUINIENTOS PESOS M/CTE');
  assert.equal(numberToSpanishWordsCOP(297000), 'DOSCIENTOS NOVENTA Y SIETE MIL PESOS M/CTE');
  assert.equal(numberToSpanishWordsCOP(1000000), 'UN MILLÓN DE PESOS M/CTE');
  assert.equal(numberToSpanishWordsCOP(2450000), 'DOS MILLONES CUATROCIENTOS CINCUENTA MIL PESOS M/CTE');
});

test('sanitizeElectronicBillingPatch preserves defaults, upgrades legacy Nayibe/IVA values, and normalizes custom DIAN resolution fields', () => {
  const updated = sanitizeElectronicBillingPatch(undefined, {
    invoicePrefix: 'fe ',
    dianResolutionNumber: '18764001234567',
    dianResolutionDate: '2026-09-01',
    dianResolutionValidMonths: 18,
    dianRangeFrom: '100',
    dianRangeTo: '10000',
  });
  assert.equal(updated.invoicePrefix, 'FE');
  assert.equal(updated.dianResolutionNumber, '18764001234567');
  assert.equal(updated.dianResolutionValidMonths, 18);
  assert.equal(updated.nit, '1085271483');
  assert.equal(updated.legalName, 'NARIÑO TRIBU');
  assert.equal(updated.address, 'Cr28a Calle 17 - 22 Oficina 101');

  const upgraded = resolveElectronicBillingConfig({
    brandName: 'Nariño Tribu',
    electronicBilling: {
      ...DEFAULT_ELECTRONIC_BILLING_CONFIG,
      legalName: 'GUERRERO RIASCOS NAYIBE IRENE',
      taxpayerType: '02 - Persona natural o sucesión ilíquida',
      taxRegime: 'No responsable de IVA',
      taxResponsibilities: '05 - Impto. renta · 49 - No responsable de IVA',
      address: 'CL 18 34 A 19 BRR MARIDIAZ',
      email: 'nayibe.guerrero24@gmail.com',
    },
  });
  assert.equal(upgraded.legalName, 'NARIÑO TRIBU');
  assert.equal(upgraded.address, 'Cr28a Calle 17 - 22 Oficina 101');
  assert.equal(upgraded.email, 'santiago11franco11@gmail.com');
  assert.doesNotMatch(upgraded.taxpayerType, /persona\s+natural/i);
  assert.doesNotMatch(upgraded.taxRegime, /iva/i);
  assert.doesNotMatch(upgraded.taxResponsibilities, /49|iva/i);

  const cleared = sanitizeElectronicBillingPatch(upgraded, {
    taxResponsibilities: '',
  });
  assert.equal(cleared.taxResponsibilities, '');

  const custom = sanitizeElectronicBillingPatch(cleared, {
    taxResponsibilities: 'Cualquier texto personalizado 49 - Régimen especial',
  });
  assert.equal(custom.taxResponsibilities, 'Cualquier texto personalizado 49 - Régimen especial');
});

test('buildReservationElectronicInvoice builds complete fiscal breakdown with CUFE and zero VAT notes', () => {
  const reservation: Reservation = {
    id: 'res-inv-1',
    code: 'NT-2026-884469',
    expeditionId: 'exp-cumbal',
    expeditionTitle: 'Volcán Cumbal',
    departureDateISO: '2027-01-10',
    dateLabel: '10 Ene 2027',
    meetingPoint: 'Plaza de Nariño, Pasto · 07:00 PM',
    userId: 'usr-1',
    fullName: 'Luis Guerrero',
    email: 'xplorasinfronteras@gmail.com',
    documentId: '1085306760',
    emergencyPhone: '3162270717',
    spots: 2,
    subtotalCOP: 330000,
    firstTripDiscountPercent: 10,
    firstTripDiscountAmountCOP: 16500,
    minorDiscountPercent: 20,
    minorDiscountAmountCOP: 33000,
    totalCOP: 280500,
    createdAt: '2026-12-16T21:21:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
    paidAmountCOP: 280500,
  };

  const resolvedConfig = resolveElectronicBillingConfig({
    brandName: 'Nariño Tribu',
    about: {
      title: 'Quiénes Somos',
      subtitle: 'Sub',
      description: 'Desc',
      rntNumber: '299665',
      rntStatusLabel: 'RNT',
      pastExcursions: [],
    },
    electronicBilling: {
      ...DEFAULT_ELECTRONIC_BILLING_CONFIG,
      dianResolutionNumber: '1876400999888',
      dianResolutionDate: '2026-09-01',
    },
  });

  const invoice = buildReservationElectronicInvoice(reservation, {
    siteConfig: {
      brandName: 'Nariño Tribu',
      about: {
        title: 'Quiénes Somos',
        subtitle: 'Sub',
        description: 'Desc',
        rntNumber: '299665',
        rntStatusLabel: 'RNT',
        pastExcursions: [],
      },
      electronicBilling: resolvedConfig,
    },
    portalQrUrl: 'https://tribu.co/expediciones?qr=NT-2026-884469',
  });

  assert.equal(invoice.documentTypeLabel, 'COMPROBANTE DE PAGO');
  assert.equal(invoice.invoiceStatusBadge, 'PAGO VALIDADO');
  assert.equal(invoice.invoiceNumber, 'FACT-NT-2026-884469');
  assert.equal(invoice.emitterNitWithDv, '1085271483-6');
  assert.equal(invoice.emitter.legalName, 'NARIÑO TRIBU');
  assert.equal(invoice.emitter.address, 'Cr28a Calle 17 - 22 Oficina 101');
  assert.equal(invoice.legalVatNote, '');
  assert.doesNotMatch(invoice.customer.taxRegime, /persona\s+natural/i);
  assert.equal(invoice.rntNumber, '299665');
  assert.equal(invoice.grossSubtotalCOP, 330000);
  assert.equal(invoice.totalDiscountCOP, 49500);
  assert.equal(invoice.totalCOP, 280500);
  assert.equal(invoice.paidAmountCOP, 280500);
  assert.equal(invoice.remainingBalanceCOP, 0);
  assert.equal(invoice.cufe.length, 96);
  assert.match(invoice.dianResolutionSummary, /1876400999888/);
  assert.match(invoice.dianQrValue, /NumFac: FACT-NT-2026-884469/);
  assert.match(invoice.dianQrValue, /NitFac: 1085271483/);
  assert.match(invoice.dianQrValue, /ValTotal: 280500\.00/);
  assert.match(invoice.totalInWords, /DOSCIENTOS OCHENTA MIL QUINIENTOS PESOS M\/CTE/);
});

test('buildOrderElectronicInvoice includes products, shipping line, CUFE, and customer location', () => {
  const order: Order = {
    id: 'ord-1',
    orderNumber: 'ORD-2026-099',
    userId: null,
    customerName: 'Sofía Delgado',
    email: 'sofia@example.com',
    phone: '3112223344',
    city: 'Pasto, Nariño',
    address: 'Calle 20 # 30-15',
    paymentMethod: 'Transferencia bancaria',
    items: [
      {
        productId: 'prod-ruana',
        name: 'Ruana Telar Andino',
        variant: 'Carbón/Ocre',
        quantity: 2,
        priceCOP: 120000,
      },
    ],
    subtotalCOP: 240000,
    shippingCOP: 15000,
    totalCOP: 255000,
    createdAt: '2026-12-10T14:00:00.000Z',
    status: 'Pagado',
    paymentStatus: 'Verificado',
  };

  const invoice = buildOrderElectronicInvoice(order);
  assert.equal(invoice.lines.length, 2);
  assert.equal(invoice.lines[1].code, 'ENVIO-NAC');
  assert.equal(invoice.totalCOP, 255000);
  assert.equal(invoice.ivaAmountCOP, 0);
  assert.equal(invoice.cufe.length, 96);
  assert.equal(
    computeInvoiceCufe({
      invoiceNumber: invoice.invoiceNumber,
      issueDateISO: invoice.issueDateISO,
      issueTimeStr: '09:00:00-05:00',
      netAmountCOP: 255000,
      totalCOP: 255000,
      emitterNit: '1085271483',
      customerDocumentId: '222222222222',
    }),
    invoice.cufe
  );
});
