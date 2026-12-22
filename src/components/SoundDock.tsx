import { SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';

interface SoundDockProps {
  playing: boolean;
  volume: number;
  trackTitle?: string | null;
  trackCount?: number;
  trackIndex?: number;
  onToggle: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onVolumeChange: (val: number) => void;
}

export function SoundDock({
  playing,
  volume,
  trackTitle = null,
  trackCount = 0,
  trackIndex = 0,
  onToggle,
  onPrevTrack,
  onNextTrack,
  onVolumeChange,
}: SoundDockProps) {
  const hasMultipleTracks = trackCount > 1;
  const activeLabel = trackTitle
    ? `${trackTitle}${hasMultipleTracks ? ` (${(trackIndex % trackCount) + 1}/${trackCount})` : ''}`
    : 'En vivo · 76 BPM';

  return (
    <div className="fixed z-40 bottom-5 left-3.5 sm:left-6 flex items-center gap-2 rounded-full border border-[#F3EFE6]/15 bg-[#121715]/90 backdrop-blur-md px-3 py-2 shadow-xl max-w-[calc(100vw-6.5rem)] sm:max-w-[calc(100vw-8.5rem)]">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={playing}
        aria-label={playing ? 'Detener paisaje sonoro andino' : 'Escuchar paisaje sonoro andino'}
        className={`inline-flex items-center gap-2 text-xs font-mono font-medium transition-colors whitespace-nowrap min-w-0 ${
          playing ? 'text-[#EAB344]' : 'text-[#F3EFE6] hover:text-[#EAB344]'
        }`}
      >
        {playing ? (
          <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <VolumeX className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span
          className={
            playing
              ? 'inline truncate max-w-[110px] sm:max-w-[180px]'
              : 'hidden sm:inline truncate max-w-[180px]'
          }
        >
          {playing ? activeLabel : 'Sonido'}
        </span>
      </button>

      {playing && hasMultipleTracks && onPrevTrack && onNextTrack && (
        <div className="flex items-center gap-1 pl-2 border-l border-[#F3EFE6]/12 shrink-0">
          <button
            type="button"
            onClick={onPrevTrack}
            aria-label="Canción anterior"
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#9AA59F] hover:text-[#EAB344] transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onNextTrack}
            aria-label="Siguiente canción"
            className="w-6 h-6 rounded-full flex items-center justify-center text-[#9AA59F] hover:text-[#EAB344] transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {playing && (
        <label className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#F3EFE6]/12 shrink-0">
          <span className="sr-only">Volumen del paisaje sonoro</span>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="w-16 accent-[#D99B26] cursor-pointer"
          />
        </label>
      )}
    </div>
  );
}
