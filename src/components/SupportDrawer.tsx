import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  ImageCropModal,
  type CroppedImageResult,
  type PendingCropImage,
} from './ImageCropModal';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { ApiError, tribuApi } from '../utils/api';
import { isStaticCloudMode } from '../utils/cloudFallback';
import { canWriteToCloud, saveInquiryToCloud } from '../utils/cloudStore';
import {
  buildWhatsAppUrl,
  getInquiryMessages,
  isSafeMediaUrl,
  validateInquiryInput,
  validateMediaFileMeta,
} from '../utils/tribuLogic';
import type { Inquiry, MemberUser } from '../types/tribu';

interface SupportDrawerProps {
  user: MemberUser | null;
  adminWhatsapp?: string;
}

const SUPPORT_SESSION_KEY = 'narino_tribu_support_thread_v1';

interface SavedThreadRef {
  inquiryId: string;
  threadToken: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function inferMimeType(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return '';
}

function loadSavedThreadRef(): SavedThreadRef | null {
  try {
    const raw = sessionStorage.getItem(SUPPORT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedThreadRef>;
    if (parsed.inquiryId && parsed.threadToken) {
      return { inquiryId: parsed.inquiryId, threadToken: parsed.threadToken };
    }
    return null;
  } catch {
    return null;
  }
}

export function SupportDrawer({ user, adminWhatsapp }: SupportDrawerProps) {
  const [open, setOpen] = useState(false);

  // Initial inquiry form state
  const [name, setName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState('');
  const [topic, setTopic] = useState('Enviar comprobante de pago');
  const [message, setMessage] = useState('');
  const [urgent, setUrgent] = useState(true);
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentKind, setAttachmentKind] = useState<'image' | 'video' | 'audio' | undefined>(
    undefined
  );
  const [attachmentName, setAttachmentName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pendingCrop, setPendingCrop] = useState<PendingCropImage | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Active live chat state
  const [threadRef, setThreadRef] = useState<SavedThreadRef | null>(() => loadSavedThreadRef());
  const [activeInquiry, setActiveInquiry] = useState<Inquiry | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [unreadReplies, setUnreadReplies] = useState(0);
  const [guestHistoryNotice, setGuestHistoryNotice] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevUserEmailRef = useRef<string | null>(user?.email?.toLowerCase() || null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const handleClose = () => {
    setOpen(false);
  };

  useModalDismiss(open && !pendingCrop, handleClose);

  // Automatically load the signed-in user's single persistent support chat (never duplicate threads)
  useEffect(() => {
    const currentEmail = user?.email?.toLowerCase() || null;
    if (prevUserEmailRef.current && prevUserEmailRef.current !== currentEmail) {
      // User switched or logged out: clear prior thread reference
      try {
        sessionStorage.removeItem(SUPPORT_SESSION_KEY);
      } catch {
        // ignore
      }
      setThreadRef(null);
      setActiveInquiry(null);
      setUnreadReplies(0);
      setGuestHistoryNotice(false);
    }
    prevUserEmailRef.current = currentEmail;

    if (!user) return;
    let active = true;
    setName(user.fullName);
    setEmail(user.email);

    void tribuApi
      .getMySupportThread()
      .then((res) => {
        if (!active) return;
        if (res.inquiry && res.threadToken) {
          const nextRef = { inquiryId: res.inquiry.id, threadToken: res.threadToken };
          setActiveInquiry(res.inquiry);
          setThreadRef((prev) =>
            prev &&
            prev.inquiryId === nextRef.inquiryId &&
            prev.threadToken === nextRef.threadToken
              ? prev
              : nextRef
          );
          try {
            sessionStorage.setItem(SUPPORT_SESSION_KEY, JSON.stringify(nextRef));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // Non-blocking
      });

    return () => {
      active = false;
    };
  }, [user?.email]);

  // Sync saved thread & maintain live WebSocket connection whenever user has an active support chat
  useEffect(() => {
    if (!threadRef) return;
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let retryMs = 5000;
    let consecutiveFailures = 0;
    let stopped = false;

    const syncThread = async (): Promise<boolean> => {
      try {
        const res = await tribuApi.getSupportThread(threadRef.inquiryId, threadRef.threadToken);
        if (active) setActiveInquiry(res.inquiry);
        return true;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          stopped = true;
          try {
            sessionStorage.removeItem(SUPPORT_SESSION_KEY);
          } catch {
            // ignore
          }
          if (active) {
            setThreadRef(null);
            setActiveInquiry(null);
          }
        }
        return false;
      }
    };

    const connectWs = () => {
      if (!active || stopped || isStaticCloudMode()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws/support?role=user&inquiryId=${encodeURIComponent(
        threadRef.inquiryId
      )}&token=${encodeURIComponent(threadRef.threadToken)}`;
      try {
        ws = new WebSocket(url);
        ws.onopen = () => {
          retryMs = 5000;
          consecutiveFailures = 0;
        };
        ws.onmessage = (ev) => {
          try {
            const evt = JSON.parse(String(ev.data)) as {
              type?: string;
              inquiry?: Inquiry;
            };
            if (evt.inquiry && evt.inquiry.id === threadRef.inquiryId) {
              setActiveInquiry((prev) => {
                const prevCount = prev ? getInquiryMessages(prev).length : 0;
                const nextMsgs = getInquiryMessages(evt.inquiry!);
                const last = nextMsgs[nextMsgs.length - 1];
                if (nextMsgs.length > prevCount && last?.sender === 'admin' && !openRef.current) {
                  setUnreadReplies((c) => c + 1);
                }
                return evt.inquiry!;
              });
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onclose = () => {
          if (!active || stopped) return;
          consecutiveFailures += 1;
          if (consecutiveFailures > 5) return;
          const waitMs = retryMs;
          retryMs = Math.min(retryMs * 2, 30000);
          reconnectTimer = window.setTimeout(() => {
            if (!active || stopped) return;
            void syncThread().then((ok) => {
              if (ok && active && !stopped) connectWs();
            });
          }, waitMs);
        };
      } catch {
        // Fallback silently if WebSocket blocked
      }
    };

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        active &&
        !stopped &&
        (!ws || ws.readyState === WebSocket.CLOSED)
      ) {
        consecutiveFailures = 0;
        retryMs = 5000;
        connectWs();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    void syncThread().then((ok) => {
      if (ok && active && !stopped) connectWs();
    });

    return () => {
      active = false;
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [threadRef]);

  // Auto-scroll to bottom on new chat messages
  useEffect(() => {
    if (open && activeInquiry) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, activeInquiry?.messages?.length]);

  const handleOpen = () => {
    if (user) {
      if (!name) setName(user.fullName);
      if (!email) setEmail(user.email);
    }
    setUnreadReplies(0);
    setOpen(true);
  };

  const clearAttachment = () => {
    setAttachmentUrl('');
    setAttachmentKind(undefined);
    setAttachmentName('');
    setUploadError('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');

    const mimeType = inferMimeType(file);
    const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!check.ok || check.kind === 'audio') {
      setUploadError(
        check.error ||
          'Sube una foto de comprobante (JPG, PNG o WebP máx. 5 MB) o video corto (MP4/WebM máx. 15 MB).'
      );
      e.target.value = '';
      return;
    }

    if (check.kind === 'image') {
      const previewUrl = URL.createObjectURL(file);
      setPendingCrop({ file, mimeType, previewUrl });
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const { asset } = await tribuApi.uploadSupportMedia({
        filename: file.name,
        mimeType,
        dataBase64,
      });
      setAttachmentUrl(asset.url);
      setAttachmentKind(asset.kind);
      setAttachmentName(asset.name);
      // Uploading a receipt photo marks the message urgent by default
      setUrgent(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo subir el archivo.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const closePendingCrop = () => {
    if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
    setPendingCrop(null);
  };

  const handleConfirmCroppedImage = async (result: CroppedImageResult) => {
    setUploadError('');
    setUploading(true);
    try {
      const { asset } = await tribuApi.uploadSupportMedia(result);
      setAttachmentUrl(asset.url);
      setAttachmentKind(asset.kind);
      setAttachmentName(asset.name);
      setUrgent(true);
      closePendingCrop();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo subir el archivo.');
    } finally {
      setUploading(false);
    }
  };

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const localErrors = validateInquiryInput({ name, email, topic, message });
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const { inquiry, threadToken, requiresLoginForHistory } = await tribuApi.sendInquiry({
        source: 'soporte',
        name,
        email,
        phone: phone.trim() || undefined,
        topic,
        message,
        urgent,
        attachmentUrl: attachmentUrl || undefined,
        attachmentKind,
        attachmentName: attachmentName || undefined,
      });

      if (canWriteToCloud()) {
        void saveInquiryToCloud(inquiry);
      }
      setActiveInquiry(inquiry);
      setGuestHistoryNotice(Boolean(requiresLoginForHistory));
      if (threadToken) {
        const nextRef = { inquiryId: inquiry.id, threadToken };
        setThreadRef(nextRef);
        try {
          sessionStorage.setItem(SUPPORT_SESSION_KEY, JSON.stringify(nextRef));
        } catch {
          // ignore
        }
      }
      setMessage('');
      clearAttachment();
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      } else {
        setErrors({ general: err instanceof Error ? err.message : 'Error al enviar mensaje.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadRef || !activeInquiry) return;
    if (!replyText.trim() && !attachmentUrl) {
      setUploadError('Escribe un mensaje o adjunta una foto de comprobante.');
      return;
    }

    setUploadError('');
    setReplySending(true);
    try {
      const { inquiry } = await tribuApi.sendSupportMessage(
        threadRef.inquiryId,
        threadRef.threadToken,
        {
          text: replyText.trim(),
          attachmentUrl: attachmentUrl || undefined,
          attachmentKind,
          attachmentName: attachmentName || undefined,
          urgent: Boolean(attachmentUrl) || activeInquiry.urgent,
        }
      );
      if (canWriteToCloud()) {
        void saveInquiryToCloud(inquiry);
      }
      setActiveInquiry(inquiry);
      setReplyText('');
      clearAttachment();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo enviar el mensaje.');
    } finally {
      setReplySending(false);
    }
  };

  const handleStartNewConversation = () => {
    try {
      sessionStorage.removeItem(SUPPORT_SESSION_KEY);
    } catch {
      // ignore
    }
    setThreadRef(null);
    setActiveInquiry(null);
    setReplyText('');
    clearAttachment();
  };

  const activeMessages = activeInquiry ? getInquiryMessages(activeInquiry) : [];
  const whatsappDirectUrl = buildWhatsAppUrl(
    adminWhatsapp,
    activeInquiry
      ? `Hola Nariño Tribu (URGENTE · Radicado ${activeInquiry.id}). Soy ${activeInquiry.name}. Motivo: ${activeInquiry.topic}. ${
          activeMessages[activeMessages.length - 1]?.text || activeInquiry.message
        }`
      : `Hola Nariño Tribu, necesito ayuda rápida (${topic}).${
          name.trim() ? ` Soy ${name.trim()}.` : ''
        }${message.trim() ? ` ${message.trim()}` : ''}`
  );

  return (
    <>
      <button
        type="button"
        data-testid="support-fab-btn"
        onClick={handleOpen}
        aria-label="Abrir soporte y consultas de ruta"
        className="fixed z-40 bottom-5 right-4 sm:right-6 inline-flex items-center justify-center gap-2 h-11 px-4 rounded-full bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold shadow-[0_10px_28px_rgba(62,158,110,0.35)] hover:bg-[#4cb47f] transition-colors"
      >
        <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Soporte Tribu</span>
        {unreadReplies > 0 && (
          <span className="ml-0.5 min-w-5 h-5 px-1.5 rounded-full bg-[#D99B26] text-[#0B0E0D] text-[10px] font-bold flex items-center justify-center">
            {unreadReplies}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
        >
          <div className="w-full max-w-lg lg:max-w-4xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] shadow-2xl">
            {/* Sticky header with always-visible close X */}
            <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 bg-[#0E1311] border-b border-[#F3EFE6]/10">
              <div className="min-w-0">
                <h2
                  id="support-dialog-title"
                  className="font-display text-lg sm:text-xl font-bold text-[#F3EFE6]"
                >
                  Soporte Tribu · Chat directo
                </h2>
                <p className="text-xs text-[#9AA59F] mt-0.5">
                  Envía comprobantes de pago, fotos o consultas con notificación urgente al administrador.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Cerrar soporte"
                className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] shrink-0 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Hidden shared file input for receipt photo / video */}
            <input
              ref={fileInputRef}
              data-testid="support-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
              aria-label="Adjuntar foto de comprobante o video"
            />

            <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <aside
                data-testid="support-welcome-mascot"
                aria-label="Bienvenida de Soporte Tribu"
                className="lg:col-span-5 flex flex-col items-center justify-center text-center px-6 py-5 lg:py-6 border-b lg:border-b-0 lg:border-r border-[#F3EFE6]/10 select-none"
              >
                <div
                  data-testid="support-welcome-speech"
                  className="relative mb-3 max-w-[270px] sm:max-w-[290px] rounded-xl border border-[#D99B26]/40 bg-[#262417] px-4 py-2.5 shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
                >
                  <p className="font-display text-xs sm:text-sm font-bold tracking-wide text-[#F3EFE6] uppercase leading-snug">
                    EN LA TRIBU ESTAMOS SIEMPRE PARA TI. ¡CUENTA CON NOSOTROS CUANDO LO NECESITES!
                  </p>
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 -bottom-2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-[#262417] border-r border-b border-[#D99B26]/40"
                  />
                </div>

                <img
                  src="/assets/aistudio/Ni_o_aventurero_Nari_o_Tribu_99421a85.png"
                  alt="Niño aventurero de Nariño Tribu diciendo EN LA TRIBU ESTAMOS SIEMPRE PARA TI. ¡CUENTA CON NOSOTROS CUANDO LO NECESITES!"
                  referrerPolicy="no-referrer"
                  className="w-36 sm:w-44 lg:w-60 h-auto max-h-[200px] sm:max-h-[230px] lg:max-h-[320px] object-contain drop-shadow-[0_16px_28px_rgba(0,0,0,0.55)]"
                />
              </aside>

              <div className="lg:col-span-7 flex flex-col min-h-0 lg:overflow-hidden">
                {activeInquiry ? (
                  /* LIVE DIRECT CHAT VIEW */
                  <div
                    data-testid="support-live-chat"
                    className="flex-1 flex flex-col min-h-[360px] lg:min-h-0 overflow-hidden"
                  >
                {/* Thread metadata & WhatsApp quick link */}
                <div className="shrink-0 px-5 py-3 bg-[#151C19] border-b border-[#F3EFE6]/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-[#F3EFE6] font-semibold truncate flex items-center gap-1.5">
                      <span>{activeInquiry.topic}</span>
                      {activeInquiry.urgent && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-red-300 bg-red-950/70 border border-red-500/40 px-1.5 py-0.5 rounded">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          URGENTE
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] font-mono text-[#9AA59F]">
                      Chat único por usuario · {activeInquiry.id}
                    </p>
                  </div>
                  {!user && (
                    <button
                      type="button"
                      onClick={handleStartNewConversation}
                      className="text-[11px] text-[#9AA59F] hover:text-[#EAB344] underline whitespace-nowrap"
                    >
                      Cambiar correo
                    </button>
                  )}
                </div>

                {guestHistoryNotice && (
                  <div className="shrink-0 px-5 py-2.5 bg-[#D99B26]/12 border-b border-[#D99B26]/30 text-[11px] text-[#EAB344]">
                    Tu mensaje fue agregado a tu chat con el administrador. Inicia sesión con tu cuenta para ver el historial completo y seguir conversando en vivo.
                  </div>
                )}

                {whatsappDirectUrl && (
                  <div className="shrink-0 px-5 py-2.5 bg-[#0E1A14] border-b border-[#3E9E6E]/25 flex items-center justify-between gap-3 text-xs">
                    <span className="text-[#F3EFE6]/90">¿Necesitas respuesta inmediata?</span>
                    <a
                      href={whatsappDirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="support-whatsapp-btn"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B0E0D] font-semibold hover:brightness-110 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>WhatsApp rápido</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                )}

                {/* Chat messages stream */}
                <div
                  data-testid="support-chat-messages"
                  className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B0E0D]/70"
                >
                  {activeMessages.map((msg) => {
                    const isUser = msg.sender === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 space-y-2 border ${
                            isUser
                              ? 'bg-[#D99B26]/15 border-[#D99B26]/40 text-[#F3EFE6]'
                              : 'bg-[#181F1C] border-[#3E9E6E]/40 text-[#F3EFE6]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 text-[10px] font-mono text-[#9AA59F]">
                            <span className={isUser ? 'text-[#EAB344]' : 'text-[#3E9E6E]'}>
                              {isUser ? 'Tú' : msg.senderName || 'Administrador'}
                            </span>
                            <span>
                              {new Intl.DateTimeFormat('es-CO', {
                                hour: '2-digit',
                                minute: '2-digit',
                              }).format(new Date(msg.createdAt))}
                            </span>
                          </div>

                          {msg.text && (
                            <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {msg.text}
                            </p>
                          )}

                          {msg.attachmentUrl && isSafeMediaUrl(msg.attachmentUrl) && (
                            <div className="pt-1">
                              {msg.attachmentKind === 'video' ? (
                                <video
                                  src={msg.attachmentUrl}
                                  controls
                                  playsInline
                                  className="w-full max-h-48 rounded-lg bg-black"
                                />
                              ) : (
                                <a
                                  href={msg.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block rounded-lg overflow-hidden border border-[#F3EFE6]/15"
                                >
                                  <img
                                    src={msg.attachmentUrl}
                                    alt={msg.attachmentName || 'Comprobante adjunto'}
                                    className="w-full max-h-52 object-cover"
                                  />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Follow-up reply composer (shown when connected to live thread) */}
                {threadRef && (
                  <form
                    onSubmit={handleSendFollowUp}
                    className="shrink-0 p-4 bg-[#121715] border-t border-[#F3EFE6]/10 space-y-2.5"
                  >
                    {uploadError && (
                      <p role="alert" className="text-xs text-red-400">
                        {uploadError}
                      </p>
                    )}

                    {attachmentUrl && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] px-3 py-2 text-xs">
                        <span className="text-[#EAB344] truncate flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{attachmentName || 'Comprobante listo'}</span>
                        </span>
                        <button
                          type="button"
                          onClick={clearAttachment}
                          aria-label="Quitar adjunto"
                          className="text-red-300 hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="support-chat-attach-btn"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        title="Adjuntar foto de comprobante o video"
                        aria-label="Adjuntar foto de comprobante o video"
                        className="p-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#EAB344] hover:border-[#D99B26] disabled:opacity-50 shrink-0"
                      >
                        <Paperclip className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <input
                        type="text"
                        data-testid="support-chat-reply-input"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={
                          uploading
                            ? 'Subiendo comprobante...'
                            : 'Escribe un mensaje o adjunta foto de comprobante...'
                        }
                        className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/60"
                      />
                      <button
                        type="submit"
                        data-testid="support-chat-send-btn"
                        disabled={replySending || uploading}
                        aria-label="Enviar mensaje"
                        className="inline-flex items-center justify-center p-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] hover:bg-[#EAB344] disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              /* INITIAL FORM TO START DIRECT CHAT + UPLOAD RECEIPT */
              <form
                onSubmit={handleStartChat}
                noValidate
                className="flex-1 lg:overflow-y-auto p-5 space-y-4"
              >
                {errors.general && (
                  <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                    {errors.general}
                  </p>
                )}

                {whatsappDirectUrl && (
                  <a
                    href={whatsappDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="support-whatsapp-direct-link"
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#25D366]/40 bg-[#0E1D15] px-4 py-3 text-xs hover:border-[#25D366] transition-colors"
                  >
                    <span className="flex items-center gap-2.5 text-[#F3EFE6]">
                      <MessageCircle className="w-4 h-4 text-[#25D366] shrink-0" aria-hidden="true" />
                      <span>
                        <strong className="font-semibold">WhatsApp del Administrador</strong>
                        <span className="block text-[11px] text-[#9AA59F]">
                          Respuesta rápida directa por WhatsApp ({adminWhatsapp})
                        </span>
                      </span>
                    </span>
                    <ExternalLink className="w-4 h-4 text-[#25D366] shrink-0" aria-hidden="true" />
                  </a>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sup-name" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      Nombre completo
                    </label>
                    <input
                      id="sup-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Tu nombre"
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/60"
                    />
                    {errors.name && <p className="text-xs text-red-400 mt-1">{errors.name}</p>}
                  </div>

                  <div>
                    <label htmlFor="sup-email" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      Correo electrónico
                    </label>
                    <input
                      id="sup-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="caminante@correo.co"
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/60"
                    />
                    {errors.email && <p className="text-xs text-red-400 mt-1">{errors.email}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sup-phone" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      Tu WhatsApp / Teléfono (opcional)
                    </label>
                    <input
                      id="sup-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+57 310 000 0000"
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/60"
                    />
                  </div>

                  <div>
                    <label htmlFor="sup-topic" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      Motivo
                    </label>
                    <select
                      id="sup-topic"
                      value={topic}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTopic(val);
                        if (/comprobante|pago|urgente/i.test(val)) setUrgent(true);
                      }}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                    >
                      <option value="Enviar comprobante de pago">Enviar comprobante de pago</option>
                      <option value="Consulta sobre expedición">Consulta sobre expedición</option>
                      <option value="Soporte urgente con reserva o QR">Soporte urgente con reserva o QR</option>
                      <option value="Grupo privado o institucional">Grupo privado o institucional</option>
                      <option value="Estado de pedido en tienda">Estado de pedido en tienda</option>
                    </select>
                  </div>
                </div>

                {/* Receipt photo / multimedia attachment box */}
                <div className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D]/80 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-[#F3EFE6]">
                        Comprobante de pago o foto (opcional)
                      </p>
                      <p className="text-[11px] text-[#9AA59F]">
                        JPG, PNG, WebP (máx. 5 MB) o video corto (máx. 15 MB).
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="support-upload-receipt-btn"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#181F1C] px-3 py-1.5 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{uploading ? 'Subiendo...' : 'Subir foto / comprobante'}</span>
                    </button>
                  </div>

                  {uploadError && (
                    <p role="alert" className="text-xs text-red-400">
                      {uploadError}
                    </p>
                  )}

                  {attachmentUrl && (
                    <div
                      data-testid="support-receipt-preview"
                      className="relative rounded-lg overflow-hidden border border-[#D99B26]/40 bg-[#121715]"
                    >
                      {attachmentKind === 'video' ? (
                        <video
                          src={attachmentUrl}
                          controls
                          playsInline
                          className="w-full max-h-40 bg-black"
                        />
                      ) : (
                        <img
                          src={attachmentUrl}
                          alt="Vista previa de comprobante"
                          className="w-full max-h-40 object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={clearAttachment}
                        aria-label="Quitar comprobante adjunto"
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 border border-[#F3EFE6]/20 text-red-300 hover:bg-red-950/80"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="sup-msg" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Mensaje
                  </label>
                  <textarea
                    id="sup-msg"
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Indica tu código de reserva, comprobante de transferencia o consulta..."
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/60"
                  />
                  {errors.message && <p className="text-xs text-red-400 mt-1">{errors.message}</p>}
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#F3EFE6] cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="support-urgent-checkbox"
                    checked={urgent}
                    onChange={(e) => setUrgent(e.target.checked)}
                    className="accent-red-500"
                  />
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
                    Notificar como <strong>urgente</strong> al chat del administrador
                  </span>
                </label>

                <button
                  type="submit"
                  data-testid="support-submit-btn"
                  disabled={submitting || uploading}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  {submitting ? 'Abriendo chat directo...' : 'Enviar al chat directo'}
                </button>
              </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ImageCropModal
        pending={pendingCrop}
        defaultAspect="original"
        title="Visualizar y recortar comprobante"
        uploading={uploading}
        onCancel={closePendingCrop}
        onConfirm={(result) => void handleConfirmCroppedImage(result)}
      />
    </>
  );
}
