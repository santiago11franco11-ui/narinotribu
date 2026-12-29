import { auth } from '../firebase';
import type {
  AdminRole,
  BlockedDocumentEntry,
  CommunityPost,
  EventWhatsappDispatch,
  Expedition,
  Inquiry,
  MemberUser,
  Order,
  PaymentEntryKind,
  PostComment,
  QrCheckInResponse,
  Reservation,
  ReservationEmailRecord,
  ReservationPaymentEntry,
  StaffInvitation,
  StaffInvitationRole,
  SupportMessage,
} from '../types/tribu';
import { PRIMARY_ADMIN_EMAIL } from './adminPermissions';
import {
  acceptOrRejectStaffInvitationInCloud,
  buildStaffInviteDocId,
  deleteBlockedDocumentFromCloud,
  deleteSiteMediaFromCloud,
  deleteStaffInvitationFromCloud,
  loadBlockedDocumentsFromCloud,
  loadMyStaffInvitationsFromCloud,
  loadOperationalCloudState,
  loadStaffInvitationsFromCloud,
  recordAdminTombstoneInCloud,
  saveBlockedDocumentToCloud,
  saveInquiryToCloud,
  saveReservationToCloud,
  saveStaffInvitationToCloud,
  saveUserProfileToCloud,
  saveWhatsappCampaignToCloud,
  syncAdminsRegistryToCloud,
  syncPostsToCloud,
} from './cloudStore';
import { computeReservationPaymentSummary } from './paymentLedger';
import {
  calculateReservationPricing,
  formatDateISOToSpanishLabel,
  getExpeditionDepartures,
  normalizeDocumentIdKey,
} from './tribuLogic';

export interface CloudFallbackExtrasContext {
  ok: (data: Record<string, unknown>, status?: number) => { status: number; data: Record<string, unknown> };
  fail: (message: string, status?: number, errors?: Record<string, string>) => { status: number; data: Record<string, unknown> };
  makeShortId: (prefix: string) => string;
  loadMergedSiteState: () => Promise<{
    expeditions: Expedition[];
    posts: CommunityPost[];
    products: import('../types/tribu').Product[];
    reviews: import('../types/tribu').UserReview[];
    guides: import('../types/tribu').Guide[];
    siteConfig: import('../types/tribu').SiteConfig;
  }>;
  buildMemberFromFirebaseUser: (override?: Partial<MemberUser> | null) => Promise<MemberUser | null>;
}

function makePreviewEmail(
  type: ReservationEmailRecord['type'],
  toEmail: string,
  subject: string,
  previewText: string
): ReservationEmailRecord {
  return {
    id: `eml-${Date.now().toString(36)}`,
    type,
    toEmail,
    subject,
    previewText,
    deliveryMode: 'preview',
    sentAt: new Date().toISOString(),
  };
}

function extractReservationCodeFromQr(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as { code?: unknown; passCode?: unknown };
    if (typeof parsed.code === 'string' && parsed.code.trim()) return parsed.code.trim().toUpperCase();
    if (typeof parsed.passCode === 'string' && parsed.passCode.trim()) return parsed.passCode.trim().toUpperCase();
  } catch {
    // plain code string or URL
  }
  const urlMatch = trimmed.match(/[?&]code=([^&]+)/i);
  if (urlMatch?.[1]) {
    try {
      return decodeURIComponent(urlMatch[1]).trim().toUpperCase();
    } catch {
      return urlMatch[1].trim().toUpperCase();
    }
  }
  return trimmed.toUpperCase();
}

export async function handleStaticCloudExtraRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
  params: URLSearchParams,
  ctx: CloudFallbackExtrasContext
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  const { ok, fail, makeShortId, loadMergedSiteState, buildMemberFromFirebaseUser } = ctx;

  // -------------------------------------------------------------------------
  // Staff Invitations (Principal sends, invited verified Google user accepts)
  // -------------------------------------------------------------------------
  if (path === '/api/staff-invitations/mine' && method === 'GET') {
    const user = await buildMemberFromFirebaseUser();
    if (!user) {
      return ok({ invitations: [], isAlreadyStaff: false, adminRole: null });
    }
    const invitations = await loadMyStaffInvitationsFromCloud(user.email);
    return ok({
      invitations,
      isAlreadyStaff: user.role === 'admin',
      adminRole: user.adminRole || null,
    });
  }

  const respondInviteMatch = path.match(/^\/api\/staff-invitations\/([^/]+)\/respond$/);
  if (respondInviteMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || !auth.currentUser) {
      return fail('Inicia sesión con tu cuenta de Google para responder la invitación.', 401);
    }
    const decision = body.decision === 'accept' ? 'accept' : body.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      return fail('Respuesta inválida. Indica si deseas aceptar o rechazar.', 400);
    }
    const invitations = await loadMyStaffInvitationsFromCloud(user.email);
    const inviteId = decodeURIComponent(respondInviteMatch[1]);
    const target = invitations.find(
      (i) => i.id === inviteId || i.id === buildStaffInviteDocId(user.email)
    );
    if (!target) {
      return fail('No se encontró una invitación pendiente para tu correo.', 404);
    }
    try {
      const updatedInvite = await acceptOrRejectStaffInvitationInCloud({
        invitation: target,
        decision,
        fullName: user.fullName,
      });
      const remaining = invitations.filter((i) => i.id !== target.id);
      if (decision === 'accept') {
        const promotedUser: MemberUser = {
          ...user,
          role: 'admin',
          adminRole: target.role as AdminRole,
          ...(target.linkedGuideId ? { linkedGuideId: target.linkedGuideId } : {}),
        };
        await saveUserProfileToCloud(promotedUser).catch(() => {});
        return ok({
          invitation: updatedInvite,
          invitations: remaining,
          user: promotedUser,
        });
      }
      return ok({
        invitation: updatedInvite,
        invitations: remaining,
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message.toLowerCase().includes('permission')
          ? 'No se pudo completar la aceptación. Pide al Administrador Principal que te asigne el cargo directamente o reenvíe la invitación.'
          : 'No se pudo guardar tu respuesta en Firebase Firestore. Intenta de nuevo.';
      return fail(msg, 400);
    }
  }

  if (path === '/api/admin/staff-invitations' && method === 'POST') {
    const adminUser = await buildMemberFromFirebaseUser();
    if (!adminUser || adminUser.role !== 'admin') {
      return fail('Se requiere una cuenta de Administrador Principal.', 403);
    }
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Ingresa un correo electrónico válido.', 400);
    }
    if (email.length > 120) {
      return fail('El correo electrónico es demasiado largo.', 400);
    }
    const roleRaw = String(body.role || 'sub_principal');
    const role: StaffInvitationRole =
      roleRaw === 'principal' || roleRaw === 'guia' ? roleRaw : 'sub_principal';
    const inviteId = buildStaffInviteDocId(email);
    const invitation: StaffInvitation = {
      id: inviteId,
      email,
      fullName: String(body.fullName || email.split('@')[0] || 'Caminante').trim().slice(0, 120),
      role,
      linkedGuideId:
        role === 'guia' && typeof body.linkedGuideId === 'string' && body.linkedGuideId.trim()
          ? body.linkedGuideId.trim()
          : null,
      ...(typeof body.message === 'string' && body.message.trim()
        ? { message: body.message.trim().slice(0, 500) }
        : {}),
      invitedBy: adminUser.email,
      invitedByName: adminUser.fullName,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    try {
      // Ensure admins_registry/main exists so the invitee's atomic acceptance batch succeeds.
      await syncAdminsRegistryToCloud([], { mode: 'merge' });
      await saveStaffInvitationToCloud(invitation);
      const staffInvitations = await loadStaffInvitationsFromCloud();
      return ok({ invitation, staffInvitations }, 201);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.toLowerCase().includes('permission')
          ? 'Solo un Administrador Principal puede enviar invitaciones de cargo.'
          : 'No se pudo enviar la invitación a Firestore. Verifica tu conexión e inténtalo de nuevo.';
      return fail(msg, 403);
    }
  }

  const cancelInviteMatch = path.match(/^\/api\/admin\/staff-invitations\/([^/]+)$/);
  if (cancelInviteMatch && method === 'DELETE') {
    const id = decodeURIComponent(cancelInviteMatch[1]);
    try {
      await deleteStaffInvitationFromCloud(id);
      const staffInvitations = await loadStaffInvitationsFromCloud();
      return ok({ staffInvitations });
    } catch {
      return fail('No se pudo cancelar la invitación.', 400);
    }
  }

  // -------------------------------------------------------------------------
  // Blocked Documents (cédula block / unblock)
  // -------------------------------------------------------------------------
  if (path === '/api/admin/blocked-documents' && method === 'POST') {
    const adminUser = await buildMemberFromFirebaseUser();
    if (!adminUser || adminUser.role !== 'admin') {
      return fail('Se requiere una cuenta de administrador autorizada.', 403);
    }
    const rawDoc = String(body.documentId || '').trim();
    const norm = normalizeDocumentIdKey(rawDoc);
    if (!norm || norm.length < 3) {
      return fail('Ingresa un número de cédula válido para bloquear.', 400);
    }
    const entry: BlockedDocumentEntry = {
      documentIdNormalized: norm,
      documentIdDisplay: rawDoc,
      ...(typeof body.fullName === 'string' && body.fullName.trim()
        ? { fullName: body.fullName.trim().slice(0, 120) }
        : {}),
      ...(typeof body.email === 'string' && body.email.trim()
        ? { email: body.email.trim().slice(0, 160) }
        : {}),
      ...(typeof body.reason === 'string' && body.reason.trim()
        ? { reason: body.reason.trim().slice(0, 400) }
        : {}),
      blockedByEmail: adminUser.email,
      blockedAt: new Date().toISOString(),
    };
    await saveBlockedDocumentToCloud(entry);
    const blockedDocuments = await loadBlockedDocumentsFromCloud();
    return ok({ blockedDocument: entry, blockedDocuments }, 201);
  }

  const unblockMatch = path.match(/^\/api\/admin\/blocked-documents\/([^/]+)$/);
  if (unblockMatch && method === 'DELETE') {
    const norm = normalizeDocumentIdKey(decodeURIComponent(unblockMatch[1]));
    if (!norm) return fail('Documento inválido.', 400);
    await deleteBlockedDocumentFromCloud(norm);
    const blockedDocuments = await loadBlockedDocumentsFromCloud();
    return ok({ blockedDocuments });
  }

  // -------------------------------------------------------------------------
  // Travelers Lookup (cédula lookup in Firestore for logged-in users/admins)
  // -------------------------------------------------------------------------
  if (path === '/api/travelers/lookup' && method === 'GET') {
    const rawDoc = params.get('documentId') || params.get('doc') || '';
    const normKey = normalizeDocumentIdKey(rawDoc);
    const expeditionId = params.get('expeditionId') || '';
    const departureId = params.get('departureId') || '';
    const departureDateISO = params.get('departureDateISO') || '';
    if (!normKey || !auth.currentUser) {
      return ok({ found: false, profile: null, alreadyRegisteredInEvent: false, ownedByOtherAccount: false });
    }
    const user = await buildMemberFromFirebaseUser();
    if (!user) {
      return ok({ found: false, profile: null, alreadyRegisteredInEvent: false, ownedByOtherAccount: false });
    }
    if (normalizeDocumentIdKey(user.documentId || '') === normKey) {
      let alreadyRegisteredInEvent = false;
      let existingReservationCode: string | undefined;
      if (expeditionId) {
        const opSelf = await loadOperationalCloudState({ isAdmin: false, uid: auth.currentUser.uid });
        const matched = opSelf.reservations.find((r) => {
          if (r.expeditionId !== expeditionId || r.status === 'Cancelada') return false;
          if (
            departureId &&
            r.departureId &&
            r.departureId !== departureId &&
            !(departureDateISO && r.departureDateISO && r.departureDateISO === departureDateISO)
          ) {
            return false;
          }
          if (normalizeDocumentIdKey(r.documentId || '') === normKey) return true;
          return (r.travelers || []).some(
            (t) => normalizeDocumentIdKey(t.documentId || '') === normKey
          );
        });
        if (matched) {
          alreadyRegisteredInEvent = true;
          existingReservationCode = matched.code;
        }
      }
      return ok({
        found: true,
        source: 'self',
        profile: {
          fullName: user.fullName,
          documentType: user.documentType,
          documentId: user.documentId,
          documentIssuePlace: user.documentIssuePlace,
          birthDate: user.birthDate,
          age: user.age,
          gender: user.gender,
          phone: user.phone,
          eps: user.eps,
          bloodType: user.bloodType,
          medicalConditions: user.medicalConditions,
          emergencyContactName: user.emergencyContactName,
          emergencyPhone: user.emergencyPhone,
          nationality: user.nationality,
          email: user.email,
          consentAcceptedAt: user.consentAcceptedAt,
          consentSignatureDataUrl: user.consentSignatureDataUrl,
        },
        alreadyRegisteredInEvent,
        existingReservationCode,
        ownedByOtherAccount: false,
      });
    }
    if (user.role === 'admin') {
      const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser.uid });
      const matchedUser = op.users.find(
        (u) => normalizeDocumentIdKey(u.documentId || '') === normKey
      );
      const matchedGuest = op.guestConsents.find(
        (g) => normalizeDocumentIdKey(g.documentKey || g.documentId || '') === normKey
      );
      const matchedRes = expeditionId
        ? op.reservations.find((r) => {
            if (r.expeditionId !== expeditionId || r.status === 'Cancelada') return false;
            if (
              departureId &&
              r.departureId &&
              r.departureId !== departureId &&
              !(departureDateISO && r.departureDateISO && r.departureDateISO === departureDateISO)
            ) {
              return false;
            }
            if (normalizeDocumentIdKey(r.documentId || '') === normKey) return true;
            return (r.travelers || []).some(
              (t) => normalizeDocumentIdKey(t.documentId || '') === normKey
            );
          })
        : undefined;
      const alreadyRegisteredInEvent = Boolean(matchedRes);
      const existingReservationCode = matchedRes?.code;
      if (matchedUser) {
        return ok({
          found: true,
          source: 'user',
          profile: matchedUser,
          alreadyRegisteredInEvent,
          existingReservationCode,
          ownedByOtherAccount: false,
        });
      }
      if (matchedGuest) {
        return ok({
          found: true,
          source: 'guest',
          profile: matchedGuest,
          alreadyRegisteredInEvent,
          existingReservationCode,
          ownedByOtherAccount: false,
        });
      }
      return ok({
        found: false,
        profile: null,
        alreadyRegisteredInEvent,
        existingReservationCode,
        ownedByOtherAccount: false,
      });
    }
    return ok({ found: false, profile: null, alreadyRegisteredInEvent: false, ownedByOtherAccount: false });
  }

  // -------------------------------------------------------------------------
  // Reservation Member Actions (lookup, receipt, additional-payment, cancel, change-event)
  // -------------------------------------------------------------------------
  if (path === '/api/reservations/lookup' && method === 'GET') {
    const code = (params.get('code') || '').trim().toUpperCase();
    if (!code) return fail('Ingresa un código de reserva.', 400);
    const user = await buildMemberFromFirebaseUser();
    const op = await loadOperationalCloudState({
      isAdmin: user?.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const found = op.reservations.find((r) => r.code.toUpperCase() === code);
    if (!found) return fail('No encontramos una reserva con ese código.', 404);
    return ok({ reservation: found });
  }

  const resReceiptMatch = path.match(/^\/api\/reservations\/([^/]+)\/receipt$/);
  if (resReceiptMatch && (method === 'POST' || method === 'PUT')) {
    const user = await buildMemberFromFirebaseUser();
    if (!user) return fail('Inicia sesión con Google.', 401);
    const id = decodeURIComponent(resReceiptMatch[1]);
    const op = await loadOperationalCloudState({
      isAdmin: user.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const receiptUrl = typeof body.paymentReceiptUrl === 'string' ? body.paymentReceiptUrl : undefined;
    const updated: Reservation = {
      ...target,
      ...(receiptUrl ? { paymentReceiptUrl: receiptUrl, paymentReceiptCloudUrl: receiptUrl } : {}),
      ...(typeof body.paymentChannel === 'string'
        ? { paymentChannel: body.paymentChannel as Reservation['paymentChannel'] }
        : {}),
      ...(typeof body.paymentReference === 'string'
        ? { paymentReference: body.paymentReference }
        : {}),
    };
    await saveReservationToCloud(updated);
    return ok({ reservation: updated });
  }

  const resAddPayMatch = path.match(/^\/api\/reservations\/([^/]+)\/additional-payment$/);
  if (resAddPayMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user) return fail('Inicia sesión con Google.', 401);
    const id = decodeURIComponent(resAddPayMatch[1]);
    const op = await loadOperationalCloudState({
      isAdmin: user.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const receiptUrlRaw =
      typeof body.paymentReceiptUrl === 'string' && body.paymentReceiptUrl.trim()
        ? body.paymentReceiptUrl.trim()
        : typeof body.receiptUrl === 'string' && body.receiptUrl.trim()
        ? body.receiptUrl.trim()
        : undefined;
    const receiptCloudRaw =
      typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
        ? body.paymentReceiptCloudUrl.trim()
        : typeof body.receiptCloudUrl === 'string' && body.receiptCloudUrl.trim()
        ? body.receiptCloudUrl.trim()
        : receiptUrlRaw;
    const prevSummary = computeReservationPaymentSummary(target);
    const amountCOP = Math.max(0, Number(body.amountCOP) || 0);
    const entry: ReservationPaymentEntry = {
      id: makeShortId('pay'),
      amountCOP,
      sentAt: String(body.sentAt || new Date().toISOString()),
      kind: (body.kind as PaymentEntryKind) || 'abono',
      paymentOrder: prevSummary.nextPaymentOrder,
      reference: typeof body.reference === 'string' ? body.reference : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
      recordedAt: new Date().toISOString(),
      recordedByEmail: user.email,
      source: 'client',
      verificationStatus: 'Pendiente',
      paymentChannel: body.paymentChannel as Reservation['paymentChannel'],
      receiptUrl: receiptUrlRaw,
      receiptCloudUrl: receiptCloudRaw,
      receiptKind: body.paymentReceiptKind === 'video' ? 'video' : 'image',
      receiptName:
        typeof body.paymentReceiptName === 'string' ? body.paymentReceiptName : undefined,
    };
    const updated: Reservation = {
      ...target,
      paymentEntries: [...(target.paymentEntries || []), entry],
    };
    const summary = computeReservationPaymentSummary(updated);
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo guardar el abono en la nube.', 503);
    }
    return ok({ reservation: updated, paymentEntry: entry, summary }, 201);
  }

  const resCancelMatch = path.match(/^\/api\/reservations\/([^/]+)\/cancel$/);
  if (resCancelMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user) return fail('Inicia sesión con Google.', 401);
    const id = decodeURIComponent(resCancelMatch[1]);
    const op = await loadOperationalCloudState({
      isAdmin: user.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const updated: Reservation = {
      ...target,
      status: 'Cancelada',
      cancellationReason: String(body.reason || 'Cancelada por el caminante'),
      cancelledAt: new Date().toISOString(),
    };
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo cancelar la reserva en la nube.', 503);
    }
    return ok({
      reservation: updated,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
    });
  }

  const resChangeEventMatch = path.match(/^\/api\/reservations\/([^/]+)\/change-event$/);
  if (resChangeEventMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user) return fail('Inicia sesión con Google.', 401);
    const id = decodeURIComponent(resChangeEventMatch[1]);
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: user.role === 'admin', uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const newExpId = String(
      body.targetExpeditionId || body.newExpeditionId || body.expeditionId || ''
    ).trim();
    const exp = state.expeditions.find((e) => e.id === newExpId);
    if (!exp) return fail('El evento de destino seleccionado no existe.', 404);
    const departures = getExpeditionDepartures(exp);
    const depId = String(
      body.targetDepartureId || body.newDepartureId || body.departureId || ''
    ).trim();
    const dep = (depId ? departures.find((d) => d.id === depId) : undefined) || departures[0];
    if (!dep) return fail('La fecha seleccionada para el nuevo evento no existe.', 404);
    const previousTotalCOP = Number(target.totalCOP) || 0;
    const pricing = calculateReservationPricing(exp.priceCOP, target.spots, {
      travelers: target.travelers || [],
      tiers: exp.groupDiscountTiers,
      minorDiscountPercent: exp.minorDiscountPercent,
      minorMaxAge: exp.minorMaxAge,
    });
    const differenceCOP = pricing.totalCOP - previousTotalCOP;
    const differenceType: 'upgrade' | 'downgrade' | 'equal' =
      differenceCOP > 0 ? 'upgrade' : differenceCOP < 0 ? 'downgrade' : 'equal';
    const forfeitedDifferenceCOP = differenceCOP < 0 ? Math.abs(differenceCOP) : 0;
    const prevSummary = computeReservationPaymentSummary(target);
    const paidSoFar = prevSummary.totalAccumulatedCOP;
    const balanceDueCOP = Math.max(0, pricing.totalCOP - paidSoFar);
    const updated: Reservation = {
      ...target,
      expeditionId: exp.id,
      expeditionTitle: exp.title,
      departureId: dep.id,
      departureDateISO: dep.dateISO || exp.dateISO,
      dateLabel: dep.dateLabel || exp.dateLabel,
      meetingPoint: exp.meetingPoint,
      subtotalCOP: pricing.subtotalCOP,
      discountPercent: pricing.discountPercent,
      discountAmountCOP: pricing.discountAmountCOP,
      totalCOP: pricing.totalCOP,
      balanceDueCOP,
    };
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo guardar el cambio de evento en la nube.', 503);
    }
    return ok({
      reservation: updated,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
      expeditions: state.expeditions,
      changePricing: {
        previousTotalCOP,
        newTotalCOP: pricing.totalCOP,
        differenceCOP,
        differenceType,
        balanceDueCOP,
        forfeitedDifferenceCOP,
        noRefundWarning: differenceType === 'downgrade',
      },
    });
  }

  // -------------------------------------------------------------------------
  // Community Post Comments
  // -------------------------------------------------------------------------
  const postCommentMatch = path.match(/^\/api\/posts\/([^/]+)\/comments$/);
  if (postCommentMatch && method === 'POST') {
    const postId = decodeURIComponent(postCommentMatch[1]);
    const state = await loadMergedSiteState();
    const idx = state.posts.findIndex((p) => p.id === postId);
    if (idx === -1) return fail('Publicación no encontrada.', 404);
    const content = String(body.content || body.text || '').trim();
    if (!content) return fail('Escribe un comentario antes de enviar.', 400);
    const comment: PostComment = {
      id: makeShortId('cmt'),
      authorName: String(body.authorName || auth.currentUser?.displayName || 'Caminante'),
      content,
      createdAt: new Date().toISOString(),
    };
    const updatedPost: CommunityPost = {
      ...state.posts[idx],
      comments: [...(state.posts[idx].comments || []), comment],
    };
    const nextPosts = state.posts.map((p, i) => (i === idx ? updatedPost : p));
    await syncPostsToCloud(nextPosts);
    return ok({ post: updatedPost, posts: nextPosts, comment }, 201);
  }

  const adminDeleteCommentMatch = path.match(/^\/api\/admin\/posts\/([^/]+)\/comments\/([^/]+)$/);
  if (adminDeleteCommentMatch && method === 'DELETE') {
    const postId = decodeURIComponent(adminDeleteCommentMatch[1]);
    const commentId = decodeURIComponent(adminDeleteCommentMatch[2]);
    const state = await loadMergedSiteState();
    const idx = state.posts.findIndex((p) => p.id === postId);
    if (idx === -1) return fail('Publicación no encontrada.', 404);
    const updatedPost: CommunityPost = {
      ...state.posts[idx],
      comments: (state.posts[idx].comments || []).filter((c) => c.id !== commentId),
    };
    const nextPosts = state.posts.map((p, i) => (i === idx ? updatedPost : p));
    await syncPostsToCloud(nextPosts);
    return ok({ post: updatedPost, posts: nextPosts });
  }

  // -------------------------------------------------------------------------
  // Support / Inquiry Threads
  // -------------------------------------------------------------------------
  const inqThreadMatch = path.match(/^\/api\/inquiries\/([^/]+)\/thread$/);
  if (inqThreadMatch && (method === 'GET' || method === 'POST')) {
    const id = decodeURIComponent(inqThreadMatch[1]);
    const user = await buildMemberFromFirebaseUser();
    const op = await loadOperationalCloudState({
      isAdmin: user?.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const target = op.inquiries.find((i) => i.id === id);
    if (!target) return fail('Conversación no encontrada.', 404);
    return ok({ inquiry: target });
  }

  const inqMsgMatch = path.match(/^\/api\/inquiries\/([^/]+)\/messages$/);
  if (inqMsgMatch && method === 'POST') {
    const id = decodeURIComponent(inqMsgMatch[1]);
    const user = await buildMemberFromFirebaseUser();
    const op = await loadOperationalCloudState({
      isAdmin: user?.role === 'admin',
      uid: auth.currentUser?.uid,
    });
    const target = op.inquiries.find((i) => i.id === id);
    if (!target) return fail('Conversación no encontrada.', 404);
    const msg: SupportMessage = {
      id: makeShortId('msg'),
      sender: 'user',
      senderName: String(body.senderName || user?.fullName || target.name),
      text: String(body.text || '').trim(),
      createdAt: new Date().toISOString(),
      ...(typeof body.attachmentUrl === 'string' && body.attachmentUrl
        ? {
            attachmentUrl: body.attachmentUrl,
            attachmentKind: (body.attachmentKind as SupportMessage['attachmentKind']) || 'image',
            attachmentName: typeof body.attachmentName === 'string' ? body.attachmentName : 'adjunto',
          }
        : {}),
    };
    const updated: Inquiry = {
      ...target,
      resolved: false,
      unreadByAdmin: true,
      messages: [...(target.messages || []), msg],
    };
    await saveInquiryToCloud(updated);
    return ok({ inquiry: updated }, 201);
  }

  const adminInqReplyMatch = path.match(/^\/api\/admin\/inquiries\/([^/]+)\/reply$/);
  if (adminInqReplyMatch && method === 'POST') {
    const id = decodeURIComponent(adminInqReplyMatch[1]);
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') {
      return fail('Se requiere una cuenta de administrador autorizada.', 403);
    }
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.inquiries.find((i) => i.id === id);
    if (!target) return fail('Conversación no encontrada.', 404);
    const msg: SupportMessage = {
      id: makeShortId('msg'),
      sender: 'admin',
      senderName: user.fullName || 'Equipo Nariño Tribu',
      text: String(body.text || '').trim(),
      createdAt: new Date().toISOString(),
      ...(typeof body.attachmentUrl === 'string' && body.attachmentUrl
        ? {
            attachmentUrl: body.attachmentUrl,
            attachmentKind: (body.attachmentKind as SupportMessage['attachmentKind']) || 'image',
            attachmentName: typeof body.attachmentName === 'string' ? body.attachmentName : 'adjunto',
          }
        : {}),
    };
    const updated: Inquiry = {
      ...target,
      unreadByAdmin: false,
      messages: [...(target.messages || []), msg],
    };
    await saveInquiryToCloud(updated);
    return ok({
      inquiry: updated,
      inquiries: op.inquiries.map((i) => (i.id === id ? updated : i)),
    });
  }

  // -------------------------------------------------------------------------
  // Admin QR Check-in
  // -------------------------------------------------------------------------
  if (path === '/api/admin/reservations/check-in' && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') {
      return fail('Tu sesión no tiene permisos para registrar asistencia.', 403);
    }
    const code = extractReservationCodeFromQr(String(body.rawCode || ''));
    if (!code) {
      const resp: QrCheckInResponse = {
        ok: false,
        outcome: 'invalid_code',
        alreadyUsed: false,
        message: 'Código QR vacío o inválido.',
        code: '',
      };
      return ok(resp as unknown as Record<string, unknown>);
    }
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.reservations.find((r) => r.code.toUpperCase() === code);
    if (!target) {
      const resp: QrCheckInResponse = {
        ok: false,
        outcome: 'not_found',
        alreadyUsed: false,
        message: `No se encontró ninguna reserva con el código ${code}.`,
        code,
      };
      return ok(resp as unknown as Record<string, unknown>);
    }
    if (body.expeditionId && target.expeditionId !== String(body.expeditionId)) {
      const resp: QrCheckInResponse = {
        ok: false,
        outcome: 'wrong_event',
        alreadyUsed: false,
        message: `Este pase pertenece a otra expedición (${target.expeditionTitle}).`,
        code,
        reservation: target,
      };
      return ok(resp as unknown as Record<string, unknown>);
    }
    if (target.status === 'Cancelada') {
      const resp: QrCheckInResponse = {
        ok: false,
        outcome: 'cancelled',
        alreadyUsed: false,
        message: `El pase ${code} está cancelado.`,
        code,
        reservation: target,
      };
      return ok(resp as unknown as Record<string, unknown>);
    }
    if (target.checkedIn) {
      const resp: QrCheckInResponse = {
        ok: false,
        outcome: 'already_used',
        alreadyUsed: true,
        message: `Este pase ya fue registrado${target.checkedInAt ? ` el ${formatDateISOToSpanishLabel(target.checkedInAt.slice(0, 10))}` : ''}.`,
        code,
        reservation: target,
        reservations: op.reservations,
      };
      return ok(resp as unknown as Record<string, unknown>);
    }
    const updated: Reservation = {
      ...target,
      checkedIn: true,
      checkedInAt: new Date().toISOString(),
      checkedInByEmail: user.email,
      checkedInByName: user.fullName,
    };
    await saveReservationToCloud(updated);
    const nextList = op.reservations.map((r) => (r.id === target.id ? updated : r));
    const resp: QrCheckInResponse = {
      ok: true,
      outcome: 'checked_in',
      alreadyUsed: false,
      message: `Asistencia registrada para ${target.fullName} (${code}).`,
      code,
      reservation: updated,
      reservations: nextList,
    };
    return ok(resp as unknown as Record<string, unknown>);
  }

  // -------------------------------------------------------------------------
  // Admin Reservation Payments, Reminder & Receipt Delete
  // -------------------------------------------------------------------------
  const adminResPaymentsMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/payments$/);
  if (adminResPaymentsMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') return fail('No autorizado.', 403);
    const id = decodeURIComponent(adminResPaymentsMatch[1]);
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const entry: ReservationPaymentEntry = {
      id: makeShortId('pay'),
      amountCOP: Math.max(0, Number(body.amountCOP) || 0),
      sentAt: String(body.sentAt || new Date().toISOString()),
      kind: (body.kind as PaymentEntryKind) || 'abono',
      reference: typeof body.reference === 'string' ? body.reference : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
      recordedAt: new Date().toISOString(),
      recordedByEmail: user.email,
      source: 'admin',
      verificationStatus: 'Verificado',
      verifiedAt: new Date().toISOString(),
      verifiedByEmail: user.email,
    };
    const nextEntries = [...(target.paymentEntries || []), entry];
    const totalPaid = nextEntries
      .filter((e) => e.verificationStatus !== 'Rechazado')
      .reduce((acc, e) => acc + (Number(e.amountCOP) || 0), 0);
    const updated: Reservation = {
      ...target,
      paymentEntries: nextEntries,
      ...(totalPaid >= target.totalCOP ? { paymentStatus: 'Verificado', status: 'Pagada' } : {}),
    };
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo registrar el pago en la nube.', 503);
    }
    return ok({
      reservation: updated,
      paymentEntry: entry,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
      expeditions: state.expeditions,
      emailNotification: makePreviewEmail(
        'payment_verified',
        target.email,
        `Pago registrado · ${target.code}`,
        `Se registró un pago de $${entry.amountCOP.toLocaleString('es-CO')} COP.`
      ),
    });
  }

  const adminResPaymentEntryMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/payments\/([^/]+)$/);
  if (adminResPaymentEntryMatch && method === 'PATCH') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') return fail('No autorizado.', 403);
    const id = decodeURIComponent(adminResPaymentEntryMatch[1]);
    const entryId = decodeURIComponent(adminResPaymentEntryMatch[2]);
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const action = body.action === 'reject' ? 'reject' : 'verify';
    let updatedEntry: ReservationPaymentEntry | undefined;
    const nextEntries = (target.paymentEntries || []).map((e) => {
      if (e.id !== entryId) return e;
      updatedEntry = {
        ...e,
        verificationStatus: action === 'verify' ? 'Verificado' : 'Rechazado',
        verifiedAt: new Date().toISOString(),
        verifiedByEmail: user.email,
        ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim() } : {}),
      };
      return updatedEntry;
    });
    if (!updatedEntry) return fail('Pago no encontrado.', 404);
    const verifiedPaid = nextEntries
      .filter((e) => e.verificationStatus === 'Verificado')
      .reduce((acc, e) => acc + (Number(e.amountCOP) || 0), 0);
    const updated: Reservation = {
      ...target,
      paymentEntries: nextEntries,
      ...(verifiedPaid >= target.totalCOP ? { paymentStatus: 'Verificado', status: 'Pagada' } : {}),
    };
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo actualizar el pago en la nube.', 503);
    }
    return ok({
      reservation: updated,
      paymentEntry: updatedEntry,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
      expeditions: state.expeditions,
    });
  }

  const adminResReminderMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/abono-reminder$/);
  if (adminResReminderMatch && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') return fail('No autorizado.', 403);
    const id = decodeURIComponent(adminResReminderMatch[1]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const emailNotification = makePreviewEmail(
      'abono_8day_reminder',
      target.email,
      `Recordatorio de saldo · ${target.expeditionTitle}`,
      `Recuerda completar el saldo pendiente de tu reserva ${target.code}.`
    );
    const updated: Reservation = {
      ...target,
      emailNotifications: [...(target.emailNotifications || []), emailNotification],
    };
    try {
      await saveReservationToCloud(updated, { strict: true });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'No se pudo guardar el recordatorio en la nube.', 503);
    }
    return ok({
      reservation: updated,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
      emailNotification,
    });
  }

  const adminResReceiptMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)\/receipt$/);
  if (adminResReceiptMatch && method === 'DELETE') {
    const id = decodeURIComponent(adminResReceiptMatch[1]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const updated: Reservation = {
      ...target,
      paymentReceiptUrl: undefined,
      paymentReceiptCloudUrl: undefined,
    };
    await saveReservationToCloud(updated);
    return ok({
      reservation: updated,
      reservations: op.reservations.map((r) => (r.id === id ? updated : r)),
    });
  }

  // -------------------------------------------------------------------------
  // Event WhatsApp Campaigns
  // -------------------------------------------------------------------------
  const waCampMatch = path.match(/^\/api\/admin\/events\/([^/]+)\/whatsapp-campaign(\/send|\/reset)?$/);
  if (waCampMatch) {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin') return fail('No autorizado.', 403);
    const eventId = decodeURIComponent(waCampMatch[1]);
    const subAction = waCampMatch[2] || '';
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const current: EventWhatsappDispatch = op.eventWhatsappDispatches[eventId] || {
      eventId,
      messageText: '',
      updatedAt: new Date().toISOString(),
      sentRecipients: [],
    };
    if (!subAction && method === 'PUT') {
      const dispatch: EventWhatsappDispatch = {
        ...current,
        eventId,
        messageText: String(body.messageText || ''),
        updatedAt: new Date().toISOString(),
        updatedByEmail: user.email,
      };
      await saveWhatsappCampaignToCloud(dispatch);
      return ok({
        dispatch,
        eventWhatsappDispatches: { ...op.eventWhatsappDispatches, [eventId]: dispatch },
      });
    }
    if (subAction === '/send' && method === 'POST') {
      const incomingRecipients = Array.isArray(body.recipients)
        ? (body.recipients as Array<{
            phoneDigits: string;
            phoneDisplay?: string;
            travelerName?: string;
            documentId?: string;
          }>)
        : [];
      const existingDigits = new Set(current.sentRecipients.map((r) => r.phoneDigits));
      const nowIso = new Date().toISOString();
      const messageText = String(body.messageText || current.messageText || '');
      const newlyAdded = incomingRecipients
        .filter((r) => r.phoneDigits && !existingDigits.has(r.phoneDigits))
        .map((r) => ({
          phoneDigits: r.phoneDigits,
          phoneDisplay: r.phoneDisplay || r.phoneDigits,
          travelerName: r.travelerName || 'Caminante',
          ...(r.documentId ? { documentId: r.documentId } : {}),
          sentAt: nowIso,
          messageSnapshot: messageText,
          sentByEmail: user.email,
        }));
      const dispatch: EventWhatsappDispatch = {
        eventId,
        messageText,
        updatedAt: nowIso,
        updatedByEmail: user.email,
        sentRecipients: [...current.sentRecipients, ...newlyAdded],
      };
      await saveWhatsappCampaignToCloud(dispatch);
      return ok({
        dispatch,
        newlyRecordedCount: newlyAdded.length,
        skippedAlreadySentCount: incomingRecipients.length - newlyAdded.length,
        eventWhatsappDispatches: { ...op.eventWhatsappDispatches, [eventId]: dispatch },
      });
    }
    if (subAction === '/reset' && method === 'POST') {
      const dispatch: EventWhatsappDispatch = {
        eventId,
        messageText:
          typeof body.messageText === 'string' ? body.messageText : current.messageText,
        updatedAt: new Date().toISOString(),
        updatedByEmail: user.email,
        sentRecipients: [],
      };
      await saveWhatsappCampaignToCloud(dispatch);
      return ok({
        dispatch,
        eventWhatsappDispatches: { ...op.eventWhatsappDispatches, [eventId]: dispatch },
      });
    }
  }

  // -------------------------------------------------------------------------
  // Analytics, Media Delete, Consent Version Delete & Account Password Info
  // -------------------------------------------------------------------------
  if (path === '/api/admin/analytics' && method === 'GET') {
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    return ok({
      analyticsBuckets: [],
      reservations: op.reservations,
      orders: op.orders,
      expeditions: state.expeditions,
      posts: state.posts,
    });
  }

  const mediaDeleteMatch = path.match(/^\/api\/admin\/media\/([^/]+)$/);
  if (mediaDeleteMatch && method === 'DELETE') {
    const mediaId = decodeURIComponent(mediaDeleteMatch[1]);
    await deleteSiteMediaFromCloud(mediaId);
    await recordAdminTombstoneInCloud('media', mediaId);
    return ok({ mediaLibrary: [] });
  }

  const consentDelMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/consent-versions\/([^/]+)$/);
  if (consentDelMatch && method === 'DELETE') {
    const userId = decodeURIComponent(consentDelMatch[1]);
    const versionId = decodeURIComponent(consentDelMatch[2]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.users.find((u) => u.id === userId || u.firebaseUid === userId);
    if (!target) return fail('Usuario no encontrado.', 404);
    const removed = (target.consentVersions || []).find((v) => v.id === versionId);
    const nextVersions = (target.consentVersions || []).filter((v) => v.id !== versionId);
    const updated: MemberUser = { ...target, consentVersions: nextVersions };
    await saveUserProfileToCloud(updated);
    return ok({
      user: updated,
      users: op.users.map((u) => (u.id === target.id ? updated : u)),
      deletedVersionId: versionId,
      deletedVersionNumber: removed?.version || 0,
    });
  }

  if (
    (path === '/api/admin/password/request-code' && method === 'POST') ||
    (path === '/api/admin/password/confirm' && method === 'PUT')
  ) {
    return fail(
      'En Cloudflare el acceso administrativo se autentica directamente con tu cuenta de Google verificada (no requiere contraseña local).',
      400
    );
  }

  if ((path === '/api/admin/claim' || path === '/api/admin/login') && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (user?.role === 'admin') {
      return ok({ user, isAdmin: true });
    }
    return fail(
      'Inicia sesión con tu cuenta de Google autorizada para acceder al Panel Administrador.',
      401
    );
  }

  void (PRIMARY_ADMIN_EMAIL as string);
  void ({} as Order);

  return null;
}
