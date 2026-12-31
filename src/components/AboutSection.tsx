import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Eye,
  MapPin,
  MessageSquarePlus,
  ShieldCheck,
  Star,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SafeImage } from './SafeImage';
import { WhatsAppText } from './WhatsAppText';
import { ApiError, tribuApi } from '../utils/api';
import {
  formatRntDisplayNumber,
  isSafeMediaUrl,
  resolveAboutDescription,
  validateReviewInput,
} from '../utils/tribuLogic';
import type { AboutContent, Expedition, MemberUser, UserReview } from '../types/tribu';

interface AboutSectionProps {
  about: AboutContent;
  reviews: UserReview[];
  expeditions: Expedition[];
  user: MemberUser | null;
  onReviewCreated: (review: UserReview) => void;
}

const MY_REVIEWS_STORAGE_KEY = 'narino_tribu_my_reviews_v1';

function readMySavedReviews(): UserReview[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MY_REVIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as UserReview[]) : [];
  } catch {
    return [];
  }
}

function saveMyReviewLocally(review: UserReview) {
  if (typeof window === 'undefined') return;
  try {
    const existing = readMySavedReviews().filter((r) => r.id !== review.id);
    const next = [review, ...existing].slice(0, 20);
    localStorage.setItem(MY_REVIEWS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function AboutSection({
  about,
  reviews,
  expeditions,
  user,
  onReviewCreated,
}: AboutSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [authorName, setAuthorName] = useState(user?.fullName || '');
  const [originCity, setOriginCity] = useState(user?.city || 'Pasto, Nariño');
  const [expeditionName, setExpeditionName] = useState(expeditions[0]?.title || '');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [myLocalReviews, setMyLocalReviews] = useState<UserReview[]>(() => readMySavedReviews());
  const [rntModalOpen, setRntModalOpen] = useState(false);
  const [rntZoomed, setRntZoomed] = useState(false);

  const formattedRnt = formatRntDisplayNumber(about.rntNumber);
  const certificateUrl =
    about.rntCertificateImageUrl && isSafeMediaUrl(about.rntCertificateImageUrl)
      ? about.rntCertificateImageUrl
      : '';

  useEffect(() => {
    if (!rntModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRntModalOpen(false);
        setRntZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rntModalOpen]);

  const myLocalIds = new Set(myLocalReviews.map((r) => r.id));
  const verifiedReviews = reviews.filter((r) => r.featured);
  const mergedVisibleMap = new Map<string, UserReview>();
  for (const r of reviews) {
    const isMine =
      (user?.id && r.authorUserId && r.authorUserId === user.id) || myLocalIds.has(r.id);
    if (r.featured || isMine) {
      mergedVisibleMap.set(r.id, r);
    }
  }
  // Ensure author still sees their own newly posted pending review even after reloading as guest
  for (const localRev of myLocalReviews) {
    if (!mergedVisibleMap.has(localRev.id)) {
      const serverMatch = reviews.find((r) => r.id === localRev.id);
      if (serverMatch) {
        mergedVisibleMap.set(serverMatch.id, serverMatch);
      } else {
        mergedVisibleMap.set(localRev.id, localRev);
      }
    }
  }
  const visibleReviews = Array.from(mergedVisibleMap.values());
  const avgRating =
    verifiedReviews.length > 0
      ? (verifiedReviews.reduce((sum, r) => sum + r.rating, 0) / verifiedReviews.length).toFixed(1)
      : '5.0';

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveAuthor = user ? user.fullName : authorName;
    const localErrors = validateReviewInput({
      authorName: effectiveAuthor,
      expeditionName,
      rating,
      comment,
    });
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const { review } = await tribuApi.createReview({
        authorName: effectiveAuthor,
        originCity,
        expeditionName,
        rating,
        comment,
      });
      saveMyReviewLocally(review);
      setMyLocalReviews((prev) => [review, ...prev.filter((r) => r.id !== review.id)].slice(0, 20));
      onReviewCreated(review);
      setComment('');
      setSubmittedOk(true);
      setFormOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      } else {
        setErrors({ general: err instanceof Error ? err.message : 'No se pudo publicar tu reseña.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="quienes-somos"
      data-testid="quienes-somos-section"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-t border-[#F3EFE6]/10 space-y-14"
    >
      {/* Top editorial split: Quiénes Somos + RNT credential */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-4">
          <p className="text-xs font-mono text-[#EAB344]">{about.subtitle}</p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6]">
            {about.title}
          </h2>
          <WhatsAppText
            text={resolveAboutDescription(about.description)}
            className="text-sm sm:text-base text-[#9AA59F] leading-relaxed"
          />
        </div>

        {/* RNT Verification Card */}
        <aside
          data-testid="rnt-credential-card"
          className="lg:col-span-5 rounded-2xl border border-[#D99B26]/30 bg-[#121715]/90 p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-mono text-[#3E9E6E] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Respaldo formal de operación
              </p>
              <h3 className="font-display text-lg font-bold text-[#F3EFE6]">
                Registro Nacional de Turismo (RNT)
              </h3>
            </div>
            <Award className="w-6 h-6 text-[#D99B26] shrink-0" aria-hidden="true" />
          </div>

          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] px-4 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              {formattedRnt ? (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
                  <span className="text-xs text-[#9AA59F] shrink-0">N.° de Registro</span>
                  <span
                    data-testid="rnt-number-value"
                    className="font-mono text-lg font-bold text-[#EAB344] tabular-nums"
                  >
                    {formattedRnt}
                  </span>
                </div>
              ) : (
                <p data-testid="rnt-number-value" className="text-xs font-mono text-[#9AA59F]">
                  {about.rntStatusLabel}
                </p>
              )}

              <button
                type="button"
                data-testid="rnt-certificate-eye-button"
                onClick={() => {
                  setRntZoomed(false);
                  setRntModalOpen(true);
                }}
                aria-label="Ver registro de turismo y Cámara de Comercio"
                title={
                  certificateUrl
                    ? 'Ver certificado de Cámara de Comercio y RNT'
                    : 'Ver respaldo de empresa registrada'
                }
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#D99B26]/45 bg-[#181F1C] text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors shrink-0 focus:outline-none focus:ring-2 focus:ring-[#D99B26]"
              >
                <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold">Ver</span>
              </button>
            </div>

            <p className="text-[11px] font-mono text-[#3E9E6E] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {certificateUrl
                ? 'Empresa registrada · Haz clic en el ojo para verificar el documento'
                : 'Empresa registrada · Consulta el respaldo del RNT'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
            <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#181F1C]/60 px-3 py-2.5">
              <p className="text-[#9AA59F]">Excursiones documentadas</p>
              <p className="font-mono text-base font-bold text-[#F3EFE6] tabular-nums mt-0.5">
                {about.pastExcursions.length}
              </p>
            </div>
            <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#181F1C]/60 px-3 py-2.5">
              <p className="text-[#9AA59F]">Valoración caminantes</p>
              <p className="font-mono text-base font-bold text-[#EAB344] tabular-nums mt-0.5">
                {avgRating} / 5.0
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Modal: Certificado Cámara de Comercio y Registro Nacional de Turismo */}
      {rntModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rnt-modal-title"
          data-testid="rnt-certificate-modal"
          className="fixed inset-0 z-50 bg-[#0B0E0D]/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            setRntModalOpen(false);
            setRntZoomed(false);
          }}
        >
          <div
            className="relative w-full max-w-3xl rounded-2xl border border-[#D99B26]/35 bg-[#121715] p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-mono text-[#3E9E6E] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Empresa formalmente registrada
                </p>
                <h3
                  id="rnt-modal-title"
                  className="font-display text-xl font-bold text-[#F3EFE6]"
                >
                  Registro de Turismo y Cámara de Comercio
                </h3>
                {formattedRnt && (
                  <p className="text-xs font-mono text-[#EAB344]">{formattedRnt}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {certificateUrl && (
                  <button
                    type="button"
                    onClick={() => setRntZoomed((z) => !z)}
                    aria-label={rntZoomed ? 'Ajustar tamaño del registro' : 'Acercar registro'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors"
                  >
                    {rntZoomed ? (
                      <>
                        <ZoomOut className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                        Ajustar
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                        Acercar
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRntModalOpen(false);
                    setRntZoomed(false);
                  }}
                  aria-label="Cerrar visor de registro de turismo"
                  className="p-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#D99B26]/50 transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {certificateUrl ? (
              <div
                data-testid="rnt-certificate-image-wrap"
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-2 sm:p-3 overflow-auto flex-1"
              >
                <div className={rntZoomed ? 'min-w-[900px]' : 'flex items-center justify-center'}>
                  <SafeImage
                    src={certificateUrl}
                    alt="Certificado de Cámara de Comercio y Registro Nacional de Turismo de Nariño Tribu"
                    className={
                      rntZoomed
                        ? 'w-full h-auto rounded-lg'
                        : 'max-h-[68vh] w-auto max-w-full object-contain rounded-lg mx-auto'
                    }
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-6 space-y-3 text-center">
                <Award className="w-10 h-10 text-[#D99B26] mx-auto" aria-hidden="true" />
                {formattedRnt && (
                  <p className="font-mono text-2xl font-bold text-[#EAB344]">{formattedRnt}</p>
                )}
                <p className="text-sm text-[#F3EFE6] font-medium">
                  Registro Nacional de Turismo activo · Operación formal en Nariño
                </p>
                <p className="text-xs text-[#9AA59F] max-w-md mx-auto leading-relaxed">
                  La foto del certificado de Cámara de Comercio / RNT aparecerá aquí tan pronto el
                  administrador la cargue desde el panel de gestión.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Excursiones Realizadas */}
      {about.pastExcursions.length > 0 && (
        <div className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#3E9E6E]">Memoria en ruta</p>
            <h3 className="font-display text-2xl font-bold text-[#F3EFE6]">
              Excursiones realizadas
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {about.pastExcursions.map((item) => (
              <article
                key={item.id}
                data-testid="past-excursion-card"
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715]/90 overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0B0E0D]">
                  {item.videoUrl ? (
                    <video
                      src={item.videoUrl}
                      poster={item.imageUrl}
                      controls
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="p-5 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#9AA59F]">
                      <span className="text-[#EAB344]">{item.dateLabel}</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
                        {item.participantsCount} caminantes
                      </span>
                    </div>
                    <h4 className="font-display text-base font-bold text-[#F3EFE6]">{item.title}</h4>
                    <p className="text-xs text-[#9AA59F] leading-relaxed">{item.summary}</p>
                  </div>
                  <p className="text-xs text-[#9AA59F] pt-2 border-t border-[#F3EFE6]/10 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#D99B26] shrink-0" aria-hidden="true" />
                    <span>{item.location}</span>
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Comentarios y Reseñas de Usuarios */}
      <div className="space-y-6 pt-4 border-t border-[#F3EFE6]/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#EAB344]">Voces de la Tribu</p>
            <h3 className="font-display text-2xl font-bold text-[#F3EFE6]">
              Comentarios y reseñas de caminantes
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setFormOpen((v) => !v);
              setSubmittedOk(false);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors self-start sm:self-auto"
          >
            <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            {formOpen ? 'Cerrar formulario' : 'Compartir mi experiencia'}
          </button>
        </div>

        {submittedOk && (
          <div
            data-testid="review-confirmation"
            className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-3 flex items-center gap-2.5 text-sm text-[#F3EFE6]"
          >
            <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
            <span>
              ¡Gracias por tu reseña! Ya puedes verla aquí y aparecerá para toda la comunidad una vez el administrador la verifique.
            </span>
          </div>
        )}

        {formOpen && (
          <form
            onSubmit={handleSubmitReview}
            noValidate
            className="rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-4"
          >
            <h4 className="font-display text-lg font-bold text-[#F3EFE6]">
              Cuéntale a la comunidad cómo fue tu ruta
            </h4>
            {errors.general && <p className="text-xs text-red-400">{errors.general}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {!user && (
                <div>
                  <label htmlFor="rev-author" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Tu nombre
                  </label>
                  <input
                    id="rev-author"
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Ej. Andrés Paz"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                  />
                  {errors.authorName && <p className="text-xs text-red-400 mt-1">{errors.authorName}</p>}
                </div>
              )}

              <div>
                <label htmlFor="rev-city" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Ciudad de origen
                </label>
                <input
                  id="rev-city"
                  type="text"
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
              </div>

              <div>
                <label htmlFor="rev-exp" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Expedición realizada
                </label>
                <input
                  id="rev-exp"
                  type="text"
                  value={expeditionName}
                  onChange={(e) => setExpeditionName(e.target.value)}
                  list="exp-titles-list"
                  placeholder="Nombre de la ruta"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
                />
                <datalist id="exp-titles-list">
                  {expeditions.map((exp) => (
                    <option key={exp.id} value={exp.title} />
                  ))}
                </datalist>
                {errors.expeditionName && (
                  <p className="text-xs text-red-400 mt-1">{errors.expeditionName}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#F3EFE6]">Calificación</span>
              <div className="flex items-center gap-1.5" role="group" aria-label="Calificación en estrellas">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`${star} ${star === 1 ? 'estrella' : 'estrellas'}`}
                    aria-pressed={rating === star}
                    className="p-1.5 rounded-lg border border-[#F3EFE6]/12 bg-[#0B0E0D] hover:border-[#D99B26]"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        star <= rating ? 'fill-[#D99B26] text-[#D99B26]' : 'text-[#9AA59F]'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="rev-comment" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                Tu experiencia
              </label>
              <textarea
                id="rev-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="¿Qué fue lo que más disfrutaste del recorrido, los líderes de expedición y el territorio?"
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
              />
              {errors.comment && <p className="text-xs text-red-400 mt-1">{errors.comment}</p>}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
            >
              {submitting ? 'Publicando...' : 'Publicar reseña'}
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {visibleReviews.map((rev) => (
            <article
              key={rev.id}
              data-testid="review-card"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715]/90 p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5" aria-label={`Calificación ${rev.rating} de 5`}>
                    {Array.from({ length: 5 }, (_, idx) => (
                      <Star
                        key={idx}
                        className={`w-3.5 h-3.5 ${
                          idx < rev.rating ? 'fill-[#D99B26] text-[#D99B26]' : 'text-[#9AA59F]/30'
                        }`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-mono text-[#9AA59F]">{rev.dateLabel}</span>
                </div>
                <p className="text-sm text-[#F3EFE6]/90 leading-relaxed">“{rev.comment}”</p>
              </div>

              <div className="pt-3 border-t border-[#F3EFE6]/10 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#F3EFE6] truncate">{rev.authorName}</p>
                  {!rev.featured && (
                    <span className="shrink-0 rounded border border-[#D99B26]/45 bg-[#D99B26]/12 px-1.5 py-0.5 text-[10px] font-mono text-[#EAB344]">
                      Pendiente de verificación
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#9AA59F]">{rev.originCity}</p>
                <p className="text-[11px] font-mono text-[#EAB344] truncate">{rev.expeditionName}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
