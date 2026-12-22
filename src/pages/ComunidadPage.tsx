import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Film,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Music,
  PenLine,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { SocialMediaEmbed } from '../components/SocialMediaEmbed';
import { WhatsAppText } from '../components/WhatsAppText';
import {
  ImageCropModal,
  type CroppedImageResult,
  type PendingCropImage,
} from '../components/ImageCropModal';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { useMobileCardMotion } from '../hooks/useMobileCardMotion';
import { ApiError, tribuApi } from '../utils/api';
import { startTrackedSession } from '../utils/analyticsTracker';
import { normalizeExternalMediaUrl } from '../utils/socialMediaEmbed';
import {
  filterPosts,
  isSafeMediaUrl,
  validateMediaFileMeta,
  validatePostInput,
} from '../utils/tribuLogic';
import type { CommunityPost, MemberUser, PostCategory } from '../types/tribu';

interface ComunidadPageProps {
  posts: CommunityPost[];
  initialSelectedPostId: string | null;
  user: MemberUser | null;
  onClearInitialPost: () => void;
  onPostCreated: (post: CommunityPost) => void;
  onPostUpdated: (post: CommunityPost) => void;
}

const CATEGORIES: PostCategory[] = ['Todos', 'Crónica', 'Anuncio', 'Foro', 'Bitácora'];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function inferMimeTypeFromFile(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  return '';
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export function ComunidadPage({
  posts,
  initialSelectedPostId,
  user,
  onClearInitialPost,
  onPostCreated,
  onPostUpdated,
}: ComunidadPageProps) {
  const [category, setCategory] = useState<PostCategory>('Todos');
  const [query, setQuery] = useState('');
  const [activePostId, setActivePostId] = useState<string | null>(initialSelectedPostId);

  // Comment state
  const [commentAuthor, setCommentAuthor] = useState(user?.fullName || '');
  const [commentText, setCommentText] = useState('');
  const [commentError, setCommentError] = useState('');
  const [commentSending, setCommentSending] = useState(false);

  // New Post modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<CommunityPost['category']>('Foro');
  const [newBody, setNewBody] = useState('');
  const [newAuthor, setNewAuthor] = useState(user?.fullName || '');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newVideoLinkInput, setNewVideoLinkInput] = useState('');
  const [showVideoLinkInput, setShowVideoLinkInput] = useState(false);
  const [newAudioUrl, setNewAudioUrl] = useState('');
  const [newAudioTitle, setNewAudioTitle] = useState('');
  const [uploadingKind, setUploadingKind] = useState<'image' | 'video' | 'audio' | null>(null);
  const [mediaError, setMediaError] = useState('');
  const [pendingImageCrop, setPendingImageCrop] = useState<PendingCropImage | null>(null);
  const [postErrors, setPostErrors] = useState<Record<string, string>>({});
  const [postSending, setPostSending] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  useModalDismiss(composerOpen && !pendingImageCrop, () => setComposerOpen(false));

  const activePost = posts.find((p) => p.id === activePostId) || null;
  const filtered = filterPosts(posts, { category, query });
  useMobileCardMotion(`${category}-${query}-${filtered.length}-${activePostId || ''}`);

  // Track real community post views & active reading time
  useEffect(() => {
    if (!activePost) return;
    return startTrackedSession('post', activePost.id, activePost.title);
  }, [activePost?.id]);

  const handleCloseReader = () => {
    setActivePostId(null);
    onClearInitialPost();
  };

  const resetComposer = () => {
    setNewTitle('');
    setNewBody('');
    setNewImageUrl('');
    setNewVideoUrl('');
    setNewVideoLinkInput('');
    setShowVideoLinkInput(false);
    setNewAudioUrl('');
    setNewAudioTitle('');
    setMediaError('');
    setPostErrors({});
  };

  const handleUploadMedia = async (
    expectedKind: 'image' | 'video' | 'audio',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaError('');

    const mimeType = inferMimeTypeFromFile(file);
    const validation = validateMediaFileMeta({ mimeType, sizeBytes: file.size });
    if (!validation.ok) {
      setMediaError(validation.error || 'Archivo no permitido.');
      e.target.value = '';
      return;
    }

    if (expectedKind === 'image' && validation.kind !== 'image') {
      setMediaError('Selecciona una foto JPG, PNG o WebP (máx. 5 MB).');
      e.target.value = '';
      return;
    }
    if (expectedKind === 'video' && validation.kind !== 'video') {
      setMediaError('Selecciona un video MP4 o WebM (máx. 15 MB).');
      e.target.value = '';
      return;
    }
    if (expectedKind === 'audio' && validation.kind !== 'audio') {
      setMediaError('Selecciona un archivo de música o audio MP3, WAV, OGG o M4A (máx. 15 MB).');
      e.target.value = '';
      return;
    }

    if (expectedKind === 'image') {
      const previewUrl = URL.createObjectURL(file);
      setPendingImageCrop({ file, mimeType, previewUrl });
      e.target.value = '';
      return;
    }

    setUploadingKind(expectedKind);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const { asset } = await tribuApi.uploadCommunityMedia({
        filename: file.name,
        mimeType,
        dataBase64,
      });
      if (expectedKind === 'video') {
        setNewVideoUrl(asset.url);
        setShowVideoLinkInput(false);
        setNewVideoLinkInput('');
      } else {
        setNewAudioUrl(asset.url);
        if (!newAudioTitle.trim()) {
          setNewAudioTitle(stripExtension(file.name).slice(0, 80) || 'Audio de la comunidad');
        }
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'No se pudo subir el archivo.');
    } finally {
      setUploadingKind(null);
      e.target.value = '';
    }
  };

  const closePendingImageCrop = () => {
    if (pendingImageCrop) URL.revokeObjectURL(pendingImageCrop.previewUrl);
    setPendingImageCrop(null);
  };

  const handleConfirmCroppedImage = async (result: CroppedImageResult) => {
    setMediaError('');
    setUploadingKind('image');
    try {
      const { asset } = await tribuApi.uploadCommunityMedia(result);
      setNewImageUrl(asset.url);
      closePendingImageCrop();
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'No se pudo subir la foto.');
    } finally {
      setUploadingKind(null);
    }
  };

  const handleAttachVideoLink = () => {
    setMediaError('');
    const normalized = normalizeExternalMediaUrl(newVideoLinkInput);
    if (!normalized || !isSafeMediaUrl(normalized)) {
      setMediaError(
        'Ingresa un enlace válido (https://... de YouTube, Instagram, Facebook, TikTok o Vimeo).'
      );
      return;
    }
    setNewVideoUrl(normalized);
    setNewVideoLinkInput('');
    setShowVideoLinkInput(false);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost) return;
    const author = user ? user.fullName : commentAuthor.trim();
    if (author.length < 2) {
      setCommentError('Ingresa tu nombre para participar en el hilo.');
      return;
    }
    if (commentText.trim().length < 4) {
      setCommentError('Escribe un comentario de al menos 4 caracteres.');
      return;
    }

    setCommentError('');
    setCommentSending(true);
    try {
      const { post } = await tribuApi.addComment(activePost.id, {
        authorName: author,
        content: commentText.trim(),
      });
      onPostUpdated(post);
      setCommentText('');
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Error al publicar el comentario.');
    } finally {
      setCommentSending(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const localErrors = validatePostInput({ title: newTitle, body: newBody });
    if (!user && newAuthor.trim().length < 2) {
      localErrors.author = 'Ingresa tu nombre o apodo de caminante.';
    }
    if (Object.keys(localErrors).length > 0) {
      setPostErrors(localErrors);
      return;
    }

    setPostErrors({});
    setPostSending(true);
    try {
      const { post } = await tribuApi.createPost({
        title: newTitle,
        category: newCategory,
        body: newBody,
        authorName: user ? user.fullName : newAuthor.trim(),
        imageUrl: newImageUrl || undefined,
        videoUrl: newVideoUrl || undefined,
        audioUrl: newAudioUrl || undefined,
        audioTitle: newAudioUrl ? newAudioTitle.trim() || 'Audio de la comunidad' : undefined,
      });
      onPostCreated(post);
      resetComposer();
      setComposerOpen(false);
      setActivePostId(post.id);
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setPostErrors(err.errors);
      } else {
        setPostErrors({ general: err instanceof Error ? err.message : 'No se pudo publicar.' });
      }
    } finally {
      setPostSending(false);
    }
  };

  if (activePost) {
    return (
      <article className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <button
          type="button"
          onClick={handleCloseReader}
          className="inline-flex items-center gap-2 text-sm text-[#9AA59F] hover:text-[#EAB344] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Volver a Nuestra Tribu
        </button>

        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#9AA59F]">
            <span className="text-[#EAB344]">{activePost.category}</span>
            <span aria-hidden="true">·</span>
            <span>{activePost.author}</span>
            <span aria-hidden="true">·</span>
            <span>{activePost.dateLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{activePost.readTime}</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6] leading-tight">
            {activePost.title}
          </h1>
        </header>

        {activePost.imageUrl && (
          <div
            data-testid="post-reader-image"
            className="aspect-[16/9] rounded-xl overflow-hidden border border-[#F3EFE6]/10"
          >
            <SafeImage
              src={activePost.imageUrl}
              alt={activePost.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {activePost.videoUrl && (
          <div data-testid="post-reader-video">
            <SocialMediaEmbed
              url={activePost.videoUrl}
              posterUrl={activePost.imageUrl}
              title={`Video · ${activePost.title}`}
            />
          </div>
        )}

        {activePost.audioUrl && isSafeMediaUrl(activePost.audioUrl) && (
          <div
            data-testid="post-reader-audio"
            className="rounded-xl border border-[#D99B26]/30 bg-[#121715] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-lg bg-[#181F1C] border border-[#D99B26]/40 flex items-center justify-center text-[#EAB344] shrink-0">
                <Music className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-mono text-[#EAB344]">Música / Audio de la comunidad</p>
                <p className="text-sm font-semibold text-[#F3EFE6] truncate">
                  {activePost.audioTitle || 'Audio adjunto'}
                </p>
              </div>
            </div>
            <audio
              controls
              preload="metadata"
              src={activePost.audioUrl}
              className="w-full h-10"
            />
          </div>
        )}

        <div className="space-y-4">
          {activePost.body.map((paragraph, idx) => (
            <WhatsAppText
              key={idx}
              text={paragraph}
              className="text-base leading-relaxed text-[#F3EFE6]/90"
            />
          ))}
        </div>

        {/* Comments thread */}
        <section className="pt-8 border-t border-[#F3EFE6]/10 space-y-6">
          <h2 className="font-display text-xl font-bold text-[#F3EFE6] flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
            Conversación ({activePost.comments.length})
          </h2>

          {activePost.comments.length === 0 ? (
            <p className="text-sm text-[#9AA59F]">Sé la primera persona en aportar a este tema.</p>
          ) : (
            <ul className="space-y-3" data-testid="comments-list">
              {activePost.comments.map((cmt) => (
                <li
                  key={cmt.id}
                  className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F3EFE6]">{cmt.authorName}</span>
                    <span className="font-mono text-[#9AA59F]">
                      {new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short' }).format(
                        new Date(cmt.createdAt)
                      )}
                    </span>
                  </div>
                  <WhatsAppText
                    text={cmt.content}
                    className="text-sm text-[#F3EFE6]/85 leading-relaxed"
                  />
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={handleAddComment}
            noValidate
            className="rounded-xl border border-[#F3EFE6]/12 bg-[#121715] p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#F3EFE6]">Dejar un aporte</h3>
            {commentError && <p className="text-xs text-red-400">{commentError}</p>}

            {!user && (
              <div>
                <label htmlFor="cmt-author" className="block text-xs text-[#9AA59F] mb-1">
                  Tu nombre
                </label>
                <input
                  id="cmt-author"
                  type="text"
                  value={commentAuthor}
                  onChange={(e) => setCommentAuthor(e.target.value)}
                  placeholder="Ej. Camilo Paredes"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2 text-sm text-[#F3EFE6]"
                />
              </div>
            )}

            <div>
              <label htmlFor="cmt-body" className="block text-xs text-[#9AA59F] mb-1">
                Comentario
              </label>
              <textarea
                id="cmt-body"
                rows={3}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Comparte tu experiencia o pregunta sobre esta ruta..."
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
              />
            </div>

            <button
              type="submit"
              disabled={commentSending}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {commentSending ? 'Publicando...' : 'Publicar comentario'}
            </button>
          </form>
        </section>
      </article>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div className="space-y-3">
          <p className="text-xs font-mono text-[#3E9E6E]">Voces del territorio</p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#F3EFE6]">
            Nuestra Tribu
          </h1>
          <p className="text-sm sm:text-base text-[#9AA59F] max-w-2xl">
            Crónicas de montaña, anuncios de temporada, fotos, videos, música local y foro abierto de la comunidad Nariño Tribu.
          </p>
        </div>

        <button
          type="button"
          data-testid="community-new-post-btn"
          onClick={() => setComposerOpen(true)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <PenLine className="w-4 h-4" aria-hidden="true" />
          Nueva publicación
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center pb-6 border-b border-[#F3EFE6]/10">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Categorías del feed">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={active}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                    : 'bg-[#121715] border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-4 h-4 text-[#9AA59F] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar crónica o tema..."
            aria-label="Buscar publicaciones de la comunidad"
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] pl-10 pr-4 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/70"
          />
        </div>
      </div>

      {/* Posts List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-12 text-center space-y-3">
          <p className="text-base font-semibold text-[#F3EFE6]">No hay publicaciones que coincidan</p>
          <button
            type="button"
            onClick={() => {
              setCategory('Todos');
              setQuery('');
            }}
            className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold"
          >
            Mostrar todas
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filtered.map((post, idx) => {
            const mediaLabels: string[] = [];
            if (post.imageUrl) mediaLabels.push('Foto');
            if (post.videoUrl) mediaLabels.push('Video');
            if (post.audioUrl) mediaLabels.push('Música');
            const isDirectVideo =
              Boolean(post.videoUrl) &&
              (post.videoUrl!.startsWith('/uploads/') ||
                /\.(mp4|webm|mov)(?:[?#].*)?$/i.test(post.videoUrl!));

            return (
              <article
                key={post.id}
                data-reveal-delay={idx % 2 === 0 ? '0' : '1'}
                className="tilt-card tribu-reveal rounded-xl border border-[#F3EFE6]/10 bg-[#121715] overflow-hidden hover:border-[#D99B26]/45 flex flex-col justify-between"
              >
                <div>
                  {post.imageUrl ? (
                    <div className="aspect-[16/9] w-full overflow-hidden">
                      <SafeImage
                        src={post.imageUrl}
                        alt={post.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : isDirectVideo && post.videoUrl ? (
                    <div className="aspect-[16/9] w-full overflow-hidden bg-black">
                      <video
                        src={post.videoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : null}

                  <div className="p-6 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#9AA59F]">
                      <span className="text-[#EAB344]">{post.category}</span>
                      {post.pinned && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#3E9E6E]">Destacado</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{post.dateLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{post.readTime}</span>
                      {mediaLabels.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#3E9E6E]">{mediaLabels.join(' · ')}</span>
                        </>
                      )}
                    </div>

                    <h2 className="font-display text-xl font-bold text-[#F3EFE6] leading-snug">
                      {post.title}
                    </h2>
                    <p className="text-sm text-[#9AA59F] leading-relaxed">{post.excerpt}</p>

                    {post.audioUrl && isSafeMediaUrl(post.audioUrl) && (
                      <div className="pt-2">
                        <div className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3 py-2 space-y-1.5">
                          <p className="text-[11px] font-mono text-[#EAB344] flex items-center gap-1.5 truncate">
                            <Music className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{post.audioTitle || 'Audio adjunto'}</span>
                          </p>
                          <audio
                            controls
                            preload="metadata"
                            src={post.audioUrl}
                            className="w-full h-8"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-6 pb-6 pt-3 border-t border-[#F3EFE6]/10 flex items-center justify-between text-xs">
                  <span className="text-[#9AA59F]">
                    Por {post.author} · {post.comments.length} comentarios
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePostId(post.id)}
                    className="font-semibold text-[#EAB344] hover:underline"
                  >
                    Leer publicación
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Composer Modal */}
      {composerOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="composer-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setComposerOpen(false);
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          >
          <div className="w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] shadow-2xl">
            <div className="shrink-0 flex items-center justify-between gap-3 px-6 py-4 bg-[#0E1311] border-b border-[#F3EFE6]/10">
              <h2 id="composer-title" className="font-display text-xl font-bold text-[#F3EFE6]">
                Compartir en Nuestra Tribu
              </h2>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Cerrar editor de publicación"
                className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleCreatePost}
              noValidate
              className="flex-1 overflow-y-auto p-6 space-y-4"
            >
              {postErrors.general && <p className="text-xs text-red-400">{postErrors.general}</p>}

              {!user && (
                <div>
                  <label htmlFor="new-author" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Tu nombre
                  </label>
                  <input
                    id="new-author"
                    type="text"
                    value={newAuthor}
                    onChange={(e) => setNewAuthor(e.target.value)}
                    placeholder="Ej. Daniela Muñoz"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {postErrors.author && <p className="text-xs text-red-400 mt-1">{postErrors.author}</p>}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="new-title" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Título
                  </label>
                  <input
                    id="new-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ej. Recomendaciones para caminar hacia Azufral"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {postErrors.title && <p className="text-xs text-red-400 mt-1">{postErrors.title}</p>}
                </div>
                <div>
                  <label htmlFor="new-cat" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Sección
                  </label>
                  <select
                    id="new-cat"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as CommunityPost['category'])}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2.5 text-sm text-[#F3EFE6]"
                  >
                    <option value="Foro">Foro</option>
                    <option value="Bitácora">Bitácora</option>
                    <option value="Crónica">Crónica</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="new-body" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                  Contenido
                </label>
                <textarea
                  id="new-body"
                  rows={4}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Comparte tu relato, pregunta o recomendación con otros caminantes de Nariño..."
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {postErrors.body && <p className="text-xs text-red-400 mt-1">{postErrors.body}</p>}
              </div>

              {/* Multimedia attachments: Photo, Video (upload or social link), Music/Audio */}
              <div
                data-testid="community-media-section"
                className="rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D]/80 p-4 space-y-3"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-[#F3EFE6]">
                    Adjuntar multimedia (opcional)
                  </p>
                  <p className="text-[11px] text-[#9AA59F]">
                    Sube una foto (máx. 5 MB), un video corto o enlace social (máx. 15 MB) y música o audio (MP3, WAV, OGG, M4A · máx. 15 MB).
                  </p>
                </div>

                {/* Hidden file inputs */}
                <input
                  ref={imageInputRef}
                  data-testid="community-image-file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleUploadMedia('image', e)}
                  className="sr-only"
                  aria-label="Subir foto para publicación"
                />
                <input
                  ref={videoInputRef}
                  data-testid="community-video-file-input"
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={(e) => void handleUploadMedia('video', e)}
                  className="sr-only"
                  aria-label="Subir video para publicación"
                />
                <input
                  ref={audioInputRef}
                  data-testid="community-audio-file-input"
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,.mp3,.wav,.ogg,.m4a"
                  onChange={(e) => void handleUploadMedia('audio', e)}
                  className="sr-only"
                  aria-label="Subir música o audio para publicación"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="community-upload-image-btn"
                    disabled={uploadingKind !== null}
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50"
                  >
                    <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{uploadingKind === 'image' ? 'Subiendo foto...' : 'Subir foto'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="community-upload-video-btn"
                    disabled={uploadingKind !== null}
                    onClick={() => videoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50"
                  >
                    <Film className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{uploadingKind === 'video' ? 'Subiendo video...' : 'Subir video'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="community-upload-audio-btn"
                    disabled={uploadingKind !== null}
                    onClick={() => audioInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50"
                  >
                    <Music className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{uploadingKind === 'audio' ? 'Subiendo música...' : 'Subir música'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="community-toggle-video-link-btn"
                    onClick={() => setShowVideoLinkInput((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs font-medium text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#D99B26]/50 transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Enlace de red social</span>
                  </button>
                </div>

                {showVideoLinkInput && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      data-testid="community-video-link-input"
                      value={newVideoLinkInput}
                      onChange={(e) => {
                        setNewVideoLinkInput(e.target.value);
                        setMediaError('');
                      }}
                      placeholder="https://youtube.com/..., instagram.com/reel/..., facebook.com/..."
                      aria-label="Enlace de video o red social"
                      className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6] font-mono"
                    />
                    <button
                      type="button"
                      data-testid="community-attach-video-link-btn"
                      onClick={handleAttachVideoLink}
                      className="px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] whitespace-nowrap"
                    >
                      Adjuntar enlace
                    </button>
                  </div>
                )}

                {mediaError && (
                  <p role="alert" className="text-xs text-red-400">
                    {mediaError}
                  </p>
                )}

                {/* Attached previews */}
                {newImageUrl && (
                  <div
                    data-testid="community-preview-image"
                    className="relative rounded-lg overflow-hidden border border-[#F3EFE6]/12 bg-[#121715]"
                  >
                    <img
                      src={newImageUrl}
                      alt="Vista previa de foto adjunta"
                      className="w-full max-h-48 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setNewImageUrl('')}
                      aria-label="Quitar foto adjunta"
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 border border-[#F3EFE6]/20 text-red-300 hover:bg-red-950/80"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {newVideoUrl && (
                  <div
                    data-testid="community-preview-video"
                    className="space-y-2 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#EAB344] font-medium flex items-center gap-1.5 truncate">
                        <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Video adjunto</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewVideoUrl('')}
                        aria-label="Quitar video adjunto"
                        className="inline-flex items-center gap-1 text-red-300 hover:underline shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Quitar
                      </button>
                    </div>
                    <SocialMediaEmbed url={newVideoUrl} posterUrl={newImageUrl || undefined} />
                  </div>
                )}

                {newAudioUrl && (
                  <div
                    data-testid="community-preview-audio"
                    className="space-y-2 rounded-lg border border-[#D99B26]/30 bg-[#121715] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#EAB344] font-medium flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5" aria-hidden="true" />
                        Música / Audio adjunto
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewAudioUrl('');
                          setNewAudioTitle('');
                        }}
                        aria-label="Quitar música adjunta"
                        className="inline-flex items-center gap-1 text-red-300 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Quitar
                      </button>
                    </div>
                    <input
                      type="text"
                      data-testid="community-audio-title-input"
                      value={newAudioTitle}
                      onChange={(e) => setNewAudioTitle(e.target.value)}
                      placeholder="Nombre de la canción o nota de voz"
                      aria-label="Nombre de la música o audio"
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-1.5 text-xs text-[#F3EFE6]"
                    />
                    <audio controls src={newAudioUrl} className="w-full h-9" />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-[#F3EFE6]/15 text-xs font-medium text-[#F3EFE6]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="community-publish-btn"
                  disabled={postSending || uploadingKind !== null}
                  className="px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
                >
                  {postSending ? 'Publicando...' : 'Publicar ahora'}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      <ImageCropModal
        pending={pendingImageCrop}
        defaultAspect="4:3"
        title="Visualizar y recortar foto"
        uploading={uploadingKind === 'image'}
        onCancel={closePendingImageCrop}
        onConfirm={(result) => void handleConfirmCroppedImage(result)}
      />
    </div>
  );
}
