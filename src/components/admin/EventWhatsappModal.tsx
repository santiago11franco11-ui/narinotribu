import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  Save,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useModalDismiss } from '../../hooks/useModalDismiss';
import { tribuApi } from '../../utils/api';
import type { EventDatabaseGroup } from '../../utils/spreadsheetExport';
import { buildWhatsAppUrl } from '../../utils/tribuLogic';
import {
  buildBroadcastPhoneListText,
  extractEventWhatsappRecipients,
  MAX_EVENT_WHATSAPP_MESSAGE_LENGTH,
  partitionWhatsappRecipients,
  type ExtractedWhatsappRecipient,
} from '../../utils/whatsappCampaign';
import type { EventWhatsappDispatch, MemberUser } from '../../types/tribu';

interface EventWhatsappModalProps {
  group: EventDatabaseGroup | null;
  users: MemberUser[];
  dispatch?: EventWhatsappDispatch;
  onDispatchesUpdated: (dispatches: Record<string, EventWhatsappDispatch>) => void;
  onClose: () => void;
}

function formatSentAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function EventWhatsappModal({
  group,
  users,
  dispatch,
  onDispatchesUpdated,
  onClose,
}: EventWhatsappModalProps) {
  const [messageText, setMessageText] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedMode, setCopiedMode] = useState<'msg' | 'phones' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useModalDismiss(Boolean(group), onClose);

  useEffect(() => {
    if (!group) return;
    const savedText = dispatch?.messageText || '';
    setMessageText(savedText);
    setStatusMsg('');
    setErrorMsg('');
    setConfirmReset(false);
  }, [group?.eventId, dispatch?.eventId]);

  const extracted = useMemo(() => {
    if (!group) return { recipients: [], missingPhoneTravelers: [] };
    return extractEventWhatsappRecipients({
      reservations: group.reservations,
      users,
    });
  }, [group, users]);

  const { pending, sent } = useMemo(
    () => partitionWhatsappRecipients(extracted.recipients, dispatch?.sentRecipients),
    [extracted.recipients, dispatch?.sentRecipients]
  );

  if (!group) return null;

  const trimmedMessage = messageText.trim();
  const nextPending = pending[0] || null;
  const nextPendingUrl =
    nextPending && trimmedMessage
      ? buildWhatsAppUrl(nextPending.phoneDigits, trimmedMessage)
      : null;

  const handleSaveDraft = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const res = await tribuApi.adminSaveEventWhatsappMessage(group.eventId, messageText);
      onDispatchesUpdated(res.eventWhatsappDispatches);
      setStatusMsg(
        'Mensaje guardado para este evento. Los números ya enviados se conservan sin cambios.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el mensaje.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordSent = async (targets: ExtractedWhatsappRecipient[]) => {
    if (!trimmedMessage) {
      setErrorMsg('Escribe primero el mensaje del administrador antes de enviarlo por WhatsApp.');
      return;
    }
    if (targets.length === 0) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const res = await tribuApi.adminRecordEventWhatsappSent(group.eventId, {
        messageText: trimmedMessage,
        recipients: targets.map((t) => ({
          phoneDigits: t.phoneDigits,
          phoneDisplay: t.phoneDisplay,
          travelerName: t.displayName,
          documentId: t.documentId,
        })),
      });
      onDispatchesUpdated(res.eventWhatsappDispatches);
      if (res.newlyRecordedCount > 0) {
        setStatusMsg(
          res.newlyRecordedCount === 1
            ? `Envío registrado para ${targets[0].displayName} (${targets[0].phoneDisplay}). No se volverá a incluir cuando se registren más viajeros.`
            : `Se registraron ${res.newlyRecordedCount} números como enviados. Cuando se inscriban nuevos viajeros, solo aparecerán los nuevos en pendientes.`
        );
      } else {
        setStatusMsg('Estos números ya estaban registrados como enviados.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo registrar el envío en el sistema.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetHistory = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const res = await tribuApi.adminResetEventWhatsappHistory(group.eventId, messageText);
      onDispatchesUpdated(res.eventWhatsappDispatches);
      setConfirmReset(false);
      setStatusMsg(
        'Historial de enviados reiniciado para este evento. Todos los números vuelven a estar disponibles para un nuevo mensaje.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo reiniciar el historial.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string, mode: 'msg' | 'phones') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode((curr) => (curr === mode ? null : curr)), 2000);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles.');
    }
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-whatsapp-modal-title"
      data-testid="event-whatsapp-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/15 bg-[#121715] shadow-2xl">
        {/* Sticky header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 bg-[#0E1311] border-b border-[#F3EFE6]/10">
          <div className="min-w-0">
            <p className="text-[11px] font-mono text-[#25D366] flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Difusión WhatsApp · {group.dateLabel}
            </p>
            <h2
              id="event-whatsapp-modal-title"
              className="font-display text-lg font-bold text-[#F3EFE6] truncate mt-0.5"
            >
              {group.eventTitle}
            </h2>
            <p className="text-xs text-[#9AA59F] mt-0.5">
              Envía un mensaje creado por ti a los números registrados y guarda quiénes ya lo
              recibieron para no repetirlo cuando se inscriban más personas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar mensajería WhatsApp"
            className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Counters */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2.5">
              <p className="text-[11px] text-[#9AA59F]">Números registrados</p>
              <p
                data-testid="wa-total-count"
                className="font-mono text-lg font-bold text-[#F3EFE6] tabular-nums"
              >
                {extracted.recipients.length}
              </p>
            </div>
            <div className="rounded-xl border border-[#D99B26]/30 bg-[#0B0E0D] px-3.5 py-2.5">
              <p className="text-[11px] text-[#EAB344]">Pendientes por enviar</p>
              <p
                data-testid="wa-pending-count"
                className="font-mono text-lg font-bold text-[#EAB344] tabular-nums"
              >
                {pending.length}
              </p>
            </div>
            <div className="rounded-xl border border-[#3E9E6E]/35 bg-[#0B0E0D] px-3.5 py-2.5">
              <p className="text-[11px] text-[#5FD398]">Ya enviados</p>
              <p
                data-testid="wa-sent-count"
                className="font-mono text-lg font-bold text-[#5FD398] tabular-nums"
              >
                {sent.length}
              </p>
            </div>
          </div>

          {statusMsg && (
            <div
              data-testid="wa-status-banner"
              className="rounded-xl border border-[#3E9E6E]/40 bg-[#102B1F]/70 px-4 py-2.5 flex items-start gap-2 text-xs text-[#E6F8EE]"
            >
              <CheckCircle2 className="w-4 h-4 text-[#5FD398] shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
            >
              {errorMsg}
            </div>
          )}

          {/* Admin Message Composer */}
          <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#0E1311] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="event-wa-message"
                className="text-xs font-semibold text-[#F3EFE6]"
              >
                Mensaje del administrador para WhatsApp
              </label>
              <span className="text-[11px] font-mono text-[#9AA59F] tabular-nums">
                {messageText.length}/{MAX_EVENT_WHATSAPP_MESSAGE_LENGTH}
              </span>
            </div>

            <textarea
              id="event-wa-message"
              data-testid="wa-message-input"
              rows={4}
              maxLength={MAX_EVENT_WHATSAPP_MESSAGE_LENGTH}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder={`Ej. ¡Hola caminante! Confirmamos tu salida a ${group.eventTitle} (${group.dateLabel}). Punto de encuentro: ...`}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/55 focus:border-[#25D366] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[#9AA59F]">
                Solo se enviará a quienes están en{' '}
                <strong className="text-[#EAB344]">Pendientes por enviar</strong>. Los ya
                registrados quedan bloqueados para no repetir el envío.
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!trimmedMessage}
                  onClick={() => void handleCopy(trimmedMessage, 'msg')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-45"
                >
                  {copiedMode === 'msg' ? (
                    <Check className="w-3.5 h-3.5 text-[#5FD398]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedMode === 'msg' ? 'Copiado' : 'Copiar mensaje'}
                </button>
                <button
                  type="button"
                  data-testid="wa-save-draft-btn"
                  disabled={busy}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-50 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  Guardar mensaje
                </button>
              </div>
            </div>
          </div>

          {/* Pending recipients + Guided queue / batch registration */}
          <section className="space-y-3" aria-label="Destinatarios pendientes">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[#EAB344] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                Pendientes por enviar ({pending.length})
              </h3>
              {pending.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(buildBroadcastPhoneListText(pending), 'phones')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[11px] font-medium text-[#F3EFE6] hover:border-[#25D366]"
                  >
                    {copiedMode === 'phones' ? (
                      <Check className="w-3 h-3 text-[#5FD398]" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    {copiedMode === 'phones' ? 'Lista copiada' : 'Copiar números pendientes'}
                  </button>
                  <button
                    type="button"
                    data-testid="wa-mark-all-sent-btn"
                    disabled={busy || !trimmedMessage}
                    onClick={() => void handleRecordSent(pending)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-45 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Registrar todos los pendientes como enviados ({pending.length})
                  </button>
                </div>
              )}
            </div>

            {pending.length === 0 ? (
              <div
                data-testid="wa-no-pending-box"
                className="rounded-xl border border-[#3E9E6E]/30 bg-[#0E1A14]/60 px-4 py-5 text-center space-y-1"
              >
                <p className="text-xs font-semibold text-[#6EE2A7]">
                  {extracted.recipients.length === 0
                    ? 'Aún no hay números de WhatsApp registrados en este evento.'
                    : '¡Todos los números registrados en este evento ya recibieron este mensaje!'}
                </p>
                {extracted.recipients.length > 0 && (
                  <p className="text-[11px] text-[#9AA59F]">
                    Si se registran nuevos caminantes más adelante, solo los nuevos aparecerán aquí
                    para evitar mensajes repetidos.
                  </p>
                )}
              </div>
            ) : (
              <>
                {/* Guided Next-Pending Banner */}
                {nextPending && (
                  <div className="rounded-xl border border-[#25D366]/45 bg-[#0E1D15] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-[#4CE586]">
                        Siguiente pendiente (1 de {pending.length})
                      </p>
                      <p className="text-sm font-semibold text-[#F3EFE6] truncate">
                        {nextPending.displayName} ·{' '}
                        <span className="font-mono text-[#EAB344]">{nextPending.phoneDisplay}</span>
                      </p>
                    </div>
                    {nextPendingUrl ? (
                      <a
                        href={nextPendingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="wa-send-next-link"
                        onClick={() => void handleRecordSent([nextPending])}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#25D366] text-[#0B0E0D] text-xs font-bold hover:brightness-110 whitespace-nowrap shrink-0 transition-all"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Abrir WhatsApp y marcar enviado</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="text-[11px] font-mono text-[#EAB344] shrink-0">
                        Escribe el mensaje arriba para habilitar el envío
                      </span>
                    )}
                  </div>
                )}

                {/* Pending list */}
                <div
                  data-testid="wa-pending-list"
                  className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] divide-y divide-[#F3EFE6]/8 max-h-56 overflow-y-auto"
                >
                  {pending.map((item) => {
                    const waUrl = trimmedMessage
                      ? buildWhatsAppUrl(item.phoneDigits, trimmedMessage)
                      : null;
                    return (
                      <div
                        key={item.phoneDigits}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#F3EFE6] truncate">{item.displayName}</p>
                          <p className="text-[11px] font-mono text-[#9AA59F]">
                            {item.phoneDisplay}
                            {item.reservationCodes.length > 0
                              ? ` · ${item.reservationCodes.join(', ')}`
                              : ''}
                          </p>
                        </div>
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`wa-send-row-${item.phoneDigits}`}
                            onClick={() => void handleRecordSent([item])}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#25D366]/55 bg-[#102B1F] text-[11px] font-semibold text-[#6EE2A7] hover:bg-[#25D366] hover:text-[#0B0E0D] transition-colors shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Enviar por WhatsApp
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-[#9AA59F] italic">
                            Escribe un mensaje primero
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Already sent history */}
          <section className="space-y-3" aria-label="Registro de ya enviados">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[#5FD398] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Números a los que ya se les envió ({sent.length})
              </h3>
              {sent.length > 0 &&
                (!confirmReset ? (
                  <button
                    type="button"
                    data-testid="wa-reset-history-btn"
                    disabled={busy}
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#9AA59F] hover:text-[#EAB344] underline"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reiniciar historial (para un nuevo mensaje)
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#EAB344]">¿Permitir reenviar a todos?</span>
                    <button
                      type="button"
                      data-testid="wa-confirm-reset-btn"
                      disabled={busy}
                      onClick={() => void handleResetHistory()}
                      className="px-2.5 py-1 rounded bg-red-600/80 text-white text-[11px] font-semibold hover:bg-red-500"
                    >
                      Sí, reiniciar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2 py-1 rounded border border-[#F3EFE6]/15 text-[11px] text-[#9AA59F] hover:text-[#F3EFE6]"
                    >
                      Cancelar
                    </button>
                  </div>
                ))}
            </div>

            {sent.length === 0 ? (
              <p className="text-xs text-[#9AA59F] bg-[#0B0E0D] border border-[#F3EFE6]/10 rounded-xl px-4 py-3">
                Todavía no se ha enviado este mensaje a ningún número de este evento.
              </p>
            ) : (
              <div
                data-testid="wa-sent-list"
                className="rounded-xl border border-[#3E9E6E]/25 bg-[#0B0E0D] divide-y divide-[#F3EFE6]/8 max-h-52 overflow-y-auto"
              >
                {sent.map(({ log, recipient }) => (
                  <div
                    key={log.phoneDigits}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#E6F8EE] truncate">
                        {recipient?.displayName || log.travelerName}
                      </p>
                      <p className="text-[11px] font-mono text-[#9AA59F]">
                        {log.phoneDisplay} · Enviado {formatSentAt(log.sentAt)}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#102B1F] border border-[#3E9E6E]/40 text-[11px] font-semibold text-[#6EE2A7] shrink-0">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Ya enviado
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {extracted.missingPhoneTravelers.length > 0 && (
            <p className="text-[11px] text-[#9AA59F] bg-[#0B0E0D] border border-[#F3EFE6]/10 rounded-lg px-3.5 py-2.5">
              Sin número WhatsApp válido en su ficha ({extracted.missingPhoneTravelers.length}):{' '}
              <span className="text-[#F3EFE6]">
                {extracted.missingPhoneTravelers.join(', ')}
              </span>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
