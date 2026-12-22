import type { AnalyticsEntityType, RoutePath } from '../types/tribu';
import { isStaticCloudMode } from './cloudFallback';

export const ROUTE_ANALYTICS_TITLES: Record<RoutePath, string> = {
  '/': 'Inicio',
  '/expediciones': 'Expediciones',
  '/tienda': 'Tienda',
  '/guias': 'Líder de Expedición',
  '/comunidad': 'Nuestra Tribu',
  '/territorio': 'Nuestro Territorio',
  '/acceso': 'Mi Tribu',
  '/admin': 'Panel Administrador',
};

interface TrackPayload {
  kind: 'visit' | 'dwell';
  entityType: AnalyticsEntityType;
  entityId: string;
  entityTitle: string;
  durationSec?: number;
}

function sendAnalyticsPayload(payload: TrackPayload, preferBeacon = false): void {
  if (isStaticCloudMode()) return;
  if (!payload.entityId || payload.entityId.startsWith('/admin')) return;
  const body = JSON.stringify(payload);

  if (preferBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([body], { type: 'application/json' });
      const sent = navigator.sendBeacon('/api/analytics/track', blob);
      if (sent) return;
    } catch {
      // Fallback to fetch below
    }
  }

  try {
    void fetch('/api/analytics/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body,
      keepalive: preferBeacon,
    }).catch(() => {
      // Non-blocking analytics
    });
  } catch {
    // Non-blocking analytics
  }
}

/**
 * Tracks a single visit and continuously measures active foreground dwell time
 * until the returned cleanup function runs or the page becomes hidden/unloaded.
 */
export function startTrackedSession(
  entityType: AnalyticsEntityType,
  entityId: string,
  entityTitle: string
): () => void {
  if (!entityId || entityId.startsWith('/admin')) {
    return () => {};
  }

  sendAnalyticsPayload({ kind: 'visit', entityType, entityId, entityTitle }, false);

  let accumulatedMs = 0;
  let visibleSinceMs: number | null =
    typeof document !== 'undefined' && document.visibilityState === 'hidden' ? null : Date.now();

  const flushDwell = (preferBeacon: boolean) => {
    if (visibleSinceMs !== null) {
      accumulatedMs += Math.max(0, Date.now() - visibleSinceMs);
      visibleSinceMs =
        typeof document !== 'undefined' && document.visibilityState === 'hidden'
          ? null
          : Date.now();
    }
    const seconds = Math.min(1800, Math.round(accumulatedMs / 1000));
    if (seconds >= 1) {
      accumulatedMs = 0;
      sendAnalyticsPayload(
        {
          kind: 'dwell',
          entityType,
          entityId,
          entityTitle,
          durationSec: seconds,
        },
        preferBeacon
      );
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      flushDwell(true);
      visibleSinceMs = null;
    } else if (visibleSinceMs === null) {
      visibleSinceMs = Date.now();
    }
  };

  const handlePageHide = () => {
    flushDwell(true);
    visibleSinceMs = null;
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handlePageHide);
  }

  return () => {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handlePageHide);
    }
    flushDwell(true);
  };
}
