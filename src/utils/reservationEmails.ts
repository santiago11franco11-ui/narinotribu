import type {
  Expedition,
  Order,
  Reservation,
  ReservationPaymentEntry,
  SiteConfig,
} from '../types/tribu.ts';
import { formatCOP, formatDepartureDisplayDate } from './tribuLogic.ts';
import {
  collectReservationNotificationRecipients,
  computeReservationPaymentSummary,
  formatPaymentKindLabel,
  type ReservationPaymentSummary,
} from './paymentLedger.ts';
import {
  buildOrderElectronicInvoice,
  buildReservationElectronicInvoice,
} from './electronicInvoice.ts';

export const PAYMENT_TRANSFER_ACCOUNT = {
  phone: '3162270717',
  methods: 'Nequi, Daviplata y Llave',
  holder: 'Luis Guerrero',
  summaryText:
    'Forma de pago: transferencias al 3162270717 — Nequi, Daviplata y Llave a nombre de Luis Guerrero.',
  mandatoryReceiptText:
    'Sube obligatoriamente tu comprobante de pago; sin esta foto no podrás confirmar tu reserva al viaje.',
} as const;

export interface BuiltTransactionalEmail {
  subject: string;
  html: string;
  text: string;
  previewText: string;
}

export function escapeEmailHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFirstName(fullName: string): string {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) return 'Caminante';
  return cleaned.split(/\s+/)[0] || 'Caminante';
}

function formatReservationDate(
  reservation: Pick<Reservation, 'departureDateISO' | 'dateLabel'>
): string {
  return formatDepartureDisplayDate(reservation.departureDateISO, reservation.dateLabel).fullText;
}

function formatDisplayDateTime(iso?: string): string {
  if (!iso) return 'Por confirmar';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('es-CO', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return iso;
  }
}

function renderSummaryRow(label: string, value: string, highlightColor?: string): string {
  const valueColor = highlightColor || '#F3EFE6';
  return `<tr>
    <td style="padding:10px 0;border-bottom:1px solid #232A27;font-size:13px;color:#9AA59F;vertical-align:top;width:42%;">${escapeEmailHtml(label)}</td>
    <td style="padding:10px 0;border-bottom:1px solid #232A27;font-size:14px;font-weight:600;color:${valueColor};text-align:right;vertical-align:top;">${escapeEmailHtml(value)}</td>
  </tr>`;
}

function renderTravelersBlock(reservation: Reservation): { html: string; textLines: string[] } {
  const { travelerContacts } = collectReservationNotificationRecipients(reservation);
  if (travelerContacts.length === 0) return { html: '', textLines: [] };

  const itemsHtml = travelerContacts
    .map((t) => {
      const role = t.index === 0 ? 'Titular' : `Cupo #${t.index + 1}`;
      const minorTag = t.isMinor ? ' · Menor de edad' : '';
      const contactLine = [t.email, t.phone].filter(Boolean).join(' · ');
      return `<li style="margin:0 0 6px;font-size:13px;line-height:1.5;color:#E4DFD3;">
        <strong style="color:#FFFFFF;">${escapeEmailHtml(role)}:</strong> ${escapeEmailHtml(t.fullName)} (${escapeEmailHtml(
        t.documentId || 'Sin doc.'
      )}${escapeEmailHtml(minorTag)})${
        contactLine ? ` — <span style="color:#9AA59F;">${escapeEmailHtml(contactLine)}</span>` : ''
      }
      </li>`;
    })
    .join('');

  const html = `<div style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:16px 20px;margin-bottom:20px;">
    <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
      Viajeros inscritos en esta reserva (${travelerContacts.length})
    </p>
    <ul style="margin:0;padding-left:18px;">${itemsHtml}</ul>
  </div>`;

  const textLines = [
    `Viajeros inscritos (${travelerContacts.length}):`,
    ...travelerContacts.map((t) => {
      const role = t.index === 0 ? 'Titular' : `Cupo #${t.index + 1}`;
      return `  - ${role}: ${t.fullName} (${t.documentId || 'Sin doc.'})${t.email ? ` · ${t.email}` : ''}${
        t.phone ? ` · ${t.phone}` : ''
      }`;
    }),
  ];

  return { html, textLines };
}

function renderFullEventDetailsBlock(
  reservation: Reservation,
  expedition?: Expedition | null
): { html: string; textLines: string[] } {
  if (!expedition) {
    return { html: '', textLines: [] };
  }

  const descriptionParagraphs = String(expedition.description || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const includesHtml =
    expedition.includes && expedition.includes.length > 0
      ? `<div style="margin-top:14px;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#EAB344;">Incluye:</p>
          <ul style="margin:0;padding-left:18px;">
            ${expedition.includes
              .map(
                (inc) =>
                  `<li style="margin:0 0 4px;font-size:13px;line-height:1.45;color:#C2CCC6;">${escapeEmailHtml(inc)}</li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const itineraryHtml =
    expedition.itinerary && expedition.itinerary.length > 0
      ? `<div style="margin-top:14px;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#EAB344;">Itinerario del evento:</p>
          <ul style="margin:0;padding-left:18px;">
            ${expedition.itinerary
              .map(
                (step) =>
                  `<li style="margin:0 0 4px;font-size:13px;line-height:1.45;color:#C2CCC6;"><strong style="color:#FFFFFF;">${escapeEmailHtml(
                    step.time
                  )}:</strong> ${escapeEmailHtml(step.activity)}</li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const html = `<div style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
    <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
      Información completa del evento
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:12px;">
      ${expedition.subtitle ? renderSummaryRow('Subtítulo', expedition.subtitle) : ''}
      ${renderSummaryRow('Ecosistema / Municipio', `${expedition.ecosystem} · ${expedition.municipality}`)}
      ${renderSummaryRow('Altitud', `${expedition.altitudeMeters.toLocaleString('es-CO')} m`)}
      ${renderSummaryRow('Duración / Dificultad', `${expedition.duration} · ${expedition.difficulty}`)}
      ${renderSummaryRow('Cupos del evento', `${expedition.availableSpots} / ${expedition.totalSpots} disponibles`)}
      ${renderSummaryRow('Líder de Expedición', expedition.guideName || 'Equipo Nariño Tribu')}
      ${renderSummaryRow('Punto de encuentro', expedition.meetingPoint || reservation.meetingPoint)}
    </table>
    ${descriptionParagraphs
      .map(
        (p) =>
          `<p style="margin:0 0 8px;font-size:13px;line-height:1.55;color:#E4DFD3;">${escapeEmailHtml(p)}</p>`
      )
      .join('')}
    ${includesHtml}
    ${itineraryHtml}
  </div>`;

  const textLines: string[] = [
    '',
    '--- INFORMACIÓN COMPLETA DEL EVENTO ---',
    expedition.subtitle ? `Subtítulo: ${expedition.subtitle}` : '',
    `Ecosistema / Municipio: ${expedition.ecosystem} · ${expedition.municipality}`,
    `Altitud: ${expedition.altitudeMeters.toLocaleString('es-CO')} m`,
    `Duración / Dificultad: ${expedition.duration} · ${expedition.difficulty}`,
    `Cupos del evento: ${expedition.availableSpots} / ${expedition.totalSpots} disponibles`,
    `Líder de Expedición: ${expedition.guideName || 'Equipo Nariño Tribu'}`,
    `Punto de encuentro: ${expedition.meetingPoint || reservation.meetingPoint}`,
    ...(descriptionParagraphs.length > 0 ? ['', 'Descripción y recomendaciones:', ...descriptionParagraphs] : []),
    ...(expedition.includes?.length ? ['', `Incluye: ${expedition.includes.join(' · ')}`] : []),
    ...(expedition.itinerary?.length
      ? ['', 'Itinerario:', ...expedition.itinerary.map((i) => `  - ${i.time}: ${i.activity}`)]
      : []),
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

  return { html, textLines };
}

export function buildReservationReceivedEmail(params: {
  reservation: Reservation;
  expedition?: Expedition | null;
  brandName?: string;
  hasAttachedReceipt?: boolean;
}): BuiltTransactionalEmail {
  const { reservation, expedition, hasAttachedReceipt = false } = params;
  const brand = String(params.brandName || 'Nariño Tribu').trim() || 'Nariño Tribu';
  const firstName = getFirstName(reservation.fullName);
  const dateText = formatReservationDate(reservation);
  const totalFormatted = formatCOP(reservation.totalCOP);
  const spotsLabel = `${reservation.spots} ${reservation.spots === 1 ? 'cupo' : 'cupos'}`;
  const receiptLabel = reservation.paymentReceiptName || 'Comprobante adjunto';
  const travelersBlock = renderTravelersBlock(reservation);
  const eventBlock = renderFullEventDetailsBlock(reservation, expedition);

  const subject = `Inscripción confirmada ${reservation.code} · ${reservation.expeditionTitle}`;
  const previewText = `Inscripción registrada (${reservation.code}) para ${reservation.expeditionTitle} con toda la información del evento.`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070908;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F3EFE6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070908;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#121715;border:1px solid #27302C;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #232A27;background-color:#0E1311;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                ${escapeEmailHtml(brand)} · Confirmación de Inscripción
              </p>
              <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:700;color:#FFFFFF;">
                ¡Inscripción registrada, ${escapeEmailHtml(firstName)}!
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#F3EFE6;">
                Confirmamos que esta reserva quedó inscrita para <strong style="color:#FFFFFF;">${escapeEmailHtml(
                  reservation.expeditionTitle
                )}</strong> junto con la foto del comprobante de pago.
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#C2CCC6;">
                Nuestro equipo validará tu transferencia. La <strong>Factura Electrónica del viaje</strong> se enviará a tu correo y quedará habilitada para descarga en PDF en <strong>Mi Tribu</strong> únicamente cuando verifiquemos el pago.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
                <tr>
                  <td colspan="2" style="padding-bottom:10px;border-bottom:1px solid #232A27;">
                    <span style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                      Comprobante de Reserva · Resumen
                    </span>
                  </td>
                </tr>
                ${renderSummaryRow('Código de reserva', reservation.code, '#EAB344')}
                ${renderSummaryRow('Destino / Expedición', reservation.expeditionTitle, '#FFFFFF')}
                ${renderSummaryRow('Fecha de salida', dateText)}
                ${renderSummaryRow('Punto de encuentro', reservation.meetingPoint)}
                ${renderSummaryRow('Cupos reservados', spotsLabel)}
                ${renderSummaryRow('Valor total', totalFormatted, '#FFFFFF')}
                ${renderSummaryRow('Comprobante cargado', hasAttachedReceipt ? `${receiptLabel} (adjunto en este correo)` : receiptLabel, '#3E9E6E')}
                <tr>
                  <td style="padding:10px 0 0;font-size:13px;color:#9AA59F;">Estado actual</td>
                  <td style="padding:10px 0 0;font-size:13px;font-weight:700;color:#EAB344;text-align:right;">
                    Inscrito · Comprobante en verificación
                  </td>
                </tr>
              </table>

              ${travelersBlock.html}
              ${eventBlock.html}

              <div style="background-color:#171E1B;border-left:3px solid #EAB344;border-radius:8px;padding:14px 16px;margin-bottom:8px;">
                <p style="margin:0;font-size:13px;line-height:1.55;color:#E4DFD3;">
                  Conserva este correo y tu código <strong style="color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeEmailHtml(
                    reservation.code
                  )}</strong>. También puedes consultar tu pase QR en cualquier momento ingresando a <strong>Mi Tribu</strong>.
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #232A27;background-color:#0B0E0D;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9AA59F;">
                ${escapeEmailHtml(brand)} · Ecoturismo comunitario y cultura viva · Pasto, Nariño
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${brand} — Confirmación de Inscripción`,
    '',
    `Hola ${reservation.fullName},`,
    `Confirmamos tu inscripción a ${reservation.expeditionTitle} y la recepción de tu comprobante de pago.`,
    '',
    `Código de reserva: ${reservation.code}`,
    `Destino / Expedición: ${reservation.expeditionTitle}`,
    `Fecha de salida: ${dateText}`,
    `Punto de encuentro: ${reservation.meetingPoint}`,
    `Cupos reservados: ${spotsLabel}`,
    `Valor total: ${totalFormatted}`,
    `Comprobante: ${receiptLabel}${hasAttachedReceipt ? ' (adjunto en este correo)' : ''}`,
    `Estado actual: Inscrito · Comprobante en verificación`,
    '',
    ...travelersBlock.textLines,
    ...eventBlock.textLines,
    '',
    'Cuando verifiquemos tu pago te enviaremos la factura del viaje a tu correo y podrás descargarla en PDF desde Mi Tribu.',
    '',
    `${brand} · Pasto, Nariño`,
  ].join('\n');

  return { subject, html, text, previewText };
}

export function buildPaymentVerifiedEmail(params: {
  reservation: Reservation;
  expedition?: Expedition | null;
  latestEntry?: ReservationPaymentEntry | null;
  brandName?: string;
  siteConfig?: Partial<SiteConfig> | null;
  todayISO?: string;
}): BuiltTransactionalEmail {
  const { reservation, expedition, latestEntry, todayISO, siteConfig } = params;
  const brand = String(params.brandName || siteConfig?.brandName || 'Nariño Tribu').trim() || 'Nariño Tribu';
  const firstName = getFirstName(reservation.fullName);
  const dateText = formatReservationDate(reservation);
  const summary = computeReservationPaymentSummary(reservation, todayISO);
  const invoiceNumber = latestEntry?.invoiceNumber || summary.invoiceNumber;
  const electronicInvoice = buildReservationElectronicInvoice(reservation, {
    siteConfig: siteConfig || { brandName: brand },
    expeditionDateISO: expedition?.dateISO,
    todayISO,
    latestInvoiceNumber: invoiceNumber,
  });
  const spotsLabel = `${reservation.spots} ${reservation.spots === 1 ? 'cupo' : 'cupos'}`;
  const verifiedAmount = latestEntry?.amountCOP ?? summary.paidAmountCOP;
  const kindLabel = latestEntry
    ? formatPaymentKindLabel(latestEntry.kind)
    : summary.hasAbono
    ? 'Abono'
    : 'Pago completo';
  const subject = summary.hasAbono
    ? `Tu pago fue verificado · Comprobante de Pago ${electronicInvoice.invoiceNumber} (Abono) · ${reservation.expeditionTitle}`
    : `Tu pago fue verificado · Comprobante de Pago ${electronicInvoice.invoiceNumber} · ${reservation.expeditionTitle}`;
  const previewText = summary.hasAbono
    ? `Comprobante de Pago ${electronicInvoice.invoiceNumber}: verificamos tu abono de ${formatCOP(
        verifiedAmount
      )}. Saldo pendiente: ${formatCOP(summary.remainingBalanceCOP)} (vence ${
        summary.deadlineDateLabel
      }).`
    : `Comprobante de Pago ${electronicInvoice.invoiceNumber}: verificamos tu pago completo por ${formatCOP(
        summary.totalCOP
      )}. Tu cupo está 100% confirmado.`;

  const abonoDeadlineHtml = summary.hasAbono
    ? `<div style="background-color:#261D0D;border:1px solid #D99B26;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
        <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#EAB344;">
          Tienes un saldo pendiente por completar: ${escapeEmailHtml(formatCOP(summary.remainingBalanceCOP))}
        </p>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#F3EFE6;">
          Una semana (8 días) antes del evento te recordaremos completar el pago. Fecha límite máxima: <strong style="color:#FFFFFF;">${escapeEmailHtml(
            summary.deadlineDateLabel
          )}</strong> (5 días antes del evento); si pasa esa fecha perderías tu cupo.
        </p>
      </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070908;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F3EFE6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070908;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background-color:#121715;border:1px solid #2A4538;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:30px 32px 22px;border-bottom:1px solid #23382E;background-color:#0E1B15;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#3E9E6E;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                ${escapeEmailHtml(brand)} · Comprobante de Pago ${escapeEmailHtml(electronicInvoice.invoiceNumber)}
              </p>
              <h1 style="margin:0;font-size:25px;line-height:1.25;font-weight:700;color:#FFFFFF;">
                ¡Tu pago fue verificado, ${escapeEmailHtml(firstName)}!
              </h1>
              <p style="margin:10px 0 0;font-size:15px;line-height:1.5;font-weight:600;color:#EAB344;">
                ${
                  summary.hasAbono
                    ? 'Tu abono fue registrado oficialmente en tu comprobante de pago.'
                    : 'Pago completo confirmado. Ya te encuentras dentro para tu próximo destino con la Tribu.'
                }
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <div style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:16px 20px;margin-bottom:18px;">
                <p style="margin:0 0 8px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                  Emisor / Obligado a facturar (RUT DIAN)
                </p>
                <p style="margin:0 0 4px;font-size:14px;font-weight:700;color:#FFFFFF;">
                  ${escapeEmailHtml(electronicInvoice.emitter.legalName)} · NIT ${escapeEmailHtml(
                    electronicInvoice.emitterNitWithDv
                  )}
                </p>
                <p style="margin:0 0 4px;font-size:12px;color:#C2CCC6;">
                  Nombre comercial: ${escapeEmailHtml(electronicInvoice.emitter.commercialName)}${
                    electronicInvoice.rntNumber ? ` · RNT ${escapeEmailHtml(electronicInvoice.rntNumber)}` : ''
                  } · CIIU ${escapeEmailHtml(electronicInvoice.emitter.ciiuCode)}
                </p>
                <p style="margin:0 0 4px;font-size:12px;color:#9AA59F;">
                  ${escapeEmailHtml(electronicInvoice.emitter.address)} · ${escapeEmailHtml(
                    electronicInvoice.emitter.city
                  )}, ${escapeEmailHtml(electronicInvoice.emitter.department)} · Tel. ${escapeEmailHtml(
                    electronicInvoice.emitter.phone
                  )}
                </p>
                ${
                  electronicInvoice.emitter.taxResponsibilities.trim()
                    ? `<p style="margin:0;font-size:12px;color:#3E9E6E;">${escapeEmailHtml(
                        electronicInvoice.emitter.taxResponsibilities
                      )}</p>`
                    : ''
                }
              </div>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0B0E0D;border:1px solid #2A4538;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
                <tr>
                  <td colspan="2" style="padding-bottom:10px;border-bottom:1px solid #232A27;">
                    <span style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#3E9E6E;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                      Comprobante de Pago · Resumen del viaje
                    </span>
                  </td>
                </tr>
                ${renderSummaryRow('Comprobante N.º', electronicInvoice.invoiceNumber, '#EAB344')}
                ${renderSummaryRow('Estado del pago', `${electronicInvoice.invoiceStatusBadge} (${reservation.paymentStatus})`, '#3E9E6E')}
                ${renderSummaryRow('Fecha y hora emisión', electronicInvoice.issueDateDisplay)}
                ${renderSummaryRow('Adquirente / Titular', electronicInvoice.customer.name, '#FFFFFF')}
                ${renderSummaryRow('Identificación adquirente', `${electronicInvoice.customer.documentType} ${electronicInvoice.customer.documentId}`)}
                ${renderSummaryRow('Código de pase QR', reservation.code, '#FFFFFF')}
                ${renderSummaryRow('Expedición / Destino', expedition?.title || reservation.expeditionTitle, '#FFFFFF')}
                ${renderSummaryRow('Fecha de salida', dateText)}
                ${renderSummaryRow('Punto de encuentro', expedition?.meetingPoint || reservation.meetingPoint)}
                ${renderSummaryRow('Cupos', spotsLabel)}
                ${renderSummaryRow('Forma y medio de pago', `${electronicInvoice.paymentForm} · ${electronicInvoice.paymentMeans}`)}
                ${renderSummaryRow('Tipo de pago registrado', kindLabel, '#3E9E6E')}
                ${renderSummaryRow('Monto verificado en este pago', formatCOP(verifiedAmount), '#3E9E6E')}
                ${latestEntry?.sentAt ? renderSummaryRow('Fecha envío del cliente', formatDisplayDateTime(latestEntry.sentAt)) : ''}
                ${latestEntry?.reference ? renderSummaryRow('Referencia / Comprobante', latestEntry.reference) : ''}
                ${renderSummaryRow('Subtotal bruto', formatCOP(electronicInvoice.grossSubtotalCOP))}
                ${electronicInvoice.discountBreakdown
                  .map((d) => renderSummaryRow(d.label, `-${formatCOP(d.amountCOP)}`))
                  .join('')}
                ${renderSummaryRow('Valor total comprobante', formatCOP(electronicInvoice.totalCOP), '#EAB344')}
                ${renderSummaryRow('Valor en letras', electronicInvoice.totalInWords)}
                ${renderSummaryRow('Total abonado acumulado', formatCOP(summary.paidAmountCOP), '#3E9E6E')}
                <tr>
                  <td style="padding:10px 0 0;font-size:13px;color:#9AA59F;">Saldo pendiente</td>
                  <td style="padding:10px 0 0;font-size:14px;font-weight:700;color:${
                    summary.remainingBalanceCOP > 0 ? '#EAB344' : '#3E9E6E'
                  };text-align:right;">
                    ${
                      summary.remainingBalanceCOP > 0
                        ? `${formatCOP(summary.remainingBalanceCOP)} (Vence ${escapeEmailHtml(summary.deadlineDateLabel)})`
                        : '$ 0 · Pagado en totalidad'
                    }
                  </td>
                </tr>
              </table>

              ${abonoDeadlineHtml}

              <div style="background-color:#13231B;border-left:3px solid #3E9E6E;border-radius:8px;padding:14px 16px;">
                <p style="margin:0;font-size:13px;line-height:1.6;color:#E4DFD3;">
                  Presenta tu pase QR <strong style="color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeEmailHtml(
                    reservation.code
                  )}</strong> o descarga tu Comprobante de Pago en PDF desde tu cuenta en <strong>Mi Tribu</strong> el día de la salida. ¡Nos vemos en la montaña!
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #232A27;background-color:#0B0E0D;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9AA59F;">
                ${escapeEmailHtml(electronicInvoice.emitter.legalName)} · NIT ${escapeEmailHtml(
                  electronicInvoice.emitterNitWithDv
                )} · ${escapeEmailHtml(brand)} · Pasto, Nariño
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${brand} — Comprobante de Pago ${electronicInvoice.invoiceNumber}`,
    `Emisor: ${electronicInvoice.emitter.legalName} · NIT ${electronicInvoice.emitterNitWithDv}`,
    `Dirección: ${electronicInvoice.emitter.address}, ${electronicInvoice.emitter.city}, ${electronicInvoice.emitter.department} · Tel: ${electronicInvoice.emitter.phone}`,
    electronicInvoice.emitter.taxResponsibilities.trim()
      ? `Responsabilidades: ${electronicInvoice.emitter.taxResponsibilities} · CIIU ${electronicInvoice.emitter.ciiuCode}`
      : `CIIU ${electronicInvoice.emitter.ciiuCode}`,
    '',
    `Hola ${reservation.fullName},`,
    `Tu pago fue verificado (${kindLabel}) por ${formatCOP(verifiedAmount)}. ¡Ya te encuentras dentro para tu próximo destino con la Tribu!`,
    '',
    `Comprobante de Pago N.º: ${electronicInvoice.invoiceNumber}`,
    `Estado: ${electronicInvoice.invoiceStatusBadge} (${reservation.paymentStatus})`,
    `Adquirente: ${electronicInvoice.customer.name} (${electronicInvoice.customer.documentType} ${electronicInvoice.customer.documentId})`,
    `Código de pase QR: ${reservation.code}`,
    `Expedición: ${expedition?.title || reservation.expeditionTitle}`,
    `Fecha de salida: ${dateText}`,
    `Punto de encuentro: ${expedition?.meetingPoint || reservation.meetingPoint}`,
    `Cupos: ${spotsLabel}`,
    latestEntry?.sentAt ? `Cuándo envió el pago: ${formatDisplayDateTime(latestEntry.sentAt)}` : '',
    `Subtotal bruto: ${formatCOP(electronicInvoice.grossSubtotalCOP)}`,
    ...(electronicInvoice.totalDiscountCOP > 0
      ? [`Descuentos aplicados: -${formatCOP(electronicInvoice.totalDiscountCOP)}`]
      : []),
    `Total comprobante: ${formatCOP(electronicInvoice.totalCOP)} (${electronicInvoice.totalInWords})`,
    `Total abonado acumulado: ${formatCOP(summary.paidAmountCOP)}`,
    `Saldo pendiente: ${
      summary.remainingBalanceCOP > 0
        ? `${formatCOP(summary.remainingBalanceCOP)} (Fecha límite 5 días antes: ${summary.deadlineDateLabel})`
        : '$0 · Pagado en totalidad'
    }`,
    summary.hasAbono
      ? `Importante: una semana (8 días) antes del evento te recordaremos completar el saldo; si pasa la fecha límite del ${summary.deadlineDateLabel} (5 días antes del evento) perderías tu cupo.`
      : '',
    '',
    `${brand} · Pasto, Nariño`,
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text, previewText };
}

export function buildPaymentNotFoundEmail(params: {
  reservation: Reservation;
  reason?: string;
  latestEntry?: ReservationPaymentEntry | null;
  brandName?: string;
}): BuiltTransactionalEmail {
  const { reservation, reason, latestEntry } = params;
  const brand = String(params.brandName || 'Nariño Tribu').trim() || 'Nariño Tribu';
  const firstName = getFirstName(reservation.fullName);
  const dateText = formatReservationDate(reservation);
  const reasonText =
    String(reason || '').trim() ||
    latestEntry?.note ||
    'El pago reportado no aparece reflejado en nuestras cuentas bancarias.';

  const subject = `Pago no encontrado / Reserva cancelada ${reservation.code} · ${reservation.expeditionTitle}`;
  const previewText = `No pudimos confirmar tu pago para ${reservation.code} (${reservation.expeditionTitle}), por lo que la reserva fue cancelada y los cupos quedaron liberados.`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070908;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F3EFE6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070908;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#121715;border:1px solid #5B2323;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #3C1C1C;background-color:#1F1010;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#F87171;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                ${escapeEmailHtml(brand)} · Notificación de Cancelación
              </p>
              <h1 style="margin:0;font-size:23px;line-height:1.25;font-weight:700;color:#FFFFFF;">
                No existe el pago · Reserva cancelada
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#F3EFE6;">
                Hola <strong style="color:#FFFFFF;">${escapeEmailHtml(firstName)}</strong>, revisamos tu reserva <strong style="color:#EAB344;">${escapeEmailHtml(
                  reservation.code
                )}</strong> para <strong style="color:#FFFFFF;">${escapeEmailHtml(
                  reservation.expeditionTitle
                )}</strong> (${escapeEmailHtml(dateText)}), pero no encontramos el pago en nuestras cuentas.
              </p>
              <div style="background-color:#1C1212;border-left:3px solid #F87171;border-radius:8px;padding:14px 16px;margin-bottom:20px;">
                <p style="margin:0;font-size:13px;line-height:1.55;color:#FCA5A5;">
                  <strong>Motivo registrado:</strong> ${escapeEmailHtml(reasonText)}
                </p>
              </div>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#C2CCC6;">
                Por este motivo la reserva pasó a estado <strong>Cancelada</strong> y los cupos quedaron liberados. Si consideras que se trata de un error o enviaste la transferencia desde otra cuenta, escríbenos por WhatsApp o en Soporte Tribu con el comprobante para ayudarte de inmediato.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #232A27;background-color:#0B0E0D;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9AA59F;">
                ${escapeEmailHtml(brand)} · Pasto, Nariño
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${brand} — Pago no encontrado / Reserva cancelada`,
    '',
    `Hola ${reservation.fullName},`,
    `Al validar tu reserva ${reservation.code} para ${reservation.expeditionTitle} (${dateText}), el pago reportado no existe en nuestras cuentas.`,
    `Motivo: ${reasonText}`,
    '',
    'La reserva ha sido cancelada y los cupos quedaron liberados. Si realizaste el pago, contáctanos por WhatsApp o Soporte Tribu con tu comprobante.',
    '',
    `${brand} · Pasto, Nariño`,
  ].join('\n');

  return { subject, html, text, previewText };
}

export function buildAbono8DayReminderEmail(params: {
  reservation: Reservation;
  summary?: ReservationPaymentSummary;
  brandName?: string;
  todayISO?: string;
}): BuiltTransactionalEmail {
  const { reservation, todayISO } = params;
  const summary = params.summary || computeReservationPaymentSummary(reservation, todayISO);
  const brand = String(params.brandName || 'Nariño Tribu').trim() || 'Nariño Tribu';
  const firstName = getFirstName(reservation.fullName);
  const dateText = formatReservationDate(reservation);
  const daysText =
    summary.daysUntilEvent !== null
      ? summary.daysUntilEvent === 0
        ? 'hoy'
        : `en ${summary.daysUntilEvent} ${summary.daysUntilEvent === 1 ? 'día' : 'días'}`
      : 'en menos de 8 días';

  const subject = `Recordatorio importante: completa tu pago (${daysText}) · ${reservation.expeditionTitle}`;
  const previewText = `Tienes un saldo pendiente de ${formatCOP(
    summary.remainingBalanceCOP
  )} para ${reservation.expeditionTitle}. Fecha límite: ${summary.deadlineDateLabel} (5 días antes del evento) o perderás tu cupo.`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070908;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F3EFE6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070908;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#121715;border:1px solid #D99B26;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #3A2E14;background-color:#221A0B;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                ${escapeEmailHtml(brand)} · Recordatorio 8 Días Antes
              </p>
              <h1 style="margin:0;font-size:23px;line-height:1.25;font-weight:700;color:#FFFFFF;">
                ¡Falta poco para tu viaje, ${escapeEmailHtml(firstName)}!
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#F3EFE6;">
                Tu salida a <strong style="color:#FFFFFF;">${escapeEmailHtml(
                  reservation.expeditionTitle
                )}</strong> (${escapeEmailHtml(dateText)}) es <strong>${escapeEmailHtml(daysText)}</strong>. Actualmente registras un abono parcial y tienes saldo pendiente para completar el viaje.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0B0E0D;border:1px solid #3A2E14;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
                ${renderSummaryRow('Código de reserva', reservation.code, '#EAB344')}
                ${renderSummaryRow('Valor total del viaje', formatCOP(summary.totalCOP), '#FFFFFF')}
                ${renderSummaryRow('Total abonado verificado', formatCOP(summary.paidAmountCOP), '#3E9E6E')}
                ${renderSummaryRow('Saldo pendiente por pagar', formatCOP(summary.remainingBalanceCOP), '#EAB344')}
                <tr>
                  <td style="padding:10px 0 0;font-size:13px;color:#9AA59F;">Fecha límite máxima</td>
                  <td style="padding:10px 0 0;font-size:14px;font-weight:700;color:#F87171;text-align:right;">
                    ${escapeEmailHtml(summary.deadlineDateLabel)} (5 días antes)
                  </td>
                </tr>
              </table>

              <div style="background-color:#2A1414;border-left:3px solid #F87171;border-radius:8px;padding:14px 16px;margin-bottom:18px;">
                <p style="margin:0;font-size:13px;line-height:1.6;color:#FECACA;">
                  <strong>Importante:</strong> Si pasa la fecha límite del <strong>${escapeEmailHtml(
                    summary.deadlineDateLabel
                  )}</strong> (5 días antes del evento) sin completar el pago de tu viaje, <strong>perderías tu cupo</strong>.
                </p>
              </div>

              <p style="margin:0;font-size:13px;line-height:1.6;color:#C2CCC6;">
                ${escapeEmailHtml(PAYMENT_TRANSFER_ACCOUNT.summaryText)} Sube tu comprobante desde <strong>Mi Tribu</strong> o envíalo en <strong>Soporte Tribu</strong>.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #232A27;background-color:#0B0E0D;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9AA59F;">
                ${escapeEmailHtml(brand)} · Pasto, Nariño
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${brand} — Recordatorio de saldo pendiente (8 días antes)`,
    '',
    `Hola ${reservation.fullName},`,
    `Tu viaje ${reservation.expeditionTitle} (${dateText}) es ${daysText}.`,
    `Total del viaje: ${formatCOP(summary.totalCOP)}`,
    `Total abonado: ${formatCOP(summary.paidAmountCOP)}`,
    `Saldo pendiente: ${formatCOP(summary.remainingBalanceCOP)}`,
    '',
    `IMPORTANTE: Debes terminar de pagar tu viaje antes del ${summary.deadlineDateLabel} (5 días antes del evento). Si pasa esa fecha límite perderías tu cupo.`,
    '',
    PAYMENT_TRANSFER_ACCOUNT.summaryText,
    `${brand} · Pasto, Nariño`,
  ].join('\n');

  return { subject, html, text, previewText };
}

export function buildOrderPaymentVerifiedEmail(params: {
  order: Order;
  brandName?: string;
  siteConfig?: Partial<SiteConfig> | null;
}): BuiltTransactionalEmail {
  const { order, siteConfig } = params;
  const brand =
    String(params.brandName || siteConfig?.brandName || 'Nariño Tribu').trim() || 'Nariño Tribu';
  const firstName = getFirstName(order.customerName);
  const electronicInvoice = buildOrderElectronicInvoice(order, {
    siteConfig: siteConfig || { brandName: brand },
  });

  const subject = `Tu pago fue verificado · Comprobante de Pago ${electronicInvoice.invoiceNumber} · Pedido ${order.orderNumber}`;
  const previewText = `Comprobante de Pago ${electronicInvoice.invoiceNumber}: verificamos el pago de tu pedido ${order.orderNumber} por ${formatCOP(
    electronicInvoice.totalCOP
  )}.`;

  const itemsHtml = order.items
    .map(
      (it) =>
        `<li style="margin:0 0 6px;font-size:13px;line-height:1.5;color:#E4DFD3;">
          ${escapeEmailHtml(`${it.quantity}× ${it.name}`)}${
          it.variant ? ` (${escapeEmailHtml(it.variant)})` : ''
        } — <strong style="color:#FFFFFF;">${escapeEmailHtml(
          formatCOP(it.priceCOP * it.quantity)
        )}</strong>
        </li>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070908;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F3EFE6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070908;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background-color:#121715;border:1px solid #2A4538;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:30px 32px 22px;border-bottom:1px solid #23382E;background-color:#0E1B15;">
              <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#3E9E6E;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                ${escapeEmailHtml(brand)} · Comprobante de Pago ${escapeEmailHtml(electronicInvoice.invoiceNumber)}
              </p>
              <h1 style="margin:0;font-size:25px;line-height:1.25;font-weight:700;color:#FFFFFF;">
                ¡Tu pago fue verificado, ${escapeEmailHtml(firstName)}!
              </h1>
              <p style="margin:10px 0 0;font-size:15px;line-height:1.5;font-weight:600;color:#EAB344;">
                Confirmamos el pago de tu pedido ${escapeEmailHtml(order.orderNumber)} en la tienda oficial.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <div style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:16px 20px;margin-bottom:18px;">
                <p style="margin:0 0 8px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                  Emisor / Obligado a facturar (RUT DIAN)
                </p>
                <p style="margin:0 0 4px;font-size:14px;font-weight:700;color:#FFFFFF;">
                  ${escapeEmailHtml(electronicInvoice.emitter.legalName)} · NIT ${escapeEmailHtml(
                    electronicInvoice.emitterNitWithDv
                  )}
                </p>
                <p style="margin:0 0 4px;font-size:12px;color:#C2CCC6;">
                  ${escapeEmailHtml(electronicInvoice.emitter.address)} · ${escapeEmailHtml(
                    electronicInvoice.emitter.city
                  )}, ${escapeEmailHtml(electronicInvoice.emitter.department)} · Tel. ${escapeEmailHtml(
                    electronicInvoice.emitter.phone
                  )}
                </p>
                ${
                  electronicInvoice.emitter.taxResponsibilities.trim()
                    ? `<p style="margin:0;font-size:12px;color:#3E9E6E;">${escapeEmailHtml(
                        electronicInvoice.emitter.taxResponsibilities
                      )}</p>`
                    : ''
                }
              </div>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0B0E0D;border:1px solid #2A4538;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
                ${renderSummaryRow('Comprobante N.º', electronicInvoice.invoiceNumber, '#EAB344')}
                ${renderSummaryRow('Pedido', order.orderNumber, '#FFFFFF')}
                ${renderSummaryRow('Adquirente', electronicInvoice.customer.name, '#FFFFFF')}
                ${renderSummaryRow('Destino envío', `${order.address}, ${order.city}`)}
                ${renderSummaryRow('Método de pago', order.paymentMethod)}
                ${renderSummaryRow('Valor total comprobante', formatCOP(electronicInvoice.totalCOP), '#EAB344')}
                ${renderSummaryRow('Valor en letras', electronicInvoice.totalInWords)}
              </table>

              <div style="background-color:#0B0E0D;border:1px solid #27302C;border-radius:12px;padding:16px 20px;margin-bottom:18px;">
                <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#EAB344;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
                  Productos incluidos (${order.items.length})
                </p>
                <ul style="margin:0;padding-left:18px;">${itemsHtml}</ul>
              </div>

              <p style="margin:0;font-size:13px;line-height:1.6;color:#C2CCC6;">
                Ya puedes descargar tu Comprobante de Pago en PDF desde tu historial de pedidos en <strong>Mi Tribu</strong>.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${brand} — Comprobante de Pago ${electronicInvoice.invoiceNumber}`,
    `Emisor: ${electronicInvoice.emitter.legalName} · NIT ${electronicInvoice.emitterNitWithDv}`,
    `Dirección: ${electronicInvoice.emitter.address}, ${electronicInvoice.emitter.city}, ${electronicInvoice.emitter.department}`,
    '',
    `Hola ${order.customerName},`,
    `Verificamos el pago de tu pedido ${order.orderNumber} por ${formatCOP(electronicInvoice.totalCOP)}.`,
    ...order.items.map(
      (it) => `- ${it.quantity}x ${it.name}${it.variant ? ` (${it.variant})` : ''}: ${formatCOP(it.priceCOP * it.quantity)}`
    ),
    '',
    'Descarga tu comprobante de pago en PDF desde Mi Tribu.',
  ].join('\n');

  return { subject, html, text, previewText };
}

