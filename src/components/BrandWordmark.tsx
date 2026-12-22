export const BRAND_WORDMARK_SRC = '/assets/aistudio/logo_letras_eab0d3f7.png';

interface BrandWordmarkProps {
  className?: string;
  alt?: string;
  decorative?: boolean;
  priority?: boolean;
  'data-testid'?: string;
}

/**
 * Displays the official Nariño Tribu typographic wordmark PNG with exact
 * bounding-box framing so transparent outer padding is trimmed cleanly
 * without distorting the native aspect ratio.
 */
export function BrandWordmark({
  className = 'h-8',
  alt = 'Nariño Tribu',
  decorative = false,
  priority = false,
  'data-testid': dataTestId,
}: BrandWordmarkProps) {
  return (
    <span
      data-testid={dataTestId}
      aria-hidden={decorative ? true : undefined}
      className={`relative inline-block overflow-hidden align-middle aspect-[1696/593] max-w-full shrink-0 ${className}`}
    >
      <img
        src={BRAND_WORDMARK_SRC}
        alt={decorative ? '' : alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        className="pointer-events-none select-none absolute max-w-none w-[129.13%] h-[251.43%] -left-[16.63%] -top-[72.85%] drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]"
      />
    </span>
  );
}
