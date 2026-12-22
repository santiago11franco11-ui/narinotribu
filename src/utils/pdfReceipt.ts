import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  buildReservationQrValue,
  CANCELLATION_POLICY_SUMMARY,
  formatCOP,
  formatDepartureDisplayDate,
} from './tribuLogic';
import {
  buildOrderElectronicInvoice,
  buildReservationElectronicInvoice,
  type ElectronicInvoiceDocumentData,
} from './electronicInvoice';
import {
  computeReservationPaymentSummary,
  formatPaymentKindLabel,
  formatPaymentOrderLabel,
} from './paymentLedger';
import type { Order, Reservation, SiteConfig } from '../types/tribu';

function formatSafePdfDateTime(raw?: string | null, dateOnly = false): string {
  const clean = String(raw || '').trim();
  if (!clean) return '—';
  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return clean;
  return dateOnly
    ? parsed.toLocaleDateString('es-CO')
    : parsed.toLocaleString('es-CO');
}

function sanitizeFileSegment(raw: string): string {
  return (
    String(raw || 'comprobante')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'comprobante'
  );
}

async function generateQrPngDataUrl(value: string, light = '#F3EFE6'): Promise<string | null> {
  const clean = String(value || '').trim();
  if (!clean) return null;
  try {
    return await QRCode.toDataURL(clean, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0E0D',
        light,
      },
    });
  } catch {
    return null;
  }
}

const MARGIN_X = 14;
const CONTENT_WIDTH = 210 - MARGIN_X * 2; // 182 mm on A4 portrait
const SAFE_BOTTOM_RESERVATION = 247;
const SAFE_BOTTOM_ORDER = 266;

function drawInvoiceHeader(doc: jsPDF, invoice: ElectronicInvoiceDocumentData): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Dark obsidian header band
  doc.setFillColor(11, 14, 13);
  doc.rect(0, 0, pageWidth, 43, 'F');
  // Gold bottom accent strip
  doc.setFillColor(217, 155, 38);
  doc.rect(0, 43, pageWidth, 1.4, 'F');

  const leftHeaderMaxW = 122;
  doc.setTextColor(234, 179, 68);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  const cleanRnt = invoice.rntNumber.replace(/^RNT\s*/i, '').trim();
  const brandTitle = cleanRnt
    ? `${invoice.emitter.commercialName.toUpperCase()}  ·  RNT ${cleanRnt}`
    : invoice.emitter.commercialName.toUpperCase();
  doc.text(doc.splitTextToSize(brandTitle, leftHeaderMaxW)[0] || brandTitle, MARGIN_X, 12);

  const showSeparateLegalName =
    Boolean(invoice.emitter.legalName) &&
    invoice.emitter.legalName.trim().toUpperCase() !==
      invoice.emitter.commercialName.trim().toUpperCase();
  let emitterY = 18;
  if (showSeparateLegalName) {
    doc.setTextColor(248, 245, 238);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(
      doc.splitTextToSize(invoice.emitter.legalName, leftHeaderMaxW)[0] || invoice.emitter.legalName,
      MARGIN_X,
      17.4
    );
    emitterY = 22.4;
  }

  doc.setTextColor(200, 207, 203);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const emitterMetaLine = invoice.emitter.taxpayerType
    ? `NIT ${invoice.emitterNitWithDv}  ·  ${invoice.emitter.taxpayerType}  ·  CIIU ${invoice.emitter.ciiuCode}`
    : `NIT ${invoice.emitterNitWithDv}  ·  CIIU ${invoice.emitter.ciiuCode}`;
  doc.text(doc.splitTextToSize(emitterMetaLine, leftHeaderMaxW)[0] || emitterMetaLine, MARGIN_X, emitterY);
  doc.text(
    doc.splitTextToSize(
      `${invoice.emitter.address} · ${invoice.emitter.city}, ${invoice.emitter.department} — ${invoice.emitter.country}`,
      leftHeaderMaxW
    )[0] || `${invoice.emitter.address} · ${invoice.emitter.city}, ${invoice.emitter.department}`,
    MARGIN_X,
    emitterY + 4.8
  );
  doc.text(
    doc.splitTextToSize(
      `Tel: ${invoice.emitter.phone}  ·  Correo: ${invoice.emitter.email}`,
      leftHeaderMaxW
    )[0] || `Tel: ${invoice.emitter.phone}  ·  Correo: ${invoice.emitter.email}`,
    MARGIN_X,
    emitterY + 9.6
  );

  if (invoice.emitter.taxResponsibilities.trim()) {
    doc.setTextColor(234, 179, 68);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.text(
      doc.splitTextToSize(invoice.emitter.taxResponsibilities, leftHeaderMaxW)[0] ||
        invoice.emitter.taxResponsibilities,
      MARGIN_X,
      emitterY + 14.8
    );
  }

  // Right-side yellow invoice label and sequential number (no enclosing box)
  const displayInvoiceSeq = invoice.invoiceSequenceNumber || 'Pendiente';
  doc.setTextColor(234, 179, 68);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('NÚMERO DE FACTURA', pageWidth - MARGIN_X, 17.5, { align: 'right' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(17.5);
  doc.text(displayInvoiceSeq, pageWidth - MARGIN_X, 26.5, { align: 'right' });
}

function drawContinuationHeader(doc: jsPDF, invoice: ElectronicInvoiceDocumentData): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(11, 14, 13);
  doc.rect(0, 0, pageWidth, 18, 'F');
  doc.setFillColor(217, 155, 38);
  doc.rect(0, 18, pageWidth, 1, 'F');

  doc.setTextColor(234, 179, 68);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const seqSuffix = invoice.invoiceSequenceNumber
    ? `N.º ${invoice.invoiceSequenceNumber}`
    : `N.º ${invoice.invoiceNumber}`;
  doc.text(
    `${invoice.emitter.commercialName.toUpperCase()} · ${invoice.documentTypeLabel} ${seqSuffix}`,
    MARGIN_X,
    11.5
  );
  doc.setTextColor(210, 215, 212);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`NIT ${invoice.emitterNitWithDv}`, pageWidth - MARGIN_X, 11.5, { align: 'right' });
}

function drawFooterOnAllPages(
  doc: jsPDF,
  invoice: ElectronicInvoiceDocumentData,
  policyText?: string
): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerTop = pageHeight - 28;

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    if (policyText && p === totalPages) {
      doc.setFillColor(248, 244, 235);
      doc.setDrawColor(217, 155, 38);
      doc.setLineWidth(0.35);
      doc.roundedRect(MARGIN_X, footerTop - 16, CONTENT_WIDTH, 15, 2, 2, 'FD');

      doc.setTextColor(140, 96, 16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.text('POLÍTICA DE CANCELACIONES Y REEMBOLSO:', MARGIN_X + 4, footerTop - 11);

      doc.setTextColor(55, 62, 58);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      const wrapped = doc.splitTextToSize(policyText, CONTENT_WIDTH - 8);
      doc.text(wrapped.slice(0, 2), MARGIN_X + 4, footerTop - 6.3);
    }

    doc.setDrawColor(215, 220, 217);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, pageHeight - 10.5, pageWidth - MARGIN_X, pageHeight - 10.5);

    doc.setTextColor(102, 110, 106);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      `${invoice.emitter.legalName} · NIT ${invoice.emitterNitWithDv} · ${invoice.emitter.address} · ${invoice.emitter.city}, ${invoice.emitter.department}`,
      MARGIN_X,
      pageHeight - 5.5
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - MARGIN_X, pageHeight - 5.5, {
      align: 'right',
    });
  }
}

function drawPartiesAndQr(params: {
  doc: jsPDF;
  invoice: ElectronicInvoiceDocumentData;
  qrPng: string | null;
  qrCodeLabel: string;
  qrCaption: string;
  serviceSubtitleLines: Array<[string, string]>;
  startY: number;
}): number {
  const { doc, invoice, qrPng, qrCodeLabel, qrCaption, serviceSubtitleLines, startY } = params;
  const pageWidth = doc.internal.pageSize.getWidth();
  const qrBoxW = 39;
  const leftW = CONTENT_WIDTH - qrBoxW - 5;

  // Customer / Adquirente box
  doc.setFillColor(248, 249, 248);
  doc.setDrawColor(214, 219, 216);
  doc.setLineWidth(0.35);
  const custHeight = 29;
  doc.roundedRect(MARGIN_X, startY, leftW, custHeight, 2, 2, 'FD');

  doc.setTextColor(140, 96, 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.text('ADQUIRENTE / CLIENTE', MARGIN_X + 3.5, startY + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 20, 18);
  const custName = doc.splitTextToSize(invoice.customer.name, leftW - 7)[0] || invoice.customer.name;
  doc.text(custName, MARGIN_X + 3.5, startY + 10.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(60, 68, 64);
  doc.text(
    `Identificación: ${invoice.customer.documentType} ${invoice.customer.documentId}   ·   Régimen: ${invoice.customer.taxRegime}`,
    MARGIN_X + 3.5,
    startY + 15
  );
  doc.text(
    `Correo: ${invoice.customer.email}   ·   Tel.: ${invoice.customer.phone}`,
    MARGIN_X + 3.5,
    startY + 19.8
  );
  doc.text(
    doc.splitTextToSize(`Dirección / Ciudad: ${invoice.customer.address}`, leftW - 7)[0] ||
      invoice.customer.address,
    MARGIN_X + 3.5,
    startY + 24.6
  );

  // Service / Event summary box right beneath Customer
  const svcY = startY + custHeight + 3;
  const svcHeight = Math.max(15, serviceSubtitleLines.length * 4.8 + 7);
  doc.setFillColor(251, 250, 246);
  doc.setDrawColor(225, 217, 198);
  doc.roundedRect(MARGIN_X, svcY, leftW, svcHeight, 2, 2, 'FD');

  let sy = svcY + 5;
  for (const [label, value] of serviceSubtitleLines) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(95, 104, 100);
    doc.text(`${label}:`, MARGIN_X + 3.5, sy);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(20, 24, 22);
    const valLine = doc.splitTextToSize(value, leftW - 36)[0] || value;
    doc.text(valLine, MARGIN_X + 34, sy);
    sy += 4.8;
  }

  // Right QR card
  const qrX = pageWidth - MARGIN_X - qrBoxW;
  const qrCardH = Math.max(custHeight + 3 + svcHeight, qrBoxW + 17);
  doc.setFillColor(243, 239, 230);
  doc.setDrawColor(217, 155, 38);
  doc.setLineWidth(0.45);
  doc.roundedRect(qrX, startY, qrBoxW, qrCardH, 2.2, 2.2, 'FD');

  const imgSize = qrBoxW - 6;
  if (qrPng) {
    doc.addImage(qrPng, 'PNG', qrX + 3, startY + 2.5, imgSize, imgSize);
  }
  doc.setTextColor(11, 14, 13);
  doc.setFont('courier', 'bold');
  doc.setFontSize(7);
  doc.text(
    doc.splitTextToSize(qrCodeLabel, qrBoxW - 4)[0] || qrCodeLabel,
    qrX + qrBoxW / 2,
    startY + imgSize + 6.2,
    { align: 'center' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(90, 96, 92);
  doc.text(qrCaption, qrX + qrBoxW / 2, startY + imgSize + 9.8, { align: 'center' });

  // Payment status badge inside the QR payment box
  const statusText = invoice.invoiceStatusBadge || '';
  if (statusText) {
    const isPaidBadge = /VALIDADO|PAGAD/i.test(statusText);
    const isCancelBadge = /ANULAD|CANCELAD/i.test(statusText);
    const pillW = qrBoxW - 4;
    const pillH = 4.8;
    const pillX = qrX + 2;
    const pillY = startY + qrCardH - pillH - 2;
    if (isPaidBadge) {
      doc.setFillColor(220, 244, 231);
      doc.setDrawColor(62, 158, 110);
      doc.setTextColor(19, 111, 71);
    } else if (isCancelBadge) {
      doc.setFillColor(253, 232, 232);
      doc.setDrawColor(200, 75, 70);
      doc.setTextColor(150, 35, 32);
    } else {
      doc.setFillColor(248, 240, 218);
      doc.setDrawColor(217, 155, 38);
      doc.setTextColor(140, 96, 16);
    }
    doc.setLineWidth(0.25);
    doc.roundedRect(pillX, pillY, pillW, pillH, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.text(
      doc.splitTextToSize(statusText, pillW - 2)[0] || statusText,
      qrX + qrBoxW / 2,
      pillY + 3.3,
      { align: 'center' }
    );
  }

  return startY + qrCardH + 3.5;
}

function drawDianResolutionBar(
  doc: jsPDF,
  invoice: ElectronicInvoiceDocumentData,
  y: number
): number {
  doc.setFillColor(238, 241, 239);
  doc.setDrawColor(210, 216, 213);
  doc.setLineWidth(0.25);
  const lines = doc.splitTextToSize(invoice.dianResolutionSummary, CONTENT_WIDTH - 8);
  const barH = Math.max(7.5, lines.length * 4 + 3.5);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, barH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(45, 54, 50);
  doc.text(lines, MARGIN_X + 4, y + 4.7);
  return y + barH + 4;
}

function drawInvoiceItemsTable(params: {
  doc: jsPDF;
  invoice: ElectronicInvoiceDocumentData;
  startY: number;
  safeBottomY: number;
}): number {
  const { doc, invoice, safeBottomY } = params;
  let y = params.startY;
  const pageWidth = doc.internal.pageSize.getWidth();

  const drawTableHeader = (headerY: number) => {
    doc.setFillColor(20, 26, 23);
    doc.rect(MARGIN_X, headerY, CONTENT_WIDTH, 6.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(243, 239, 230);
    doc.text('CÓD.', MARGIN_X + 2.5, headerY + 4.6);
    doc.text('DESCRIPCIÓN DEL SERVICIO / ÍTEM', MARGIN_X + 25, headerY + 4.6);
    doc.text('CANT.', MARGIN_X + 115, headerY + 4.6, { align: 'right' });
    doc.text('VR. UNIT.', MARGIN_X + 137, headerY + 4.6, { align: 'right' });
    doc.text('DCTO.', MARGIN_X + 157, headerY + 4.6, { align: 'right' });
    doc.text('TOTAL', pageWidth - MARGIN_X - 2.5, headerY + 4.6, { align: 'right' });
    return headerY + 6.8;
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 14, 13);
  doc.text('DETALLE DE SERVICIOS / ÍTEMS', MARGIN_X, y);
  y += 3;
  y = drawTableHeader(y);

  for (const line of invoice.lines) {
    const descLines = doc.splitTextToSize(line.description, 78);
    const rowH = Math.max(7.5, descLines.length * 4 + 3.2);
    if (y + rowH > safeBottomY) {
      doc.addPage();
      drawContinuationHeader(doc, invoice);
      y = drawTableHeader(24);
    }

    doc.setDrawColor(225, 229, 227);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, y + rowH, pageWidth - MARGIN_X, y + rowH);

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(60, 68, 64);
    doc.text(line.code.slice(0, 12), MARGIN_X + 2.5, y + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(20, 24, 22);
    doc.text(descLines, MARGIN_X + 25, y + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.text(String(line.quantity), MARGIN_X + 115, y + 4.5, { align: 'right' });
    doc.text(formatCOP(line.unitPriceCOP), MARGIN_X + 137, y + 4.5, { align: 'right' });
    doc.text(
      line.discountCOP > 0 ? `-${formatCOP(line.discountCOP)}` : '$ 0',
      MARGIN_X + 157,
      y + 4.5,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'bold');
    doc.text(formatCOP(line.lineTotalCOP), pageWidth - MARGIN_X - 2.5, y + 4.5, {
      align: 'right',
    });

    y += rowH;
  }

  return y + 4;
}

function drawFiscalSummaryAndCufe(params: {
  doc: jsPDF;
  invoice: ElectronicInvoiceDocumentData;
  startY: number;
  safeBottomY: number;
  receiptAttachmentName?: string;
  receiptValidationLines?: string[];
}): number {
  const {
    doc,
    invoice,
    safeBottomY,
    receiptAttachmentName,
    receiptValidationLines,
  } = params;
  let y = params.startY;
  const pageWidth = doc.internal.pageSize.getWidth();

  // Build summary right column lines (without IVA)
  const rightRows: Array<{ label: string; value: string; total?: boolean; muted?: boolean }> = [
    { label: 'Subtotal Bruto', value: formatCOP(invoice.grossSubtotalCOP) },
  ];
  for (const disc of invoice.discountBreakdown) {
    rightRows.push({
      label: disc.label,
      value: `-${formatCOP(disc.amountCOP)}`,
      muted: true,
    });
  }
  rightRows.push({ label: 'TOTAL COMPROBANTE', value: formatCOP(invoice.totalCOP), total: true });

  const rightBoxH = rightRows.length * 5.8 + 8;

  // Left payment & words column
  const leftColW = 96;
  const rightColW = CONTENT_WIDTH - leftColW - 4; // 82 mm
  const rightColX = MARGIN_X + leftColW + 4;

  const wordsLines = doc.splitTextToSize(`SON: ${invoice.totalInWords}`, leftColW - 6);
  const vatLines = invoice.legalVatNote
    ? doc.splitTextToSize(invoice.legalVatNote, leftColW - 6)
    : [];
  const paymentDetailLines: string[] = [
    `Forma de pago: ${invoice.paymentForm} · Vence: ${invoice.dueDateISO}`,
    `Medio de pago: ${invoice.paymentMeans}`,
    `Total abonado / recaudado: ${formatCOP(invoice.paidAmountCOP)}`,
  ];
  if (invoice.remainingBalanceCOP > 0) {
    paymentDetailLines.push(
      `Saldo pendiente: ${formatCOP(invoice.remainingBalanceCOP)} (Límite 5 días antes)`
    );
  } else if (invoice.overpaidCOP > 0) {
    paymentDetailLines.push(
      `Saldo pendiente: $ 0 · Excedente registrado: ${formatCOP(invoice.overpaidCOP)}`
    );
  } else if (invoice.paidAmountCOP > 0) {
    paymentDetailLines.push('Saldo pendiente: $ 0 · Pago completo verificado');
  } else if (receiptValidationLines && receiptValidationLines.length > 0) {
    paymentDetailLines.push(...receiptValidationLines);
  }
  if (receiptAttachmentName) {
    paymentDetailLines.push(`Soporte adjunto: ${receiptAttachmentName}`);
  }

  const leftContentLines = wordsLines.length + paymentDetailLines.length + vatLines.length;
  const leftBoxH = Math.max(rightBoxH, leftContentLines * 4 + 10);
  const sectionH = Math.max(rightBoxH, leftBoxH);

  if (y + sectionH + 4 > safeBottomY) {
    doc.addPage();
    drawContinuationHeader(doc, invoice);
    y = 24;
  }

  // Draw Left info card
  doc.setFillColor(248, 249, 248);
  doc.setDrawColor(214, 219, 216);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN_X, y, leftColW, sectionH, 2, 2, 'FD');

  let ly = y + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 20, 18);
  doc.text(wordsLines, MARGIN_X + 3, ly);
  ly += wordsLines.length * 3.8 + 2.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(55, 62, 58);
  for (const pLine of paymentDetailLines) {
    const wrapped = doc.splitTextToSize(pLine, leftColW - 6);
    doc.text(wrapped, MARGIN_X + 3, ly);
    ly += wrapped.length * 3.7 + 0.6;
  }

  if (vatLines.length > 0) {
    ly += 1;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.8);
    doc.setTextColor(95, 104, 100);
    doc.text(vatLines, MARGIN_X + 3, ly);
  }

  // Draw Right fiscal totals card
  doc.setFillColor(248, 249, 248);
  doc.setDrawColor(214, 219, 216);
  doc.roundedRect(rightColX, y, rightColW, sectionH, 2, 2, 'FD');

  let ry = y + 5.8;
  for (const row of rightRows) {
    if (row.total) {
      doc.setFillColor(14, 19, 17);
      doc.roundedRect(rightColX + 2, ry - 4.2, rightColW - 4, 8, 1.4, 1.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(243, 239, 230);
      doc.text(row.label, rightColX + 4, ry + 1);
      doc.setTextColor(234, 179, 68);
      doc.text(row.value, pageWidth - MARGIN_X - 4, ry + 1, { align: 'right' });
      ry += 7;
    } else {
      doc.setFont('helvetica', row.muted ? 'normal' : 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(row.muted ? 110 : 58, row.muted ? 116 : 64, row.muted ? 112 : 61);
      const labelShort = doc.splitTextToSize(row.label, rightColW - 30)[0] || row.label;
      doc.text(labelShort, rightColX + 3.5, ry);
      doc.text(row.value, pageWidth - MARGIN_X - 3.5, ry, { align: 'right' });
      ry += 5.7;
    }
  }

  return y + sectionH + 4;
}

export async function buildReservationPdfDocument(
  reservation: Reservation,
  options?: {
    expeditionDateISO?: string;
    origin?: string;
    siteConfig?: Partial<SiteConfig> | null;
  }
): Promise<{
  doc: jsPDF;
  filename: string;
  qrValue: string;
  invoice: ElectronicInvoiceDocumentData;
}> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const origin =
    options?.origin !== undefined
      ? options.origin
      : typeof window !== 'undefined'
      ? window.location.origin
      : '';
  const qrValue = buildReservationQrValue(reservation.code, origin) || reservation.code;

  const invoice = buildReservationElectronicInvoice(reservation, {
    siteConfig: options?.siteConfig,
    expeditionDateISO: options?.expeditionDateISO,
    portalQrUrl: qrValue,
  });

  const portalQrPng = await generateQrPngDataUrl(qrValue, '#F3EFE6');

  drawInvoiceHeader(doc, invoice);

  const displayDate = formatDepartureDisplayDate(
    reservation.departureDateISO || options?.expeditionDateISO,
    reservation.dateLabel
  ).fullText;

  const paySummary = computeReservationPaymentSummary(reservation);
  const subtitleLines: Array<[string, string]> = [
    ['Expedición / Servicio', reservation.expeditionTitle],
    ['Fecha de salida', displayDate],
    ['Punto de encuentro', reservation.meetingPoint || 'Por confirmar con el líder de expedición'],
    [
      'Estado / Cupos',
      `${reservation.status} · Pago ${reservation.paymentStatus} · ${reservation.spots} ${
        reservation.spots === 1 ? 'cupo' : 'cupos'
      }`,
    ],
  ];
  if (reservation.emergencyPhone && reservation.emergencyPhone !== invoice.customer.phone) {
    subtitleLines.push(['Tel. emergencia', reservation.emergencyPhone]);
  }
  if (reservation.bookingFor === 'other' && reservation.bookedByName) {
    subtitleLines.push([
      'Comprador',
      `${reservation.bookedByName}${
        reservation.bookedByEmail ? ` (${reservation.bookedByEmail})` : ''
      }`,
    ]);
  }
  if (reservation.checkedIn) {
    subtitleLines.push([
      'Asistencia QR',
      `Asistió · Puesto asignado${
        reservation.checkedInAt ? ` (${formatSafePdfDateTime(reservation.checkedInAt)})` : ''
      }`,
    ]);
  }

  let y = drawPartiesAndQr({
    doc,
    invoice,
    qrPng: portalQrPng,
    qrCodeLabel: reservation.code,
    qrCaption: 'Pase Digital QR',
    serviceSubtitleLines: subtitleLines,
    startY: 47,
  });

  y = drawDianResolutionBar(doc, invoice, y);

  if (reservation.eventChangedAt) {
    const changeParts: string[] = [
      `Cambio de evento registrado${
        reservation.previousExpeditionTitle
          ? `: antes ${reservation.previousExpeditionTitle}${
              reservation.previousDateLabel ? ` (${reservation.previousDateLabel})` : ''
            }`
          : ''
      }`,
    ];
    if (reservation.balanceDueCOP && reservation.balanceDueCOP > 0) {
      changeParts.push(`Saldo restante tras cambio: ${formatCOP(reservation.balanceDueCOP)}`);
    } else if (reservation.forfeitedDifferenceCOP && reservation.forfeitedDifferenceCOP > 0) {
      changeParts.push(
        `Diferencia sin devolución: ${formatCOP(reservation.forfeitedDifferenceCOP)}`
      );
    }
    if (reservation.eventChangeNote) changeParts.push(reservation.eventChangeNote);
    const wrappedChange = doc.splitTextToSize(changeParts.join(' · '), CONTENT_WIDTH - 7);
    const boxH = Math.max(9, wrappedChange.length * 4 + 4.5);
    doc.setFillColor(248, 244, 235);
    doc.setDrawColor(217, 155, 38);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, boxH, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(140, 96, 16);
    doc.text(wrappedChange, MARGIN_X + 3.5, y + 5.2);
    y += boxH + 3;
  }

  if (reservation.paymentStatus === 'Reembolsado' || reservation.cancellationReason) {
    const statusParts: string[] = [];
    if (reservation.paymentStatus === 'Reembolsado') {
      statusParts.push(
        `Devolución registrada: ${formatCOP(reservation.refundAmountCOP || reservation.totalCOP)}${
          reservation.refundMethod ? ` (${reservation.refundMethod})` : ''
        }`
      );
      if (reservation.refundNote) statusParts.push(reservation.refundNote);
      if (reservation.refundedAt) {
        statusParts.push(`Fecha: ${formatSafePdfDateTime(reservation.refundedAt, true)}`);
      }
    }
    if (reservation.cancellationReason) {
      statusParts.push(`Motivo cancelación: ${reservation.cancellationReason}`);
    }
    const wrappedStatus = doc.splitTextToSize(statusParts.join(' · '), CONTENT_WIDTH - 7);
    const statusH = Math.max(9, wrappedStatus.length * 4 + 4.5);
    doc.setFillColor(253, 243, 242);
    doc.setDrawColor(220, 120, 115);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, statusH, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(135, 42, 38);
    doc.text(wrappedStatus, MARGIN_X + 3.5, y + 5.2);
    y += statusH + 3;
  }

  y = drawInvoiceItemsTable({
    doc,
    invoice,
    startY: y,
    safeBottomY: SAFE_BOTTOM_RESERVATION,
  });

  const receiptValidationLines: string[] = [];
  if (reservation.receiptValidation?.ok) {
    if (reservation.receiptValidation.remainingBalanceCOP > 0) {
      receiptValidationLines.push(
        `Comprobante recibido por ${formatCOP(reservation.receiptValidation.amountCOP)} · Faltante por pagar: ${formatCOP(reservation.receiptValidation.remainingBalanceCOP)} (Límite 5 días antes)`
      );
      receiptValidationLines.push('Muy pronto te llegará la factura, falta la verificación profunda.');
    } else {
      const extraCOP =
        reservation.receiptValidation.expectedTotalCOP > 0 &&
        reservation.receiptValidation.amountCOP >
          reservation.receiptValidation.expectedTotalCOP
          ? reservation.receiptValidation.amountCOP -
            reservation.receiptValidation.expectedTotalCOP
          : 0;
      if (extraCOP > 0) {
        receiptValidationLines.push(
          `Gracias por tu pago extra, estás donando ${formatCOP(extraCOP)}.`
        );
      }
      receiptValidationLines.push(
        'Tu pago está totalmente pagado. Muy pronto te llegará la factura, falta la verificación profunda.'
      );
    }
  }

  y = drawFiscalSummaryAndCufe({
    doc,
    invoice,
    startY: y,
    safeBottomY: SAFE_BOTTOM_RESERVATION,
    receiptAttachmentName: reservation.paymentReceiptName,
    receiptValidationLines,
  });

  if (paySummary.paymentEntries.length > 0) {
    const drawPayHeader = (headerY: number) => {
      doc.setFillColor(238, 241, 239);
      doc.rect(MARGIN_X, headerY, CONTENT_WIDTH, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(45, 54, 50);
      doc.text('Tipo', MARGIN_X + 3, headerY + 4.3);
      doc.text('Monto', MARGIN_X + 46, headerY + 4.3);
      doc.text('Referencia / Nota', MARGIN_X + 74, headerY + 4.3);
      doc.text('Fecha envío', pageWidth - MARGIN_X - 3, headerY + 4.3, { align: 'right' });
      return headerY + 6.2;
    };

    if (y + 18 > SAFE_BOTTOM_RESERVATION) {
      doc.addPage();
      drawContinuationHeader(doc, invoice);
      y = 24;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 14, 13);
    doc.text(
      `MOVIMIENTOS DE PAGO REGISTRADOS (${paySummary.paymentEntries.length})`,
      MARGIN_X,
      y
    );
    y += 3;
    y = drawPayHeader(y);

    for (let idx = 0; idx < paySummary.paymentEntries.length; idx++) {
      const entry = paySummary.paymentEntries[idx];
      if (y + 6.2 > SAFE_BOTTOM_RESERVATION) {
        doc.addPage();
        drawContinuationHeader(doc, invoice);
        y = drawPayHeader(24);
      }
      doc.setDrawColor(230, 233, 231);
      doc.line(MARGIN_X, y + 6, pageWidth - MARGIN_X, y + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(25, 30, 27);
      const ordText =
        entry.kind !== 'no_existe_cancelacion'
          ? `${formatPaymentOrderLabel(entry.paymentOrder || paySummary.paymentEntries.length - idx)} · `
          : '';
      const verText =
        entry.verificationStatus === 'Pendiente'
          ? ' [Pend.]'
          : entry.verificationStatus === 'Rechazado'
          ? ' [Rech.]'
          : '';
      const kindLabel =
        doc.splitTextToSize(`${ordText}${formatPaymentKindLabel(entry.kind)}${verText}`, 42)[0] ||
        '';
      doc.text(kindLabel, MARGIN_X + 3, y + 4.2);
      doc.text(formatCOP(entry.amountCOP), MARGIN_X + 46, y + 4.2);
      const refNote =
        [
          entry.paymentChannel || '',
          entry.reference ? `Ref: ${entry.reference}` : '',
          entry.extraDonationCOP && entry.extraDonationCOP > 0
            ? `Donacion extra: ${formatCOP(entry.extraDonationCOP)}`
            : '',
          entry.note || '',
        ]
          .filter(Boolean)
          .join(' · ') || '—';
      doc.text(doc.splitTextToSize(refNote, 62)[0] || refNote, MARGIN_X + 74, y + 4.2);
      const rawTs = entry.sentAt || (entry as { paidAt?: string }).paidAt || entry.recordedAt;
      doc.text(formatSafePdfDateTime(rawTs), pageWidth - MARGIN_X - 3, y + 4.2, {
        align: 'right',
      });
      y += 6.2;
    }
    y += 4;
  }

  drawFooterOnAllPages(doc, invoice, CANCELLATION_POLICY_SUMMARY);

  const filename = `Comprobante-${sanitizeFileSegment(reservation.code)}.pdf`;
  return { doc, filename, qrValue, invoice };
}

function triggerPdfBlobDownload(doc: jsPDF, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    doc.save(filename);
    return;
  }
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }, 15_000);
  } catch {
    doc.save(filename);
  }
}

export async function downloadReservationReceiptPdf(
  reservation: Reservation,
  options?: {
    expeditionDateISO?: string;
    origin?: string;
    siteConfig?: Partial<SiteConfig> | null;
  }
): Promise<string> {
  const { doc, filename } = await buildReservationPdfDocument(reservation, options);
  triggerPdfBlobDownload(doc, filename);
  return filename;
}

export async function buildOrderPdfDocument(
  order: Order,
  options?: { siteConfig?: Partial<SiteConfig> | null }
): Promise<{ doc: jsPDF; filename: string; invoice: ElectronicInvoiceDocumentData }> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const invoice = buildOrderElectronicInvoice(order, {
    siteConfig: options?.siteConfig,
  });

  const dianQrPng = await generateQrPngDataUrl(invoice.dianQrValue, '#F3EFE6');

  drawInvoiceHeader(doc, invoice);

  let y = drawPartiesAndQr({
    doc,
    invoice,
    qrPng: dianQrPng,
    qrCodeLabel: invoice.invoiceNumber,
    qrCaption: 'QR Comprobante',
    serviceSubtitleLines: [
      ['Pedido Tienda', order.orderNumber],
      ['Estado pedido', `${order.status} · Pago ${order.paymentStatus}`],
      ['Método de pago', order.paymentMethod],
      ['Destino de entrega', `${order.address}, ${order.city}`],
    ],
    startY: 47,
  });

  y = drawDianResolutionBar(doc, invoice, y);

  y = drawInvoiceItemsTable({
    doc,
    invoice,
    startY: y,
    safeBottomY: SAFE_BOTTOM_ORDER,
  });

  drawFiscalSummaryAndCufe({
    doc,
    invoice,
    startY: y,
    safeBottomY: SAFE_BOTTOM_ORDER,
  });

  drawFooterOnAllPages(doc, invoice);

  const filename = `Comprobante-Pedido-${sanitizeFileSegment(order.orderNumber)}.pdf`;
  return { doc, filename, invoice };
}

export async function downloadOrderReceiptPdf(
  order: Order,
  options?: { siteConfig?: Partial<SiteConfig> | null }
): Promise<string> {
  const { doc, filename } = await buildOrderPdfDocument(order, options);
  triggerPdfBlobDownload(doc, filename);
  return filename;
}
