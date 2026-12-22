import { useId } from 'react';

export type DuendeHatTone = 'red' | 'green' | 'orange' | 'purple' | 'blue' | 'pink' | 'gold';

const HAT_PALETTES: Record<DuendeHatTone, { main: string; shade: string; highlight: string }> = {
  red: { main: '#E11D48', shade: '#9F1239', highlight: '#FB7185' },
  green: { main: '#16A34A', shade: '#166534', highlight: '#4ADE80' },
  orange: { main: '#EA580C', shade: '#9A3412', highlight: '#FB923C' },
  purple: { main: '#9333EA', shade: '#581C87', highlight: '#C084FC' },
  blue: { main: '#0284C7', shade: '#075985', highlight: '#38BDF8' },
  pink: { main: '#DB2777', shade: '#9D174D', highlight: '#F472B6' },
  gold: { main: '#D99B26', shade: '#92400E', highlight: '#FCD34D' },
};

interface PixelDuendeProps {
  hat?: DuendeHatTone;
  facing?: 'left' | 'right';
  waving?: boolean;
  holding?: 'none' | 'stick' | 'lantern';
  lanternLit?: boolean;
  inWater?: boolean;
  backpack?: boolean;
  size?: number;
  className?: string;
}

export function PixelDuende({
  hat = 'red',
  facing = 'right',
  waving = false,
  holding = 'none',
  lanternLit = true,
  inWater = false,
  backpack = true,
  size = 44,
  className = '',
}: PixelDuendeProps) {
  const palette = HAT_PALETTES[hat];
  const uid = useId();
  const clipId = `duende-water-${uid}`;
  const glowId = `duende-lantern-${uid}`;

  // Flip cleanly along X when facing left
  const flipTransform = facing === 'left' ? 'translate(22, 0) scale(-1, 1)' : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 22 22"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {inWater && (
          <clipPath id={clipId}>
            <rect x="0" y="0" width="22" height="15" />
          </clipPath>
        )}
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDE047" stopOpacity="0.82" />
          <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g clipPath={inWater ? `url(#${clipId})` : undefined}>
        <g transform={flipTransform}>
          {/* Ground shadow when standing on land */}
          {!inWater && <rect x="6" y="20" width="9" height="1" fill="#000000" fillOpacity="0.45" />}

          {/* Backpack */}
          {backpack && (
            <g>
              <rect x="4" y="12" width="3" height="5" fill="#7C3F1D" />
              <rect x="4" y="12" width="2" height="1" fill="#A16207" />
              <rect x="3" y="13" width="1" height="3" fill="#5C2D12" />
            </g>
          )}

          {/* Pointy Pixel Hat */}
          <rect x="10" y="1" width="2" height="2" fill={palette.main} />
          <rect x="9" y="3" width="4" height="2" fill={palette.main} />
          <rect x="8" y="5" width="6" height="2" fill={palette.main} />
          <rect x="10" y="2" width="1" height="3" fill={palette.highlight} />
          <rect x="6" y="7" width="10" height="1" fill={palette.shade} />
          <rect x="7" y="6" width="8" height="1" fill={palette.main} />

          {/* Face */}
          <rect x="7" y="8" width="8" height="4" fill="#F4C7A1" />
          <rect x="7" y="8" width="1" height="4" fill="#E3AD82" />
          {/* Eyes */}
          <rect x="9" y="9" width="1" height="2" fill="#171717" />
          <rect x="13" y="9" width="1" height="2" fill="#171717" />
          {/* Happy cheeks / smile */}
          {waving && (
            <>
              <rect x="8" y="11" width="1" height="1" fill="#FB7185" />
              <rect x="14" y="11" width="1" height="1" fill="#FB7185" />
              <rect x="10" y="11" width="3" height="1" fill="#9A3412" />
            </>
          )}

          {/* Striped Explorer Tunic */}
          <rect x="7" y="12" width="8" height="5" fill="#1E293B" />
          <rect x="7" y="13" width="8" height="1" fill="#EAB344" />
          <rect x="7" y="15" width="8" height="1" fill="#D97706" />

          {/* Arms */}
          {waving ? (
            <>
              <rect x="5" y="9" width="2" height="3" fill="#F4C7A1" />
              <rect x="15" y="8" width="2" height="4" fill="#F4C7A1" />
            </>
          ) : (
            <>
              <rect x="6" y="12" width="1" height="3" fill="#F4C7A1" />
              <rect x="15" y="12" width="2" height="2" fill="#F4C7A1" />
            </>
          )}

          {/* Boots */}
          {!inWater && (
            <>
              <rect x="8" y="17" width="2" height="3" fill="#111827" />
              <rect x="12" y="17" width="2" height="3" fill="#111827" />
            </>
          )}

          {/* Marshmallow Stick */}
          {holding === 'stick' && (
            <g>
              <rect x="16" y="13" width="5" height="1" fill="#B45309" />
              <rect x="20" y="12" width="2" height="2" fill="#FFFBEB" />
            </g>
          )}

          {/* Handheld Explorer Lantern */}
          {holding === 'lantern' && (
            <g>
              {lanternLit && <circle cx="18" cy="14" r="5" fill={`url(#${glowId})`} />}
              <rect x="16" y="12" width="2" height="1" fill="#94A3B8" />
              <rect x="17" y="13" width="2" height="3" fill={lanternLit ? '#FACC15' : '#475569'} />
              <rect x="17" y="13" width="1" height="2" fill={lanternLit ? '#FEF9C3' : '#64748B'} />
              <rect x="17" y="16" width="2" height="1" fill="#334155" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}

export function PixelCampingTents({ className = '' }: { className?: string }) {
  return (
    <svg
      width="116"
      height="58"
      viewBox="0 0 58 29"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {/* Green Tent (Left) */}
      <rect x="2" y="25" width="26" height="2" fill="#000000" fillOpacity="0.45" />
      {/* Yellow Flag */}
      <rect x="14" y="3" width="1" height="7" fill="#D1D5DB" />
      <rect x="15" y="3" width="6" height="3" fill="#FACC15" />
      {/* Stepped Pyramid Green Tent */}
      <rect x="12" y="10" width="5" height="2" fill="#10B981" />
      <rect x="10" y="12" width="9" height="2" fill="#059669" />
      <rect x="8" y="14" width="13" height="2" fill="#059669" />
      <rect x="6" y="16" width="17" height="3" fill="#047857" />
      <rect x="4" y="19" width="21" height="3" fill="#047857" />
      <rect x="2" y="22" width="25" height="3" fill="#065F46" />
      {/* Tent Door */}
      <rect x="12" y="18" width="5" height="7" fill="#090D0B" />
      {/* Ridge Highlights */}
      <rect x="13" y="10" width="1" height="8" fill="#34D399" />

      {/* Orange Tent (Right) */}
      <rect x="29" y="26" width="27" height="2" fill="#000000" fillOpacity="0.45" />
      {/* Sky Blue Flag */}
      <rect x="42" y="5" width="1" height="7" fill="#D1D5DB" />
      <rect x="43" y="5" width="6" height="3" fill="#38BDF8" />
      {/* Stepped Pyramid Orange Tent */}
      <rect x="40" y="12" width="5" height="2" fill="#FB923C" />
      <rect x="38" y="14" width="9" height="2" fill="#F97316" />
      <rect x="36" y="16" width="13" height="2" fill="#EA580C" />
      <rect x="34" y="18" width="17" height="3" fill="#EA580C" />
      <rect x="32" y="21" width="21" height="3" fill="#C2410C" />
      <rect x="30" y="24" width="25" height="2" fill="#9A3412" />
      {/* Tent Door */}
      <rect x="40" y="19" width="5" height="7" fill="#090D0B" />
      <rect x="41" y="12" width="1" height="7" fill="#FDBA74" />
    </svg>
  );
}

export function PixelCampfire({ lit, className = '' }: { lit: boolean; className?: string }) {
  const uid = useId();
  const haloId = `fire-halo-${uid}`;

  return (
    <svg
      width="74"
      height="74"
      viewBox="0 0 36 36"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="52%" r="50%">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.65" />
          <stop offset="48%" stopColor="#EA580C" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Warm glow halo when lit */}
      {lit && <circle cx="18" cy="19" r="17" fill={`url(#${haloId})`} />}

      {/* Stone Ring */}
      <rect x="12" y="25" width="3" height="2" fill="#64748B" />
      <rect x="16" y="26" width="4" height="2" fill="#475569" />
      <rect x="21" y="25" width="3" height="2" fill="#64748B" />

      {/* Crossed Logs */}
      <rect x="11" y="23" width="14" height="2" fill="#78350F" />
      <rect x="13" y="22" width="10" height="2" fill="#92400E" />

      {/* Animated Flames when lit */}
      {lit ? (
        <g className="duende-flame">
          <rect x="14" y="16" width="8" height="7" fill="#DC2626" />
          <rect x="15" y="14" width="6" height="8" fill="#EA580C" />
          <rect x="16" y="13" width="4" height="7" fill="#F59E0B" />
          <rect x="17" y="16" width="2" height="5" fill="#FEF08A" />
          <rect x="17" y="10" width="2" height="2" fill="#FBBF24" />
          {/* Floating sparks */}
          <rect x="13" y="11" width="1" height="1" fill="#FDE047" />
          <rect x="22" y="12" width="1" height="1" fill="#FB923C" />
        </g>
      ) : (
        <g>
          {/* Dim warm embers */}
          <rect x="15" y="21" width="6" height="2" fill="#7C2D12" />
          <rect x="17" y="21" width="2" height="1" fill="#EA580C" />
        </g>
      )}
    </svg>
  );
}

export function PixelPondScene({
  waving = false,
  splashing = false,
  className = '',
}: {
  waving?: boolean;
  splashing?: boolean;
  className?: string;
}) {
  const uid = useId();
  const pondGradId = `pond-grad-${uid}`;

  return (
    <div className={`relative w-[170px] h-[74px] sm:w-[196px] sm:h-[82px] select-none ${className}`}>
      <svg
        viewBox="0 0 180 78"
        className="w-full h-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={pondGradId} cx="50%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.88" />
            <stop offset="65%" stopColor="#0891B2" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#0E7490" stopOpacity="0.28" />
          </radialGradient>
        </defs>

        {/* Outer Glow Pool Oval */}
        <ellipse
          cx="90"
          cy="48"
          rx="80"
          ry="24"
          fill={`url(#${pondGradId})`}
          stroke="#22D3EE"
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />

        {/* Animated Water Ripples */}
        <ellipse
          cx="52"
          cy="49"
          rx="22"
          ry="7"
          fill="none"
          stroke="#ECFEFF"
          strokeOpacity="0.6"
          strokeWidth="1.4"
          className="duende-ripple"
        />
        <ellipse
          cx="126"
          cy="49"
          rx="22"
          ry="7"
          fill="none"
          stroke="#ECFEFF"
          strokeOpacity="0.6"
          strokeWidth="1.4"
          style={{ animationDelay: '0.9s' }}
          className="duende-ripple"
        />

        {/* Shore Stones (pixel rectangles) */}
        <rect x="20" y="42" width="12" height="7" fill="#64748B" shapeRendering="crispEdges" />
        <rect x="148" y="53" width="12" height="7" fill="#475569" shapeRendering="crispEdges" />
        {/* Water shimmer dashes */}
        <rect x="82" y="41" width="12" height="2" fill="#CFFAFE" shapeRendering="crispEdges" />
        <rect x="135" y="51" width="10" height="2" fill="#A5F3FC" shapeRendering="crispEdges" />
      </svg>

      {/* Left Bathing Duende (Green Hat) */}
      <div
        className={`absolute left-[26px] sm:left-[32px] top-[12px] sm:top-[14px] ${
          waving ? 'duende-wave' : 'duende-bob'
        }`}
      >
        <PixelDuende hat="green" facing="right" inWater backpack={false} waving={waving} size={42} />
      </div>

      {/* Right Bathing Duende (Red Hat) */}
      <div
        className={`absolute right-[26px] sm:right-[32px] top-[14px] sm:top-[16px] ${
          waving ? 'duende-wave' : 'duende-bob'
        }`}
        style={{ animationDelay: '0.45s' }}
      >
        <PixelDuende hat="red" facing="left" inWater backpack={false} waving={waving} size={42} />
      </div>

      {/* Splash Drops */}
      <svg
        viewBox="0 0 180 78"
        className="absolute inset-0 w-full h-full pointer-events-none"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <g className={splashing ? 'duende-splash-drop' : 'duende-bob'}>
          <rect x="40" y="18" width="3" height="3" fill="#BAE6FD" />
          <rect x="64" y="20" width="2" height="2" fill="#E0F2FE" />
          <rect x="114" y="19" width="3" height="3" fill="#BAE6FD" />
          <rect x="138" y="21" width="2" height="2" fill="#E0F2FE" />
        </g>
      </svg>
    </div>
  );
}
