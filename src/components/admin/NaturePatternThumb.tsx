import type { BackgroundPatternId } from '../../types/tribu';

interface NaturePatternThumbProps {
  patternId: BackgroundPatternId;
  color: string;
}

/**
 * Compact 36x24 inline vector preview icon illustrating each of the 10 nature background motifs.
 */
export function NaturePatternThumb({ patternId, color }: NaturePatternThumbProps) {
  return (
    <svg
      viewBox="0 0 36 24"
      fill="none"
      aria-hidden="true"
      className="w-8 h-5 shrink-0"
      stroke={color}
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {patternId === 'churos-viento' && (
        <>
          <path d="M5 13c0-4 5-6 9-2s8 4 12-1c2.5-3 6-2 6 1.5 0 2.5-3 3.5-4.5 1.5" />
          <path d="M9 17c3 2.5 8 2 11-.5" opacity="0.55" />
          <path d="M5 13c0 2.5 2.5 3.5 4 2" />
        </>
      )}

      {patternId === 'lineas-topograficas' && (
        <>
          <path d="M2 7c6-4 12 4 18 0s10-3 14 1" />
          <path d="M2 13c6-3 12 4 18 0s10-3 14 1" opacity="0.72" />
          <path d="M2 19c6-3 12 3 18 0s10-2 14 1" opacity="0.48" />
        </>
      )}

      {patternId === 'churos-ancestrales' && (
        <>
          <path d="M4 18V6h10v9H7V9h4v3" />
          <path d="M18 6l4 6-4 6-4-6 4-6z" opacity="0.7" />
          <path d="M32 6v12H22V9h7v6h-4v-3" />
        </>
      )}

      {patternId === 'pinturas-rupestres' && (
        <>
          <circle cx="11" cy="12" r="3.5" />
          <path d="M11 4.5v2M11 17.5v2M3.5 12h2M16.5 12h2M6 7l1.5 1.5M14.5 15.5L16 17M16 7l-1.5 1.5M7.5 15.5L6 17" />
          <path d="M20 17l4.5-8 3.5 4.5 3-5.5 3 9" opacity="0.8" />
        </>
      )}

      {patternId === 'olas-mar' && (
        <>
          <path d="M2 10c4-4 8-4 11 0 1.5 2 4 1 3-1" />
          <path d="M16 10c4-4 8-4 11 0 1.5 2 4 1 3-1" />
          <path d="M2 17c5-3 10 3 16 0s11-2 16 1" opacity="0.65" />
        </>
      )}

      {patternId === 'hojas-naturaleza' && (
        <>
          <path d="M7 20C10 12 18 6 29 4c-2 10-9 16-22 16z" fill={color} fillOpacity="0.16" />
          <path d="M5 21C11 15 19 9 27 5" />
          <path d="M14 13l4-1M18 10l4-.5M12 16l5 1" opacity="0.7" />
        </>
      )}

      {patternId === 'frailejones' && (
        <>
          <path d="M18 11V21" opacity="0.7" />
          <path d="M18 11c0-4-1.5-7 0-8 1.5 1 0 4 0 8z" />
          <path d="M18 11c3.5-2.5 6.5-4 8-3.5-.5 1.8-4 2.8-8 3.5z" />
          <path d="M18 11c-3.5-2.5-6.5-4-8-3.5.5 1.8 4 2.8 8 3.5z" />
          <path d="M18 11c4 1 7 2.5 7 3.5-1.5.5-4.5-.8-7-3.5z" opacity="0.75" />
          <path d="M18 11c-4 1-7 2.5-7 3.5 1.5.5 4.5-.8 7-3.5z" opacity="0.75" />
        </>
      )}

      {patternId === 'volcanes' && (
        <>
          <path d="M2 20L11 9l4 4 5-7 4 3 10 11" />
          <path d="M20 6c-1-1.5 1.5-2.5 0-4" opacity="0.7" />
          <path d="M23 5.5c1-1.2-.5-2.2.8-3.5" opacity="0.5" />
        </>
      )}

      {patternId === 'lluvia-paramo' && (
        <>
          <path d="M10 4L7 12M18 3l-3 9M26 5l-3 8M32 4l-2.5 7" />
          <ellipse cx="14" cy="18.5" rx="6" ry="2.2" opacity="0.75" />
          <ellipse cx="26" cy="17.5" rx="4.5" ry="1.6" opacity="0.55" />
        </>
      )}

      {patternId === 'estrellas-andinas' && (
        <>
          <path d="M6 16l8-9 9 5 7-7" opacity="0.45" strokeWidth="1" />
          <circle cx="6" cy="16" r="1.4" fill={color} />
          <circle cx="14" cy="7" r="1.8" fill={color} />
          <circle cx="23" cy="12" r="1.4" fill={color} />
          <circle cx="30" cy="5" r="1.6" fill={color} />
          <path d="M14 3.5v7M10.5 7h7" strokeWidth="0.9" opacity="0.8" />
        </>
      )}

      {patternId === 'luciernagas-bosque' && (
        <>
          <circle cx="9" cy="15" r="2.1" fill={color} fillOpacity="0.8" stroke="none" />
          <circle cx="9" cy="15" r="4" opacity="0.3" />
          <circle cx="20" cy="8" r="1.8" fill={color} fillOpacity="0.9" stroke="none" />
          <circle cx="20" cy="8" r="3.6" opacity="0.35" />
          <circle cx="28" cy="16" r="1.5" fill={color} fillOpacity="0.7" stroke="none" />
          <circle cx="15" cy="19" r="1.1" fill={color} fillOpacity="0.5" stroke="none" />
        </>
      )}

      {patternId === 'aurora-nocturna' && (
        <>
          <path d="M3 16c5-9 10 3 16-6s11 2 14-5" />
          <path d="M3 19c6-7 11 4 17-4s9 1 13-4" opacity="0.55" />
          <path d="M11 8v6M19 7v7M27 6v6" opacity="0.3" strokeWidth="1" />
        </>
      )}

      {patternId === 'colibries-niebla' && (
        <>
          <path d="M8 13c4-1 7 0 9 2l7-1" />
          <path d="M14 13c-1-5 2-8 6-6-2 3-4 5-6 6z" fill={color} fillOpacity="0.25" />
          <path d="M16 14c2-4 5-6 8-4-2 2.5-5 3.5-8 4z" opacity="0.7" />
          <circle cx="29" cy="14" r="2.2" opacity="0.65" />
        </>
      )}

      {patternId === 'luna-fases' && (
        <>
          <circle cx="18" cy="12" r="8.5" opacity="0.32" strokeDasharray="2 2.5" />
          <circle cx="18" cy="3.5" r="2.2" fill={color} fillOpacity="0.75" />
          <circle cx="26.5" cy="12" r="2.2" opacity="0.7" />
          <circle cx="18" cy="20.5" r="2.2" fill={color} fillOpacity="0.35" />
          <circle cx="9.5" cy="12" r="2.2" fill={color} fillOpacity="0.55" />
        </>
      )}

      {patternId === 'copos-nieve' && (
        <>
          <path d="M11 5v14M5 8.5l12 7M17 8.5l-12 7" />
          <path d="M11 7.5l2-1.2M11 7.5l-2-1.2M11 16.5l2 1.2M11 16.5l-2 1.2" strokeWidth="1" opacity="0.8" />
          <path d="M26 7v10M21.7 9.5l8.6 5M30.3 9.5l-8.6 5" opacity="0.75" strokeWidth="1.15" />
          <circle cx="26" cy="12" r="1.3" fill={color} stroke="none" />
        </>
      )}

      {patternId === 'hojas-otono' && (
        <>
          <path d="M12 19V5l-2 3-3-1 1 3-3 1 3 3-1 2 5 0z" fill={color} fillOpacity="0.22" />
          <path d="M12 19l2-3 3 1-1-3 3-1-3-3 1-2-5-3" opacity="0.9" />
          <path d="M27 18c-3-4-2-9 2-12 3 4 2 9-2 12z" fill={color} fillOpacity="0.25" />
          <path d="M27 19V8" opacity="0.7" strokeWidth="1" />
        </>
      )}

      {patternId === 'flor-sakura' && (
        <>
          <path d="M4 17c6-2 12-4 28-8" opacity="0.32" strokeWidth="1" />
          <circle cx="14" cy="12" r="2.2" fill={color} fillOpacity="0.3" />
          <circle cx="14" cy="7.2" r="2.1" opacity="0.85" />
          <circle cx="18.6" cy="10.5" r="2.1" opacity="0.85" />
          <circle cx="16.8" cy="15.8" r="2.1" opacity="0.85" />
          <circle cx="11.2" cy="15.8" r="2.1" opacity="0.85" />
          <circle cx="9.4" cy="10.5" r="2.1" opacity="0.85" />
          <path d="M27 14c2-2 4-1 5 1-2 1-4 1-5-1z" fill={color} fillOpacity="0.45" />
        </>
      )}
    </svg>
  );
}
