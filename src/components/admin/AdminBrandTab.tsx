import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  CloudUpload,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Mountain,
  Music,
  Palette,
  Plus,
  Save,
  ShieldCheck,
  Shuffle,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AdminMediaUploader } from './AdminMediaUploader';
import { NaturePatternThumb } from './NaturePatternThumb';
import { SafeImage } from '../SafeImage';
import { tribuApi } from '../../utils/api';
import {
  canWriteToCloud,
  deleteCloudMediaByUrl,
  recordAdminTombstoneInCloud,
  resolveCloudMediaUrl,
  resolveCloudReceiptUrl,
} from '../../utils/cloudStore';
import { isCloudMediaRef, isCloudReceiptRef } from '../../utils/cloudSyncHelpers';
import {
  DEFAULT_ELECTRONIC_BILLING_CONFIG,
  resolveElectronicBillingConfig,
} from '../../utils/electronicInvoice';
import {
  BACKGROUND_PATTERNS,
  clampPatternOpacity,
  clampPatternRandomIntervalSec,
  DEFAULT_BACKGROUND_PATTERN,
  formatPatternIntervalLabel,
  isValidBackgroundPatternId,
  MAX_AUDIO_TRACKS,
  MAX_PATTERN_RANDOM_INTERVAL_SEC,
  MIN_PATTERN_RANDOM_INTERVAL_SEC,
  normalizeBackgroundPatternPool,
  pickNextRandomBackgroundPattern,
  resolveAboutDescription,
} from '../../utils/tribuLogic';
import type {
  AudioTrack,
  BackgroundPatternId,
  ElectronicBillingConfig,
  MediaAsset,
  PastExcursion,
  SiteConfig,
  UserReview,
} from '../../types/tribu';

interface AdminBrandTabProps {
  siteConfig: SiteConfig;
  mediaLibrary: MediaAsset[];
  reviews: UserReview[];
  readOnly?: boolean;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onMediaUpdated: (library: MediaAsset[]) => void;
  onReviewsUpdated: (reviews: UserReview[]) => void;
  onOpenTerritoryTab?: () => void;
}

const LEGACY_PRESET_HEX: Record<SiteConfig['backgroundPreset'], string> = {
  'obsidian-volcan': '#0B0E0D',
  'bosque-niebla': '#0D1714',
  'noche-cocha': '#0A131A',
  'tierra-paramo': '#15120E',
  custom: '#0B0E0D',
};

export function AdminBrandTab({
  siteConfig,
  mediaLibrary,
  reviews,
  readOnly = false,
  onSiteConfigUpdated,
  onMediaUpdated,
  onReviewsUpdated,
  onOpenTerritoryTab,
}: AdminBrandTabProps) {
  const [draft, setDraft] = useState<SiteConfig>(() => {
    const cloned = structuredClone(siteConfig);
    cloned.about.description = resolveAboutDescription(cloned.about.description);
    cloned.electronicBilling = resolveElectronicBillingConfig(cloned);
    return cloned;
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');
  const [sectionFeedback, setSectionFeedback] = useState<{
    section: 'audio' | 'eb' | 'media';
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [brokenAudioIds, setBrokenAudioIds] = useState<Record<string, boolean>>({});
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);
  const [migratingToR2, setMigratingToR2] = useState(false);
  const [rntPreviewOpen, setRntPreviewOpen] = useState(false);

  // Quick form for adding a new past excursion
  const [newPastTitle, setNewPastTitle] = useState('');
  const [newPastDate, setNewPastDate] = useState('Nov 2026');
  const [newPastLocation, setNewPastLocation] = useState('Pasto, Nariño');
  const [newPastCount, setNewPastCount] = useState(12);
  const [newPastSummary, setNewPastSummary] = useState('');
  const [newPastImage, setNewPastImage] = useState('');
  const [newPastVideo, setNewPastVideo] = useState('');

  const saveConfig = async (
    nextConfig: SiteConfig,
    message: string,
    section?: 'audio' | 'eb' | 'media'
  ): Promise<boolean> => {
    setSaving(true);
    setError('');
    setSavedMsg('');
    if (section) setSectionFeedback(null);
    try {
      const { siteConfig: updated } = await tribuApi.adminUpdateSiteConfig(nextConfig);
      const normalizedUpdated: SiteConfig = {
        ...updated,
        electronicBilling: resolveElectronicBillingConfig(updated),
      };
      setDraft(normalizedUpdated);
      onSiteConfigUpdated(normalizedUpdated);
      setSavedMsg(message);
      if (section) {
        setSectionFeedback({ section, kind: 'ok', text: message });
      }
      return true;
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Error al guardar la configuración.';
      setError(text);
      if (section) {
        setSectionFeedback({ section, kind: 'err', text });
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddPastExcursion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPastTitle.trim().length < 3) {
      setError('Ingresa el título de la excursión realizada.');
      return;
    }
    const item: PastExcursion = {
      id: `past-${Date.now().toString(36)}`,
      title: newPastTitle.trim(),
      dateLabel: newPastDate.trim() || 'Reciente',
      location: newPastLocation.trim() || 'Nariño',
      participantsCount: Math.max(1, Number(newPastCount) || 10),
      summary: newPastSummary.trim() || 'Jornada comunitaria en territorio nariñense.',
      imageUrl: newPastImage.trim(),
      videoUrl: newPastVideo.trim() || undefined,
    };
    const next = structuredClone(draft);
    next.about.pastExcursions.unshift(item);
    await saveConfig(next, 'Excursión realizada agregada a Quiénes Somos.');
    setNewPastTitle('');
    setNewPastSummary('');
    setNewPastVideo('');
  };

  const handleDeletePast = async (id: string) => {
    const next = structuredClone(draft);
    next.about.pastExcursions = next.about.pastExcursions.filter((p) => p.id !== id);
    await saveConfig(next, 'Excursión eliminada del historial.');
  };

  return (
    <div className="space-y-10">
      {readOnly && (
        <div
          data-testid="admin-brand-readonly-banner"
          className="rounded-xl border border-[#D99B26]/35 bg-[#121715] px-5 py-4 flex items-start gap-3 text-xs text-[#9AA59F]"
        >
          <Eye className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong className="text-[#F3EFE6]">Modo solo lectura:</strong> como Colaborador /
            Editor puedes ver la configuración de Marca, Fondo, Música, Quiénes Somos, Territorio y
            la Biblioteca multimedia, pero no puedes editar ni eliminar ningún elemento.
          </p>
        </div>
      )}

      {savedMsg && (
        <div
          data-testid="admin-brand-saved"
          className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-3 flex items-center gap-2 text-xs text-[#F3EFE6]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#3E9E6E]" aria-hidden="true" />
          <span>{savedMsg}</span>
        </div>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}

      {/* 1. Logotipo & Background */}
      <section className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-6">
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
            Logotipo y Fondo (Background)
          </h2>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(280px,0.72fr)_minmax(0,1.28fr)] gap-6">
          {/* Logo */}
          <div className="space-y-4 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-5">
            <h3 className="text-sm font-semibold text-[#F3EFE6]">Identidad y logotipo</h3>
            <div>
              <label htmlFor="cfg-brand-name" className="block text-xs text-[#9AA59F] mb-1">
                Nombre de marca
              </label>
              <input
                id="cfg-brand-name"
                type="text"
                disabled={readOnly}
                value={draft.brandName}
                onChange={(e) => setDraft({ ...draft, brandName: e.target.value })}
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-75 disabled:cursor-not-allowed"
              />
            </div>

            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl border border-[#F3EFE6]/15 bg-[#121715] flex items-center justify-center overflow-hidden shrink-0">
                {draft.logoUrl ? (
                  <SafeImage
                    src={draft.logoUrl}
                    alt="Vista previa logotipo"
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <span className="text-[11px] font-mono text-[#9AA59F]">Emblema</span>
                )}
              </div>
              {!readOnly && (
                <div className="space-y-2">
                  <AdminMediaUploader
                    accept="image"
                    label="Subir logotipo (JPG/PNG/WebP)"
                    defaultCropPreset="1:1"
                    circularGuide
                    onUploaded={(asset, lib) => {
                      onMediaUpdated(lib);
                      const next = { ...draft, logoUrl: asset.url };
                      void saveConfig(next, 'Logotipo actualizado correctamente.');
                    }}
                  />
                  {draft.logoUrl && (
                    <button
                      type="button"
                      onClick={() => void saveConfig({ ...draft, logoUrl: null }, 'Emblema original restaurado.')}
                      className="text-xs text-[#9AA59F] hover:text-red-300 underline"
                    >
                      Restaurar emblema por defecto
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Background nature designs + custom color + media */}
          <div className="space-y-4 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F3EFE6]">Fondo de la página</h3>
              <span className="text-[11px] font-mono text-[#9AA59F]">
                {BACKGROUND_PATTERNS.length} diseños de naturaleza translúcidos
              </span>
            </div>

            {(() => {
              const activePattern: BackgroundPatternId = isValidBackgroundPatternId(
                draft.backgroundPattern
              )
                ? draft.backgroundPattern
                : DEFAULT_BACKGROUND_PATTERN;
              const activePatternOpacity = clampPatternOpacity(draft.backgroundPatternOpacity);
              const effectiveBaseHex =
                draft.backgroundPreset === 'custom'
                  ? draft.customBgColor
                  : LEGACY_PRESET_HEX[draft.backgroundPreset] || draft.customBgColor || '#0B0E0D';
              const activeMeta =
                BACKGROUND_PATTERNS.find((p) => p.id === activePattern) || BACKGROUND_PATTERNS[0];
              const multiSelectEnabled = Boolean(draft.backgroundPatternMultiSelectEnabled);
              const selectedPool = normalizeBackgroundPatternPool(
                draft.backgroundPatternRandomPool
              );
              const selectedPoolSet = new Set<BackgroundPatternId>(selectedPool);

              return (
                <>
                  {multiSelectEnabled && (
                    <div
                      data-testid="admin-bg-multiselect-bar"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/10 px-3 py-2 text-[11px]"
                    >
                      <span className="text-[#EAB344]">
                        {selectedPool.length === 0
                          ? 'Selecciona los diseños para rotar (si no eliges ninguno, rotará entre todos).'
                          : `${selectedPool.length} ${selectedPool.length === 1 ? 'diseño seleccionado' : 'diseños seleccionados'} para cambio aleatorio`}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={readOnly}
                          data-testid="admin-bg-multiselect-all-btn"
                          onClick={() => {
                            if (readOnly) return;
                            const next: SiteConfig = {
                              ...draft,
                              backgroundPatternRandomPool: BACKGROUND_PATTERNS.map((p) => p.id),
                            };
                            setDraft(next);
                            onSiteConfigUpdated(next);
                          }}
                          className="px-2 py-0.5 rounded border border-[#D99B26]/40 text-[#EAB344] hover:bg-[#D99B26]/20 transition-colors disabled:opacity-60"
                        >
                          Todos
                        </button>
                        <button
                          type="button"
                          disabled={readOnly || selectedPool.length === 0}
                          data-testid="admin-bg-multiselect-clear-btn"
                          onClick={() => {
                            if (readOnly) return;
                            const next: SiteConfig = {
                              ...draft,
                              backgroundPatternRandomPool: [],
                            };
                            setDraft(next);
                            onSiteConfigUpdated(next);
                          }}
                          className="px-2 py-0.5 rounded border border-[#F3EFE6]/20 text-[#C8CFCB] hover:text-[#F3EFE6] transition-colors disabled:opacity-50"
                        >
                          Limpiar
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    data-testid="admin-bg-pattern-grid"
                    className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-1"
                  >
                    {BACKGROUND_PATTERNS.map((pattern) => {
                      const active = activePattern === pattern.id;
                      const inPool = selectedPoolSet.has(pattern.id);
                      const highlighted = multiSelectEnabled ? inPool : active;
                      return (
                        <button
                          key={pattern.id}
                          type="button"
                          disabled={readOnly}
                          data-testid={`bg-pattern-btn-${pattern.id}`}
                          onClick={() => {
                            if (readOnly) return;
                            if (multiSelectEnabled) {
                              const nextPool = inPool
                                ? selectedPool.filter((id) => id !== pattern.id)
                                : [...selectedPool, pattern.id];
                              const next: SiteConfig = {
                                ...draft,
                                backgroundPatternRandomPool: nextPool,
                                ...(!inPool ? { backgroundPattern: pattern.id } : {}),
                              };
                              setDraft(next);
                              onSiteConfigUpdated(next);
                              return;
                            }
                            const next: SiteConfig = {
                              ...draft,
                              backgroundPattern: pattern.id,
                            };
                            setDraft(next);
                            onSiteConfigUpdated(next);
                          }}
                          aria-pressed={highlighted}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors ${
                            highlighted
                              ? 'border-[#D99B26] bg-[#181F1C] text-[#EAB344]'
                              : active
                              ? 'border-[#D99B26]/45 bg-[#151B18] text-[#F3EFE6]'
                              : 'border-[#F3EFE6]/12 bg-[#121715] text-[#C8CFCB] hover:border-[#F3EFE6]/25 hover:text-[#F3EFE6]'
                          }`}
                        >
                          {multiSelectEnabled && (
                            <span
                              aria-hidden="true"
                              className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center text-[10px] font-bold transition-colors ${
                                inPool
                                  ? 'border-[#D99B26] bg-[#D99B26] text-[#0B0E0D]'
                                  : 'border-[#F3EFE6]/25 bg-transparent text-transparent'
                              }`}
                            >
                              ✓
                            </span>
                          )}
                          <NaturePatternThumb patternId={pattern.id} color={pattern.accentHex} />
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block text-xs leading-tight truncate ${
                                highlighted ? 'font-semibold text-[#EAB344]' : 'font-medium'
                              }`}
                            >
                              {pattern.name}
                            </span>
                            <span className="block text-[10px] text-[#9AA59F] truncate">
                              {pattern.subtitle}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Random rotation & change interval controls */}
                  {(() => {
                    const randomEnabled = Boolean(draft.backgroundPatternRandomEnabled);
                    const randomIntervalSec = clampPatternRandomIntervalSec(
                      draft.backgroundPatternRandomIntervalSec
                    );
                    const intervalPresets = [
                      { sec: 10, label: '10 s' },
                      { sec: 30, label: '30 s' },
                      { sec: 60, label: '1 min' },
                      { sec: 300, label: '5 min' },
                      { sec: 900, label: '15 min' },
                      { sec: 3600, label: '1 h' },
                    ];

                    return (
                      <div
                        data-testid="admin-bg-random-controls"
                        className="pt-3 border-t border-[#F3EFE6]/10 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={readOnly}
                              data-testid="admin-bg-random-toggle-btn"
                              aria-pressed={randomEnabled}
                              onClick={() => {
                                if (readOnly) return;
                                const next: SiteConfig = {
                                  ...draft,
                                  backgroundPatternRandomEnabled: !randomEnabled,
                                  backgroundPatternRandomIntervalSec: randomIntervalSec,
                                };
                                setDraft(next);
                                onSiteConfigUpdated(next);
                              }}
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-60 ${
                                randomEnabled
                                  ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                                  : 'border-[#F3EFE6]/15 bg-[#121715] text-[#C8CFCB] hover:border-[#F3EFE6]/30 hover:text-[#F3EFE6]'
                              }`}
                            >
                              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                Cambio aleatorio:{' '}
                                <strong>{randomEnabled ? 'Activo' : 'Inactivo'}</strong>
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={readOnly}
                              data-testid="admin-bg-multiselect-toggle-btn"
                              aria-pressed={multiSelectEnabled}
                              onClick={() => {
                                if (readOnly) return;
                                const next: SiteConfig = {
                                  ...draft,
                                  backgroundPatternMultiSelectEnabled: !multiSelectEnabled,
                                };
                                setDraft(next);
                                onSiteConfigUpdated(next);
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-60 ${
                                multiSelectEnabled
                                  ? 'border-[#D99B26] bg-[#D99B26]/15 text-[#EAB344]'
                                  : 'border-[#F3EFE6]/15 bg-[#121715] text-[#C8CFCB] hover:border-[#F3EFE6]/30 hover:text-[#F3EFE6]'
                              }`}
                            >
                              <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                Selección varios:{' '}
                                <strong>{multiSelectEnabled ? 'Activo' : 'Inactivo'}</strong>
                              </span>
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={readOnly}
                            data-testid="admin-bg-random-now-btn"
                            onClick={() => {
                              if (readOnly) return;
                              const activePool =
                                multiSelectEnabled && selectedPool.length > 0
                                  ? selectedPool
                                  : undefined;
                              const picked = pickNextRandomBackgroundPattern(
                                activePattern,
                                Math.random(),
                                activePool
                              );
                              const next: SiteConfig = {
                                ...draft,
                                backgroundPattern: picked,
                              };
                              setDraft(next);
                              onSiteConfigUpdated(next);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs text-[#C8CFCB] hover:border-[#D99B26]/50 hover:text-[#EAB344] transition-colors disabled:opacity-60"
                          >
                            <Shuffle className="w-3 h-3" aria-hidden="true" />
                            Cambiar ahora
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <label
                              htmlFor="cfg-pattern-random-sec"
                              className="text-[#9AA59F]"
                            >
                              Tiempo de cambio aleatorio:
                            </label>
                            <span className="font-mono tabular-nums text-[#EAB344]">
                              Cada {formatPatternIntervalLabel(randomIntervalSec)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {intervalPresets.map((preset) => {
                              const selected = randomIntervalSec === preset.sec;
                              return (
                                <button
                                  key={preset.sec}
                                  type="button"
                                  disabled={readOnly}
                                  data-testid={`admin-bg-interval-preset-${preset.sec}`}
                                  onClick={() => {
                                    if (readOnly) return;
                                    const next: SiteConfig = {
                                      ...draft,
                                      backgroundPatternRandomEnabled: true,
                                      backgroundPatternRandomIntervalSec: preset.sec,
                                    };
                                    setDraft(next);
                                    onSiteConfigUpdated(next);
                                  }}
                                  className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors disabled:opacity-60 ${
                                    selected
                                      ? 'border-[#D99B26] bg-[#181F1C] text-[#EAB344]'
                                      : 'border-[#F3EFE6]/12 bg-[#121715] text-[#9AA59F] hover:text-[#F3EFE6]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                            <div className="flex items-center gap-1.5 ml-auto">
                              <input
                                id="cfg-pattern-random-sec"
                                data-testid="admin-bg-interval-input"
                                type="number"
                                disabled={readOnly}
                                min={MIN_PATTERN_RANDOM_INTERVAL_SEC}
                                max={MAX_PATTERN_RANDOM_INTERVAL_SEC}
                                value={randomIntervalSec}
                                onChange={(e) => {
                                  if (readOnly) return;
                                  const next: SiteConfig = {
                                    ...draft,
                                    backgroundPatternRandomIntervalSec:
                                      clampPatternRandomIntervalSec(e.target.value),
                                  };
                                  setDraft(next);
                                  onSiteConfigUpdated(next);
                                }}
                                className="w-20 rounded-md border border-[#F3EFE6]/15 bg-[#121715] px-2 py-1 text-xs font-mono text-[#F3EFE6] text-right disabled:opacity-60"
                              />
                              <span className="text-[11px] text-[#9AA59F]">seg</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Stroke intensity slider (live) */}
                  <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="cfg-pattern-op"
                        className="text-xs text-[#9AA59F] whitespace-nowrap"
                      >
                        Intensidad de trazos ({activeMeta.name}):
                      </label>
                      <span className="font-mono tabular-nums text-xs text-[#F3EFE6]">
                        {Math.round(activePatternOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="cfg-pattern-op"
                      data-testid="admin-pattern-opacity-slider"
                      type="range"
                      disabled={readOnly}
                      min={0}
                      max={1}
                      step={0.05}
                      value={activePatternOpacity}
                      onChange={(e) => {
                        if (readOnly) return;
                        const next: SiteConfig = {
                          ...draft,
                          backgroundPatternOpacity: Number(e.target.value),
                        };
                        setDraft(next);
                        onSiteConfigUpdated(next);
                      }}
                      className="w-full accent-[#D99B26] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>

                  {/* Custom base color picker */}
                  <div className="pt-2 border-t border-[#F3EFE6]/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <label htmlFor="cfg-bg-color" className="text-xs text-[#9AA59F]">
                        Color base personalizado:
                      </label>
                      <input
                        id="cfg-bg-color"
                        data-testid="admin-custom-bg-color"
                        type="color"
                        disabled={readOnly}
                        value={effectiveBaseHex}
                        onChange={(e) => {
                          if (readOnly) return;
                          const next: SiteConfig = {
                            ...draft,
                            backgroundPreset: 'custom',
                            customBgColor: e.target.value,
                          };
                          setDraft(next);
                          onSiteConfigUpdated(next);
                        }}
                        className="w-9 h-7 rounded border border-[#F3EFE6]/20 cursor-pointer bg-transparent disabled:cursor-not-allowed disabled:opacity-60"
                      />
                      <span className="font-mono text-xs text-[#F3EFE6] uppercase">
                        {effectiveBaseHex}
                      </span>
                    </div>
                    {!readOnly && effectiveBaseHex.toLowerCase() !== '#0b0e0d' && (
                      <button
                        type="button"
                        onClick={() => {
                          const next: SiteConfig = {
                            ...draft,
                            backgroundPreset: 'custom',
                            customBgColor: '#0B0E0D',
                          };
                          setDraft(next);
                          onSiteConfigUpdated(next);
                        }}
                        className="text-[11px] text-[#9AA59F] hover:text-[#F3EFE6] underline"
                      >
                        Restaurar obsidiana
                      </button>
                    )}
                  </div>
                </>
              );
            })()}

            <div className="pt-2 border-t border-[#F3EFE6]/10 space-y-3">
              <p className="text-xs text-[#9AA59F]">Imagen o video corto de fondo (opcional):</p>
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-3">
                  <AdminMediaUploader
                    accept="both"
                    compact
                    defaultCropPreset="16:9"
                    label="Subir imagen o video de fondo"
                    onUploaded={(asset, lib) => {
                      if (asset.kind !== 'image' && asset.kind !== 'video') return;
                      onMediaUpdated(lib);
                      const next: SiteConfig = {
                        ...draft,
                        backgroundMediaUrl: asset.url,
                        backgroundMediaType: asset.kind,
                      };
                      setDraft(next);
                      onSiteConfigUpdated(next);
                      void saveConfig(next, 'Fondo multimedia aplicado a toda la página.');
                    }}
                  />
                  {draft.backgroundMediaType !== 'none' && (
                    <button
                      type="button"
                      onClick={() => {
                        const next: SiteConfig = {
                          ...draft,
                          backgroundMediaUrl: null,
                          backgroundMediaType: 'none',
                        };
                        setDraft(next);
                        onSiteConfigUpdated(next);
                        void saveConfig(next, 'Fondo multimedia retirado.');
                      }}
                      className="text-xs text-red-300 hover:underline"
                    >
                      Quitar fondo multimedia
                    </button>
                  )}
                </div>
              )}

              {draft.backgroundMediaType !== 'none' && draft.backgroundMediaUrl && (
                <div className="space-y-3">
                  {/* Live thumbnail preview of background + opacity */}
                  <div
                    data-testid="admin-bg-preview"
                    className="relative h-28 w-full rounded-lg overflow-hidden border border-[#F3EFE6]/15"
                    style={{
                      backgroundColor:
                        draft.backgroundPreset === 'custom'
                          ? draft.customBgColor
                          : LEGACY_PRESET_HEX[draft.backgroundPreset] || '#0B0E0D',
                    }}
                  >
                    {draft.backgroundMediaType === 'image' ? (
                      <div
                        className="w-full h-full transition-opacity duration-150"
                        style={{ opacity: draft.backgroundOpacity }}
                      >
                        <SafeImage
                          src={draft.backgroundMediaUrl}
                          alt="Vista previa de fondo"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <video
                        src={draft.backgroundMediaUrl}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="w-full h-full object-cover transition-opacity duration-150"
                        style={{ opacity: draft.backgroundOpacity }}
                      />
                    )}
                    <span className="absolute bottom-2 left-2.5 text-[11px] font-mono text-[#F3EFE6] bg-[#0B0E0D]/75 px-2 py-0.5 rounded">
                      Vista previa en vivo · Visibilidad {Math.round(draft.backgroundOpacity * 100)}%
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <label htmlFor="cfg-bg-op" className="text-xs text-[#9AA59F] whitespace-nowrap">
                      Visibilidad ({Math.round(draft.backgroundOpacity * 100)}%):
                    </label>
                    <input
                      id="cfg-bg-op"
                      data-testid="admin-bg-opacity-slider"
                      type="range"
                      disabled={readOnly}
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={draft.backgroundOpacity}
                      onChange={(e) => {
                        if (readOnly) return;
                        const next = { ...draft, backgroundOpacity: Number(e.target.value) };
                        setDraft(next);
                        onSiteConfigUpdated(next);
                      }}
                      className="flex-1 accent-[#D99B26] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>
                </div>
              )}
            </div>

            {!readOnly && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConfig(draft, 'Apariencia y fondo guardados.')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344]"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                Guardar apariencia
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 1B. Música de portada ("Escuchar el páramo" — Hasta 3 canciones) */}
      <section
        data-testid="admin-audio-tracks-section"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
              Música de portada («Escuchar el páramo»)
            </h2>
          </div>
          <span className="text-xs font-mono text-[#9AA59F] tabular-nums">
            {(draft.audioTracks || []).length} / {MAX_AUDIO_TRACKS} canciones
          </span>
        </div>

        <p className="text-xs text-[#9AA59F] leading-relaxed">
          Sube hasta 3 canciones (MP3, WAV, OGG o M4A · máx. 15 MB cada una) para reemplazar el
          sonido inicial al pulsar <strong className="text-[#F3EFE6]">Escuchar el páramo</strong>.
          Si no hay canciones subidas, se reproduce el paisaje sonoro andino generativo por defecto.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Array.from({ length: MAX_AUDIO_TRACKS }).map((_, slotIdx) => {
            const currentTracks = draft.audioTracks || [];
            const track = currentTracks[slotIdx] || null;
            const slotNumber = slotIdx + 1;

            const handleUploadSlot = (asset: MediaAsset, lib: MediaAsset[]) => {
              onMediaUpdated(lib);
              const cleanName = asset.name.replace(/\.[^.]+$/, '').trim() || `Canción ${slotNumber}`;
              const nextTrack: AudioTrack = {
                id: asset.id,
                title: track?.title?.trim() || cleanName,
                url: asset.url,
                mimeType: asset.mimeType,
                sizeBytes: asset.sizeBytes,
                uploadedAt: asset.uploadedAt,
              };
              const updatedTracks = [...currentTracks];
              if (slotIdx < updatedTracks.length) {
                updatedTracks[slotIdx] = nextTrack;
              } else {
                updatedTracks.push(nextTrack);
              }
              setBrokenAudioIds((prev) => {
                const next = { ...prev };
                if (track?.id) delete next[track.id];
                delete next[asset.id];
                return next;
              });
              const nextConfig: SiteConfig = {
                ...draft,
                audioTracks: updatedTracks.slice(0, MAX_AUDIO_TRACKS),
              };
              setDraft(nextConfig);
              onSiteConfigUpdated(nextConfig);
              void saveConfig(
                nextConfig,
                `Canción ${slotNumber} guardada en «Escuchar el páramo».`,
                'audio'
              );
            };

            const handleRemoveSlot = async () => {
              if (!track) return;
              const removedTrack = track;
              const updatedTracks = currentTracks.filter((_, i) => i !== slotIdx);
              const nextConfig: SiteConfig = {
                ...draft,
                audioTracks: updatedTracks,
              };
              setBrokenAudioIds((prev) => {
                const next = { ...prev };
                delete next[removedTrack.id];
                return next;
              });
              setDraft(nextConfig);
              onSiteConfigUpdated(nextConfig);
              const ok = await saveConfig(
                nextConfig,
                `Canción ${slotNumber} retirada definitivamente de la portada.`,
                'audio'
              );
              if (ok) {
                try {
                  await tribuApi.adminDeleteMedia(removedTrack.id);
                } catch {
                  // Track may already be absent in local media library
                }
                if (canWriteToCloud()) {
                  void recordAdminTombstoneInCloud('media', removedTrack.id);
                  void deleteCloudMediaByUrl(removedTrack.url);
                }
              }
            };

            return (
              <div
                key={slotIdx}
                data-testid={`admin-audio-slot-${slotNumber}`}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-[#EAB344]">
                      Canción {slotNumber}
                    </span>
                    {!readOnly && track && (
                      <button
                        type="button"
                        data-testid={`admin-audio-remove-${slotNumber}`}
                        onClick={handleRemoveSlot}
                        className="inline-flex items-center gap-1 text-[11px] text-red-300 hover:underline"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Quitar
                      </button>
                    )}
                  </div>

                  {track ? (
                    <>
                      <div>
                        <label
                          htmlFor={`audio-title-${slotNumber}`}
                          className="block text-[11px] text-[#9AA59F] mb-1"
                        >
                          Título visible
                        </label>
                        <input
                          id={`audio-title-${slotNumber}`}
                          type="text"
                          disabled={readOnly}
                          value={track.title}
                          onChange={(e) => {
                            const updatedTracks = [...currentTracks];
                            updatedTracks[slotIdx] = { ...track, title: e.target.value };
                            setDraft({ ...draft, audioTracks: updatedTracks });
                          }}
                          placeholder={`Ej. Brisa del Galeras`}
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-1.5 text-xs text-[#F3EFE6] disabled:opacity-75 disabled:cursor-not-allowed"
                        />
                      </div>

                      <audio
                        controls
                        preload="metadata"
                        src={track.url}
                        onError={() =>
                          setBrokenAudioIds((prev) =>
                            prev[track.id] ? prev : { ...prev, [track.id]: true }
                          )
                        }
                        onLoadedMetadata={() =>
                          setBrokenAudioIds((prev) => {
                            if (!prev[track.id]) return prev;
                            const next = { ...prev };
                            delete next[track.id];
                            return next;
                          })
                        }
                        className="w-full h-9"
                      />
                      {brokenAudioIds[track.id] && (
                        <p className="flex items-start gap-1.5 text-[11px] text-amber-300 leading-snug">
                          <AlertTriangle
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            Archivo no encontrado o dañado. Quita esta canción y súbela de nuevo.
                          </span>
                        </p>
                      )}

                      {!readOnly && (
                        <AdminMediaUploader
                          accept="audio"
                          compact
                          label="Cambiar archivo"
                          onUploaded={handleUploadSlot}
                        />
                      )}
                    </>
                  ) : (
                    <div className="py-4 flex flex-col items-start gap-2.5">
                      <p className="text-xs text-[#9AA59F]">
                        {readOnly
                          ? `Sin pista cargada en el espacio ${slotNumber}.`
                          : `Espacio libre para la pista ${slotNumber}.`}
                      </p>
                      {!readOnly && (
                        <AdminMediaUploader
                          accept="audio"
                          compact
                          label={`Subir canción ${slotNumber}`}
                          onUploaded={handleUploadSlot}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!readOnly && (draft.audioTracks || []).length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveConfig(draft, 'Títulos de canciones guardados.', 'audio')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {saving ? 'Guardando...' : 'Guardar títulos de canciones'}
            </button>
          )}
          {sectionFeedback?.section === 'audio' && (
            <span
              aria-live="polite"
              className={`text-xs flex items-center gap-1.5 ${
                sectionFeedback.kind === 'ok' ? 'text-[#3E9E6E]' : 'text-red-400'
              }`}
            >
              {sectionFeedback.kind === 'ok' && (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              {sectionFeedback.text}
            </span>
          )}
        </div>
      </section>

      {/* 2. Quiénes Somos, RNT & Excursiones Realizadas */}
      <section className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-6">
        <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
          Quiénes Somos, RNT y Excursiones Realizadas
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cfg-rnt" className="block text-xs font-medium text-[#F3EFE6] mb-1">
              Número de Registro Nacional de Turismo (RNT)
            </label>
            <input
              id="cfg-rnt"
              type="text"
              disabled={readOnly}
              value={draft.about.rntNumber}
              onChange={(e) =>
                setDraft({ ...draft, about: { ...draft.about, rntNumber: e.target.value } })
              }
              placeholder="Ej. 184592 (dejar vacío si aún no se registra)"
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#F3EFE6] disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="cfg-about-sub" className="block text-xs font-medium text-[#F3EFE6] mb-1">
              Subtítulo de Quiénes Somos
            </label>
            <input
              id="cfg-about-sub"
              type="text"
              disabled={readOnly}
              value={draft.about.subtitle}
              onChange={(e) =>
                setDraft({ ...draft, about: { ...draft.about, subtitle: e.target.value } })
              }
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-75 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        <div>
          <label htmlFor="cfg-about-desc" className="block text-xs font-medium text-[#F3EFE6] mb-1">
            Descripción principal de Quiénes Somos
          </label>
          <textarea
            id="cfg-about-desc"
            rows={3}
            disabled={readOnly}
            value={draft.about.description}
            onChange={(e) =>
              setDraft({ ...draft, about: { ...draft.about, description: e.target.value } })
            }
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-75 disabled:cursor-not-allowed"
          />
        </div>

        {/* Foto del Certificado Cámara de Comercio / RNT */}
        <div
          data-testid="admin-rnt-certificate-section"
          className="rounded-xl border border-[#D99B26]/25 bg-[#0B0E0D] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-mono text-[#3E9E6E] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Respaldo documental visible al público
              </p>
              <h3 className="text-sm font-semibold text-[#F3EFE6]">
                Foto del Registro de Cámara de Comercio / RNT
              </h3>
              <p className="text-xs text-[#9AA59F] leading-relaxed max-w-2xl">
                Sube aquí la fotografía o captura del registro de Cámara de Comercio y/o Registro
                Nacional de Turismo (RNT). Los visitantes podrán abrirla con el botón del ojo en la
                tarjeta del RNT para comprobar que es una empresa formalmente registrada.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {draft.about.rntCertificateImageUrl ? (
              <div className="flex items-center gap-4 flex-wrap">
                <button
                  type="button"
                  onClick={() => setRntPreviewOpen(true)}
                  className="group relative h-24 w-32 shrink-0 rounded-lg border border-[#D99B26]/40 bg-[#121715] overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#D99B26]"
                  aria-label="Ampliar foto del registro de Cámara de Comercio y RNT"
                >
                  <SafeImage
                    src={draft.about.rntCertificateImageUrl}
                    alt="Vista previa del registro de Cámara de Comercio y RNT"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  <span className="absolute inset-0 bg-[#0B0E0D]/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Eye className="w-5 h-5 text-[#F3EFE6]" aria-hidden="true" />
                  </span>
                </button>
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[#3E9E6E]">
                    Registro cargado y listo para verse en la web
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRntPreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                      Ver documento
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const next: SiteConfig = {
                            ...draft,
                            about: {
                              ...draft.about,
                              rntCertificateImageUrl: '',
                            },
                          };
                          setDraft(next);
                          void saveConfig(
                            next,
                            'Foto del registro de Cámara de Comercio / RNT eliminada.'
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Quitar foto
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[#F3EFE6]/15 bg-[#121715]/70 px-4 py-3 text-xs text-[#9AA59F]">
                Aún no has cargado la foto del registro de Cámara de Comercio / RNT.
              </div>
            )}

            {!readOnly && (
              <div className="sm:ml-auto">
                <AdminMediaUploader
                  accept="image"
                  compact
                  defaultCropPreset="original"
                  label={
                    draft.about.rntCertificateImageUrl
                      ? 'Cambiar foto del registro'
                      : 'Subir foto Cámara de Comercio / RNT'
                  }
                  onUploaded={(asset, lib) => {
                    onMediaUpdated(lib);
                    const next: SiteConfig = {
                      ...draft,
                      about: {
                        ...draft.about,
                        rntCertificateImageUrl: asset.url,
                      },
                    };
                    setDraft(next);
                    void saveConfig(
                      next,
                      'Foto del registro de Cámara de Comercio / RNT publicada.'
                    );
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {!readOnly && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveConfig(draft, 'Información de Quiénes Somos y RNT actualizada.')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344]"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            Guardar Quiénes Somos y RNT
          </button>
        )}

        {rntPreviewOpen && draft.about.rntCertificateImageUrl && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa del registro de Cámara de Comercio y RNT"
            className="fixed inset-0 z-50 bg-[#0B0E0D]/85 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setRntPreviewOpen(false)}
          >
            <div
              className="relative w-full max-w-3xl rounded-2xl border border-[#D99B26]/35 bg-[#121715] p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-[#3E9E6E]">Vista previa administrador</p>
                  <h4 className="font-display text-lg font-bold text-[#F3EFE6]">
                    Registro Cámara de Comercio / RNT
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setRntPreviewOpen(false)}
                  aria-label="Cerrar vista previa del registro"
                  className="p-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-2 max-h-[75vh] overflow-auto flex items-center justify-center">
                <SafeImage
                  src={draft.about.rntCertificateImageUrl}
                  alt="Certificado de Cámara de Comercio y RNT"
                  className="max-h-[70vh] w-auto object-contain rounded-lg"
                />
              </div>
            </div>
          </div>
        )}

        {/* Past Excursions Manager */}
        <div className="pt-5 border-t border-[#F3EFE6]/10 space-y-4">
          <h3 className="text-sm font-semibold text-[#F3EFE6]">
            Excursiones realizadas ({draft.about.pastExcursions.length})
          </h3>

          {!readOnly && (
            <form
              onSubmit={handleAddPastExcursion}
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <input
                type="text"
                value={newPastTitle}
                onChange={(e) => setNewPastTitle(e.target.value)}
                placeholder="Título de excursión realizada"
                aria-label="Título de excursión realizada"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <input
                type="text"
                value={newPastLocation}
                onChange={(e) => setNewPastLocation(e.target.value)}
                placeholder="Ubicación (ej. El Encano)"
                aria-label="Ubicación"
                className="rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPastDate}
                  onChange={(e) => setNewPastDate(e.target.value)}
                  placeholder="Mes y año"
                  aria-label="Fecha"
                  className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                />
                <input
                  type="number"
                  min={1}
                  value={newPastCount}
                  onChange={(e) => setNewPastCount(Number(e.target.value))}
                  aria-label="Caminantes"
                  className="w-20 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2 py-2 text-xs font-mono text-[#F3EFE6]"
                />
              </div>
              <input
                type="text"
                value={newPastSummary}
                onChange={(e) => setNewPastSummary(e.target.value)}
                placeholder="Resumen breve de la jornada"
                aria-label="Resumen"
                className="md:col-span-2 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <AdminMediaUploader
                  accept="both"
                  compact
                  label="Subir foto/video"
                  onUploaded={(asset, lib) => {
                    onMediaUpdated(lib);
                    if (asset.kind === 'video') setNewPastVideo(asset.url);
                    else setNewPastImage(asset.url);
                  }}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Agregar
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {draft.about.pastExcursions.map((pe) => (
              <div
                key={pe.id}
                className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F3EFE6] truncate">{pe.title}</p>
                  <p className="text-[11px] text-[#9AA59F]">
                    {pe.dateLabel} · {pe.location} · {pe.participantsCount} pers.
                  </p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => void handleDeletePast(pe.id)}
                    aria-label={`Eliminar ${pe.title}`}
                    className="text-[#9AA59F] hover:text-red-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Reviews moderation */}
        <div className="pt-5 border-t border-[#F3EFE6]/10 space-y-3">
          {(() => {
            const pendingCount = reviews.filter((r) => !r.featured).length;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F3EFE6]">
                  Reseñas de usuarios ({reviews.length})
                </h3>
                {pendingCount > 0 && (
                  <span className="rounded border border-[#D99B26]/50 bg-[#D99B26]/15 px-2.5 py-1 text-[11px] font-mono text-[#EAB344]">
                    {pendingCount}{' '}
                    {pendingCount === 1
                      ? 'pendiente de verificar'
                      : 'pendientes de verificar'}
                  </span>
                )}
              </div>
            );
          })()}
          <p className="text-xs text-[#9AA59F]">
            Las reseñas nuevas siempre las ve quien las publica, pero solo se muestran en la página principal y cuentan para la valoración cuando las verificas aquí.
          </p>
          <div className="space-y-2">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className={`rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  !rev.featured
                    ? 'border-[#D99B26]/40 bg-[#181F1C]/80'
                    : 'border-[#F3EFE6]/10 bg-[#0B0E0D]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[#F3EFE6] flex flex-wrap items-center gap-2">
                    <span>{rev.authorName}</span>
                    <span className="font-mono text-[#EAB344] inline-flex items-center gap-0.5">
                      <Star className="w-3 h-3 fill-[#D99B26] text-[#D99B26]" aria-hidden="true" />
                      {rev.rating}
                    </span>
                    <span className="text-[#9AA59F] font-normal">· {rev.expeditionName}</span>
                    {!rev.featured && (
                      <span className="rounded border border-[#D99B26]/45 bg-[#D99B26]/15 px-1.5 py-0.5 text-[10px] font-mono text-[#EAB344]">
                        Pendiente de verificación
                      </span>
                    )}
                    {rev.rating <= 3 && (
                      <span className="rounded border border-red-400/40 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-mono text-red-300">
                        Revisar atención (≤ 3★)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#9AA59F] line-clamp-2">{rev.comment}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {readOnly ? (
                    <span
                      className={`px-2.5 py-1.5 rounded text-xs font-semibold ${
                        rev.featured
                          ? 'bg-[#3E9E6E]/20 text-[#3E9E6E]'
                          : 'border border-[#D99B26]/40 text-[#EAB344]'
                      }`}
                    >
                      {rev.featured ? 'Verificada · Visible' : 'Pendiente'}
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await tribuApi.adminToggleReview(rev.id, !rev.featured);
                          onReviewsUpdated(res.reviews);
                        }}
                        className={`px-2.5 py-1.5 rounded text-xs font-semibold transition-colors ${
                          rev.featured
                            ? 'bg-[#3E9E6E]/20 text-[#3E9E6E] hover:bg-[#3E9E6E]/30'
                            : 'bg-[#D99B26] text-[#0B0E0D] hover:bg-[#EAB344]'
                        }`}
                      >
                        {rev.featured ? 'Verificada (ocultar)' : 'Verificar y publicar'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await tribuApi.adminDeleteReview(rev.id);
                          onReviewsUpdated(res.reviews);
                          if (canWriteToCloud()) {
                            void recordAdminTombstoneInCloud('reviews', rev.id);
                          }
                        }}
                        aria-label={`Eliminar reseña de ${rev.authorName}`}
                        className="p-1.5 text-[#9AA59F] hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2B. Facturación Electrónica DIAN y Datos Fiscales (RUT) */}
      <section
        data-testid="admin-electronic-billing-section"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                Facturación Electrónica DIAN (Datos Fiscales RUT)
              </h2>
              <p className="text-xs text-[#9AA59F] mt-0.5">
                Estos datos legales del RUT se cargan automáticamente en todas las facturas electrónicas en PDF y correos de pago verificado.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#3E9E6E]/40 bg-[#0B0E0D] px-3 py-1.5 text-[11px] font-mono text-[#3E9E6E]">
            RUT NIT {resolveElectronicBillingConfig(draft).nit}-{resolveElectronicBillingConfig(draft).dv}
          </span>
        </div>

        {(() => {
          const eb: ElectronicBillingConfig = {
            ...DEFAULT_ELECTRONIC_BILLING_CONFIG,
            ...(draft.electronicBilling || {}),
          };
          const updateEb = (patch: Partial<ElectronicBillingConfig>) => {
            setDraft({
              ...draft,
              electronicBilling: {
                ...eb,
                ...patch,
              },
            });
          };
          return (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="eb-legal-name" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Razón social / Titular RUT
                  </label>
                  <input
                    id="eb-legal-name"
                    type="text"
                    disabled={readOnly}
                    value={eb.legalName}
                    onChange={(e) => updateEb({ legalName: e.target.value })}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>
                <div className="grid grid-cols-[1fr_76px] gap-2">
                  <div>
                    <label htmlFor="eb-nit" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      NIT / Cédula
                    </label>
                    <input
                      id="eb-nit"
                      type="text"
                      disabled={readOnly}
                      value={eb.nit}
                      onChange={(e) => updateEb({ nit: e.target.value })}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] disabled:opacity-75"
                    />
                  </div>
                  <div>
                    <label htmlFor="eb-dv" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                      DV
                    </label>
                    <input
                      id="eb-dv"
                      type="text"
                      disabled={readOnly}
                      value={eb.dv}
                      onChange={(e) => updateEb({ dv: e.target.value })}
                      className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] disabled:opacity-75"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="eb-ciiu" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Actividad económica (CIIU)
                  </label>
                  <input
                    id="eb-ciiu"
                    type="text"
                    disabled={readOnly}
                    value={eb.ciiuCode}
                    onChange={(e) => updateEb({ ciiuCode: e.target.value })}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>

                <div>
                  <label htmlFor="eb-address" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Dirección fiscal (RUT casilla 41)
                  </label>
                  <input
                    id="eb-address"
                    type="text"
                    disabled={readOnly}
                    value={eb.address}
                    onChange={(e) => updateEb({ address: e.target.value })}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>
                <div>
                  <label htmlFor="eb-phone" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Teléfono tributario
                  </label>
                  <input
                    id="eb-phone"
                    type="text"
                    disabled={readOnly}
                    value={eb.phone}
                    onChange={(e) => updateEb({ phone: e.target.value })}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>
                <div>
                  <label htmlFor="eb-email" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Correo electrónico tributario
                  </label>
                  <input
                    id="eb-email"
                    type="email"
                    disabled={readOnly}
                    value={eb.email}
                    onChange={(e) => updateEb({ email: e.target.value })}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>

                <div className="md:col-span-2 lg:col-span-3">
                  <label htmlFor="eb-resp" className="block text-xs font-medium text-[#F3EFE6] mb-1">
                    Responsabilidades tributarias (RUT casilla 53)
                  </label>
                  <input
                    id="eb-resp"
                    data-testid="admin-eb-resp-input"
                    type="text"
                    disabled={readOnly}
                    value={eb.taxResponsibilities}
                    onChange={(e) => updateEb({ taxResponsibilities: e.target.value })}
                    placeholder="Opcional: escribe responsabilidades tributarias o déjalo vacío"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] disabled:opacity-75"
                  />
                </div>
              </div>

              {!readOnly && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="admin-eb-save-btn"
                    disabled={saving}
                    onClick={() =>
                      void saveConfig(
                        { ...draft, electronicBilling: eb },
                        'Datos fiscales y Facturación Electrónica guardados.',
                        'eb'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    {saving ? 'Guardando...' : 'Guardar datos de Factura Electrónica'}
                  </button>
                  {sectionFeedback?.section === 'eb' && (
                    <span
                      data-testid="admin-eb-feedback"
                      aria-live="polite"
                      className={`text-xs flex items-center gap-1.5 ${
                        sectionFeedback.kind === 'ok' ? 'text-[#3E9E6E]' : 'text-red-400'
                      }`}
                    >
                      {sectionFeedback.kind === 'ok' && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {sectionFeedback.text}
                    </span>
                  )}
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* 3. Acceso directo a la pestaña dedicada de Nuestro Territorio */}
      <section className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
            <Mountain className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />
            Editor completo de Nuestro Territorio
          </h2>
          <p className="text-xs text-[#9AA59F]">
            Todos los textos, párrafos, líneas de acción, ecosistemas, principios y opciones de
            donación ahora se editan desde la pestaña dedicada{' '}
            <strong className="text-[#F3EFE6]">Nuestro Territorio</strong>.
          </p>
        </div>
        {onOpenTerritoryTab && (
          <button
            type="button"
            onClick={onOpenTerritoryTab}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors shrink-0"
          >
            <Mountain className="w-3.5 h-3.5" aria-hidden="true" />
            Abrir Nuestro Territorio
          </button>
        )}
      </section>

      {/* 4. Biblioteca Multimedia (Imágenes y Videos cortos) */}
      <section className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
              Biblioteca de Imágenes y Videos Cortos ({mediaLibrary.length})
            </h2>
            <p className="text-xs text-[#9AA59F] mt-1">
              {readOnly
                ? 'Vista de consulta de la biblioteca multimedia compartida.'
                : 'Sube archivos optimizados y reutilízalos en viajes, tienda, logotipo o fondo.'}
            </p>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={migratingToR2}
                data-testid="migrate-cloud-media-r2-btn"
                onClick={async () => {
                  setMigratingToR2(true);
                  setSectionFeedback(null);
                  try {
                    const boot = await tribuApi.bootstrap();
                    const refs = new Set<string>();
                    const collect = (val: unknown) => {
                      if (typeof val === 'string') {
                        if (isCloudMediaRef(val) || isCloudReceiptRef(val)) refs.add(val);
                      } else if (Array.isArray(val)) {
                        val.forEach(collect);
                      } else if (val && typeof val === 'object') {
                        Object.values(val as Record<string, unknown>).forEach(collect);
                      }
                    };
                    collect(boot.siteConfig);
                    collect(boot.expeditions);
                    collect(boot.guides);
                    collect(boot.products);
                    collect(boot.posts);
                    if (refs.size === 0) {
                      setSectionFeedback({
                        section: 'media',
                        kind: 'ok',
                        text: 'Todas las imágenes ya están alojadas directamente en Cloudflare R2.',
                      });
                      return;
                    }
                    const items: Array<{
                      refUrl: string;
                      dataBase64: string;
                      mimeType: string;
                      filename?: string;
                    }> = [];
                    for (const refUrl of Array.from(refs).slice(0, 60)) {
                      const resolved = isCloudReceiptRef(refUrl)
                        ? await resolveCloudReceiptUrl(refUrl)
                        : await resolveCloudMediaUrl(refUrl);
                      if (!resolved || !resolved.startsWith('data:')) continue;
                      const match = resolved.match(/^data:([^;]+);base64,(.+)$/);
                      if (!match) continue;
                      items.push({
                        refUrl,
                        mimeType: match[1],
                        dataBase64: match[2],
                        filename: `${refUrl.replace(/[^a-zA-Z0-9_-]/g, '_')}.${
                          match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg'
                        }`,
                      });
                    }
                    if (items.length === 0) {
                      setSectionFeedback({
                        section: 'media',
                        kind: 'err',
                        text: `Se encontraron ${refs.size} imágenes antiguas sin copia accesible en Firestore. Vuelve a subirlas para guardarlas directamente en Cloudflare R2.`,
                      });
                      return;
                    }
                    const res = await tribuApi.adminMigrateCloudMedia(items);
                    onSiteConfigUpdated(res.siteConfig);
                    setDraft(structuredClone(res.siteConfig));
                    setSectionFeedback({
                      section: 'media',
                      kind: 'ok',
                      text: `¡Listo! ${res.migratedCount} imagen(es) migradas permanentemente a Cloudflare R2. Recarga la página para ver todo cargado desde R2.`,
                    });
                  } catch (err) {
                    setSectionFeedback({
                      section: 'media',
                      kind: 'err',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'No se pudieron migrar las imágenes a Cloudflare R2.',
                    });
                  } finally {
                    setMigratingToR2(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/40 bg-[#D99B26]/10 px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/20 disabled:opacity-50 transition-colors"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                {migratingToR2 ? 'Migrando a R2...' : 'Migrar imágenes a R2'}
              </button>
              <AdminMediaUploader
                accept="both"
                label="Subir imagen o video corto"
                onUploaded={(_asset, lib) => {
                  onMediaUpdated(lib);
                  setSavedMsg('Archivo subido a la biblioteca multimedia.');
                }}
              />
            </div>
          )}
        </div>

        {sectionFeedback?.section === 'media' && (
          <p
            aria-live="polite"
            className={`text-xs flex items-center gap-1.5 ${
              sectionFeedback.kind === 'ok' ? 'text-[#3E9E6E]' : 'text-red-400'
            }`}
          >
            {sectionFeedback.kind === 'ok' && (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            {sectionFeedback.text}
          </p>
        )}

        {mediaLibrary.length === 0 ? (
          <p className="text-xs text-[#9AA59F] py-4">
            Aún no hay archivos personalizados en la biblioteca multimedia.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {mediaLibrary.map((asset) => (
              <div
                key={asset.id}
                className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-[#121715] overflow-hidden flex items-center justify-center p-2">
                  {asset.kind === 'video' ? (
                    <video src={asset.url} muted controls className="w-full h-full object-cover" />
                  ) : asset.kind === 'audio' ? (
                    <div className="w-full flex flex-col items-center justify-center gap-2 px-2">
                      <Music className="w-6 h-6 text-[#D99B26]" aria-hidden="true" />
                      <audio controls preload="metadata" src={asset.url} className="w-full h-8" />
                    </div>
                  ) : (
                    <SafeImage src={asset.url} alt={asset.name} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="p-3 space-y-1.5">
                  <p className="text-xs font-medium text-[#F3EFE6] truncate flex items-center gap-1">
                    {asset.kind === 'video' ? (
                      <Film className="w-3.5 h-3.5 text-[#EAB344] shrink-0" aria-hidden="true" />
                    ) : asset.kind === 'audio' ? (
                      <Music className="w-3.5 h-3.5 text-[#D99B26] shrink-0" aria-hidden="true" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5 text-[#3E9E6E] shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{asset.name}</span>
                  </p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#9AA59F]">
                    <span>{(asset.sizeBytes / 1024).toFixed(0)} KB</span>
                    {!readOnly && (
                      <button
                        type="button"
                        disabled={deletingMediaId === asset.id}
                        onClick={async () => {
                          setDeletingMediaId(asset.id);
                          setSectionFeedback(null);
                          try {
                            const res = await tribuApi.adminDeleteMedia(asset.id);
                            onMediaUpdated(res.mediaLibrary);
                            if (Array.isArray(draft.audioTracks)) {
                              const nextTracks = draft.audioTracks.filter(
                                (t) => t.id !== asset.id && t.url !== asset.url
                              );
                              if (nextTracks.length !== draft.audioTracks.length) {
                                const nextCfg = { ...draft, audioTracks: nextTracks };
                                setDraft(nextCfg);
                                onSiteConfigUpdated(nextCfg);
                              }
                            }
                            if (canWriteToCloud()) {
                              void recordAdminTombstoneInCloud('media', asset.id);
                              void deleteCloudMediaByUrl(asset.url);
                            }
                            setSectionFeedback({
                              section: 'media',
                              kind: 'ok',
                              text: 'Archivo eliminado definitivamente.',
                            });
                          } catch (err) {
                            setSectionFeedback({
                              section: 'media',
                              kind: 'err',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo eliminar el archivo.',
                            });
                          } finally {
                            setDeletingMediaId(null);
                          }
                        }}
                        className="text-red-300 hover:underline disabled:opacity-50"
                      >
                        {deletingMediaId === asset.id ? 'Eliminando...' : 'Eliminar'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
