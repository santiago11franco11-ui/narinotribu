import test from 'node:test';
import assert from 'node:assert/strict';
import type { Reservation } from '../types/tribu';
import {
  buildPaymentVerifiedEmail,
  buildReservationReceivedEmail,
  escapeEmailHtml,
  PAYMENT_TRANSFER_ACCOUNT,
} from './reservationEmails';

const SAMPLE_RESERVATION: Reservation = {
  id: 'res-test-1',
  code: 'NT-2026-AB12CD',
  expeditionId: 'exp-cocha-corota',
  expeditionTitle: 'Travesía Laguna de La Cocha',
  departureDateISO: '2026-12-19',
  dateLabel: '19 Dic 2026',
  meetingPoint: 'Muelle El Puerto, El Encano · 06:00',
  userId: 'user-1',
  fullName: 'Laura <script>alert(1)</script> Gómez',
  email: 'laura@ejemplo.co',
  documentId: '1085123456',
  emergencyPhone: '3101234567',
  spots: 2,
  totalCOP: 330000,
  createdAt: '2026-12-10T15:00:00.000Z',
  status: 'Pendiente de pago',
  paymentStatus: 'Pendiente',
  paymentReceiptUrl: '/uploads/comprobante-test.png',
  paymentReceiptKind: 'image',
  paymentReceiptName: 'comprobante-nequi.png',
};

test('PAYMENT_TRANSFER_ACCOUNT exposes the official transfer details and mandatory notice', () => {
  assert.equal(PAYMENT_TRANSFER_ACCOUNT.phone, '3162270717');
  assert.equal(PAYMENT_TRANSFER_ACCOUNT.holder, 'Luis Guerrero');
  assert.match(PAYMENT_TRANSFER_ACCOUNT.summaryText, /3162270717/);
  assert.match(PAYMENT_TRANSFER_ACCOUNT.summaryText, /Nequi/i);
  assert.match(PAYMENT_TRANSFER_ACCOUNT.summaryText, /Daviplata/i);
  assert.match(PAYMENT_TRANSFER_ACCOUNT.summaryText, /Llave/i);
  assert.match(PAYMENT_TRANSFER_ACCOUNT.summaryText, /Luis Guerrero/);
  assert.match(PAYMENT_TRANSFER_ACCOUNT.mandatoryReceiptText, /Sube obligatoriamente tu comprobante de pago/i);
});

test('escapeEmailHtml neutralizes HTML injection characters', () => {
  assert.equal(
    escapeEmailHtml('<img src=x onerror="alert(\'xss\')">&'),
    '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;'
  );
});

test('buildReservationReceivedEmail builds escaped HTML and plain text with reservation and receipt summary', () => {
  const mail = buildReservationReceivedEmail({
    reservation: SAMPLE_RESERVATION,
    brandName: 'Nariño Tribu',
    hasAttachedReceipt: true,
  });

  assert.match(mail.subject, /NT-2026-AB12CD/);
  assert.match(mail.subject, /Travesía Laguna de La Cocha/);
  assert.ok(!mail.html.includes('<script>alert(1)</script>'));
  assert.ok(mail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.match(mail.html, /Comprobante de Reserva/i);
  assert.match(mail.html, /comprobante-nequi\.png/);
  assert.match(mail.html, /330\.000/);
  assert.match(mail.text, /NT-2026-AB12CD/);
  assert.match(mail.text, /adjunto en este correo/i);
});

test('buildPaymentVerifiedEmail delivers the verified welcome message and confirmed QR pass summary', () => {
  const paid: Reservation = {
    ...SAMPLE_RESERVATION,
    fullName: 'Carlos Martínez',
    status: 'Pagada',
    paymentStatus: 'Verificado',
  };
  const mail = buildPaymentVerifiedEmail({
    reservation: paid,
    brandName: 'Nariño Tribu',
  });

  assert.match(mail.subject, /Tu pago fue verificado/i);
  assert.match(mail.html, /Tu pago fue verificado/i);
  assert.match(mail.html, /Ya te encuentras dentro/i);
  assert.match(mail.html, /próximo destino con la Tribu/i);
  assert.match(mail.html, /NT-2026-AB12CD/);
  assert.match(mail.html, /Verificado/i);
  assert.match(mail.text, /Tu pago fue verificado/i);
  assert.match(mail.text, /próximo destino con la Tribu/i);
});
