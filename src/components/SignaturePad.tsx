import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eraser, PenTool } from 'lucide-react';
import { sanitizeConsentSignatureDataUrl } from '../utils/tribuLogic';

interface SignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  error?: string;
  signerName?: string;
  id?: string;
  testIdPrefix?: string;
  compact?: boolean;
  label?: string;
  helperText?: string;
}

const LOGICAL_WIDTH = 560;
const LOGICAL_HEIGHT = 170;

export function SignaturePad({
  value,
  onChange,
  error,
  signerName,
  id = 'prof-signature-canvas',
  testIdPrefix,
  compact = false,
  label = 'Firma del participante',
  helperText = 'Dibuja tu firma con el dedo o el ratón; quedará estampada en tu documento de consentimiento informado.',
}: SignaturePadProps) {
  const fieldTestId = testIdPrefix ? `${testIdPrefix}-field` : 'signature-pad-field';
  const statusTestId = testIdPrefix ? `${testIdPrefix}-status-signed` : 'signature-status-signed';
  const clearTestId = testIdPrefix ? `${testIdPrefix}-clear-btn` : 'signature-clear-btn';
  const canvasTestId = testIdPrefix ? `${testIdPrefix}-canvas` : 'signature-pad-canvas';
  const errorTestId = testIdPrefix ? `${testIdPrefix}-error` : 'signature-pad-error';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastEmittedRef = useRef<string>('');
  const [hasSignature, setHasSignature] = useState(Boolean(sanitizeConsentSignatureDataUrl(value)));

  // Hydrate canvas when an existing saved signature is passed in (e.g. when reopening profile modal)
  useEffect(() => {
    const clean = sanitizeConsentSignatureDataUrl(value);
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!clean) {
      if (lastEmittedRef.current !== '') {
        lastEmittedRef.current = '';
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      hasStrokeRef.current = false;
      setHasSignature(false);
      return;
    }

    if (clean === lastEmittedRef.current) {
      setHasSignature(true);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      hasStrokeRef.current = true;
      lastEmittedRef.current = clean;
      setHasSignature(true);
    };
    img.src = clean;

    return () => {
      cancelled = true;
    };
  }, [value]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const configureStrokeStyle = (ctx: CanvasRenderingContext2D) => {
    ctx.strokeStyle = '#162C4E';
    ctx.fillStyle = '#162C4E';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const commitCanvasSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) return;
    const dataUrl = sanitizeConsentSignatureDataUrl(canvas.toDataURL('image/png'));
    if (dataUrl) {
      lastEmittedRef.current = dataUrl;
      setHasSignature(true);
      onChange(dataUrl);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    hasStrokeRef.current = true;
    lastPointRef.current = pt;

    configureStrokeStyle(ctx);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
    ctx.fill();
    setHasSignature(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getCanvasPoint(e);
    const prev = lastPointRef.current || pt;

    configureStrokeStyle(ctx);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    const midX = (prev.x + pt.x) / 2;
    const midY = (prev.y + pt.y) / 2;
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer was already released
    }
    commitCanvasSnapshot();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    drawingRef.current = false;
    hasStrokeRef.current = false;
    lastPointRef.current = null;
    lastEmittedRef.current = '';
    setHasSignature(false);
    onChange('');
  };

  return (
    <div className="space-y-2" data-testid={fieldTestId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <label
            htmlFor={id}
            className="text-xs font-medium text-[#F3EFE6] flex items-center gap-1.5"
          >
            <PenTool className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
            <span>{label}</span>
          </label>
          <p className="text-[11px] text-[#9AA59F]">{helperText}</p>
        </div>

        <div className="flex items-center gap-2">
          {hasSignature && (
            <span
              data-testid={statusTestId}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3E9E6E]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Firma lista
            </span>
          )}
          <button
            type="button"
            data-testid={clearTestId}
            onClick={handleClear}
            disabled={!hasSignature}
            aria-label="Limpiar firma"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] px-2.5 py-1.5 text-[11px] font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
            Limpiar firma
          </button>
        </div>
      </div>

      <div
        className={`relative overflow-hidden rounded-xl border bg-[#FAF8F4] transition-colors ${
          error
            ? 'border-red-500/80 ring-1 ring-red-500/40'
            : hasSignature
            ? 'border-[#3E9E6E]/70'
            : 'border-[#D99B26]/45'
        }`}
      >
        {/* Subtle paper baseline & watermark rendered underneath the transparent canvas */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex flex-col justify-end px-4 ${
            compact ? 'pb-2.5' : 'pb-4'
          }`}
        >
          {!hasSignature && (
            <div className="flex-1 flex items-center justify-center">
              <span className="text-xs sm:text-sm font-medium text-[#162C4E]/35 select-none">
                Dibuja tu firma aquí
              </span>
            </div>
          )}
          <div className="border-b border-dashed border-[#162C4E]/30 w-full" />
          <div className="flex items-center justify-between pt-1 text-[10px] font-mono text-[#162C4E]/50">
            <span className="truncate">
              {signerName?.trim() ? `Firma de ${signerName.trim()}` : 'Firma manuscrita digital'}
            </span>
            <span className="shrink-0 ml-2">Nariño Tribu · RNT 299665</span>
          </div>
        </div>

        <canvas
          id={id}
          ref={canvasRef}
          width={LOGICAL_WIDTH}
          height={LOGICAL_HEIGHT}
          data-testid={canvasTestId}
          data-signed={hasSignature ? 'true' : 'false'}
          aria-label={
            signerName?.trim()
              ? `Cuadro de firma manuscrita de ${signerName.trim()}`
              : 'Cuadro de firma manuscrita para el consentimiento informado'
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`relative z-10 block w-full ${
            compact ? 'h-28 sm:h-32' : 'h-36 sm:h-40'
          } cursor-crosshair touch-none select-none`}
        />
      </div>

      {error && (
        <p role="alert" data-testid={errorTestId} className="text-[11px] text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
