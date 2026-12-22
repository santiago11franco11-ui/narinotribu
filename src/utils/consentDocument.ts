import { jsPDF } from 'jspdf';
import { sanitizeConsentSignatureDataUrl } from './tribuLogic';

export interface ConsentDocumentData {
  fullName: string;
  documentType?: string;
  documentId: string;
  documentIssuePlace: string;
  birthDate?: string;
  age?: number | string;
  email: string;
  phone: string;
  eps: string;
  bloodType?: string;
  medicalConditions?: string;
  emergencyContactName: string;
  emergencyPhone: string;
  city?: string;
  signedDateLabel?: string;
  signatureDataUrl?: string;
  /** When filled for a minor inside an event booking */
  isMinorMode?: boolean;
  minorFullName?: string;
  minorDocumentType?: string;
  minorDocumentId?: string;
  minorAge?: number | string;
  minorBirthDate?: string;
  minorEps?: string;
  eventTitle?: string;
}

export const CONSENT_DOCUMENT_TITLE =
  'CONSENTIMIENTO INFORMADO GENERAL, ASUNCIÓN DE RIESGOS Y EXONERACIÓN DE RESPONSABILIDAD';

export const CONSENT_DOCUMENT_ORG = 'NARIÑO TRIBU – RNT 299665';

export const CONSENT_INTRO_PARAGRAPH =
  'Yo, el/la suscrito(a), identificado(a) como aparece en el cuadro anterior, mayor de edad (o actuando en calidad de representante legal del menor relacionado al final de este documento), manifiesto de manera libre, voluntaria, expresa, informada y consciente que acepto en su totalidad los presentes términos, condiciones, políticas y cláusulas de asunción de riesgos establecidos por NARIÑO TRIBU (RNT 299665), aplicables a todas las actividades turísticas, recreativas, ecológicas y de aventura operadas o comercializadas por la empresa.';

export const CONSENT_HABEAS_DATA_TITLE =
  'AUTORIZACIÓN DE TRATAMIENTO DE DATOS PERSONALES (HÁBEAS DATA)';

export const CONSENT_HABEAS_DATA_PARAGRAPH =
  'En cumplimiento del artículo 15 de la Constitución Política de Colombia, la Ley 1581 de 2012, el Decreto 1377 de 2013, el Decreto Único Reglamentario 1074 de 2015 y demás normas concordantes, autorizo de manera previa, expresa, informada y voluntaria a NARIÑO TRIBU para recolectar, almacenar, usar, circular, actualizar y suprimir mis datos personales (incluyendo datos sensibles de salud estrictamente necesarios para la atención de emergencias) suministrados por medios físicos o virtuales. Esta información será utilizada exclusivamente para la gestión administrativa, contractual, operativa, comercial, promocional, de aseguramiento y de seguridad relacionada con los servicios prestados. Declaro conocer mis derechos a conocer, actualizar, rectificar y suprimir mis datos, así como revocar esta autorización conforme a los artículos 8 y 9 de la Ley 1581 de 2012, a través de los canales de atención dispuestos por la empresa.';

export interface ConsentClause {
  heading: string;
  body: string;
  bullets?: { label: string; text: string }[];
}

export const CONSENT_CLAUSES: readonly ConsentClause[] = [
  {
    heading: 'PRIMERO. Alcance General y Participación Voluntaria:',
    body: 'Declaro que participo de forma libre, voluntaria y sin coacción alguna en las actividades, recorridos, excursiones o expediciones programadas por NARIÑO TRIBU. Reconozco que el presente consentimiento tiene carácter general y multipropósito, siendo plenamente válido sin necesidad de especificar un destino único, para todo tipo de actividad ofrecida por la empresa, independientemente de su nivel de dificultad o riesgo, incluyendo pero sin limitarse a:',
    bullets: [
      {
        label: 'Actividades de bajo y moderado riesgo:',
        text: 'caminatas recreativas, senderismo, avistamiento, visitas a lagos, lagunas, cascadas, termales, miradores, fincas, recorridos culturales y turismo de naturaleza.',
      },
      {
        label: 'Actividades de turismo de aventura y alto riesgo:',
        text: 'torrentismo, rapel, escalada, senderismo de alta exigencia, alta montaña, expediciones a volcanes, travesías, campamento en entornos agrestes, actividades acuáticas y deportes extremos en general.',
      },
    ],
  },
  {
    heading: 'SEGUNDO. Información Clara y Conocimiento de Riesgos Inherentes:',
    body: 'En cumplimiento de la Ley 1480 de 2011 (Estatuto del Consumidor), reconozco que he recibido información clara, suficiente y comprensible sobre la naturaleza de las actividades al aire libre y de aventura. Entiendo y acepto que cualquier actividad en entornos naturales, urbanos o remotos —incluso aquellas consideradas de baja dificultad— conlleva riesgos inherentes, previsibles e imprevisibles que no pueden eliminarse por completo, tales como: caídas al mismo o distinto nivel, resbalones, golpes, esguinces, fracturas, heridas, inmersión o ahogamiento, cambios climáticos súbitos, tormentas eléctricas, hipotermia, insolación, deshidratación, mal de altura (soroche), actividad volcánica o geológica, deslizamientos de tierra o caída de rocas, contacto con fauna silvestre o flora urticante, extravío, dificultad de acceso para servicios de rescate en zonas remotas y demás eventos fortuitos o de fuerza mayor, los cuales pueden provocar lesiones físicas o psicológicas leves o graves, incapacidad temporal o permanente, e incluso la muerte.',
  },
  {
    heading: 'TERCERO. Asunción Exclusiva de Riesgos y Responsabilidad Personal:',
    body: 'En consecuencia, acepto participar bajo mi entera y propia responsabilidad, asumiendo de forma consciente, personal y directa todos los riesgos naturales, propios e inherentes a la actividad que realice, así como las consecuencias derivadas de caso fortuito, fuerza mayor o de mis propias acciones, omisiones o condición física. La presente asunción de riesgos no abarca conductas atribuibles a dolo, culpa grave o incumplimiento injustificado de obligaciones legales por parte de NARIÑO TRIBU, conforme a los artículos 1616 y 2341 del Código Civil Colombiano.',
  },
  {
    heading: 'CUARTO. Exoneración de Responsabilidad y Culpa Exclusiva del Participante:',
    body: 'Exonero de manera expresa a NARIÑO TRIBU, sus propietarios, representantes legales, líderes de expedición, instructores, operadores y personal colaborador de cualquier responsabilidad civil, penal, administrativa o económica por incidentes, accidentes, siniestros, lesiones, enfermedades sobrevinientes o fallecimiento que se produzcan con ocasión de: (a) los riesgos propios y naturales del entorno o de la actividad; (b) eventos de fuerza mayor o caso fortuito; (c) el ocultamiento o falsedad en la información médica suministrada; y (d) la imprudencia, negligencia, desacato de instrucciones o decisiones unilaterales del participante, siempre que la empresa haya actuado con la debida diligencia y conforme a la normatividad vigente. Esta cláusula se interpreta en armonía con la Constitución Política de Colombia, el Código Civil, la Ley 1480 de 2011, la Ley 300 de 1996 y la Ley 2068 de 2020, sin desconocer derechos irrenunciables del consumidor.',
  },
  {
    heading: 'QUINTO. Normas de Seguridad, Uso de Equipos y Prohibiciones:',
    body: 'Me comprometo a acatar estrictamente todas las indicaciones, protocolos y decisiones impartidas por los líderes de expedición y el personal autorizado, permanecer dentro de las rutas demarcadas, no ingresar a zonas restringidas y utilizar correctamente los equipos de seguridad suministrados o exigidos para cada modalidad. Reconozco que está estrictamente prohibido participar bajo los efectos del alcohol, sustancias psicoactivas o medicamentos que alteren mis capacidades físicas o cognitivas. Acepto que el incumplimiento de estas normas me hace exclusivamente responsable de cualquier perjuicio que sufra o cause a terceros, y faculta a NARIÑO TRIBU para suspender mi participación o retirarme de la actividad de forma inmediata sin lugar a reembolso.',
  },
  {
    heading: 'SEXTO. Estado de Salud, Aseguramiento y Autorización Médica de Emergencia:',
    body: 'Conforme al deber de autocuidado y responsabilidad personal (artículo 95 de la Constitución Política), declaro bajo la gravedad de juramento que me encuentro en condiciones físicas, mentales y de salud óptimas para realizar la actividad elegida, y que he informado veraz y previamente cualquier condición médica, lesión, cirugía, embarazo, alergia o limitación relevante. Declaro contar con afiliación activa a EPS o seguro de salud vigente. En caso de accidente, emergencia médica o imposibilidad para comunicar mis decisiones, autorizo expresamente a NARIÑO TRIBU y a su personal a prestar primeros auxilios y coordinar mi evacuación, rescate o traslado al centro asistencial más cercano. Asumo de manera personal todos los gastos médicos, hospitalarios, de rescate o transporte que no se encuentren cubiertos por la póliza de asistencia turística o mi seguro de salud.',
  },
  {
    heading: 'SÉPTIMO. Modificación, Reprogramación o Suspensión por Seguridad:',
    body: 'Acepto que NARIÑO TRIBU y sus líderes de expedición tienen plena autonomía para modificar rutas, variar itinerarios, suspender o cancelar una actividad antes o durante su desarrollo cuando existan condiciones climáticas adversas, alertas geológicas o volcánicas, problemas de orden público, riesgos para la integridad del grupo o cualquier situación de fuerza mayor, sin que ello constituya incumplimiento contractual.',
  },
  {
    heading: 'OCTAVO. Bienes y Pertenencias Personales:',
    body: 'Reconozco que soy el único responsable del cuidado y custodia de mis objetos personales, dinero, documentos, joyas y equipos electrónicos (celulares, cámaras, drones, entre otros). NARIÑO TRIBU no será responsable por pérdidas, hurtos, extravíos o daños ocasionados por agua, golpes, caídas o manipulación durante el transporte o desarrollo de la actividad.',
  },
  {
    heading: 'NOVENO. Política de Pagos, Cancelaciones y No Asistencia:',
    body: 'Declaro conocer y aceptar que no habrá lugar a devolución de dinero, reprogramación ni cambio de actividad en caso de retiro voluntario, cancelación por decisión personal, llegada tardía, inasistencia o expulsión por desacato de normas de seguridad, de conformidad con el artículo 1602 del Código Civil, sin perjuicio de los derechos que asisten al consumidor cuando la cancelación sea atribuible directamente a NARIÑO TRIBU en los términos de la Ley 1480 de 2011.',
  },
  {
    heading: 'DÉCIMO. Autorización para Uso de Imagen:',
    body: 'Autorizo a NARIÑO TRIBU de manera gratuita y sin límite territorial para captar y utilizar fotografías, videos o grabaciones en las que aparezca durante las actividades, con fines informativos, educativos, comerciales y promocionales en medios digitales, redes sociales y material publicitario, respetando siempre mi dignidad, buen nombre y derechos fundamentales conforme al artículo 15 de la Constitución Política.',
  },
  {
    heading: 'UNDÉCIMO. Participación de Menores de Edad:',
    body: 'En caso de que el participante sea menor de edad, el padre, madre o representante legal que suscribe este documento manifiesta que autoriza expresamente su participación, conoce y asume en su nombre todos los riesgos descritos, garantiza su aptitud física y asume total responsabilidad por su supervisión y cumplimiento de las normas de seguridad.',
  },
  {
    heading: 'DUODÉCIMO. Marco Legal y Aceptación Integral:',
    body: 'El presente documento se rige e interpreta conforme a la Constitución Política de Colombia, el Código Civil Colombiano, la Ley 1480 de 2011, la Ley 300 de 1996, la Ley 2068 de 2020 y demás normas turísticas y sectoriales vigentes. Declaro haber leído, comprendido y aceptado íntegramente su contenido sin objeción alguna.',
  },
] as const;

export function formatConsentDocumentRows(
  data: ConsentDocumentData
): { label: string; value: string }[] {
  const docFormatted = [data.documentType, data.documentId]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');
  const birthAndAge = [
    String(data.birthDate || '').trim(),
    data.age !== undefined && String(data.age).trim() !== '' ? `${data.age} años` : '',
  ]
    .filter(Boolean)
    .join(' / ');

  return [
    { label: 'Nombre completo del participante:', value: String(data.fullName || '').trim() || 'Por completar' },
    { label: 'Tipo y número de documento:', value: docFormatted || 'Por completar' },
    { label: 'Lugar de expedición:', value: String(data.documentIssuePlace || '').trim() || 'Por completar' },
    { label: 'Fecha de nacimiento / Edad:', value: birthAndAge || 'Por completar' },
    { label: 'Correo electrónico:', value: String(data.email || '').trim() || 'Por completar' },
    { label: 'Teléfono / WhatsApp:', value: String(data.phone || '').trim() || 'Por completar' },
    { label: 'EPS o Seguro Médico vigente:', value: String(data.eps || '').trim() || 'Por completar' },
    { label: 'Tipo de sangre (RH):', value: String(data.bloodType || '').trim() || 'No registrado' },
    {
      label: 'Alergias, condiciones médicas o medicamentos:',
      value: String(data.medicalConditions || '').trim() || 'Ninguna reportada',
    },
    {
      label: 'Contacto de emergencia y parentesco:',
      value: String(data.emergencyContactName || '').trim() || 'Por completar',
    },
    {
      label: 'Teléfono del contacto de emergencia:',
      value: String(data.emergencyPhone || '').trim() || 'Por completar',
    },
  ];
}

export function formatConsentSignatureSummary(data: ConsentDocumentData): {
  adultName: string;
  adultDocument: string;
  cityAndDate: string;
  minorSummary: string;
  guardianName: string;
  guardianDocument: string;
  signatureDataUrl: string;
} {
  const adultDoc = [data.documentType, data.documentId]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');
  const dateText =
    String(data.signedDateLabel || '').trim() ||
    new Intl.DateTimeFormat('es-CO', {
      year: 'numeric',
      month: 'long',
      day: '2-digit',
    }).format(new Date());
  const cityText = String(data.city || '').trim() || 'Pasto, Nariño';

  const minorDoc = [data.minorDocumentType || 'T.I.', data.minorDocumentId]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');
  const minorAgePart =
    data.minorAge !== undefined && String(data.minorAge).trim() !== ''
      ? ` (${data.minorAge} años)`
      : '';
  const minorSummary = data.isMinorMode
    ? `${String(data.minorFullName || '').trim() || 'Menor por completar'}${minorAgePart} — ${
        minorDoc || 'Documento por completar'
      }`
    : '';

  return {
    adultName: String(data.fullName || '').trim() || 'Por completar',
    adultDocument: adultDoc || 'Por completar',
    cityAndDate: `${cityText}, ${dateText}`,
    minorSummary,
    guardianName: data.isMinorMode ? String(data.fullName || '').trim() || 'Por completar' : '',
    guardianDocument: data.isMinorMode ? adultDoc || 'Por completar' : '',
    signatureDataUrl: sanitizeConsentSignatureDataUrl(data.signatureDataUrl),
  };
}

export function downloadInformedConsentPdf(data: ConsentDocumentData): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const maxWidth = pageWidth - marginX * 2;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 18;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(25, 45, 75);
  const titleLines = doc.splitTextToSize(CONSENT_DOCUMENT_TITLE, maxWidth);
  doc.text(titleLines, marginX, y);
  y += titleLines.length * 6 + 2;

  doc.setFontSize(10);
  doc.text(CONSENT_DOCUMENT_ORG, marginX, y);
  y += 7;

  if (data.isMinorMode && data.eventTitle) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(70, 70, 70);
    doc.text(`Autorización de menor de edad · Evento: ${data.eventTitle}`, marginX, y);
    y += 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(25, 45, 75);
  doc.text('SECCIÓN 1: DATOS DEL PARTICIPANTE Y CONTACTO DE EMERGENCIA', marginX, y);
  y += 5;

  const rows = formatConsentDocumentRows(data);
  doc.setFontSize(8.8);
  for (const row of rows) {
    ensureSpace(8);
    doc.setDrawColor(220, 224, 230);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 35, 42);
    doc.text(row.label, marginX, y);
    doc.setFont('helvetica', 'normal');
    const valLines = doc.splitTextToSize(row.value, maxWidth - 78);
    doc.text(valLines, marginX + 78, y);
    y += Math.max(4.5, valLines.length * 4.2) + 1.2;
  }
  y += 3;

  ensureSpace(22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(40, 40, 40);
  const introLines = doc.splitTextToSize(CONSENT_INTRO_PARAGRAPH, maxWidth);
  doc.text(introLines, marginX, y);
  y += introLines.length * 4.4 + 5;

  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(25, 45, 75);
  doc.text(CONSENT_HABEAS_DATA_TITLE, marginX, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(40, 40, 40);
  const habeasLines = doc.splitTextToSize(CONSENT_HABEAS_DATA_PARAGRAPH, maxWidth);
  doc.text(habeasLines, marginX, y);
  y += habeasLines.length * 4.3 + 6;

  ensureSpace(14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(25, 45, 75);
  doc.text('CLÁUSULAS CONTRACTUALES Y OPERATIVAS', marginX, y);
  y += 6;

  for (const clause of CONSENT_CLAUSES) {
    const bodyLines = doc.splitTextToSize(clause.body, maxWidth);
    ensureSpace(10 + bodyLines.length * 4.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(25, 35, 48);
    doc.text(clause.heading, marginX, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(40, 40, 40);
    doc.text(bodyLines, marginX, y);
    y += bodyLines.length * 4.1 + 2;

    if (clause.bullets) {
      for (const bullet of clause.bullets) {
        const bLines = doc.splitTextToSize(`• ${bullet.label} ${bullet.text}`, maxWidth - 4);
        ensureSpace(bLines.length * 4.2 + 2);
        doc.text(bLines, marginX + 4, y);
        y += bLines.length * 4.1 + 1.5;
      }
    }
    y += 2;
  }

  const sig = formatConsentSignatureSummary(data);
  ensureSpace(sig.signatureDataUrl ? 95 : 58);
  y += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(25, 45, 75);
  doc.text('SECCIÓN DE FIRMAS', marginX, y);
  y += 6;

  doc.setFontSize(9);
  doc.setTextColor(30, 35, 42);
  doc.text('FIRMA DEL PARTICIPANTE (MAYOR DE EDAD):', marginX, y);
  y += 4;
  if (sig.signatureDataUrl) {
    try {
      doc.setDrawColor(210, 216, 226);
      doc.setFillColor(250, 248, 244);
      doc.roundedRect(marginX, y, 64, 21, 1.5, 1.5, 'FD');
      doc.addImage(sig.signatureDataUrl, 'PNG', marginX + 3, y + 1.5, 58, 18);
      y += 25;
    } catch {
      y += 2;
    }
  }
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Firma electrónica / Aceptación digital: ${sig.adultName}`,
    marginX,
    y
  );
  y += 5;
  doc.text(`Nombre completo: ${sig.adultName}`, marginX, y);
  y += 5;
  doc.text(`Cédula / Doc. No.: ${sig.adultDocument}`, marginX, y);
  y += 5;
  doc.text(`Ciudad y Fecha: ${sig.cityAndDate}`, marginX, y);
  y += 8;

  ensureSpace(data.isMinorMode && sig.signatureDataUrl ? 52 : 30);
  doc.setFont('helvetica', 'bold');
  doc.text('EN CASO DE PARTICIPANTE MENOR DE EDAD (REPRESENTANTE LEGAL):', marginX, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Nombre del menor y Documento (TI/RC): ${sig.minorSummary || 'No aplica'}`,
    marginX,
    y
  );
  y += 5;
  if (data.isMinorMode && sig.signatureDataUrl) {
    try {
      doc.setDrawColor(210, 216, 226);
      doc.setFillColor(250, 248, 244);
      doc.roundedRect(marginX, y, 64, 21, 1.5, 1.5, 'FD');
      doc.addImage(sig.signatureDataUrl, 'PNG', marginX + 3, y + 1.5, 58, 18);
      y += 25;
    } catch {
      // Keep textual guardian signature fallback
    }
  }
  doc.text(
    `Firma del Padre/Madre o Representante: ${sig.guardianName || 'No aplica'}`,
    marginX,
    y
  );
  y += 5;
  doc.text(`Nombre completo del Representante: ${sig.guardianName || 'No aplica'}`, marginX, y);
  y += 5;
  doc.text(
    `Cédula / Documento del Representante: ${sig.guardianDocument || 'No aplica'}`,
    marginX,
    y
  );

  const safeDoc = String(data.isMinorMode ? data.minorDocumentId || data.documentId : data.documentId)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24);
  const filename = data.isMinorMode
    ? `Consentimiento_Menor_NarinoTribu_${safeDoc || 'viajero'}.pdf`
    : `Consentimiento_Informado_NarinoTribu_${safeDoc || 'participante'}.pdf`;
  doc.save(filename);
}
