import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  CalendarRange,
  Compass,
  Globe,
  Lock,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { useModalDismiss } from '../hooks/useModalDismiss';
import { useMobileCardMotion } from '../hooks/useMobileCardMotion';
import { PrivateGuideBookingModal } from '../components/PrivateGuideBookingModal';
import { SafeImage } from '../components/SafeImage';
import { WhatsAppText } from '../components/WhatsAppText';
import {
  filterGuides,
  formatDepartureDisplayDate,
  getAvailableGuideSpecialties,
  getGuideSpecialties,
  getPublicSalesExpeditions,
  hasAssignedStaffRole,
} from '../utils/tribuLogic';
import type {
  Expedition,
  Guide,
  GuideSpecialty,
  MemberUser,
  Reservation,
  RoutePath,
  SiteConfig,
} from '../types/tribu';

interface GuiasPageProps {
  guides: Guide[];
  expeditions: Expedition[];
  specialtyCatalog?: string[];
  currentUser?: MemberUser | null;
  adminWhatsapp?: string;
  siteConfig?: Partial<SiteConfig> | null;
  suppressDismiss?: boolean;
  onSelectExpedition: (exp: Expedition) => void;
  onNavigate?: (path: RoutePath) => void;
  onOpenConsentModal?: () => void;
  onPrivateBookingCreated?: (reservation: Reservation) => void;
}

export function GuiasPage({
  guides,
  expeditions,
  specialtyCatalog,
  currentUser = null,
  adminWhatsapp,
  siteConfig,
  suppressDismiss = false,
  onSelectExpedition,
  onNavigate,
  onOpenConsentModal,
  onPrivateBookingCreated,
}: GuiasPageProps) {
  const [specialty, setSpecialty] = useState<GuideSpecialty>('Todos');
  const [query, setQuery] = useState('');
  const [selectedGuide, setSelectedGuide] = useState<Guide | null>(null);
  const [hiringGuide, setHiringGuide] = useState<Guide | null>(null);

  useModalDismiss(Boolean(selectedGuide) && !hiringGuide && !suppressDismiss, () =>
    setSelectedGuide(null)
  );

  const specialtyOptions = ['Todos', ...getAvailableGuideSpecialties(guides, specialtyCatalog)];
  const activeSpecialty = specialtyOptions.includes(specialty) ? specialty : 'Todos';

  const filtered = filterGuides(guides, { specialty: activeSpecialty, query });
  useMobileCardMotion(`${filtered.length}-${activeSpecialty}-${query}`);

  const isStaff = hasAssignedStaffRole(currentUser);
  const guideExpeditions = selectedGuide
    ? getPublicSalesExpeditions(expeditions, undefined, {
        includeClosedForStaff: isStaff,
      }).filter((e) => selectedGuide.expeditionSlugs.includes(e.slug))
    : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="space-y-3">
        <p className="text-xs font-mono text-[#EAB344]">Guardianes del territorio</p>
        <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#F3EFE6]">
          Líder de Expedición
        </h1>
        <p className="text-sm sm:text-base text-[#9AA59F] max-w-2xl">
          Personas nacidas y formadas en los municipios de Nariño que lideran cada expedición con conocimiento técnico, memoria oral y compromiso ambiental.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center pb-6 border-b border-[#F3EFE6]/10">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Especialidad de líderes de expedición">
          {specialtyOptions.map((spec) => {
            const active = activeSpecialty === spec;
            return (
              <button
                key={spec}
                type="button"
                onClick={() => setSpecialty(spec)}
                aria-pressed={active}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                    : 'bg-[#121715] border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6]'
                }`}
              >
                {spec}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-4 h-4 text-[#9AA59F] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar líder de expedición o municipio..."
            aria-label="Buscar líderes de expedición locales"
            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] pl-10 pr-4 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#9AA59F]/70"
          />
        </div>
      </div>

      {/* Guides Grid — Vertical Poster Cards matching ExpeditionPosterCard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
        {filtered.map((guide) => {
          const specs = getGuideSpecialties(guide);
          return (
            <article
              key={guide.id}
              role="button"
              tabIndex={0}
              data-testid={`guide-card-${guide.id}`}
              aria-label={`Ver perfil y rutas de ${guide.name}`}
              onClick={() => setSelectedGuide(guide)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedGuide(guide);
                }
              }}
              className="tilt-card tribu-reveal flyer-3d group relative w-full aspect-[4/5] rounded-2xl overflow-hidden border border-[#D99B26]/45 bg-[#121715] text-left shadow-[0_18px_44px_rgba(0,0,0,0.58)] hover:border-[#EAB344]/80 hover:shadow-[0_24px_60px_rgba(0,0,0,0.72),0_0_24px_rgba(217,155,38,0.16)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB344]"
            >
              {guide.photoUrl ? (
                <SafeImage
                  src={guide.photoUrl}
                  alt={guide.name}
                  className="absolute inset-0 w-full h-full object-cover object-top pointer-events-none transition-transform duration-500 group-hover:scale-105"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-br from-[#1D2D26] via-[#121A16] to-[#0B0E0D] flex items-center justify-center pb-20"
                >
                  <div className="w-28 h-28 rounded-full border border-[#D99B26]/35 bg-[#D99B26]/10 flex items-center justify-center font-display text-4xl font-bold tracking-wider text-[#EAB344]/90 shadow-[0_0_48px_rgba(217,155,38,0.14)]">
                    {guide.initials}
                  </div>
                </div>
              )}

              <span
                className="flyer-glare absolute inset-0 pointer-events-none"
                aria-hidden="true"
              />
              <span
                className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-[#0B0E0D]/45 via-[#0B0E0D]/15 to-transparent pointer-events-none"
                aria-hidden="true"
              />
              <span
                className="absolute inset-x-0 bottom-0 h-[44%] bg-gradient-to-t from-[#0B0E0D]/80 via-[#0B0E0D]/32 to-transparent pointer-events-none"
                aria-hidden="true"
              />

              <div className="relative z-10 h-full flex flex-col justify-between p-4">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#F3EFE6]/95 drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]">
                  <span className="truncate text-[#6EE2A7]">{specs.join(' · ')}</span>
                  <span className="tabular-nums shrink-0 text-[#F3EFE6]">
                    {guide.yearsExperience} años
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="space-y-0.5">
                    <p className="inline-flex items-center gap-1 text-xs text-[#EAB344] font-medium truncate max-w-full drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{guide.territory}</span>
                    </p>
                    <h2 className="font-display font-bold text-lg sm:text-xl leading-tight text-[#F3EFE6] line-clamp-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                      {guide.name}
                    </h2>
                    <p className="text-xs text-[#E5ECE8] truncate drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">{guide.role}</p>
                  </div>

                  <div className="pt-2.5 border-t border-[#F3EFE6]/15 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedGuide(guide);
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#181F1C]/90 border border-[#F3EFE6]/20 text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors whitespace-nowrap"
                    >
                      Ver perfil
                    </button>

                    <button
                      type="button"
                      data-testid={`hire-guide-${guide.id}`}
                      aria-label={`Contratar a ${guide.name} para ruta privada`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHiringGuide(guide);
                      }}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
                    >
                      {currentUser ? 'Contratar' : 'Ver rutas'}
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Guide Profile Modal */}
      {selectedGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedGuide(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] shadow-2xl">
            <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3 bg-[#0E1311] border-b border-[#F3EFE6]/10">
              <button
                type="button"
                onClick={() => setSelectedGuide(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-1.5 text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Volver</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedGuide(null)}
                aria-label="Cerrar perfil del líder de expedición"
                className="w-9 h-9 rounded-full bg-[#181F1C] border border-[#F3EFE6]/20 flex items-center justify-center text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-4">
                <div className="w-16 h-20 rounded-xl overflow-hidden bg-[#181F1C] border border-[#D99B26]/40 flex items-center justify-center font-display text-lg font-bold text-[#EAB344] shrink-0">
                  {selectedGuide.photoUrl ? (
                    <SafeImage
                      src={selectedGuide.photoUrl}
                      alt={selectedGuide.name}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    selectedGuide.initials
                  )}
                </div>
                <div className="min-w-0">
                  <h2 id="guide-modal-title" className="font-display text-2xl font-bold text-[#F3EFE6]">
                    {selectedGuide.name}
                  </h2>
                  <p className="text-sm text-[#9AA59F]">{selectedGuide.role}</p>
                  <p className="text-xs text-[#3E9E6E] font-medium mt-1">
                    {getGuideSpecialties(selectedGuide).join(' · ')}
                  </p>
                </div>
              </div>

            <WhatsAppText
              text={selectedGuide.bio}
              className="text-sm text-[#F3EFE6]/90 leading-relaxed"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border-y border-[#F3EFE6]/10 py-4">
              <div className="space-y-1.5">
                <p className="text-[#9AA59F] flex items-center gap-1.5 font-medium">
                  <Award className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" /> Certificaciones
                </p>
                <ul className="space-y-1 text-[#F3EFE6]">
                  {selectedGuide.certifications.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5">
                <p className="text-[#9AA59F] flex items-center gap-1.5 font-medium">
                  <Globe className="w-3.5 h-3.5 text-[#D99B26]" aria-hidden="true" /> Idiomas y territorio
                </p>
                <p className="text-[#F3EFE6]">{selectedGuide.languages.join(' · ')}</p>
                <p className="text-[#9AA59F]">{selectedGuide.territory}</p>
              </div>
            </div>

            {/* Private Route CTA — rates are shown inside activity selection only when logged in */}
            <div className="rounded-xl border border-[#D99B26]/30 bg-[#0B0E0D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <h3 className="font-display text-sm font-bold text-[#F3EFE6] flex items-center gap-2">
                    <CalendarRange className="w-4 h-4 text-[#D99B26]" aria-hidden="true" />
                    Rutas privadas con {selectedGuide.name}
                  </h3>
                  <p className="text-xs text-[#9AA59F] leading-relaxed">
                    {currentUser
                      ? 'Los valores por día se muestran dentro de la selección de actividad (Volcán, Páramo, Nevado o Cascadas).'
                      : 'Inicia sesión para consultar las tarifas por actividad y contratar una ruta privada.'}
                  </p>
                </div>

                {currentUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedGuide;
                      setSelectedGuide(null);
                      setHiringGuide(target);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors whitespace-nowrap"
                  >
                    Seleccionar actividad
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="guide-modal-login-cta"
                    onClick={() => {
                      setSelectedGuide(null);
                      onNavigate?.('/acceso');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    Inicia sesión
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#9AA59F]">
                Viáticos y gastos adicionales del líder de expedición corren por cuenta del contratante.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="font-display text-base font-bold text-[#F3EFE6] flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#D99B26]" aria-hidden="true" />
                Expediciones que lidera
              </h3>
              {guideExpeditions.length === 0 ? (
                <p className="text-xs text-[#9AA59F]">Sin rutas programadas esta semana.</p>
              ) : (
                <div className="space-y-2">
                  {guideExpeditions.map((exp) => (
                    <div
                      key={exp.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F3EFE6] truncate">{exp.title}</p>
                        <p className="text-xs text-[#9AA59F] font-mono">
                          {formatDepartureDisplayDate(exp.dateISO, exp.dateLabel).fullText} · {exp.availableSpots} cupos
                        </p>
                      </div>
                      <button
                        type="button"
                        data-cursor-fx="heart"
                        onClick={() => {
                          setSelectedGuide(null);
                          onSelectExpedition(exp);
                        }}
                        className="px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] whitespace-nowrap"
                      >
                        Ver ruta
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      <PrivateGuideBookingModal
        guide={hiringGuide}
        allGuides={guides}
        currentUser={currentUser}
        adminWhatsapp={adminWhatsapp}
        siteConfig={siteConfig}
        suppressDismiss={suppressDismiss}
        onClose={() => setHiringGuide(null)}
        onNavigate={onNavigate}
        onOpenConsentModal={onOpenConsentModal}
        onBookingCreated={onPrivateBookingCreated}
      />
    </div>
  );
}
