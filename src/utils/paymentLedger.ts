import type {
  Expedition,
  PaymentEntryKind,
  Reservation,
  ReservationPaymentEntry,
  TravelerInfo,
} from '../types/tribu.ts';
import {
  buildWhatsAppUrl,
  formatCOP,
  formatDateISOToSpanishLabel,
  formatDepartureDisplayDate,
  getDaysUntilDeparture,
  getTodayISO,
  sanitizeWhatsAppDigits,
} from './tribuLogic.ts';

export const ABONO_REMINDER_DAYS = 8;
export const ABONO_DEADLINE_DAYS = 5;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function subtractDaysFromISO(
  dateISO?: string | null,
  days: number = 0
): string | null {
  const clean = String(dateISO || '').trim();
  if (!ISO_DATE_RE.test(clean)) return null;
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  dt.setUTCDate(dt.getUTCDate() - Math.trunc(days));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatPaymentKindLabel(kind?: PaymentEntryKind | string | null): string {
  if (kind === 'abono') return 'Abono';
  if (kind === 'pago_completo') return 'Pago completo';
  if (kind === 'no_existe_cancelacion') return 'No existe el pago / Cancelación';
  return 'Pendiente';
}

export function formatPaymentOrderLabel(order?: number | null): string {
  const n = Math.floor(Number(order) || 0);
  if (n <= 1) return 'Primer pago';
  if (n === 2) return 'Segundo pago';
  if (n === 3) return 'Tercer pago';
  if (n === 4) return 'Cuarto pago';
  if (n === 5) return 'Quinto pago';
  if (n === 6) return 'Sexto pago';
  if (n === 7) return 'Séptimo pago';
  if (n === 8) return 'Octavo pago';
  if (n === 9) return 'Noveno pago';
  if (n === 10) return 'Décimo pago';
  return `Pago #${n}`;
}

export function formatPaymentOrderActionLabel(order?: number | null): string {
  const n = Math.floor(Number(order) || 0);
  if (n <= 1) return 'comprobante de pago';
  if (n === 2) return 'segundo pago';
  if (n === 3) return 'tercer pago';
  if (n === 4) return 'cuarto pago';
  if (n === 5) return 'quinto pago';
  return `pago #${n}`;
}

export function isPaymentEntryVerified(entry: ReservationPaymentEntry): boolean {
  if (entry.kind !== 'abono' && entry.kind !== 'pago_completo') return false;
  return entry.verificationStatus !== 'Pendiente' && entry.verificationStatus !== 'Rechazado';
}

export function isPaymentEntryPendingClient(entry: ReservationPaymentEntry): boolean {
  if (entry.kind !== 'abono' && entry.kind !== 'pago_completo') return false;
  return entry.verificationStatus === 'Pendiente';
}

export function buildInvoiceNumber(reservationCode: string): string {
  const clean = String(reservationCode || 'TRIBU')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '');
  return clean.startsWith('FACT-') ? clean : `FACT-${clean || 'TRIBU'}`;
}

export type AbonoUrgency = 'none' | 'scheduled' | 'due_8_days' | 'deadline_passed';

export type ReservationPaymentStage =
  | 'cancelado_sin_pago'
  | 'reembolsado'
  | 'cancelado'
  | 'pago_completo'
  | 'abono'
  | 'pendiente';

export interface ReservationPaymentSummary {
  totalCOP: number;
  paidAmountCOP: number;
  verifiedPaidAmountCOP: number;
  pendingReportedAmountCOP: number;
  totalAccumulatedCOP: number;
  remainingBalanceCOP: number;
  remainingToPayCOP: number;
  extraDonationCOP: number;
  hasAbono: boolean;
  isFullyPaid: boolean;
  isCancelled: boolean;
  isCancelledPaymentMissing: boolean;
  hasPendingClientPayment: boolean;
  pendingClientPaymentsCount: number;
  canUploadAdditionalPayment: boolean;
  nextPaymentOrder: number;
  paymentEntries: ReservationPaymentEntry[];
  lastPaymentKind?: PaymentEntryKind;
  paymentStage: ReservationPaymentStage;
  daysUntilEvent: number | null;
  deadlineDateISO: string | null;
  deadlineDateLabel: string;
  reminderDateISO: string | null;
  reminderDateLabel: string;
  reminderWindowActive: boolean;
  deadlinePassed: boolean;
  abonoUrgency: AbonoUrgency;
  invoiceNumber: string;
}

export function computeReservationPaymentSummary(
  reservation: Pick<
    Reservation,
    | 'code'
    | 'totalCOP'
    | 'status'
    | 'paymentStatus'
    | 'balanceDueCOP'
    | 'paidAmountCOP'
    | 'lastPaymentKind'
    | 'paymentEntries'
    | 'departureDateISO'
    | 'invoiceNumber'
    | 'receiptValidation'
    | 'paymentReceiptUrl'
    | 'paymentReceiptCloudUrl'
  >,
  todayISO: string = getTodayISO()
): ReservationPaymentSummary {
  const totalCOP = Math.max(0, Math.round(Number(reservation.totalCOP) || 0));
  const entries = Array.isArray(reservation.paymentEntries)
    ? reservation.paymentEntries
    : [];
  const isCancelled = reservation.status === 'Cancelada';
  const lastEntry = entries.length > 0 ? entries[0] : undefined;
  const lastPaymentKind = reservation.lastPaymentKind || lastEntry?.kind;

  let paidAmountCOP = 0;
  let pendingReportedAmountCOP = 0;
  let pendingClientPaymentsCount = 0;
  let validEntryCount = 0;

  if (entries.length > 0) {
    for (const entry of entries) {
      if (entry.kind !== 'abono' && entry.kind !== 'pago_completo') continue;
      if (entry.verificationStatus === 'Rechazado') continue;
      validEntryCount += 1;
      const amt = Math.max(0, Math.round(Number(entry.amountCOP) || 0));
      if (entry.verificationStatus === 'Pendiente') {
        pendingReportedAmountCOP += amt;
        pendingClientPaymentsCount += 1;
      } else {
        paidAmountCOP += amt;
      }
    }
    if (
      paidAmountCOP === 0 &&
      !isCancelled &&
      (reservation.status === 'Pagada' || reservation.paymentStatus === 'Verificado')
    ) {
      paidAmountCOP = Math.max(
        0,
        totalCOP - Math.max(0, Math.round(Number(reservation.balanceDueCOP) || 0))
      );
    }
  } else if (
    typeof reservation.paidAmountCOP === 'number' &&
    Number.isFinite(reservation.paidAmountCOP) &&
    reservation.paidAmountCOP > 0
  ) {
    paidAmountCOP = Math.round(reservation.paidAmountCOP);
    validEntryCount = 1;
  } else if (
    !isCancelled &&
    (reservation.status === 'Pagada' || reservation.paymentStatus === 'Verificado')
  ) {
    paidAmountCOP = Math.max(
      0,
      totalCOP - Math.max(0, Math.round(Number(reservation.balanceDueCOP) || 0))
    );
    if (paidAmountCOP > 0) validEntryCount = 1;
  }

  // Fallback for initial unrecorded client partial receipt (e.g. booking uploaded $100.000 of $270.000)
  if (
    !isCancelled &&
    paidAmountCOP === 0 &&
    pendingReportedAmountCOP === 0 &&
    reservation.receiptValidation?.ok &&
    Number(reservation.receiptValidation.amountCOP) > 0
  ) {
    pendingReportedAmountCOP = Math.round(Number(reservation.receiptValidation.amountCOP) || 0);
    if (validEntryCount === 0) validEntryCount = 1;
  }

  const totalAccumulatedCOP = paidAmountCOP + pendingReportedAmountCOP;
  const remainingBalanceCOP = isCancelled ? 0 : Math.max(0, totalCOP - paidAmountCOP);
  const remainingToPayCOP = isCancelled ? 0 : Math.max(0, totalCOP - totalAccumulatedCOP);
  const extraDonationCOP = isCancelled ? 0 : Math.max(0, totalAccumulatedCOP - totalCOP);
  const hasAbono =
    !isCancelled &&
    paidAmountCOP > 0 &&
    remainingBalanceCOP > 0;
  const isFullyPaid =
    !isCancelled &&
    (reservation.status === 'Pagada' ||
      (totalCOP > 0 ? remainingBalanceCOP === 0 && paidAmountCOP >= totalCOP : reservation.paymentStatus === 'Verificado'));
  const isCancelledPaymentMissing =
    isCancelled && lastPaymentKind === 'no_existe_cancelacion';
  const hasPendingClientPayment = !isCancelled && pendingClientPaymentsCount > 0;
  const maxEntryOrder = entries.reduce((max, entry) => {
    if (entry.kind === 'no_existe_cancelacion' || entry.verificationStatus === 'Rechazado') {
      return max;
    }
    const ord = Math.floor(Number(entry.paymentOrder) || 0);
    return ord > max ? ord : max;
  }, 0);
  const nextPaymentOrder = Math.max(maxEntryOrder, validEntryCount) + 1;
  const canUploadAdditionalPayment =
    !isCancelled &&
    totalCOP > 0 &&
    totalAccumulatedCOP > 0 &&
    remainingToPayCOP > 0;

  let paymentStage: ReservationPaymentStage = 'pendiente';
  if (isCancelled) {
    if (reservation.paymentStatus === 'Reembolsado') paymentStage = 'reembolsado';
    else if (isCancelledPaymentMissing) paymentStage = 'cancelado_sin_pago';
    else paymentStage = 'cancelado';
  } else if (isFullyPaid) {
    paymentStage = 'pago_completo';
  } else if (hasAbono) {
    paymentStage = 'abono';
  }

  const daysUntilEvent = getDaysUntilDeparture(reservation.departureDateISO, todayISO);
  const deadlineDateISO = subtractDaysFromISO(reservation.departureDateISO, ABONO_DEADLINE_DAYS);
  const reminderDateISO = subtractDaysFromISO(reservation.departureDateISO, ABONO_REMINDER_DAYS);
  const deadlineDateLabel = deadlineDateISO
    ? formatDateISOToSpanishLabel(deadlineDateISO)
    : '5 días antes del evento';
  const reminderDateLabel = reminderDateISO
    ? formatDateISOToSpanishLabel(reminderDateISO)
    : '8 días antes del evento';

  const deadlinePassed = Boolean(hasAbono && daysUntilEvent !== null && daysUntilEvent < ABONO_DEADLINE_DAYS);
  const reminderWindowActive = Boolean(
    hasAbono && daysUntilEvent !== null && daysUntilEvent <= ABONO_REMINDER_DAYS && daysUntilEvent >= 0
  );

  let abonoUrgency: AbonoUrgency = 'none';
  if (hasAbono) {
    if (deadlinePassed) abonoUrgency = 'deadline_passed';
    else if (daysUntilEvent !== null && daysUntilEvent <= ABONO_REMINDER_DAYS) {
      abonoUrgency = 'due_8_days';
    } else {
      abonoUrgency = 'scheduled';
    }
  }

  const invoiceNumber = reservation.invoiceNumber || buildInvoiceNumber(reservation.code);

  return {
    totalCOP,
    paidAmountCOP,
    verifiedPaidAmountCOP: paidAmountCOP,
    pendingReportedAmountCOP,
    totalAccumulatedCOP,
    remainingBalanceCOP,
    remainingToPayCOP,
    extraDonationCOP,
    hasAbono,
    isFullyPaid,
    isCancelled,
    isCancelledPaymentMissing,
    hasPendingClientPayment,
    pendingClientPaymentsCount,
    canUploadAdditionalPayment,
    nextPaymentOrder,
    paymentEntries: entries,
    lastPaymentKind,
    paymentStage,
    daysUntilEvent,
    deadlineDateISO,
    deadlineDateLabel,
    reminderDateISO,
    reminderDateLabel,
    reminderWindowActive,
    deadlinePassed,
    abonoUrgency,
    invoiceNumber,
  };
}

export function isReservationReceiptUnlocked(
  reservation: Pick<
    Reservation,
    | 'code'
    | 'totalCOP'
    | 'status'
    | 'paymentStatus'
    | 'balanceDueCOP'
    | 'paidAmountCOP'
    | 'lastPaymentKind'
    | 'paymentEntries'
    | 'departureDateISO'
    | 'invoiceNumber'
    | 'receiptValidation'
  >
): boolean {
  if (reservation.status === 'Cancelada') return false;
  if (reservation.paymentStatus === 'Verificado' || reservation.status === 'Pagada') {
    return true;
  }
  const summary = computeReservationPaymentSummary(reservation);
  if (summary.verifiedPaidAmountCOP > 0) return true;
  return summary.paymentEntries.some((entry) => isPaymentEntryVerified(entry));
}

export function validatePaymentEntryInput(input: {
  amountCOP: unknown;
  sentAt: unknown;
  kind: unknown;
  reference?: unknown;
  note?: unknown;
}): {
  ok: boolean;
  error?: string;
  amountCOP: number;
  sentAt: string;
  kind: PaymentEntryKind;
  reference?: string;
  note?: string;
} {
  const rawKind = String(input.kind || '').trim();
  if (
    rawKind !== 'abono' &&
    rawKind !== 'pago_completo' &&
    rawKind !== 'no_existe_cancelacion'
  ) {
    return {
      ok: false,
      error: 'Selecciona si el movimiento es Abono, Pago completo o No existe el pago / Cancelación.',
      amountCOP: 0,
      sentAt: '',
      kind: 'abono',
    };
  }
  const kind: PaymentEntryKind = rawKind;

  const rawSentAt = String(input.sentAt || '').trim();
  if (!rawSentAt) {
    return {
      ok: false,
      error: 'Indica cuándo envió el pago el cliente.',
      amountCOP: 0,
      sentAt: '',
      kind,
    };
  }
  const parsedDate = new Date(rawSentAt);
  if (Number.isNaN(parsedDate.getTime())) {
    return {
      ok: false,
      error: 'La fecha/hora en que el cliente envió el pago no es válida.',
      amountCOP: 0,
      sentAt: '',
      kind,
    };
  }
  const sentAt = parsedDate.toISOString();

  const numericStr = String(input.amountCOP ?? '')
    .trim()
    .replace(/[^\d.-]/g, '');
  const parsedAmount = numericStr === '' ? 0 : Math.round(Number(numericStr));
  if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 100_000_000) {
    return {
      ok: false,
      error: 'Ingresa un monto en pesos (COP) válido.',
      amountCOP: 0,
      sentAt,
      kind,
    };
  }

  if (kind !== 'no_existe_cancelacion' && parsedAmount <= 0) {
    return {
      ok: false,
      error: 'El monto registrado para un abono o pago completo debe ser mayor a $0 COP.',
      amountCOP: 0,
      sentAt,
      kind,
    };
  }

  const reference =
    typeof input.reference === 'string' && input.reference.trim()
      ? input.reference.trim().slice(0, 120)
      : undefined;
  const note =
    typeof input.note === 'string' && input.note.trim()
      ? input.note.trim().slice(0, 300)
      : undefined;

  return {
    ok: true,
    amountCOP: parsedAmount,
    sentAt,
    kind,
    reference,
    note,
  };
}

export interface TravelerNotificationContact {
  index: number;
  fullName: string;
  documentId: string;
  email: string;
  phone: string;
  phoneDigits: string;
  isMinor: boolean;
}

export function collectReservationNotificationRecipients(
  reservation: Pick<
    Reservation,
    'fullName' | 'email' | 'documentId' | 'emergencyPhone' | 'bookedByEmail' | 'travelers'
  >
): {
  allEmails: string[];
  travelerContacts: TravelerNotificationContact[];
} {
  const emailSet = new Set<string>();
  const addEmail = (raw?: string | null) => {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean && EMAIL_RE.test(clean)) {
      emailSet.add(clean);
    }
  };

  addEmail(reservation.email);
  addEmail(reservation.bookedByEmail);

  const travelers: TravelerInfo[] =
    Array.isArray(reservation.travelers) && reservation.travelers.length > 0
      ? reservation.travelers
      : [
          {
            fullName: reservation.fullName,
            documentId: reservation.documentId,
            age: 0,
            gender: 'Prefiero no decirlo',
            email: reservation.email,
            phone: reservation.emergencyPhone,
            emergencyPhone: reservation.emergencyPhone,
            nationality: 'Colombiana',
          },
        ];

  const travelerContacts: TravelerNotificationContact[] = travelers.map((t, index) => {
    addEmail(t.email);
    const rawPhone =
      String(t.phone || '').trim() ||
      (index === 0 ? String(reservation.emergencyPhone || '').trim() : '') ||
      String(t.emergencyPhone || '').trim();
    const phoneDigits = sanitizeWhatsAppDigits(rawPhone);
    return {
      index,
      fullName: t.fullName || reservation.fullName,
      documentId: t.documentId || reservation.documentId,
      email: String(t.email || '').trim(),
      phone: rawPhone,
      phoneDigits,
      isMinor: Boolean(t.isMinor || (typeof t.age === 'number' && t.age > 0 && t.age < 18)),
    };
  });

  return {
    allEmails: Array.from(emailSet),
    travelerContacts,
  };
}

export function buildFullEventWhatsappConfirmationText(
  reservation: Reservation,
  traveler: Pick<TravelerNotificationContact, 'fullName' | 'documentId' | 'index'>,
  expedition?: Expedition | null
): string {
  const dateText = formatDepartureDisplayDate(
    reservation.departureDateISO,
    reservation.dateLabel
  ).fullText;
  const greetingName = traveler.fullName || reservation.fullName;
  const isPrimary = traveler.index === 0;
  const totalLabel = formatCOP(reservation.totalCOP);
  const lines: string[] = [
    `¡Hola ${greetingName}! *Nariño Tribu* confirma tu inscripción al evento:`,
    '',
    `*${expedition?.title || reservation.expeditionTitle}*${
      expedition?.subtitle ? ` — ${expedition.subtitle}` : ''
    }`,
    `• Código de reserva: *${reservation.code}*`,
    `• Participante (${isPrimary ? 'Titular' : `Cupo #${traveler.index + 1}`}): ${greetingName} (${
      traveler.documentId || reservation.documentId
    })`,
    `• Fecha de salida: ${dateText}`,
    expedition ? `• Ecosistema / Municipio: ${expedition.ecosystem} · ${expedition.municipality}` : '',
    expedition ? `• Altitud: ${expedition.altitudeMeters.toLocaleString('es-CO')} m` : '',
    expedition ? `• Duración / Dificultad: ${expedition.duration} · ${expedition.difficulty}` : '',
    expedition
      ? `• Cupos del evento: ${expedition.totalSpots} cupos totales · Reservas en este pase: ${reservation.spots}`
      : `• Cupos en esta reserva: ${reservation.spots}`,
    `• Punto de encuentro: ${expedition?.meetingPoint || reservation.meetingPoint}`,
    expedition?.guideName ? `• Líder de Expedición: ${expedition.guideName}` : '',
    `• Valor de la reserva: ${totalLabel}`,
    `• Estado actual: ${reservation.status} (${reservation.paymentStatus})`,
  ].filter(Boolean);

  if (expedition?.description) {
    lines.push('', `*Información y recomendaciones del evento:*`, expedition.description.trim().slice(0, 750));
  }
  if (expedition?.includes && expedition.includes.length > 0) {
    lines.push('', `*Incluye:* ${expedition.includes.slice(0, 8).join(' · ')}`);
  }
  if (expedition?.itinerary && expedition.itinerary.length > 0) {
    lines.push(
      '',
      '*Itinerario:*',
      ...expedition.itinerary.slice(0, 6).map((item) => `  - ${item.time}: ${item.activity}`)
    );
  }
  lines.push(
    '',
    'Presenta tu pase QR en la sección *Mi Tribu* el día de la salida. ¡Nos vemos en la montaña!'
  );

  return lines.join('\n');
}

export function buildReservationWhatsappLinks(
  reservation: Reservation,
  expedition?: Expedition | null
): Array<TravelerNotificationContact & { whatsappUrl: string | null; messageText: string }> {
  const { travelerContacts } = collectReservationNotificationRecipients(reservation);
  return travelerContacts.map((contact) => {
    const messageText = buildFullEventWhatsappConfirmationText(reservation, contact, expedition);
    const whatsappUrl = buildWhatsAppUrl(contact.phone || contact.phoneDigits, messageText, 2400);
    return {
      ...contact,
      messageText,
      whatsappUrl,
    };
  });
}

export function buildAbonoReminderWhatsappText(
  reservation: Reservation,
  summary: ReservationPaymentSummary
): string {
  const dateText = formatDepartureDisplayDate(
    reservation.departureDateISO,
    reservation.dateLabel
  ).fullText;
  return [
    `Hola ${reservation.fullName}, te escribimos de *Nariño Tribu* sobre tu reserva *${reservation.code}* para *${reservation.expeditionTitle}* (${dateText}).`,
    '',
    `Tienes un abono verificado de *${formatCOP(summary.paidAmountCOP)}* sobre un total de *${formatCOP(
      summary.totalCOP
    )}*.`,
    `Saldo pendiente por completar: *${formatCOP(summary.remainingBalanceCOP)}*.`,
    '',
    `⚠️ Recuerda que faltando una semana (8 días antes del evento) debes terminar de pagar tu viaje. *Fecha límite: ${summary.deadlineDateLabel} (5 días antes del evento)*; si pasa esa fecha perderías tu cupo.`,
    '',
    'Envíanos tu comprobante del saldo por aquí o en Soporte Tribu para emitir tu factura completa.',
  ].join('\n');
}

export function buildPaymentNotFoundWhatsappText(
  reservation: Reservation,
  reason?: string
): string {
  const dateText = formatDepartureDisplayDate(
    reservation.departureDateISO,
    reservation.dateLabel
  ).fullText;
  return [
    `Hola ${reservation.fullName}, te contactamos de *Nariño Tribu* respecto a tu reserva *${reservation.code}* para *${reservation.expeditionTitle}* (${dateText}).`,
    '',
    `Al revisar nuestras cuentas bancarias, el pago reportado *no existe / no pudo ser verificado*, por lo cual la reserva fue *cancelada* y los cupos quedaron liberados.`,
    reason ? `Observación: ${reason}` : '',
    '',
    'Si realizaste la transferencia por otro medio o tienes el comprobante correcto, respóndenos por este WhatsApp para ayudarte.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildInvoiceWhatsappText(
  reservation: Reservation,
  summary: ReservationPaymentSummary,
  entry?: ReservationPaymentEntry
): string {
  const dateText = formatDepartureDisplayDate(
    reservation.departureDateISO,
    reservation.dateLabel
  ).fullText;
  const kindLabel = entry ? formatPaymentKindLabel(entry.kind) : 'Pago verificado';
  const lines = [
    `Hola ${reservation.fullName}, ¡*Nariño Tribu* verificó tu pago!`,
    '',
    `🧾 *Factura del viaje N.º ${entry?.invoiceNumber || summary.invoiceNumber}*`,
    `• Código de reserva: *${reservation.code}*`,
    `• Expedición: ${reservation.expeditionTitle} (${dateText})`,
    `• Tipo de registro: ${kindLabel}`,
    entry ? `• Monto verificado ahora: *${formatCOP(entry.amountCOP)}*` : '',
    `• Total abonado acumulado: ${formatCOP(summary.paidAmountCOP)} / ${formatCOP(summary.totalCOP)}`,
    summary.hasAbono
      ? `• Saldo pendiente: *${formatCOP(summary.remainingBalanceCOP)}* (Fecha límite 5 días antes: ${summary.deadlineDateLabel}; después de esa fecha perderías tu cupo)`
      : '• Estado: *Pago completo · Saldo $0*',
    '',
    'Ya puedes consultar tu pase QR actualizado en Mi Tribu.',
  ].filter(Boolean);
  return lines.join('\n');
}
