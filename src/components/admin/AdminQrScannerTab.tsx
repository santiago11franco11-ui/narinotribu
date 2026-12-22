import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  ImageUp,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { tribuApi } from '../../utils/api';
import { canWriteToCloud, saveReservationToCloud } from '../../utils/cloudStore';
import {
  computeEventAttendanceStats,
  formatCheckInTimestamp,
  getReservationTravelerIdentity,
} from '../../utils/qrCheckInLogic';
import {
  buildEventDatabaseGroups,
  buildExcelXlsxBytes,
  triggerBrowserDownload,
} from '../../utils/spreadsheetExport';
import {
  formatDepartureDisplayDate,
  matchesFuzzyQuery,
  normalizeSearchText,
} from '../../utils/tribuLogic';
import type { Expedition, MemberUser, QrCheckInResponse, Reservation } from '../../types/tribu';

interface AdminQrScannerTabProps {
  expeditions: Expedition[];
  reservations: Reservation[];
  users?: MemberUser[];
  initialEventId?: string | null;
  onReservationsUpdated: (reservations: Reservation[]) => void;
}

type AttendanceFilter = 'all' | 'pending' | 'checked_in';

interface ScanHistoryEntry {
  id: string;
  code: string;
  outcome: QrCheckInResponse['outcome'];
  message: string;
  travelerName?: string;
  atISO: string;
}

function playFeedbackTone(kind: 'success' | 'warning'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      osc.frequency.setValueAtTime(170, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.34);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    }
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 500);
  } catch {
    // Non-critical audio feedback
  }
}

export function AdminQrScannerTab({
  expeditions,
  reservations,
  users = [],
  initialEventId,
  onReservationsUpdated,
}: AdminQrScannerTabProps) {
  // Build selectable events list (active catalog + any historical event with reservations)
  const eventOptions = useMemo(() => {
    const list: { id: string; title: string; dateLabel: string; activeCount: number }[] = [];
    const seen = new Set<string>();

    for (const exp of expeditions) {
      seen.add(exp.id);
      const activeCount = reservations.filter(
        (r) => r.expeditionId === exp.id && r.status !== 'Cancelada'
      ).length;
      list.push({
        id: exp.id,
        title: exp.title,
        dateLabel: exp.dateLabel,
        activeCount,
      });
    }

    for (const r of reservations) {
      if (!r.expeditionId || seen.has(r.expeditionId)) continue;
      seen.add(r.expeditionId);
      const activeCount = reservations.filter(
        (item) => item.expeditionId === r.expeditionId && item.status !== 'Cancelada'
      ).length;
      list.push({
        id: r.expeditionId,
        title: r.expeditionTitle,
        dateLabel: r.dateLabel,
        activeCount,
      });
    }

    return list.sort((a, b) => b.activeCount - a.activeCount || a.title.localeCompare(b.title, 'es'));
  }, [expeditions, reservations]);

  const [selectedEventId, setSelectedEventId] = useState<string>(() => {
    if (initialEventId && eventOptions.some((e) => e.id === initialEventId)) {
      return initialEventId;
    }
    return 'all';
  });

  useEffect(() => {
    if (initialEventId && eventOptions.some((e) => e.id === initialEventId)) {
      setSelectedEventId(initialEventId);
    }
  }, [initialEventId, eventOptions]);

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState('');

  // Scan processing state
  const [manualCode, setManualCode] = useState('');
  const [scanningBusy, setScanningBusy] = useState(false);
  const [lastResult, setLastResult] = useState<QrCheckInResponse | null>(null);
  const [scanHistory, setScanHistory] = useState<ScanHistoryEntry[]>([]);

  // Attendance list filters
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Refs for camera loop
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameScanRef = useRef<{ raw: string; at: number } | null>(null);
  const scanningBusyRef = useRef(false);
  const selectedEventIdRef = useRef(selectedEventId);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    selectedEventIdRef.current = selectedEventId;
  }, [selectedEventId]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const submitScannedCode = useCallback(
    async (rawCode: string, source: 'camera' | 'image' | 'manual') => {
      const trimmed = rawCode.trim();
      if (!trimmed || scanningBusyRef.current) return;

      scanningBusyRef.current = true;
      setScanningBusy(true);
      setCameraError('');
      try {
        const currentEvent = selectedEventIdRef.current;
        const response = await tribuApi.adminCheckInReservation({
          rawCode: trimmed,
          expeditionId: currentEvent && currentEvent !== 'all' ? currentEvent : undefined,
        });

        setLastResult(response);
        setScanHistory((prev) =>
          [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              code: response.code || trimmed,
              outcome: response.outcome,
              message: response.message,
              travelerName: response.reservation?.fullName,
              atISO: new Date().toISOString(),
            },
            ...prev,
          ].slice(0, 12)
        );

        if (response.ok && response.reservations) {
          onReservationsUpdated(response.reservations);
          if (canWriteToCloud() && response.reservation) {
            void saveReservationToCloud(response.reservation);
          }
          playFeedbackTone('success');
        } else {
          playFeedbackTone('warning');
        }

        if (source === 'manual' && response.ok) {
          setManualCode('');
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'No se pudo verificar el código QR.';
        setLastResult({
          ok: false,
          outcome: 'invalid_code',
          alreadyUsed: false,
          code: trimmed,
          message,
        });
        playFeedbackTone('warning');
      } finally {
        scanningBusyRef.current = false;
        setScanningBusy(false);
      }
    },
    [onReservationsUpdated]
  );

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      stopCamera();
      setCameraError('');
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Tu navegador o dispositivo no permite acceso directo a la cámara. Puedes subir una foto del QR o escribir el código manualmente.'
        );
        return;
      }

      setCameraStarting(true);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback without facingMode constraint (desktop webcams)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        setCameraActive(true);
        setCameraStarting(false);

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();

        let lastSampleAt = 0;
        const scanTick = (now: number) => {
          if (!streamRef.current) return;
          if (now - lastSampleAt >= 180) {
            lastSampleAt = now;
            const v = videoRef.current;
            const canvas = canvasRef.current;
            if (v && canvas && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
              if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
                canvas.width = v.videoWidth;
                canvas.height = v.videoHeight;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'attemptBoth',
                });
                if (decoded?.data && !scanningBusyRef.current) {
                  const raw = decoded.data.trim();
                  const prev = lastFrameScanRef.current;
                  // 3s hold-frame debounce so steady camera doesn't double-fire immediately
                  if (!prev || prev.raw !== raw || Date.now() - prev.at > 3000) {
                    lastFrameScanRef.current = { raw, at: Date.now() };
                    void submitScannedCode(raw, 'camera');
                  }
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanTick);
        };

        rafRef.current = requestAnimationFrame(scanTick);
      } catch (err) {
        stopCamera();
        const errName = err instanceof DOMException ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Permiso de cámara denegado. Habilita el permiso de cámara en tu navegador o escanea desde una imagen QR.'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError(
            'No se detectó una cámara disponible en este dispositivo. Puedes usar "Escanear imagen QR" o ingresar el código manualmente.'
          );
        } else {
          setCameraError(
            'No se pudo iniciar la cámara en este dispositivo. Usa "Escanear imagen QR" o el ingreso manual.'
          );
        }
      }
    },
    [facingMode, stopCamera, submitScannedCode]
  );

  const handleToggleFacingMode = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
        el.src = objectUrl;
      });

      const canvas = document.createElement('canvas');
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('No se pudo procesar la imagen.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (!decoded?.data) {
        setLastResult({
          ok: false,
          outcome: 'invalid_code',
          alreadyUsed: false,
          code: '',
          message:
            'No se detectó ningún código QR legible en la imagen seleccionada. Acerca o recorta el código QR e intenta de nuevo.',
        });
        playFeedbackTone('warning');
        return;
      }

      await submitScannedCode(decoded.data, 'image');
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'No se pudo analizar la imagen QR.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    await submitScannedCode(manualCode, 'manual');
  };

  // Attendance stats & filtered list for the selected event
  const stats = useMemo(
    () => computeEventAttendanceStats(reservations, selectedEventId),
    [reservations, selectedEventId]
  );

  const visibleReservations = useMemo(() => {
    const hasQuery = normalizeSearchText(searchQuery).length > 0;
    return reservations
      .filter((r) => {
        if (r.status === 'Cancelada') return false;
        if (selectedEventId !== 'all' && r.expeditionId !== selectedEventId) return false;
        if (attendanceFilter === 'checked_in' && !r.checkedIn) return false;
        if (attendanceFilter === 'pending' && r.checkedIn) return false;
        if (hasQuery) {
          const travelersText = (r.travelers || [])
            .map((t) => `${t.fullName} ${t.documentId}`)
            .join(' ');
          const haystack = `${r.code} ${r.fullName} ${r.documentId} ${r.email} ${r.expeditionTitle} ${travelersText}`;
          return matchesFuzzyQuery(haystack, searchQuery);
        }
        return true;
      })
      .sort((a, b) => {
        // Show recently checked-in or pending clearly: checked-in sorted by latest check-in, pending first?
        // Keep stable order: checked-in rows stay clearly visible in emerald alongside pending rows
        if (Boolean(a.checkedIn) !== Boolean(b.checkedIn)) {
          return a.checkedIn ? -1 : 1;
        }
        return (b.checkedInAt || b.createdAt).localeCompare(a.checkedInAt || a.createdAt);
      });
  }, [reservations, selectedEventId, attendanceFilter, searchQuery]);

  const handleDownloadAttendeesExcel = useCallback(() => {
    const groups = buildEventDatabaseGroups({ expeditions, reservations, users });
    if (selectedEventId !== 'all') {
      const target = groups.find(
        (g) => g.expeditionId === selectedEventId || g.eventId === selectedEventId
      );
      if (target) {
        const bytes = buildExcelXlsxBytes([target.excelSheet]);
        triggerBrowserDownload(
          bytes as unknown as BlobPart,
          target.excelFilename,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        return;
      }
    }
    if (groups.length === 0) return;
    const bytes = buildExcelXlsxBytes(groups.map((g) => g.excelSheet));
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(
      bytes as unknown as BlobPart,
      `NarinoTribu_Asistentes_${stamp}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }, [expeditions, reservations, users, selectedEventId]);

  return (
    <div data-testid="admin-qr-scanner-tab" className="space-y-6">
      {/* Header & Trip Filter */}
      <div className="rounded-2xl border border-[#D99B26]/35 bg-[#121715] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#EAB344] flex items-center gap-1.5">
              <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
              Control de llegada y abordaje · Uso único por viaje
            </p>
            <h2 className="font-display text-2xl font-bold text-[#F3EFE6]">
              Escáner QR de Asistencia para Líderes de Expedición
            </h2>
            <p className="text-xs text-[#9AA59F] max-w-2xl leading-relaxed">
              Escanea con la cámara el código QR de cada viajero al llegar al punto de encuentro.
              Cada código se valida <strong className="text-[#F3EFE6]">una sola vez por viaje</strong>:
              al confirmarse, el viajero cambia a color verde en el listado con puesto asignado; si
              otro líder de expedición intenta volver a escanearlo, se mostrará una alerta indicando que ya fue usado.
            </p>
          </div>

          <div className="w-full lg:w-80 space-y-1.5 shrink-0">
            <label
              htmlFor="scanner-event-select"
              className="block text-[11px] font-mono text-[#EAB344]"
            >
              Viaje / Evento a controlar
            </label>
            <select
              id="scanner-event-select"
              data-testid="scanner-event-select"
              value={selectedEventId}
              onChange={(e) => {
                setSelectedEventId(e.target.value);
                setLastResult(null);
              }}
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-xs text-[#F3EFE6]"
            >
              <option value="all">Todos los viajes activos ({reservations.filter((r) => r.status !== 'Cancelada').length})</option>
              {eventOptions.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} · {ev.dateLabel} ({ev.activeCount})
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="scanner-export-attendees-excel"
              disabled={eventOptions.length === 0}
              onClick={handleDownloadAttendeesExcel}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D99B26]/55 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-50 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              {selectedEventId === 'all'
                ? 'Descargar listado de asistentes (.xlsx)'
                : 'Descargar asistentes de este evento (.xlsx)'}
            </button>
          </div>
        </div>

        {/* Live Attendance KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#F3EFE6]/10">
          <div className="rounded-xl border border-[#3E9E6E]/35 bg-[#0E1E17] p-3.5">
            <p className="text-[11px] text-[#8CE0B3]">Asistieron · Puesto asignado</p>
            <p
              data-testid="scanner-checked-in-spots"
              className="font-mono text-2xl font-bold text-[#3E9E6E] tabular-nums mt-0.5"
            >
              {stats.checkedInSpots}{' '}
              <span className="text-xs font-normal text-[#9AA59F]">
                / {stats.totalActiveSpots} puestos
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5">
            <p className="text-[11px] text-[#9AA59F]">Por llegar</p>
            <p
              data-testid="scanner-pending-spots"
              className="font-mono text-2xl font-bold text-[#EAB344] tabular-nums mt-0.5"
            >
              {stats.pendingSpots}{' '}
              <span className="text-xs font-normal text-[#9AA59F]">puestos</span>
            </p>
          </div>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5">
            <p className="text-[11px] text-[#9AA59F]">Pases QR escaneados</p>
            <p className="font-mono text-2xl font-bold text-[#F3EFE6] tabular-nums mt-0.5">
              {stats.checkedInReservations}{' '}
              <span className="text-xs font-normal text-[#9AA59F]">
                / {stats.totalActiveReservations}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#9AA59F]">Avance de abordaje</span>
              <span className="font-mono font-bold text-[#3E9E6E] tabular-nums">
                {stats.percentCheckedIn}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#181F1C] overflow-hidden mt-2">
              <div
                className="h-full bg-[#3E9E6E] transition-all duration-500"
                style={{ width: `${stats.percentCheckedIn}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Prominent Above-the-Fold Scan Result Banner */}
      {lastResult && (
        <div
          role={lastResult.ok ? 'status' : 'alert'}
          data-testid={
            lastResult.ok
              ? 'qr-scan-result-success'
              : lastResult.alreadyUsed
              ? 'qr-scan-result-already-used'
              : 'qr-scan-result-error'
          }
          className={`rounded-2xl border p-4 sm:p-5 shadow-lg ${
            lastResult.ok
              ? 'border-[#3E9E6E] bg-[#102C20] text-[#E6F8EE]'
              : lastResult.alreadyUsed
              ? 'border-red-500/85 bg-red-950/75 text-red-100'
              : 'border-amber-500/70 bg-amber-950/55 text-amber-100'
          }`}
        >
          <div className="flex items-start gap-3">
            {lastResult.ok ? (
              <CheckCircle2 className="w-6 h-6 text-[#3E9E6E] shrink-0 mt-0.5" aria-hidden="true" />
            ) : lastResult.alreadyUsed ? (
              <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="space-y-1 min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-bold uppercase tracking-wider">
                {lastResult.ok
                  ? 'Asistencia confirmada · Puesto asignado'
                  : lastResult.alreadyUsed
                  ? '¡Código QR ya fue usado!'
                  : 'No se pudo confirmar el ingreso'}
              </p>
              <p className="text-xs sm:text-sm leading-relaxed">{lastResult.message}</p>
              {lastResult.reservation &&
                (() => {
                  const identity = getReservationTravelerIdentity(lastResult.reservation);
                  return (
                    <div className="pt-1 space-y-1 text-[11px] font-mono opacity-95">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>
                          Código: <strong>{lastResult.reservation.code}</strong>
                        </span>
                        <span>
                          · {lastResult.reservation.spots}{' '}
                          {lastResult.reservation.spots === 1 ? 'cupo' : 'cupos'}
                        </span>
                        <span>· Pago: {lastResult.reservation.paymentStatus}</span>
                        <span className="truncate">· {lastResult.reservation.expeditionTitle}</span>
                      </div>
                      <div
                        data-testid="qr-scan-result-identity"
                        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#F3EFE6]"
                      >
                        <span>
                          <strong>{identity.primary.documentTypeLabel}</strong>:{' '}
                          {identity.primary.documentId || 'No registrado'}
                        </span>
                        <span>
                          · Edad: <strong>{identity.primary.ageDisplay}</strong>
                        </span>
                      </div>
                      {identity.companions.length > 0 && (
                        <div className="text-[11px] text-[#C6F2DA]/90">
                          Acompañantes:{' '}
                          {identity.companions.map((c) => c.summaryLine).join(' · ')}
                        </div>
                      )}
                    </div>
                  );
                })()}
            </div>
          </div>
        </div>
      )}

      {/* Main 2-column layout: Camera Scanner (Left) + Attendance List (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Camera Scanner & Result Feedback */}
        <section className="lg:col-span-5 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#D99B26]" aria-hidden="true" />
              Cámara lectora QR
            </h3>
            {cameraActive && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#3E9E6E]">
                <span className="w-2 h-2 rounded-full bg-[#3E9E6E] animate-pulse" />
                Escaneando en vivo
              </span>
            )}
          </div>

          {/* Camera Viewfinder */}
          <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-[#F3EFE6]/15 bg-[#070A09] flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

            {cameraActive ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="w-52 h-52 sm:w-56 sm:h-56 relative">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-[#EAB344] rounded-tl-lg" />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-[#EAB344] rounded-tr-lg" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-[#EAB344] rounded-bl-lg" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-[#EAB344] rounded-br-lg" />
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-[#EAB344]/85 shadow-[0_0_12px_#EAB344] animate-pulse" />
                </div>
              </div>
            ) : (
              <div className="p-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-[#181F1C] border border-[#D99B26]/30 flex items-center justify-center mx-auto">
                  <QrCode className="w-7 h-7 text-[#EAB344]" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#F3EFE6]">
                    Cámara lista para escanear pases
                  </p>
                  <p className="text-xs text-[#9AA59F] max-w-xs mx-auto">
                    Presiona <strong className="text-[#EAB344]">Activar cámara</strong> y enfoca el
                    código QR del celular o comprobante PDF del viajero.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Camera Controls */}
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                data-testid="scanner-start-camera-btn"
                disabled={cameraStarting}
                onClick={() => void startCamera(facingMode)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                {cameraStarting ? 'Iniciando cámara...' : 'Activar cámara'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="scanner-stop-camera-btn"
                  onClick={stopCamera}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-red-400/50 bg-red-950/40 text-red-200 text-xs font-semibold hover:bg-red-900/50 transition-colors"
                >
                  <CameraOff className="w-4 h-4" aria-hidden="true" />
                  Detener cámara
                </button>
                <button
                  type="button"
                  onClick={handleToggleFacingMode}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs text-[#F3EFE6] hover:border-[#D99B26]"
                  title="Cambiar entre cámara trasera y frontal"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Cambiar cámara
                </button>
              </>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              data-testid="scanner-image-upload-input"
              onChange={handleScanImageFile}
              className="hidden"
            />
            <button
              type="button"
              data-testid="scanner-upload-image-btn"
              disabled={scanningBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-xs font-medium text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-60 transition-colors"
            >
              <ImageUp className="w-4 h-4 text-[#EAB344]" aria-hidden="true" />
              Escanear foto QR
            </button>
          </div>

          {cameraError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed"
            >
              {cameraError}
            </div>
          )}

          {/* Manual QR Code Entry Fallback */}
          <form
            onSubmit={handleManualSubmit}
            className="pt-3 border-t border-[#F3EFE6]/10 space-y-2"
          >
            <label
              htmlFor="scanner-manual-code"
              className="block text-[11px] font-mono text-[#9AA59F]"
            >
              Validación manual (si la pantalla del viajero está dañada o sin cámara)
            </label>
            <div className="flex gap-2">
              <input
                id="scanner-manual-code"
                data-testid="scanner-manual-input"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Ej. NT-2026-COCHA1"
                className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3 py-2 text-xs font-mono text-[#F3EFE6] uppercase"
              />
              <button
                type="submit"
                data-testid="scanner-manual-submit"
                disabled={scanningBusy || !manualCode.trim()}
                className="px-4 py-2 rounded-lg border border-[#D99B26]/60 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {scanningBusy ? 'Validando...' : 'Validar QR'}
              </button>
            </div>
          </form>

          {/* Recent scan log */}
          {scanHistory.length > 0 && (
            <div className="pt-3 border-t border-[#F3EFE6]/10 space-y-2">
              <p className="text-[11px] font-mono text-[#9AA59F]">
                Últimos escaneos de esta sesión ({scanHistory.length})
              </p>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {scanHistory.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-lg border px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${
                      item.outcome === 'checked_in'
                        ? 'border-[#3E9E6E]/40 bg-[#0E241A] text-[#C6F2DA]'
                        : item.outcome === 'already_used'
                        ? 'border-red-500/45 bg-red-950/40 text-red-200'
                        : 'border-amber-500/35 bg-amber-950/30 text-amber-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold">{item.code}</span>
                      {item.travelerName && (
                        <span className="ml-1.5 opacity-90">· {item.travelerName}</span>
                      )}
                      <span className="block text-[10px] opacity-80 truncate">
                        {item.outcome === 'checked_in'
                          ? 'Confirmado · Puesto asignado'
                          : item.outcome === 'already_used'
                          ? 'Rechazado · Código ya fue usado'
                          : item.message}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] opacity-75 shrink-0">
                      {formatCheckInTimestamp(item.atISO)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Live Event Attendance List (changes color to emerald green when checked in) */}
        <section className="lg:col-span-7 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-[#F3EFE6] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#D99B26]" aria-hidden="true" />
              Listado de asistencia ({visibleReservations.length})
            </h3>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar asistencia">
              {(
                [
                  { id: 'all' as const, label: 'Todos' },
                  { id: 'pending' as const, label: `Por llegar (${stats.pendingReservations})` },
                  {
                    id: 'checked_in' as const,
                    label: `Asistieron (${stats.checkedInReservations})`,
                  },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAttendanceFilter(tab.id)}
                  aria-pressed={attendanceFilter === tab.id}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    attendanceFilter === tab.id
                      ? tab.id === 'checked_in'
                        ? 'bg-[#3E9E6E] text-[#0B0E0D]'
                        : 'bg-[#D99B26] text-[#0B0E0D]'
                      : 'border border-[#F3EFE6]/12 bg-[#0B0E0D] text-[#9AA59F] hover:text-[#F3EFE6]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#9AA59F] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar viajero por nombre, documento o código QR..."
              aria-label="Buscar en listado de asistencia"
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] pl-8 pr-3 py-2 text-xs text-[#F3EFE6]"
            />
          </div>

          {/* Color legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-[#9AA59F] px-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#113123] border border-[#3E9E6E]" />
              Verde = Asistió y tiene puesto asignado (QR ya usado)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#0E1311] border border-[#F3EFE6]/20" />
              Oscuro = Pendiente por llegar
            </span>
          </div>

          {visibleReservations.length === 0 ? (
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] p-8 text-center text-xs text-[#9AA59F]">
              No hay reservas activas para mostrar con este filtro.
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="scanner-attendance-list">
              {visibleReservations.map((r) => {
                const isCheckedIn = Boolean(r.checkedIn);
                return (
                  <article
                    key={r.id}
                    data-testid={`attendance-row-${r.code}`}
                    data-checked-in={isCheckedIn ? 'true' : 'false'}
                    className={`rounded-xl border p-4 transition-all ${
                      isCheckedIn
                        ? 'border-[#3E9E6E] bg-[#102B1F] shadow-[0_0_0_1px_rgba(62,158,110,0.25)]'
                        : 'border-[#F3EFE6]/12 bg-[#0E1311]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                              isCheckedIn
                                ? 'bg-[#3E9E6E] text-[#07150E]'
                                : 'bg-[#181F1C] border border-[#F3EFE6]/15 text-[#9AA59F]'
                            }`}
                          >
                            {isCheckedIn ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                Asistió · Puesto asignado
                              </>
                            ) : (
                              <>
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                Pendiente de llegada
                              </>
                            )}
                          </span>
                          <span className="font-mono text-xs font-semibold text-[#EAB344]">
                            {r.code}
                          </span>
                          <span
                            className={`font-mono text-[11px] ${
                              r.paymentStatus === 'Verificado'
                                ? 'text-[#5FD398]'
                                : 'text-[#EAB344]'
                            }`}
                          >
                            · Pago: {r.paymentStatus}
                          </span>
                        </div>

                        <h4 className="font-display text-sm sm:text-base font-bold text-[#F3EFE6]">
                          {r.fullName}{' '}
                          <span className="font-mono text-xs font-normal text-[#C2CCC6]">
                            ({r.spots} {r.spots === 1 ? 'puesto' : 'puestos'})
                          </span>
                        </h4>

                        {(() => {
                          const rowIdentity = getReservationTravelerIdentity(r);
                          return (
                            <>
                              <p className="text-[11px] text-[#B3BEB8]">
                                {r.expeditionTitle} ·{' '}
                                {formatDepartureDisplayDate(r.departureDateISO, r.dateLabel).fullText} ·{' '}
                                <span className="font-mono text-[#F3EFE6]">
                                  {rowIdentity.primary.documentDisplay}
                                </span>{' '}
                                · Edad:{' '}
                                <span className="font-mono text-[#F3EFE6]">
                                  {rowIdentity.primary.ageDisplay}
                                </span>
                              </p>

                              {rowIdentity.companions.length > 0 && (
                                <p className="text-[11px] text-[#9AA59F]">
                                  <strong className="text-[#EAB344]">Acompañantes:</strong>{' '}
                                  {rowIdentity.companions.map((c) => c.summaryLine).join(' · ')}
                                </p>
                              )}
                            </>
                          );
                        })()}

                        {isCheckedIn && (
                          <p className="text-[11px] font-mono text-[#7EE3AE] pt-0.5">
                            Check-in registrado
                            {r.checkedInAt ? ` el ${formatCheckInTimestamp(r.checkedInAt)}` : ''}
                            {r.checkedInByName ? ` por ${r.checkedInByName}` : ''} · Código QR
                            bloqueado para nuevos escaneos
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
