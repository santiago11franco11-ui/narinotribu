import { calculateAgeFromBirthDate, extractReservationCodeFromInput } from './tribuLogic.ts';
import type { QrCheckInOutcome, Reservation, TravelerInfo } from '../types/tribu.ts';

export interface EvaluateQrCheckInParams {
  rawInput: string;
  reservations: ReadonlyArray<Reservation>;
  expectedExpeditionId?: string | null;
  staffEmail: string;
  staffName: string;
  nowISO?: string;
}

export interface EvaluateQrCheckInResult {
  ok: boolean;
  httpStatus: number;
  outcome: QrCheckInOutcome;
  alreadyUsed: boolean;
  code: string;
  message: string;
  reservation?: Reservation;
  checkInPatch?: {
    checkedIn: true;
    checkedInAt: string;
    checkedInByEmail: string;
    checkedInByName: string;
  };
}

export function formatCheckInTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return iso;
  }
}

/**
 * Pure single-use QR check-in evaluator used by the server endpoint and tests.
 * Enforces that a reservation QR code can ONLY be redeemed ONCE per trip.
 */
export function evaluateReservationQrCheckIn(
  params: EvaluateQrCheckInParams
): EvaluateQrCheckInResult {
  const code = extractReservationCodeFromInput(params.rawInput || '');
  if (!code) {
    return {
      ok: false,
      httpStatus: 400,
      outcome: 'invalid_code',
      alreadyUsed: false,
      code: '',
      message: 'El código QR escaneado no es válido o está vacío.',
    };
  }

  const found = params.reservations.find((r) => r.code.trim().toUpperCase() === code);
  if (!found) {
    return {
      ok: false,
      httpStatus: 404,
      outcome: 'not_found',
      alreadyUsed: false,
      code,
      message: `No encontramos ninguna reserva registrada con el código ${code}.`,
    };
  }

  const expectedId = String(params.expectedExpeditionId || '').trim();
  if (expectedId && expectedId !== 'all' && found.expeditionId !== expectedId) {
    return {
      ok: false,
      httpStatus: 409,
      outcome: 'wrong_event',
      alreadyUsed: Boolean(found.checkedIn),
      code: found.code,
      reservation: found,
      message: `Este código pertenece a "${found.expeditionTitle}" (${found.dateLabel}), no al viaje seleccionado en el escáner.`,
    };
  }

  if (found.status === 'Cancelada') {
    return {
      ok: false,
      httpStatus: 409,
      outcome: 'cancelled',
      alreadyUsed: false,
      code: found.code,
      reservation: found,
      message: `La reserva ${found.code} (${found.fullName}) está cancelada y no puede ingresar al viaje.`,
    };
  }

  if (found.checkedIn) {
    const timeLabel = formatCheckInTimestamp(found.checkedInAt);
    const byLabel = found.checkedInByName
      ? ` por ${found.checkedInByName}`
      : found.checkedInByEmail
      ? ` por ${found.checkedInByEmail}`
      : '';
    const detail = timeLabel ? ` (escaneado el ${timeLabel}${byLabel})` : byLabel ? ` (escaneado${byLabel})` : '';
    return {
      ok: false,
      httpStatus: 409,
      outcome: 'already_used',
      alreadyUsed: true,
      code: found.code,
      reservation: found,
      message: `Este código QR ya fue usado para este viaje. ${found.fullName} ya confirmó asistencia y tiene puesto asignado${detail}.`,
    };
  }

  const nowISO = params.nowISO || new Date().toISOString();
  const cleanStaffName = (params.staffName || params.staffEmail || 'Líder de Expedición autorizado').trim();
  const cleanStaffEmail = (params.staffEmail || 'staff').trim().toLowerCase();
  const spotsLabel = found.spots === 1 ? '1 puesto asignado' : `${found.spots} puestos asignados`;

  return {
    ok: true,
    httpStatus: 200,
    outcome: 'checked_in',
    alreadyUsed: false,
    code: found.code,
    reservation: {
      ...found,
      checkedIn: true,
      checkedInAt: nowISO,
      checkedInByEmail: cleanStaffEmail,
      checkedInByName: cleanStaffName,
    },
    checkInPatch: {
      checkedIn: true,
      checkedInAt: nowISO,
      checkedInByEmail: cleanStaffEmail,
      checkedInByName: cleanStaffName,
    },
    message: `Asistencia confirmada: ${found.fullName} (${spotsLabel}) · ${found.expeditionTitle}.`,
  };
}

export interface EventAttendanceStats {
  totalActiveReservations: number;
  checkedInReservations: number;
  pendingReservations: number;
  totalActiveSpots: number;
  checkedInSpots: number;
  pendingSpots: number;
  percentCheckedIn: number;
}

export function computeEventAttendanceStats(
  reservations: ReadonlyArray<Reservation>,
  expeditionId?: string | null
): EventAttendanceStats {
  const filterId = String(expeditionId || '').trim();
  const scoped = reservations.filter((r) => {
    if (r.status === 'Cancelada') return false;
    if (filterId && filterId !== 'all') {
      return r.expeditionId === filterId;
    }
    return true;
  });

  let checkedInReservations = 0;
  let totalActiveSpots = 0;
  let checkedInSpots = 0;

  for (const r of scoped) {
    const spots = Math.max(1, Number(r.spots) || 1);
    totalActiveSpots += spots;
    if (r.checkedIn) {
      checkedInReservations += 1;
      checkedInSpots += spots;
    }
  }

  const totalActiveReservations = scoped.length;
  const pendingReservations = Math.max(0, totalActiveReservations - checkedInReservations);
  const pendingSpots = Math.max(0, totalActiveSpots - checkedInSpots);
  const percentCheckedIn =
    totalActiveSpots > 0 ? Math.round((checkedInSpots / totalActiveSpots) * 100) : 0;

  return {
    totalActiveReservations,
    checkedInReservations,
    pendingReservations,
    totalActiveSpots,
    checkedInSpots,
    pendingSpots,
    percentCheckedIn,
  };
}

export interface FormattedTravelerIdentity {
  fullName: string;
  documentTypeLabel: string;
  documentId: string;
  documentDisplay: string;
  age: number | null;
  ageDisplay: string;
  summaryLine: string;
}

export interface ReservationIdentitySummary {
  primary: FormattedTravelerIdentity;
  companions: FormattedTravelerIdentity[];
}

function formatSingleTravelerIdentity(
  fullName: string,
  documentType: string | undefined,
  documentId: string | undefined,
  birthDate: string | undefined,
  rawAge: number | undefined,
  referenceISO?: string
): FormattedTravelerIdentity {
  const cleanType = String(documentType || '').trim();
  const cleanDoc = String(documentId || '').trim();
  const documentTypeLabel = cleanType || 'Doc.';
  const documentDisplay = cleanDoc ? `${documentTypeLabel}: ${cleanDoc}` : 'Doc.: No registrado';

  const derivedAge = birthDate ? calculateAgeFromBirthDate(birthDate, referenceISO) : null;
  const fallbackAge =
    typeof rawAge === 'number' && Number.isFinite(rawAge) && rawAge >= 0 && rawAge <= 120
      ? Math.floor(rawAge)
      : null;
  const age = derivedAge ?? fallbackAge;
  const ageDisplay = age !== null ? `${age} años` : 'No registrada';

  const parts = [fullName.trim(), documentDisplay, `Edad: ${ageDisplay}`].filter(Boolean);
  return {
    fullName: fullName.trim(),
    documentTypeLabel,
    documentId: cleanDoc,
    documentDisplay,
    age,
    ageDisplay,
    summaryLine: parts.join(' · '),
  };
}

export function getReservationTravelerIdentity(
  reservation: Reservation,
  referenceISO?: string
): ReservationIdentitySummary {
  const list: ReadonlyArray<TravelerInfo> = Array.isArray(reservation.travelers)
    ? reservation.travelers
    : [];
  const first = list[0];

  const primary = formatSingleTravelerIdentity(
    first?.fullName || reservation.fullName || '',
    first?.documentType,
    first?.documentId || reservation.documentId,
    first?.birthDate,
    first?.age,
    referenceISO
  );

  const companions = list.slice(1).map((t) =>
    formatSingleTravelerIdentity(
      t.fullName || 'Acompañante',
      t.documentType,
      t.documentId,
      t.birthDate,
      t.age,
      referenceISO
    )
  );

  return { primary, companions };
}

