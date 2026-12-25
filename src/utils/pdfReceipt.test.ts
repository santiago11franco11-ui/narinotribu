import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOrderPdfDocument, buildReservationPdfDocument } from './pdfReceipt';
import type { Order, Reservation, SiteConfig } from '../types/tribu';
import { SEED_SITE_CONFIG } from '../data/seedData';

test('buildReservationPdfDocument generates a valid DIAN electronic invoice PDF with embedded QR and RUT details', async () => {
  const customSiteConfig: Partial<SiteConfig> = {
    ...SEED_SITE_CONFIG,
    about: {
      ...SEED_SITE_CONFIG.about,
      rntNumber: '299665',
    },
    electronicBilling: {
      ...SEED_SITE_CONFIG.electronicBilling!,
      dianResolutionNumber: '1876400777888',
      dianResolutionDate: '2026-09-01',
    },
  };

  const sampleReservation: Reservation = {
    id: 'res-pdf-1',
    userId: 'usr-pdf-1',
    code: 'NT-2026-COCHA1',
    expeditionId: 'exp-cocha',
    expeditionTitle: 'Travesía Laguna de La Cocha e Isla La Corota',
    departureDateISO: '2026-12-19',
    dateLabel: '19 Dic 2026',
    meetingPoint: 'Muelle El Puerto, El Encano · 06:00',
    fullName: 'Camila Verificación',
    email: 'camila@example.com',
    documentId: '1085123456',
    emergencyPhone: '3150000000',
    spots: 2,
    travelers: [
      {
        fullName: 'Camila Verificación',
        documentId: '1085123456',
        age: 29,
        gender: 'Femenino',
        email: 'camila@example.com',
        nationality: 'Colombiana',
        isMinor: false,
      },
      {
        fullName: 'Sofía Verificación',
        documentId: '1085999888',
        age: 12,
        gender: 'Femenino',
        email: 'sofia@example.com',
        nationality: 'Colombiana',
        isMinor: true,
      },
    ],
    minorDiscountPercent: 20,
    minorDiscountAmountCOP: 33000,
    subtotalCOP: 330000,
    totalCOP: 297000,
    status: 'Pagada',
    paymentStatus: 'Verificado',
    invoiceSequence: 1,
    paymentReceiptName: 'comprobante-nequi.png',
    createdAt: '2026-12-08T17:30:00.000Z',
  };

  const { doc, filename, qrValue, invoice } = await buildReservationPdfDocument(
    sampleReservation,
    {
      origin: 'https://tribu.example.co',
      siteConfig: customSiteConfig,
    }
  );

  assert.equal(filename, 'Comprobante-NT-2026-COCHA1.pdf');
  assert.equal(qrValue, 'https://tribu.example.co/expediciones?qr=NT-2026-COCHA1');
  assert.equal(invoice.emitterNitWithDv, '1085271483-6');
  assert.equal(invoice.emitter.legalName, 'NARIÑO TRIBU');
  assert.equal(invoice.emitter.address, 'Cr28a Calle 17 - 22 Oficina 101');
  assert.equal(invoice.cufe.length, 96);

  const rawBytes = new Uint8Array(doc.output('arraybuffer'));
  const header = Buffer.from(rawBytes.slice(0, 8)).toString('ascii');
  assert.match(header, /^%PDF-1\./);
  assert.ok(rawBytes.byteLength > 2000, 'Expected non-trivial PDF with embedded QR images');

  const rawText = Buffer.from(rawBytes).toString('latin1');
  assert.ok(rawText.includes('/Subtype /Image'), 'Expected embedded QR image object inside PDF');
  assert.ok(rawText.includes('1085271483-6'), 'Expected RUT NIT inside PDF');
  assert.ok(rawText.includes('Cr28a Calle 17 - 22 Oficina 101'), 'Expected new address inside PDF');
  assert.ok(!rawText.includes('NAYIBE'), 'Must not contain Nayibe name');
  assert.ok(!rawText.includes('MARIDIAZ'), 'Must not contain old Maridiaz address');
  assert.ok(!rawText.includes('Persona natural'), 'Must not contain Persona natural');
  assert.ok(!rawText.includes('IVA 0%'), 'Must not contain IVA 0% column');
  assert.ok(!rawText.includes('No responsable de IVA'), 'Must not contain IVA note');
  assert.ok(!rawText.includes('1876400777888'), 'Must not contain removed DIAN resolution number inside PDF');
  assert.ok(!rawText.includes('Numeración electrónica Prefijo'), 'Must not contain electronic numbering prefix bar inside PDF');
  assert.ok(rawText.includes('PAGO VALIDADO'), 'Expected PAGO VALIDADO inside QR card of PDF');
  assert.ok(rawText.includes('0001'), 'Expected sequential invoice number 0001 inside PDF header');
  assert.ok(rawText.includes('FACTURA'), 'Expected NÚMERO DE FACTURA label inside PDF header');
  assert.ok(!rawText.includes('FACTURA ELECTR'), 'Must not contain Factura Electrónica');
  assert.ok(!rawText.includes('VIAJEROS INSCRITOS'), 'Must not contain VIAJEROS INSCRITOS table');
  assert.ok(!rawText.includes('CUFE (SHA-384)'), 'Must not contain CUFE validation box');
  assert.ok(!rawText.includes(invoice.cufe.slice(0, 24)), 'Must not contain CUFE hash in customer PDF');
});

test('buildOrderPdfDocument generates a valid DIAN electronic invoice PDF for store orders', async () => {
  const sampleOrder: Order = {
    id: 'ord-pdf-1',
    userId: 'usr-pdf-1',
    orderNumber: 'ORD-2026-042',
    customerName: 'Santiago Franco',
    email: 'santiago@example.com',
    phone: '3151234567',
    city: 'Pasto, Nariño',
    address: 'Calle 18 #25-10',
    paymentMethod: 'Transferencia bancaria',
    items: [
      {
        productId: 'prod-1',
        name: 'Ruana Andina Tejida',
        variant: 'Talla M · Carbón',
        quantity: 1,
        priceCOP: 185000,
      },
    ],
    subtotalCOP: 185000,
    shippingCOP: 0,
    totalCOP: 185000,
    status: 'Pagado',
    paymentStatus: 'Verificado',
    invoiceSequence: 2,
    createdAt: '2026-12-08T17:35:00.000Z',
  };

  const { doc, filename, invoice } = await buildOrderPdfDocument(sampleOrder, {
    siteConfig: SEED_SITE_CONFIG,
  });
  assert.equal(filename, 'Comprobante-Pedido-ORD-2026-042.pdf');
  assert.equal(invoice.cufe.length, 96);

  const rawBytes = new Uint8Array(doc.output('arraybuffer'));
  const header = Buffer.from(rawBytes.slice(0, 8)).toString('ascii');
  assert.match(header, /^%PDF-1\./);
  assert.ok(rawBytes.byteLength > 2000);
  const rawText = Buffer.from(rawBytes).toString('latin1');
  assert.ok(rawText.includes('1085271483-6'));
  assert.ok(rawText.includes('Cr28a Calle 17 - 22 Oficina 101'));
  assert.ok(rawText.includes('0002'));
  assert.ok(!rawText.includes('IVA 0%'));
  assert.ok(!rawText.includes('NAYIBE'));
});
