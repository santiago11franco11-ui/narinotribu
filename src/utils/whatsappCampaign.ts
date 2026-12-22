import type {
  EventWhatsappDispatch,
  EventWhatsappRecipientLog,
  MemberUser,
  Reservation,
} from '../types/tribu.ts';
import { sanitizeWhatsAppDigits } from './tribuLogic.ts';

export const MAX_EVENT_WHATSAPP_MESSAGE_LENGTH = 900;

export interface ExtractedWhatsappRecipient {
  phoneDigits: string;
  phoneDisplay: string;
  primaryName: string;
  displayName: string;
  travelerNames: string[];
  documentId: string;
  reservationCodes: string[];
}

export interface SentWhatsappRecipientEntry {
  log: EventWhatsappRecipientLog;
  recipient?: ExtractedWhatsappRecipient;
}

export function formatWhatsappDisplayNumber(digits: string, rawPhone?: string): string {
  const cleanDigits = sanitizeWhatsAppDigits(digits);
  if (cleanDigits) {
    if (cleanDigits.startsWith('57') && cleanDigits.length === 12) {
      return `+57 ${cleanDigits.slice(2, 5)} ${cleanDigits.slice(5, 8)} ${cleanDigits.slice(8)}`;
    }
    return `+${cleanDigits}`;
  }
  return String(rawPhone || '').trim();
}

export function extractEventWhatsappRecipients(input: {
  reservations: Reservation[];
  users?: MemberUser[];
}): {
  recipients: ExtractedWhatsappRecipient[];
  missingPhoneTravelers: string[];
} {
  const userPhoneById = new Map<string, string>();
  const userPhoneByEmail = new Map<string, string>();
  if (Array.isArray(input.users)) {
    for (const u of input.users) {
      const cleanPhone = String(u.phone || '').trim();
      if (!cleanPhone) continue;
      if (u.id) userPhoneById.set(u.id, cleanPhone);
      if (u.email) userPhoneByEmail.set(u.email.trim().toLowerCase(), cleanPhone);
    }
  }

  const byDigits = new Map<
    string,
    {
      phoneDigits: string;
      phoneDisplay: string;
      travelerNames: string[];
      documentIds: string[];
      reservationCodes: string[];
    }
  >();
  const missingPhoneTravelers: string[] = [];

  for (const res of input.reservations) {
    if (res.status === 'Cancelada') continue;

    const fallbackOwnerPhone =
      res.bookingFor !== 'other'
        ? (res.userId ? userPhoneById.get(res.userId) : undefined) ||
          userPhoneByEmail.get(String(res.bookedByEmail || res.email || '').trim().toLowerCase()) ||
          ''
        : '';

    const rawTravelers =
      Array.isArray(res.travelers) && res.travelers.length > 0
        ? res.travelers
        : [
            {
              fullName: res.fullName,
              documentId: res.documentId,
              phone: fallbackOwnerPhone,
            },
          ];

    rawTravelers.forEach((traveler, idx) => {
      const travelerName = String(traveler.fullName || res.fullName || 'Viajero').trim();
      const rawPhone =
        String(traveler.phone || '').trim() ||
        (idx === 0 && res.bookingFor !== 'other' ? fallbackOwnerPhone : '');
      const digits = sanitizeWhatsAppDigits(rawPhone);
      if (!digits) {
        if (travelerName) missingPhoneTravelers.push(travelerName);
        return;
      }

      const docId = String(traveler.documentId || '').trim();
      const existing = byDigits.get(digits);
      if (!existing) {
        byDigits.set(digits, {
          phoneDigits: digits,
          phoneDisplay: formatWhatsappDisplayNumber(digits, rawPhone),
          travelerNames: travelerName ? [travelerName] : ['Viajero'],
          documentIds: docId ? [docId] : [],
          reservationCodes: res.code ? [res.code] : [],
        });
      } else {
        if (travelerName && !existing.travelerNames.includes(travelerName)) {
          existing.travelerNames.push(travelerName);
        }
        if (docId && !existing.documentIds.includes(docId)) {
          existing.documentIds.push(docId);
        }
        if (res.code && !existing.reservationCodes.includes(res.code)) {
          existing.reservationCodes.push(res.code);
        }
      }
    });
  }

  const recipients: ExtractedWhatsappRecipient[] = Array.from(byDigits.values()).map((entry) => {
    const primaryName = entry.travelerNames[0] || 'Viajero';
    const extraCount = entry.travelerNames.length - 1;
    const displayName =
      extraCount > 0 ? `${primaryName} (+${extraCount} acompañante${extraCount > 1 ? 's' : ''})` : primaryName;
    return {
      phoneDigits: entry.phoneDigits,
      phoneDisplay: entry.phoneDisplay,
      primaryName,
      displayName,
      travelerNames: entry.travelerNames,
      documentId: entry.documentIds[0] || '',
      reservationCodes: entry.reservationCodes,
    };
  });

  return { recipients, missingPhoneTravelers };
}

export function partitionWhatsappRecipients(
  recipients: ExtractedWhatsappRecipient[],
  sentLogs: EventWhatsappRecipientLog[] | undefined
): {
  pending: ExtractedWhatsappRecipient[];
  sent: SentWhatsappRecipientEntry[];
} {
  const byDigits = new Map<string, ExtractedWhatsappRecipient>();
  for (const r of recipients) {
    const norm = sanitizeWhatsAppDigits(r.phoneDigits);
    if (norm) byDigits.set(norm, r);
  }

  const sentByDigits = new Map<string, EventWhatsappRecipientLog>();
  for (const log of Array.isArray(sentLogs) ? sentLogs : []) {
    const norm = sanitizeWhatsAppDigits(log.phoneDigits);
    if (!norm || sentByDigits.has(norm)) continue;
    sentByDigits.set(norm, { ...log, phoneDigits: norm });
  }

  const pending: ExtractedWhatsappRecipient[] = [];
  for (const r of recipients) {
    const norm = sanitizeWhatsAppDigits(r.phoneDigits);
    if (norm && !sentByDigits.has(norm)) {
      pending.push(r);
    }
  }

  const sent: SentWhatsappRecipientEntry[] = Array.from(sentByDigits.values())
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .map((log) => ({
      log,
      recipient: byDigits.get(log.phoneDigits),
    }));

  return { pending, sent };
}

export function mergeSentWhatsappRecipients(params: {
  existingLogs: EventWhatsappRecipientLog[] | undefined;
  additions: Array<{
    phoneDigits: string;
    phoneDisplay?: string;
    travelerName?: string;
    documentId?: string;
  }>;
  messageText: string;
  sentByEmail?: string;
  nowIso?: string;
}): {
  sentRecipients: EventWhatsappRecipientLog[];
  newlyRecordedCount: number;
  skippedAlreadySentCount: number;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanMessage = String(params.messageText || '')
    .trim()
    .slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH);

  const byDigits = new Map<string, EventWhatsappRecipientLog>();
  for (const item of Array.isArray(params.existingLogs) ? params.existingLogs : []) {
    const digits = sanitizeWhatsAppDigits(item.phoneDigits);
    if (!digits || byDigits.has(digits)) continue;
    byDigits.set(digits, {
      ...item,
      phoneDigits: digits,
      phoneDisplay: item.phoneDisplay || formatWhatsappDisplayNumber(digits),
      travelerName: String(item.travelerName || 'Viajero').trim(),
      sentAt: item.sentAt || nowIso,
      messageSnapshot: String(item.messageSnapshot || '').slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH),
    });
  }

  let newlyRecordedCount = 0;
  let skippedAlreadySentCount = 0;

  for (const add of params.additions) {
    const digits = sanitizeWhatsAppDigits(add.phoneDigits);
    if (!digits) continue;
    if (byDigits.has(digits)) {
      skippedAlreadySentCount += 1;
      continue;
    }
    byDigits.set(digits, {
      phoneDigits: digits,
      phoneDisplay:
        String(add.phoneDisplay || '').trim() || formatWhatsappDisplayNumber(digits),
      travelerName: String(add.travelerName || 'Viajero').trim().slice(0, 120),
      ...(add.documentId ? { documentId: String(add.documentId).trim().slice(0, 40) } : {}),
      sentAt: nowIso,
      messageSnapshot: cleanMessage,
      ...(params.sentByEmail ? { sentByEmail: params.sentByEmail } : {}),
    });
    newlyRecordedCount += 1;
  }

  return {
    sentRecipients: Array.from(byDigits.values()),
    newlyRecordedCount,
    skippedAlreadySentCount,
  };
}

export function normalizeEventWhatsappDispatches(
  raw: unknown
): Record<string, EventWhatsappDispatch> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, EventWhatsappDispatch> = {};
  for (const [eventId, entry] of Object.entries(raw as Record<string, unknown>)) {
    const cleanId = String(eventId || '').trim().slice(0, 140);
    if (!cleanId || !entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<EventWhatsappDispatch>;
    const rawLogs = Array.isArray(obj.sentRecipients) ? obj.sentRecipients : [];
    // Preserve original timestamps/snapshots per log
    const cleanLogs: EventWhatsappRecipientLog[] = [];
    const seen = new Set<string>();
    for (const rawLog of rawLogs) {
      const digits = sanitizeWhatsAppDigits(rawLog?.phoneDigits);
      if (!digits || seen.has(digits)) continue;
      seen.add(digits);
      cleanLogs.push({
        phoneDigits: digits,
        phoneDisplay:
          typeof rawLog.phoneDisplay === 'string' && rawLog.phoneDisplay.trim()
            ? rawLog.phoneDisplay.trim().slice(0, 32)
            : formatWhatsappDisplayNumber(digits),
        travelerName:
          typeof rawLog.travelerName === 'string' && rawLog.travelerName.trim()
            ? rawLog.travelerName.trim().slice(0, 120)
            : 'Viajero',
        ...(typeof rawLog.documentId === 'string' && rawLog.documentId.trim()
          ? { documentId: rawLog.documentId.trim().slice(0, 40) }
          : {}),
        sentAt:
          typeof rawLog.sentAt === 'string' && rawLog.sentAt.trim()
            ? rawLog.sentAt.trim().slice(0, 40)
            : new Date().toISOString(),
        messageSnapshot:
          typeof rawLog.messageSnapshot === 'string'
            ? rawLog.messageSnapshot.slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH)
            : '',
        ...(typeof rawLog.sentByEmail === 'string' && rawLog.sentByEmail.trim()
          ? { sentByEmail: rawLog.sentByEmail.trim().slice(0, 160) }
          : {}),
      });
    }
    out[cleanId] = {
      eventId: cleanId,
      messageText:
        typeof obj.messageText === 'string'
          ? obj.messageText.slice(0, MAX_EVENT_WHATSAPP_MESSAGE_LENGTH)
          : '',
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim().slice(0, 40)
          : new Date().toISOString(),
      ...(typeof obj.updatedByEmail === 'string' && obj.updatedByEmail.trim()
        ? { updatedByEmail: obj.updatedByEmail.trim().slice(0, 160) }
        : {}),
      sentRecipients: cleanLogs,
    };
  }
  return out;
}

export function buildBroadcastPhoneListText(recipients: ExtractedWhatsappRecipient[]): string {
  return recipients
    .map((r) => `${r.phoneDisplay} — ${r.displayName}`)
    .join('\n');
}
