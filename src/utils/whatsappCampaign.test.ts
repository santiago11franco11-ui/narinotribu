import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBroadcastPhoneListText,
  extractEventWhatsappRecipients,
  mergeSentWhatsappRecipients,
  partitionWhatsappRecipients,
} from './whatsappCampaign.ts';
import type { MemberUser, Reservation } from '../types/tribu.ts';

function makeReservation(overrides: Partial<Reservation>): Reservation {
  return {
    id: 'res-1',
    code: 'NT-2027-001',
    expeditionId: 'exp-galeras',
    expeditionTitle: 'Sendero de los Frailejones',
    dateLabel: '26 Dic 2026',
    meetingPoint: 'Parque Nariño',
    userId: null,
    fullName: 'Sofía Delgado',
    email: 'sofia@example.co',
    documentId: '1085111222',
    emergencyPhone: '3001112233',
    spots: 1,
    totalCOP: 200000,
    createdAt: '2026-12-01T10:00:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
    ...overrides,
  };
}

test('extractEventWhatsappRecipients deduplicates numbers, ignores cancelled bookings, and falls back to user phone', () => {
  const users: MemberUser[] = [
    {
      id: 'user-1',
      fullName: 'Sofía Delgado',
      email: 'sofia@example.co',
      city: 'Pasto',
      phone: '310 555 0001',
      joinedAt: '2026-11-01T00:00:00.000Z',
    },
  ];

  const reservations: Reservation[] = [
    makeReservation({
      id: 'res-1',
      code: 'NT-1',
      userId: 'user-1',
      bookingFor: 'self',
      travelers: [
        {
          fullName: 'Sofía Delgado',
          documentId: '1085111222',
          age: 28,
          gender: 'Femenino',
          phone: '',
          email: 'sofia@example.co',
          nationality: 'Colombiana',
        },
        {
          fullName: 'Mateo Delgado',
          documentId: '1085111999',
          age: 14,
          gender: 'Masculino',
          phone: '+57 310 555 0001',
          email: 'mateo@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
    makeReservation({
      id: 'res-2',
      code: 'NT-2',
      fullName: 'Carlos Cancelado',
      status: 'Cancelada',
      travelers: [
        {
          fullName: 'Carlos Cancelado',
          documentId: '1085222333',
          age: 31,
          gender: 'Masculino',
          phone: '3129998877',
          email: 'carlos@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
    makeReservation({
      id: 'res-3',
      code: 'NT-3',
      bookingFor: 'other',
      travelers: [
        {
          fullName: 'Laura Urbano',
          documentId: '1085333444',
          age: 25,
          gender: 'Femenino',
          phone: '3157778899',
          email: 'laura@example.co',
          nationality: 'Colombiana',
        },
        {
          fullName: 'Sin Celular',
          documentId: '1085444555',
          age: 26,
          gender: 'Femenino',
          phone: '',
          email: 'sincel@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
  ];

  const { recipients, missingPhoneTravelers } = extractEventWhatsappRecipients({
    reservations,
    users,
  });

  assert.equal(recipients.length, 2);
  assert.equal(recipients[0].phoneDigits, '573105550001');
  assert.equal(recipients[0].displayName, 'Sofía Delgado (+1 acompañante)');
  assert.equal(recipients[1].phoneDigits, '573157778899');
  assert.equal(recipients[1].displayName, 'Laura Urbano');
  assert.deepEqual(missingPhoneTravelers, ['Sin Celular']);

  const listText = buildBroadcastPhoneListText(recipients);
  assert.match(listText, /\+57 310 555 0001 — Sofía Delgado \(\+1 acompañante\)/);
  assert.match(listText, /\+57 315 777 8899 — Laura Urbano/);
});

test('partitionWhatsappRecipients never re-queues already sent numbers when new travelers register later', () => {
  const initialReservations: Reservation[] = [
    makeReservation({
      id: 'res-1',
      code: 'NT-1',
      travelers: [
        {
          fullName: 'Sofía Delgado',
          documentId: '1085111222',
          age: 28,
          gender: 'Femenino',
          phone: '3105550001',
          email: 'sofia@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
    makeReservation({
      id: 'res-2',
      code: 'NT-2',
      travelers: [
        {
          fullName: 'Laura Urbano',
          documentId: '1085333444',
          age: 25,
          gender: 'Femenino',
          phone: '3157778899',
          email: 'laura@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
  ];

  const initialExtracted = extractEventWhatsappRecipients({ reservations: initialReservations });
  const merge1 = mergeSentWhatsappRecipients({
    existingLogs: [],
    additions: initialExtracted.recipients,
    messageText: 'Nos vemos a las 5:30 a.m. en el punto de encuentro.',
    sentByEmail: 'admin@narinotribu.co',
    nowIso: '2026-12-16T12:00:00.000Z',
  });

  assert.equal(merge1.newlyRecordedCount, 2);
  assert.equal(merge1.skippedAlreadySentCount, 0);

  // Later, a 3rd traveler registers for the same event
  const laterReservations: Reservation[] = [
    ...initialReservations,
    makeReservation({
      id: 'res-3',
      code: 'NT-3',
      travelers: [
        {
          fullName: 'Andrés Vallejo',
          documentId: '1085666777',
          age: 34,
          gender: 'Masculino',
          phone: '3201112233',
          email: 'andres@example.co',
          nationality: 'Colombiana',
        },
      ],
    }),
  ];

  const laterExtracted = extractEventWhatsappRecipients({ reservations: laterReservations });
  const partitioned = partitionWhatsappRecipients(laterExtracted.recipients, merge1.sentRecipients);

  assert.equal(partitioned.sent.length, 2);
  assert.deepEqual(
    partitioned.pending.map((p) => p.phoneDigits),
    ['573201112233']
  );

  // Attempting to send again with already-sent + new traveler only records the new traveler
  const merge2 = mergeSentWhatsappRecipients({
    existingLogs: merge1.sentRecipients,
    additions: laterExtracted.recipients,
    messageText: 'Nos vemos a las 5:30 a.m. en el punto de encuentro.',
    sentByEmail: 'admin@narinotribu.co',
    nowIso: '2026-12-16T13:00:00.000Z',
  });

  assert.equal(merge2.newlyRecordedCount, 1);
  assert.equal(merge2.skippedAlreadySentCount, 2);
  assert.equal(merge2.sentRecipients.length, 3);
});
