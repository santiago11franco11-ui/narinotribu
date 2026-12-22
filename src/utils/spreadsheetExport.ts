import type { Expedition, MemberUser, Order, Reservation } from '../types/tribu';
import {
  computeReservationPaymentSummary,
  formatPaymentKindLabel,
  formatPaymentOrderLabel,
} from './paymentLedger';

export interface ExportSheet {
  name: string;
  headers: string[];
  rows: (string | number)[][];
}

export interface EventDatabaseGroup {
  /** Unique group identifier per expedition + departure date (e.g. "exp-galeras-paramo::2026-12-26") */
  eventId: string;
  /** Parent expedition identifier (used for QR scanner deep-links and legacy archive matching) */
  expeditionId: string;
  departureId?: string;
  dateISO?: string;
  eventTitle: string;
  dateLabel: string;
  ecosystem: string;
  municipality: string;
  isArchived: boolean;
  totalReservations: number;
  paidReservations: number;
  pendingReservations: number;
  cancelledReservations: number;
  checkedInReservations: number;
  checkedInTravelers: number;
  totalTravelers: number;
  verifiedRevenueCOP: number;
  pendingRevenueCOP: number;
  /** Full web database table with all operational, payment, and attendance fields */
  sheet: ExportSheet;
  /** Streamlined Excel/CSV sheet with ONLY the 6 main traveler fields requested for export */
  excelSheet: ExportSheet;
  /** Second Excel workbook focused strictly on client payments, abonos, cancellations & balances */
  paymentsSheets: ExportSheet[];
  summarySheet: ExportSheet;
  reservations: Reservation[];
  excelFilename: string;
  paymentsExcelFilename: string;
  csvFilename: string;
}

export const RESERVATION_TRAVELER_HEADERS: string[] = [
  'Código QR',
  'Asistencia',
  'Hora check-in',
  'Expedición',
  'Fecha salida',
  'Estado reserva',
  'Estado pago',
  'Tipo reserva',
  'Cuenta compradora',
  'Correo comprador',
  'Cupos reserva',
  'Subtotal COP',
  'Descuento %',
  'Total COP',
  'Tel. Emergencia',
  'Rol viajero',
  'Nombre viajero',
  'Tipo documento',
  'Documento',
  'Lugar expedición',
  'Fecha nacimiento',
  'Edad',
  'Ciudad de salida',
  'Celular',
  'Comida',
  'Género',
  'EPS / Seguro',
  'Contacto emergencia',
  'Consentimiento menor',
  'Correo viajero',
  'Nacionalidad',
  'Fecha reserva',
];

export const EVENT_EXCEL_TRAVELER_HEADERS: string[] = [
  'Nombre completo',
  'Cédula',
  'Edad',
  'Ciudad de salida',
  'Celular',
  'Comida',
  'Género',
];

export const PAYMENT_LEDGER_HEADERS: string[] = [
  'Código Reserva',
  'Factura N.º',
  'Evento / Expedición',
  'Fecha de salida',
  'Cliente / Titular',
  'Documento',
  'Correo',
  'Celular',
  'Tipo de movimiento',
  'Monto registrado (COP)',
  'Cuándo envió el pago',
  'Fecha registro admin',
  'Total del viaje (COP)',
  'Total abonado acumulado (COP)',
  'Saldo pendiente (COP)',
  'Fecha límite saldo (5 días antes)',
  'Estado reserva',
  'Referencia / Observación',
  'N.º Comprobante / Ref.',
  'Pago N.º',
  'Canal de pago',
  'Estado verificación',
  'Excedente / Donación (COP)',
  'Total reportado acumulado (COP)',
  'Saldo por pagar cliente (COP)',
];

export const PAYMENT_BALANCES_HEADERS: string[] = [
  'Código Reserva',
  'Factura N.º',
  'Evento / Expedición',
  'Fecha de salida',
  'Cliente / Titular',
  'Cupos',
  'Total del viaje (COP)',
  'Total abonado (COP)',
  'Saldo pendiente (COP)',
  'Estado de pago',
  'Fecha límite saldo (5 días antes)',
  'Aviso 8 días enviado',
  'Estado reserva',
  'Motivo cancelación / Nota',
  'N.º Comprobante / Ref.',
  'Total reportado acumulado (COP)',
  'Saldo por pagar cliente (COP)',
  'Excedente / Donación (COP)',
  'N.º de pagos registrados',
];

export function buildPaymentExcelSheets(input: {
  reservations: Reservation[];
  eventTitle?: string;
  dateLabel?: string;
  todayISO?: string;
}): ExportSheet[] {
  const movementRows: (string | number)[][] = [];
  const balanceRows: (string | number)[][] = [];

  for (const r of input.reservations) {
    const summary = computeReservationPaymentSummary(r, input.todayISO);
    const entries = summary.paymentEntries;
    const voucherRef =
      r.receiptReference || r.receiptValidation?.referenceNumber || '';

    const allRefs = Array.from(
      new Set(
        [
          voucherRef,
          r.paymentReference,
          ...entries
            .filter((e) => e.verificationStatus !== 'Rechazado')
            .map((e) => e.reference || ''),
        ].filter(Boolean)
      )
    ).join(' / ');

    if (entries.length > 0) {
      const ordered = [...entries].sort((a, b) => {
        const ordA = Number(a.paymentOrder) || 0;
        const ordB = Number(b.paymentOrder) || 0;
        if (ordA !== ordB) return ordA - ordB;
        return Date.parse(a.recordedAt || a.sentAt) - Date.parse(b.recordedAt || b.sentAt);
      });
      ordered.forEach((entry, idx) => {
        const orderLabel =
          entry.kind === 'no_existe_cancelacion'
            ? 'Cancelación'
            : formatPaymentOrderLabel(entry.paymentOrder || idx + 1);
        const verStatus =
          entry.kind === 'no_existe_cancelacion'
            ? 'Cancelado'
            : entry.verificationStatus === 'Rechazado'
            ? 'Rechazado'
            : entry.verificationStatus === 'Pendiente'
            ? 'Pendiente verificación'
            : 'Verificado';
        movementRows.push(
          [
            r.code,
            entry.invoiceNumber || (entry.kind !== 'no_existe_cancelacion' ? summary.invoiceNumber : ''),
            r.expeditionTitle,
            r.dateLabel || r.departureDateISO || '',
            r.fullName,
            r.documentId,
            r.email,
            r.emergencyPhone || '',
            formatPaymentKindLabel(entry.kind),
            entry.amountCOP,
            formatIsoDate(entry.sentAt),
            formatIsoDate(entry.verifiedAt || entry.recordedAt),
            summary.totalCOP,
            summary.verifiedPaidAmountCOP,
            summary.remainingBalanceCOP,
            summary.hasAbono || summary.remainingToPayCOP > 0
              ? summary.deadlineDateLabel
              : summary.isFullyPaid
              ? 'Pagado'
              : '',
            r.status,
            [entry.reference, entry.note].filter(Boolean).join(' · '),
            entry.reference || voucherRef,
            orderLabel,
            entry.paymentChannel || r.paymentChannel || '',
            verStatus,
            entry.extraDonationCOP || 0,
            summary.totalAccumulatedCOP,
            summary.remainingToPayCOP,
          ].map(sanitizeSpreadsheetCell)
        );
      });
    } else {
      const legacyKind =
        r.status === 'Cancelada'
          ? summary.isCancelledPaymentMissing
            ? 'No existe el pago / Cancelación'
            : r.paymentStatus === 'Reembolsado'
            ? 'Reembolsado'
            : 'Cancelación'
          : summary.isFullyPaid
          ? 'Pago completo'
          : summary.pendingReportedAmountCOP > 0
          ? summary.remainingToPayCOP > 0
            ? 'Abono'
            : 'Pago completo'
          : 'Pendiente de verificación';
      const legacyAmount = summary.isFullyPaid
        ? summary.paidAmountCOP
        : summary.pendingReportedAmountCOP;
      const legacyVerStatus =
        r.status === 'Cancelada'
          ? 'Cancelado'
          : summary.isFullyPaid
          ? 'Verificado'
          : summary.pendingReportedAmountCOP > 0
          ? 'Pendiente verificación'
          : 'Pendiente';
      movementRows.push(
        [
          r.code,
          summary.isFullyPaid || summary.pendingReportedAmountCOP > 0 ? summary.invoiceNumber : '',
          r.expeditionTitle,
          r.dateLabel || r.departureDateISO || '',
          r.fullName,
          r.documentId,
          r.email,
          r.emergencyPhone || '',
          legacyKind,
          legacyAmount,
          r.paymentReceiptUploadedAt ? formatIsoDate(r.paymentReceiptUploadedAt) : '',
          formatIsoDate(r.createdAt),
          summary.totalCOP,
          summary.verifiedPaidAmountCOP,
          summary.remainingBalanceCOP,
          summary.hasAbono || summary.remainingToPayCOP > 0
            ? summary.deadlineDateLabel
            : summary.isFullyPaid
            ? 'Pagado'
            : '',
            r.status,
          r.cancellationReason || r.paymentReference || r.paymentReceiptName || '',
          voucherRef || r.paymentReference || '',
          legacyAmount > 0 ? 'Primer pago' : 'Pendiente',
          r.paymentChannel || '',
          legacyVerStatus,
          summary.extraDonationCOP,
          summary.totalAccumulatedCOP,
          summary.remainingToPayCOP,
        ].map(sanitizeSpreadsheetCell)
      );
    }

    const stageLabel =
      summary.paymentStage === 'pago_completo'
        ? 'Pago completo'
        : summary.paymentStage === 'abono'
        ? summary.deadlinePassed
          ? 'Abono (Plazo vencido)'
          : summary.abonoUrgency === 'due_8_days'
          ? 'Abono (Aviso 8 días)'
          : summary.hasPendingClientPayment
          ? 'Abono (Pago adicional por verificar)'
          : 'Abono'
        : summary.paymentStage === 'cancelado_sin_pago'
        ? 'No existe el pago / Cancelada'
        : summary.paymentStage === 'reembolsado'
        ? 'Reembolsado'
        : summary.paymentStage === 'cancelado'
        ? 'Cancelada'
        : summary.hasPendingClientPayment
        ? 'Pendiente verificación (Múltiples pagos)'
        : 'Pendiente';

    const activePaymentsCount = entries.length > 0
      ? entries.filter((e) => e.kind !== 'no_existe_cancelacion' && e.verificationStatus !== 'Rechazado').length
      : summary.totalAccumulatedCOP > 0
      ? 1
      : 0;

    balanceRows.push(
      [
        r.code,
        summary.totalAccumulatedCOP > 0 ? summary.invoiceNumber : '',
        r.expeditionTitle,
        r.dateLabel || r.departureDateISO || '',
        r.fullName,
        r.spots,
        summary.totalCOP,
        summary.verifiedPaidAmountCOP,
        summary.remainingBalanceCOP,
        stageLabel,
        summary.hasAbono || summary.remainingToPayCOP > 0 ? summary.deadlineDateLabel : '',
        r.abonoReminderSentAt ? formatIsoDate(r.abonoReminderSentAt) : 'No enviado',
        r.status,
        r.cancellationReason || r.paymentReference || '',
        allRefs || r.paymentReference || '',
        summary.totalAccumulatedCOP,
        summary.remainingToPayCOP,
        summary.extraDonationCOP,
        activePaymentsCount,
      ].map(sanitizeSpreadsheetCell)
    );
  }

  return [
    {
      name: 'Pagos Registrados',
      headers: PAYMENT_LEDGER_HEADERS,
      rows: movementRows,
    },
    {
      name: 'Saldos por Reserva',
      headers: PAYMENT_BALANCES_HEADERS,
      rows: balanceRows,
    },
  ];
}

export function slugifyFilenamePart(text: string): string {
  const cleaned = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'Evento';
}

function normalizeDateKeyText(text: string): string {
  return String(text || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildUserCityLookup(users?: MemberUser[]): {
  byId: Map<string, string>;
  byEmail: Map<string, string>;
} {
  const byId = new Map<string, string>();
  const byEmail = new Map<string, string>();
  if (!Array.isArray(users)) return { byId, byEmail };
  for (const u of users) {
    const cleanCity = String(u.city || '').trim();
    if (!cleanCity) continue;
    if (u.id) byId.set(u.id, cleanCity);
    if (u.email) byEmail.set(u.email.trim().toLowerCase(), cleanCity);
  }
  return { byId, byEmail };
}

function resolveTravelerRecords(
  r: Reservation,
  cityLookup?: { byId: Map<string, string>; byEmail: Map<string, string> }
) {
  const fallbackBuyerCity =
    r.bookingFor !== 'other' && cityLookup
      ? (r.userId ? cityLookup.byId.get(r.userId) : undefined) ||
        cityLookup.byEmail.get(String(r.bookedByEmail || r.email || '').trim().toLowerCase()) ||
        ''
      : '';

  const rawTravelers =
    Array.isArray(r.travelers) && r.travelers.length > 0
      ? r.travelers
      : [
          {
            fullName: r.fullName,
            documentId: r.documentId,
            age: 0,
            gender: 'Prefiero no decirlo' as const,
            departureCity: fallbackBuyerCity,
            phone: '',
            mealPreference: '',
            email: r.email,
            nationality: '',
          },
        ];

  return rawTravelers.map((t, idx) => ({
    fullName: String(t.fullName || '').trim(),
    documentType: String(t.documentType || '').trim(),
    documentId: String(t.documentId || '').trim(),
    documentIssuePlace: String(t.documentIssuePlace || '').trim(),
    birthDate: String(t.birthDate || '').trim(),
    age: Number(t.age) > 0 ? Math.floor(Number(t.age)) : 0,
    gender: String(t.gender || '').trim(),
    departureCity:
      String(t.departureCity || '').trim() || (idx === 0 ? fallbackBuyerCity : ''),
    phone: String(t.phone || '').trim(),
    eps: String(t.eps || '').trim(),
    emergencyContactName: String(t.emergencyContactName || '').trim(),
    emergencyPhone: String(t.emergencyPhone || r.emergencyPhone || '').trim(),
    mealPreference: String(t.mealPreference || '').trim(),
    email: String(t.email || '').trim(),
    nationality: String(t.nationality || '').trim(),
    isMinor: Boolean(t.isMinor),
    minorConsentAccepted: Boolean(t.minorConsentAccepted),
    minorGuardianName: String(t.minorGuardianName || '').trim(),
  }));
}

export function buildTravelerRowsForReservations(
  reservations: Reservation[],
  users?: MemberUser[]
): (string | number)[][] {
  const cityLookup = buildUserCityLookup(users);
  const reservationRows: (string | number)[][] = [];
  for (const r of reservations) {
    const bookingLabel = r.bookingFor === 'other' ? 'Para otra persona' : 'Para mí';
    const buyerName = r.bookedByName || r.fullName;
    const buyerEmail = r.bookedByEmail || r.email;
    const travelers = resolveTravelerRecords(r, cityLookup);

    travelers.forEach((t, idx) => {
      const roleLabel = idx === 0 ? 'Viajero titular' : `Acompañante ${idx}`;
      const attendanceLabel =
        r.status === 'Cancelada'
          ? 'Cancelada'
          : r.checkedIn
          ? 'Asistió · Puesto asignado'
          : 'Pendiente';
      const checkInDetail = r.checkedIn
        ? [formatIsoDate(r.checkedInAt), r.checkedInByName ? `(${r.checkedInByName})` : '']
            .filter(Boolean)
            .join(' ')
        : '';
      const minorConsentLabel = t.isMinor
        ? t.minorConsentAccepted
          ? `Aceptado (${t.minorGuardianName || buyerName})`
          : 'Pendiente'
        : 'No aplica';
      reservationRows.push(
        [
          r.code,
          attendanceLabel,
          checkInDetail,
          r.expeditionTitle,
          r.dateLabel,
          r.status,
          r.paymentStatus,
          bookingLabel,
          buyerName,
          buyerEmail,
          r.spots,
          r.subtotalCOP ?? r.totalCOP,
          r.discountPercent ?? 0,
          r.totalCOP,
          t.emergencyPhone || r.emergencyPhone,
          roleLabel,
          t.fullName,
          t.documentType,
          t.documentId,
          t.documentIssuePlace,
          t.birthDate,
          t.age > 0 ? t.age : '',
          t.departureCity,
          t.phone,
          t.mealPreference,
          t.gender,
          t.eps,
          t.emergencyContactName,
          minorConsentLabel,
          t.email,
          t.nationality,
          formatIsoDate(r.createdAt),
        ].map(sanitizeSpreadsheetCell)
      );
    });
  }
  return reservationRows;
}

/**
 * Builds the streamlined 7-column traveler list for Excel/CSV export:
 * Nombre completo, Cédula, Edad, Ciudad de salida, Celular, Comida y Género.
 * All remaining operational/financial fields remain exclusively in the web database.
 */
export function buildEventExcelRowsForReservations(
  reservations: Reservation[],
  users?: MemberUser[]
): (string | number)[][] {
  const cityLookup = buildUserCityLookup(users);
  const rows: (string | number)[][] = [];
  for (const r of reservations) {
    const travelers = resolveTravelerRecords(r, cityLookup);
    for (const t of travelers) {
      rows.push(
        [
          t.fullName,
          t.documentId,
          t.age > 0 ? t.age : '',
          t.departureCity,
          t.phone,
          t.mealPreference,
          t.gender,
        ].map(sanitizeSpreadsheetCell)
      );
    }
  }
  return rows;
}

/**
 * Prevents spreadsheet formula injection (CSV/Excel/Sheets) by prefixing cells
 * beginning with formula-trigger characters (=, +, -, @, tab, CR) with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function formatIsoDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildDatabaseSheets(input: {
  users: MemberUser[];
  reservations: Reservation[];
  orders: Order[];
}): ExportSheet[] {
  // 1. Usuarios Registrados
  const userRows: (string | number)[][] = input.users.map((u) => {
    const emailLower = u.email.toLowerCase();
    const resCount = input.reservations.filter(
      (r) =>
        r.userId === u.id ||
        (r.bookedByEmail || r.email).toLowerCase() === emailLower
    ).length;
    const ordCount = input.orders.filter(
      (o) => o.userId === u.id || o.email.toLowerCase() === emailLower
    ).length;
    return [
      u.id,
      u.fullName,
      u.documentType || '',
      u.documentId || '',
      u.documentIssuePlace || '',
      u.birthDate || '',
      u.age || '',
      u.gender || '',
      u.email,
      u.phone || '',
      u.city,
      u.eps || '',
      u.bloodType || '',
      u.medicalConditions || '',
      u.emergencyContactName || '',
      u.emergencyPhone || '',
      u.consentAcceptedAt ? `Aceptado (${formatIsoDate(u.consentAcceptedAt)})` : 'Pendiente',
      u.role === 'admin' ? 'Administrador' : 'Caminante',
      u.authProvider === 'google' ? 'Google' : 'Correo y contraseña',
      formatIsoDate(u.joinedAt),
      resCount,
      ordCount,
    ].map(sanitizeSpreadsheetCell);
  });

  // 2. Reservas y Viajeros (1 fila por cada viajero / acompañante para análisis completo)
  const reservationRows = buildTravelerRowsForReservations(input.reservations, input.users);

  // 3. Compras Tienda
  const orderRows: (string | number)[][] = input.orders.map((o) => {
    const itemsSummary = o.items
      .map((it) => `${it.quantity}x ${it.name} (${it.variant})`)
      .join('; ');
    return [
      o.orderNumber,
      formatIsoDate(o.createdAt),
      o.customerName,
      o.email,
      o.phone,
      o.city,
      o.address,
      o.paymentMethod,
      o.status,
      o.paymentStatus,
      itemsSummary,
      o.subtotalCOP,
      o.shippingCOP,
      o.totalCOP,
      o.invoiceNumber || '',
      o.receiptReference || o.paymentReference || '',
    ].map(sanitizeSpreadsheetCell);
  });

  return [
    {
      name: 'Usuarios Registrados',
      headers: [
        'ID Usuario',
        'Nombre completo',
        'Tipo doc.',
        'Documento',
        'Lugar expedición',
        'Fecha nacimiento',
        'Edad',
        'Género',
        'Correo electrónico',
        'Teléfono / WhatsApp',
        'Ciudad',
        'EPS / Seguro',
        'RH',
        'Alergias / Condiciones',
        'Contacto emergencia',
        'Tel. emergencia',
        'Consentimiento informado',
        'Rol',
        'Tipo de acceso',
        'Fecha de registro',
        'Reservas realizadas',
        'Compras en tienda',
      ],
      rows: userRows,
    },
    {
      name: 'Reservas y Viajeros',
      headers: RESERVATION_TRAVELER_HEADERS,
      rows: reservationRows,
    },
    {
      name: 'Compras Tienda',
      headers: [
        'N.º Pedido',
        'Fecha pedido',
        'Cliente',
        'Correo',
        'Teléfono',
        'Ciudad',
        'Dirección',
        'Método de pago',
        'Estado pedido',
        'Estado pago',
        'Artículos',
        'Subtotal COP',
        'Envío COP',
        'Total COP',
        'Factura N.º',
        'N.º Comprobante / Ref.',
      ],
      rows: orderRows,
    },
  ];
}

interface DepartureBucketMeta {
  groupId: string;
  expeditionId: string;
  departureId?: string;
  dateISO?: string;
  dateLabel: string;
  eventTitle: string;
  ecosystem: string;
  municipality: string;
  isArchived: boolean;
  reservations: Reservation[];
}

export function buildEventDatabaseGroups(input: {
  expeditions: Expedition[];
  reservations: Reservation[];
  users?: MemberUser[];
  dateStamp?: string;
}): EventDatabaseGroup[] {
  const stamp = input.dateStamp || new Date().toISOString().slice(0, 10);
  const buckets = new Map<string, DepartureBucketMeta>();
  const expeditionById = new Map<string, Expedition>();

  // 1. Create one dedicated database bucket per (expedition + scheduled departure date)
  for (const exp of input.expeditions) {
    expeditionById.set(exp.id, exp);
    const departures =
      Array.isArray(exp.departures) && exp.departures.length > 0
        ? exp.departures
        : [
            {
              id: `dep-${exp.id}-main`,
              dateISO: exp.dateISO,
              dateLabel: exp.dateLabel,
              totalSpots: exp.totalSpots,
              availableSpots: exp.availableSpots,
            },
          ];

    for (const dep of departures) {
      const dateKey =
        String(dep.dateISO || '').trim() ||
        normalizeDateKeyText(dep.dateLabel) ||
        dep.id ||
        'sin-fecha';
      const groupId = `${exp.id}::${dateKey}`;
      if (!buckets.has(groupId)) {
        buckets.set(groupId, {
          groupId,
          expeditionId: exp.id,
          departureId: dep.id,
          dateISO: String(dep.dateISO || '').trim() || undefined,
          dateLabel: dep.dateLabel || exp.dateLabel || 'Sin fecha',
          eventTitle: exp.title,
          ecosystem: exp.ecosystem,
          municipality: exp.municipality,
          isArchived: false,
          reservations: [],
        });
      }
    }
  }

  // 2. Assign each reservation strictly to its own (expedition + departure date) bucket — never mixing dates
  for (const res of input.reservations) {
    const expId = res.expeditionId || `legacy:${slugifyFilenamePart(res.expeditionTitle)}`;
    const activeExp = expeditionById.get(expId);

    let matchedBucket: DepartureBucketMeta | undefined;

    if (activeExp) {
      const resDepId = String(res.departureId || '').trim();
      const resDateISO = String(res.departureDateISO || '').trim();
      const resDateLabelNorm = normalizeDateKeyText(res.dateLabel);

      // Try exact match by departureId, departureDateISO, or normalized dateLabel within this expedition
      for (const bucket of buckets.values()) {
        if (bucket.expeditionId !== expId) continue;
        if (
          (resDepId && bucket.departureId && bucket.departureId === resDepId) ||
          (resDateISO && bucket.dateISO && bucket.dateISO === resDateISO) ||
          (resDateLabelNorm && normalizeDateKeyText(bucket.dateLabel) === resDateLabelNorm)
        ) {
          matchedBucket = bucket;
          break;
        }
      }
    }

    if (matchedBucket) {
      matchedBucket.reservations.push(res);
      continue;
    }

    // Create a dedicated per-date bucket for unscheduled/historical dates or deleted expeditions
    const resDateISO = String(res.departureDateISO || '').trim();
    const dateKey = resDateISO || normalizeDateKeyText(res.dateLabel) || 'sin-fecha';
    const groupId = `${expId}::${dateKey}`;
    const existing = buckets.get(groupId);
    if (existing) {
      existing.reservations.push(res);
    } else {
      buckets.set(groupId, {
        groupId,
        expeditionId: expId,
        departureId: res.departureId,
        dateISO: resDateISO || undefined,
        dateLabel: res.dateLabel || resDateISO || 'Sin fecha',
        eventTitle: activeExp?.title || res.expeditionTitle || 'Evento archivado',
        ecosystem: activeExp?.ecosystem || 'Evento archivado',
        municipality: activeExp?.municipality || 'Nariño',
        isArchived: !activeExp,
        reservations: [res],
      });
    }
  }

  const createGroup = (meta: DepartureBucketMeta): EventDatabaseGroup => {
    const rows = buildTravelerRowsForReservations(meta.reservations, input.users);
    const excelRows = buildEventExcelRowsForReservations(meta.reservations, input.users);
    const paymentsSheets = buildPaymentExcelSheets({
      reservations: meta.reservations,
      eventTitle: meta.eventTitle,
      dateLabel: meta.dateLabel,
    });
    let paidReservations = 0;
    let pendingReservations = 0;
    let cancelledReservations = 0;
    let checkedInReservations = 0;
    let checkedInTravelers = 0;
    let verifiedRevenueCOP = 0;
    let pendingRevenueCOP = 0;

    for (const r of meta.reservations) {
      if (r.status === 'Cancelada') {
        cancelledReservations += 1;
      } else {
        if (r.checkedIn) {
          checkedInReservations += 1;
          const count =
            Array.isArray(r.travelers) && r.travelers.length > 0
              ? r.travelers.length
              : Math.max(1, Number(r.spots) || 1);
          checkedInTravelers += count;
        }
        const paySummary = computeReservationPaymentSummary(r);
        verifiedRevenueCOP += paySummary.paidAmountCOP;
        pendingRevenueCOP += paySummary.remainingBalanceCOP;
        if (paySummary.isFullyPaid) {
          paidReservations += 1;
        } else {
          pendingReservations += 1;
        }
      }
    }

    const slug = slugifyFilenamePart(meta.eventTitle);
    const dateSlug = slugifyFilenamePart(meta.dateISO || meta.dateLabel || stamp);
    return {
      eventId: meta.groupId,
      expeditionId: meta.expeditionId,
      departureId: meta.departureId,
      dateISO: meta.dateISO,
      eventTitle: meta.eventTitle,
      dateLabel: meta.dateLabel,
      ecosystem: meta.ecosystem,
      municipality: meta.municipality,
      isArchived: meta.isArchived,
      totalReservations: meta.reservations.length,
      paidReservations,
      pendingReservations,
      cancelledReservations,
      checkedInReservations,
      checkedInTravelers,
      totalTravelers: rows.length,
      verifiedRevenueCOP,
      pendingRevenueCOP,
      sheet: {
        name: 'Reservas y Viajeros',
        headers: RESERVATION_TRAVELER_HEADERS,
        rows,
      },
      excelSheet: {
        name: 'Lista Viajeros',
        headers: EVENT_EXCEL_TRAVELER_HEADERS,
        rows: excelRows,
      },
      paymentsSheets,
      summarySheet: {
        name: 'Resumen Evento',
        headers: ['Indicador', 'Valor'],
        rows: [
          ['Evento / Expedición', meta.eventTitle],
          ['Fecha de salida', meta.dateLabel],
          ['Ecosistema', meta.ecosystem || 'Nariño'],
          ['Ubicación', meta.municipality || 'Nariño'],
          ['Estado del evento', meta.isArchived ? 'Archivado / Eliminado del catálogo' : 'Activo'],
          ['Total reservas', meta.reservations.length],
          ['Reservas pagadas', paidReservations],
          ['Reservas pendientes / con abono', pendingReservations],
          ['Reservas canceladas', cancelledReservations],
          ['Asistencia confirmada (reservas)', checkedInReservations],
          ['Viajeros con puesto asignado', checkedInTravelers],
          ['Total viajeros registrados', rows.length],
          ['Ingresos verificados (COP)', verifiedRevenueCOP],
          ['Saldo pendiente por verificar (COP)', pendingRevenueCOP],
          ['Fecha de exportación', stamp],
        ].map((r) => r.map(sanitizeSpreadsheetCell)),
      },
      reservations: meta.reservations,
      excelFilename: `NarinoTribu_${slug}_${dateSlug}.xlsx`,
      paymentsExcelFilename: `NarinoTribu_Pagos_${slug}_${dateSlug}.xlsx`,
      csvFilename: `NarinoTribu_${slug}_${dateSlug}.csv`,
    };
  };

  const groups = Array.from(buckets.values()).map(createGroup);

  // Sort active before historical, dates with reservations first, then title + chronological date
  return groups.sort((a, b) => {
    if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
    if (b.totalTravelers !== a.totalTravelers) return b.totalTravelers - a.totalTravelers;
    const titleCmp = a.eventTitle.localeCompare(b.eventTitle, 'es');
    if (titleCmp !== 0) return titleCmp;
    return (a.dateISO || a.dateLabel).localeCompare(b.dateISO || b.dateLabel, 'es');
  });
}

export function toggleArchivedEventDatabaseId(
  currentIds: string[] | undefined,
  eventId: string,
  archived: boolean
): string[] {
  const cleanTarget = String(eventId || '').trim();
  const normalized = Array.from(
    new Set(
      (Array.isArray(currentIds) ? currentIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );
  if (!cleanTarget) return normalized;
  if (archived) {
    return normalized.includes(cleanTarget) ? normalized : [...normalized, cleanTarget];
  }
  // When restoring a per-date ID (expeditionId::date), also remove legacy bare expeditionId if present
  const legacyParentId = cleanTarget.includes('::') ? cleanTarget.split('::')[0] : '';
  return normalized.filter((id) => id !== cleanTarget && (!legacyParentId || id !== legacyParentId));
}

export function partitionEventDatabaseGroups(
  groups: EventDatabaseGroup[],
  archivedIds: string[] | undefined
): {
  activeGroups: EventDatabaseGroup[];
  storedGroups: EventDatabaseGroup[];
} {
  const archivedSet = new Set(
    (Array.isArray(archivedIds) ? archivedIds : [])
      .map((id) => String(id || '').trim())
      .filter(Boolean)
  );
  const activeGroups: EventDatabaseGroup[] = [];
  const storedGroups: EventDatabaseGroup[] = [];
  for (const group of groups) {
    if (archivedSet.has(group.eventId) || archivedSet.has(group.expeditionId)) {
      storedGroups.push(group);
    } else {
      activeGroups.push(group);
    }
  }
  return { activeGroups, storedGroups };
}

export function buildCsvString(sheet: ExportSheet): string {
  const escapeCsv = (val: string | number): string => {
    const safe = sanitizeSpreadsheetCell(val);
    const s = String(safe);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    sheet.headers.map(escapeCsv).join(','),
    ...sheet.rows.map((row) => row.map(escapeCsv).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

// ---------------------------------------------------------------------------
// Zero-dependency OOXML (.xlsx) multi-sheet Excel generator
// ---------------------------------------------------------------------------

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnLetters(colIndexZeroBased: number): string {
  let n = colIndexZeroBased + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildWorksheetXml(sheet: ExportSheet): string {
  const allRows: (string | number)[][] = [sheet.headers, ...sheet.rows];
  const rowsXml = allRows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const isHeader = rowIdx === 0;
      const cellsXml = row
        .map((cell, colIdx) => {
          const ref = `${columnLetters(colIdx)}${rNum}`;
          const safe = sanitizeSpreadsheetCell(cell);
          const styleAttr = isHeader ? ' s="1"' : '';
          if (typeof safe === 'number' && !isHeader) {
            return `<c r="${ref}"${styleAttr}><v>${safe}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${xmlEscape(String(safe))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

// Standard IEEE 802.3 CRC32 table for ZIP archive entries
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipStore(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0, true); // Flags
    lv.setUint16(8, 0, true); // Compression method: STORE
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0, true); // Mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + endRecord.length;
  const output = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, endRecord]) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}

export function buildExcelXlsxBytes(sheets: ExportSheet[]): Uint8Array {
  const encoder = new TextEncoder();
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: s.name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || `Hoja${idx + 1}`,
  }));

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${safeSheets
  .map(
    (_, idx) =>
      `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
  )
  .join('\n')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>
${safeSheets
  .map(
    (s, idx) =>
      `<sheet name="${xmlEscape(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
  )
  .join('\n')}
</sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${safeSheets
  .map(
    (_, idx) =>
      `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
  )
  .join('\n')}
<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><name val="Calibri"/></font>
</fonts>
<fills count="2">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
</styleSheet>`;

  const entries: { name: string; data: Uint8Array }[] = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    ...safeSheets.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: encoder.encode(buildWorksheetXml(s)),
    })),
  ];

  return createZipStore(entries);
}

export function triggerBrowserDownload(bytes: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
