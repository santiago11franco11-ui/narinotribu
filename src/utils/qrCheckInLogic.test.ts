import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEventAttendanceStats,
  evaluateReservationQrCheckIn,
  getReservationTravelerIdentity,
} from './qrCheckInLogic';
import type { Reservation } from '../types/tribu';

function makeReservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'res-1',
    code: 'NT-2026-COCHA1',
    expeditionId: 'exp-cocha',
    expeditionTitle: 'Travesía Laguna de La Cocha',
    dateLabel: '19 Dic 2026',
    meetingPoint: 'Muelle El Puerto',
    userId: 'usr-1',
    fullName: 'Caminante Invitado',
    email: 'demo@narinotribu.co',
    documentId: '1085001122',
    emergencyPhone: '3000000000',
    spots: 2,
    totalCOP: 330000,
    createdAt: '2026-12-01T10:00:00.000Z',
    status: 'Pagada',
    paymentStatus: 'Verificado',
    ...overrides,
  };
}

test('first-time QR scan confirms attendance and marks single-use check-in metadata', () => {
  const res = makeReservation();
  const result = evaluateReservationQrCheckIn({
    rawInput: 'https://narinotribu.co/expediciones?qr=NT-2026-COCHA1',
    reservations: [res],
    expectedExpeditionId: 'exp-cocha',
    staffEmail: 'mateo@narinotribu.co',
    staffName: 'Mateo Jojoa',
    nowISO: '2026-12-19T11:15:00.000Z',
  });

  assert.equal(result.ok, true);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.outcome, 'checked_in');
  assert.equal(result.alreadyUsed, false);
  assert.equal(result.checkInPatch?.checkedIn, true);
  assert.equal(result.checkInPatch?.checkedInAt, '2026-12-19T11:15:00.000Z');
  assert.equal(result.checkInPatch?.checkedInByName, 'Mateo Jojoa');
  assert.match(result.message, /Asistencia confirmada/i);
  assert.match(result.message, /2 puestos asignados/i);
});

test('second QR scan by another guide is rejected with already_used message', () => {
  const checkedInRes = makeReservation({
    checkedIn: true,
    checkedInAt: '2026-12-19T11:15:00.000Z',
    checkedInByEmail: 'mateo@narinotribu.co',
    checkedInByName: 'Mateo Jojoa',
  });

  const secondScan = evaluateReservationQrCheckIn({
    rawInput: 'NT-2026-COCHA1',
    reservations: [checkedInRes],
    expectedExpeditionId: 'exp-cocha',
    staffEmail: 'valeria@narinotribu.co',
    staffName: 'Valeria Coral',
    nowISO: '2026-12-19T11:20:00.000Z',
  });

  assert.equal(secondScan.ok, false);
  assert.equal(secondScan.httpStatus, 409);
  assert.equal(secondScan.outcome, 'already_used');
  assert.equal(secondScan.alreadyUsed, true);
  assert.equal(secondScan.checkInPatch, undefined);
  assert.match(secondScan.message, /ya fue usado/i);
  assert.match(secondScan.message, /Mateo Jojoa/i);
});

test('scanning QR code for a different trip returns wrong_event without modifying attendance', () => {
  const res = makeReservation({ expeditionId: 'exp-cocha' });
  const result = evaluateReservationQrCheckIn({
    rawInput: 'NT-2026-COCHA1',
    reservations: [res],
    expectedExpeditionId: 'exp-galeras',
    staffEmail: 'guia@narinotribu.co',
    staffName: 'Valeria Coral',
  });

  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.outcome, 'wrong_event');
  assert.equal(result.checkInPatch, undefined);
});

test('scanning cancelled reservation QR is rejected', () => {
  const cancelledRes = makeReservation({ status: 'Cancelada' });
  const result = evaluateReservationQrCheckIn({
    rawInput: 'NT-2026-COCHA1',
    reservations: [cancelledRes],
    staffEmail: 'guia@narinotribu.co',
    staffName: 'Valeria Coral',
  });

  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.outcome, 'cancelled');
  assert.match(result.message, /cancelada/i);
});

test('empty or unknown QR codes return invalid_code / not_found', () => {
  const emptyResult = evaluateReservationQrCheckIn({
    rawInput: '   ',
    reservations: [makeReservation()],
    staffEmail: 'guia@narinotribu.co',
    staffName: 'Guía',
  });
  assert.equal(emptyResult.outcome, 'invalid_code');
  assert.equal(emptyResult.httpStatus, 400);

  const missingResult = evaluateReservationQrCheckIn({
    rawInput: 'NT-9999-UNKNOWN',
    reservations: [makeReservation()],
    staffEmail: 'guia@narinotribu.co',
    staffName: 'Guía',
  });
  assert.equal(missingResult.outcome, 'not_found');
  assert.equal(missingResult.httpStatus, 404);
});

test('computeEventAttendanceStats counts active spots, checked-in spots, and excludes cancelled bookings', () => {
  const list: Reservation[] = [
    makeReservation({ id: 'r1', expeditionId: 'exp-cocha', spots: 2, checkedIn: true }),
    makeReservation({ id: 'r2', expeditionId: 'exp-cocha', spots: 3, checkedIn: false }),
    makeReservation({ id: 'r3', expeditionId: 'exp-cocha', spots: 4, status: 'Cancelada' }),
    makeReservation({ id: 'r4', expeditionId: 'exp-galeras', spots: 1, checkedIn: true }),
  ];

  const stats = computeEventAttendanceStats(list, 'exp-cocha');
  assert.equal(stats.totalActiveReservations, 2);
  assert.equal(stats.checkedInReservations, 1);
  assert.equal(stats.pendingReservations, 1);
  assert.equal(stats.totalActiveSpots, 5);
  assert.equal(stats.checkedInSpots, 2);
  assert.equal(stats.pendingSpots, 3);
  assert.equal(stats.percentCheckedIn, 40);
});

test('getReservationTravelerIdentity formats C.C., Pasaporte, and computed age from birthDate', () => {
  const res = makeReservation({
    fullName: 'Santiago Franco',
    documentId: '1053845263',
    travelers: [
      {
        fullName: 'Santiago Franco',
        documentType: 'C.C.',
        documentId: '1053845263',
        birthDate: '1995-09-30',
        age: 30,
        gender: 'Masculino',
        email: 'santiago@example.com',
        nationality: 'Colombia',
      },
      {
        fullName: 'Ana Pérez',
        documentType: 'Pasaporte',
        documentId: 'AB987654',
        birthDate: '2000-05-10',
        age: 25,
        gender: 'Femenino',
        email: 'ana@example.com',
        nationality: 'Colombia',
      },
    ],
  });

  const info = getReservationTravelerIdentity(res, '2026-12-21');
  assert.equal(info.primary.documentDisplay, 'C.C.: 1053845263');
  assert.equal(info.primary.age, 31);
  assert.equal(info.primary.ageDisplay, '31 años');
  assert.equal(info.companions.length, 1);
  assert.equal(info.companions[0].documentDisplay, 'Pasaporte: AB987654');
  assert.equal(info.companions[0].age, 26);
});

test('getReservationTravelerIdentity falls back cleanly when travelers array is absent', () => {
  const legacy = makeReservation({
    documentId: '900123456-7',
    travelers: undefined,
  });

  const info = getReservationTravelerIdentity(legacy, '2026-12-21');
  assert.equal(info.primary.documentDisplay, 'Doc.: 900123456-7');
  assert.equal(info.primary.age, null);
  assert.equal(info.primary.ageDisplay, 'No registrada');
  assert.equal(info.companions.length, 0);
});

