import { isSafeMediaUrl } from './tribuLogic.ts';
import type { ExpeditionMediaItem } from '../types/tribu.ts';

export type SocialPlatform =
  | 'youtube'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'vimeo'
  | 'x'
  | 'threads'
  | 'direct-video'
  | 'direct-image'
  | 'external';

export interface ResolvedSocialMedia {
  valid: boolean;
  platform: SocialPlatform;
  platformLabel: string;
  renderMode: 'iframe' | 'video' | 'image' | 'link-card';
  canonicalUrl: string;
  embedUrl?: string;
  aspectRatio: 'video' | 'vertical' | 'post';
  hostname?: string;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i;
const DIRECT_IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|gif|bmp)(?:[?#].*)?$/i;

/**
 * Normalizes user-entered URLs (automatically prepending https:// for bare social domains
 * like "youtube.com/..." or "www.instagram.com/...") while rejecting unsafe schemes.
 */
export function normalizeExternalMediaUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  if (/^(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?::\d+)?(?:\/|$)/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

/**
 * Resolves any uploaded asset, direct image/video URL, or social media link
 * (YouTube, Instagram, Facebook, TikTok, Vimeo, X, Threads, etc.) into a safe
 * rendering descriptor. Iframe embed URLs are constructed exclusively from
 * canonical allowlisted host patterns — never from arbitrary raw URLs.
 */
export function resolveSocialMediaEmbed(
  rawUrl: string | null | undefined,
  preferredKind: ExpeditionMediaItem['kind'] = 'auto'
): ResolvedSocialMedia {
  const canonicalUrl = normalizeExternalMediaUrl(rawUrl || '');
  if (!canonicalUrl || !isSafeMediaUrl(canonicalUrl)) {
    return {
      valid: false,
      platform: 'external',
      platformLabel: 'Enlace inválido',
      renderMode: 'link-card',
      canonicalUrl: '',
      aspectRatio: 'video',
    };
  }

  // Cloud-persisted or local uploaded/bundled assets
  if (canonicalUrl.startsWith('tribu-media://')) {
    return {
      valid: true,
      platform: 'direct-image',
      platformLabel: 'Imagen',
      renderMode: 'image',
      canonicalUrl,
      aspectRatio: 'video',
    };
  }
  if (canonicalUrl.startsWith('/uploads/') || canonicalUrl.startsWith('/src/assets/')) {
    if (preferredKind === 'video' || DIRECT_VIDEO_EXT_RE.test(canonicalUrl)) {
      return {
        valid: true,
        platform: 'direct-video',
        platformLabel: 'Video',
        renderMode: 'video',
        canonicalUrl,
        aspectRatio: 'video',
      };
    }
    return {
      valid: true,
      platform: 'direct-image',
      platformLabel: 'Imagen',
      renderMode: 'image',
      canonicalUrl,
      aspectRatio: 'video',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(canonicalUrl);
  } catch {
    return {
      valid: false,
      platform: 'external',
      platformLabel: 'Enlace inválido',
      renderMode: 'link-card',
      canonicalUrl: '',
      aspectRatio: 'video',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathname = parsed.pathname;

  // 1. YouTube (watch, shorts, live, embed, youtu.be)
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com'
  ) {
    let videoId = '';
    let isShort = false;
    if (host === 'youtu.be') {
      videoId = pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else {
      const m = pathname.match(/^\/(shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
      if (m) {
        isShort = m[1] === 'shorts';
        videoId = m[2];
      }
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return {
        valid: true,
        platform: 'youtube',
        platformLabel: isShort ? 'YouTube Shorts' : 'YouTube',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
        aspectRatio: isShort ? 'vertical' : 'video',
        hostname: host,
      };
    }
    return {
      valid: true,
      platform: 'youtube',
      platformLabel: 'YouTube',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'video',
      hostname: host,
    };
  }

  // 2. Instagram (p, reel, reels, tv)
  if (host === 'instagram.com' || host === 'm.instagram.com') {
    const m = pathname.match(/^\/(?:[a-zA-Z0-9._]+\/)?(p|reel|reels|tv)\/([a-zA-Z0-9_-]{5,40})(?:\/|$)/);
    if (m) {
      const normType = m[1] === 'reels' ? 'reel' : m[1];
      const code = m[2];
      return {
        valid: true,
        platform: 'instagram',
        platformLabel: normType === 'reel' ? 'Instagram Reel' : 'Instagram',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://www.instagram.com/${normType}/${code}/embed`,
        aspectRatio: normType === 'p' ? 'post' : 'vertical',
        hostname: host,
      };
    }
    return {
      valid: true,
      platform: 'instagram',
      platformLabel: 'Instagram',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'post',
      hostname: host,
    };
  }

  // 3. Facebook (video, reel, watch, post, photo, fb.watch)
  if (
    host === 'facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch'
  ) {
    const isReel = /\/(?:reel|share\/r)\//i.test(pathname);
    const isVideo =
      host === 'fb.watch' ||
      isReel ||
      /\/(?:videos|watch|share\/v)\b/i.test(pathname) ||
      Boolean(parsed.searchParams.get('v'));
    const isPost = /\/(?:posts|photo|permalink\.php|story\.php|share\/p)\b/i.test(pathname);

    if (isVideo) {
      return {
        valid: true,
        platform: 'facebook',
        platformLabel: isReel ? 'Facebook Reel' : 'Facebook Video',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(canonicalUrl)}&show_text=false&width=560`,
        aspectRatio: isReel ? 'vertical' : 'video',
        hostname: host,
      };
    }
    if (isPost) {
      return {
        valid: true,
        platform: 'facebook',
        platformLabel: 'Facebook',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(canonicalUrl)}&show_text=true&width=500`,
        aspectRatio: 'post',
        hostname: host,
      };
    }
    return {
      valid: true,
      platform: 'facebook',
      platformLabel: 'Facebook',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'post',
      hostname: host,
    };
  }

  // 4. TikTok
  if (
    host === 'tiktok.com' ||
    host === 'm.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com'
  ) {
    const m = pathname.match(/\/video\/(\d{8,25})(?:\/|$)/);
    if (m) {
      return {
        valid: true,
        platform: 'tiktok',
        platformLabel: 'TikTok',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://www.tiktok.com/embed/v2/${m[1]}`,
        aspectRatio: 'vertical',
        hostname: host,
      };
    }
    return {
      valid: true,
      platform: 'tiktok',
      platformLabel: 'TikTok',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'vertical',
      hostname: host,
    };
  }

  // 5. Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = pathname.match(/\/(?:video\/)?(\d{6,15})(?:\/|$)/);
    if (m) {
      return {
        valid: true,
        platform: 'vimeo',
        platformLabel: 'Vimeo',
        renderMode: 'iframe',
        canonicalUrl,
        embedUrl: `https://player.vimeo.com/video/${m[1]}`,
        aspectRatio: 'video',
        hostname: host,
      };
    }
    return {
      valid: true,
      platform: 'vimeo',
      platformLabel: 'Vimeo',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'video',
      hostname: host,
    };
  }

  // 6. X / Twitter and Threads (safe external link cards)
  if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
    return {
      valid: true,
      platform: 'x',
      platformLabel: 'X (Twitter)',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'post',
      hostname: host,
    };
  }
  if (host === 'threads.net' || host === 'threads.com') {
    return {
      valid: true,
      platform: 'threads',
      platformLabel: 'Threads',
      renderMode: 'link-card',
      canonicalUrl,
      aspectRatio: 'post',
      hostname: host,
    };
  }

  // 7. Direct video or image URLs
  if (preferredKind === 'video' || DIRECT_VIDEO_EXT_RE.test(canonicalUrl)) {
    return {
      valid: true,
      platform: 'direct-video',
      platformLabel: 'Video',
      renderMode: 'video',
      canonicalUrl,
      aspectRatio: 'video',
      hostname: host,
    };
  }
  if (preferredKind === 'image' || DIRECT_IMAGE_EXT_RE.test(canonicalUrl)) {
    return {
      valid: true,
      platform: 'direct-image',
      platformLabel: 'Imagen',
      renderMode: 'image',
      canonicalUrl,
      aspectRatio: 'video',
      hostname: host,
    };
  }

  // 8. Generic safe HTTPS external link (Google Photos, Drive, Flickr, etc.)
  return {
    valid: true,
    platform: 'external',
    platformLabel: host || 'Enlace externo',
    renderMode: 'link-card',
    canonicalUrl,
    aspectRatio: 'video',
    hostname: host,
  };
}
