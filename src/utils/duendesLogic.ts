export type DuendeSpotId =
  | 'asomado_sendero'
  | 'patrulla_linternas'
  | 'pareja_rapel'
  | 'campamento_fogata'
  | 'laguna_termas';

export type DuendeSceneKind =
  | 'peek_lantern'
  | 'play_pair'
  | 'rappel'
  | 'camp_fire'
  | 'water_bath';

export interface DuendeSpotDefinition {
  id: DuendeSpotId;
  title: string;
  kind: DuendeSceneKind;
  hasLantern?: boolean;
  hasFire?: boolean;
  hasWater?: boolean;
  greetings: readonly string[];
}

export interface DuendesPersistedState {
  discoveredIds: DuendeSpotId[];
  fireLit: boolean;
  lanternsLit: Record<string, boolean>;
  splashCount: number;
}

export interface DuendeDiscoveryResult {
  nextState: DuendesPersistedState;
  isNewDiscovery: boolean;
  discoveredCount: number;
  totalSpots: number;
}

export const DUENDES_STORAGE_KEY = 'narino_tribu_duendes_v1';

export const DUENDE_SPOTS: readonly DuendeSpotDefinition[] = [
  {
    id: 'asomado_sendero',
    title: 'Explorador del Sendero',
    kind: 'peek_lantern',
    hasLantern: true,
    greetings: [
      '¡Hola caminante! Te estaba espiando entre la neblina.',
      '¡Qué alegría encontrarte! Prendo mi linterna para iluminar la ruta.',
      '¡Buenas vibras de montaña! Sigue explorando Nariño.',
    ],
  },
  {
    id: 'patrulla_linternas',
    title: 'Duendes Juguetones',
    kind: 'play_pair',
    hasLantern: true,
    greetings: [
      '¡Nos atrapaste jugando al escondite! Toma luz de linterna.',
      '¡Yuju! Aquí saltando entre frailejones y luciérnagas.',
      '¡Hola viajero feliz! ¿Listo para caminar el páramo?',
    ],
  },
  {
    id: 'pareja_rapel',
    title: 'Escaladores en Rapel',
    kind: 'rappel',
    greetings: [
      '¡Saludos desde la cuerda! El rapel en el cañón es pura magia.',
      '¡Cuidado abajo! Aquí bajando felices en pareja por la roca.',
      '¡Hola aventurero! Nos vemos en la cima del volcán.',
    ],
  },
  {
    id: 'campamento_fogata',
    title: 'Campamento y Fogata',
    kind: 'camp_fire',
    hasFire: true,
    hasLantern: true,
    greetings: [
      '¡Bienvenido al campamento! Toma calorcito junto al fuego.',
      '¡Hola! Estamos asando nubes dulces junto a las carpas.',
      '¡Qué noche tan estrellada! Aviva la fogata cuando quieras.',
    ],
  },
  {
    id: 'laguna_termas',
    title: 'Baño en la Laguna',
    kind: 'water_bath',
    hasWater: true,
    greetings: [
      '¡Splash! El agua cristalina del páramo está deliciosa.',
      '¡Hola! Ven a refrescarte en la laguna mágica.',
      '¡Qué chapuzón tan feliz! Pura agua viva de Nariño.',
    ],
  },
] as const;

const VALID_SPOT_IDS = new Set<string>(DUENDE_SPOTS.map((s) => s.id));

export function createInitialDuendeState(savedJson?: string | null): DuendesPersistedState {
  const defaultState: DuendesPersistedState = {
    discoveredIds: [],
    fireLit: true,
    lanternsLit: {
      asomado_sendero: true,
      patrulla_linternas: false,
      campamento_fogata: true,
    },
    splashCount: 0,
  };

  if (!savedJson || typeof savedJson !== 'string') {
    return defaultState;
  }

  try {
    const parsed = JSON.parse(savedJson) as Partial<DuendesPersistedState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return defaultState;
    }

    const discoveredIds = Array.isArray(parsed.discoveredIds)
      ? Array.from(
          new Set(parsed.discoveredIds.filter((id): id is DuendeSpotId => VALID_SPOT_IDS.has(id)))
        )
      : [];

    const lanternsLit: Record<string, boolean> = { ...defaultState.lanternsLit };
    if (parsed.lanternsLit && typeof parsed.lanternsLit === 'object') {
      for (const [k, v] of Object.entries(parsed.lanternsLit)) {
        if (VALID_SPOT_IDS.has(k) && typeof v === 'boolean') {
          lanternsLit[k] = v;
        }
      }
    }

    return {
      discoveredIds,
      fireLit: typeof parsed.fireLit === 'boolean' ? parsed.fireLit : defaultState.fireLit,
      lanternsLit,
      splashCount:
        typeof parsed.splashCount === 'number' && Number.isFinite(parsed.splashCount) && parsed.splashCount >= 0
          ? Math.floor(parsed.splashCount)
          : 0,
    };
  } catch {
    return defaultState;
  }
}

export function markDuendeDiscovered(
  state: DuendesPersistedState,
  spotId: DuendeSpotId
): DuendeDiscoveryResult {
  const alreadyDiscovered = state.discoveredIds.includes(spotId);
  const nextDiscovered = alreadyDiscovered
    ? state.discoveredIds
    : [...state.discoveredIds, spotId];

  const spot = DUENDE_SPOTS.find((s) => s.id === spotId);
  const nextSplashCount = spot?.hasWater ? state.splashCount + 1 : state.splashCount;

  return {
    nextState: {
      ...state,
      discoveredIds: nextDiscovered,
      splashCount: nextSplashCount,
    },
    isNewDiscovery: !alreadyDiscovered,
    discoveredCount: nextDiscovered.length,
    totalSpots: DUENDE_SPOTS.length,
  };
}

export function toggleSpotLight(
  state: DuendesPersistedState,
  spotId: DuendeSpotId,
  mode: 'fire' | 'lantern'
): DuendesPersistedState {
  if (mode === 'fire') {
    return {
      ...state,
      fireLit: !state.fireLit,
    };
  }

  return {
    ...state,
    lanternsLit: {
      ...state.lanternsLit,
      [spotId]: !state.lanternsLit[spotId],
    },
  };
}

export function toggleAllNightLights(
  state: DuendesPersistedState,
  enabled: boolean
): DuendesPersistedState {
  const nextLanterns: Record<string, boolean> = { ...state.lanternsLit };
  for (const spot of DUENDE_SPOTS) {
    if (spot.hasLantern) {
      nextLanterns[spot.id] = enabled;
    }
  }
  return {
    ...state,
    fireLit: enabled,
    lanternsLit: nextLanterns,
  };
}

export function areAnyLightsLit(state: DuendesPersistedState): boolean {
  if (state.fireLit) return true;
  return Object.values(state.lanternsLit).some(Boolean);
}

export function getNextDuendeGreeting(
  spot: DuendeSpotDefinition,
  interactionCount: number
): string {
  if (!spot.greetings.length) return '¡Hola viajero!';
  const safeIndex = Math.abs(Math.floor(interactionCount)) % spot.greetings.length;
  return spot.greetings[safeIndex];
}

export function shouldShowDuendesOnPath(pathname: string): boolean {
  if (!pathname) return true;
  const normalized = pathname.trim().toLowerCase();
  return !normalized.startsWith('/admin');
}

export function serializeDuendeState(state: DuendesPersistedState): string {
  return JSON.stringify({
    discoveredIds: state.discoveredIds,
    fireLit: state.fireLit,
    lanternsLit: state.lanternsLit,
    splashCount: state.splashCount,
  });
}

export type DuendeRoamMood = 'walking' | 'playing' | 'warming' | 'splashing';

export interface RoamingDuende {
  id: string;
  name: string;
  hat: 'red' | 'green' | 'orange' | 'purple' | 'blue' | 'pink' | 'gold';
  xPercent: number;
  targetXPercent: number;
  yOffsetPx: number;
  facing: 'left' | 'right';
  mood: DuendeRoamMood;
  holding: 'none' | 'lantern';
  partnerId: string | null;
  chatter: string | null;
}

export const DUENDE_PEER_BANTER: readonly string[] = [
  '¡Chócalas amigo!',
  '¿Vamos a la fogata?',
  '¡Prende tu linterna!',
  '¡Qué rica la laguna!',
  '¡Jugamos al escondite!',
  '¡Mira qué vista del volcán!',
];

export function createInitialRoamingDuendes(): RoamingDuende[] {
  return [
    {
      id: 'chispa',
      name: 'Chispa',
      hat: 'gold',
      xPercent: 34,
      targetXPercent: 52,
      yOffsetPx: -4,
      facing: 'right',
      mood: 'walking',
      holding: 'lantern',
      partnerId: null,
      chatter: null,
    },
    {
      id: 'musgo',
      name: 'Musgo',
      hat: 'green',
      xPercent: 56,
      targetXPercent: 42,
      yOffsetPx: 2,
      facing: 'left',
      mood: 'walking',
      holding: 'none',
      partnerId: null,
      chatter: null,
    },
    {
      id: 'brisa',
      name: 'Brisa',
      hat: 'pink',
      xPercent: 72,
      targetXPercent: 60,
      yOffsetPx: -2,
      facing: 'left',
      mood: 'walking',
      holding: 'none',
      partnerId: null,
      chatter: null,
    },
  ];
}

const WAYPOINTS_PERCENT = [18, 30, 44, 52, 63, 74, 83];

export function stepRoamingDuendes(
  duendes: readonly RoamingDuende[],
  tick: number
): RoamingDuende[] {
  // 1. Move each duende smoothly toward its waypoint or pick a fresh one
  const moved: RoamingDuende[] = duendes.map((d, idx) => {
    let targetX = d.targetXPercent;
    const dist = targetX - d.xPercent;
    let nextX = d.xPercent;
    let facing = d.facing;

    if (Math.abs(dist) <= 2) {
      const nextWpIndex = (tick * 3 + idx * 5 + 1) % WAYPOINTS_PERCENT.length;
      targetX = WAYPOINTS_PERCENT[nextWpIndex];
    } else {
      const stepSize = dist > 0 ? Math.min(8, dist) : Math.max(-8, dist);
      nextX = Math.max(12, Math.min(86, d.xPercent + stepSize));
      facing = stepSize >= 0 ? 'right' : 'left';
    }

    const baseMood: DuendeRoamMood =
      nextX <= 34 ? 'warming' : nextX >= 76 ? 'splashing' : 'walking';

    const yOffsetPx = ((tick + idx) % 3) * 3 - 4;

    return {
      ...d,
      xPercent: nextX,
      targetXPercent: targetX,
      yOffsetPx,
      facing,
      mood: baseMood,
      partnerId: null as string | null,
      chatter: null as string | null,
    };
  });

  // 2. Pair nearby duendes so they greet and play together freely
  for (let i = 0; i < moved.length; i++) {
    if (moved[i].partnerId) continue;
    for (let j = i + 1; j < moved.length; j++) {
      if (moved[j].partnerId) continue;
      if (Math.abs(moved[i].xPercent - moved[j].xPercent) <= 12) {
        const a = moved[i];
        const b = moved[j];
        const aLeftOfB = a.xPercent <= b.xPercent;
        const phraseA = DUENDE_PEER_BANTER[(tick + i) % DUENDE_PEER_BANTER.length];
        const phraseB = DUENDE_PEER_BANTER[(tick + j + 2) % DUENDE_PEER_BANTER.length];

        moved[i] = {
          ...a,
          facing: aLeftOfB ? 'right' : 'left',
          mood: 'playing',
          partnerId: b.id,
          chatter: tick % 2 === 0 ? phraseA : null,
        };
        moved[j] = {
          ...b,
          facing: aLeftOfB ? 'left' : 'right',
          mood: 'playing',
          partnerId: a.id,
          chatter: tick % 2 === 1 ? phraseB : null,
        };
        break;
      }
    }
  }

  return moved;
}

export function gatherRoamingDuendesNear(
  duendes: readonly RoamingDuende[],
  focusXPercent: number
): RoamingDuende[] {
  const clampedCenter = Math.max(16, Math.min(82, focusXPercent));
  return duendes.map((d, idx) => {
    const offset = (idx - 1) * 7;
    const nextTarget = Math.max(14, Math.min(86, clampedCenter + offset));
    return {
      ...d,
      targetXPercent: nextTarget,
      facing: nextTarget >= d.xPercent ? 'right' : 'left',
      mood: 'playing',
    };
  });
}

export function resolveBubbleVerticalPlacement(viewportTopPx: number): 'above' | 'below' {
  return viewportTopPx < 220 ? 'below' : 'above';
}

/* -------------------------------------------------------------------------- */
/*  Full-Viewport Free-Roaming Swarm, Real Rappelling & Cursor Collision      */
/* -------------------------------------------------------------------------- */

export const MIN_DUENDE_COUNT = 2;
export const MAX_DUENDE_COUNT = 20;
export const DEFAULT_DUENDE_COUNT = 8;
export const DUENDES_SETTINGS_KEY = 'narino_tribu_duendes_panel_v1';

export type DuendeHatColor = 'red' | 'green' | 'orange' | 'purple' | 'blue' | 'pink' | 'gold';

export type DuendeActivityMode = 'free' | 'fire' | 'rappel' | 'river' | 'camp' | 'party';

export type DuendeActorState =
  | 'running'
  | 'idle'
  | 'rappel_climb'
  | 'rappel_descend'
  | 'bathing'
  | 'campfire'
  | 'camping'
  | 'party'
  | 'scared';

export type DuendeBadge = 'heart' | 'smile' | 'sparkle' | 'alert' | null;

export interface DuendeZonesState {
  camp: boolean;
  fire: boolean;
  river: boolean;
  rappel: boolean;
}

export interface DuendePanelConfig {
  count: number;
  zones: DuendeZonesState;
  expanded: boolean;
}

export interface DuendeZoneLayout {
  width: number;
  height: number;
  campX: number;
  campY: number;
  fireX: number;
  fireY: number;
  riverX: number;
  riverY: number;
  riverRx: number;
  riverRy: number;
  rappelWallX: number;
  rappelTopY: number;
  rappelBottomY: number;
}

export interface DuendeActor {
  id: string;
  name: string;
  hat: DuendeHatColor;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  facing: 'left' | 'right';
  state: DuendeActorState;
  stateTimer: number;
  scaredCooldown: number;
  peerCooldown: number;
  ropeAnchorX: number;
  ropeAnchorY: number;
  ropePhase: number;
  ropeSwingX: number;
  ropeSpeed: number;
  holding: 'none' | 'stick' | 'lantern';
  badge: DuendeBadge;
  badgeTimer: number;
  chatter: string | null;
  chatterTimer: number;
  hopPhase: number;
  inWater: boolean;
}

const SWARM_HATS: readonly DuendeHatColor[] = [
  'red',
  'green',
  'orange',
  'purple',
  'blue',
  'pink',
  'gold',
];

const SWARM_NAMES: readonly string[] = [
  'Chispa',
  'Musgo',
  'Brisa',
  'Niebla',
  'Rocío',
  'Cuyito',
  'Canela',
  'Senda',
  'Lucero',
  'Pino',
  'Fraile',
  'Lluvia',
  'Solcito',
  'Aroma',
  'Cumbre',
  'Trébol',
  'Nube',
  'Viento',
  'Coral',
  'Chirimoya',
];

export const SWARM_GREETINGS: readonly string[] = [
  '¡Hola viajero! Aquí corriendo libres por Nariño.',
  '¡Uy, casi me atrapas con tu hongo!',
  '¡Vamos al río a echarnos un chapuzón!',
  '¡La cuerda de rapel está buenísima!',
  '¡Prendamos la fogata para asar malvaviscos!',
  '¡Qué alegría verte explorando la montaña!',
];

export const SWARM_PEER_BANTER: readonly string[] = [
  '¡Chócalas!',
  '¡Qué vista!',
  '¡Al río!',
  '¡A rapelar!',
  '¡Fogata!',
  '¡Yuju!',
];

export function clampDuendeCount(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DUENDE_COUNT;
  return Math.max(MIN_DUENDE_COUNT, Math.min(MAX_DUENDE_COUNT, Math.round(value)));
}

export function createDefaultPanelConfig(savedJson?: string | null): DuendePanelConfig {
  const defaults: DuendePanelConfig = {
    count: DEFAULT_DUENDE_COUNT,
    zones: {
      camp: true,
      fire: true,
      river: true,
      rappel: true,
    },
    expanded: false,
  };

  if (!savedJson || typeof savedJson !== 'string') return defaults;

  try {
    const parsed = JSON.parse(savedJson) as Partial<DuendePanelConfig> | null;
    if (!parsed || typeof parsed !== 'object') return defaults;
    const z = parsed.zones;
    return {
      count: typeof parsed.count === 'number' ? clampDuendeCount(parsed.count) : defaults.count,
      zones: {
        camp: typeof z?.camp === 'boolean' ? z.camp : true,
        fire: typeof z?.fire === 'boolean' ? z.fire : true,
        river: typeof z?.river === 'boolean' ? z.river : true,
        rappel: typeof z?.rappel === 'boolean' ? z.rappel : true,
      },
      expanded: typeof parsed.expanded === 'boolean' ? parsed.expanded : false,
    };
  } catch {
    return defaults;
  }
}

export function serializePanelConfig(config: DuendePanelConfig): string {
  return JSON.stringify({
    count: clampDuendeCount(config.count),
    zones: config.zones,
    expanded: config.expanded,
  });
}

export function getDefaultZoneLayout(width: number, height: number): DuendeZoneLayout {
  const w = Math.max(320, width);
  const h = Math.max(420, height);
  const compact = w < 640;
  const floorY = h - (compact ? 84 : 42);

  return {
    width: w,
    height: h,
    campX: compact ? w * 0.2 : Math.max(215, w * 0.17),
    campY: floorY,
    fireX: compact ? w * 0.45 : Math.max(345, w * 0.28),
    fireY: floorY,
    riverX: compact ? w * 0.72 : Math.min(w - 280, w * 0.63),
    riverY: floorY - 2,
    riverRx: compact ? 58 : 78,
    riverRy: compact ? 15 : 19,
    rappelWallX: w - (compact ? 18 : 26),
    rappelTopY: compact ? 76 : 92,
    rappelBottomY: h - (compact ? 118 : 96),
  };
}

function createActor(index: number, layout: DuendeZoneLayout): DuendeActor {
  const id = `duende-${index + 1}`;
  const hat = SWARM_HATS[index % SWARM_HATS.length];
  const name = SWARM_NAMES[index % SWARM_NAMES.length];
  const padX = 56;
  const minY = 96;
  const maxY = Math.max(minY + 100, layout.height - 135);
  const usableW = Math.max(120, layout.width - padX * 2);
  const fracX = ((index * 0.6180339) % 1);
  const fracY = (((index * 0.381966) + 0.17) % 1);
  const x = padX + fracX * usableW;
  const y = minY + fracY * (maxY - minY);
  const targetX = padX + ((fracX + 0.37) % 1) * usableW;
  const targetY = minY + ((fracY + 0.41) % 1) * (maxY - minY);
  const speed = 78 + (index % 4) * 18;
  const angle = Math.atan2(targetY - y, targetX - x);

  return {
    id,
    name,
    hat,
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    targetX,
    targetY,
    facing: Math.cos(angle) >= 0 ? 'right' : 'left',
    state: 'running',
    stateTimer: 3.5 + (index % 5) * 1.4,
    scaredCooldown: 0,
    peerCooldown: 1 + (index % 3) * 0.8,
    ropeAnchorX: layout.rappelWallX,
    ropeAnchorY: layout.rappelTopY + (index % 4) * 14,
    ropePhase: index * 1.1,
    ropeSwingX: 0,
    ropeSpeed: 46 + (index % 3) * 12,
    holding: index % 4 === 0 ? 'lantern' : index % 5 === 1 ? 'stick' : 'none',
    badge: index % 3 === 0 ? 'smile' : null,
    badgeTimer: index % 3 === 0 ? 2.5 : 0,
    chatter: null,
    chatterTimer: 0,
    hopPhase: index * 0.9,
    inWater: false,
  };
}

export function createDuendeSwarm(count: number, layout: DuendeZoneLayout): DuendeActor[] {
  const safeCount = clampDuendeCount(count);
  const actors = Array.from({ length: safeCount }, (_, i) => createActor(i, layout));

  // Ensure one duende starts rappelling right away so the user sees genuine rope rappelling immediately
  if (actors.length >= 2) {
    const r = actors[1];
    r.state = 'rappel_descend';
    r.x = layout.rappelWallX - 24;
    r.y = layout.rappelTopY + 56;
    r.ropeAnchorX = layout.rappelWallX;
    r.ropeAnchorY = layout.rappelTopY;
    r.vx = 0;
    r.vy = r.ropeSpeed;
    r.facing = 'left';
    r.badge = 'sparkle';
    r.badgeTimer = 4;
    r.inWater = false;
  }

  // Ensure one duende starts inside the pond for lively atmosphere
  if (actors.length >= 4) {
    const b = actors[3];
    b.state = 'bathing';
    b.x = layout.riverX - 20;
    b.y = layout.riverY;
    b.targetX = b.x;
    b.targetY = b.y;
    b.vx = 0;
    b.vy = 0;
    b.inWater = true;
    b.badge = 'smile';
    b.badgeTimer = 4;
    b.stateTimer = 8;
  }

  return actors;
}

export function resizeDuendeSwarm(
  actors: readonly DuendeActor[],
  nextCount: number,
  layout: DuendeZoneLayout
): DuendeActor[] {
  const safeCount = clampDuendeCount(nextCount);
  if (safeCount === actors.length) return actors.slice();
  if (safeCount < actors.length) return actors.slice(0, safeCount);

  const next = actors.slice();
  for (let i = actors.length; i < safeCount; i++) {
    next.push(createActor(i, layout));
  }
  return next;
}

export function applyDuendeActivityCommand(
  actors: readonly DuendeActor[],
  mode: DuendeActivityMode,
  layout: DuendeZoneLayout
): DuendeActor[] {
  return actors.map((actor, idx) => {
    const a: DuendeActor = {
      ...actor,
      chatter: null,
      chatterTimer: 0,
      scaredCooldown: 0,
    };

    if (mode === 'fire') {
      const spread = (idx - (actors.length - 1) / 2) * 26;
      const ringAngle = (idx / Math.max(1, actors.length)) * Math.PI;
      a.state = 'campfire';
      a.targetX = Math.max(36, Math.min(layout.width - 42, layout.fireX + Math.cos(ringAngle) * Math.min(90, Math.abs(spread) + 32)));
      a.targetY = layout.fireY + ((idx % 2) * 10 - 6);
      a.holding = idx % 2 === 0 ? 'stick' : 'lantern';
      a.inWater = false;
      a.badge = 'sparkle';
      a.badgeTimer = 2.6;
      a.stateTimer = 10;
      return a;
    }

    if (mode === 'camp') {
      const offset = ((idx % 5) - 2) * 26;
      a.state = 'camping';
      a.targetX = Math.max(34, Math.min(layout.width - 40, layout.campX + offset));
      a.targetY = layout.campY + ((idx % 3) - 1) * 8;
      a.holding = idx % 3 === 0 ? 'lantern' : 'none';
      a.inWater = false;
      a.badge = 'smile';
      a.badgeTimer = 2.5;
      a.stateTimer = 9;
      return a;
    }

    if (mode === 'river') {
      const slotCount = Math.max(1, actors.length);
      const frac = slotCount === 1 ? 0.5 : idx / (slotCount - 1);
      const offsetX = (frac - 0.5) * layout.riverRx * 1.45;
      const offsetY = ((idx % 3) - 1) * (layout.riverRy * 0.45);
      a.state = 'bathing';
      a.targetX = Math.max(40, Math.min(layout.width - 40, layout.riverX + offsetX));
      a.targetY = layout.riverY + offsetY;
      a.badge = idx % 2 === 0 ? 'heart' : 'smile';
      a.badgeTimer = 3.5;
      a.stateTimer = 11;
      a.holding = 'none';
      return a;
    }

    if (mode === 'rappel') {
      const colOffset = (idx % 3) * 18;
      a.state = 'rappel_climb';
      a.ropeAnchorX = layout.rappelWallX - (idx % 2) * 6;
      a.ropeAnchorY = layout.rappelTopY + (idx % 4) * 10;
      a.targetX = a.ropeAnchorX - 20 - colOffset * 0.35;
      a.targetY = a.ropeAnchorY + 26 + Math.min(idx * 26, Math.max(60, layout.rappelBottomY - layout.rappelTopY - 120));
      a.inWater = false;
      a.badge = 'sparkle';
      a.badgeTimer = 2.5;
      a.stateTimer = 12;
      a.ropeSwingX = 0;
      return a;
    }

    if (mode === 'party') {
      const padX = 54;
      const usableW = Math.max(100, layout.width - padX * 2);
      const minY = 100;
      const maxY = Math.max(minY + 120, layout.height - 130);
      a.state = 'party';
      a.targetX = padX + (((idx * 0.31) + 0.1) % 1) * usableW;
      a.targetY = minY + (((idx * 0.47) + 0.15) % 1) * (maxY - minY);
      a.badge = idx % 2 === 0 ? 'heart' : 'sparkle';
      a.badgeTimer = 5;
      a.stateTimer = 10;
      a.inWater = false;
      a.holding = idx % 2 === 0 ? 'lantern' : 'none';
      return a;
    }

    // Free roaming
    a.state = 'running';
    a.inWater = false;
    a.stateTimer = 2.5 + (idx % 4);
    return a;
  });
}

export function applyCursorRepel(
  actors: readonly DuendeActor[],
  cursorX: number,
  cursorY: number,
  radiusPx = 76
): { nextActors: DuendeActor[]; collidedIds: string[] } {
  const collidedIds: string[] = [];
  const nextActors = actors.map((actor) => {
    const dx = actor.x - cursorX;
    const dy = actor.y - cursorY;
    const distSq = dx * dx + dy * dy;

    if (distSq > radiusPx * radiusPx || actor.scaredCooldown > 0) {
      return actor;
    }

    const dist = Math.sqrt(distSq) || 1;
    const nx = dx / dist;
    const ny = dy / dist;
    collidedIds.push(actor.id);

    // Rappelling duendes swing wildly along their rope when bumped by the cursor!
    if (actor.state === 'rappel_descend') {
      return {
        ...actor,
        ropeSwingX: Math.max(-44, Math.min(26, actor.ropeSwingX + nx * 28)),
        badge: 'alert' as DuendeBadge,
        badgeTimer: 1.4,
        scaredCooldown: 0.35,
        chatter: '¡Whoa!',
        chatterTimer: 1.1,
      };
    }

    const pushSpeed = 240 + (1 - dist / radiusPx) * 120;
    const happyDodge = Math.abs(Math.sin(actor.x + actor.y)) > 0.65;

    return {
      ...actor,
      vx: nx * pushSpeed,
      vy: ny * pushSpeed - 55,
      facing: nx >= 0 ? ('right' as const) : ('left' as const),
      state: 'scared' as DuendeActorState,
      stateTimer: 0.72,
      scaredCooldown: 0.42,
      inWater: false,
      badge: happyDodge ? ('heart' as DuendeBadge) : ('alert' as DuendeBadge),
      badgeTimer: 1.3,
      chatter: happyDodge ? '¡Jiji!' : '¡Uy!',
      chatterTimer: 1.0,
    };
  });

  return { nextActors, collidedIds };
}

function pickRandomWaypoint(
  layout: DuendeZoneLayout,
  seed: number
): { x: number; y: number } {
  const padX = 48;
  const minY = 90;
  const maxY = Math.max(minY + 120, layout.height - 124);
  const s1 = Math.sin(seed * 12.9898) * 43758.5453;
  const s2 = Math.sin(seed * 78.233 + 1.7) * 43758.5453;
  const r1 = s1 - Math.floor(s1);
  const r2 = s2 - Math.floor(s2);
  return {
    x: padX + r1 * Math.max(100, layout.width - padX * 2),
    y: minY + r2 * (maxY - minY),
  };
}

export function stepDuendePhysics(
  actors: readonly DuendeActor[],
  dtSec: number,
  layout: DuendeZoneLayout,
  zones: DuendeZonesState,
  elapsedSec: number
): DuendeActor[] {
  const dt = Math.min(0.05, Math.max(0.001, dtSec));
  const minX = 28;
  const maxX = Math.max(minX + 40, layout.width - 28);
  const minY = 74;
  const maxY = Math.max(minY + 60, layout.height - 76);

  const updated = actors.map((actor, idx) => {
    const a: DuendeActor = { ...actor };
    a.stateTimer = Math.max(0, a.stateTimer - dt);
    a.scaredCooldown = Math.max(0, a.scaredCooldown - dt);
    a.peerCooldown = Math.max(0, a.peerCooldown - dt);
    a.badgeTimer = Math.max(0, a.badgeTimer - dt);
    a.chatterTimer = Math.max(0, a.chatterTimer - dt);
    a.hopPhase += dt * (a.state === 'party' ? 14 : a.state === 'running' || a.state === 'scared' ? 11 : 4.5);

    if (a.badgeTimer <= 0) a.badge = null;
    if (a.chatterTimer <= 0) a.chatter = null;

    // 1. Handle hidden zones gracefully
    if (a.state === 'rappel_climb' || a.state === 'rappel_descend') {
      if (!zones.rappel) {
        a.state = 'running';
        a.inWater = false;
      }
    } else if (a.state === 'bathing' && !zones.river) {
      a.state = 'running';
      a.inWater = false;
    } else if (a.state === 'campfire' && !zones.fire) {
      a.state = 'running';
    } else if (a.state === 'camping' && !zones.camp) {
      a.state = 'running';
    }

    // 2. State machine movement
    if (a.state === 'scared') {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.vx *= Math.pow(0.18, dt);
      a.vy *= Math.pow(0.18, dt);

      if (a.x < minX) {
        a.x = minX;
        a.vx = Math.abs(a.vx) * 0.7;
      } else if (a.x > maxX) {
        a.x = maxX;
        a.vx = -Math.abs(a.vx) * 0.7;
      }
      if (a.y < minY) {
        a.y = minY;
        a.vy = Math.abs(a.vy) * 0.7;
      } else if (a.y > maxY) {
        a.y = maxY;
        a.vy = -Math.abs(a.vy) * 0.7;
      }

      if (a.stateTimer <= 0) {
        const wp = pickRandomWaypoint(layout, elapsedSec * 1.3 + idx * 7.1);
        a.targetX = wp.x;
        a.targetY = wp.y;
        a.state = 'running';
        a.stateTimer = 3.2 + (idx % 4);
      }
      return a;
    }

    if (a.state === 'rappel_climb') {
      const dx = a.targetX - a.x;
      const dy = a.targetY - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 16) {
        a.state = 'rappel_descend';
        a.ropeAnchorX = layout.rappelWallX;
        a.ropeAnchorY = layout.rappelTopY + (idx % 3) * 10;
        a.x = a.ropeAnchorX - 24;
        a.y = Math.max(a.ropeAnchorY + 28, a.y);
        a.ropeSwingX = 0;
        a.facing = 'left';
        a.badge = 'sparkle';
        a.badgeTimer = 2.4;
        a.inWater = false;
      } else {
        const speed = 185;
        a.vx = (dx / dist) * speed;
        a.vy = (dy / dist) * speed;
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.facing = a.vx >= 0 ? 'right' : 'left';
      }
      return a;
    }

    if (a.state === 'rappel_descend') {
      a.ropePhase += dt * 3.1;
      a.ropeSwingX *= Math.pow(0.28, dt);
      const naturalSway = Math.sin(a.ropePhase) * 9;
      a.ropeAnchorX = layout.rappelWallX;
      a.x = Math.max(minX, Math.min(layout.width - 18, a.ropeAnchorX - 26 + naturalSway + a.ropeSwingX));
      a.y += a.ropeSpeed * dt;
      a.facing = 'left';
      a.inWater = false;

      if (Math.sin(a.ropePhase * 2.2) > 0.92 && a.badgeTimer <= 0) {
        a.badge = 'sparkle';
        a.badgeTimer = 0.8;
      }

      if (a.y >= layout.rappelBottomY) {
        // Landed at bottom of cliff: detach cleanly and leap away happily
        a.state = 'running';
        a.y = layout.rappelBottomY - 6;
        a.targetX = layout.width * 0.45 - (idx % 3) * 90;
        a.targetY = layout.height * 0.55;
        a.vx = -110;
        a.vy = -80;
        a.facing = 'left';
        a.badge = 'heart';
        a.badgeTimer = 2.2;
        a.chatter = '¡Wuju, bajé!';
        a.chatterTimer = 1.6;
        a.stateTimer = 4.5 + (idx % 3);
      }
      return a;
    }

    if (a.state === 'bathing' || a.state === 'campfire' || a.state === 'camping') {
      const dx = a.targetX - a.x;
      const dy = a.targetY - a.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 10) {
        const speed = a.state === 'bathing' ? 145 : 130;
        a.vx = (dx / dist) * speed;
        a.vy = (dy / dist) * speed;
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.facing = a.vx >= 0 ? 'right' : 'left';
        a.inWater = false;
      } else {
        a.vx = 0;
        a.vy = 0;
        if (a.state === 'bathing') {
          a.inWater = true;
          a.x = a.targetX + Math.sin(elapsedSec * 1.4 + idx) * 2.5;
          a.y = a.targetY + Math.cos(elapsedSec * 2.1 + idx) * 1.2;
        } else if (a.state === 'campfire') {
          a.inWater = false;
          a.facing = a.x <= layout.fireX ? 'right' : 'left';
        } else {
          a.inWater = false;
        }
      }

      if (a.stateTimer <= 0) {
        const wp = pickRandomWaypoint(layout, elapsedSec * 2.1 + idx * 5.7);
        a.targetX = wp.x;
        a.targetY = wp.y;
        a.state = 'running';
        a.inWater = false;
        a.stateTimer = 3.5 + (idx % 4) * 1.2;
      }
      return a;
    }

    // Running or Party mode: roam freely across the entire viewport!
    const speed = a.state === 'party' ? 175 : 98 + (idx % 4) * 16;
    const dx = a.targetX - a.x;
    const dy = a.targetY - a.y;
    const dist = Math.hypot(dx, dy);
    a.inWater = false;

    if (dist <= 20 || a.stateTimer <= 0) {
      // Decide next playful destination spontaneously
      const roll = Math.abs(Math.sin(elapsedSec * 0.9 + idx * 3.7));
      if (a.state === 'running' && zones.rappel && roll > 0.88) {
        a.state = 'rappel_climb';
        a.ropeAnchorX = layout.rappelWallX;
        a.ropeAnchorY = layout.rappelTopY + (idx % 3) * 12;
        a.targetX = a.ropeAnchorX - 24;
        a.targetY = a.ropeAnchorY + 26;
        a.stateTimer = 10;
        return a;
      }
      if (a.state === 'running' && zones.river && roll < 0.14) {
        a.state = 'bathing';
        a.targetX = layout.riverX + (Math.sin(idx * 2.4) * layout.riverRx * 0.6);
        a.targetY = layout.riverY + (Math.cos(idx * 1.9) * layout.riverRy * 0.35);
        a.badge = 'smile';
        a.badgeTimer = 2.6;
        a.stateTimer = 6.5;
        return a;
      }
      if (a.state === 'running' && zones.fire && roll >= 0.14 && roll < 0.24) {
        a.state = 'campfire';
        a.targetX = layout.fireX + (idx % 2 === 0 ? -36 : 36);
        a.targetY = layout.fireY;
        a.stateTimer = 5.5;
        return a;
      }

      const wp = pickRandomWaypoint(layout, elapsedSec * 1.7 + idx * 11.3);
      a.targetX = wp.x;
      a.targetY = wp.y;
      a.stateTimer = a.state === 'party' ? 1.8 : 3.2 + (idx % 4) * 0.9;
    } else {
      a.vx = (dx / dist) * speed;
      a.vy = (dy / dist) * speed;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      if (Math.abs(a.vx) > 6) {
        a.facing = a.vx >= 0 ? 'right' : 'left';
      }
    }

    // Bounce gently off viewport edges
    a.x = Math.max(minX, Math.min(maxX, a.x));
    a.y = Math.max(minY, Math.min(maxY, a.y));

    if (a.state === 'party' && a.badgeTimer <= 0) {
      a.badge = idx % 2 === 0 ? 'heart' : 'sparkle';
      a.badgeTimer = 2.2;
    }

    return a;
  });

  // 3. Peer-to-peer playful greetings when running duendes meet each other
  for (let i = 0; i < updated.length; i++) {
    const a = updated[i];
    if (a.peerCooldown > 0 || a.state === 'rappel_descend' || a.state === 'scared') continue;
    for (let j = i + 1; j < updated.length; j++) {
      const b = updated[j];
      if (b.peerCooldown > 0 || b.state === 'rappel_descend' || b.state === 'scared') continue;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist <= 52) {
        const banter = SWARM_PEER_BANTER[Math.floor(elapsedSec + i + j) % SWARM_PEER_BANTER.length];
        a.badge = (i + j) % 2 === 0 ? 'heart' : 'smile';
        b.badge = 'smile';
        a.badgeTimer = 2.0;
        b.badgeTimer = 2.0;
        a.chatter = banter;
        a.chatterTimer = 1.6;
        a.peerCooldown = 4.2;
        b.peerCooldown = 4.2;
        break;
      }
    }
  }

  return updated;
}

