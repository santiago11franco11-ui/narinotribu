import {
  ChevronDown,
  ChevronUp,
  Flame,
  Minus,
  Mountain,
  PartyPopper,
  Plus,
  Tent,
  Waves,
} from 'lucide-react';
import {
  MAX_DUENDE_COUNT,
  MIN_DUENDE_COUNT,
  type DuendeActivityMode,
  type DuendePanelConfig,
  type DuendeZonesState,
} from '../../utils/duendesLogic';

interface DuendesControlPanelProps {
  config: DuendePanelConfig;
  activeActivity: DuendeActivityMode;
  onToggleExpanded: () => void;
  onChangeCount: (nextCount: number) => void;
  onTriggerActivity: (mode: DuendeActivityMode) => void;
  onToggleZone: (zone: keyof DuendeZonesState) => void;
}

const ZONE_ITEMS: Array<{
  key: keyof DuendeZonesState;
  label: string;
  accentClass: string;
  icon: typeof Tent;
}> = [
  { key: 'camp', label: 'Campamento', accentClass: 'accent-emerald-400', icon: Tent },
  { key: 'fire', label: 'Fogata', accentClass: 'accent-amber-400', icon: Flame },
  { key: 'river', label: 'Río', accentClass: 'accent-cyan-400', icon: Waves },
  { key: 'rappel', label: 'Rapel', accentClass: 'accent-slate-300', icon: Mountain },
];

export function DuendesControlPanel({
  config,
  activeActivity,
  onToggleExpanded,
  onChangeCount,
  onTriggerActivity,
  onToggleZone,
}: DuendesControlPanelProps) {
  const { count, zones, expanded } = config;

  return (
    <aside
      aria-label="Control de Duendes Aventureros"
      data-testid="duendes-control-panel"
      className="fixed z-[44] bottom-20 right-4 sm:right-6 w-auto max-w-[calc(100vw-2rem)]"
    >
      <div className="rounded-2xl border border-[#3E9E6E]/45 bg-[#091411]/94 backdrop-blur-md shadow-[0_18px_48px_rgba(0,0,0,0.72)] text-[#F3EFE6] overflow-hidden">
        {/* Header / Collapse Toggle */}
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-controls="duendes-control-body"
          data-testid="duendes-panel-toggle"
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#11241E]/80 transition-colors"
        >
          <span className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.9)]"
            />
            <span className="text-xs sm:text-[13px] font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
              Duendes Aventureros
            </span>
            <span
              data-testid="duendes-panel-count-badge"
              className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#34D399]/40 bg-[#064E3B]/70 px-1.5 text-[11px] font-semibold tabular-nums text-[#6EE7B7]"
            >
              {count}
            </span>
          </span>

          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#F3EFE6]/15 bg-[#0F1F1B] text-[#CBD5E1]">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </span>
        </button>

        {/* Expandable Body */}
        {expanded && (
          <div
            id="duendes-control-body"
            className="w-[308px] sm:w-[328px] border-t border-[#3E9E6E]/25 px-3.5 pb-3.5 pt-3 space-y-3"
          >
            {/* Stepper Row */}
            <div className="flex items-center justify-between rounded-xl border border-[#F3EFE6]/10 bg-[#070E0C]/80 px-3 py-2">
              <span className="text-xs font-medium text-[#CBD5E1]">
                Duendes ({MIN_DUENDE_COUNT}–{MAX_DUENDE_COUNT})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeCount(count - 1)}
                  disabled={count <= MIN_DUENDE_COUNT}
                  aria-label="Reducir cantidad de duendes"
                  data-testid="duendes-count-minus"
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#F3EFE6]/15 bg-[#15221E] text-[#F3EFE6] hover:bg-[#1E332D] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span
                  data-testid="duendes-count-value"
                  className="w-6 text-center text-xs font-bold tabular-nums text-[#6EE7B7]"
                >
                  {count}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeCount(count + 1)}
                  disabled={count >= MAX_DUENDE_COUNT}
                  aria-label="Aumentar cantidad de duendes"
                  data-testid="duendes-count-plus"
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#34D399]/40 bg-[#065F46]/80 text-[#ECFDF5] hover:bg-[#047857] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Quick Activities */}
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6EE7B7]/85">
                Actividades rápidas
              </p>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onTriggerActivity('fire')}
                  data-testid="duendes-activity-fire"
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeActivity === 'fire'
                      ? 'border-[#F59E0B] bg-[#78350F]/80 text-[#FEF3C7]'
                      : 'border-[#D99B26]/45 bg-[#3D2B10]/70 text-[#FDE68A] hover:bg-[#523914]/85'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 shrink-0 text-[#FB923C]" />
                  <span>Todos a la Fogata</span>
                </button>

                <button
                  type="button"
                  onClick={() => onTriggerActivity('rappel')}
                  data-testid="duendes-activity-rappel"
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeActivity === 'rappel'
                      ? 'border-[#E2E8F0] bg-[#334155]/90 text-white'
                      : 'border-[#94A3B8]/35 bg-[#1B262B]/80 text-[#E2E8F0] hover:bg-[#27363E]'
                  }`}
                >
                  <Mountain className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1]" />
                  <span>Hora de Rapel</span>
                </button>

                <button
                  type="button"
                  onClick={() => onTriggerActivity('river')}
                  data-testid="duendes-activity-river"
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeActivity === 'river'
                      ? 'border-[#22D3EE] bg-[#0E7490]/85 text-[#ECFEFF]'
                      : 'border-[#06B6D4]/45 bg-[#0A3847]/75 text-[#CFFAFE] hover:bg-[#0D4A5E]'
                  }`}
                >
                  <Waves className="h-3.5 w-3.5 shrink-0 text-[#67E8F9]" />
                  <span>Chapuzón al Río</span>
                </button>

                <button
                  type="button"
                  onClick={() => onTriggerActivity('camp')}
                  data-testid="duendes-activity-camp"
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeActivity === 'camp'
                      ? 'border-[#34D399] bg-[#065F46]/90 text-[#ECFDF5]'
                      : 'border-[#10B981]/40 bg-[#0A3A2E]/75 text-[#D1FAE5] hover:bg-[#0E5040]'
                  }`}
                >
                  <Tent className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                  <span>Al Campamento</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onTriggerActivity('party')}
                data-testid="duendes-activity-party"
                className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-semibold transition-all ${
                  activeActivity === 'party'
                    ? 'border-[#F472B6] bg-gradient-to-r from-[#581C87]/85 via-[#831843]/80 to-[#0E7490]/85 text-white shadow-[0_0_16px_rgba(244,114,182,0.3)]'
                    : 'border-[#D99B26]/40 bg-gradient-to-r from-[#3F2A1A]/85 via-[#2C2038]/80 to-[#0E3A47]/85 text-[#F8FAFC] hover:brightness-115'
                }`}
              >
                <PartyPopper className="h-3.5 w-3.5 shrink-0 text-[#FDE047]" />
                <span>Modo Fiesta</span>
              </button>
            </div>

            {/* Zone Visibility Toggles */}
            <div className="space-y-2 rounded-xl border border-[#F3EFE6]/10 bg-[#070E0C]/75 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6EE7B7]/85">
                Mostrar zonas
              </p>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {ZONE_ITEMS.map(({ key, label, accentClass, icon: Icon }) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[#E2E8F0] cursor-pointer select-none"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                      <span className="truncate">{label}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={zones[key]}
                      onChange={() => onToggleZone(key)}
                      data-testid={`duendes-zone-${key}`}
                      className={`h-4 w-4 shrink-0 rounded border-[#F3EFE6]/25 bg-[#0F172A] ${accentClass} cursor-pointer`}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
