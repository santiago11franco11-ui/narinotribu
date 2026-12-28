import { useEffect, useRef, useState } from 'react';

type BurstKind = 'leaf' | 'heart' | 'fire';

interface BurstParticle {
  id: number;
  kind: BurstKind;
  x: number;
  y: number;
  dx: number;
  dy: number;
  scale: number;
  rotate: number;
  color: string;
}

const LEAF_COLORS = ['#3E9E6E', '#5BBF8A', '#2F7D56', '#86D99F', '#4DA86A'];
const HEART_COLORS = ['#EF4444', '#F43F5E', '#FB7185', '#EC4899', '#E11D48'];
const FIRE_COLORS = ['#F97316', '#FB923C', '#FACC15', '#EF4444', '#FDE047'];

const INTERACTIVE_SELECTOR =
  'a, button, [role="button"], select, summary, label[for], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"], .cursor-pointer';

const EVENT_HEART_SELECTOR =
  '[data-cursor-fx="heart"], [data-testid^="exp-card-"], [data-testid^="featured-exp-"], [data-testid^="hero-card-active"], [data-testid^="departure-option-"]';

const CANCEL_FIRE_SELECTOR = '[data-cursor-fx="fire"]';

const CANCEL_FIRE_TEXT_RE =
  /cancelar\s+(el\s+)?(pago|reserva|pedido)|s[ií],\s*cancelar|anular\s+(el\s+)?(pago|reserva|pedido)|devoluci[oó]n\s+de\s+dinero/i;

function classifyClickBurst(target: Element): BurstKind | null {
  const interactive = target.closest(INTERACTIVE_SELECTOR);
  if (!interactive) return null;
  if (
    interactive.getAttribute('aria-disabled') === 'true' ||
    (interactive instanceof HTMLButtonElement && interactive.disabled) ||
    (interactive instanceof HTMLInputElement && interactive.disabled)
  ) {
    return null;
  }

  if (target.closest(CANCEL_FIRE_SELECTOR)) return 'fire';
  const btn = target.closest('button, a, [role="button"]');
  if (btn) {
    const labelText = (btn.textContent || '').trim();
    if (CANCEL_FIRE_TEXT_RE.test(labelText)) return 'fire';
  }

  if (target.closest(EVENT_HEART_SELECTOR)) return 'heart';

  return 'leaf';
}

function playBurstChime(kind: BurstKind) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (kind === 'heart') {
      const freqs = [1046.5, 1318.51, 1567.98];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.045;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.038, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    } else if (kind === 'fire') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    } else {
      // Soft organic double-note leaf chime
      const freqs = [659.25, 880];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.035;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.026, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.22);
      });
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 550);
  } catch {
    // Web Audio unavailable or blocked by autoplay policy
  }
}

export function CustomCursorEffects() {
  const [particles, setParticles] = useState<BurstParticle[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;

      const kind = classifyClickBurst(target);
      if (!kind) return;

      playBurstChime(kind);

      if (reducedMotion) return;

      const count = kind === 'fire' ? 8 : 7;
      const palette =
        kind === 'fire' ? FIRE_COLORS : kind === 'heart' ? HEART_COLORS : LEAF_COLORS;
      const baseId = idRef.current;
      idRef.current += count;

      const created: BurstParticle[] = Array.from({ length: count }, (_, i) => {
        const spread = kind === 'fire' ? 1.5 : 2.1;
        const angle =
          -Math.PI / 2 +
          ((i - (count - 1) / 2) / count) * spread +
          (Math.random() - 0.5) * 0.28;
        const speed = kind === 'fire' ? 46 + Math.random() * 48 : 42 + Math.random() * 48;
        return {
          id: baseId + i,
          kind,
          x: event.clientX,
          y: event.clientY,
          dx: Math.cos(angle) * speed,
          dy: Math.sin(angle) * speed - (kind === 'fire' ? 28 : 16),
          scale: kind === 'fire' ? 0.78 + Math.random() * 0.5 : 0.76 + Math.random() * 0.48,
          rotate: (Math.random() - 0.5) * (kind === 'leaf' ? 95 : 44),
          color: palette[i % palette.length],
        };
      });

      setParticles((prev) => [...prev.slice(-42), ...created]);

      const ids = new Set(created.map((p) => p.id));
      const cleanupTimer = window.setTimeout(() => {
        setParticles((prev) => prev.filter((p) => !ids.has(p.id)));
      }, 980);
      timersRef.current.push(cleanupTimer);
    };

    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  if (particles.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="heart-burst-layer"
      className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden"
    >
      {particles.map((p) => {
        if (p.kind === 'leaf') {
          return (
            <span
              key={p.id}
              data-testid="leaf-burst-particle"
              style={
                {
                  left: `${p.x}px`,
                  top: `${p.y}px`,
                  '--ldx': `${p.dx.toFixed(1)}px`,
                  '--ldy': `${p.dy.toFixed(1)}px`,
                  '--lscale': p.scale.toFixed(2),
                  '--lrot': `${p.rotate.toFixed(1)}deg`,
                } as React.CSSProperties
              }
              className="leaf-burst-particle absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 20C5.5 11.5 11.5 5 20.5 3.5C19 12.5 12.5 18.5 4 20Z"
                  fill={p.color}
                  stroke="#17422D"
                  strokeWidth="0.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M3.5 20.5C8.5 15.5 14 10 19.5 4.5"
                  stroke="#D8F5E3"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity="0.75"
                />
                <path
                  d="M9.5 14.5L13 13.8M12.5 11.5L15.6 10.9M8.5 15.5L10.8 17.2"
                  stroke="#D8F5E3"
                  strokeWidth="0.85"
                  strokeLinecap="round"
                  opacity="0.55"
                />
              </svg>
            </span>
          );
        }

        if (p.kind === 'fire') {
          return (
            <span
              key={p.id}
              data-testid="fire-burst-particle"
              style={
                {
                  left: `${p.x}px`,
                  top: `${p.y}px`,
                  '--fdx': `${p.dx.toFixed(1)}px`,
                  '--fdy': `${p.dy.toFixed(1)}px`,
                  '--fscale': p.scale.toFixed(2),
                  '--frot': `${p.rotate.toFixed(1)}deg`,
                } as React.CSSProperties
              }
              className="fire-burst-particle absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg width="20" height="22" viewBox="0 0 24 26" fill="none">
                <path
                  d="M12.5 1.5C13.6 5.4 17.8 7.8 19.2 12.3C20.5 16.5 18 22.8 12 24C6.2 22.8 3.6 17.2 5.4 12.5C6.1 10.6 7.4 9.1 8.4 7.7C8.4 10.2 9.4 11.4 10.4 11.8C10 8.2 10.6 4.7 12.5 1.5Z"
                  fill={p.color}
                />
                <path
                  d="M12.3 10.6C13.8 13 15.6 14.9 15.4 17.7C15.2 20.1 13.7 21.8 12 22.1C10.2 21.8 8.7 20.1 8.9 17.6C9.1 15.4 10.9 13.4 12.3 10.6Z"
                  fill="#FEF08A"
                  opacity="0.92"
                />
              </svg>
            </span>
          );
        }

        return (
          <span
            key={p.id}
            data-testid="heart-burst-particle"
            style={
              {
                left: `${p.x}px`,
                top: `${p.y}px`,
                '--hdx': `${p.dx.toFixed(1)}px`,
                '--hdy': `${p.dy.toFixed(1)}px`,
                '--hscale': p.scale.toFixed(2),
                '--hrot': `${p.rotate.toFixed(1)}deg`,
              } as React.CSSProperties
            }
            className="heart-burst-particle absolute -translate-x-1/2 -translate-y-1/2"
          >
            <svg width="18" height="17" viewBox="0 0 24 22" fill="none">
              <path
                d="M12 20.5C11.4 20 2 13.8 2 7.2C2 3.8 4.7 1.3 7.8 1.3C9.8 1.3 11.2 2.4 12 3.7C12.8 2.4 14.2 1.3 16.2 1.3C19.3 1.3 22 3.8 22 7.2C22 13.8 12.6 20 12 20.5Z"
                fill={p.color}
              />
              <path
                d="M12 18.9C15.5 15.8 19.6 11.4 19.6 7.4C19.6 5.2 18.3 3.7 16.7 3.5C17.8 4.9 18 6.9 17 9.1C15.9 11.8 13.8 14.4 11.7 16.4Z"
                fill="#9F1239"
                opacity="0.28"
              />
              <path
                d="M5.9 7.2C5.9 5.3 7.1 4 8.8 4"
                stroke="#FFFFFF"
                strokeWidth="1.7"
                strokeLinecap="round"
                opacity="0.88"
              />
              <circle cx="7.4" cy="9.6" r="0.9" fill="#FFFFFF" opacity="0.65" />
            </svg>
          </span>
        );
      })}
    </div>
  );
}
