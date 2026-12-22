import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Clock, Plus, Trash2 } from 'lucide-react';
import {
  MAX_EXPEDITION_INCLUDES,
  MAX_EXPEDITION_ITINERARY_STEPS,
} from '../../utils/tribuLogic';

export interface ItineraryStepDraft {
  time: string;
  activity: string;
}

interface ExpeditionIncludesItineraryEditorProps {
  includes: string[];
  onChangeIncludes: (next: string[]) => void;
  itinerary: ItineraryStepDraft[];
  onChangeItinerary: (next: ItineraryStepDraft[]) => void;
}

export function ExpeditionIncludesItineraryEditor({
  includes,
  onChangeIncludes,
  itinerary,
  onChangeItinerary,
}: ExpeditionIncludesItineraryEditorProps) {
  const [newIncludeText, setNewIncludeText] = useState('');
  const [newStepTime, setNewStepTime] = useState('');
  const [newStepActivity, setNewStepActivity] = useState('');

  const handleAddInclude = () => {
    const cleaned = newIncludeText.trim().slice(0, 220);
    if (!cleaned || includes.length >= MAX_EXPEDITION_INCLUDES) return;
    onChangeIncludes([...includes, cleaned]);
    setNewIncludeText('');
  };

  const handleUpdateInclude = (index: number, value: string) => {
    onChangeIncludes(includes.map((item, idx) => (idx === index ? value.slice(0, 220) : item)));
  };

  const handleMoveInclude = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= includes.length) return;
    const copy = [...includes];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChangeIncludes(copy);
  };

  const handleRemoveInclude = (index: number) => {
    onChangeIncludes(includes.filter((_, idx) => idx !== index));
  };

  const handleAddItineraryStep = () => {
    const time = newStepTime.trim().slice(0, 40);
    const activity = newStepActivity.trim().slice(0, 280);
    if ((!time && !activity) || itinerary.length >= MAX_EXPEDITION_ITINERARY_STEPS) return;
    onChangeItinerary([
      ...itinerary,
      { time: time || '06:00', activity: activity || 'Nueva actividad' },
    ]);
    setNewStepTime('');
    setNewStepActivity('');
  };

  const handleQuickAppendBlankStep = () => {
    if (itinerary.length >= MAX_EXPEDITION_ITINERARY_STEPS) return;
    onChangeItinerary([...itinerary, { time: '', activity: '' }]);
  };

  const handleUpdateStep = (index: number, field: 'time' | 'activity', value: string) => {
    const cap = field === 'time' ? 40 : 280;
    onChangeItinerary(
      itinerary.map((step, idx) =>
        idx === index ? { ...step, [field]: value.slice(0, cap) } : step
      )
    );
  };

  const handleMoveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= itinerary.length) return;
    const copy = [...itinerary];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChangeItinerary(copy);
  };

  const handleRemoveStep = (index: number) => {
    onChangeItinerary(itinerary.filter((_, idx) => idx !== index));
  };

  return (
    <div
      data-testid="admin-exp-includes-itinerary-editor"
      className="space-y-5 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D]/70 p-4"
    >
      {/* Qué incluye */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="font-display text-sm font-bold text-[#F3EFE6] flex items-center gap-2">
              <Check className="w-4 h-4 text-[#3E9E6E]" aria-hidden="true" />
              Qué incluye ({includes.length})
            </h4>
            <p className="text-[11px] text-[#9AA59F]">
              Edita, agrega, reordena o elimina los beneficios incluidos en este evento.
            </p>
          </div>
          <button
            type="button"
            data-testid="admin-exp-include-blank-btn"
            disabled={includes.length >= MAX_EXPEDITION_INCLUDES}
            onClick={() => onChangeIncludes([...includes, ''])}
            className="inline-flex items-center gap-1 rounded-lg border border-[#3E9E6E]/45 bg-[#3E9E6E]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#5BBF8A] hover:bg-[#3E9E6E]/25 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Nueva línea
          </button>
        </div>

        {includes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#F3EFE6]/15 px-3 py-2.5 text-xs text-[#9AA59F]">
            Sin ítems en "Qué incluye". Agrega uno abajo para mostrarlo en el evento.
          </p>
        ) : (
          <ul className="space-y-2">
            {includes.map((item, idx) => (
              <li key={`inc-${idx}`} className="flex items-center gap-2">
                <Check className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
                <input
                  type="text"
                  data-testid={`admin-exp-include-item-${idx}`}
                  value={item}
                  onChange={(e) => handleUpdateInclude(idx, e.target.value)}
                  placeholder="Ej. Transporte ida y regreso desde Pasto en vehículo 4x4"
                  aria-label={`Ítem incluido ${idx + 1}`}
                  className="flex-1 min-w-0 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-1.5 text-xs text-[#F3EFE6] focus:border-[#3E9E6E] focus:outline-none"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveInclude(idx, -1)}
                    aria-label={`Subir ítem incluido ${idx + 1}`}
                    className="p-1.5 rounded-md border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-35"
                  >
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === includes.length - 1}
                    onClick={() => handleMoveInclude(idx, 1)}
                    aria-label={`Bajar ítem incluido ${idx + 1}`}
                    className="p-1.5 rounded-md border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-35"
                  >
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid={`admin-exp-include-remove-${idx}`}
                    onClick={() => handleRemoveInclude(idx)}
                    aria-label={`Eliminar ítem incluido ${idx + 1}`}
                    className="p-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            data-testid="admin-exp-include-new-input"
            value={newIncludeText}
            onChange={(e) => setNewIncludeText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddInclude();
              }
            }}
            placeholder="Agregar otro beneficio (ej. Póliza de viaje y refrigerio andino)..."
            aria-label="Nuevo ítem para Qué incluye"
            className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] focus:border-[#3E9E6E] focus:outline-none"
          />
          <button
            type="button"
            data-testid="admin-exp-include-add-btn"
            disabled={!newIncludeText.trim() || includes.length >= MAX_EXPEDITION_INCLUDES}
            onClick={handleAddInclude}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#3E9E6E]/55 bg-[#3E9E6E]/15 px-3 py-2 text-xs font-semibold text-[#5BBF8A] hover:bg-[#3E9E6E] hover:text-[#0B0E0D] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Agregar a "Qué incluye"
          </button>
        </div>
      </div>

      {/* Itinerario estimado */}
      <div className="space-y-3 pt-4 border-t border-[#F3EFE6]/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="font-display text-sm font-bold text-[#F3EFE6] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />
              Itinerario estimado ({itinerary.length})
            </h4>
            <p className="text-[11px] text-[#9AA59F]">
              Edita las horas o etapas (ej. 05:30 o Día 1 · 06:00) y las actividades de cada parada.
            </p>
          </div>
          <button
            type="button"
            data-testid="admin-exp-itinerary-blank-btn"
            disabled={itinerary.length >= MAX_EXPEDITION_ITINERARY_STEPS}
            onClick={handleQuickAppendBlankStep}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Nuevo paso
          </button>
        </div>

        {itinerary.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#F3EFE6]/15 px-3 py-2.5 text-xs text-[#9AA59F]">
            Sin pasos en el itinerario estimado. Agrega horarios y actividades abajo.
          </p>
        ) : (
          <ol className="space-y-2">
            {itinerary.map((step, idx) => (
              <li
                key={`itin-${idx}`}
                className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-[#F3EFE6]/10 bg-[#121715] p-2"
              >
                <input
                  type="text"
                  data-testid={`admin-exp-itinerary-time-${idx}`}
                  value={step.time}
                  onChange={(e) => handleUpdateStep(idx, 'time', e.target.value)}
                  placeholder="05:30"
                  aria-label={`Hora o etapa paso ${idx + 1}`}
                  className="sm:w-32 shrink-0 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-2.5 py-1.5 text-xs font-mono text-[#EAB344] focus:border-[#D99B26] focus:outline-none"
                />
                <input
                  type="text"
                  data-testid={`admin-exp-itinerary-activity-${idx}`}
                  value={step.activity}
                  onChange={(e) => handleUpdateStep(idx, 'activity', e.target.value)}
                  placeholder="Ej. Salida desde Pasto hacia la vertiente sur del Galeras"
                  aria-label={`Actividad paso ${idx + 1}`}
                  className="flex-1 min-w-0 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-1.5 text-xs text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
                />
                <div className="flex items-center justify-end gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveStep(idx, -1)}
                    aria-label={`Subir paso ${idx + 1}`}
                    className="p-1.5 rounded-md border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-35"
                  >
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === itinerary.length - 1}
                    onClick={() => handleMoveStep(idx, 1)}
                    aria-label={`Bajar paso ${idx + 1}`}
                    className="p-1.5 rounded-md border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-35"
                  >
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid={`admin-exp-itinerary-remove-${idx}`}
                    onClick={() => handleRemoveStep(idx)}
                    aria-label={`Eliminar paso ${idx + 1}`}
                    className="p-1.5 rounded-md border border-red-500/30 text-red-300 hover:bg-red-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            data-testid="admin-exp-itinerary-new-time"
            value={newStepTime}
            onChange={(e) => setNewStepTime(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddItineraryStep();
              }
            }}
            placeholder="Hora (ej. 16:30)"
            aria-label="Nueva hora del itinerario"
            className="sm:col-span-3 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#EAB344] focus:border-[#D99B26] focus:outline-none"
          />
          <input
            type="text"
            data-testid="admin-exp-itinerary-new-activity"
            value={newStepActivity}
            onChange={(e) => setNewStepActivity(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddItineraryStep();
              }
            }}
            placeholder="Actividad (ej. Retorno a Pasto y cierre del recorrido)..."
            aria-label="Nueva actividad del itinerario"
            className="sm:col-span-6 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs text-[#F3EFE6] focus:border-[#D99B26] focus:outline-none"
          />
          <button
            type="button"
            data-testid="admin-exp-itinerary-add-btn"
            disabled={
              (!newStepTime.trim() && !newStepActivity.trim()) ||
              itinerary.length >= MAX_EXPEDITION_ITINERARY_STEPS
            }
            onClick={handleAddItineraryStep}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D99B26]/60 bg-[#D99B26]/15 px-3 py-2 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Agregar al itinerario
          </button>
        </div>
      </div>
    </div>
  );
}
