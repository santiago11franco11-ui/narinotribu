import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../utils/soundEngine';
import { drawNaturePattern } from '../utils/natureCanvasDrawers';
import { computeCanvasParallax } from '../utils/mobileMotion';
import { useResolvedMediaUrl } from '../utils/cloudStore';
import {
  clampPatternOpacity,
  clampPatternRandomIntervalSec,
  DEFAULT_BACKGROUND_PATTERN,
  isValidBackgroundPatternId,
  normalizeBackgroundPatternPool,
  pickNextRandomBackgroundPattern,
} from '../utils/tribuLogic';
import type { BackgroundPatternId, SiteConfig } from '../types/tribu';

interface AndeanCanvasProps {
  soundActive: boolean;
  siteConfig: SiteConfig;
}

const PRESET_COLORS: Record<SiteConfig['backgroundPreset'], string> = {
  'obsidian-volcan': '#0B0E0D',
  'bosque-niebla': '#0D1714',
  'noche-cocha': '#0A131A',
  'tierra-paramo': '#15120E',
  custom: '#0B0E0D',
};

export function AndeanCanvas({ soundActive, siteConfig }: AndeanCanvasProps) {
  const bgRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0.5, y: 0.5 });
  const scrollYRef = useRef(0);
  const activeRef = useRef(soundActive);
  const drawNowRef = useRef<(() => void) | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const resolvedBackgroundMediaUrl = useResolvedMediaUrl(siteConfig.backgroundMediaUrl);

  const configuredPattern: BackgroundPatternId = isValidBackgroundPatternId(
    siteConfig.backgroundPattern
  )
    ? siteConfig.backgroundPattern
    : DEFAULT_BACKGROUND_PATTERN;
  const activePatternOpacity = clampPatternOpacity(siteConfig.backgroundPatternOpacity);
  const randomEnabled = Boolean(siteConfig.backgroundPatternRandomEnabled);
  const randomIntervalSec = clampPatternRandomIntervalSec(
    siteConfig.backgroundPatternRandomIntervalSec
  );
  const multiSelectEnabled = Boolean(siteConfig.backgroundPatternMultiSelectEnabled);
  const poolKey = normalizeBackgroundPatternPool(siteConfig.backgroundPatternRandomPool).join(',');

  const [displayPattern, setDisplayPattern] = useState<BackgroundPatternId>(configuredPattern);
  const [fadingOut, setFadingOut] = useState(false);

  const patternRef = useRef<BackgroundPatternId>(displayPattern);
  const patternOpacityRef = useRef<number>(activePatternOpacity);

  const baseBgColor =
    siteConfig.backgroundPreset === 'custom'
      ? siteConfig.customBgColor
      : PRESET_COLORS[siteConfig.backgroundPreset] || siteConfig.customBgColor || '#0B0E0D';

  useEffect(() => {
    activeRef.current = soundActive;
  }, [soundActive]);

  // Immediately follow manual changes from the admin panel (or initial load)
  useEffect(() => {
    setDisplayPattern(configuredPattern);
  }, [configuredPattern]);

  // Rotate randomly to another design when random mode is enabled
  useEffect(() => {
    if (!randomEnabled) {
      setFadingOut(false);
      return;
    }
    const activePool: BackgroundPatternId[] | undefined =
      multiSelectEnabled && poolKey
        ? normalizeBackgroundPatternPool(poolKey.split(','))
        : undefined;
    const intervalId = window.setInterval(() => {
      setFadingOut(true);
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
      }
      fadeTimerRef.current = window.setTimeout(() => {
        setDisplayPattern((prev) =>
          pickNextRandomBackgroundPattern(prev, Math.random(), activePool)
        );
        setFadingOut(false);
      }, 260);
    }, randomIntervalSec * 1000);

    return () => {
      window.clearInterval(intervalId);
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };
  }, [randomEnabled, randomIntervalSec, configuredPattern, multiSelectEnabled, poolKey]);

  useEffect(() => {
    patternRef.current = displayPattern;
    patternOpacityRef.current = activePatternOpacity;
    drawNowRef.current?.();
  }, [displayPattern, activePatternOpacity]);

  useEffect(() => {
    document.body.style.backgroundColor = baseBgColor;
    document.documentElement.style.backgroundColor = baseBgColor;
  }, [baseBgColor]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bgCanvas = bgRef.current;
    const waveCanvas = waveRef.current;
    if (!bgCanvas || !waveCanvas) return;

    const bgCtx = bgCanvas.getContext('2d');
    const waveCtx = waveCanvas.getContext('2d');
    if (!bgCtx || !waveCtx) return;

    let phase = 0;
    let cssWidth = window.innerWidth;
    let cssHeight = window.innerHeight;
    let isTouchDevice =
      window.matchMedia('(hover: none)').matches || window.innerWidth < 768;

    const renderBg = (t: number) => {
      const { bass } = activeRef.current ? soundEngine.getEnergy() : { bass: 0 };
      const { px, py } = computeCanvasParallax({
        pointerX: pointerRef.current.x,
        pointerY: pointerRef.current.y,
        scrollY: scrollYRef.current,
        phase: t,
        isTouchDevice,
        reducedMotion: prefersReducedMotion,
      });
      drawNaturePattern(
        bgCtx,
        cssWidth,
        cssHeight,
        patternRef.current,
        patternOpacityRef.current,
        t,
        px,
        py,
        bass
      );
    };

    drawNowRef.current = () => renderBg(phase);

    const drawWaveform = () => {
      const w = waveCanvas.width;
      const h = waveCanvas.height;
      waveCtx.clearRect(0, 0, w, h);
      if (!activeRef.current) return;

      const bins = soundEngine.getBins(36);
      const barWidth = w / bins.length;
      for (let i = 0; i < bins.length; i++) {
        const val = Math.max(0.06, bins[i]);
        const barH = val * (h * 0.72);
        const x = i * barWidth;
        const grad = waveCtx.createLinearGradient(0, h, 0, h - barH);
        grad.addColorStop(0, 'rgba(62, 158, 110, 0.24)');
        grad.addColorStop(1, 'rgba(217, 155, 38, 0.34)');
        waveCtx.fillStyle = grad;
        waveCtx.fillRect(x + 2, h - barH, Math.max(2, barWidth - 4), barH);
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssWidth = window.innerWidth;
      cssHeight = window.visualViewport?.height || window.innerHeight;
      isTouchDevice =
        window.matchMedia('(hover: none)').matches || window.innerWidth < 768;
      bgCanvas.width = Math.round(cssWidth * dpr);
      bgCanvas.height = Math.round(cssHeight * dpr);
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      waveCanvas.width = Math.min(window.innerWidth, 1440);
      waveCanvas.height = 180;

      renderBg(phase);
      drawWaveform();
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('orientationchange', resize, { passive: true });
    window.visualViewport?.addEventListener('resize', resize);

    const onMove = (e: PointerEvent) => {
      const nx = e.clientX / Math.max(1, window.innerWidth);
      const ny = e.clientY / Math.max(1, window.innerHeight);
      pointerRef.current = { x: nx, y: ny };
      soundEngine.setPointer(nx, ny);
    };
    const onScroll = () => {
      scrollYRef.current = window.scrollY || 0;
    };
    scrollYRef.current = window.scrollY || 0;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    let rafId = 0;
    let lastFrame = 0;
    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);
      const minDelta = activeRef.current ? 38 : 55;
      if (now - lastFrame < minDelta) return;
      lastFrame = now;
      phase += activeRef.current ? 0.026 : 0.012;
      renderBg(phase);
      if (activeRef.current) {
        drawWaveform();
      }
    };

    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      renderBg(phase);
      drawWaveform();
    }

    return () => {
      drawNowRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, [soundActive]);

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="site-background-layer"
        data-preset={siteConfig.backgroundPreset}
        className="fixed inset-0 z-0 pointer-events-none transition-colors duration-500"
        style={{ backgroundColor: baseBgColor }}
      >
        {siteConfig.backgroundMediaType === 'image' && resolvedBackgroundMediaUrl && (
          <img
            src={resolvedBackgroundMediaUrl}
            alt=""
            data-testid="site-background-image"
            decoding="async"
            fetchPriority="high"
            className="w-full h-full object-cover transition-opacity duration-200"
            style={{ opacity: siteConfig.backgroundOpacity }}
          />
        )}
        {siteConfig.backgroundMediaType === 'video' && resolvedBackgroundMediaUrl && (
          <video
            src={resolvedBackgroundMediaUrl}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            data-testid="site-background-video"
            className="w-full h-full object-cover transition-opacity duration-200"
            style={{ opacity: siteConfig.backgroundOpacity }}
          />
        )}
      </div>
      <canvas
        ref={bgRef}
        aria-hidden="true"
        data-testid="andean-wind-churos-canvas"
        data-pattern={displayPattern}
        data-pattern-opacity={String(activePatternOpacity)}
        data-pattern-random={randomEnabled ? 'true' : 'false'}
        data-pattern-interval-sec={String(randomIntervalSec)}
        className={`fixed inset-0 w-full h-full pointer-events-none z-[1] transition-opacity duration-300 ${
          fadingOut ? 'opacity-0' : 'opacity-100'
        }`}
      />
      <canvas
        ref={waveRef}
        aria-hidden="true"
        data-testid="andean-audio-canvas"
        className="fixed inset-x-0 bottom-0 w-full h-[180px] pointer-events-none z-[1] opacity-80"
      />
    </>
  );
}
