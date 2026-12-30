import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SafeImage } from './SafeImage';
import { ExpeditionPosterFace } from './ExpeditionPosterCard';
import { formatDepartureDisplayDate } from '../utils/tribuLogic';
import {
  computeAmbientFlyerTilt,
  computeDragFlyerTilt,
  computeSecondaryCardOffset,
  type GyroInput,
} from '../utils/mobileMotion';
import type { Expedition } from '../types/tribu';

interface TiltFlyerProps {
  expeditions: Expedition[];
  applyPreFirstTripMarkup?: boolean;
  showPrices?: boolean;
  onSelect: (expedition: Expedition) => void;
}

type CardSlot = 'active' | 'prev' | 'next' | 'hidden';

const SWIPE_THRESHOLD_PX = 52;
const DRAG_ACTIVATION_PX = 6;
const MAX_DRAG_PX = 180;

export function TiltFlyer({
  expeditions,
  applyPreFirstTripMarkup = false,
  showPrices = false,
  onSelect,
}: TiltFlyerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [isTilting, setIsTilting] = useState(false);
  const [hoveredSlot, setHoveredSlot] = useState<'prev' | 'next' | null>(null);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const prevCardRef = useRef<HTMLButtonElement | null>(null);
  const nextCardRef = useRef<HTMLButtonElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const wasDraggedRef = useRef(false);
  const gyroRef = useRef<GyroInput | null>(null);
  const isTiltingRef = useRef(false);
  const isDraggingRef = useRef(false);
  const hoveredSlotRef = useRef<'prev' | 'next' | null>(null);
  const isCompactRef = useRef(isCompactViewport);

  const count = expeditions.length;

  useEffect(() => {
    isTiltingRef.current = isTilting;
  }, [isTilting]);

  useEffect(() => {
    isDraggingRef.current = isDragging;
  }, [isDragging]);

  useEffect(() => {
    hoveredSlotRef.current = hoveredSlot;
  }, [hoveredSlot]);

  useEffect(() => {
    isCompactRef.current = isCompactViewport;
  }, [isCompactViewport]);

  useEffect(() => {
    if (count === 0) return;
    setActiveIndex((prev) => (prev >= count ? 0 : prev));
  }, [count]);

  // Track compact viewport & reduced-motion changes uniformly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncViewport = () => {
      setIsCompactViewport(window.innerWidth < 640);
      setReducedMotion(mqReduced.matches);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport, { passive: true });
    window.addEventListener('orientationchange', syncViewport, { passive: true });
    mqReduced.addEventListener?.('change', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      mqReduced.removeEventListener?.('change', syncViewport);
    };
  }, []);

  // Optional passive device gyroscope listener on mobile phones
  useEffect(() => {
    if (typeof window === 'undefined' || reducedMotion) return;
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number' || typeof e.beta === 'number') {
        gyroRef.current = {
          beta: typeof e.beta === 'number' ? e.beta : null,
          gamma: typeof e.gamma === 'number' ? e.gamma : null,
        };
      }
    };
    window.addEventListener('deviceorientation', onOrientation, { passive: true });
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, [reducedMotion]);

  // Smooth battery-friendly compositor-only 3D tilt, golden glare sweep & deck breathing (zero React re-renders)
  useEffect(() => {
    if (typeof window === 'undefined' || reducedMotion) return;
    let rafId = 0;
    let lastFrame = 0;
    const startTs = performance.now();

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || isTiltingRef.current || isDraggingRef.current) return;
      if (now - lastFrame < 45) return;
      lastFrame = now;

      const t = (now - startTs) / 1000;
      const compact = isCompactRef.current;
      const ambient = computeAmbientFlyerTilt(t, {
        isCompactViewport: compact,
        gyro: gyroRef.current,
        reducedMotion: false,
      });

      const activeEl = activeCardRef.current;
      if (activeEl) {
        const subtleYieldX =
          hoveredSlotRef.current === 'next' ? -8 : hoveredSlotRef.current === 'prev' ? 8 : 0;
        activeEl.style.transform = `perspective(1100px) translate3d(${subtleYieldX}px, ${ambient.floatY}px, 0) rotateX(${ambient.rx}deg) rotateY(${ambient.ry}deg)`;
        activeEl.style.setProperty('--gx', `${ambient.gx}%`);
        activeEl.style.setProperty('--gy', `${ambient.gy}%`);
      }

      if (hoveredSlotRef.current !== 'prev' && prevCardRef.current) {
        const prevOffset = computeSecondaryCardOffset({
          slot: 'prev',
          isHovered: false,
          dragProgress: 0,
          isCompactViewport: compact,
          ambientSec: t,
          reducedMotion: false,
        });
        prevCardRef.current.style.transform = `translate3d(${prevOffset.xPercent}%, ${prevOffset.yPx}px, 0) scale(${prevOffset.scale}) rotate(${prevOffset.rotDeg}deg)`;
      }

      if (hoveredSlotRef.current !== 'next' && nextCardRef.current) {
        const nextOffset = computeSecondaryCardOffset({
          slot: 'next',
          isHovered: false,
          dragProgress: 0,
          isCompactViewport: compact,
          ambientSec: t,
          reducedMotion: false,
        });
        nextCardRef.current.style.transform = `translate3d(${nextOffset.xPercent}%, ${nextOffset.yPx}px, 0) scale(${nextOffset.scale}) rotate(${nextOffset.rotDeg}deg)`;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion, activeIndex, count]);

  if (count === 0) return null;

  const safeActiveIndex = activeIndex % count;
  const hasMultiple = count > 1;

  const goNext = () => {
    if (!hasMultiple) return;
    setHoveredSlot(null);
    setIsTilting(false);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
    setActiveIndex((prev) => (prev + 1) % count);
  };

  const goPrev = () => {
    if (!hasMultiple) return;
    setHoveredSlot(null);
    setIsTilting(false);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
    setActiveIndex((prev) => (prev - 1 + count) % count);
  };

  const getCardSlot = (idx: number): CardSlot => {
    if (idx === safeActiveIndex) return 'active';
    if (count === 2) return 'next';
    const nextIdx = (safeActiveIndex + 1) % count;
    const prevIdx = (safeActiveIndex - 1 + count) % count;
    if (idx === nextIdx) return 'next';
    if (idx === prevIdx) return 'prev';
    return 'hidden';
  };

  const handleActivePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Allow inner CTA buttons to handle clicks cleanly without drag capture interference
    if ((e.target as HTMLElement).closest('button')) return;

    // Immediate tactile 3D tilt feedback on touch press even for single featured event
    if (e.pointerType !== 'mouse') {
      const rect = activeCardRef.current?.getBoundingClientRect();
      if (rect) {
        const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        setTilt({
          rx: Number(((0.5 - y) * 9).toFixed(2)),
          ry: Number(((x - 0.5) * 9).toFixed(2)),
          gx: Math.round(x * 100),
          gy: Math.round(y * 100),
        });
      }
    }

    if (!hasMultiple) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    wasDraggedRef.current = false;
  };

  const handleActivePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;

    if (start && hasMultiple) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;

      if (
        !wasDraggedRef.current &&
        Math.abs(dx) > DRAG_ACTIVATION_PX &&
        Math.abs(dx) >= Math.abs(dy)
      ) {
        wasDraggedRef.current = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(start.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }

      if (wasDraggedRef.current) {
        setIsTilting(false);
        const clamped = Math.max(-MAX_DRAG_PX, Math.min(MAX_DRAG_PX, dx));
        setDragX(clamped);
        return;
      }
    }

    // Smooth 3D rotational tilt & warm glare on pointer hover/touch when not swiping
    if (e.pointerType === 'mouse') {
      const rect = activeCardRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      setIsTilting(true);
      setTilt({
        rx: Number(((0.5 - y) * 11).toFixed(2)),
        ry: Number(((x - 0.5) * 11).toFixed(2)),
        gx: Math.round(x * 100),
        gy: Math.round(y * 100),
      });
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (start) {
      try {
        if (e.currentTarget.hasPointerCapture(start.pointerId)) {
          e.currentTarget.releasePointerCapture(start.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    dragStartRef.current = null;

    if (wasDraggedRef.current) {
      if (dragX <= -SWIPE_THRESHOLD_PX) {
        goNext();
      } else if (dragX >= SWIPE_THRESHOLD_PX) {
        goPrev();
      }
      setDragX(0);
      setIsDragging(false);
      // Reset flag right after click phase so dragging doesn't open the modal
      window.setTimeout(() => {
        wasDraggedRef.current = false;
      }, 40);
    }
  };

  const resetActiveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      finishDrag(e);
    }
    setIsTilting(false);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
  };

  const handleDeckKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hasMultiple) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  };

  const dragProgress = Math.min(1, Math.abs(dragX) / 140);
  const ambientTilt = computeAmbientFlyerTilt(0, {
    isCompactViewport,
    gyro: gyroRef.current,
    reducedMotion,
  });
  const dragTilt = isDragging ? computeDragFlyerTilt(dragX, MAX_DRAG_PX) : null;

  const activeGx = isDragging && dragTilt ? dragTilt.gx : isTilting ? tilt.gx : ambientTilt.gx;
  const activeGy = isDragging && dragTilt ? dragTilt.gy : isTilting ? tilt.gy : ambientTilt.gy;

  return (
    <div
      data-testid="hero-poster-deck"
      data-motion-active={!reducedMotion ? 'true' : 'false'}
      data-viewport-mode={isCompactViewport ? 'mobile' : 'desktop'}
      onKeyDown={handleDeckKeyDown}
      className={`w-full ${
        hasMultiple
          ? 'max-w-[490px] lg:w-[465px] xl:w-[500px]'
          : 'max-w-[420px] lg:w-[400px] xl:w-[440px]'
      } flex flex-col items-center gap-4 sm:gap-5 select-none`}
    >
      {/* Sobredeslizar Card Stack Stage — overflow-safe on 390px mobile screens */}
      <div
        className={`relative w-full ${
          hasMultiple ? 'px-6 sm:px-14' : 'px-1 sm:px-0'
        }`}
      >
        <div className="relative w-full aspect-[4/5] [perspective:1100px]">
          {expeditions.map((exp, idx) => {
            const slot = getCardSlot(idx);
            const isActive = slot === 'active';
            const isSecondary = slot === 'prev' || slot === 'next';
            const isHoveredSecondary = isSecondary && hoveredSlot === slot;

            let cardTransform = '';
            let zIndex = 10;
            let opacity = 1;

            if (isActive) {
              zIndex = 30;
              if (isDragging && dragTilt) {
                cardTransform = `perspective(1100px) translate3d(${dragX}px, ${dragTilt.translateY}px, 0) rotate(${dragTilt.rotateZ}deg) rotateX(${dragTilt.rx}deg) rotateY(${dragTilt.ry}deg)`;
              } else if (isTilting) {
                const subtleYieldX =
                  hoveredSlot === 'next' ? -8 : hoveredSlot === 'prev' ? 8 : 0;
                cardTransform = `perspective(1100px) translate3d(${subtleYieldX}px, 0, 0) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`;
              } else {
                const subtleYieldX =
                  hoveredSlot === 'next' ? -8 : hoveredSlot === 'prev' ? 8 : 0;
                cardTransform = `perspective(1100px) translate3d(${subtleYieldX}px, ${ambientTilt.floatY}px, 0) rotateX(${ambientTilt.rx}deg) rotateY(${ambientTilt.ry}deg)`;
              }
            } else if (slot === 'next' || slot === 'prev') {
              zIndex = isHoveredSecondary ? 25 : 20;
              const dragPromote =
                (slot === 'next' && dragX < 0) || (slot === 'prev' && dragX > 0)
                  ? dragProgress
                  : 0;
              const offset = computeSecondaryCardOffset({
                slot,
                isHovered: isHoveredSecondary,
                dragProgress: dragPromote,
                isCompactViewport,
                ambientSec: 0,
                reducedMotion,
              });
              cardTransform = `translate3d(${offset.xPercent}%, ${offset.yPx}px, 0) scale(${offset.scale}) rotate(${offset.rotDeg}deg)`;
              opacity = offset.opacity;
            } else {
              zIndex = 5;
              cardTransform = 'translate3d(0, 14px, 0) scale(0.84)';
              opacity = 0;
            }

            const transitionStyle =
              isActive && isDragging
                ? 'none'
                : isActive && isTilting
                ? 'transform 110ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 220ms ease'
                : isActive
                ? 'box-shadow 240ms ease'
                : isHoveredSecondary || isDragging
                ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease, filter 220ms ease, border-color 220ms ease, box-shadow 220ms ease'
                : 'opacity 220ms ease, filter 220ms ease, border-color 220ms ease, box-shadow 220ms ease';

            if (isActive) {
              return (
                <div
                  key={exp.id}
                  ref={activeCardRef}
                  role="button"
                  tabIndex={0}
                  data-testid="hero-card-active"
                  data-cursor-fx="heart"
                  data-expedition-id={exp.id}
                  onClick={() => {
                    if (wasDraggedRef.current) return;
                    onSelect(exp);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(exp);
                    }
                  }}
                  onPointerDown={handleActivePointerDown}
                  onPointerMove={handleActivePointerMove}
                  onPointerUp={finishDrag}
                  onPointerCancel={finishDrag}
                  onPointerLeave={resetActiveHover}
                  aria-label={`Ver detalles y reservar ${exp.title}`}
                  style={
                    {
                      transform: cardTransform,
                      zIndex,
                      opacity,
                      transition: transitionStyle,
                      touchAction: hasMultiple ? 'pan-y' : 'auto',
                      '--gx': `${activeGx}%`,
                      '--gy': `${activeGy}%`,
                    } as React.CSSProperties
                  }
                  className={`flyer-3d group absolute inset-0 rounded-2xl overflow-hidden border border-[#D99B26]/45 bg-[#121715] text-left shadow-[0_24px_64px_rgba(0,0,0,0.65)] ${
                    hasMultiple
                      ? isDragging
                        ? 'cursor-grabbing'
                        : 'cursor-grab'
                      : 'cursor-pointer'
                  }`}
                >
                  <ExpeditionPosterFace
                    expedition={exp}
                    applyPreFirstTripMarkup={applyPreFirstTripMarkup}
                    showPrices={showPrices}
                    onSelect={onSelect}
                    priceTestId="hero-card-price"
                    promoTestId="hero-card-promo"
                    showNextDepartureLabel
                    ctaLabel="Reservar"
                    headingTag="h2"
                    priority
                  />
                </div>
              );
            }

            // Secondary / hidden cards stacked underneath (card-game peek + pull to front)
            return (
              <button
                key={exp.id}
                ref={slot === 'prev' ? prevCardRef : slot === 'next' ? nextCardRef : undefined}
                type="button"
                tabIndex={isSecondary ? 0 : -1}
                aria-hidden={!isSecondary}
                data-testid={isSecondary ? `hero-card-${slot}` : undefined}
                data-hovered={isHoveredSecondary ? 'true' : 'false'}
                data-expedition-id={exp.id}
                aria-label={`Mostrar ${exp.title} al frente`}
                onPointerEnter={() => isSecondary && setHoveredSlot(slot)}
                onPointerLeave={() => setHoveredSlot((cur) => (cur === slot ? null : cur))}
                onPointerDown={() => isSecondary && setHoveredSlot(slot)}
                onMouseEnter={() => isSecondary && setHoveredSlot(slot)}
                onMouseLeave={() => setHoveredSlot((cur) => (cur === slot ? null : cur))}
                onFocus={() => isSecondary && setHoveredSlot(slot)}
                onBlur={() => setHoveredSlot((cur) => (cur === slot ? null : cur))}
                onClick={() => {
                  if (slot === 'next') goNext();
                  else if (slot === 'prev') goPrev();
                }}
                style={{
                  transform: cardTransform,
                  zIndex,
                  opacity,
                  transition: transitionStyle,
                }}
                className={`absolute inset-0 rounded-2xl overflow-hidden border text-left bg-[#121715] ${
                  isSecondary ? 'cursor-pointer' : 'pointer-events-none'
                } ${
                  isHoveredSecondary
                    ? 'border-[#EAB344]/80 shadow-[0_18px_44px_rgba(217,155,38,0.24)]'
                    : 'border-[#F3EFE6]/18 shadow-[0_16px_38px_rgba(0,0,0,0.55)]'
                }`}
              >
                <SafeImage
                  src={exp.imageUrl}
                  alt={exp.title}
                  priority={isSecondary}
                  className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-[filter,transform] duration-200 ${
                    isHoveredSecondary
                      ? 'brightness-[0.42] saturate-[0.72] scale-[1.03]'
                      : 'brightness-[0.86]'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 transition-opacity duration-200 pointer-events-none ${
                    isHoveredSecondary
                      ? 'bg-gradient-to-t from-[#0B0E0D]/95 via-[#0B0E0D]/60 to-[#0B0E0D]/40 opacity-100'
                      : 'bg-gradient-to-t from-[#0B0E0D]/75 via-[#0B0E0D]/20 to-transparent opacity-80'
                  }`}
                />
                <div className="relative z-10 h-full flex flex-col justify-between p-4">
                  <div
                    className={`flex ${
                      slot === 'prev' ? 'justify-start' : 'justify-end'
                    } transition-opacity duration-200 ${
                      isHoveredSecondary ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#0B0E0D]/85 border border-[#EAB344]/65 text-[#EAB344]">
                      {slot === 'prev' ? (
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                  <div
                    className={`transition-opacity duration-200 ${
                      isHoveredSecondary ? 'opacity-95' : 'opacity-55'
                    }`}
                  >
                    <p className="text-[11px] font-mono text-[#EAB344] truncate">
                      {formatDepartureDisplayDate(exp.dateISO, exp.dateLabel).dateText}
                    </p>
                    <p className="font-display text-sm font-semibold text-[#F3EFE6] truncate">
                      {exp.title}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation Arrows & Deck Progress Bar (only when 2+ featured expeditions) */}
      {hasMultiple && (
        <div
          data-testid="hero-deck-controls"
          className="flex items-center justify-center gap-4 pt-1"
        >
          <button
            type="button"
            onClick={goPrev}
            data-testid="hero-deck-prev"
            aria-label="Viaje anterior en portada"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-full border border-[#F3EFE6]/18 bg-[#121715]/90 text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] active:scale-95 flex items-center justify-center transition-all shrink-0"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-2.5">
            <div
              className="flex items-center gap-1.5"
              role="tablist"
              aria-label="Viajes destacados en portada"
            >
              {expeditions.map((exp, idx) => {
                const isCurrent = idx === safeActiveIndex;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    aria-label={`Ver ${exp.title}`}
                    onClick={() => {
                      setHoveredSlot(null);
                      setActiveIndex(idx);
                    }}
                    className={`h-2 sm:h-1.5 rounded-full transition-all duration-200 ${
                      isCurrent
                        ? 'w-7 sm:w-6 bg-[#D99B26]'
                        : 'w-2.5 sm:w-2 bg-[#F3EFE6]/25 hover:bg-[#F3EFE6]/50'
                    }`}
                  />
                );
              })}
            </div>
            <span
              data-testid="hero-deck-counter"
              className="font-mono text-xs text-[#9AA59F] tabular-nums"
            >
              {String(safeActiveIndex + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
            </span>
          </div>

          <button
            type="button"
            onClick={goNext}
            data-testid="hero-deck-next"
            aria-label="Siguiente viaje en portada"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-full border border-[#F3EFE6]/18 bg-[#121715]/90 text-[#F3EFE6] hover:border-[#D99B26] hover:text-[#EAB344] active:scale-95 flex items-center justify-center transition-all shrink-0"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
