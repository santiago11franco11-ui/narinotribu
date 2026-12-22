import type { BackgroundPatternId } from '../types/tribu';

const KAPPA = 0.55228475;

/**
 * Traces a mathematically G1-continuous inward spiral ("churo") using shrinking
 * quarter-turn cubic Bézier arcs, starting tangent to the incoming curve.
 */
function traceCurl(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  startAngle: number,
  initialRadius: number,
  dir: 1 | -1,
  quarterTurns: number,
  decay = 0.74
) {
  let x = startX;
  let y = startY;
  let angle = startAngle;
  let r = initialRadius;

  for (let q = 0; q < quarterTurns; q++) {
    const tx = Math.cos(angle);
    const ty = Math.sin(angle);
    const nx = -dir * ty;
    const ny = dir * tx;

    const cx = x + nx * r;
    const cy = y + ny * r;

    const nextAngle = angle + dir * (Math.PI / 2);
    const ntx = Math.cos(nextAngle);
    const nty = Math.sin(nextAngle);
    const nnx = -dir * nty;
    const nny = dir * ntx;

    const ex = cx - nnx * r;
    const ey = cy - nny * r;

    const cp1x = x + tx * (r * KAPPA);
    const cp1y = y + ty * (r * KAPPA);
    const cp2x = ex - ntx * (r * KAPPA);
    const cp2y = ey - nty * (r * KAPPA);

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, ex, ey);

    x = ex;
    y = ey;
    angle = nextAngle;
    r *= decay;
  }
}

/* -------------------------------------------------------------------------- */
/* 1. CHUROS DEL VIENTO                                                       */
/* -------------------------------------------------------------------------- */

interface WindChuroSpec {
  nx: number;
  ny: number;
  scale: number;
  rotation: number;
  flipX: 1 | -1;
  flipY: 1 | -1;
  variant: 'double-s' | 'gust-curl' | 'long-wave';
  opacity: number;
  phaseOffset: number;
  depth: number;
}

interface WindLeafSpec {
  nx: number;
  ny: number;
  scale: number;
  rotation: number;
  opacity: number;
  phaseOffset: number;
  depth: number;
}

const WIND_CHUROS: WindChuroSpec[] = [
  { nx: 0.13, ny: 0.14, scale: 1.08, rotation: 0.08, flipX: 1, flipY: 1, variant: 'double-s', opacity: 0.2, phaseOffset: 0.2, depth: 0.9 },
  { nx: 0.36, ny: 0.11, scale: 0.78, rotation: -0.06, flipX: 1, flipY: -1, variant: 'gust-curl', opacity: 0.15, phaseOffset: 1.4, depth: 0.55 },
  { nx: 0.84, ny: 0.13, scale: 1.12, rotation: -0.1, flipX: -1, flipY: 1, variant: 'double-s', opacity: 0.2, phaseOffset: 2.3, depth: 0.95 },
  { nx: 0.09, ny: 0.43, scale: 0.96, rotation: 0.14, flipX: 1, flipY: 1, variant: 'gust-curl', opacity: 0.18, phaseOffset: 3.1, depth: 0.8 },
  { nx: 0.48, ny: 0.37, scale: 1.15, rotation: -0.04, flipX: 1, flipY: 1, variant: 'long-wave', opacity: 0.12, phaseOffset: 4.0, depth: 0.45 },
  { nx: 0.9, ny: 0.46, scale: 1.02, rotation: -0.12, flipX: -1, flipY: -1, variant: 'double-s', opacity: 0.18, phaseOffset: 5.1, depth: 0.85 },
  { nx: 0.15, ny: 0.74, scale: 1.06, rotation: -0.07, flipX: 1, flipY: -1, variant: 'double-s', opacity: 0.19, phaseOffset: 2.7, depth: 0.9 },
  { nx: 0.52, ny: 0.69, scale: 0.92, rotation: 0.06, flipX: -1, flipY: 1, variant: 'gust-curl', opacity: 0.13, phaseOffset: 0.9, depth: 0.5 },
  { nx: 0.85, ny: 0.78, scale: 1.04, rotation: 0.09, flipX: -1, flipY: 1, variant: 'double-s', opacity: 0.19, phaseOffset: 3.9, depth: 0.9 },
  { nx: 0.46, ny: 0.91, scale: 1.05, rotation: 0.02, flipX: 1, flipY: 1, variant: 'long-wave', opacity: 0.15, phaseOffset: 5.7, depth: 0.65 },
];

const WIND_LEAVES: WindLeafSpec[] = [
  { nx: 0.25, ny: 0.21, scale: 0.92, rotation: -0.35, opacity: 0.18, phaseOffset: 0.5, depth: 0.7 },
  { nx: 0.72, ny: 0.23, scale: 0.82, rotation: 0.42, opacity: 0.16, phaseOffset: 1.9, depth: 0.65 },
  { nx: 0.05, ny: 0.56, scale: 0.88, rotation: -0.5, opacity: 0.17, phaseOffset: 2.8, depth: 0.8 },
  { nx: 0.94, ny: 0.63, scale: 0.95, rotation: 0.28, opacity: 0.17, phaseOffset: 4.1, depth: 0.75 },
  { nx: 0.31, ny: 0.87, scale: 0.86, rotation: -0.22, opacity: 0.15, phaseOffset: 5.3, depth: 0.6 },
  { nx: 0.68, ny: 0.89, scale: 0.78, rotation: 0.36, opacity: 0.15, phaseOffset: 1.2, depth: 0.6 },
];

function drawLeafSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  rotation: number,
  alpha: number,
  rgbFill: string,
  rgbStroke: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(-15, 1);
  ctx.quadraticCurveTo(-2, -10, 15, -1);
  ctx.quadraticCurveTo(2, 10, -15, 1);
  ctx.closePath();
  ctx.fillStyle = `rgba(${rgbFill}, ${alpha * 0.28})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(${rgbStroke}, ${alpha * 0.85})`;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-19, 3);
  ctx.quadraticCurveTo(-3, 0, 12, -1);
  ctx.moveTo(-3, 0);
  ctx.lineTo(3, -4);
  ctx.moveTo(-5, 1);
  ctx.lineTo(1, 4);
  ctx.strokeStyle = `rgba(${rgbStroke}, ${alpha * 0.65})`;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

function drawChurosViento(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  for (const spec of WIND_CHUROS) {
    const cx = w * spec.nx + px * spec.depth;
    const cy = h * spec.ny + py * spec.depth;
    const swayX = Math.sin(t * 0.45 + spec.phaseOffset) * 10;
    const swayY = Math.cos(t * 0.38 + spec.phaseOffset * 1.3) * 6;
    const breatheRot = Math.sin(t * 0.32 + spec.phaseOffset) * 0.035;
    const alpha = Math.min(0.55, (spec.opacity + bass * 0.1) * intensityScale);

    ctx.save();
    ctx.translate(cx + swayX, cy + swayY);
    ctx.rotate(spec.rotation + breatheRot);
    ctx.scale(spec.flipX * spec.scale * scaleFactor, spec.flipY * spec.scale * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawRibbonPath = (offsetY: number, curlScale: number, quartersTrim: number) => {
      ctx.beginPath();
      if (spec.variant === 'double-s') {
        const sx = -84;
        const sy = -6 + offsetY;
        const cp1x = -26;
        const cp1y = -38 + offsetY * 0.9;
        const cp2x = 26;
        const cp2y = 40 + offsetY * 0.6;
        const ex = 86;
        const ey = 8 + offsetY * 0.7;

        const leftBackwardAngle = Math.atan2(sy - cp1y, sx - cp1x);
        const rightForwardAngle = Math.atan2(ey - cp2y, ex - cp2x);

        ctx.moveTo(sx, sy);
        traceCurl(ctx, sx, sy, leftBackwardAngle, 31 * curlScale, -1, Math.max(3, 6 - quartersTrim), 0.73);
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, ex, ey);
        traceCurl(ctx, ex, ey, rightForwardAngle, 21 * curlScale, -1, Math.max(2, 5 - quartersTrim), 0.72);
      } else if (spec.variant === 'gust-curl') {
        const sx = -98;
        const sy = 16 + offsetY * 0.8;
        const cp1x = -48;
        const cp1y = -24 + offsetY;
        const cp2x = 14;
        const cp2y = -34 + offsetY * 0.85;
        const ex = 62;
        const ey = -12 + offsetY;
        const endAngle = Math.atan2(ey - cp2y, ex - cp2x);

        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, ex, ey);
        traceCurl(ctx, ex, ey, endAngle, 27 * curlScale, 1, Math.max(3, 6 - quartersTrim), 0.72);
      } else {
        const sx = -118;
        const sy = 8 + offsetY * 0.7;
        const cp1x = -52;
        const cp1y = 26 + offsetY;
        const cp2x = 26;
        const cp2y = -30 + offsetY * 0.9;
        const ex = 94;
        const ey = -4 + offsetY * 0.8;
        const endAngle = Math.atan2(ey - cp2y, ex - cp2x);

        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, ex, ey);
        traceCurl(ctx, ex, ey, endAngle, 19 * curlScale, 1, Math.max(2, 5 - quartersTrim), 0.72);
      }
    };

    drawRibbonPath(0, 1, 0);
    ctx.strokeStyle = `rgba(148, 206, 238, ${alpha * 0.3})`;
    ctx.lineWidth = 4.2;
    ctx.stroke();

    drawRibbonPath(0, 1, 0);
    ctx.strokeStyle = `rgba(176, 224, 246, ${alpha})`;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    drawRibbonPath(-6.5, 0.84, 2);
    ctx.strokeStyle = `rgba(210, 238, 250, ${alpha * 0.56})`;
    ctx.lineWidth = 0.95;
    ctx.stroke();

    ctx.beginPath();
    if (spec.variant === 'double-s') {
      ctx.moveTo(-42, 22);
      ctx.quadraticCurveTo(6, 36, 54, 18);
    } else if (spec.variant === 'gust-curl') {
      ctx.moveTo(-72, 26);
      ctx.quadraticCurveTo(-18, 8, 28, 20);
    } else {
      ctx.moveTo(-64, -12);
      ctx.quadraticCurveTo(0, -24, 58, -12);
    }
    ctx.strokeStyle = `rgba(176, 224, 246, ${alpha * 0.45})`;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.restore();
  }

  for (const leaf of WIND_LEAVES) {
    const lx = w * leaf.nx + px * leaf.depth + Math.sin(t * 0.55 + leaf.phaseOffset) * 9;
    const ly = h * leaf.ny + py * leaf.depth + Math.cos(t * 0.48 + leaf.phaseOffset * 1.1) * 7;
    const tilt = leaf.rotation + Math.sin(t * 0.6 + leaf.phaseOffset) * 0.14;
    const alpha = Math.min(0.48, (leaf.opacity + bass * 0.08) * intensityScale);
    drawLeafSilhouette(ctx, lx, ly, leaf.scale * scaleFactor, tilt, alpha, '155, 212, 240', '182, 226, 246');
  }
}

/* -------------------------------------------------------------------------- */
/* 2. LÍNEAS TOPOGRÁFICAS (original Andean contour lines)                     */
/* -------------------------------------------------------------------------- */

function drawLineasTopograficas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineWidth = 1.15;
  const lines = 9;
  for (let i = 0; i < lines; i++) {
    ctx.beginPath();
    const baseY = h * (0.16 + i * 0.09);
    const alpha = Math.min(0.45, (0.09 + (i === 4 ? 0.04 : 0) + bass * 0.06) * intensityScale);
    ctx.strokeStyle =
      i % 2 === 0 ? `rgba(243, 239, 230, ${alpha})` : `rgba(217, 155, 38, ${alpha})`;
    for (let x = 0; x <= w; x += 24) {
      const ridge =
        Math.sin(x * 0.0045 + i * 0.9 + t * 0.35) * (24 + bass * 28) +
        Math.cos(x * 0.009 - i * 0.5 + px * 0.012) * 13;
      const y = baseY + ridge + py * (i / lines);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 3. CHUROS ANCESTRALES (Pasto / Quillasinga sacred geometric coils)         */
/* -------------------------------------------------------------------------- */

const ANCESTRAL_MOTIFS: {
  nx: number;
  ny: number;
  scale: number;
  kind: 'churo-cosmico' | 'greca' | 'sol-pastos';
  phase: number;
  depth: number;
}[] = [
  { nx: 0.12, ny: 0.17, scale: 1.05, kind: 'churo-cosmico', phase: 0.2, depth: 0.9 },
  { nx: 0.87, ny: 0.18, scale: 1.1, kind: 'sol-pastos', phase: 1.3, depth: 0.95 },
  { nx: 0.48, ny: 0.12, scale: 0.88, kind: 'greca', phase: 2.1, depth: 0.5 },
  { nx: 0.08, ny: 0.52, scale: 0.92, kind: 'greca', phase: 3.4, depth: 0.75 },
  { nx: 0.91, ny: 0.54, scale: 0.98, kind: 'churo-cosmico', phase: 4.2, depth: 0.85 },
  { nx: 0.14, ny: 0.83, scale: 1.02, kind: 'sol-pastos', phase: 5.0, depth: 0.9 },
  { nx: 0.52, ny: 0.88, scale: 0.95, kind: 'greca', phase: 1.7, depth: 0.6 },
  { nx: 0.84, ny: 0.84, scale: 1.04, kind: 'churo-cosmico', phase: 2.9, depth: 0.85 },
];

function drawChurosAncestrales(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  for (const m of ANCESTRAL_MOTIFS) {
    const cx = w * m.nx + px * m.depth;
    const cy = h * m.ny + py * m.depth;
    const alpha = Math.min(0.5, (0.16 + bass * 0.08) * intensityScale);
    const rot = Math.sin(t * 0.22 + m.phase) * 0.06;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(m.scale * scaleFactor, m.scale * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (m.kind === 'churo-cosmico') {
      // Concentric double Archimedean spiral (Churo Cósmico)
      for (let arm = 0; arm < 2; arm++) {
        ctx.beginPath();
        const offset = arm * Math.PI;
        for (let step = 0; step <= 90; step++) {
          const u = step / 90;
          const angle = u * Math.PI * 5.2 + offset + t * 0.08;
          const r = 4 + u * 52;
          const x = Math.cos(angle) * r;
          const y = Math.sin(angle) * r;
          if (step === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          arm === 0 ? `rgba(217, 155, 38, ${alpha})` : `rgba(243, 224, 178, ${alpha * 0.65})`;
        ctx.lineWidth = arm === 0 ? 1.7 : 1.1;
        ctx.stroke();
      }
      // Stepped dotted halo
      ctx.beginPath();
      ctx.arc(0, 0, 62, 0, Math.PI * 2);
      ctx.setLineDash([4, 7]);
      ctx.strokeStyle = `rgba(217, 155, 38, ${alpha * 0.45})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (m.kind === 'greca') {
      // Stepped-fret ancestral horizontal band (greca escalonada)
      ctx.strokeStyle = `rgba(217, 155, 38, ${alpha * 0.9})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      // Left squared spiral
      ctx.moveTo(-78, 12);
      ctx.lineTo(-78, -16);
      ctx.lineTo(-42, -16);
      ctx.lineTo(-42, 10);
      ctx.lineTo(-66, 10);
      ctx.lineTo(-66, -6);
      ctx.lineTo(-52, -6);
      ctx.lineTo(-52, 2);
      // Connecting stepped bridge
      ctx.moveTo(-42, -16);
      ctx.lineTo(-16, -16);
      ctx.lineTo(-16, -24);
      ctx.lineTo(16, -24);
      ctx.lineTo(16, -16);
      ctx.lineTo(42, -16);
      // Right squared spiral
      ctx.moveTo(42, -16);
      ctx.lineTo(78, -16);
      ctx.lineTo(78, 12);
      ctx.lineTo(50, 12);
      ctx.lineTo(50, -6);
      ctx.lineTo(68, -6);
      ctx.lineTo(68, 4);
      ctx.lineTo(58, 4);
      ctx.stroke();

      // Inner diamond chakana
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(12, -2);
      ctx.lineTo(0, 10);
      ctx.lineTo(-12, -2);
      ctx.closePath();
      ctx.strokeStyle = `rgba(243, 232, 200, ${alpha * 0.7})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      // 8-point Sol de los Pastos geometric star
      ctx.strokeStyle = `rgba(229, 174, 65, ${alpha})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const spikes = 8;
      for (let i = 0; i <= spikes * 2; i++) {
        const angle = (i * Math.PI) / spikes + t * 0.05;
        const rad = i % 2 === 0 ? 54 : 24;
        const x = Math.cos(angle) * rad;
        const y = Math.sin(angle) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(243, 232, 200, ${alpha * 0.75})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(217, 155, 38, ${alpha * 0.5})`;
      ctx.fill();
    }

    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* 4. PINTURAS RUPESTRES (Nariño rock art pictographs & petroglyphs)          */
/* -------------------------------------------------------------------------- */

const ROCK_ART_GLYPHS: {
  nx: number;
  ny: number;
  scale: number;
  rotation: number;
  kind: 'sun' | 'monkey' | 'mountain-spirit' | 'rings' | 'llama';
  phase: number;
  depth: number;
}[] = [
  { nx: 0.13, ny: 0.16, scale: 1.0, rotation: -0.06, kind: 'sun', phase: 0.4, depth: 0.85 },
  { nx: 0.86, ny: 0.17, scale: 1.04, rotation: 0.08, kind: 'monkey', phase: 1.5, depth: 0.9 },
  { nx: 0.46, ny: 0.13, scale: 0.88, rotation: 0.02, kind: 'rings', phase: 2.3, depth: 0.5 },
  { nx: 0.09, ny: 0.52, scale: 0.96, rotation: -0.08, kind: 'mountain-spirit', phase: 3.1, depth: 0.8 },
  { nx: 0.9, ny: 0.53, scale: 0.94, rotation: 0.05, kind: 'llama', phase: 4.0, depth: 0.85 },
  { nx: 0.15, ny: 0.82, scale: 1.0, rotation: 0.07, kind: 'monkey', phase: 4.8, depth: 0.9 },
  { nx: 0.52, ny: 0.86, scale: 0.92, rotation: -0.04, kind: 'mountain-spirit', phase: 1.2, depth: 0.55 },
  { nx: 0.84, ny: 0.82, scale: 1.02, rotation: -0.06, kind: 'sun', phase: 2.7, depth: 0.85 },
];

function drawPinturasRupestres(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  for (const g of ROCK_ART_GLYPHS) {
    const cx = w * g.nx + px * g.depth;
    const cy = h * g.ny + py * g.depth;
    const floatY = Math.sin(t * 0.35 + g.phase) * 4;
    const alpha = Math.min(0.52, (0.18 + bass * 0.09) * intensityScale);

    ctx.save();
    ctx.translate(cx, cy + floatY);
    ctx.rotate(g.rotation);
    ctx.scale(g.scale * scaleFactor, g.scale * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(222, 138, 96, ${alpha})`;
    ctx.lineWidth = 2.0;

    if (g.kind === 'sun') {
      // Ancestral rock-carved sun with concentric rings and radial rays
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(240, 204, 165, ${alpha * 0.72})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = `rgba(222, 138, 96, ${alpha})`;
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI * 2) / 12 + Math.sin(t * 0.25 + g.phase) * 0.04;
        const r1 = 30;
        const r2 = i % 2 === 0 ? 48 : 41;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
        ctx.stroke();
      }
    } else if (g.kind === 'monkey') {
      // Stylized Piedra de los Monos spiral-tailed petroglyph
      ctx.beginPath();
      // Head
      ctx.arc(-26, -18, 9, 0, Math.PI * 2);
      // Spine arching to spiral tail
      ctx.moveTo(-20, -11);
      ctx.quadraticCurveTo(-4, -22, 16, -6);
      ctx.quadraticCurveTo(32, 6, 40, -6);
      traceCurl(ctx, 40, -6, -0.7, 16, -1, 5, 0.72);
      // Limbs
      ctx.moveTo(-14, -12);
      ctx.lineTo(-22, 12);
      ctx.lineTo(-12, 16);
      ctx.moveTo(6, -12);
      ctx.lineTo(4, 12);
      ctx.lineTo(14, 15);
      ctx.stroke();
    } else if (g.kind === 'llama') {
      // Minimalist Andean camelid rock-art silhouette
      ctx.beginPath();
      ctx.moveTo(-34, -22); // ears
      ctx.lineTo(-30, -32);
      ctx.moveTo(-28, -22);
      ctx.lineTo(-25, -31);
      // head & neck
      ctx.moveTo(-38, -16);
      ctx.lineTo(-28, -22);
      ctx.lineTo(-20, -4);
      // back & tail
      ctx.lineTo(24, -4);
      ctx.lineTo(34, -14);
      // legs
      ctx.moveTo(-18, -4);
      ctx.lineTo(-20, 24);
      ctx.moveTo(-10, -4);
      ctx.lineTo(-8, 22);
      ctx.moveTo(14, -4);
      ctx.lineTo(12, 22);
      ctx.moveTo(22, -4);
      ctx.lineTo(25, 24);
      ctx.stroke();
    } else if (g.kind === 'mountain-spirit') {
      // Stepped Andean peaks + guardian figure
      ctx.beginPath();
      ctx.moveTo(-58, 18);
      ctx.lineTo(-30, -14);
      ctx.lineTo(-8, 8);
      ctx.lineTo(18, -22);
      ctx.lineTo(46, 10);
      ctx.lineTo(62, 18);
      ctx.stroke();

      ctx.strokeStyle = `rgba(240, 204, 165, ${alpha * 0.75})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-52, 26);
      ctx.lineTo(-30, 2);
      ctx.lineTo(-8, 20);
      ctx.lineTo(18, -6);
      ctx.lineTo(44, 22);
      ctx.stroke();
    } else {
      // Concentric rock-carved water rings + dots
      for (let r = 10; r <= 34; r += 12) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.strokeStyle =
          r === 22 ? `rgba(240, 204, 165, ${alpha * 0.7})` : `rgba(222, 138, 96, ${alpha})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(222, 138, 96, ${alpha})`;
      ctx.fill();
    }

    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* 5. OLAS DEL MAR (Pacific swells & curling foam crests)                     */
/* -------------------------------------------------------------------------- */

function drawOlasMar(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const rows = 6;
  for (let row = 0; row < rows; row++) {
    const baseY = h * (0.16 + row * 0.145) + py * (0.35 + row * 0.1);
    const alpha = Math.min(0.48, (0.12 + (row % 2 === 0 ? 0.05 : 0.02) + bass * 0.07) * intensityScale);
    const drift = (t * (22 + row * 4) + row * 95) % 240;

    // Sweeping swell line
    ctx.beginPath();
    for (let x = -40; x <= w + 40; x += 22) {
      const wave =
        Math.sin((x + drift + px * 0.6) * 0.014 + row * 1.1) * (16 + bass * 14) +
        Math.cos((x - drift * 0.6) * 0.028) * 6;
      const y = baseY + wave;
      if (x === -40) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle =
      row % 2 === 0 ? `rgba(110, 197, 216, ${alpha})` : `rgba(182, 232, 240, ${alpha * 0.72})`;
    ctx.lineWidth = row % 2 === 0 ? 1.7 : 1.15;
    ctx.stroke();

    // Curling Pacific wave crests distributed rhythmically along each swell
    const crestSpacing = Math.max(220, 290 * scaleFactor);
    const startOffset = ((row * 130 - t * (16 + row * 2)) % crestSpacing + crestSpacing) % crestSpacing;
    for (let cx = startOffset - 80; cx < w + 80; cx += crestSpacing) {
      const crestY =
        baseY +
        Math.sin((cx + drift + px * 0.6) * 0.014 + row * 1.1) * (16 + bass * 14) -
        4;
      ctx.beginPath();
      ctx.moveTo(cx - 28 * scaleFactor, crestY + 12 * scaleFactor);
      ctx.quadraticCurveTo(cx - 4 * scaleFactor, crestY - 12 * scaleFactor, cx + 14 * scaleFactor, crestY - 8 * scaleFactor);
      traceCurl(ctx, cx + 14 * scaleFactor, crestY - 8 * scaleFactor, 0.35, 13 * scaleFactor, 1, 4, 0.7);
      ctx.strokeStyle = `rgba(165, 226, 238, ${alpha * 0.95})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 6. HOJAS DE NATURALEZA (Cloud-forest ferns & veined botanical leaves)      */
/* -------------------------------------------------------------------------- */

const BOTANICAL_SPECIMENS: {
  nx: number;
  ny: number;
  scale: number;
  rotation: number;
  kind: 'fern' | 'broadleaf' | 'cluster';
  phase: number;
  depth: number;
}[] = [
  { nx: 0.1, ny: 0.18, scale: 1.05, rotation: 0.45, kind: 'fern', phase: 0.2, depth: 0.9 },
  { nx: 0.88, ny: 0.16, scale: 1.08, rotation: -0.55, kind: 'fern', phase: 1.4, depth: 0.9 },
  { nx: 0.34, ny: 0.12, scale: 0.9, rotation: 0.2, kind: 'broadleaf', phase: 2.1, depth: 0.55 },
  { nx: 0.08, ny: 0.54, scale: 1.0, rotation: 0.72, kind: 'cluster', phase: 3.0, depth: 0.8 },
  { nx: 0.92, ny: 0.56, scale: 1.02, rotation: -0.78, kind: 'cluster', phase: 3.9, depth: 0.85 },
  { nx: 0.13, ny: 0.85, scale: 1.1, rotation: 0.32, kind: 'fern', phase: 4.8, depth: 0.9 },
  { nx: 0.52, ny: 0.89, scale: 0.95, rotation: -0.18, kind: 'broadleaf', phase: 1.1, depth: 0.6 },
  { nx: 0.86, ny: 0.84, scale: 1.06, rotation: -0.38, kind: 'fern', phase: 2.6, depth: 0.85 },
  { nx: 0.69, ny: 0.24, scale: 0.82, rotation: 0.5, kind: 'broadleaf', phase: 5.2, depth: 0.6 },
];

function drawHojasNaturaleza(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  for (const s of BOTANICAL_SPECIMENS) {
    const cx = w * s.nx + px * s.depth;
    const cy = h * s.ny + py * s.depth;
    const sway = Math.sin(t * 0.42 + s.phase) * 0.07;
    const alpha = Math.min(0.5, (0.18 + bass * 0.08) * intensityScale);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(s.rotation + sway);
    ctx.scale(s.scale * scaleFactor, s.scale * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (s.kind === 'fern') {
      // Graceful arched cloud-forest fern frond with paired leaflets
      ctx.beginPath();
      ctx.moveTo(0, 62);
      ctx.quadraticCurveTo(10, 0, -6, -64);
      ctx.strokeStyle = `rgba(98, 198, 145, ${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const pairs = 9;
      for (let i = 1; i <= pairs; i++) {
        const u = i / (pairs + 1);
        const y = 56 - u * 112;
        const spineX = 10 * (1 - Math.pow(2 * u - 1, 2)) - u * 6;
        const leafLen = Math.sin(u * Math.PI) * 32 + 6;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(spineX, y);
          ctx.quadraticCurveTo(
            spineX + side * leafLen * 0.6,
            y - leafLen * 0.25,
            spineX + side * leafLen,
            y - leafLen * 0.52
          );
          ctx.quadraticCurveTo(
            spineX + side * leafLen * 0.45,
            y + leafLen * 0.06,
            spineX,
            y + 2
          );
          ctx.fillStyle = `rgba(82, 178, 126, ${alpha * 0.24})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(130, 214, 166, ${alpha * 0.8})`;
          ctx.lineWidth = 0.95;
          ctx.stroke();
        }
      }
    } else if (s.kind === 'broadleaf') {
      drawLeafSilhouette(ctx, 0, 0, 2.1, 0, alpha, '86, 184, 132', '142, 220, 174');
    } else {
      // Branch cluster of 3 translucent leaves
      ctx.beginPath();
      ctx.moveTo(-26, 26);
      ctx.quadraticCurveTo(0, 4, 24, -22);
      ctx.strokeStyle = `rgba(116, 206, 156, ${alpha * 0.75})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      drawLeafSilhouette(ctx, -12, 8, 1.35, -0.7, alpha, '86, 184, 132', '142, 220, 174');
      drawLeafSilhouette(ctx, 10, -2, 1.45, 0.35, alpha, '86, 184, 132', '142, 220, 174');
      drawLeafSilhouette(ctx, 22, -24, 1.15, -0.25, alpha, '86, 184, 132', '142, 220, 174');
    }

    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* 7. FRAILEJONES DEL PÁRAMO (Espeletia rosettes & páramo silhouettes)        */
/* -------------------------------------------------------------------------- */

const FRAILEJON_ROSETTES: {
  nx: number;
  ny: number;
  scale: number;
  withStem: boolean;
  phase: number;
  depth: number;
}[] = [
  { nx: 0.11, ny: 0.2, scale: 0.95, withStem: false, phase: 0.3, depth: 0.8 },
  { nx: 0.88, ny: 0.21, scale: 1.0, withStem: false, phase: 1.5, depth: 0.85 },
  { nx: 0.08, ny: 0.76, scale: 1.18, withStem: true, phase: 2.2, depth: 0.95 },
  { nx: 0.21, ny: 0.84, scale: 0.88, withStem: true, phase: 3.1, depth: 0.75 },
  { nx: 0.49, ny: 0.88, scale: 0.76, withStem: true, phase: 4.0, depth: 0.55 },
  { nx: 0.8, ny: 0.83, scale: 0.94, withStem: true, phase: 4.9, depth: 0.8 },
  { nx: 0.92, ny: 0.75, scale: 1.15, withStem: true, phase: 0.9, depth: 0.95 },
];

function drawFrailejones(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  for (const f of FRAILEJON_ROSETTES) {
    const cx = w * f.nx + px * f.depth;
    const cy = h * f.ny + py * f.depth;
    const sway = Math.sin(t * 0.35 + f.phase) * 0.04;
    const alpha = Math.min(0.5, (0.17 + bass * 0.08) * intensityScale);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sway);
    ctx.scale(f.scale * scaleFactor, f.scale * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (f.withStem) {
      // Textured velvet stem descending into the páramo mist
      ctx.beginPath();
      ctx.moveTo(-6, 12);
      ctx.lineTo(-8, 120);
      ctx.moveTo(6, 12);
      ctx.lineTo(8, 120);
      ctx.strokeStyle = `rgba(176, 198, 154, ${alpha * 0.65})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Overlapping dry basal leaves along the trunk
      for (let row = 22; row <= 102; row += 14) {
        ctx.beginPath();
        ctx.moveTo(-7, row);
        ctx.lineTo(-15, row + 10);
        ctx.moveTo(7, row);
        ctx.lineTo(15, row + 10);
        ctx.strokeStyle = `rgba(176, 198, 154, ${alpha * 0.45})`;
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
    }

    // Outer & inner Espeletia velvet rosette rings
    const outerPetals = 16;
    for (let i = 0; i < outerPetals; i++) {
      const a = (i * Math.PI * 2) / outerPetals + t * 0.025;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(8, -22, 0, -48);
      ctx.quadraticCurveTo(-8, -22, 0, 0);
      ctx.fillStyle = `rgba(185, 206, 159, ${alpha * 0.18})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(202, 222, 178, ${alpha * 0.85})`;
      ctx.lineWidth = 1.05;
      ctx.stroke();
      ctx.restore();
    }

    const innerPetals = 10;
    for (let i = 0; i < innerPetals; i++) {
      const a = (i * Math.PI * 2) / innerPetals + Math.PI / innerPetals - t * 0.02;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(5, -13, 0, -26);
      ctx.quadraticCurveTo(-5, -13, 0, 0);
      ctx.strokeStyle = `rgba(232, 212, 146, ${alpha * 0.78})`;
      ctx.lineWidth = 0.95;
      ctx.stroke();
      ctx.restore();
    }

    // Soft golden heart of the rosette
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(229, 186, 84, ${alpha * 0.45})`;
    ctx.fill();

    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/* 8. VOLCANES DE NARIÑO (Galeras, Cumbal & Azufral silhouettes + fumaroles)  */
/* -------------------------------------------------------------------------- */

function drawVolcanes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const alpha = Math.min(0.48, (0.16 + bass * 0.08) * intensityScale);

  // Three atmospheric mountain/volcano ridge layers
  const layers = [
    {
      yBase: h * 0.64 + py * 0.3,
      shiftX: px * 0.25,
      peaks: [
        [0, 0.14],
        [0.14, 0.05],
        [0.24, -0.09], // Azufral crater dip
        [0.26, -0.07],
        [0.29, -0.1],
        [0.44, 0.08],
        [0.58, -0.03],
        [0.74, -0.14], // Cumbal peak
        [0.78, -0.11],
        [0.92, 0.04],
        [1, 0.12],
      ],
      stroke: `rgba(196, 178, 152, ${alpha * 0.62})`,
      fill: `rgba(196, 178, 152, ${alpha * 0.07})`,
      lineWidth: 1.2,
    },
    {
      yBase: h * 0.78 + py * 0.55,
      shiftX: px * 0.55,
      peaks: [
        [0, 0.1],
        [0.18, -0.04],
        [0.36, 0.06],
        [0.49, -0.13], // Galeras main cone
        [0.52, -0.11], // Galeras crater
        [0.55, -0.135],
        [0.72, 0.05],
        [0.88, -0.05],
        [1, 0.09],
      ],
      stroke: `rgba(222, 172, 114, ${alpha * 0.95})`,
      fill: `rgba(217, 155, 38, ${alpha * 0.06})`,
      lineWidth: 1.7,
    },
    {
      yBase: h * 0.9 + py * 0.8,
      shiftX: px * 0.85,
      peaks: [
        [0, 0.04],
        [0.22, -0.03],
        [0.45, 0.03],
        [0.68, -0.04],
        [0.86, 0.02],
        [1, 0.05],
      ],
      stroke: `rgba(243, 232, 210, ${alpha * 0.55})`,
      fill: `rgba(243, 232, 210, ${alpha * 0.04})`,
      lineWidth: 1.1,
    },
  ];

  for (const layer of layers) {
    ctx.beginPath();
    layer.peaks.forEach(([nx, nyOff], idx) => {
      const x = nx * w + layer.shiftX;
      const y = layer.yBase + nyOff * h;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.lineWidth;
    ctx.stroke();

    ctx.lineTo(w + 60, h + 40);
    ctx.lineTo(-60, h + 40);
    ctx.closePath();
    ctx.fillStyle = layer.fill;
    ctx.fill();
  }

  // Gentle drifting volcanic fumarole plumes rising from Galeras (0.52) and Cumbal (0.76)
  const vents = [
    { x: w * 0.52 + px * 0.55, y: h * 0.78 - h * 0.12 + py * 0.55, scale: 1.0, phase: 0.4 },
    { x: w * 0.76 + px * 0.25, y: h * 0.64 - h * 0.13 + py * 0.3, scale: 0.8, phase: 2.1 },
  ];

  for (const vent of vents) {
    for (let strand = 0; strand < 2; strand++) {
      const drift = Math.sin(t * 0.45 + vent.phase + strand * 1.4) * 16;
      ctx.beginPath();
      ctx.moveTo(vent.x + (strand - 0.5) * 10, vent.y);
      ctx.bezierCurveTo(
        vent.x - 18 * vent.scale + drift * 0.4,
        vent.y - 46 * vent.scale,
        vent.x + 28 * vent.scale + drift,
        vent.y - 96 * vent.scale,
        vent.x + 12 * vent.scale + drift * 1.2,
        vent.y - 148 * vent.scale
      );
      ctx.strokeStyle = `rgba(228, 212, 188, ${alpha * (strand === 0 ? 0.55 : 0.34)})`;
      ctx.lineWidth = strand === 0 ? 1.5 : 1.0;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 9. LLUVIA EN EL PÁRAMO (Fine mountain rain streaks + water ripples)        */
/* -------------------------------------------------------------------------- */

const RAIN_STREAKS = Array.from({ length: 42 }, (_, i) => ({
  nx: ((i * 73 + 17) % 100) / 100,
  ny: ((i * 41 + 11) % 100) / 100,
  len: 34 + (i % 5) * 14,
  speed: 0.28 + (i % 4) * 0.08,
  alpha: 0.1 + (i % 3) * 0.05,
}));

const RAIN_RIPPLES = [
  { nx: 0.18, ny: 0.74, phase: 0.0, maxR: 52 },
  { nx: 0.42, ny: 0.85, phase: 0.33, maxR: 46 },
  { nx: 0.66, ny: 0.78, phase: 0.62, maxR: 56 },
  { nx: 0.84, ny: 0.88, phase: 0.82, maxR: 44 },
  { nx: 0.29, ny: 0.63, phase: 0.48, maxR: 38 },
  { nx: 0.76, ny: 0.64, phase: 0.18, maxR: 42 },
];

function drawLluviaParamo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineCap = 'round';

  const windTilt = -0.24 + (px / Math.max(1, w)) * 0.15;

  for (const drop of RAIN_STREAKS) {
    const progress = (drop.ny + t * drop.speed) % 1.15;
    const x = ((drop.nx * w + progress * h * windTilt + w * 2) % w);
    const y = progress * h - 30;
    const dx = drop.len * windTilt;
    const dy = drop.len;
    const alpha = Math.min(0.45, (drop.alpha + bass * 0.07) * intensityScale);

    const grad = ctx.createLinearGradient(x, y, x + dx, y + dy);
    grad.addColorStop(0, 'rgba(142, 201, 232, 0)');
    grad.addColorStop(0.7, `rgba(168, 218, 242, ${alpha})`);
    grad.addColorStop(1, `rgba(218, 242, 252, ${alpha * 1.15})`);

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  // Concentric raindrop water ripples
  for (const rip of RAIN_RIPPLES) {
    const u = (t * 0.22 + rip.phase) % 1;
    const fade = (1 - u) * Math.min(1, u * 4);
    const rx = rip.nx * w + px * 0.4;
    const ry = rip.ny * h + py * 0.4;
    const r = 6 + u * rip.maxR;
    const alpha = Math.min(0.42, 0.22 * fade * intensityScale);

    ctx.beginPath();
    ctx.ellipse(rx, ry, r, r * 0.36, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(164, 216, 240, ${alpha})`;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    if (r > 18) {
      ctx.beginPath();
      ctx.ellipse(rx, ry, r * 0.58, r * 0.21, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(206, 236, 248, ${alpha * 0.6})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 10. ESTRELLAS ANDINAS (High-altitude constellations & star trails)         */
/* -------------------------------------------------------------------------- */

const CONSTELLATIONS: {
  stars: [number, number, number][]; // [nx, ny, radius]
  edges: [number, number][];
}[] = [
  // Chakana / Southern Cross inspired upper-left
  {
    stars: [
      [0.12, 0.14, 2.5],
      [0.18, 0.21, 2.0],
      [0.11, 0.29, 2.2],
      [0.06, 0.21, 1.9],
      [0.24, 0.12, 1.7],
    ],
    edges: [
      [0, 2],
      [1, 3],
      [0, 4],
    ],
  },
  // Upper-right mountain crown constellation
  {
    stars: [
      [0.76, 0.14, 2.1],
      [0.82, 0.1, 2.6],
      [0.89, 0.15, 2.3],
      [0.93, 0.23, 1.8],
      [0.84, 0.22, 1.9],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [1, 4],
      [4, 2],
    ],
  },
  // Lower-left Andean arc
  {
    stars: [
      [0.08, 0.72, 2.0],
      [0.16, 0.78, 2.5],
      [0.24, 0.74, 2.0],
      [0.19, 0.88, 1.8],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [1, 3],
    ],
  },
  // Lower-right constellation
  {
    stars: [
      [0.78, 0.76, 2.2],
      [0.86, 0.81, 2.6],
      [0.92, 0.73, 2.0],
      [0.83, 0.9, 1.8],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [1, 3],
    ],
  },
];

const AMBIENT_STARS = Array.from({ length: 48 }, (_, i) => ({
  nx: ((i * 37 + 13) % 96) / 100 + 0.02,
  ny: ((i * 53 + 7) % 92) / 100 + 0.04,
  r: 0.9 + (i % 4) * 0.45,
  phase: i * 0.7,
  gold: i % 3 === 0,
}));

function drawEstrellasAndinas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();

  // Subtle celestial meridian arc across upper sky
  const arcAlpha = Math.min(0.28, 0.09 * intensityScale);
  ctx.beginPath();
  ctx.arc(w * 0.5 + px * 0.2, h * 1.18 + py * 0.2, Math.max(w, h) * 0.82, Math.PI * 1.18, Math.PI * 1.82);
  ctx.setLineDash([3, 9]);
  ctx.strokeStyle = `rgba(233, 217, 164, ${arcAlpha})`;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);

  // Ambient twinkling high-altitude stars
  for (const st of AMBIENT_STARS) {
    const twinkle = 0.55 + 0.45 * Math.sin(t * 1.2 + st.phase);
    const alpha = Math.min(0.65, (0.22 * twinkle + bass * 0.1) * intensityScale);
    const x = st.nx * w + px * 0.35;
    const y = st.ny * h + py * 0.35;

    ctx.beginPath();
    ctx.arc(x, y, st.r, 0, Math.PI * 2);
    ctx.fillStyle = st.gold
      ? `rgba(235, 206, 134, ${alpha})`
      : `rgba(232, 240, 248, ${alpha})`;
    ctx.fill();
  }

  // Constellations with hairline connector lines and 4-point star sparkles
  for (const c of CONSTELLATIONS) {
    const pts = c.stars.map(([nx, ny, r]) => ({
      x: nx * w + px * 0.7,
      y: ny * h + py * 0.7,
      r,
    }));

    ctx.strokeStyle = `rgba(233, 217, 164, ${Math.min(0.36, 0.14 * intensityScale)})`;
    ctx.lineWidth = 0.9;
    for (const [a, b] of c.edges) {
      ctx.beginPath();
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
      ctx.stroke();
    }

    pts.forEach((p, idx) => {
      const pulse = 0.7 + 0.3 * Math.sin(t * 1.4 + idx * 1.1);
      const alpha = Math.min(0.75, (0.34 * pulse + bass * 0.14) * intensityScale);
      const flare = p.r * (3.2 + bass * 2);

      // 4-point delicate star cross
      ctx.beginPath();
      ctx.moveTo(p.x - flare, p.y);
      ctx.lineTo(p.x + flare, p.y);
      ctx.moveTo(p.x, p.y - flare);
      ctx.lineTo(p.x, p.y + flare);
      ctx.strokeStyle = `rgba(244, 232, 196, ${alpha * 0.7})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(250, 242, 218, ${alpha})`;
      ctx.fill();
    });
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 14. LUCIÉRNAGAS DEL BOSQUE                                                 */
/* -------------------------------------------------------------------------- */

function drawLuciernagasBosque(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  for (let i = 0; i < 34; i++) {
    const seedX = ((i * 73.13 + 11) % 100) / 100;
    const seedY = ((i * 41.77 + 27) % 100) / 100;
    const x =
      seedX * w +
      Math.sin(t * (0.28 + (i % 5) * 0.07) + i * 1.7) * (36 * scaleFactor) +
      px * (0.35 + (i % 3) * 0.22);
    const y =
      seedY * h +
      Math.cos(t * (0.22 + (i % 4) * 0.08) + i * 2.3) * (28 * scaleFactor) +
      py * (0.35 + (i % 3) * 0.22);
    const blink = Math.pow(Math.max(0, Math.sin(t * (0.9 + (i % 6) * 0.25) + i * 1.9)), 2);
    const coreAlpha = Math.min(0.85, (0.14 + blink * 0.62 + bass * 0.14) * intensityScale);
    const glowR = (10 + (i % 4) * 5 + blink * 8) * scaleFactor;

    const grad = ctx.createRadialGradient(x, y, 0, x, y, glowR);
    grad.addColorStop(0, `rgba(246, 214, 110, ${coreAlpha})`);
    grad.addColorStop(0.35, `rgba(240, 198, 91, ${coreAlpha * 0.35})`);
    grad.addColorStop(1, 'rgba(240, 198, 91, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, (1.4 + (i % 2) * 0.8) * scaleFactor, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 240, 185, ${coreAlpha})`;
    ctx.fill();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 17. AURORA ANDINA                                                          */
/* -------------------------------------------------------------------------- */

function drawAuroraNocturna(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  const ribbons = [
    { y: 0.26, color: '122, 209, 179', amp: 44, freq: 2.1, speed: 0.45 },
    { y: 0.44, color: '110, 197, 216', amp: 52, freq: 1.7, speed: -0.35 },
    { y: 0.62, color: '217, 178, 92', amp: 36, freq: 2.5, speed: 0.3 },
  ];

  ribbons.forEach((rb, idx) => {
    const baseH = (110 + idx * 14) * scaleFactor;
    ctx.beginPath();
    const steps = 36;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const x = f * w;
      const wave =
        Math.sin(f * Math.PI * rb.freq + t * rb.speed + idx * 1.4) * rb.amp * scaleFactor +
        Math.cos(f * Math.PI * 3.2 - t * 0.28 + idx) * 14 * scaleFactor;
      const y = rb.y * h + wave + py * 0.45;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(w, rb.y * h + baseH + py * 0.45);
    ctx.lineTo(0, rb.y * h + baseH + py * 0.45);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, rb.y * h - rb.amp, 0, rb.y * h + baseH);
    const alpha = Math.min(0.28, (0.14 + bass * 0.06) * intensityScale);
    grad.addColorStop(0, `rgba(${rb.color}, 0)`);
    grad.addColorStop(0.35, `rgba(${rb.color}, ${alpha})`);
    grad.addColorStop(1, `rgba(${rb.color}, 0)`);
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle crest shimmer
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const x = f * w + px * 0.25;
      const wave =
        Math.sin(f * Math.PI * rb.freq + t * rb.speed + idx * 1.4) * rb.amp * scaleFactor +
        Math.cos(f * Math.PI * 3.2 - t * 0.28 + idx) * 14 * scaleFactor;
      const y = rb.y * h + wave + py * 0.45;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${rb.color}, ${Math.min(0.45, alpha * 1.9)})`;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  });
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 19. COLIBRÍES Y FLORES                                                     */
/* -------------------------------------------------------------------------- */

function drawColibriesNiebla(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  // Floating soft blossoms/petals
  for (let i = 0; i < 18; i++) {
    const x = (((i * 61.3 + t * (9 + (i % 4) * 3)) % 112) - 6) * (w / 100) + px * 0.5;
    const y = ((i * 37.9 + Math.sin(t * 0.6 + i) * 6 + 100) % 100) * (h / 100) + py * 0.45;
    const rot = t * 0.35 + i * 1.1;
    const r = (5 + (i % 3) * 2.5) * scaleFactor;
    const alpha = Math.min(0.42, (0.17 + bass * 0.06) * intensityScale);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.strokeStyle = `rgba(226, 168, 184, ${alpha})`;
    ctx.fillStyle = `rgba(226, 168, 184, ${alpha * 0.25})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.4, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Stylized hummingbirds hovering gracefully
  const hummers = [
    { x: 0.24, y: 0.32, dir: 1, s: 1.05 },
    { x: 0.74, y: 0.46, dir: -1, s: 0.92 },
    { x: 0.48, y: 0.72, dir: 1, s: 1.12 },
  ];
  hummers.forEach((hm, i) => {
    const cx = hm.x * w + Math.sin(t * 0.8 + i * 2.1) * 18 + px * 0.65;
    const cy = hm.y * h + Math.cos(t * 1.1 + i * 1.6) * 14 + py * 0.55;
    const wingBeat = Math.sin(t * 9.5 + i * 1.7) * 9 * scaleFactor;
    const s = 18 * hm.s * scaleFactor;
    const alpha = Math.min(0.55, (0.28 + bass * 0.09) * intensityScale);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(hm.dir, 1);
    ctx.strokeStyle = `rgba(226, 168, 184, ${alpha})`;
    ctx.fillStyle = `rgba(226, 168, 184, ${alpha * 0.22})`;
    ctx.lineWidth = 1.25 * scaleFactor;

    // Body & slender beak
    ctx.beginPath();
    ctx.moveTo(-s * 1.1, s * 0.35);
    ctx.quadraticCurveTo(-s * 0.2, 0, s * 0.55, -s * 0.15);
    ctx.lineTo(s * 1.35, -s * 0.18);
    ctx.stroke();

    // Sweeping wings
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-s * 0.35, -s * 1.1 + wingBeat * 0.5, s * 0.45, -s * 0.95 + wingBeat);
    ctx.quadraticCurveTo(s * 0.25, -s * 0.35, 0, 0);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  });
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 14. FASES DE LA LUNA (Órbita circular continua)                            */
/* -------------------------------------------------------------------------- */

function drawLunaFases(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  const cx = w * 0.5 + px * 0.5;
  const cy = h * 0.48 + py * 0.4;
  const orbitR = Math.min(w, h) * 0.34;
  const moonR = 24 * scaleFactor;
  const spin = t * 0.38; // Smooth continuous revolution around the circle

  // Outer rotating dashed celestial track
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(222, 217, 200, ${Math.min(0.24, 0.1 * intensityScale)})`;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, orbitR * 1.07, spin, spin + Math.PI * 1.65);
  ctx.setLineDash([4 * scaleFactor, 10 * scaleFactor]);
  ctx.strokeStyle = `rgba(222, 217, 200, ${Math.min(0.2, 0.08 * intensityScale)})`;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Leading luminous orbital arc trail
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, spin - 0.55, spin);
  ctx.strokeStyle = `rgba(238, 232, 214, ${Math.min(0.45, 0.24 * intensityScale)})`;
  ctx.lineWidth = 2 * scaleFactor;
  ctx.stroke();

  const phases = 8;
  for (let i = 0; i < phases; i++) {
    const angle = (i / phases) * Math.PI * 2 - Math.PI / 2 + spin;
    const x = cx + Math.cos(angle) * orbitR;
    const y = cy + Math.sin(angle) * orbitR;
    const alpha = Math.min(0.58, (0.24 + bass * 0.08) * intensityScale);

    // Outer silver halo
    ctx.beginPath();
    ctx.arc(x, y, moonR * 1.15, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(222, 217, 200, ${alpha * 0.34})`;
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Moon disc outline
    ctx.beginPath();
    ctx.arc(x, y, moonR * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(222, 217, 200, ${alpha})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Phase illumination (keep oriented smoothly as it orbits)
    const phaseFrac = i / phases;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, moonR * 0.72, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = `rgba(236, 230, 212, ${alpha * 0.62})`;
    if (i === 4) {
      // Full moon
      ctx.fillRect(x - moonR, y - moonR, moonR * 2, moonR * 2);
    } else if (i !== 0) {
      const shift = Math.cos(phaseFrac * Math.PI * 2) * moonR * 0.75;
      ctx.beginPath();
      ctx.arc(x + (i < 4 ? -shift : shift) * 0.65, y, moonR * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle central pulsing celestial ring + tiny orbiting marker dot
  const pulse = 1 + 0.03 * Math.sin(t * 0.7);
  const centerR = 46 * scaleFactor * pulse;
  ctx.beginPath();
  ctx.arc(cx, cy, centerR, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(222, 217, 200, ${Math.min(0.3, 0.14 * intensityScale)})`;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  const innerDotAngle = -spin * 1.4;
  ctx.beginPath();
  ctx.arc(
    cx + Math.cos(innerDotAngle) * centerR,
    cy + Math.sin(innerDotAngle) * centerR,
    2.6 * scaleFactor,
    0,
    Math.PI * 2
  );
  ctx.fillStyle = `rgba(244, 238, 220, ${Math.min(0.6, 0.35 * intensityScale)})`;
  ctx.fill();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 15. COPOS DE NIEVE (6 diseños distintos de cristales en caída suave)       */
/* -------------------------------------------------------------------------- */

const SNOWFLAKES = Array.from({ length: 34 }, (_, i) => ({
  nx: ((i * 67 + 19) % 100) / 100,
  ny: ((i * 43 + 7) % 100) / 100,
  size: 10 + (i % 5) * 4.5,
  speed: 0.065 + (i % 5) * 0.018,
  swayAmp: 14 + (i % 4) * 8,
  swayFreq: 0.45 + (i % 3) * 0.2,
  spinSpeed: (i % 2 === 0 ? 1 : -1) * (0.28 + (i % 4) * 0.12),
  variant: i % 6,
  alpha: 0.2 + (i % 3) * 0.07,
}));

function traceSnowflakeVariant(
  ctx: CanvasRenderingContext2D,
  r: number,
  variant: number
) {
  ctx.beginPath();
  if (variant === 0) {
    // 1. Classic 6-arm stellar dendrite with double angled needles
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ctx.moveTo(0, 0);
      ctx.lineTo(ca * r, sa * r);
      for (const f of [0.46, 0.74]) {
        const bx = ca * r * f;
        const by = sa * r * f;
        const bl = r * (f < 0.6 ? 0.34 : 0.24);
        for (const side of [-1, 1]) {
          const ba = a + side * (Math.PI / 3);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl);
        }
      }
    }
    ctx.stroke();
  } else if (variant === 1) {
    // 2. Hexagonal crystalline plate with radial spokes & inner star
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const x = Math.cos(a) * r * 0.72;
      const y = Math.sin(a) * r * 0.72;
      if (arm === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      const x = Math.cos(a + Math.PI / 6) * r * 0.42;
      const y = Math.sin(a + Math.PI / 6) * r * 0.42;
      if (arm === 0) ctx.moveTo(x, y);
      ctx.moveTo(x, y);
      const nextA = ((arm + 1) * Math.PI) / 3 + Math.PI / 6;
      ctx.lineTo(Math.cos(nextA) * r * 0.42, Math.sin(nextA) * r * 0.42);
    }
    ctx.stroke();
  } else if (variant === 2) {
    // 3. Fernlike 6-arm crystal with 3 tiered angled barbs
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ctx.moveTo(0, 0);
      ctx.lineTo(ca * r, sa * r);
      for (const [f, lenF] of [
        [0.32, 0.24],
        [0.56, 0.3],
        [0.78, 0.2],
      ]) {
        const bx = ca * r * f;
        const by = sa * r * f;
        for (const side of [-1, 1]) {
          const ba = a + side * 0.85;
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ba) * r * lenF, by + Math.sin(ba) * r * lenF);
        }
      }
    }
    ctx.stroke();
  } else if (variant === 3) {
    // 4. Needle-star 12-ray crystal (6 long + 6 short) with forked tips
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const tx = Math.cos(a) * r;
      const ty = Math.sin(a) * r;
      ctx.moveTo(0, 0);
      ctx.lineTo(tx, ty);
      const sa = a + Math.PI / 6;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(sa) * r * 0.56, Math.sin(sa) * r * 0.56);
      for (const side of [-1, 1]) {
        const fa = a + side * 0.55;
        ctx.moveTo(tx * 0.82, ty * 0.82);
        ctx.lineTo(tx * 0.82 + Math.cos(fa) * r * 0.24, ty * 0.82 + Math.sin(fa) * r * 0.24);
      }
    }
    ctx.stroke();
  } else if (variant === 4) {
    // 5. Diamond rosette crystal with delicate outer petals
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = -sa;
      const py = ca;
      ctx.moveTo(0, 0);
      ctx.lineTo(ca * r, sa * r);
      // Diamond node at 0.62 radius
      ctx.moveTo(ca * r * 0.44, sa * r * 0.44);
      ctx.lineTo(ca * r * 0.66 + px * r * 0.18, sa * r * 0.66 + py * r * 0.18);
      ctx.lineTo(ca * r * 0.9, sa * r * 0.9);
      ctx.lineTo(ca * r * 0.66 - px * r * 0.18, sa * r * 0.66 - py * r * 0.18);
      ctx.closePath();
    }
    ctx.stroke();
  } else {
    // 6. Trident-tipped branching crystal
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm * Math.PI) / 3;
      const bx = Math.cos(a) * r * 0.64;
      const by = Math.sin(a) * r * 0.64;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a + 0.55) * r * 0.36, by + Math.sin(a + 0.55) * r * 0.36);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a - 0.55) * r * 0.36, by + Math.sin(a - 0.55) * r * 0.36);
    }
    ctx.stroke();
  }
}

function drawCoposNieve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const flake of SNOWFLAKES) {
    const progress = (flake.ny + t * flake.speed) % 1.15;
    const x =
      ((flake.nx * w + Math.sin(t * flake.swayFreq + flake.nx * 14) * flake.swayAmp + px * 0.45 + w * 2) %
        w);
    const y = progress * (h + 60) - 30 + py * 0.25;
    const r = flake.size * scaleFactor;
    const alpha = Math.min(0.62, (flake.alpha + bass * 0.08) * intensityScale);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * flake.spinSpeed + flake.variant * 0.7);
    ctx.strokeStyle = `rgba(220, 239, 255, ${alpha})`;
    ctx.lineWidth = Math.max(0.95, 1.15 * scaleFactor);
    traceSnowflakeVariant(ctx, r, flake.variant);

    // Subtle crisp icy center dot
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, r * 0.09), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(240, 248, 255, ${alpha * 0.8})`;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 16. HOJAS DE OTOÑO (Hojas secas de distintas formas cayendo al viento)     */
/* -------------------------------------------------------------------------- */

const AUTUMN_COLORS: [string, string][] = [
  ['217, 140, 74', '238, 178, 114'],  // amber orange
  ['194, 96, 60', '224, 136, 98'],    // burnt sienna
  ['212, 168, 74', '238, 204, 122'],  // ochre gold
  ['174, 82, 54', '214, 118, 86'],    // copper rust
  ['186, 122, 68', '222, 162, 108'],  // dry russet
];

const AUTUMN_LEAVES = Array.from({ length: 24 }, (_, i) => ({
  nx: ((i * 59 + 13) % 100) / 100,
  ny: ((i * 47 + 9) % 100) / 100,
  size: 13 + (i % 4) * 4.5,
  speed: 0.055 + (i % 4) * 0.015,
  swayAmp: 34 + (i % 4) * 18,
  swayFreq: 0.65 + (i % 3) * 0.22,
  spinBase: (i * 1.1) % (Math.PI * 2),
  spinAmp: 0.55 + (i % 3) * 0.3,
  variant: i % 5,
  colorIdx: i % AUTUMN_COLORS.length,
  alpha: 0.24 + (i % 3) * 0.06,
}));

function drawAutumnLeafShape(
  ctx: CanvasRenderingContext2D,
  r: number,
  variant: number,
  fillRgb: string,
  strokeRgb: string,
  alpha: number
) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = `rgba(${fillRgb}, ${alpha * 0.38})`;
  ctx.strokeStyle = `rgba(${strokeRgb}, ${alpha * 0.95})`;
  ctx.lineWidth = 1.15;

  ctx.beginPath();
  if (variant === 0) {
    // 1. Maple leaf (5-lobed palmate)
    ctx.moveTo(0, r * 0.72);
    ctx.lineTo(-r * 0.14, r * 0.35);
    ctx.lineTo(-r * 0.78, r * 0.44);
    ctx.lineTo(-r * 0.52, r * 0.04);
    ctx.lineTo(-r * 0.96, -r * 0.24);
    ctx.lineTo(-r * 0.4, -r * 0.32);
    ctx.lineTo(-r * 0.44, -r * 0.66);
    ctx.lineTo(-r * 0.16, -r * 0.48);
    ctx.lineTo(0, -r);
    ctx.lineTo(r * 0.16, -r * 0.48);
    ctx.lineTo(r * 0.44, -r * 0.66);
    ctx.lineTo(r * 0.4, -r * 0.32);
    ctx.lineTo(r * 0.96, -r * 0.24);
    ctx.lineTo(r * 0.52, r * 0.04);
    ctx.lineTo(r * 0.78, r * 0.44);
    ctx.lineTo(r * 0.14, r * 0.35);
    ctx.closePath();
  } else if (variant === 1) {
    // 2. Oak leaf (elongated with wavy rounded lobes)
    ctx.moveTo(0, r * 0.95);
    ctx.bezierCurveTo(-r * 0.55, r * 0.7, -r * 0.22, r * 0.42, -r * 0.64, r * 0.25);
    ctx.bezierCurveTo(-r * 0.78, r * 0.05, -r * 0.28, 0, -r * 0.68, -r * 0.28);
    ctx.bezierCurveTo(-r * 0.72, -r * 0.54, -r * 0.22, -r * 0.52, -r * 0.42, -r * 0.78);
    ctx.quadraticCurveTo(0, -r * 1.08, r * 0.42, -r * 0.78);
    ctx.bezierCurveTo(r * 0.22, -r * 0.52, r * 0.72, -r * 0.54, r * 0.68, -r * 0.28);
    ctx.bezierCurveTo(r * 0.28, 0, r * 0.78, r * 0.05, r * 0.64, r * 0.25);
    ctx.bezierCurveTo(r * 0.22, r * 0.42, r * 0.55, r * 0.7, 0, r * 0.95);
    ctx.closePath();
  } else if (variant === 2) {
    // 3. Birch teardrop dry leaf
    ctx.moveTo(0, r * 0.85);
    ctx.bezierCurveTo(-r * 0.72, r * 0.45, -r * 0.62, -r * 0.35, 0, -r * 0.96);
    ctx.bezierCurveTo(r * 0.62, -r * 0.35, r * 0.72, r * 0.45, 0, r * 0.85);
    ctx.closePath();
  } else if (variant === 3) {
    // 4. Ginkgo fan leaf with delicate center notch
    ctx.moveTo(0, r * 0.62);
    ctx.lineTo(-r * 0.88, -r * 0.22);
    ctx.quadraticCurveTo(-r * 0.68, -r * 0.92, -r * 0.08, -r * 0.72);
    ctx.lineTo(0, -r * 0.46);
    ctx.lineTo(r * 0.08, -r * 0.72);
    ctx.quadraticCurveTo(r * 0.68, -r * 0.92, r * 0.88, -r * 0.22);
    ctx.closePath();
  } else {
    // 5. Slender lanceolate dry leaf (willow / eucalyptus)
    ctx.moveTo(0, r * 1.05);
    ctx.quadraticCurveTo(-r * 0.46, r * 0.15, 0, -r * 1.05);
    ctx.quadraticCurveTo(r * 0.46, r * 0.15, 0, r * 1.05);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Stem & central dry veins
  ctx.beginPath();
  ctx.moveTo(0, r * 1.15);
  ctx.lineTo(0, -r * 0.72);
  if (variant === 3) {
    ctx.moveTo(0, r * 0.45);
    ctx.lineTo(-r * 0.52, -r * 0.36);
    ctx.moveTo(0, r * 0.45);
    ctx.lineTo(r * 0.52, -r * 0.36);
  } else {
    ctx.moveTo(0, r * 0.15);
    ctx.lineTo(-r * 0.34, -r * 0.14);
    ctx.moveTo(0, r * 0.15);
    ctx.lineTo(r * 0.34, -r * 0.14);
    ctx.moveTo(0, -r * 0.22);
    ctx.lineTo(-r * 0.24, -r * 0.44);
    ctx.moveTo(0, -r * 0.22);
    ctx.lineTo(r * 0.24, -r * 0.44);
  }
  ctx.strokeStyle = `rgba(${strokeRgb}, ${alpha * 0.68})`;
  ctx.lineWidth = 0.85;
  ctx.stroke();
}

function drawHojasOtono(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  for (const leaf of AUTUMN_LEAVES) {
    const progress = (leaf.ny + t * leaf.speed) % 1.18;
    const sway = Math.sin(t * leaf.swayFreq + leaf.nx * 11) * leaf.swayAmp;
    const x = ((leaf.nx * w + sway + px * 0.5 + w * 2) % w);
    const y = progress * (h + 80) - 40 + py * 0.28;
    const rot = leaf.spinBase + Math.sin(t * (leaf.swayFreq * 0.9) + leaf.spinBase) * leaf.spinAmp;
    const flipX = 0.45 + 0.55 * Math.abs(Math.cos(t * 0.55 + leaf.spinBase));
    const [fillRgb, strokeRgb] = AUTUMN_COLORS[leaf.colorIdx];
    const alpha = Math.min(0.62, (leaf.alpha + bass * 0.08) * intensityScale);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(flipX, 1);
    drawAutumnLeafShape(ctx, leaf.size * scaleFactor, leaf.variant, fillRgb, strokeRgb, alpha);
    ctx.restore();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 17. FLOR DE SAKURA (Pétalos y flores cayendo de lado llevados por el viento)*/
/* -------------------------------------------------------------------------- */

const SAKURA_ITEMS = Array.from({ length: 30 }, (_, i) => ({
  seedX: ((i * 71 + 13) % 100) / 100,
  seedY: ((i * 37 + 17) % 100) / 100,
  size: i % 4 === 0 ? 11 + (i % 3) * 2.5 : 6.5 + (i % 4) * 1.9,
  windSpeedX: 0.085 + (i % 5) * 0.02, // strong sideways wind drift
  fallSpeedY: 0.032 + (i % 4) * 0.011, // gentle diagonal descent
  swirlFreq: 0.8 + (i % 4) * 0.25,
  spinSpeed: (i % 2 === 0 ? 1 : -1) * (0.45 + (i % 3) * 0.22),
  isBlossom: i % 4 === 0,
  tint: i % 3,
  alpha: 0.28 + (i % 3) * 0.07,
}));

function drawSakuraPetal(
  ctx: CanvasRenderingContext2D,
  r: number,
  fillRgb: string,
  strokeRgb: string,
  alpha: number
) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.bezierCurveTo(-r * 0.85, r * 0.2, -r * 0.72, -r * 0.85, -r * 0.2, -r * 0.92);
  ctx.lineTo(0, -r * 0.62); // classic sakura petal notch
  ctx.lineTo(r * 0.2, -r * 0.92);
  ctx.bezierCurveTo(r * 0.72, -r * 0.85, r * 0.85, r * 0.2, 0, r * 0.9);
  ctx.closePath();
  ctx.fillStyle = `rgba(${fillRgb}, ${alpha * 0.48})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(${strokeRgb}, ${alpha * 0.92})`;
  ctx.lineWidth = 0.95;
  ctx.stroke();
}

function drawFlorSakura(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleFactor: number,
  intensityScale: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const tints: [string, string][] = [
    ['244, 184, 200', '252, 214, 224'], // pale blush pink
    ['236, 152, 178', '248, 198, 214'], // soft rose sakura
    ['248, 208, 218', '255, 232, 238'], // ivory blossom
  ];

  // Subtle flowing wind ribbons carrying the blossoms diagonally across the screen
  for (let b = 0; b < 3; b++) {
    const baseY = h * (0.24 + b * 0.28) + py * 0.25;
    ctx.beginPath();
    for (let x = -40; x <= w + 40; x += 48) {
      const y = baseY + Math.sin(x * 0.0045 - t * 0.9 + b * 1.7) * 28 + x * 0.07;
      if (x === -40) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(244, 184, 200, ${Math.min(0.14, 0.06 * intensityScale)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  for (const item of SAKURA_ITEMS) {
    // Diagonal sideways wind travel (top-left sweeping right & slightly down)
    const uX = (item.seedX + t * item.windSpeedX) % 1.24;
    const uY = (item.seedY + t * item.fallSpeedY) % 1.18;
    const gustWave = Math.sin(t * item.swirlFreq + item.seedX * 13) * 24;
    const x = (uX - 0.12) * w + px * 0.55;
    const y = (uY - 0.09) * h + gustWave + py * 0.3;
    const r = item.size * scaleFactor;
    const [fillRgb, strokeRgb] = tints[item.tint];
    const alpha = Math.min(0.66, (item.alpha + bass * 0.08) * intensityScale);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * item.spinSpeed + 0.65);

    if (item.isBlossom) {
      // Full 5-petal sakura blossom spinning in the breeze
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p * Math.PI * 2) / 5);
        ctx.translate(0, -r * 0.58);
        drawSakuraPetal(ctx, r * 0.56, fillRgb, strokeRgb, alpha);
        ctx.restore();
      }
      // Golden-cream blossom center & stamens
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.2, r * 0.18), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(246, 214, 146, ${alpha * 0.85})`;
      ctx.fill();
    } else {
      // Single wind-swept notched petal fluttering on its edge
      const flutter = 0.52 + 0.48 * Math.abs(Math.cos(t * 1.1 + item.seedY * 10));
      ctx.scale(flutter, 1);
      drawSakuraPetal(ctx, r, fillRgb, strokeRgb, alpha);
    }

    ctx.restore();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* MASTER DISPATCHER                                                          */
/* -------------------------------------------------------------------------- */

export function drawNaturePattern(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  patternId: BackgroundPatternId,
  patternOpacity: number,
  t: number,
  px: number,
  py: number,
  bass: number
) {
  ctx.clearRect(0, 0, w, h);

  // Subtle ambient atmospheric glow (preserved across all patterns)
  const g1 = ctx.createRadialGradient(
    w * 0.18 + px,
    h * 0.16 + py,
    20,
    w * 0.18 + px,
    h * 0.16 + py,
    w * 0.45
  );
  g1.addColorStop(0, `rgba(217, 155, 38, ${0.06 + bass * 0.08})`);
  g1.addColorStop(1, 'rgba(11, 14, 13, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const g2 = ctx.createRadialGradient(
    w * 0.84 - px,
    h * 0.82 - py,
    20,
    w * 0.84 - px,
    h * 0.82 - py,
    w * 0.45
  );
  g2.addColorStop(0, `rgba(62, 158, 110, ${0.06 + bass * 0.07})`);
  g2.addColorStop(1, 'rgba(11, 14, 13, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);

  if (patternOpacity <= 0.005) return;

  // Normalized so 0.55 (default) equals 1.0x calibrated baseline translucency
  const intensityScale = patternOpacity / 0.55;
  const scaleFactor = Math.max(0.68, Math.min(1.18, Math.min(w, h) / 760));

  switch (patternId) {
    case 'churos-viento':
      drawChurosViento(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'lineas-topograficas':
      drawLineasTopograficas(ctx, w, h, intensityScale, t, px, py, bass);
      break;
    case 'churos-ancestrales':
      drawChurosAncestrales(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'pinturas-rupestres':
      drawPinturasRupestres(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'olas-mar':
      drawOlasMar(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'hojas-naturaleza':
      drawHojasNaturaleza(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'frailejones':
      drawFrailejones(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'volcanes':
      drawVolcanes(ctx, w, h, intensityScale, t, px, py, bass);
      break;
    case 'lluvia-paramo':
      drawLluviaParamo(ctx, w, h, intensityScale, t, px, py, bass);
      break;
    case 'estrellas-andinas':
      drawEstrellasAndinas(ctx, w, h, intensityScale, t, px, py, bass);
      break;
    case 'luciernagas-bosque':
      drawLuciernagasBosque(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'aurora-nocturna':
      drawAuroraNocturna(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'colibries-niebla':
      drawColibriesNiebla(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'luna-fases':
      drawLunaFases(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'copos-nieve':
      drawCoposNieve(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'hojas-otono':
      drawHojasOtono(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
    case 'flor-sakura':
      drawFlorSakura(ctx, w, h, scaleFactor, intensityScale, t, px, py, bass);
      break;
  }
}
