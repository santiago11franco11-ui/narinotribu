/**
 * Pure, deterministic motion calculations for 3D main-event cards and
 * mobile/touch ambient + gyroscope + scroll parallax effects.
 * Decoupled from React/DOM so every formula is unit-testable via node:test.
 */

export interface FlyerTiltState {
  rx: number;
  ry: number;
  gx: number;
  gy: number;
  floatY: number;
}

export interface SecondaryCardOffset {
  xPercent: number;
  yPx: number;
  scale: number;
  rotDeg: number;
  opacity: number;
}

export interface GyroInput {
  beta: number | null; // Front-back tilt [-180, 180], resting upright ~45 deg
  gamma: number | null; // Left-right tilt [-90, 90]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes an organic, smooth 3D tilt + golden glare sweep + micro-float
 * for the active main-event poster when no desktop mouse is hovering it
 * (especially on mobile/touch devices, where hover events do not exist).
 *
 * When valid device gyroscope readings are provided, blends them smoothly
 * on top of subtle breathing motion so real phones react to hand tilt too.
 */
export function computeAmbientFlyerTilt(
  elapsedSec: number,
  options?: {
    isCompactViewport?: boolean;
    gyro?: GyroInput | null;
    reducedMotion?: boolean;
  }
): FlyerTiltState {
  if (options?.reducedMotion) {
    return { rx: 0, ry: 0, gx: 50, gy: 50, floatY: 0 };
  }

  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const compact = Boolean(options?.isCompactViewport);

  // Smooth Lissajous wave so tilt & golden glare glide continuously without repeating robotically
  const waveX = Math.sin(t * 0.95);
  const waveY = Math.cos(t * 0.72 + 0.6);
  const maxAngle = compact ? 6.2 : 4.2;

  let rx = waveY * (maxAngle * 0.78);
  let ry = waveX * maxAngle;
  let gx = 50 + waveX * (compact ? 32 : 24);
  let gy = 50 - waveY * (compact ? 26 : 20);
  const floatY = Math.sin(t * 1.15) * (compact ? 4.5 : 3.2);

  // Blend real phone gyroscope tilt if available
  const gyro = options?.gyro;
  if (gyro && typeof gyro.gamma === 'number' && Number.isFinite(gyro.gamma)) {
    const gammaNorm = clamp(gyro.gamma / 30, -1, 1);
    const betaBase = typeof gyro.beta === 'number' && Number.isFinite(gyro.beta) ? gyro.beta - 45 : 0;
    const betaNorm = clamp(betaBase / 30, -1, 1);

    ry = clamp(ry * 0.35 + gammaNorm * 8.5, -10, 10);
    rx = clamp(rx * 0.35 - betaNorm * 7.5, -9, 9);
    gx = clamp(50 + gammaNorm * 38, 10, 90);
    gy = clamp(50 + betaNorm * 34, 12, 88);
  }

  return {
    rx: round2(rx),
    ry: round2(ry),
    gx: Math.round(clamp(gx, 8, 92)),
    gy: Math.round(clamp(gy, 10, 90)),
    floatY: round2(floatY),
  };
}

/**
 * Computes responsive stacked-card geometry for the prev/next posters in TiltFlyer.
 * Keeps side peek generous on desktop while preventing horizontal overflow on narrow phones
 * (360–430px), and applies gentle counter-breathing motion so the whole deck feels alive.
 */
export function computeSecondaryCardOffset(input: {
  slot: 'prev' | 'next';
  isHovered: boolean;
  dragProgress: number;
  isCompactViewport: boolean;
  ambientSec?: number;
  reducedMotion?: boolean;
}): SecondaryCardOffset {
  const dir = input.slot === 'next' ? 1 : -1;
  const dragPromote = clamp(Number(input.dragProgress) || 0, 0, 1);
  const compact = input.isCompactViewport;
  const ambientWave =
    !input.reducedMotion && typeof input.ambientSec === 'number' && Number.isFinite(input.ambientSec)
      ? Math.sin(input.ambientSec * 0.95 + (dir > 0 ? 0.5 : -0.5))
      : 0;

  // Compact phones use a slightly tighter horizontal offset so rotated cards never trigger x-overflow
  const restingX = compact ? 11.5 : 15.5;
  const hoverX = compact ? 14.5 : 21;
  const baseX = input.isHovered
    ? dir * hoverX
    : dir * (restingX - dragPromote * (compact ? 3.5 : 5)) + ambientWave * (compact ? 1.1 : 0.7);

  const baseY = input.isHovered
    ? -5
    : 8 - dragPromote * 8 + ambientWave * (dir > 0 ? 2.4 : -2.4);

  const baseScale = input.isHovered
    ? compact
      ? 0.93
      : 0.93
    : (compact ? 0.91 : 0.9) + dragPromote * 0.07;

  const baseRot = input.isHovered
    ? dir * (compact ? 4.8 : 6)
    : dir * ((compact ? 3.2 : 4) - dragPromote * 1.8) + ambientWave * 0.75;

  return {
    xPercent: round2(baseX),
    yPx: round2(baseY),
    scale: round2(baseScale),
    rotDeg: round2(baseRot),
    opacity: input.isHovered ? 0.76 : 0.92,
  };
}

/**
 * Computes live 3D tilt + glare during horizontal touch/mouse drag on the active flyer
 * so swiping events on mobile feels physical and luminous.
 */
export function computeDragFlyerTilt(dragX: number, maxDragPx: number = 180): {
  rotateZ: number;
  ry: number;
  rx: number;
  gx: number;
  gy: number;
  translateY: number;
} {
  const clamped = clamp(dragX, -maxDragPx, maxDragPx);
  const ratio = clamped / Math.max(1, maxDragPx);
  return {
    rotateZ: round2(clamped * 0.042),
    ry: round2(ratio * 10),
    rx: round2(Math.abs(ratio) * -2.5),
    gx: Math.round(clamp(50 + ratio * 38, 10, 90)),
    gy: Math.round(clamp(46 + Math.abs(ratio) * 14, 15, 85)),
    translateY: round2(Math.abs(clamped) * 0.04),
  };
}

/**
 * Computes continuous parallax offset (px, py) for AndeanCanvas background patterns
 * combining pointer position, scroll depth, and organic mobile drift so animated
 * background motifs move fluidly on touch screens without a mouse cursor.
 */
export function computeCanvasParallax(input: {
  pointerX: number; // 0..1
  pointerY: number; // 0..1
  scrollY: number;
  phase: number;
  isTouchDevice: boolean;
  reducedMotion?: boolean;
}): { px: number; py: number } {
  if (input.reducedMotion) {
    return { px: 0, py: 0 };
  }

  const pointerOffsetX = (clamp(input.pointerX, 0, 1) - 0.5) * 32;
  const pointerOffsetY = (clamp(input.pointerY, 0, 1) - 0.5) * 22;

  const scrollWaveX = Math.sin(input.scrollY * 0.0025) * 14;
  const scrollOffsetY = clamp(-(input.scrollY * 0.035), -42, 42);

  if (input.isTouchDevice) {
    const driftX = Math.sin(input.phase * 0.65) * 16;
    const driftY = Math.cos(input.phase * 0.52) * 11;
    return {
      px: round2(pointerOffsetX * 0.45 + driftX + scrollWaveX * 0.65),
      py: round2(pointerOffsetY * 0.45 + driftY + scrollOffsetY * 0.5),
    };
  }

  return {
    px: round2(pointerOffsetX + scrollWaveX * 0.25),
    py: round2(pointerOffsetY + scrollOffsetY * 0.25),
  };
}
