import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, FileText, History, ShieldCheck, Trash2, X } from 'lucide-react';
import { useModalDismiss } from '../hooks/useModalDismiss';
import {
  CONSENT_CLAUSES,
  CONSENT_DOCUMENT_ORG,
  CONSENT_DOCUMENT_TITLE,
  CONSENT_HABEAS_DATA_PARAGRAPH,
  CONSENT_HABEAS_DATA_TITLE,
  CONSENT_INTRO_PARAGRAPH,
  downloadInformedConsentPdf,
  formatConsentDocumentRows,
  formatConsentSignatureSummary,
  type ConsentDocumentData,
} from '../utils/consentDocument';
import type { ConsentVersion } from '../types/tribu';

interface InformedConsentModalProps {
  open: boolean;
  data: ConsentDocumentData | null;
  versions?: ConsentVersion[];
  onClose: () => void;
  onAcceptAndClose?: () => void;
  onDeleteVersion?: (version: ConsentVersion) => Promise<void> | void;
}

function formatVersionDateLabel(iso: string, short = false): string {
  try {
    return new Intl.DateTimeFormat(
      'es-CO',
      short
        ? { day: '2-digit', month: 'short', year: 'numeric' }
        : { day: '2-digit', month: 'long', year: 'numeric' }
    ).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function mapConsentVersionToDocumentData(
  version: ConsentVersion,
  baseData: ConsentDocumentData
): ConsentDocumentData {
  return {
    fullName: version.fullName,
    documentType: version.documentType || 'C.C.',
    documentId: version.documentId,
    documentIssuePlace: version.documentIssuePlace,
    birthDate: version.birthDate,
    age: version.age,
    email: version.email,
    phone: version.phone,
    eps: version.eps,
    bloodType: version.bloodType || '',
    medicalConditions: version.medicalConditions || 'Ninguna',
    emergencyContactName: version.emergencyContactName,
    emergencyPhone: version.emergencyPhone,
    city: version.city,
    signatureDataUrl: version.signatureDataUrl,
    signedDateLabel: formatVersionDateLabel(version.signedAt, false),
    eventTitle: baseData.eventTitle,
    isMinorMode: false,
  };
}

export function InformedConsentModal({
  open,
  data,
  versions,
  onClose,
  onAcceptAndClose,
  onDeleteVersion,
}: InformedConsentModalProps) {
  const sortedVersions =
    Array.isArray(versions) && versions.length > 0 && !data?.isMinorMode
      ? [...versions].sort((a, b) => b.version - a.version)
      : [];
  const latestVersion = sortedVersions[0] || null;
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    latestVersion?.id || null
  );
  const [pendingDeleteVersion, setPendingDeleteVersion] = useState<ConsentVersion | null>(null);
  const [deletingVersionId, setDeletingVersionId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    if (!open) {
      setPendingDeleteVersion(null);
      setDeletingVersionId(null);
      setDeleteError('');
      return;
    }
    setSelectedVersionId((prev) =>
      prev && sortedVersions.some((v) => v.id === prev) ? prev : latestVersion?.id || null
    );
  }, [open, latestVersion?.id, sortedVersions.length]);

  useModalDismiss(open, onClose);

  if (!open || !data) return null;

  const activeVersion =
    sortedVersions.find((v) => v.id === selectedVersionId) || latestVersion || null;
  const effectiveData =
    activeVersion && !data.isMinorMode
      ? mapConsentVersionToDocumentData(activeVersion, data)
      : data;

  const rows = formatConsentDocumentRows(effectiveData);
  const sig = formatConsentSignatureSummary(effectiveData);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-doc-modal-title"
      data-testid="informed-consent-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-[#D99B26]/35 bg-[#121715] shadow-2xl">
        {/* Top bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#0E1311] border-b border-[#F3EFE6]/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#EAB344] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="consent-doc-modal-title"
                className="text-sm font-bold text-[#F3EFE6] truncate"
              >
                {effectiveData.isMinorMode
                  ? 'Consentimiento Informado — Representante Legal de Menor'
                  : 'Consentimiento Informado y Términos y Condiciones'}
              </h2>
              <p className="text-[11px] font-mono text-[#EAB344]">{CONSENT_DOCUMENT_ORG}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="consent-download-pdf-btn"
              onClick={() => downloadInformedConsentPdf(effectiveData)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/15 px-3 py-1.5 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              Descargar PDF{activeVersion && sortedVersions.length > 1 ? ` (v${activeVersion.version})` : ''}
            </button>
            <button
              type="button"
              data-testid="consent-modal-close"
              onClick={onClose}
              aria-label="Cerrar consentimiento informado"
              className="w-8 h-8 rounded-full border border-[#F3EFE6]/20 bg-[#181F1C] flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Version history selector bar when at least 1 saved version exists */}
        {sortedVersions.length > 0 && (
          <div
            data-testid="consent-versions-bar"
            className="shrink-0 px-5 py-2.5 bg-[#0B0E0D] border-b border-[#F3EFE6]/10 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#EAB344]">
                <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Historial de versiones ({sortedVersions.length}{' '}
                {sortedVersions.length === 1 ? 'versión guardada' : 'versiones guardadas'})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {sortedVersions.map((ver, idx) => {
                  const isSelected = activeVersion?.id === ver.id;
                  const isLatest = idx === 0;
                  const canDeleteThis = Boolean(onDeleteVersion && sortedVersions.length > 1);
                  return (
                    <div
                      key={ver.id}
                      className={`inline-flex items-center rounded-lg border transition-colors ${
                        isSelected
                          ? 'border-[#D99B26] bg-[#D99B26] text-[#0B0E0D]'
                          : 'border-[#F3EFE6]/15 bg-[#121715] text-[#F3EFE6]/85 hover:border-[#D99B26]/60'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`consent-version-btn-${ver.version}`}
                        onClick={() => {
                          setSelectedVersionId(ver.id);
                          setDeleteError('');
                        }}
                        className={`inline-flex items-center gap-1.5 py-1 text-[11px] font-medium ${
                          canDeleteThis ? 'pl-2.5 pr-1.5' : 'px-2.5'
                        } ${isSelected ? 'font-semibold' : ''}`}
                      >
                        <span className="font-mono">v{ver.version}</span>
                        <span>{isLatest ? '(Actual)' : formatVersionDateLabel(ver.signedAt, true)}</span>
                        {(ver.source === 'claimed_from_booking' ||
                          ver.source === 'companion_booking') && (
                          <span
                            className={`text-[10px] px-1 rounded ${
                              isSelected
                                ? 'bg-[#0B0E0D]/20 text-[#0B0E0D]'
                                : 'bg-[#D99B26]/15 text-[#EAB344]'
                            }`}
                          >
                            Reserva previa
                          </span>
                        )}
                      </button>
                      {canDeleteThis && (
                        <button
                          type="button"
                          data-testid={`consent-delete-version-${ver.version}`}
                          aria-label={`Eliminar versión v${ver.version}`}
                          title={`Eliminar versión v${ver.version}`}
                          disabled={deletingVersionId !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteError('');
                            setPendingDeleteVersion(ver);
                          }}
                          className={`mr-1 rounded p-1 transition-colors disabled:opacity-50 ${
                            isSelected
                              ? 'text-[#0B0E0D]/75 hover:bg-red-700/20 hover:text-red-950'
                              : 'text-[#9AA59F] hover:bg-red-500/20 hover:text-red-300'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {pendingDeleteVersion && onDeleteVersion && (
              <div
                role="alert"
                data-testid="consent-delete-confirm-bar"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-950/35 px-3 py-2 text-[11px] text-red-100"
              >
                <span>
                  ¿Eliminar la versión{' '}
                  <strong className="font-mono">v{pendingDeleteVersion.version}</strong> (
                  {formatVersionDateLabel(pendingDeleteVersion.signedAt, true)})? Esta acción no se
                  puede deshacer.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={deletingVersionId !== null}
                    onClick={() => {
                      setPendingDeleteVersion(null);
                      setDeleteError('');
                    }}
                    className="rounded-md border border-[#F3EFE6]/20 bg-[#181F1C] px-2.5 py-1 font-semibold text-[#F3EFE6] hover:border-[#F3EFE6]/45 disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="consent-delete-confirm-btn"
                    disabled={deletingVersionId !== null}
                    onClick={async () => {
                      const target = pendingDeleteVersion;
                      setDeletingVersionId(target.id);
                      setDeleteError('');
                      try {
                        await onDeleteVersion(target);
                        setPendingDeleteVersion(null);
                        if (selectedVersionId === target.id) {
                          const next = sortedVersions.find((v) => v.id !== target.id);
                          setSelectedVersionId(next?.id || null);
                        }
                      } catch (err) {
                        setDeleteError(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo eliminar la versión del consentimiento.'
                        );
                      } finally {
                        setDeletingVersionId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-500 disabled:opacity-60"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    {deletingVersionId ? 'Eliminando...' : 'Eliminar'}
                  </button>
                </div>
              </div>
            )}

            {deleteError && (
              <p className="text-[11px] text-red-300" role="alert">
                {deleteError}
              </p>
            )}
          </div>
        )}

        {/* Paper document body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0B0E0D]">
          <article className="rounded-xl bg-[#FAF8F4] text-[#1A2433] p-6 sm:p-8 shadow-inner space-y-6 text-xs sm:text-[13px] leading-relaxed">
            <header className="space-y-1.5 border-b border-[#D5DCE6] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-[#162C4E] uppercase">
                  {CONSENT_DOCUMENT_TITLE}
                </h3>
                {activeVersion && (
                  <span
                    data-testid="consent-active-version-badge"
                    className="inline-flex items-center rounded-md border border-[#162C4E]/25 bg-[#EEF2F7] px-2 py-0.5 text-[11px] font-mono font-bold text-[#162C4E]"
                  >
                    Versión {activeVersion.version}
                    {latestVersion && activeVersion.id === latestVersion.id
                      ? ' · Vigente'
                      : ' · Histórica'}
                  </span>
                )}
              </div>
              <p className="font-bold text-[#162C4E]">{CONSENT_DOCUMENT_ORG}</p>
              {activeVersion && latestVersion && activeVersion.id !== latestVersion.id && (
                <p
                  data-testid="consent-historical-version-banner"
                  className="mt-2 rounded-lg border border-[#162C4E]/25 bg-[#EEF2F7] px-3 py-2 text-xs font-medium text-[#162C4E]"
                >
                  Estás consultando una versión anterior del consentimiento (Versión{' '}
                  {activeVersion.version}, firmada el{' '}
                  {formatVersionDateLabel(activeVersion.signedAt, false)}), conservada en el
                  historial oficial de Nariño Tribu.
                </p>
              )}
              {effectiveData.isMinorMode && (
                <p
                  data-testid="consent-minor-banner"
                  className="mt-2 rounded-lg border border-[#D99B26]/50 bg-[#FFF7E2] px-3 py-2 text-xs font-semibold text-[#7A5208]"
                >
                  Documento diligenciado en calidad de Representante Legal del menor{' '}
                  <span className="underline">{effectiveData.minorFullName || 'por completar'}</span>
                  {effectiveData.eventTitle ? ` · Evento: ${effectiveData.eventTitle}` : ''}.
                </p>
              )}
            </header>

            {/* Sección 1: Datos del Participante */}
            <section className="space-y-2.5">
              <h4 className="text-sm font-extrabold text-[#162C4E] uppercase">
                SECCIÓN 1: DATOS DEL PARTICIPANTE Y CONTACTO DE EMERGENCIA
              </h4>
              <div className="overflow-hidden rounded-lg border border-[#D5DCE6]">
                <table className="w-full table-fixed text-left border-collapse">
                  <thead>
                    <tr className="bg-[#EEF2F7] text-[#162C4E] font-bold">
                      <th className="px-2.5 sm:px-3 py-2 w-[44%] border-b border-[#D5DCE6]">Campo</th>
                      <th className="px-2.5 sm:px-3 py-2 w-[56%] border-b border-[#D5DCE6]">
                        Información del Participante
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.label} className="border-b border-[#E5EAF1] last:border-b-0">
                        <td className="px-2.5 sm:px-3 py-2 font-semibold text-[#1A2433] align-top break-words">
                          {row.label}
                        </td>
                        <td className="px-2.5 sm:px-3 py-2 text-[#111827] font-medium align-top break-words">
                          {row.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[#253244] pt-1">{CONSENT_INTRO_PARAGRAPH}</p>
            </section>

            {/* Hábeas Data */}
            <section className="space-y-1.5">
              <h4 className="text-sm font-extrabold text-[#162C4E] uppercase">
                {CONSENT_HABEAS_DATA_TITLE}
              </h4>
              <p className="text-[#253244]">{CONSENT_HABEAS_DATA_PARAGRAPH}</p>
            </section>

            {/* Cláusulas PRIMERO - DUODÉCIMO */}
            <section className="space-y-3.5 pt-2 border-t border-[#D5DCE6]">
              <h4 className="text-sm font-extrabold text-[#162C4E] uppercase">
                CLÁUSULAS CONTRACTUALES Y OPERATIVAS
              </h4>
              {CONSENT_CLAUSES.map((clause) => (
                <div key={clause.heading} className="space-y-1">
                  <p className="font-bold text-[#162C4E]">{clause.heading}</p>
                  <p className="text-[#253244]">{clause.body}</p>
                  {clause.bullets && (
                    <ul className="list-disc pl-5 space-y-1 text-[#253244] pt-1">
                      {clause.bullets.map((b) => (
                        <li key={b.label}>
                          <strong className="text-[#162C4E]">{b.label}</strong> {b.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>

            {/* Sección de Firmas */}
            <section className="space-y-4 pt-3 border-t-2 border-[#162C4E]/25">
              <h4 className="text-sm font-extrabold text-[#162C4E] uppercase">
                SECCIÓN DE FIRMAS
              </h4>

              <div className="rounded-lg border border-[#D5DCE6] bg-white p-4 space-y-2">
                <p className="font-bold text-[#162C4E] text-xs uppercase">
                  FIRMA DEL PARTICIPANTE (MAYOR DE EDAD):
                </p>
                {sig.signatureDataUrl ? (
                  <div className="space-y-1">
                    <div className="inline-flex flex-col items-center justify-center rounded-lg border border-[#D5DCE6] bg-[#FAF8F4] px-4 py-2 min-w-[220px] max-w-full">
                      <img
                        src={sig.signatureDataUrl}
                        alt={`Firma manuscrita de ${sig.adultName}`}
                        data-testid="consent-signature-image"
                        className="h-16 sm:h-20 w-auto max-w-[260px] object-contain"
                      />
                      <span className="w-full border-t border-dashed border-[#162C4E]/35 mt-1 pt-0.5 text-center text-[10px] font-mono text-[#162C4E]/70">
                        Firma manuscrita registrada
                      </span>
                    </div>
                  </div>
                ) : (
                  <p>
                    <span className="font-semibold">Firma (Aceptación digital):</span>{' '}
                    <span className="italic font-serif text-[#162C4E]">{sig.adultName}</span>
                  </p>
                )}
                <p>
                  <span className="font-semibold">Nombre completo:</span> {sig.adultName}
                </p>
                <p>
                  <span className="font-semibold">Cédula / Doc. No.:</span> {sig.adultDocument}
                </p>
                <p>
                  <span className="font-semibold">Ciudad y Fecha:</span> {sig.cityAndDate}
                </p>
              </div>

              <div
                data-testid="consent-minor-signature-block"
                className={`rounded-lg border p-4 space-y-2 ${
                  data.isMinorMode
                    ? 'border-[#D99B26] bg-[#FFFBEB]'
                    : 'border-[#D5DCE6] bg-white'
                }`}
              >
                <p className="font-bold text-[#162C4E] text-xs uppercase">
                  EN CASO DE PARTICIPANTE MENOR DE EDAD (REPRESENTANTE LEGAL)
                </p>
                <p>
                  <span className="font-semibold">Nombre del menor y Documento (TI/RC):</span>{' '}
                  <span className="font-bold text-[#111827]">
                    {sig.minorSummary || '____________________________________________'}
                  </span>
                </p>
                {data.isMinorMode && data.minorEps && (
                  <p>
                    <span className="font-semibold">EPS / Seguro Médico del menor:</span>{' '}
                    {data.minorEps}
                  </p>
                )}
                {data.isMinorMode && sig.signatureDataUrl ? (
                  <div className="space-y-1">
                    <span className="font-semibold block">Firma del Padre/Madre o Representante:</span>
                    <div className="inline-flex flex-col items-center justify-center rounded-lg border border-[#D99B26]/50 bg-[#FAF8F4] px-4 py-2 min-w-[220px] max-w-full">
                      <img
                        src={sig.signatureDataUrl}
                        alt={`Firma del representante legal ${sig.guardianName}`}
                        data-testid="consent-guardian-signature-image"
                        className="h-16 sm:h-20 w-auto max-w-[260px] object-contain"
                      />
                      <span className="w-full border-t border-dashed border-[#162C4E]/35 mt-1 pt-0.5 text-center text-[10px] font-mono text-[#162C4E]/70">
                        Firma registrada del representante legal
                      </span>
                    </div>
                  </div>
                ) : (
                  <p>
                    <span className="font-semibold">Firma del Padre/Madre o Representante:</span>{' '}
                    <span className="italic font-serif text-[#162C4E]">
                      {sig.guardianName || '____________________________________________'}
                    </span>
                  </p>
                )}
                <p>
                  <span className="font-semibold">Nombre completo del Representante:</span>{' '}
                  <span className="font-bold text-[#111827]">
                    {sig.guardianName || '____________________________________________'}
                  </span>
                </p>
                <p>
                  <span className="font-semibold">Cédula / Documento del Representante:</span>{' '}
                  <span className="font-bold text-[#111827]">
                    {sig.guardianDocument || '____________________________________________'}
                  </span>
                </p>
              </div>
            </section>
          </article>
        </div>

        {/* Footer actions */}
        <div className="shrink-0 flex flex-wrap items-center justify-end gap-2.5 px-5 py-3.5 bg-[#0E1311] border-t border-[#F3EFE6]/10">
          {onAcceptAndClose && (
            <button
              type="button"
              data-testid="consent-accept-and-close"
              onClick={onAcceptAndClose}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B26] px-4 py-2 text-xs font-semibold text-[#0B0E0D] hover:bg-[#EAB344] transition-colors"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              He leído y acepto el documento
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#F3EFE6]/20 bg-[#181F1C] px-4 py-2 text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26]"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
