import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crop,
  Maximize2,
  Move,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useModalDismiss } from '../hooks/useModalDismiss';

export type CropAspectPreset = '1:1' | '16:9' | '4:3' | '3:4' | 'original';

export interface PendingCropImage {
  file: File;
  mimeType: string;
  previewUrl: string;
}

export interface CroppedImageResult {
  filename: string;
  mimeType: string;
  dataBase64: string;
}

interface ImageCropModalProps {
  pending: PendingCropImage | null;
  defaultAspect?: CropAspectPreset;
  circularGuide?: boolean;
  title?: string;
  uploading?: boolean;
  onCancel: () => void;
  onConfirm: (result: CroppedImageResult) => void;
}

const ASPECT_OPTIONS: { id: CropAspectPreset; label: string; ratio: number | null }[] = [
  { id: '1:1', label: '1:1 Logo / Cuadrado', ratio: 1 },
  { id: '16:9', label: '16:9 Portada', ratio: 16 / 9 },
  { id: '4:3', label: '4:3 Tarjeta', ratio: 4 / 3 },
  { id: '3:4', label: '3:4 Vertical', ratio: 3 / 4 },
  { id: 'original', label: 'Original', ratio: null },
];

const VIEWPORT_MAX_W = 460;
const VIEWPORT_MAX_H = 340;
const MAX_OUTPUT_EDGE = 1600;
const MAX_LOGO_EDGE = 512;
const WEBP_QUALITY = 0.82;
const JPEG_QUALITY = 0.84;
const AUTO_OPTIMIZE_MIN_BYTES = 280 * 1024;

let cachedWebpSupport: boolean | null = null;
function supportsWebPEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') return false;
  try {
    const test = document.createElement('canvas');
    test.width = 1;
    test.height = 1;
    cachedWebpSupport = test.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function replaceExtensionForMime(filename: string, mimeType: string): string {
  const ext =
    mimeType === 'image/webp'
      ? '.webp'
      : mimeType === 'image/png'
      ? '.png'
      : mimeType === 'image/jpeg'
      ? '.jpg'
      : '';
  if (!ext) return filename;
  const cleaned = filename.replace(/\.[a-zA-Z0-9]+$/, '');
  return `${cleaned || 'imagen'}${ext}`;
}

function pickOptimizedMime(sourceMime: string, isLogo: boolean): string {
  if (isLogo && sourceMime === 'image/png') return 'image/png';
  if (supportsWebPEncoding()) return 'image/webp';
  return sourceMime === 'image/png' ? 'image/png' : 'image/jpeg';
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

export function inferImageMimeType(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return '';
}

function getViewportSize(aspectRatio: number): { width: number; height: number } {
  const maxW =
    typeof window !== 'undefined'
      ? Math.min(VIEWPORT_MAX_W, Math.max(220, window.innerWidth - 88))
      : VIEWPORT_MAX_W;
  let width = maxW;
  let height = Math.round(width / aspectRatio);
  if (height > VIEWPORT_MAX_H) {
    height = VIEWPORT_MAX_H;
    width = Math.round(height * aspectRatio);
  }
  return { width: Math.max(180, width), height: Math.max(180, height) };
}

export function ImageCropModal({
  pending,
  defaultAspect = 'original',
  circularGuide = false,
  title = 'Visualizar y recortar imagen',
  uploading = false,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const [aspect, setAspect] = useState<CropAspectPreset>(defaultAspect);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState('');

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; ox: number; oy: number } | null>(
    null
  );

  useModalDismiss(Boolean(pending) && !uploading && !processing, onCancel);

  useEffect(() => {
    if (!pending) return;
    setAspect(defaultAspect);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setNaturalSize(null);
    setLocalError('');
  }, [pending?.previewUrl, defaultAspect]);

  const rotatedDims = useMemo(() => {
    if (!naturalSize) return { w: 1, h: 1 };
    const swapped = rotation === 90 || rotation === 270;
    return {
      w: swapped ? naturalSize.h : naturalSize.w,
      h: swapped ? naturalSize.w : naturalSize.h,
    };
  }, [naturalSize, rotation]);

  const effectiveRatio = useMemo(() => {
    const found = ASPECT_OPTIONS.find((opt) => opt.id === aspect);
    if (found && found.ratio !== null) return found.ratio;
    return rotatedDims.w / Math.max(1, rotatedDims.h);
  }, [aspect, rotatedDims]);

  const viewport = useMemo(() => getViewportSize(effectiveRatio), [effectiveRatio]);

  // Base scale that makes the rotated image cover the entire crop viewport at zoom = 1
  const baseCoverScale = useMemo(() => {
    if (!naturalSize) return 1;
    return Math.max(viewport.width / rotatedDims.w, viewport.height / rotatedDims.h);
  }, [naturalSize, viewport, rotatedDims]);

  const clampOffset = useCallback(
    (rawX: number, rawY: number, nextZoom: number) => {
      if (!naturalSize) return { x: 0, y: 0 };
      const dispW = rotatedDims.w * baseCoverScale * nextZoom;
      const dispH = rotatedDims.h * baseCoverScale * nextZoom;
      const maxX = Math.max(0, (dispW - viewport.width) / 2);
      const maxY = Math.max(0, (dispH - viewport.height) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, rawX)),
        y: Math.max(-maxY, Math.min(maxY, rawY)),
      };
    },
    [naturalSize, rotatedDims, baseCoverScale, viewport]
  );

  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, aspect, rotation, naturalSize, clampOffset]);

  if (!pending) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy, zoom));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    setZoom((prev) => Number(Math.max(1, Math.min(4, prev + delta)).toFixed(2)));
  };

  const handleRotate = () => {
    setRotation((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270));
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleExportCropped = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize) {
      setLocalError('Espera a que la imagen termine de cargar.');
      return;
    }
    setLocalError('');
    setProcessing(true);
    try {
      const displayScale = baseCoverScale * zoom;
      const isLogo = Boolean(circularGuide) || /logo|favicon/i.test(pending.file.name);
      const maxEdge = isLogo ? MAX_LOGO_EDGE : MAX_OUTPUT_EDGE;
      // Preserve sharp source resolution inside the crop window, capped to maxEdge
      const rawOutW = Math.round(viewport.width / displayScale);
      const rawOutH = Math.round(viewport.height / displayScale);
      const downscale = Math.min(1, maxEdge / Math.max(rawOutW, rawOutH, 1));
      const outW = Math.max(64, Math.round(rawOutW * downscale));
      const outH = Math.max(64, Math.round(rawOutH * downscale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo inicializar el recortador de imagen.');

      const outMime = pickOptimizedMime(pending.mimeType, isLogo);

      if (outMime === 'image/jpeg') {
        ctx.fillStyle = '#0B0E0D';
        ctx.fillRect(0, 0, outW, outH);
      }

      const ratioToCanvas = outW / viewport.width;
      ctx.save();
      ctx.translate(outW / 2 + offset.x * ratioToCanvas, outH / 2 + offset.y * ratioToCanvas);
      ctx.rotate((rotation * Math.PI) / 180);
      const drawScale = displayScale * ratioToCanvas;
      const drawW = naturalSize.w * drawScale;
      const drawH = naturalSize.h * drawScale;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      const quality = outMime === 'image/webp' ? WEBP_QUALITY : JPEG_QUALITY;
      const dataBase64 =
        outMime === 'image/png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL(outMime, quality);

      onConfirm({
        filename: replaceExtensionForMime(pending.file.name, outMime),
        mimeType: outMime,
        dataBase64,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'No se pudo recortar la imagen.');
    } finally {
      setProcessing(false);
    }
  };

  const handleUseOriginal = async () => {
    setLocalError('');
    setProcessing(true);
    try {
      const rawDataUrl = await readFileAsDataUrl(pending.file);
      const img = imgRef.current;
      const isVectorOrAnimated =
        pending.mimeType === 'image/svg+xml' || pending.mimeType === 'image/gif';
      const isLogo = Boolean(circularGuide) || /logo|favicon/i.test(pending.file.name);
      const maxEdge = isLogo ? MAX_LOGO_EDGE : MAX_OUTPUT_EDGE;

      const needsOptimize =
        !isVectorOrAnimated &&
        Boolean(img && naturalSize) &&
        (pending.file.size > AUTO_OPTIMIZE_MIN_BYTES ||
          (naturalSize && Math.max(naturalSize.w, naturalSize.h) > maxEdge));

      if (needsOptimize && img && naturalSize) {
        const downscale = Math.min(1, maxEdge / Math.max(naturalSize.w, naturalSize.h, 1));
        const outW = Math.max(64, Math.round(naturalSize.w * downscale));
        const outH = Math.max(64, Math.round(naturalSize.h * downscale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const outMime = pickOptimizedMime(pending.mimeType, isLogo);
          if (outMime === 'image/jpeg') {
            ctx.fillStyle = '#0B0E0D';
            ctx.fillRect(0, 0, outW, outH);
          }
          ctx.drawImage(img, 0, 0, outW, outH);
          const quality = outMime === 'image/webp' ? WEBP_QUALITY : JPEG_QUALITY;
          const optimizedDataUrl =
            outMime === 'image/png'
              ? canvas.toDataURL('image/png')
              : canvas.toDataURL(outMime, quality);
          if (optimizedDataUrl.length < rawDataUrl.length) {
            onConfirm({
              filename: replaceExtensionForMime(pending.file.name, outMime),
              mimeType: outMime,
              dataBase64: optimizedDataUrl,
            });
            return;
          }
        }
      }

      onConfirm({
        filename: pending.file.name,
        mimeType: pending.mimeType,
        dataBase64: rawDataUrl,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'No se pudo leer la imagen original.');
    } finally {
      setProcessing(false);
    }
  };

  const busy = uploading || processing;
  const imgDisplayW = naturalSize ? naturalSize.w * baseCoverScale * zoom : 0;
  const imgDisplayH = naturalSize ? naturalSize.h * baseCoverScale * zoom : 0;

  const modalNode = (
    <div
      data-testid="image-crop-modal"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[94vh] overflow-y-auto rounded-2xl border border-[#D99B26]/40 bg-[#121715] p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#F3EFE6]/10 pb-3">
          <div className="space-y-0.5 min-w-0">
            <h3 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
              <Crop className="w-5 h-5 text-[#EAB344] shrink-0" aria-hidden="true" />
              <span>{title}</span>
            </h3>
            <p className="text-xs text-[#9AA59F] truncate">
              Arrastra la imagen para encuadrar y ajusta el zoom antes de subir ·{' '}
              <span className="font-mono text-[#F3EFE6]/80">{pending.file.name}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cerrar recortador"
            className="p-2 rounded-lg text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#181F1C] disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Aspect ratio selector */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Proporción de recorte">
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={busy}
              onClick={() => setAspect(opt.id)}
              aria-pressed={aspect === opt.id}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                aspect === opt.id
                  ? 'bg-[#D99B26] text-[#0B0E0D] font-semibold'
                  : 'border border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Interactive crop viewport */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#F3EFE6]/10 bg-[#070908] p-4 select-none">
          <div
            data-testid="image-crop-viewport"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{
              width: `${viewport.width}px`,
              height: `${viewport.height}px`,
              touchAction: 'none',
            }}
            className={`relative overflow-hidden rounded-xl border-2 border-[#EAB344] bg-[repeating-conic-gradient(#1a211e_0%_25%,#101513_0%_50%)] bg-[length:16px_16px] shadow-inner ${
              dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <img
              ref={imgRef}
              src={pending.previewUrl}
              alt="Vista previa para recortar"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setNaturalSize({
                  w: el.naturalWidth || 1,
                  h: el.naturalHeight || 1,
                });
              }}
              style={
                naturalSize
                  ? {
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: `${imgDisplayW}px`,
                      height: `${imgDisplayH}px`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
                      transformOrigin: 'center center',
                    }
                  : { opacity: 0 }
              }
            />

            {/* Rule-of-thirds overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
            >
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/15" />
              ))}
            </div>

            {/* Optional circular guide when framing a square logo */}
            {circularGuide && aspect === '1:1' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full border-2 border-dashed border-[#EAB344]/80 shadow-[0_0_0_999px_rgba(0,0,0,0.28)]"
              />
            )}
          </div>

          <p className="mt-2.5 text-[11px] text-[#9AA59F] flex items-center gap-1.5">
            <Move className="w-3.5 h-3.5 text-[#EAB344]" aria-hidden="true" />
            Arrastra para mover · Rueda del mouse o control deslizante para acercar
          </p>
        </div>

        {/* Zoom & Rotate controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] px-3.5 py-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <button
              type="button"
              disabled={busy || zoom <= 1}
              onClick={() => setZoom((z) => Number(Math.max(1, z - 0.15).toFixed(2)))}
              aria-label="Alejar zoom"
              className="p-1.5 rounded-lg border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-40"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              aria-label="Nivel de zoom"
              data-testid="image-crop-zoom-slider"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              disabled={busy}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-[#D99B26]"
            />
            <button
              type="button"
              disabled={busy || zoom >= 4}
              onClick={() => setZoom((z) => Number(Math.min(4, z + 0.15).toFixed(2)))}
              aria-label="Acercar zoom"
              className="p-1.5 rounded-lg border border-[#F3EFE6]/12 text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-40"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <span className="font-mono text-xs text-[#EAB344] tabular-nums w-11 text-right">
              {Math.round(zoom * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={handleRotate}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
            >
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
              Girar 90°
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/12 bg-[#121715] text-xs text-[#9AA59F] hover:text-[#F3EFE6]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reiniciar
            </button>
          </div>
        </div>

        {localError && <p className="text-xs text-red-400">{localError}</p>}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F3EFE6]/10">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#9AA59F] hover:text-[#F3EFE6] disabled:opacity-50"
          >
            Cancelar
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleUseOriginal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-50"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              Subir original
            </button>
            <button
              type="button"
              disabled={busy || !naturalSize}
              onClick={handleExportCropped}
              data-testid="image-crop-confirm-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              {busy ? 'Subiendo...' : 'Recortar y subir'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
