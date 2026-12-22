import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  Paperclip,
  Save,
  Send,
} from 'lucide-react';
import {
  ImageCropModal,
  inferImageMimeType,
  type CroppedImageResult,
  type PendingCropImage,
} from '../ImageCropModal';
import { tribuApi } from '../../utils/api';
import {
  buildWhatsAppUrl,
  formatDonationAmount,
  getInquiryAttachments,
  getInquiryMessages,
  validateMediaFileMeta,
} from '../../utils/tribuLogic';
import type { Inquiry, MediaAsset, SiteConfig } from '../../types/tribu';

interface AdminSupportChatTabProps {
  inquiries: Inquiry[];
  siteConfig: SiteConfig;
  initialSelectedInquiryId?: string | null;
  canEditWhatsapp?: boolean;
  onInquiriesUpdated: (inquiries: Inquiry[]) => void;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onMediaLibraryUpdated?: (library: MediaAsset[]) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function sortInquiriesForChat(list: Inquiry[]): Inquiry[] {
  return [...list].sort((a, b) => {
    const aScore = (a.urgent && a.unreadByAdmin ? 4 : 0) + (a.unreadByAdmin ? 2 : 0) + (a.urgent && !a.resolved ? 1 : 0);
    const bScore = (b.urgent && b.unreadByAdmin ? 4 : 0) + (b.unreadByAdmin ? 2 : 0) + (b.urgent && !b.resolved ? 1 : 0);
    if (aScore !== bScore) return bScore - aScore;
    const aTime = new Date(a.lastMessageAt || a.createdAt).getTime();
    const bTime = new Date(b.lastMessageAt || b.createdAt).getTime();
    return bTime - aTime;
  });
}

export function AdminSupportChatTab({
  inquiries,
  siteConfig,
  initialSelectedInquiryId,
  canEditWhatsapp = true,
  onInquiriesUpdated,
  onSiteConfigUpdated,
  onMediaLibraryUpdated,
}: AdminSupportChatTabProps) {
  const [filter, setFilter] = useState<'todos' | 'urgentes' | 'sin-leer'>('todos');
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedInquiryId || null);

  // Admin WhatsApp quick config
  const [waInput, setWaInput] = useState(siteConfig.adminWhatsapp || '');
  const [waSaving, setWaSaving] = useState(false);
  const [waMsg, setWaMsg] = useState('');
  const [waErr, setWaErr] = useState('');

  // Reply composer
  const [replyText, setReplyText] = useState('');
  const [replyAttachmentUrl, setReplyAttachmentUrl] = useState('');
  const [replyAttachmentKind, setReplyAttachmentKind] = useState<'image' | 'video' | undefined>(
    undefined
  );
  const [replyAttachmentName, setReplyAttachmentName] = useState('');
  const [replyUploading, setReplyUploading] = useState(false);
  const [replySending, setReplySending] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [pendingCrop, setPendingCrop] = useState<PendingCropImage | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWaInput(siteConfig.adminWhatsapp || '');
  }, [siteConfig.adminWhatsapp]);

  useEffect(() => {
    if (initialSelectedInquiryId) {
      setSelectedId(initialSelectedInquiryId);
    }
  }, [initialSelectedInquiryId]);

  const sortedInquiries = useMemo(() => sortInquiriesForChat(inquiries), [inquiries]);

  const filteredInquiries = useMemo(() => {
    return sortedInquiries.filter((inq) => {
      if (filter === 'urgentes') return Boolean(inq.urgent) && !inq.resolved;
      if (filter === 'sin-leer') return Boolean(inq.unreadByAdmin);
      return true;
    });
  }, [sortedInquiries, filter]);

  const activeInquiry =
    sortedInquiries.find((i) => i.id === selectedId) || filteredInquiries[0] || null;

  useEffect(() => {
    if (!selectedId && filteredInquiries[0]) {
      setSelectedId(filteredInquiries[0].id);
    }
  }, [selectedId, filteredInquiries]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeInquiry?.id, activeInquiry?.messages?.length]);

  const handleSelectThread = async (inq: Inquiry) => {
    setSelectedId(inq.id);
    setReplyError('');
    if (inq.unreadByAdmin) {
      try {
        const res = await tribuApi.adminUpdateInquiry(inq.id, { unreadByAdmin: false });
        onInquiriesUpdated(res.inquiries);
      } catch {
        // non-blocking
      }
    }
  };

  const handleSaveWhatsapp = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaMsg('');
    setWaErr('');
    setWaSaving(true);
    try {
      const res = await tribuApi.adminUpdateSiteConfig({ adminWhatsapp: waInput.trim() });
      onSiteConfigUpdated(res.siteConfig);
      setWaMsg(
        res.siteConfig.adminWhatsapp
          ? `WhatsApp enlazado: ${res.siteConfig.adminWhatsapp}. Ya está activo en Soporte Tribu.`
          : 'Número de WhatsApp eliminado.'
      );
    } catch (err) {
      setWaErr(err instanceof Error ? err.message : 'No se pudo guardar el número de WhatsApp.');
    } finally {
      setWaSaving(false);
    }
  };

  const handleUploadReplyMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReplyError('');
    const mimeType = inferImageMimeType(file) || file.type;
    const check = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!check.ok || check.kind === 'audio') {
      setReplyError(check.error || 'Sube una imagen JPG/PNG/WebP (máx. 5 MB) o video MP4/WebM.');
      e.target.value = '';
      return;
    }

    if (check.kind === 'image') {
      const previewUrl = URL.createObjectURL(file);
      setPendingCrop({ file, mimeType, previewUrl });
      e.target.value = '';
      return;
    }

    setReplyUploading(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const { asset, mediaLibrary } = await tribuApi.adminUploadMedia({
        filename: file.name,
        mimeType,
        dataBase64,
      });
      setReplyAttachmentUrl(asset.url);
      setReplyAttachmentKind(asset.kind === 'video' ? 'video' : 'image');
      setReplyAttachmentName(asset.name);
      if (onMediaLibraryUpdated) onMediaLibraryUpdated(mediaLibrary);
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Error al subir archivo.');
    } finally {
      setReplyUploading(false);
      e.target.value = '';
    }
  };

  const closePendingCrop = () => {
    if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl);
    setPendingCrop(null);
  };

  const handleConfirmCroppedImage = async (result: CroppedImageResult) => {
    setReplyError('');
    setReplyUploading(true);
    try {
      const { asset, mediaLibrary } = await tribuApi.adminUploadMedia(result);
      setReplyAttachmentUrl(asset.url);
      setReplyAttachmentKind('image');
      setReplyAttachmentName(asset.name);
      if (onMediaLibraryUpdated) onMediaLibraryUpdated(mediaLibrary);
      closePendingCrop();
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Error al subir la imagen.');
    } finally {
      setReplyUploading(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInquiry) return;
    if (!replyText.trim() && !replyAttachmentUrl) {
      setReplyError('Escribe una respuesta o adjunta una imagen.');
      return;
    }
    setReplyError('');
    setReplySending(true);
    try {
      const res = await tribuApi.adminReplyInquiry(activeInquiry.id, {
        text: replyText.trim(),
        attachmentUrl: replyAttachmentUrl || undefined,
        attachmentKind: replyAttachmentKind,
        attachmentName: replyAttachmentName || undefined,
      });
      onInquiriesUpdated(res.inquiries);
      setReplyText('');
      setReplyAttachmentUrl('');
      setReplyAttachmentKind(undefined);
      setReplyAttachmentName('');
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'No se pudo enviar la respuesta.');
    } finally {
      setReplySending(false);
    }
  };

  const urgentCount = inquiries.filter((i) => i.urgent && !i.resolved).length;
  const unreadCount = inquiries.filter((i) => i.unreadByAdmin).length;
  const activeMessages = activeInquiry ? getInquiryMessages(activeInquiry) : [];

  const userWaUrl = activeInquiry?.phone
    ? buildWhatsAppUrl(
        activeInquiry.phone,
        `Hola ${activeInquiry.name}, te escribimos desde Nariño Tribu respecto a tu consulta (${activeInquiry.topic} · Radicado ${activeInquiry.id}): `
      )
    : null;

  const adminSelfWaUrl =
    activeInquiry && siteConfig.adminWhatsapp
      ? buildWhatsAppUrl(
          siteConfig.adminWhatsapp,
          `[ALERTA URGENTE · Nariño Tribu] Radicado ${activeInquiry.id} · ${activeInquiry.name} (${activeInquiry.email}${
            activeInquiry.phone ? ` · Tel: ${activeInquiry.phone}` : ''
          }) · ${activeInquiry.topic}: ${activeMessages[activeMessages.length - 1]?.text || activeInquiry.message}`
        )
      : null;

  return (
    <div data-testid="admin-support-chat-tab" className="space-y-6">
      {/* Quick Admin WhatsApp linking bar */}
      {canEditWhatsapp && (
        <>
          <form
            onSubmit={handleSaveWhatsapp}
            className="rounded-2xl border border-[#25D366]/30 bg-[#121715] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <p className="text-xs font-mono text-[#25D366] flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                WhatsApp del Administrador (respuesta rápida)
              </p>
              <p className="text-xs text-[#9AA59F]">
                Enlaza tu número de WhatsApp para que los caminantes puedan escribirte directamente desde Soporte Tribu y recibir alertas rápidas.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <input
                type="tel"
                data-testid="admin-whatsapp-input"
                value={waInput}
                onChange={(e) => {
                  setWaInput(e.target.value);
                  setWaMsg('');
                  setWaErr('');
                }}
                placeholder="+57 310 123 4567"
                aria-label="Número de WhatsApp del administrador"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2 text-sm font-mono text-[#F3EFE6] w-full sm:w-56"
              />
              <button
                type="submit"
                data-testid="admin-whatsapp-save-btn"
                disabled={waSaving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#25D366] text-[#0B0E0D] text-xs font-semibold hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                {waSaving ? 'Guardando...' : 'Guardar WhatsApp'}
              </button>
            </div>
          </form>
          {waMsg && <p className="text-xs text-[#3E9E6E] -mt-3">{waMsg}</p>}
          {waErr && <p className="text-xs text-red-400 -mt-3">{waErr}</p>}
        </>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar chats de soporte">
          <button
            type="button"
            onClick={() => setFilter('todos')}
            aria-pressed={filter === 'todos'}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              filter === 'todos'
                ? 'bg-[#D99B26] text-[#0B0E0D]'
                : 'border border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
            }`}
          >
            Todos ({inquiries.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('urgentes')}
            aria-pressed={filter === 'urgentes'}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              filter === 'urgentes'
                ? 'bg-red-500 text-white'
                : 'border border-red-500/35 bg-red-950/30 text-red-300 hover:bg-red-950/60'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            Urgentes ({urgentCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('sin-leer')}
            aria-pressed={filter === 'sin-leer'}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              filter === 'sin-leer'
                ? 'bg-[#3E9E6E] text-[#0B0E0D]'
                : 'border border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
            }`}
          >
            <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
            Sin leer ({unreadCount})
          </button>
        </div>
        <p className="text-xs font-mono text-[#3E9E6E]">
          Chat directo en tiempo real activo
        </p>
      </div>

      {/* Two-pane Chat Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[540px]">
        {/* Left: Conversation List */}
        <div className="lg:col-span-4 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] overflow-hidden flex flex-col max-h-[640px]">
          <div className="px-4 py-3 border-b border-[#F3EFE6]/10 bg-[#0E1311] text-xs font-semibold text-[#F3EFE6]">
            Conversaciones y comprobantes
          </div>

          {filteredInquiries.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#9AA59F]">
              No hay conversaciones en esta vista.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-[#F3EFE6]/10">
              {filteredInquiries.map((inq) => {
                const msgs = getInquiryMessages(inq);
                const last = msgs[msgs.length - 1];
                const hasAttachment = msgs.some((m) => Boolean(m.attachmentUrl));
                const isSelected = activeInquiry?.id === inq.id;

                return (
                  <button
                    key={inq.id}
                    type="button"
                    data-testid={`admin-chat-thread-${inq.id}`}
                    onClick={() => void handleSelectThread(inq)}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      isSelected
                        ? 'bg-[#181F1C] border-l-2 border-l-[#D99B26]'
                        : 'hover:bg-[#161D1A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#F3EFE6] truncate flex items-center gap-2">
                        {inq.unreadByAdmin && (
                          <span
                            aria-label="Mensaje sin leer"
                            className="w-2 h-2 rounded-full bg-red-400 shrink-0"
                          />
                        )}
                        <span className="truncate">{inq.name}</span>
                      </span>
                      {inq.urgent && !inq.resolved && (
                        <span className="text-[10px] font-mono font-bold text-red-300 bg-red-950/80 border border-red-500/40 px-1.5 py-0.5 rounded shrink-0">
                          URGENTE
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#EAB344] truncate">
                      {inq.topic}
                      {inq.donationAmount
                        ? ` · ${formatDonationAmount(inq.donationAmount, inq.donationCurrency)}`
                        : ''}
                      {hasAttachment ? ' · Comprobante adjunto' : ''}
                    </p>
                    <p className="text-xs text-[#9AA59F] line-clamp-2">{last?.text || inq.message}</p>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#9AA59F]/80">
                      <span>{inq.id}</span>
                      <span>{inq.resolved ? 'Resuelto' : `${msgs.length} mensajes`}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Direct Chat */}
        <div className="lg:col-span-8 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] overflow-hidden flex flex-col max-h-[640px]">
          {!activeInquiry ? (
            <div className="flex-1 flex items-center justify-center p-10 text-sm text-[#9AA59F]">
              Selecciona una conversación para revisar comprobantes y responder en directo.
            </div>
          ) : (
            <>
              {/* Active thread header */}
              <div className="shrink-0 p-4 bg-[#0E1311] border-b border-[#F3EFE6]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-[#F3EFE6] truncate">
                      {activeInquiry.name}
                    </h3>
                    {activeInquiry.urgent && !activeInquiry.resolved && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-red-300 bg-red-950/80 border border-red-500/40 px-1.5 py-0.5 rounded">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        URGENTE
                      </span>
                    )}
                    {activeInquiry.resolved && (
                      <span className="text-[10px] font-mono font-semibold text-[#3E9E6E]">
                        · Resuelto
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#9AA59F] truncate">
                    {activeInquiry.email}
                    {activeInquiry.phone ? ` · ${activeInquiry.phone}` : ''} · {activeInquiry.topic}
                    {activeInquiry.donationAmount
                      ? ` · Aporte: ${formatDonationAmount(
                          activeInquiry.donationAmount,
                          activeInquiry.donationCurrency
                        )}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {userWaUrl && (
                    <a
                      href={userWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="admin-reply-user-whatsapp-link"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B0E0D] text-xs font-semibold hover:brightness-110 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Responder WhatsApp
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                  {!userWaUrl && adminSelfWaUrl && (
                    <a
                      href={adminSelfWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#25D366]/50 text-[#25D366] text-xs font-semibold hover:bg-[#25D366]/10 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Reenviar a mi WhatsApp
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await tribuApi.adminUpdateInquiry(activeInquiry.id, {
                        urgent: !activeInquiry.urgent,
                      });
                      onInquiriesUpdated(res.inquiries);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-red-500/35 text-xs text-red-300 hover:bg-red-950/40 whitespace-nowrap"
                  >
                    {activeInquiry.urgent ? 'Quitar urgente' : 'Marcar urgente'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await tribuApi.adminUpdateInquiry(activeInquiry.id, {
                        resolved: !activeInquiry.resolved,
                        unreadByAdmin: false,
                      });
                      onInquiriesUpdated(res.inquiries);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#F3EFE6] hover:border-[#3E9E6E] whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
                    {activeInquiry.resolved ? 'Reabrir' : 'Resolver'}
                  </button>
                </div>
              </div>

              {/* Messages stream */}
              <div
                data-testid="admin-chat-messages"
                className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B0E0D]/70"
              >
                {activeMessages.map((msg) => {
                  const isAdminMsg = msg.sender === 'admin';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 space-y-2 border ${
                          isAdminMsg
                            ? 'bg-[#D99B26]/15 border-[#D99B26]/40 text-[#F3EFE6]'
                            : 'bg-[#181F1C] border-[#F3EFE6]/12 text-[#F3EFE6]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[10px] font-mono text-[#9AA59F]">
                          <span className={isAdminMsg ? 'text-[#EAB344]' : 'text-[#3E9E6E]'}>
                            {isAdminMsg ? 'Tú (Administrador)' : msg.senderName}
                          </span>
                          <span>
                            {new Intl.DateTimeFormat('es-CO', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            }).format(new Date(msg.createdAt))}
                          </span>
                        </div>

                        {msg.text && (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {msg.text}
                          </p>
                        )}

                        {(() => {
                          const msgAttachments = getInquiryAttachments(msg);
                          if (msgAttachments.length === 0) return null;
                          return (
                            <div className="pt-1 space-y-2">
                              {msgAttachments.map((att, idx) => (
                                <div key={`${msg.id}-att-${idx}`} className="space-y-1">
                                  {att.kind === 'video' ? (
                                    <video
                                      src={att.url}
                                      controls
                                      playsInline
                                      className="w-full max-h-60 rounded-lg bg-black"
                                    />
                                  ) : (
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block rounded-lg overflow-hidden border border-[#D99B26]/35 hover:border-[#D99B26]"
                                    >
                                      <img
                                        data-testid="admin-chat-receipt-img"
                                        src={att.url}
                                        alt={att.name || `Comprobante adjunto ${idx + 1}`}
                                        className="w-full max-h-64 object-contain bg-black/50"
                                      />
                                    </a>
                                  )}
                                  <a
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] font-mono text-[#EAB344] hover:underline"
                                  >
                                    <ImageIcon className="w-3 h-3" aria-hidden="true" />
                                    <span>
                                      Abrir comprobante completo ({att.name || `archivo ${idx + 1}`})
                                    </span>
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Admin reply composer */}
              <form
                onSubmit={handleSendReply}
                className="shrink-0 p-4 bg-[#121715] border-t border-[#F3EFE6]/10 space-y-2.5"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                  onChange={(e) => void handleUploadReplyMedia(e)}
                  className="sr-only"
                  aria-label="Adjuntar archivo en respuesta del administrador"
                />

                {replyError && (
                  <p role="alert" className="text-xs text-red-400">
                    {replyError}
                  </p>
                )}

                {replyAttachmentUrl && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] px-3 py-1.5 text-xs">
                    <span className="text-[#EAB344] truncate">
                      Adjunto listo: {replyAttachmentName || 'archivo'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyAttachmentUrl('');
                        setReplyAttachmentKind(undefined);
                        setReplyAttachmentName('');
                      }}
                      className="text-red-300 hover:underline shrink-0"
                    >
                      Quitar
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={replyUploading}
                    onClick={() => fileInputRef.current?.click()}
                    title="Adjuntar imagen o video"
                    aria-label="Adjuntar imagen o video"
                    className="p-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#EAB344] hover:border-[#D99B26] disabled:opacity-50 shrink-0"
                  >
                    <Paperclip className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <input
                    type="text"
                    data-testid="admin-chat-reply-input"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      replyUploading
                        ? 'Subiendo archivo...'
                        : 'Responder directamente al caminante en el chat...'
                    }
                    className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  <button
                    type="submit"
                    data-testid="admin-chat-reply-btn"
                    disabled={replySending || replyUploading}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{replySending ? 'Enviando...' : 'Responder'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      <ImageCropModal
        pending={pendingCrop}
        defaultAspect="original"
        title="Visualizar y recortar imagen"
        uploading={replyUploading}
        onCancel={closePendingCrop}
        onConfirm={(result) => void handleConfirmCroppedImage(result)}
      />
    </div>
  );
}
