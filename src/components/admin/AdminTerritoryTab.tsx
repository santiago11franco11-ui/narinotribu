import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Mountain,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { tribuApi } from '../../utils/api';
import {
  DEFAULT_DONATION_TYPES,
  DEFAULT_TERRITORY_ECOSYSTEMS,
  DEFAULT_TERRITORY_PRINCIPLES,
  DEFAULT_TERRITORY_SECTION_TEXTS,
  MAX_DONATION_TYPES,
  MAX_TERRITORY_ACTION_LINES,
  MAX_TERRITORY_ECOSYSTEMS,
  MAX_TERRITORY_PARAGRAPHS,
  MAX_TERRITORY_PRINCIPLES,
  normalizeDonationTypes,
  resolveTerritoryContent,
  type ResolvedTerritoryContent,
} from '../../utils/tribuLogic';
import { SEED_SITE_CONFIG } from '../../data/seedData';
import type { SiteConfig, TerritoryContent } from '../../types/tribu';

interface AdminTerritoryTabProps {
  siteConfig: SiteConfig;
  readOnly?: boolean;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onPreviewTerritory?: () => void;
}

export function AdminTerritoryTab({
  siteConfig,
  readOnly = false,
  onSiteConfigUpdated,
  onPreviewTerritory,
}: AdminTerritoryTabProps) {
  const [draft, setDraft] = useState<ResolvedTerritoryContent>(() =>
    resolveTerritoryContent(siteConfig.territory)
  );
  const [newDonationType, setNewDonationType] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(resolveTerritoryContent(siteConfig.territory));
  }, [siteConfig.territory]);

  const buildPayload = (nextTerritory: ResolvedTerritoryContent): SiteConfig => ({
    ...siteConfig,
    territory: {
      eyebrow: nextTerritory.eyebrow,
      headline: nextTerritory.headline,
      intro: nextTerritory.intro,
      primaryCtaLabel: nextTerritory.primaryCtaLabel,
      secondaryCtaLabel: nextTerritory.secondaryCtaLabel,
      manifestoEyebrow: nextTerritory.manifestoEyebrow,
      manifestoTitle: nextTerritory.manifestoTitle,
      manifestoParagraphs: nextTerritory.manifestoParagraphs
        .map((p) => p.trim())
        .filter(Boolean),
      quote: nextTerritory.quote,
      actionLinesEyebrow: nextTerritory.actionLinesEyebrow,
      actionLinesTitle: nextTerritory.actionLinesTitle,
      actionLines: nextTerritory.actionLines.map((line, idx) => ({
        index: line.index.trim() || `${String(idx + 1).padStart(2, '0')}.`,
        title: line.title.trim(),
        summary: line.summary.trim(),
        points: line.points.map((pt) => pt.trim()).filter(Boolean),
      })),
      ecosystemsEyebrow: nextTerritory.ecosystemsEyebrow,
      ecosystemsTitle: nextTerritory.ecosystemsTitle,
      ecosystems: nextTerritory.ecosystems.map((eco) => ({
        title: eco.title.trim(),
        locations: eco.locations.trim(),
        description: eco.description.trim(),
      })),
      principlesEyebrow: nextTerritory.principlesEyebrow,
      principlesTitle: nextTerritory.principlesTitle,
      principles: nextTerritory.principles.map((p) => ({
        title: p.title.trim(),
        body: p.body.trim(),
      })),
      donationEyebrow: nextTerritory.donationEyebrow,
      donationTitle: nextTerritory.donationTitle,
      donationIntro: nextTerritory.donationIntro,
      donationFormTitle: nextTerritory.donationFormTitle,
      donationPaymentLabel: nextTerritory.donationPaymentLabel,
      donationPaymentText: nextTerritory.donationPaymentText,
      donationPaymentCopyValue: nextTerritory.donationPaymentCopyValue,
      donationTypes: normalizeDonationTypes(nextTerritory.donationTypes),
    },
  });

  const saveTerritory = async (
    nextTerritory: ResolvedTerritoryContent,
    message = 'Cambios de Nuestro Territorio publicados correctamente.'
  ) => {
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const payload = buildPayload(nextTerritory);
      const { siteConfig: updated } = await tribuApi.adminUpdateSiteConfig(payload);
      setDraft(resolveTerritoryContent(updated.territory));
      onSiteConfigUpdated(updated);
      setSavedMsg(message);
      setConfirmReset(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDonationType = () => {
    const trimmed = newDonationType.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    if (
      draft.donationTypes.some(
        (item) => item.toLocaleLowerCase('es-CO') === trimmed.toLocaleLowerCase('es-CO')
      )
    ) {
      setError('Ese tipo de donación ya existe.');
      return;
    }
    if (draft.donationTypes.length >= MAX_DONATION_TYPES) {
      setError(`Máximo ${MAX_DONATION_TYPES} tipos de donación permitidos.`);
      return;
    }
    const nextDraft: ResolvedTerritoryContent = {
      ...draft,
      donationTypes: normalizeDonationTypes([...draft.donationTypes, trimmed]),
    };
    setDraft(nextDraft);
    setNewDonationType('');
    void saveTerritory(nextDraft, `Tipo de donación "${trimmed}" agregado.`);
  };

  const handleRemoveDonationType = (opt: string) => {
    const nextList = draft.donationTypes.filter((item) => item !== opt);
    if (nextList.length === 0) {
      setError('Debe quedar al menos una opción de tipo de donación.');
      return;
    }
    const nextDraft: ResolvedTerritoryContent = {
      ...draft,
      donationTypes: nextList,
    };
    setDraft(nextDraft);
    void saveTerritory(nextDraft, `Tipo de donación "${opt}" eliminado.`);
  };

  const handleResetDefaults = () => {
    const baseSeed: TerritoryContent = {
      ...structuredClone(SEED_SITE_CONFIG.territory),
      ...DEFAULT_TERRITORY_SECTION_TEXTS,
      ecosystems: DEFAULT_TERRITORY_ECOSYSTEMS.map((e) => ({ ...e })),
      principles: DEFAULT_TERRITORY_PRINCIPLES.map((p) => ({ ...p })),
      donationTypes: [...DEFAULT_DONATION_TYPES],
    };
    const nextResolved = resolveTerritoryContent(baseSeed);
    setDraft(nextResolved);
    void saveTerritory(nextResolved, 'Textos base de Nuestro Territorio restablecidos.');
  };

  return (
    <div data-testid="admin-territory-tab" className="space-y-6">
      {/* Encabezado y barra de acciones */}
      <div className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#EAB344]">
              <Mountain className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-mono uppercase tracking-wide">
                Editor completo · Página pública /territorio
              </span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#F3EFE6]">
              Nuestro Territorio
            </h2>
            <p className="text-xs sm:text-sm text-[#9AA59F] max-w-2xl">
              Personaliza a tu gusto todos los títulos, párrafos, líneas de acción, ecosistemas,
              principios y textos del formulario de donación publicados en la página Nuestro
              Territorio.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onPreviewTerritory && (
              <button
                type="button"
                onClick={onPreviewTerritory}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
                Ver página publicada
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                data-testid="save-territory-top-btn"
                disabled={saving}
                onClick={() => void saveTerritory(draft)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-50 transition-colors"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                {saving ? 'Guardando...' : 'Guardar cambios de Nuestro Territorio'}
              </button>
            )}
          </div>
        </div>

        {/* Navegación rápida por bloques */}
        <nav
          aria-label="Secciones editables de Nuestro Territorio"
          className="flex flex-wrap gap-2 pt-3 border-t border-[#F3EFE6]/10 text-xs font-mono"
        >
          {[
            { href: '#adm-ter-hero', label: '1. Encabezado' },
            { href: '#adm-ter-manifesto', label: '2. Planteamiento y Cita' },
            { href: '#adm-ter-lines', label: `3. Líneas de acción (${draft.actionLines.length})` },
            { href: '#adm-ter-ecosystems', label: `4. Ecosistemas (${draft.ecosystems.length})` },
            { href: '#adm-ter-principles', label: `5. Principios (${draft.principles.length})` },
            { href: '#adm-ter-donations', label: '6. Donaciones y Pago' },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#EAB344] hover:border-[#D99B26]/40 transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {readOnly && (
          <div className="rounded-xl border border-[#F3EFE6]/15 bg-[#0B0E0D] px-4 py-3 text-xs text-[#9AA59F] flex items-center gap-2">
            <Eye className="w-4 h-4 text-[#EAB344] shrink-0" aria-hidden="true" />
            <span>
              Modo solo lectura: tu rol de <strong className="text-[#F3EFE6]">Editor</strong> puede
              consultar los textos de Nuestro Territorio, pero solo Principal y Sub-Principal pueden
              modificarlos.
            </span>
          </div>
        )}

        {savedMsg && (
          <div
            data-testid="territory-save-success"
            className="rounded-xl border border-[#3E9E6E]/40 bg-[#3E9E6E]/10 px-4 py-3 text-sm text-[#3E9E6E] flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{savedMsg}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* 1. Encabezado principal (Hero) */}
      <section
        id="adm-ter-hero"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4 scroll-mt-24"
      >
        <div>
          <p className="text-[11px] font-mono text-[#3E9E6E] uppercase">Sección 1</p>
          <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
            Encabezado principal y botones
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior (en verde)
            </label>
            <input
              id="ter-adm-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.eyebrow}
              onChange={(e) => setDraft({ ...draft, eyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-headline" className="block text-xs text-[#9AA59F] mb-1">
              Titular principal (H1)
            </label>
            <input
              id="ter-adm-headline"
              type="text"
              disabled={readOnly}
              value={draft.headline}
              onChange={(e) => setDraft({ ...draft, headline: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ter-adm-intro" className="block text-xs text-[#9AA59F] mb-1">
            Párrafo introductorio
          </label>
          <textarea
            id="ter-adm-intro"
            rows={3}
            disabled={readOnly}
            value={draft.intro}
            onChange={(e) => setDraft({ ...draft, intro: e.target.value })}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-cta1" className="block text-xs text-[#9AA59F] mb-1">
              Texto del botón principal (dorado)
            </label>
            <input
              id="ter-adm-cta1"
              type="text"
              disabled={readOnly}
              value={draft.primaryCtaLabel}
              onChange={(e) => setDraft({ ...draft, primaryCtaLabel: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-cta2" className="block text-xs text-[#9AA59F] mb-1">
              Texto del botón secundario
            </label>
            <input
              id="ter-adm-cta2"
              type="text"
              disabled={readOnly}
              value={draft.secondaryCtaLabel}
              onChange={(e) => setDraft({ ...draft, secondaryCtaLabel: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>
      </section>

      {/* 2. Planteamiento y Cita destacada */}
      <section
        id="adm-ter-manifesto"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-4 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono text-[#EAB344] uppercase">Sección 2</p>
            <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
              Planteamiento y cita destacada
            </h3>
          </div>
          {!readOnly && draft.manifestoParagraphs.length < MAX_TERRITORY_PARAGRAPHS && (
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  manifestoParagraphs: [...draft.manifestoParagraphs, ''],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] text-xs font-medium text-[#EAB344] hover:border-[#EAB344] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Agregar párrafo
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-man-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior
            </label>
            <input
              id="ter-adm-man-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.manifestoEyebrow}
              onChange={(e) => setDraft({ ...draft, manifestoEyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-man-title" className="block text-xs text-[#9AA59F] mb-1">
              Título del planteamiento
            </label>
            <input
              id="ter-adm-man-title"
              type="text"
              disabled={readOnly}
              value={draft.manifestoTitle}
              onChange={(e) => setDraft({ ...draft, manifestoTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-xs text-[#9AA59F]">
            Párrafos del planteamiento ({draft.manifestoParagraphs.length})
          </p>
          {draft.manifestoParagraphs.map((paragraph, idx) => (
            <div key={idx} className="flex items-start gap-2">
              <textarea
                aria-label={`Párrafo ${idx + 1} del planteamiento`}
                rows={3}
                disabled={readOnly}
                value={paragraph}
                placeholder={`Escribe el párrafo ${idx + 1}...`}
                onChange={(e) => {
                  const nextParagraphs = [...draft.manifestoParagraphs];
                  nextParagraphs[idx] = e.target.value;
                  setDraft({ ...draft, manifestoParagraphs: nextParagraphs });
                }}
                className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
              />
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Eliminar párrafo ${idx + 1}`}
                  onClick={() => {
                    const nextParagraphs = draft.manifestoParagraphs.filter((_, i) => i !== idx);
                    setDraft({ ...draft, manifestoParagraphs: nextParagraphs });
                  }}
                  className="p-2 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] text-[#9AA59F] hover:text-red-400 hover:border-red-400/40 transition-colors"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div>
          <label htmlFor="ter-adm-quote" className="block text-xs text-[#9AA59F] mb-1">
            Cita destacada (tarjeta lateral)
          </label>
          <textarea
            id="ter-adm-quote"
            rows={2}
            disabled={readOnly}
            value={draft.quote}
            onChange={(e) => setDraft({ ...draft, quote: e.target.value })}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
          />
        </div>
      </section>

      {/* 3. Líneas de acción territorial */}
      <section
        id="adm-ter-lines"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono text-[#EAB344] uppercase">Sección 3</p>
            <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
              Líneas de acción territorial
            </h3>
          </div>
          {!readOnly && draft.actionLines.length < MAX_TERRITORY_ACTION_LINES && (
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  actionLines: [
                    ...draft.actionLines,
                    {
                      index: `${String(draft.actionLines.length + 1).padStart(2, '0')}.`,
                      title: '',
                      summary: '',
                      points: [],
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] text-xs font-medium text-[#EAB344] hover:border-[#EAB344] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Agregar línea de acción
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-lines-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior
            </label>
            <input
              id="ter-adm-lines-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.actionLinesEyebrow}
              onChange={(e) => setDraft({ ...draft, actionLinesEyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-lines-title" className="block text-xs text-[#9AA59F] mb-1">
              Título de la sección
            </label>
            <input
              id="ter-adm-lines-title"
              type="text"
              disabled={readOnly}
              value={draft.actionLinesTitle}
              onChange={(e) => setDraft({ ...draft, actionLinesTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div className="space-y-4">
          {draft.actionLines.map((line, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-[#D99B26] font-semibold">
                  Línea #{idx + 1}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Eliminar línea de acción ${idx + 1}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        actionLines: draft.actionLines.filter((_, i) => i !== idx),
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs text-[#9AA59F] hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Eliminar
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor={`ter-line-idx-${idx}`}
                    className="block text-[11px] text-[#9AA59F] mb-1"
                  >
                    Número
                  </label>
                  <input
                    id={`ter-line-idx-${idx}`}
                    type="text"
                    disabled={readOnly}
                    value={line.index}
                    onChange={(e) => {
                      const next = [...draft.actionLines];
                      next[idx] = { ...next[idx], index: e.target.value };
                      setDraft({ ...draft, actionLines: next });
                    }}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-2 text-xs font-mono text-[#EAB344] disabled:opacity-70"
                  />
                </div>
                <div className="sm:col-span-10">
                  <label
                    htmlFor={`ter-line-title-${idx}`}
                    className="block text-[11px] text-[#9AA59F] mb-1"
                  >
                    Título de la línea
                  </label>
                  <input
                    id={`ter-line-title-${idx}`}
                    type="text"
                    disabled={readOnly}
                    value={line.title}
                    placeholder="Ej. Protección del agua y alta cuenca amazónica"
                    onChange={(e) => {
                      const next = [...draft.actionLines];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setDraft({ ...draft, actionLines: next });
                    }}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`ter-line-summary-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Resumen / descripción
                </label>
                <textarea
                  id={`ter-line-summary-${idx}`}
                  rows={2}
                  disabled={readOnly}
                  value={line.summary}
                  onChange={(e) => {
                    const next = [...draft.actionLines];
                    next[idx] = { ...next[idx], summary: e.target.value };
                    setDraft({ ...draft, actionLines: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs sm:text-sm text-[#F3EFE6] disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor={`ter-line-points-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Puntos clave (un punto por línea)
                </label>
                <textarea
                  id={`ter-line-points-${idx}`}
                  rows={3}
                  disabled={readOnly}
                  value={line.points.join('\n')}
                  placeholder={'Escribe un punto por cada línea...'}
                  onChange={(e) => {
                    const next = [...draft.actionLines];
                    next[idx] = {
                      ...next[idx],
                      points: e.target.value.split('\n'),
                    };
                    setDraft({ ...draft, actionLines: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6] disabled:opacity-70"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Geografía viva / Ecosistemas */}
      <section
        id="adm-ter-ecosystems"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono text-[#3E9E6E] uppercase">Sección 4</p>
            <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
              Geografía viva y ecosistemas
            </h3>
          </div>
          {!readOnly && draft.ecosystems.length < MAX_TERRITORY_ECOSYSTEMS && (
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  ecosystems: [
                    ...draft.ecosystems,
                    { title: '', locations: '', description: '' },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3E9E6E]/45 bg-[#0B0E0D] text-xs font-medium text-[#3E9E6E] hover:border-[#3E9E6E] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Agregar ecosistema
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-eco-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior
            </label>
            <input
              id="ter-adm-eco-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.ecosystemsEyebrow}
              onChange={(e) => setDraft({ ...draft, ecosystemsEyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-eco-title" className="block text-xs text-[#9AA59F] mb-1">
              Título de la sección
            </label>
            <input
              id="ter-adm-eco-title"
              type="text"
              disabled={readOnly}
              value={draft.ecosystemsTitle}
              onChange={(e) => setDraft({ ...draft, ecosystemsTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {draft.ecosystems.map((eco, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-[#3E9E6E] font-semibold">
                  Ecosistema #{idx + 1}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Eliminar ecosistema ${idx + 1}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        ecosystems: draft.ecosystems.filter((_, i) => i !== idx),
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs text-[#9AA59F] hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Eliminar
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor={`ter-eco-title-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Nombre del ecosistema
                </label>
                <input
                  id={`ter-eco-title-${idx}`}
                  type="text"
                  disabled={readOnly}
                  value={eco.title}
                  placeholder="Ej. Alta cuenca y complejos de páramo"
                  onChange={(e) => {
                    const next = [...draft.ecosystems];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setDraft({ ...draft, ecosystems: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor={`ter-eco-loc-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Lugares o subtítulo (en dorado)
                </label>
                <input
                  id={`ter-eco-loc-${idx}`}
                  type="text"
                  disabled={readOnly}
                  value={eco.locations}
                  placeholder="Ej. La Cocha · Patascoy · Volcán Galeras"
                  onChange={(e) => {
                    const next = [...draft.ecosystems];
                    next[idx] = { ...next[idx], locations: e.target.value };
                    setDraft({ ...draft, ecosystems: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs font-mono text-[#EAB344] disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor={`ter-eco-desc-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Descripción
                </label>
                <textarea
                  id={`ter-eco-desc-${idx}`}
                  rows={3}
                  disabled={readOnly}
                  value={eco.description}
                  onChange={(e) => {
                    const next = [...draft.ecosystems];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setDraft({ ...draft, ecosystems: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs sm:text-sm text-[#F3EFE6] disabled:opacity-70"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Principios / Criterios de operación */}
      <section
        id="adm-ter-principles"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-mono text-[#EAB344] uppercase">Sección 5</p>
            <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
              Principios y criterios de operación
            </h3>
          </div>
          {!readOnly && draft.principles.length < MAX_TERRITORY_PRINCIPLES && (
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  principles: [...draft.principles, { title: '', body: '' }],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D99B26]/40 bg-[#0B0E0D] text-xs font-medium text-[#EAB344] hover:border-[#EAB344] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Agregar principio
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-pri-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior
            </label>
            <input
              id="ter-adm-pri-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.principlesEyebrow}
              onChange={(e) => setDraft({ ...draft, principlesEyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-pri-title" className="block text-xs text-[#9AA59F] mb-1">
              Título de la sección
            </label>
            <input
              id="ter-adm-pri-title"
              type="text"
              disabled={readOnly}
              value={draft.principlesTitle}
              onChange={(e) => setDraft({ ...draft, principlesTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {draft.principles.map((p, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-[#EAB344] font-semibold">
                  Principio #{idx + 1}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Eliminar principio ${idx + 1}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        principles: draft.principles.filter((_, i) => i !== idx),
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs text-[#9AA59F] hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Eliminar
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor={`ter-pri-title-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Título
                </label>
                <input
                  id={`ter-pri-title-${idx}`}
                  type="text"
                  disabled={readOnly}
                  value={p.title}
                  onChange={(e) => {
                    const next = [...draft.principles];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setDraft({ ...draft, principles: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor={`ter-pri-body-${idx}`}
                  className="block text-[11px] text-[#9AA59F] mb-1"
                >
                  Descripción
                </label>
                <textarea
                  id={`ter-pri-body-${idx}`}
                  rows={3}
                  disabled={readOnly}
                  value={p.body}
                  onChange={(e) => {
                    const next = [...draft.principles];
                    next[idx] = { ...next[idx], body: e.target.value };
                    setDraft({ ...draft, principles: next });
                  }}
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs sm:text-sm text-[#F3EFE6] disabled:opacity-70"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Donaciones, Información de pago y Tipos de donación */}
      <section
        id="adm-ter-donations"
        className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 space-y-5 scroll-mt-24"
      >
        <div>
          <p className="text-[11px] font-mono text-[#3E9E6E] uppercase">Sección 6</p>
          <h3 className="font-display text-xl font-bold text-[#F3EFE6]">
            Donaciones, datos de pago y categorías
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ter-adm-don-eyebrow" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta superior
            </label>
            <input
              id="ter-adm-don-eyebrow"
              type="text"
              disabled={readOnly}
              value={draft.donationEyebrow}
              onChange={(e) => setDraft({ ...draft, donationEyebrow: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-don-title" className="block text-xs text-[#9AA59F] mb-1">
              Título de la sección de donaciones
            </label>
            <input
              id="ter-adm-don-title"
              type="text"
              disabled={readOnly}
              value={draft.donationTitle}
              onChange={(e) => setDraft({ ...draft, donationTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ter-adm-don-intro" className="block text-xs text-[#9AA59F] mb-1">
            Texto explicativo de donaciones
          </label>
          <textarea
            id="ter-adm-don-intro"
            rows={2}
            disabled={readOnly}
            value={draft.donationIntro}
            onChange={(e) => setDraft({ ...draft, donationIntro: e.target.value })}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ter-adm-don-formtitle" className="block text-xs text-[#9AA59F] mb-1">
              Título del formulario
            </label>
            <input
              id="ter-adm-don-formtitle"
              type="text"
              disabled={readOnly}
              value={draft.donationFormTitle}
              onChange={(e) => setDraft({ ...draft, donationFormTitle: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-don-paylabel" className="block text-xs text-[#9AA59F] mb-1">
              Etiqueta del bloque de pago
            </label>
            <input
              id="ter-adm-don-paylabel"
              type="text"
              disabled={readOnly}
              value={draft.donationPaymentLabel}
              onChange={(e) => setDraft({ ...draft, donationPaymentLabel: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
            />
          </div>
          <div>
            <label htmlFor="ter-adm-don-copyval" className="block text-xs text-[#9AA59F] mb-1">
              Número o llave para botón Copiar
            </label>
            <input
              id="ter-adm-don-copyval"
              type="text"
              disabled={readOnly}
              value={draft.donationPaymentCopyValue}
              placeholder="Ej. 3162270717"
              onChange={(e) => setDraft({ ...draft, donationPaymentCopyValue: e.target.value })}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm font-mono text-[#EAB344] disabled:opacity-70"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ter-adm-don-paytext" className="block text-xs text-[#9AA59F] mb-1">
            Texto principal de información de pago
          </label>
          <input
            id="ter-adm-don-paytext"
            type="text"
            disabled={readOnly}
            value={draft.donationPaymentText}
            onChange={(e) => setDraft({ ...draft, donationPaymentText: e.target.value })}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] disabled:opacity-70"
          />
        </div>

        {/* Gestor de tipos de donación */}
        <div
          data-testid="admin-donation-types-section"
          className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-4 space-y-3"
        >
          <div>
            <h4 className="text-sm font-semibold text-[#F3EFE6]">
              Tipos de donación ({draft.donationTypes.length})
            </h4>
            <p className="text-xs text-[#9AA59F] mt-0.5">
              Opciones que aparecen en la lista y en el desplegable “Tipo de donación” del
              formulario.
            </p>
          </div>

          <div data-testid="admin-donation-types-list" className="flex flex-wrap gap-2">
            {draft.donationTypes.map((opt) => (
              <span
                key={opt}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D99B26]/35 bg-[#121715] px-3 py-1.5 text-xs text-[#F3EFE6]"
              >
                <span>{opt}</span>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={saving || draft.donationTypes.length <= 1}
                    aria-label={`Quitar tipo de donación ${opt}`}
                    onClick={() => handleRemoveDonationType(opt)}
                    className="text-[#9AA59F] hover:text-red-400 disabled:opacity-35 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>

          {!readOnly && (
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                id="ter-adm-new-donation-type"
                type="text"
                maxLength={80}
                value={newDonationType}
                onChange={(e) => setNewDonationType(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddDonationType();
                  }
                }}
                placeholder="Ej. Fondo de reforestación · Campaña 2026"
                aria-label="Nuevo tipo de donación"
                className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
              />
              <button
                type="button"
                disabled={saving || !newDonationType.trim()}
                onClick={handleAddDonationType}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-50 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar tipo
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Barra inferior de guardado y restablecimiento */}
      {!readOnly && (
        <div className="rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {!confirmReset ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#F3EFE6]/35 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Restablecer textos base
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#EAB344]">
                  ¿Restablecer todos los textos originales de Nuestro Territorio?
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleResetDefaults}
                  className="px-3 py-1.5 rounded-lg bg-red-500/85 text-white text-xs font-semibold hover:bg-red-500"
                >
                  Sí, restablecer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#9AA59F] hover:text-[#F3EFE6]"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="save-territory-bottom-btn"
            disabled={saving}
            onClick={() => void saveTerritory(draft)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs sm:text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-50 transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            {saving ? 'Guardando...' : 'Guardar cambios de Nuestro Territorio'}
          </button>
        </div>
      )}
    </div>
  );
}
