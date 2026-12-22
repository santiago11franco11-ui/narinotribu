import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, RotateCcw, Save, ShoppingBag } from 'lucide-react';
import { tribuApi } from '../../utils/api';
import {
  DEFAULT_STORE_HEADER,
  resolveStoreHeaderContent,
} from '../../utils/tribuLogic';
import type { SiteConfig } from '../../types/tribu';

interface AdminStoreHeaderCardProps {
  siteConfig: SiteConfig;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onPreviewStore?: () => void;
}

export function AdminStoreHeaderCard({
  siteConfig,
  onSiteConfigUpdated,
  onPreviewStore,
}: AdminStoreHeaderCardProps) {
  const initial = resolveStoreHeaderContent(siteConfig.about);
  const [eyebrow, setEyebrow] = useState(initial.eyebrow);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const resolved = resolveStoreHeaderContent(siteConfig.about);
    setEyebrow(resolved.eyebrow);
    setTitle(resolved.title);
    setDescription(resolved.description);
  }, [
    siteConfig.about.storeEyebrow,
    siteConfig.about.storeTitle,
    siteConfig.about.storeDescription,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const { siteConfig: updated } = await tribuApi.adminUpdateStoreHeader({
        storeEyebrow: eyebrow,
        storeTitle: title,
        storeDescription: description,
      });
      onSiteConfigUpdated(updated);
      setSavedMsg('Texto principal de la Tienda guardado y publicado.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el texto principal de la Tienda.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const { siteConfig: updated } = await tribuApi.adminUpdateStoreHeader({
        storeEyebrow: DEFAULT_STORE_HEADER.eyebrow,
        storeTitle: DEFAULT_STORE_HEADER.title,
        storeDescription: DEFAULT_STORE_HEADER.description,
      });
      onSiteConfigUpdated(updated);
      setSavedMsg('Texto base de la Tienda restablecido.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo restablecer el texto principal de la Tienda.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      data-testid="admin-store-header-card"
      className="rounded-2xl border border-[#D99B26]/25 bg-[#121715] p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-mono text-[#EAB344] flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Encabezado público de /tienda
          </p>
          <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
            Texto principal de la Tienda
          </h2>
          <p className="text-xs text-[#9AA59F] leading-relaxed">
            Personaliza el título y la bajada que aparecen en la parte superior de la página de la
            Tienda.
          </p>
        </div>

        {onPreviewStore && (
          <button
            type="button"
            onClick={onPreviewStore}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors self-start shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
            Ver Tienda
          </button>
        )}
      </div>

      {savedMsg && (
        <div
          data-testid="store-header-saved-msg"
          className="rounded-xl border border-[#3E9E6E]/40 bg-[#181F1C] px-4 py-3 flex items-center gap-2 text-xs text-[#F3EFE6]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
          <span>{savedMsg}</span>
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="store-header-eyebrow"
            className="block text-xs font-medium text-[#F3EFE6] mb-1"
          >
            Etiqueta superior
          </label>
          <input
            id="store-header-eyebrow"
            type="text"
            maxLength={80}
            value={eyebrow}
            onChange={(e) => setEyebrow(e.target.value)}
            placeholder={DEFAULT_STORE_HEADER.eyebrow}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
          />
          <p className="text-[11px] font-mono text-[#9AA59F] mt-1">
            Se muestra junto al conteo de piezas disponibles.
          </p>
        </div>

        <div>
          <label
            htmlFor="store-header-title"
            className="block text-xs font-medium text-[#F3EFE6] mb-1"
          >
            Título principal de la Tienda
          </label>
          <input
            id="store-header-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={DEFAULT_STORE_HEADER.title}
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6]"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="store-header-description"
          className="block text-xs font-medium text-[#F3EFE6] mb-1"
        >
          Texto principal / descripción
        </label>
        <textarea
          id="store-header-description"
          rows={3}
          maxLength={800}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={DEFAULT_STORE_HEADER.description}
          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-sm text-[#F3EFE6] leading-relaxed"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          {saving ? 'Guardando...' : 'Guardar texto de la Tienda'}
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleReset()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#F3EFE6]/30 transition-colors disabled:opacity-60"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Restablecer texto base
        </button>
      </div>
    </form>
  );
}
