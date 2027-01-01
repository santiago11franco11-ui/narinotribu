import { useState } from 'react';
import { Search } from 'lucide-react';
import { ExpeditionPosterCard } from '../components/ExpeditionPosterCard';
import { useMobileCardMotion } from '../hooks/useMobileCardMotion';
import {
  filterExpeditions,
  getPublicSalesExpeditions,
  hasAssignedStaffRole,
} from '../utils/tribuLogic';
import type { DifficultyLevel, EcosystemType, Expedition, MemberUser } from '../types/tribu';

interface ExpedicionesPageProps {
  expeditions: Expedition[];
  user?: MemberUser | null;
  applyPreFirstTripMarkup?: boolean;
  onSelectExpedition: (exp: Expedition) => void;
}

const ECOSYSTEMS: EcosystemType[] = ['Todos', 'Páramo', 'Laguna', 'Volcán', 'Bosque de Niebla', 'Cañón'];
const DIFFICULTIES: DifficultyLevel[] = ['Todas', 'Baja', 'Media', 'Alta'];

export function ExpedicionesPage({
  expeditions,
  user = null,
  applyPreFirstTripMarkup = false,
  onSelectExpedition,
}: ExpedicionesPageProps) {
  const [ecosystem, setEcosystem] = useState<EcosystemType>('Todos');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Todas');
  const [query, setQuery] = useState('');

  const isStaff = hasAssignedStaffRole(user);
  const publicExpeditions = getPublicSalesExpeditions(expeditions, undefined, {
    includeClosedForStaff: isStaff,
  });
  const filtered = filterExpeditions(publicExpeditions, { ecosystem, difficulty, query });
  const motionKey = `${filtered.map((e) => `${e.id}:${e.dateISO}`).join('|')}-${ecosystem}-${difficulty}-${query}`;
  useMobileCardMotion(motionKey);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-12">
      <div className="space-y-3">
        <p className="text-xs font-mono text-[#EAB344]">Cartelera territorial</p>
        <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#F3EFE6]">
          Próximas Expediciones
        </h1>
        <p className="text-sm sm:text-base text-[#9AA59F] max-w-2xl">
          Reserva tu cupo en grupos pequeños acompañados por líderes de expedición locales de Nariño. Cada reserva genera un pase digital QR verificado al instante.
        </p>
      </div>

      {/* Filters Bar */}
      <div className="space-y-4 pb-6 border-b border-[#F3EFE6]/10">
        <div className="flex flex-col md:flex-row gap-4 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#9AA59F] absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por volcán, laguna, municipio o líder de expedición..."
              aria-label="Buscar expediciones"
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] pl-10 pr-4 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/70"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="diff-select" className="text-xs text-[#9AA59F] whitespace-nowrap">
              Dificultad:
            </label>
            <select
              id="diff-select"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className="rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2.5 text-sm text-[#F3EFE6]"
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por ecosistema">
          {ECOSYSTEMS.map((eco) => {
            const active = ecosystem === eco;
            return (
              <button
                key={eco}
                type="button"
                onClick={() => setEcosystem(eco)}
                aria-pressed={active}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                    : 'bg-[#121715] border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6]'
                }`}
              >
                {eco}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-12 text-center space-y-3">
          <p className="text-base font-semibold text-[#F3EFE6]">
            No encontramos expediciones con esos filtros
          </p>
          <p className="text-sm text-[#9AA59F]">
            Prueba limpiando la búsqueda o seleccionando otro ecosistema de Nariño.
          </p>
          <button
            type="button"
            onClick={() => {
              setEcosystem('Todos');
              setDifficulty('Todas');
              setQuery('');
            }}
            className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344]"
          >
            Restablecer filtros
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filtered.map((exp) => (
            <ExpeditionPosterCard
              key={exp.id}
              expedition={exp}
              applyPreFirstTripMarkup={applyPreFirstTripMarkup}
              showPrices={Boolean(user)}
              isStaff={isStaff}
              onSelect={onSelectExpedition}
              testId="expedition-card"
              priceTestId={`exp-card-price-${exp.id}`}
              promoTestId={`exp-card-promo-${exp.id}`}
              compact
              headingTag="h2"
            />
          ))}
        </div>
      )}
    </div>
  );
}
