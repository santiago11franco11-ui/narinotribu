import { useState } from 'react';
import { ExternalLink, Film, Image as ImageIcon, Play } from 'lucide-react';
import { useResolvedMediaUrl } from '../utils/cloudStore';
import { resolveSocialMediaEmbed } from '../utils/socialMediaEmbed';
import type { ExpeditionMediaItem } from '../types/tribu';

interface SocialMediaEmbedProps {
  url: string;
  kind?: ExpeditionMediaItem['kind'];
  title?: string;
  posterUrl?: string;
}

export function SocialMediaEmbed({
  url,
  kind = 'auto',
  title,
  posterUrl,
}: SocialMediaEmbedProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolved = resolveSocialMediaEmbed(url, kind);
  const displayMediaUrl = useResolvedMediaUrl(resolved.valid ? resolved.canonicalUrl : '');
  const displayPosterUrl = useResolvedMediaUrl(posterUrl);

  if (!resolved.valid) return null;

  const caption = title?.trim();

  if (resolved.renderMode === 'video') {
    return (
      <figure
        data-testid="expedition-media-video"
        className="rounded-xl overflow-hidden border border-[#F3EFE6]/12 bg-[#0B0E0D]"
      >
        <video
          src={displayMediaUrl || resolved.canonicalUrl}
          poster={displayPosterUrl || undefined}
          controls
          playsInline
          className="w-full max-h-64 object-cover bg-black"
        />
        {caption && (
          <figcaption className="px-3.5 py-2 text-xs text-[#9AA59F] border-t border-[#F3EFE6]/10">
            {caption}
          </figcaption>
        )}
      </figure>
    );
  }

  if (resolved.renderMode === 'image' && !imgFailed) {
    return (
      <figure
        data-testid="expedition-media-image"
        className="rounded-xl overflow-hidden border border-[#F3EFE6]/12 bg-[#0B0E0D]"
      >
        <img
          src={displayMediaUrl || resolved.canonicalUrl}
          alt={caption || 'Imagen de la expedición'}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full max-h-72 object-cover"
        />
        {caption && (
          <figcaption className="px-3.5 py-2 text-xs text-[#9AA59F] border-t border-[#F3EFE6]/10 flex items-center justify-between gap-2">
            <span className="truncate">{caption}</span>
            {resolved.canonicalUrl.startsWith('https://') && (
              <a
                href={resolved.canonicalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#EAB344] hover:underline shrink-0"
              >
                <span>Abrir</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </figcaption>
        )}
      </figure>
    );
  }

  if (resolved.renderMode === 'iframe' && resolved.embedUrl) {
    const frameHeightClass =
      resolved.aspectRatio === 'vertical'
        ? 'h-[420px] sm:h-[460px]'
        : resolved.aspectRatio === 'post'
        ? 'h-[380px] sm:h-[420px]'
        : 'aspect-video';

    return (
      <figure
        data-testid={`expedition-media-embed-${resolved.platform}`}
        className="rounded-xl overflow-hidden border border-[#F3EFE6]/12 bg-[#0B0E0D]"
      >
        <div className={`w-full bg-black ${frameHeightClass}`}>
          <iframe
            src={resolved.embedUrl}
            title={caption || `${resolved.platformLabel} · Nariño Tribu`}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
        <figcaption className="px-3.5 py-2 text-xs text-[#9AA59F] border-t border-[#F3EFE6]/10 flex items-center justify-between gap-3">
          <span className="truncate">
            <span className="text-[#F3EFE6] font-medium">{resolved.platformLabel}</span>
            {caption ? ` · ${caption}` : ''}
          </span>
          <a
            href={resolved.canonicalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#EAB344] hover:underline whitespace-nowrap shrink-0"
          >
            <span>Ver en {resolved.platformLabel}</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </figcaption>
      </figure>
    );
  }

  // Fallback safe external social / media link card
  return (
    <a
      href={resolved.canonicalUrl}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="expedition-media-link-card"
      className="flex items-center justify-between gap-3 rounded-xl border border-[#F3EFE6]/12 bg-[#0B0E0D] px-4 py-3 hover:border-[#D99B26]/60 transition-colors group"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 rounded-lg bg-[#181F1C] border border-[#F3EFE6]/10 flex items-center justify-center text-[#EAB344] shrink-0">
          {resolved.platform === 'direct-image' ? (
            <ImageIcon className="w-4 h-4" aria-hidden="true" />
          ) : resolved.platform === 'direct-video' ? (
            <Film className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Play className="w-4 h-4" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3EFE6] truncate">
            {caption || `Ver publicación en ${resolved.platformLabel}`}
          </p>
          <p className="text-[11px] font-mono text-[#9AA59F] truncate">
            {resolved.platformLabel} · {resolved.hostname || resolved.canonicalUrl}
          </p>
        </div>
      </div>
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#EAB344] group-hover:underline whitespace-nowrap shrink-0">
        <span>Abrir</span>
        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
    </a>
  );
}
