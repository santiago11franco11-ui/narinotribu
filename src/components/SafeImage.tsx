import { useEffect, useState } from 'react';
import { Mountain } from 'lucide-react';
import { useResolvedMediaState } from '../utils/cloudStore';
import { isCloudMediaRef } from '../utils/cloudSyncHelpers';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  priority?: boolean;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  priority = false,
}: SafeImageProps) {
  const { src: resolvedSrc, pending } = useResolvedMediaState(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, resolvedSrc]);

  if (isCloudMediaRef(src) && pending) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`animate-pulse bg-gradient-to-br from-[#181F1C] via-[#121715] to-[#0B0E0D] ${className}`}
      />
    );
  }

  if (!src || failed || (isCloudMediaRef(src) && !resolvedSrc)) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#181F1C] via-[#121715] to-[#0B0E0D] text-[#9AA59F] p-6 text-center ${className}`}
      >
        <Mountain className="w-7 h-7 text-[#D99B26]/80" aria-hidden="true" />
        <span className="text-xs font-medium text-[#F3EFE6]/80 max-w-[18ch]">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc || src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
