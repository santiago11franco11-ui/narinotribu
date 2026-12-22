import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  DUENDES_SETTINGS_KEY,
  DUENDES_STORAGE_KEY,
  SWARM_GREETINGS,
  applyCursorRepel,
  applyDuendeActivityCommand,
  clampDuendeCount,
  createDefaultPanelConfig,
  createDuendeSwarm,
  createInitialDuendeState,
  getDefaultZoneLayout,
  resizeDuendeSwarm,
  resolveBubbleVerticalPlacement,
  serializeDuendeState,
  serializePanelConfig,
  shouldShowDuendesOnPath,
  stepDuendePhysics,
  toggleSpotLight,
  type DuendeActivityMode,
  type DuendeActor,
  type DuendeBadge,
  type DuendePanelConfig,
  type DuendeZoneLayout,
  type DuendeZonesState,
  type DuendesPersistedState,
} from '../../utils/duendesLogic';
import type { RoutePath } from '../../types/tribu';
import { PixelCampfire, PixelCampingTents, PixelDuende } from './PixelDuendeSprites';
import { DuendesControlPanel } from './DuendesControlPanel';

interface DuendesPlaygroundProps {
  currentPath: RoutePath;
}

interface ActorMetaSnapshot {
  id: string;
  name: string;
  hat: DuendeActor['hat'];
  facing: 'left' | 'right';
  holding: 'none' | 'stick' | 'lantern';
  inWater: boolean;
  state: DuendeActor['state'];
  badge: DuendeBadge;
  chatter: string | null;
}

function playDuendeChime(kind: 'greet' | 'light' | 'splash' | 'party' | 'boing') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      kind === 'boing'
        ? [360, 520]
        : kind === 'splash'
          ? [523.25, 659.25, 783.99]
          : kind === 'party'
            ? [523.25, 659.25, 783.99, 1046.5]
            : kind === 'light'
              ? [440, 554.37, 659.25]
              : [587.33, 783.99, 987.77];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'splash' || kind === 'boing' ? 'sine' : 'triangle';
      const start = now + idx * (kind === 'party' ? 0.055 : 0.048);
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(kind === 'boing' ? 0.025 : 0.032, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.22);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Web Audio not permitted or unsupported; remain silent
  }
}

function DuendeBadgeGlyph({ badge }: { badge: DuendeBadge }) {
  if (!badge) return null;

  if (badge === 'smile') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        className="duende-bob"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="6.5" fill="#052E16" fillOpacity="0.82" stroke="#4ADE80" strokeWidth="1.5" />
        <circle cx="6" cy="6.8" r="1" fill="#4ADE80" />
        <circle cx="10" cy="6.8" r="1" fill="#4ADE80" />
        <path d="M5.2 9.5C5.9 11 10.1 11 10.8 9.5" stroke="#4ADE80" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      </svg>
    );
  }

  if (badge === 'heart') {
    return (
      <svg
        width="13"
        height="12"
        viewBox="0 0 7 6"
        shapeRendering="crispEdges"
        className="duende-heart"
        aria-hidden="true"
      >
        <rect x="1" y="0" width="2" height="1" fill="#F43F5E" />
        <rect x="4" y="0" width="2" height="1" fill="#F43F5E" />
        <rect x="0" y="1" width="7" height="2" fill="#F43F5E" />
        <rect x="1" y="3" width="5" height="1" fill="#FB7185" />
        <rect x="2" y="4" width="3" height="1" fill="#E11D48" />
        <rect x="3" y="5" width="1" height="1" fill="#BE123C" />
      </svg>
    );
  }

  if (badge === 'sparkle') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" className="duende-heart" aria-hidden="true">
        <path d="M9 1L10.6 5.4L15 7L10.6 8.6L9 13L7.4 8.6L3 7L7.4 5.4L9 1Z" fill="#FB923C" />
        <path d="M9 3.5L9.9 6.1L12.5 7L9.9 7.9L9 10.5L8.1 7.9L5.5 7L8.1 6.1L9 3.5Z" fill="#FDE047" />
        <circle cx="3" cy="11" r="1.2" fill="#F43F5E" />
      </svg>
    );
  }

  // alert
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#F59E0B] text-[10px] font-black leading-none text-[#0B0E0D] shadow"
    >
      !
    </span>
  );
}

function RiverPondBackdrop({ width, height }: { width: number; height: number }) {
  const uid = useId();
  const pondGradId = `swarm-pond-${uid}`;
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 180 68"
      className="overflow-visible select-none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={pondGradId} cx="50%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.9" />
          <stop offset="65%" stopColor="#0891B2" stopOpacity="0.76" />
          <stop offset="100%" stopColor="#0E7490" stopOpacity="0.3" />
        </radialGradient>
      </defs>
      <ellipse
        cx="90"
        cy="38"
        rx="82"
        ry="24"
        fill={`url(#${pondGradId})`}
        stroke="#22D3EE"
        strokeOpacity="0.52"
        strokeWidth="1.5"
      />
      <ellipse
        cx="56"
        cy="38"
        rx="24"
        ry="7"
        fill="none"
        stroke="#ECFEFF"
        strokeOpacity="0.62"
        strokeWidth="1.4"
        className="duende-ripple"
      />
      <ellipse
        cx="124"
        cy="39"
        rx="22"
        ry="6.5"
        fill="none"
        stroke="#ECFEFF"
        strokeOpacity="0.56"
        strokeWidth="1.3"
        style={{ animationDelay: '1s' }}
        className="duende-ripple"
      />
      <rect x="18" y="34" width="12" height="7" fill="#64748B" shapeRendering="crispEdges" />
      <rect x="150" y="42" width="12" height="7" fill="#475569" shapeRendering="crispEdges" />
      <rect x="80" y="30" width="14" height="2" fill="#CFFAFE" shapeRendering="crispEdges" />
      <rect x="114" y="44" width="12" height="2" fill="#A5F3FC" shapeRendering="crispEdges" />
    </svg>
  );
}

function buildMetaSnapshot(actors: readonly DuendeActor[]): ActorMetaSnapshot[] {
  return actors.map((a) => ({
    id: a.id,
    name: a.name,
    hat: a.hat,
    facing: a.facing,
    holding: a.holding,
    inWater: a.inWater,
    state: a.state,
    badge: a.badge,
    chatter: a.chatter,
  }));
}

function areMetaSnapshotsEqual(a: readonly ActorMetaSnapshot[], b: readonly ActorMetaSnapshot[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.facing !== y.facing ||
      x.holding !== y.holding ||
      x.inWater !== y.inWater ||
      x.state !== y.state ||
      x.badge !== y.badge ||
      x.chatter !== y.chatter
    ) {
      return false;
    }
  }
  return true;
}

export function DuendesPlayground({ currentPath }: DuendesPlaygroundProps) {
  const visible = shouldShowDuendesOnPath(currentPath);

  const [persistedState, setPersistedState] = useState<DuendesPersistedState>(() => {
    try {
      return createInitialDuendeState(localStorage.getItem(DUENDES_STORAGE_KEY));
    } catch {
      return createInitialDuendeState(null);
    }
  });

  const [panelConfig, setPanelConfig] = useState<DuendePanelConfig>(() => {
    try {
      return createDefaultPanelConfig(localStorage.getItem(DUENDES_SETTINGS_KEY));
    } catch {
      return createDefaultPanelConfig(null);
    }
  });

  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  const [activeActivity, setActiveActivity] = useState<DuendeActivityMode>('free');
  const [activeBubble, setActiveBubble] = useState<{
    id: string;
    name: string;
    message: string;
    vertical: 'above' | 'below';
    x: number;
    y: number;
  } | null>(null);

  const layoutRef = useRef<DuendeZoneLayout>(getDefaultZoneLayout(viewport.width, viewport.height));
  const zonesRef = useRef<DuendeZonesState>(panelConfig.zones);
  const actorsRef = useRef<DuendeActor[]>(
    createDuendeSwarm(panelConfig.count, layoutRef.current)
  );
  const actorElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const ropeElRefs = useRef<Map<string, SVGLineElement>>(new Map());
  const anchorElRefs = useRef<Map<string, SVGRectElement>>(new Map());
  const bubbleTimerRef = useRef<number | null>(null);
  const lastBoingAtRef = useRef(0);
  const greetingIndexRef = useRef(0);
  const metaSnapshotRef = useRef<ActorMetaSnapshot[]>(buildMetaSnapshot(actorsRef.current));

  const [actorsMeta, setActorsMeta] = useState<ActorMetaSnapshot[]>(metaSnapshotRef.current);

  const syncDomPositions = useCallback((actors: readonly DuendeActor[]) => {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const el = actorElRefs.current.get(a.id);
      if (el) {
        const hopOffset =
          a.state === 'running' || a.state === 'party' || a.state === 'scared'
            ? -Math.abs(Math.sin(a.hopPhase)) * (a.state === 'party' ? 11 : 6)
            : a.state === 'bathing'
              ? Math.sin(a.hopPhase * 0.7) * 2
              : 0;
        const tiltDeg =
          a.state === 'rappel_descend'
            ? Math.max(-18, Math.min(18, -a.ropeSwingX * 0.45))
            : a.state === 'party'
              ? Math.sin(a.hopPhase * 1.1) * 10
              : 0;
        el.style.transform = `translate3d(${a.x.toFixed(1)}px, ${(a.y + hopOffset).toFixed(1)}px, 0) translate(-50%, -50%) rotate(${tiltDeg.toFixed(1)}deg)`;
      }

      const ropeLine = ropeElRefs.current.get(a.id);
      const anchorRect = anchorElRefs.current.get(a.id);
      if (a.state === 'rappel_descend' && zonesRef.current.rappel) {
        if (ropeLine) {
          ropeLine.setAttribute('x1', a.ropeAnchorX.toFixed(1));
          ropeLine.setAttribute('y1', a.ropeAnchorY.toFixed(1));
          ropeLine.setAttribute('x2', (a.x + 2).toFixed(1));
          ropeLine.setAttribute('y2', (a.y - 12).toFixed(1));
          ropeLine.setAttribute('opacity', '0.88');
        }
        if (anchorRect) {
          anchorRect.setAttribute('x', (a.ropeAnchorX - 4).toFixed(1));
          anchorRect.setAttribute('y', (a.ropeAnchorY - 3).toFixed(1));
          anchorRect.setAttribute('opacity', '1');
        }
      } else {
        if (ropeLine) ropeLine.setAttribute('opacity', '0');
        if (anchorRect) anchorRect.setAttribute('opacity', '0');
      }
    }
  }, []);

  // Persist states cleanly
  useEffect(() => {
    try {
      localStorage.setItem(DUENDES_STORAGE_KEY, serializeDuendeState(persistedState));
    } catch {
      // Ignore quota errors
    }
  }, [persistedState]);

  useEffect(() => {
    zonesRef.current = panelConfig.zones;
    try {
      localStorage.setItem(DUENDES_SETTINGS_KEY, serializePanelConfig(panelConfig));
    } catch {
      // Ignore quota errors
    }
  }, [panelConfig]);

  // Track viewport resize cleanly
  useEffect(() => {
    const handleResize = () => {
      const next = { width: window.innerWidth, height: window.innerHeight };
      setViewport(next);
      layoutRef.current = getDefaultZoneLayout(next.width, next.height);
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Main smooth 60fps simulation loop + cursor collision listener
  useEffect(() => {
    if (!visible) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    syncDomPositions(actorsRef.current);

    if (reducedMotion) return;

    const handlePointerMove = (event: PointerEvent) => {
      const { nextActors, collidedIds } = applyCursorRepel(
        actorsRef.current,
        event.clientX,
        event.clientY,
        78
      );
      if (collidedIds.length > 0) {
        actorsRef.current = nextActors;
        const nowMs = performance.now();
        if (nowMs - lastBoingAtRef.current > 420) {
          lastBoingAtRef.current = nowMs;
          playDuendeChime('boing');
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let lastMetaSync = 0;

    const tick = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsedSec += dtSec;

      actorsRef.current = stepDuendePhysics(
        actorsRef.current,
        dtSec,
        layoutRef.current,
        zonesRef.current,
        elapsedSec
      );

      syncDomPositions(actorsRef.current);

      if (now - lastMetaSync > 120) {
        lastMetaSync = now;
        const nextSnap = buildMetaSnapshot(actorsRef.current);
        if (!areMetaSnapshotsEqual(metaSnapshotRef.current, nextSnap)) {
          metaSnapshotRef.current = nextSnap;
          setActorsMeta(nextSnap);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, [visible, syncDomPositions]);

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  const layout = layoutRef.current;

  const flushMeta = () => {
    const nextSnap = buildMetaSnapshot(actorsRef.current);
    metaSnapshotRef.current = nextSnap;
    setActorsMeta(nextSnap);
    syncDomPositions(actorsRef.current);
  };

  const handleChangeCount = (nextCount: number) => {
    const clamped = clampDuendeCount(nextCount);
    setPanelConfig((prev) => ({ ...prev, count: clamped }));
    actorsRef.current = resizeDuendeSwarm(actorsRef.current, clamped, layoutRef.current);
    flushMeta();
  };

  const handleTriggerActivity = (mode: DuendeActivityMode) => {
    setActiveActivity(mode);

    // Ensure the requested zone is visible when sending everyone there
    if (mode === 'fire' || mode === 'camp' || mode === 'river' || mode === 'rappel') {
      setPanelConfig((prev) => ({
        ...prev,
        zones: { ...prev.zones, [mode]: true },
      }));
      zonesRef.current = { ...zonesRef.current, [mode]: true };
    }

    if (mode === 'fire' && !persistedState.fireLit) {
      setPersistedState((prev) => toggleSpotLight(prev, 'campamento_fogata', 'fire'));
    }

    actorsRef.current = applyDuendeActivityCommand(actorsRef.current, mode, layoutRef.current);
    flushMeta();
    playDuendeChime(mode === 'river' ? 'splash' : mode === 'party' ? 'party' : mode === 'fire' ? 'light' : 'greet');
  };

  const handleToggleZone = (zone: keyof DuendeZonesState) => {
    setPanelConfig((prev) => {
      const nextZones = { ...prev.zones, [zone]: !prev.zones[zone] };
      zonesRef.current = nextZones;
      return { ...prev, zones: nextZones };
    });
  };

  const handleToggleFire = () => {
    setPersistedState((prev) => toggleSpotLight(prev, 'campamento_fogata', 'fire'));
    playDuendeChime('light');
  };

  const handleGreetActor = (actorId: string) => {
    const found = actorsRef.current.find((a) => a.id === actorId);
    if (!found) return;

    const msg =
      found.state === 'rappel_descend' || found.state === 'rappel_climb'
        ? `¡Hola! Soy ${found.name}, bajando feliz por la cuerda de rapel.`
        : found.state === 'bathing'
          ? `¡Splash! Soy ${found.name}, el agua del río está buenísima.`
          : found.state === 'campfire'
            ? `¡Hola! Soy ${found.name}, tomando calorcito junto a la fogata.`
            : SWARM_GREETINGS[greetingIndexRef.current++ % SWARM_GREETINGS.length];

    // Give a happy hop badge
    actorsRef.current = actorsRef.current.map((a) =>
      a.id === actorId ? { ...a, badge: 'heart', badgeTimer: 2.5 } : a
    );
    flushMeta();

    setActiveBubble({
      id: found.id,
      name: `Duende ${found.name}`,
      message: msg,
      vertical: resolveBubbleVerticalPlacement(found.y),
      x: Math.max(132, Math.min(viewport.width - 132, found.x)),
      y: found.y,
    });

    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => setActiveBubble(null), 6500);
    playDuendeChime(found.state === 'bathing' ? 'splash' : 'greet');
  };

  const pondWidth = viewport.width < 640 ? 156 : 194;
  const pondHeight = viewport.width < 640 ? 60 : 72;

  return (
    <>
      {/* 1. Right-edge Rappel Cliff Markers & Live Dynamic Taut Climbing Ropes */}
      {panelConfig.zones.rappel && (
        <div
          aria-hidden="true"
          data-testid="duende-zone-rappel-layer"
          className="pointer-events-none fixed inset-0 z-[24] overflow-hidden"
        >
          {/* Subtle rocky wall strip along the right viewport edge matching reference */}
          <div className="absolute right-0 top-[76px] bottom-[90px] w-2.5 bg-gradient-to-l from-[#3F3B37]/90 to-[#292524]/40 border-l border-[#78716C]/45 flex flex-col justify-evenly items-center py-3">
            {Array.from({ length: 10 }, (_, idx) => (
              <span key={idx} className="block w-1.5 h-2 rounded-[1px] bg-[#A8A29E]/35" />
            ))}
          </div>

          <svg className="absolute inset-0 w-full h-full overflow-visible">
            {actorsMeta.map((actor) => (
              <g key={actor.id}>
                <line
                  ref={(el) => {
                    if (el) ropeElRefs.current.set(actor.id, el);
                    else ropeElRefs.current.delete(actor.id);
                  }}
                  x1={layout.rappelWallX}
                  y1={layout.rappelTopY}
                  x2={layout.rappelWallX - 24}
                  y2={layout.rappelTopY + 60}
                  stroke="#F3E8C8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0"
                />
                <rect
                  ref={(el) => {
                    if (el) anchorElRefs.current.set(actor.id, el);
                    else anchorElRefs.current.delete(actor.id);
                  }}
                  x={layout.rappelWallX - 4}
                  y={layout.rappelTopY - 3}
                  width="8"
                  height="6"
                  rx="1"
                  fill="#F59E0B"
                  stroke="#E2E8F0"
                  strokeWidth="1"
                  opacity="0"
                />
              </g>
            ))}
          </svg>
        </div>
      )}

      {/* 2. Bottom Environmental Zones (Camp, Fire, River) */}
      <div
        aria-label="Zonas de los duendes"
        className="pointer-events-none fixed inset-x-0 bottom-0 h-[180px] z-[22] overflow-visible"
      >
        {panelConfig.zones.camp && (
          <div
            data-testid="duende-zone-camp-layer"
            style={{
              left: `${layout.campX}px`,
              bottom: `${Math.max(12, viewport.height - layout.campY - 14)}px`,
            }}
            className="pointer-events-none absolute -translate-x-1/2"
          >
            <PixelCampingTents className="w-[88px] h-[44px] sm:w-[112px] sm:h-[56px] opacity-95" />
          </div>
        )}

        {panelConfig.zones.fire && (
          <div
            data-testid="duende-zone-fire-layer"
            style={{
              left: `${layout.fireX}px`,
              bottom: `${Math.max(6, viewport.height - layout.fireY - 22)}px`,
            }}
            className="pointer-events-none absolute -translate-x-1/2"
          >
            <button
              type="button"
              onClick={handleToggleFire}
              aria-label={persistedState.fireLit ? 'Apagar fogata de los duendes' : 'Prender fogata de los duendes'}
              data-testid="duende-campfire-toggle"
              className="pointer-events-auto rounded-full p-1 min-w-[48px] min-h-[48px] flex items-center justify-center"
            >
              <PixelCampfire lit={persistedState.fireLit} className="w-[62px] h-[62px] sm:w-[74px] sm:h-[74px]" />
            </button>
          </div>
        )}

        {panelConfig.zones.river && (
          <div
            data-testid="duende-zone-river-layer"
            style={{
              left: `${layout.riverX}px`,
              bottom: `${Math.max(4, viewport.height - layout.riverY - 28)}px`,
            }}
            className="pointer-events-none absolute -translate-x-1/2"
          >
            <RiverPondBackdrop width={pondWidth} height={pondHeight} />
          </div>
        )}
      </div>

      {/* 3. Full-Viewport Free-Running Duendes Swarm Layer */}
      <div
        aria-label="Duendes libres corriendo por la página"
        data-testid="duendes-swarm-layer"
        className="pointer-events-none fixed inset-0 z-[26] overflow-hidden"
      >
        {actorsMeta.map((actor) => {
          const isBathing = actor.inWater;
          const isRappelling = actor.state === 'rappel_descend';
          const isCelebrating = actor.state === 'party' || actor.state === 'scared';

          return (
            <div
              key={actor.id}
              ref={(el) => {
                if (el) actorElRefs.current.set(actor.id, el);
                else actorElRefs.current.delete(actor.id);
              }}
              data-testid={`duende-actor-${actor.id}`}
              data-state={actor.state}
              style={{
                left: 0,
                top: 0,
                transform: 'translate3d(-120px, -120px, 0)',
                willChange: 'transform',
              }}
              className="pointer-events-none absolute flex flex-col items-center select-none"
            >
              {/* Short live banter / dodge exclamation */}
              {actor.chatter && (
                <span className="mb-0.5 whitespace-nowrap rounded border border-[#EAB344]/65 bg-[#09120F]/92 px-1.5 py-0.5 text-[10px] font-semibold text-[#FDE68A] shadow">
                  {actor.chatter}
                </span>
              )}

              {/* Floating mood icon (smiley, heart, sparkle, alert) */}
              {!actor.chatter && actor.badge && (
                <span className="mb-0.5 leading-none">
                  <DuendeBadgeGlyph badge={actor.badge} />
                </span>
              )}

              <button
                type="button"
                onClick={() => handleGreetActor(actor.id)}
                aria-label={`Saludar al duende ${actor.name}`}
                className="pointer-events-auto relative flex flex-col items-center rounded-full p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB344]"
              >
                {/* Water ripple ring around bathing duendes */}
                {isBathing && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-[3px] left-1/2 -translate-x-1/2 h-3.5 w-11 rounded-full border border-[#ECFEFF]/80 bg-[#67E8F9]/15"
                  />
                )}
                <PixelDuende
                  hat={actor.hat}
                  facing={actor.facing}
                  holding={isRappelling ? 'none' : actor.holding}
                  lanternLit={persistedState.fireLit || actor.holding === 'lantern'}
                  inWater={isBathing}
                  waving={isCelebrating || isRappelling}
                  backpack={!isBathing}
                  size={38}
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* 4. Active Speech Bubble (always above navbar/overlays, never clipped) */}
      {activeBubble && (
        <div
          role="status"
          data-testid={`duende-greeting-${activeBubble.id}`}
          style={{
            left: `${activeBubble.x}px`,
            top: activeBubble.vertical === 'below' ? `${activeBubble.y + 34}px` : `${Math.max(76, activeBubble.y - 108)}px`,
          }}
          className="pointer-events-auto fixed z-[75] w-60 sm:w-68 -translate-x-1/2 rounded-lg border border-[#EAB344]/80 bg-[#0A1310]/96 backdrop-blur-md px-3.5 py-2.5 shadow-[0_16px_38px_rgba(0,0,0,0.88)]"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#FCD34D]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{activeBubble.name}</span>
            </p>
            <button
              type="button"
              onClick={() => setActiveBubble(null)}
              aria-label={`Cerrar saludo de ${activeBubble.name}`}
              className="text-[#CBD5E1] hover:text-white p-0.5 -mr-1 -mt-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#F8FAFC]">{activeBubble.message}</p>
        </div>
      )}

      {/* 5. Floating Collapsible Control Panel */}
      <DuendesControlPanel
        config={panelConfig}
        activeActivity={activeActivity}
        onToggleExpanded={() =>
          setPanelConfig((prev) => ({ ...prev, expanded: !prev.expanded }))
        }
        onChangeCount={handleChangeCount}
        onTriggerActivity={handleTriggerActivity}
        onToggleZone={handleToggleZone}
      />
    </>
  );
}
