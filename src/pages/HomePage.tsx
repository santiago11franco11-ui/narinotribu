import { ArrowRight, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { AboutSection } from '../components/AboutSection';
import { BrandWordmark } from '../components/BrandWordmark';
import { TiltFlyer } from '../components/TiltFlyer';
import { ExpeditionPosterCard } from '../components/ExpeditionPosterCard';
import { SafeImage } from '../components/SafeImage';
import { useMobileCardMotion } from '../hooks/useMobileCardMotion';
import { getPublicSalesExpeditions, hasAssignedStaffRole } from '../utils/tribuLogic';
import type {
  CommunityPost,
  Expedition,
  MemberUser,
  RoutePath,
  SiteConfig,
  UserReview,
} from '../types/tribu';

interface HomePageProps {
  expeditions: Expedition[];
  posts: CommunityPost[];
  siteConfig: SiteConfig;
  reviews: UserReview[];
  user: MemberUser | null;
  applyPreFirstTripMarkup?: boolean;
  soundPlaying: boolean;
  currentTrackIndex: number;
  onToggleSound: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSelectExpedition: (exp: Expedition) => void;
  onSelectPost: (post: CommunityPost) => void;
  onReviewCreated: (review: UserReview) => void;
  onReviewUpdated: (review: UserReview) => void;
  onNavigate: (path: RoutePath) => void;
}

export function HomePage({
  expeditions,
  posts,
  siteConfig,
  reviews,
  user,
  applyPreFirstTripMarkup = false,
  soundPlaying,
  currentTrackIndex,
  onToggleSound,
  onPrevTrack,
  onNextTrack,
  onSelectExpedition,
  onSelectPost,
  onReviewCreated,
  onReviewUpdated,
  onNavigate,
}: HomePageProps) {
  const safeExpeditions = Array.isArray(expeditions) ? expeditions : [];
  const isStaff = hasAssignedStaffRole(user);
  const publicExpeditions = getPublicSalesExpeditions(safeExpeditions, undefined, {
    includeClosedForStaff: isStaff,
  });
  const safePosts = Array.isArray(posts) ? posts : [];
  const audioTracks = Array.isArray(siteConfig?.audioTracks) ? siteConfig.audioTracks : [];
  const activeTrack =
    audioTracks.length > 0 ? audioTracks[currentTrackIndex % audioTracks.length] : null;
  const featuredExpeditions = publicExpeditions.filter((e) => e.featured);
  const heroExpeditions =
    featuredExpeditions.length > 0
      ? featuredExpeditions
      : publicExpeditions.slice(0, 1);
  const upcoming = publicExpeditions.slice(0, 4);
  const latestPosts = safePosts.slice(0, 2);

  useMobileCardMotion(
    `${upcoming.map((e) => `${e.id}:${e.dateISO}`).join('|')}-${latestPosts.map((p) => p.id).join('|')}`
  );

  return (
    <div className="relative">
      {/* Hero Split Section (faithful to Kasa del Sol's split architecture, clean Nariño Tribu identity) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-14 pb-12 sm:pb-16 lg:min-h-[calc(100dvh-4.5rem)] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-9 lg:gap-16 items-center">
        <div className="space-y-6 sm:space-y-7 order-2 lg:order-1 min-w-0 flex flex-col items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-mono text-[#9AA59F]">
            <span className="text-[#3E9E6E]">Temporada abierta</span>
            <span aria-hidden="true">·</span>
            <span>Páramo, Volcán y Laguna</span>
            <span aria-hidden="true">·</span>
            <span>Pasto, Nariño</span>
          </div>

          <div className="space-y-4 flex flex-col items-center text-center">
            <h1 className="leading-none flex justify-center">
              <span className="sr-only">{siteConfig?.brandName || 'Nariño Tribu'}</span>
              <BrandWordmark
                data-testid="hero-brand-wordmark"
                decorative
                priority
                className="h-[5.1rem] sm:h-[6.8rem] lg:h-[8.2rem] drop-shadow-[0_8px_28px_rgba(0,0,0,0.75)]"
              />
            </h1>
            <div className="space-y-3 max-w-xl mx-auto text-center text-base sm:text-lg text-white leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
              <p>
                Tierra de volcanes activos donde su latir despertó mi andar, orgulloso de mi tierra, con caminos llenos de memoria y cultura viva te invito a unirte a la Tribu.
              </p>
              <p>
                Conoce el turismo comunitario, con caminos ancestrales en minga con la tierra, en el corazón de Nariño. Caminamos por los páramos junto a nuestros mayores guardianes apus, allí donde nace el agua y la montaña guarda su memoria.
              </p>
            </div>
            <p
              data-testid="hero-green-tagline"
              className="pt-1 text-center font-display font-bold uppercase tracking-[0.22em] text-sm sm:text-base text-[#4ADE80] drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]"
            >
              EL VIAJE EMPIEZA AQUÍ.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/expediciones')}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors whitespace-nowrap"
            >
              Explorar expediciones
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                aria-pressed={soundPlaying}
                data-testid="hero-sound-toggle"
                className={`inline-flex items-center gap-2.5 px-5 py-3 rounded-lg border text-sm font-mono transition-colors whitespace-nowrap ${
                  soundPlaying
                    ? 'border-[#3E9E6E] bg-[#3E9E6E]/15 text-[#F3EFE6]'
                    : 'border-[#F3EFE6]/18 bg-[#121715]/80 text-[#F3EFE6] hover:border-[#D99B26]/60'
                }`}
              >
                {soundPlaying ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current text-[#EAB344]" aria-hidden="true" />
                    <span>Detener sonido</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current text-[#D99B26]" aria-hidden="true" />
                    <span>Escuchar el páramo</span>
                    <span className="text-xs text-[#9AA59F]">
                      {audioTracks.length > 0
                        ? `${audioTracks.length} ${audioTracks.length === 1 ? 'pista' : 'pistas'}`
                        : '76 BPM'}
                    </span>
                  </>
                )}
              </button>

              {audioTracks.length > 1 && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onPrevTrack}
                    data-testid="hero-sound-prev"
                    aria-label="Canción anterior"
                    className="w-10 h-[46px] rounded-lg border border-[#F3EFE6]/18 bg-[#121715]/80 text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] flex items-center justify-center transition-colors"
                  >
                    <SkipBack className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onNextTrack}
                    data-testid="hero-sound-next"
                    aria-label="Siguiente canción"
                    className="w-10 h-[46px] rounded-lg border border-[#F3EFE6]/18 bg-[#121715]/80 text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] flex items-center justify-center transition-colors"
                  >
                    <SkipForward className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <p data-testid="hero-sound-status" className="text-xs font-mono text-[#9AA59F]">
            {audioTracks.length > 0 && activeTrack
              ? soundPlaying
                ? `Reproduciendo (${(currentTrackIndex % audioTracks.length) + 1}/${audioTracks.length}): ${activeTrack.title}`
                : `Música del páramo · ${audioTracks.length} ${audioTracks.length === 1 ? 'canción disponible' : 'canciones disponibles'} (${activeTrack.title})`
              : soundPlaying
              ? 'Paisaje sonoro activo: mueve el cursor para modular el viento de páramo y la quena.'
              : 'Paisaje sonoro generativo en vivo · viento de páramo, bombo y quena andina.'}
          </p>
        </div>

        {/* Right: 3D Sobredeslizar Poster Stack */}
        {heroExpeditions.length > 0 && (
          <div className="order-1 lg:order-2 flex justify-center">
            <TiltFlyer
              expeditions={heroExpeditions}
              applyPreFirstTripMarkup={applyPreFirstTripMarkup}
              showPrices={Boolean(user)}
              onSelect={onSelectExpedition}
            />
          </div>
        )}
      </section>

      {/* Próximas Expediciones / Cartelera */}
      <section id="expediciones" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-t border-[#F3EFE6]/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-mono text-[#EAB344] mb-1.5">Cartelera de rutas</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6]">
              Próximas Expediciones
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/expediciones')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#9AA59F] hover:text-[#EAB344] transition-colors self-start sm:self-auto"
          >
            Ver calendario completo ({publicExpeditions.length})
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {upcoming.map((exp, idx) => (
            <ExpeditionPosterCard
              key={exp.id}
              expedition={exp}
              applyPreFirstTripMarkup={applyPreFirstTripMarkup}
              showPrices={Boolean(user)}
              isStaff={isStaff}
              onSelect={onSelectExpedition}
              testId="home-expedition-card"
              priceTestId={`home-exp-price-${exp.id}`}
              promoTestId={`home-exp-promo-${exp.id}`}
              compact
              priority={idx < 4}
            />
          ))}
        </div>
      </section>

      {/* Quiénes Somos: RNT, excursiones realizadas y reseñas verificadas */}
      <AboutSection
        about={siteConfig.about}
        reviews={reviews}
        expeditions={expeditions}
        user={user}
        onReviewCreated={onReviewCreated}
        onReviewUpdated={onReviewUpdated}
        onNavigate={onNavigate}
      />

      {/* Del Feed Comunidad */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-t border-[#F3EFE6]/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-mono text-[#3E9E6E] mb-1.5">Crónicas y bitácoras</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6]">
              De Nuestra Tribu
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/comunidad')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#9AA59F] hover:text-[#EAB344] transition-colors self-start sm:self-auto"
          >
            Ver todo el feed
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {latestPosts.map((post) => (
            <button
              key={post.id}
              type="button"
              onClick={() => {
                onSelectPost(post);
                onNavigate('/comunidad');
              }}
              className="tilt-card tribu-reveal group text-left flex gap-3.5 sm:gap-4 p-4 sm:p-5 rounded-xl border border-[#F3EFE6]/10 bg-[#121715] hover:border-[#D99B26]/45 transition-colors"
            >
              <SafeImage
                src={post.imageUrl}
                alt={post.title}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-lg object-cover shrink-0 transition-transform duration-500"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[#9AA59F]">
                  <span className="text-[#EAB344] font-medium">{post.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{post.dateLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{post.readTime}</span>
                </div>
                <h3 className="font-display text-base font-bold text-[#F3EFE6] group-hover:text-[#EAB344] transition-colors line-clamp-2">
                  {post.title}
                </h3>
                <p className="text-xs text-[#9AA59F] line-clamp-2">{post.excerpt}</p>
              </div>
              <ArrowRight
                className="w-4 h-4 text-[#9AA59F] group-hover:text-[#EAB344] group-hover:translate-x-0.5 transition-all shrink-0 mt-1"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>

        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={() => onNavigate('/comunidad')}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-sm font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] transition-colors"
          >
            Ver más publicaciones
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Territorial Mission Bridge */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#F3EFE6]/10">
        <div className="tribu-reveal rounded-2xl border border-[#F3EFE6]/10 bg-[#121715] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
          <div className="lg:col-span-8 space-y-3">
            <p className="text-xs font-mono text-[#3E9E6E]">Conservación y territorio</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3EFE6]">
              Honra a quienes cuidan la montaña.
            </h2>
            <p className="text-sm sm:text-base text-[#9AA59F] max-w-2xl leading-relaxed">
              Conoce cómo tejemos territorio en Nariño junto a nuestros guardianes locales, y descubre cómo sumar a tu colectivo, universidad u organización a esta minga.
            </p>
          </div>
          <div className="lg:col-span-4 flex lg:justify-end">
            <button
              type="button"
              onClick={() => onNavigate('/territorio')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#181F1C] border border-[#D99B26]/50 text-sm font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors whitespace-nowrap"
            >
              Conocer Nuestro Territorio
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
