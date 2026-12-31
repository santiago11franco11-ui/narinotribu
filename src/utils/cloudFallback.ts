import { deleteDoc, doc, getDoc } from 'firebase/firestore';
import { auth, db, onFirebaseAuthChange, signOutFirebase } from '../firebase';
import {
  SEED_EXPEDITIONS,
  SEED_GUIDES,
  SEED_POSTS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
  SEED_SITE_CONFIG,
} from '../data/seedData';
import type {
  AdminAccount,
  AdminOverviewPayload,
  AdminRole,
  CommunityPost,
  Expedition,
  Guide,
  Inquiry,
  MediaAsset,
  MemberUser,
  Order,
  Product,
  ReceiptValidationSummary,
  Reservation,
  SiteConfig,
  UserReview,
} from '../types/tribu';
import { getAdminPermissions, PRIMARY_ADMIN_EMAIL } from './adminPermissions';
import {
  canWriteToCloud,
  collectReferencedMediaUrls,
  deleteStaffAccountFromCloud,
  loadBlockedDocumentsFromCloud,
  loadCloudSiteState,
  loadMyStaffAccountFromCloud,
  loadOperationalCloudState,
  loadStaffAccountsFromCloud,
  loadStaffInvitationsFromCloud,
  loadUserProfileFromCloud,
  pruneReplacedCloudMedia,
  readCachedCloudSiteState,
  recordAdminTombstoneInCloud,
  saveInquiryToCloud,
  saveOrderToCloud,
  saveReservationToCloud,
  saveSiteConfigToCloud,
  saveStaffAccountToCloud,
  saveUserProfileToCloud,
  syncAdminsRegistryToCloud,
  syncExpeditionsToCloud,
  syncGuidesToCloud,
  syncPostsToCloud,
  syncProductsToCloud,
  syncReviewsToCloud,
  uploadImageToCloudMedia,
  uploadReceiptToCloudMedia,
} from './cloudStore';
import { handleStaticCloudExtraRequest } from './cloudFallbackExtras';
import { EXPECTED_PAYMENT_PHONE, normalizePaymentChannel } from './receiptValidation';
import { isCloudMediaRef, isCloudReceiptRef, sanitizeDocId } from './cloudSyncHelpers';
import {
  appendConsentVersionHistory,
  calculateCartTotals,
  calculatePrivateGuidePricing,
  calculateReservationPricing,
  findDuplicateTravelerDocumentsInDeparture,
  findDuplicateTravelerDocumentsInList,
  findDuplicateTravelerEmailsInDeparture,
  findExistingSelfReservationInDeparture,
  findForbiddenBrandPhraseInPayload,
  formatDateISOToSpanishLabel,
  getExpeditionDepartures,
  isValidPrivateGuideRouteType,
  normalizeGuideCustomSpecialtyRates,
  normalizeDisabledPrivateRoutes,
  normalizeGuidePrivateRates,
  normalizeGuideSpecialties,
  PRIVATE_GUIDE_VIATICOS_NOTICE,
  validateMemberProfileInput,
  validatePrivateGuideBookingInput,
  validateReservationPaymentReceipt,
} from './tribuLogic';

let staticCloudMode = false;

export function isStaticCloudMode(): boolean {
  return staticCloudMode;
}

export function markStaticCloudMode(): void {
  staticCloudMode = true;
}

function makeShortId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

function makePassCode(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${out}`;
}

function initialsFromName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'NT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || makeShortId('item')
  );
}

async function waitForFirebaseAuthReady(timeoutMs = 1500): Promise<void> {
  if (auth.currentUser) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const unsubscribe = onFirebaseAuthChange(() => {
      finish();
    });
  });
}

async function resolveAdminRegistry(): Promise<{
  emails: string[];
  principalEmails: string[];
  readable: boolean;
}> {
  const founder = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return { emails: [founder], principalEmails: [founder], readable: false };
  }
  try {
    const snap = await getDoc(doc(db, 'admins_registry', 'main'));
    if (!snap.exists()) {
      return { emails: [founder], principalEmails: [founder], readable: true };
    }
    const data = snap.data() as { emails?: unknown; principalEmails?: unknown };
    const principalEmails = Array.from(
      new Set([
        founder,
        ...(Array.isArray(data.principalEmails)
          ? data.principalEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
          : []),
      ])
    );
    const emails = Array.from(
      new Set([
        founder,
        ...principalEmails,
        ...(Array.isArray(data.emails)
          ? data.emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
          : []),
      ])
    );
    return { emails, principalEmails, readable: true };
  } catch {
    return { emails: [founder], principalEmails: [founder], readable: false };
  }
}

async function resolveUserAdminRole(
  email: string,
  existingRole?: 'admin' | 'member'
): Promise<{
  role: 'admin' | 'member';
  adminRole?: AdminRole;
  linkedGuideId?: string | null;
}> {
  const clean = email.trim().toLowerCase();
  const founder = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
  if (!clean) return { role: 'member' };
  if (clean === founder) return { role: 'admin', adminRole: 'principal' };

  const staffAcct = await loadMyStaffAccountFromCloud(clean);
  if (staffAcct && staffAcct.active) {
    return {
      role: 'admin',
      adminRole: staffAcct.role,
      linkedGuideId: staffAcct.linkedGuideId ?? null,
    };
  }
  if (staffAcct && !staffAcct.active) {
    return { role: 'member' };
  }

  const registry = await resolveAdminRegistry();
  if (registry.principalEmails.includes(clean)) {
    return { role: 'admin', adminRole: 'principal' };
  }
  if (registry.emails.includes(clean)) {
    return { role: 'admin', adminRole: 'sub_principal' };
  }
  // Never strip an already-assigned role solely because a non-principal staff member
  // cannot read admins_registry/main (Firestore restricts get to principals).
  if (!registry.readable && existingRole === 'admin') {
    return { role: 'admin', adminRole: 'sub_principal' };
  }
  return { role: 'member' };
}

async function loadMergedSiteState() {
  const cloud = (await loadCloudSiteState().catch(() => null)) || readCachedCloudSiteState();
  const siteConfig: SiteConfig = {
    ...SEED_SITE_CONFIG,
    ...(cloud?.siteConfig || {}),
    about: cloud?.siteConfig?.about
      ? { ...SEED_SITE_CONFIG.about, ...cloud.siteConfig.about }
      : SEED_SITE_CONFIG.about,
    territory: cloud?.siteConfig?.territory
      ? { ...SEED_SITE_CONFIG.territory, ...cloud.siteConfig.territory }
      : SEED_SITE_CONFIG.territory,
  };
  const expeditions =
    cloud?.expeditions && cloud.expeditions.length > 0 ? cloud.expeditions : SEED_EXPEDITIONS;
  const guides = cloud?.guides && cloud.guides.length > 0 ? cloud.guides : SEED_GUIDES;
  const products =
    cloud?.products && cloud.products.length > 0 ? cloud.products : SEED_PRODUCTS;
  const posts = cloud?.posts && cloud.posts.length > 0 ? cloud.posts : SEED_POSTS;
  const reviews = cloud?.reviews && cloud.reviews.length > 0 ? cloud.reviews : SEED_REVIEWS;

  return { siteConfig, expeditions, guides, products, posts, reviews };
}

async function buildMemberFromFirebaseUser(
  cloudProfileOverride?: Partial<MemberUser> | null
): Promise<MemberUser | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email || !fbUser.emailVerified) return null;

  const email = fbUser.email.trim().toLowerCase();
  const existing =
    cloudProfileOverride || (await loadUserProfileFromCloud(fbUser.uid).catch(() => null));
  const { role, adminRole, linkedGuideId } = await resolveUserAdminRole(email, existing?.role);

  const member: MemberUser = {
    id: existing?.id || `usr-${fbUser.uid.slice(0, 10)}`,
    firebaseUid: fbUser.uid,
    fullName: existing?.fullName || fbUser.displayName || email.split('@')[0] || 'Caminante',
    email,
    city: existing?.city || 'Pasto, Nariño',
    role,
    ...(adminRole ? { adminRole } : {}),
    ...(linkedGuideId !== undefined ? { linkedGuideId } : existing?.linkedGuideId ? { linkedGuideId: existing.linkedGuideId } : {}),
    authProvider: 'google',
    joinedAt: existing?.joinedAt || new Date().toISOString(),
    documentType: existing?.documentType,
    documentId: existing?.documentId,
    documentIssuePlace: existing?.documentIssuePlace,
    birthDate: existing?.birthDate,
    age: existing?.age,
    gender: existing?.gender,
    phone: existing?.phone,
    eps: existing?.eps,
    bloodType: existing?.bloodType,
    medicalConditions: existing?.medicalConditions,
    emergencyContactName: existing?.emergencyContactName,
    emergencyPhone: existing?.emergencyPhone,
    nationality: existing?.nationality,
    profileCompleted: existing?.profileCompleted,
    consentAcceptedAt: existing?.consentAcceptedAt,
    consentSignatureDataUrl: existing?.consentSignatureDataUrl,
    consentVersions: existing?.consentVersions,
  };

  if (canWriteToCloud()) {
    void saveUserProfileToCloud(member).catch(() => {});
  }
  return member;
}

async function loadMyReservationsAndOrders(user: MemberUser): Promise<{
  userReservations: Reservation[];
  userOrders: Order[];
}> {
  if (!auth.currentUser?.uid) return { userReservations: [], userOrders: [] };
  const op = await loadOperationalCloudState({
    isAdmin: user.role === 'admin',
    uid: auth.currentUser.uid,
  });
  const emailLower = user.email.toLowerCase();
  const userReservations = op.reservations.filter(
    (r) =>
      r.userId === user.id ||
      r.email.toLowerCase() === emailLower ||
      (r.bookedByEmail && r.bookedByEmail.toLowerCase() === emailLower)
  );
  const userOrders = op.orders.filter(
    (o) => o.userId === user.id || o.email.toLowerCase() === emailLower
  );
  return { userReservations, userOrders };
}

function buildMergedAdminAccounts(
  registry: { emails: string[]; principalEmails: string[] },
  staffAccounts: AdminAccount[]
): AdminAccount[] {
  const founder = PRIMARY_ADMIN_EMAIL.trim().toLowerCase();
  const now = new Date().toISOString();
  const byEmail = new Map<string, AdminAccount>();

  for (const acct of staffAccounts) {
    const email = acct.email.trim().toLowerCase();
    if (email) byEmail.set(email, { ...acct, email });
  }

  for (const email of registry.emails) {
    const clean = email.trim().toLowerCase();
    if (!clean) continue;
    const isFounder = clean === founder;
    const isPrincipal = isFounder || registry.principalEmails.includes(clean);
    const existing = byEmail.get(clean);
    if (existing) {
      byEmail.set(clean, {
        ...existing,
        ...(isFounder ? { role: 'principal', active: true } : isPrincipal ? { role: 'principal' } : {}),
      });
    } else {
      byEmail.set(clean, {
        email: clean,
        fullName: isFounder ? 'Administrador Principal' : clean.split('@')[0],
        role: isPrincipal ? 'principal' : 'sub_principal',
        linkedGuideId: null,
        active: true,
        addedAt: now,
        updatedAt: now,
      });
    }
  }

  if (!byEmail.has(founder)) {
    byEmail.set(founder, {
      email: founder,
      fullName: 'Administrador Principal',
      role: 'principal',
      linkedGuideId: null,
      active: true,
      addedAt: now,
      updatedAt: now,
    });
  }

  return Array.from(byEmail.values());
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'string') return {};
  try {
    const parsed = JSON.parse(body) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function handleStaticCloudRequest(
  url: string,
  options?: RequestInit
): Promise<{ status: number; data: Record<string, unknown> }> {
  const method = String(options?.method || 'GET').toUpperCase();
  const [rawPath, queryString] = url.split('?');
  const path = rawPath || '';
  const body = parseBody(options?.body);
  const params = new URLSearchParams(queryString || '');

  const ok = (data: Record<string, unknown>, status = 200) => ({ status, data });
  const fail = (message: string, status = 400, errors?: Record<string, string>) => ({
    status,
    data: { message, ...(errors ? { errors } : {}) },
  });

  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    const forbiddenMsg = findForbiddenBrandPhraseInPayload(body);
    if (forbiddenMsg) {
      return fail(forbiddenMsg, 400);
    }
  }

  // 1. Bootstrap (works logged out and logged in)
  if (path === '/api/bootstrap' && method === 'GET') {
    await waitForFirebaseAuthReady();
    const state = await loadMergedSiteState();
    const user = await buildMemberFromFirebaseUser();
    const { userReservations, userOrders } = user
      ? await loadMyReservationsAndOrders(user)
      : { userReservations: [], userOrders: [] };
    return ok({
      user,
      ...state,
      userReservations,
      userOrders,
      adminNeedsSetup: false,
    });
  }

  // 2. Google Login via Firebase Auth (NO server.ts needed!)
  if (path === '/api/auth/google' && method === 'POST') {
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      return fail('Primero completa el inicio de sesión con tu cuenta de Google.', 401);
    }
    const incomingCloud =
      body.cloudProfile && typeof body.cloudProfile === 'object'
        ? (body.cloudProfile as Partial<MemberUser>)
        : null;
    const existed = await loadUserProfileFromCloud(auth.currentUser.uid).catch(() => null);
    const user = await buildMemberFromFirebaseUser(incomingCloud || existed);
    if (!user) {
      return fail('No se pudo validar tu cuenta de Google verificada.', 401);
    }
    const { userReservations, userOrders } = await loadMyReservationsAndOrders(user);
    return ok({
      user,
      userReservations,
      userOrders,
      isNewRegistration: !existed,
    });
  }

  if (path === '/api/auth/hydrate-profile-from-cloud' && method === 'POST') {
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      return fail('Sesión de Google no verificada.', 401);
    }
    const profile =
      body.profile && typeof body.profile === 'object'
        ? (body.profile as Partial<MemberUser>)
        : null;
    const user = await buildMemberFromFirebaseUser(profile);
    if (!user) return fail('No se pudo cargar tu perfil.', 401);
    return ok({ user });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    await signOutFirebase();
    return ok({ ok: true });
  }

  if (
    (path === '/api/auth/login' || path === '/api/auth/register') &&
    method === 'POST'
  ) {
    return fail(
      'En este modo en la nube, ingresa o regístrate usando el botón «Continuar con Google».',
      400
    );
  }

  if (path === '/api/auth/complete-profile' && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || !auth.currentUser) {
      return fail('Inicia sesión con Google para guardar tu perfil y consentimiento.', 401);
    }
    const validation = validateMemberProfileInput({
      fullName: String(body.fullName || user.fullName || ''),
      documentType: String(body.documentType || user.documentType || 'C.C.'),
      documentId: String(body.documentId || user.documentId || ''),
      documentIssuePlace: String(body.documentIssuePlace || user.documentIssuePlace || ''),
      birthDate: String(body.birthDate || user.birthDate || ''),
      age:
        typeof body.age === 'number' || typeof body.age === 'string'
          ? body.age
          : user.age,
      gender: String(body.gender || user.gender || 'Prefiero no decirlo'),
      city: String(body.city || user.city || 'Pasto, Nariño'),
      email: user.email,
      phone: String(body.phone || user.phone || ''),
      eps: String(body.eps || user.eps || ''),
      bloodType: String(body.bloodType || user.bloodType || 'O+'),
      medicalConditions: String(body.medicalConditions || 'Ninguna'),
      emergencyContactName: String(body.emergencyContactName || user.emergencyContactName || ''),
      emergencyPhone: String(body.emergencyPhone || user.emergencyPhone || ''),
      nationality: String(body.nationality || user.nationality || 'Colombia'),
      consentSignatureDataUrl: String(
        body.consentSignatureDataUrl || user.consentSignatureDataUrl || ''
      ),
      consentAccepted: body.consentAccepted === true,
    });
    if (Object.keys(validation.errors).length > 0) {
      const firstMsg =
        validation.errors.consentSignatureDataUrl ||
        validation.errors.consentAccepted ||
        'Completa todos los campos obligatorios antes de guardar tu registro.';
      return fail(firstMsg, 400, validation.errors);
    }

    const signedAt = new Date().toISOString();
    const { normalized } = validation;
    const consentVersions = appendConsentVersionHistory({
      existingVersions: user.consentVersions,
      previousUserSnapshot: user,
      newProfile: normalized,
      email: user.email,
      signedAt,
    });

    const updated: MemberUser = {
      ...user,
      ...normalized,
      profileCompleted: true,
      consentAcceptedAt: signedAt,
      consentVersions,
    };

    try {
      await saveUserProfileToCloud(updated, { strict: true });
    } catch (err) {
      return fail(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar tu perfil y consentimiento en la nube.',
        503
      );
    }
    return ok({ user: updated });
  }

  if (path === '/api/admin/status' && method === 'GET') {
    const email = auth.currentUser?.email || '';
    const { role, adminRole } = await resolveUserAdminRole(email);
    return ok({
      needsSetup: false,
      hasLocalPassword: false,
      isAdmin: role === 'admin',
      adminRole: adminRole || null,
    });
  }

  // 3. Receipt Uploads & Manual Review Validation (Gemini OCR requires backend server)
  if (
    (path === '/api/reservations/upload-receipt' ||
      path === '/api/community/upload' ||
      path === '/api/support/upload') &&
    method === 'POST'
  ) {
    if (!canWriteToCloud()) {
      return fail('Inicia sesión con Google para subir archivos.', 401);
    }
    const dataBase64 = String(body.dataBase64 || '');
    const filename = String(body.filename || 'imagen.jpg');
    const mimeType = String(body.mimeType || 'image/jpeg');
    let cloudRef: string | null = null;
    try {
      cloudRef =
        path === '/api/reservations/upload-receipt'
          ? await uploadReceiptToCloudMedia(dataBase64, filename, mimeType)
          : await uploadImageToCloudMedia(dataBase64, filename, mimeType);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('permission')
          ? 'Tu cuenta no tiene permisos para subir archivos a la galería pública en la nube.'
          : 'No se pudo subir la imagen a la nube. Verifica que no supere 5 MB.';
      return fail(msg, 400);
    }
    if (!cloudRef) {
      return fail('No se pudo subir la imagen a la nube. Verifica que no supere 5 MB.', 400);
    }
    const asset: MediaAsset = {
      id: makeShortId('med'),
      name: filename,
      kind: 'image',
      mimeType,
      sizeBytes: Math.round((dataBase64.length * 3) / 4),
      url: cloudRef,
      uploadedAt: new Date().toISOString(),
    };
    return ok({ asset }, 201);
  }

  if (
    (path === '/api/reservations/validate-receipt' ||
      path === '/api/donations/validate-receipt') &&
    method === 'POST'
  ) {
    if (!canWriteToCloud()) {
      return fail('Inicia sesión con Google antes de subir tu comprobante.', 401);
    }
    return fail(
      'La verificación automática de comprobantes (detección de recibo real, valor y duplicados) requiere el servidor Cloudflare Worker con GEMINI_API_KEY configurado.',
      503
    );
  }

  // 4. Reservations
  if (path === '/api/reservations' && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || !auth.currentUser) {
      return fail('Inicia sesión con Google para reservar.', 401);
    }
    const state = await loadMergedSiteState();
    const exp = state.expeditions.find((e) => e.id === String(body.expeditionId || ''));
    if (!exp) return fail('Expedición no encontrada.', 404);
    const departures = getExpeditionDepartures(exp);
    const dep =
      departures.find((d) => d.id === String(body.departureId || '')) || departures[0];
    const travelers: NonNullable<Reservation['travelers']> = Array.isArray(body.travelers)
      ? (body.travelers as NonNullable<Reservation['travelers']>)
      : [];
    const spots = Math.max(1, Number(body.spots) || travelers.length || 1);
    const bookingFor: 'self' | 'other' = body.bookingFor === 'other' ? 'other' : 'self';
    const opRes = await loadOperationalCloudState({ isAdmin: false, uid: auth.currentUser.uid });
    if (bookingFor === 'self') {
      const existingSelf = findExistingSelfReservationInDeparture(
        opRes.reservations,
        user,
        exp.id,
        dep?.id,
        dep?.dateISO
      );
      if (existingSelf) {
        return fail(
          `Ya tienes tu cupo reservado para esta salida (${existingSelf.code}). Solo se permite 1 cupo por persona registrada; usa «Para otra persona» con su propia cédula, correo y consentimiento.`,
          409
        );
      }
    }
    const intraListDups = findDuplicateTravelerDocumentsInList(travelers);
    if (Object.keys(intraListDups).length > 0) {
      const dupErrors: Record<string, string> = {};
      for (const [idxStr, firstIdx] of Object.entries(intraListDups)) {
        dupErrors[`traveler_${idxStr}_documentId`] =
          `Este número de documento está repetido con el cupo ${firstIdx + 1}. Cada participante debe tener su propia cédula y consentimiento.`;
      }
      return fail(
        'Cada participante de la reserva debe tener un número de documento único.',
        400,
        dupErrors
      );
    }
    const docsToCheck = [
      ...travelers,
      ...(typeof body.documentId === 'string' && body.documentId.trim()
        ? [{ documentId: body.documentId.trim(), fullName: String(body.fullName || '') }]
        : []),
      ...(bookingFor === 'self' && user.documentId
        ? [{ documentId: user.documentId, fullName: user.fullName }]
        : []),
    ];
    const departureDuplicates = findDuplicateTravelerDocumentsInDeparture(
      docsToCheck,
      opRes.reservations,
      exp.id,
      dep?.id,
      dep?.dateISO
    );
    if (departureDuplicates.length > 0) {
      const dupErrors: Record<string, string> = {};
      for (const m of departureDuplicates) {
        dupErrors[`traveler_${m.index}_documentId`] =
          `Este documento ya está inscrito en esta fecha de salida (${m.existingReservationCode}). Solo se permite 1 cupo por persona registrada.`;
      }
      return fail(
        'Uno o más participantes ya están inscritos en esta fecha de salida. Solo se permite 1 cupo por persona registrada en el mismo evento.',
        409,
        dupErrors
      );
    }
    const emailDuplicates = findDuplicateTravelerEmailsInDeparture(
      travelers.map((t) => ({ email: t.email, isMinor: t.isMinor })),
      opRes.reservations,
      exp.id,
      dep?.id,
      dep?.dateISO
    );
    if (emailDuplicates.length > 0) {
      const dupErrors: Record<string, string> = {};
      for (const m of emailDuplicates) {
        dupErrors[`traveler_${m.index}_email`] =
          `Este correo ya está inscrito en este evento (${m.existingReservationCode}). Usa el correo propio de cada participante para que firme su consentimiento.`;
      }
      return fail(
        'El correo indicado ya tiene un cupo registrado en este evento. Solo se permite 1 cupo por persona registrada.',
        409,
        dupErrors
      );
    }
    const pricing = calculateReservationPricing(exp.priceCOP, spots, {
      travelers,
      tiers: exp.groupDiscountTiers,
      minorDiscountPercent: exp.minorDiscountPercent,
      minorMaxAge: exp.minorMaxAge,
    });
    const rawReceiptUrl =
      typeof body.paymentReceiptUrl === 'string' && body.paymentReceiptUrl.trim()
        ? body.paymentReceiptUrl.trim()
        : typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
        ? body.paymentReceiptCloudUrl.trim()
        : '';
    const receiptCheck = validateReservationPaymentReceipt({
      url: rawReceiptUrl,
      kind: typeof body.paymentReceiptKind === 'string' ? body.paymentReceiptKind : 'image',
    });
    if (!receiptCheck.ok) {
      return fail(
        receiptCheck.error || 'URL de comprobante de pago no permitida. Sube la foto desde el formulario.',
        400,
        { paymentReceipt: receiptCheck.error || 'Sube un comprobante válido.' }
      );
    }
    const receiptUrl = receiptCheck.normalizedUrl;
    const rawCloudReceipt =
      typeof body.paymentReceiptCloudUrl === 'string' ? body.paymentReceiptCloudUrl.trim() : '';
    const receiptCloudUrl =
      rawCloudReceipt && (isCloudReceiptRef(rawCloudReceipt) || isCloudMediaRef(rawCloudReceipt))
        ? rawCloudReceipt
        : receiptUrl && (isCloudReceiptRef(receiptUrl) || isCloudMediaRef(receiptUrl))
        ? receiptUrl
        : undefined;
    const nowIso = new Date().toISOString();
    const reservation: Reservation = {
      id: makeShortId('res'),
      code: makePassCode('NT'),
      expeditionId: exp.id,
      expeditionTitle: exp.title,
      departureId: dep?.id,
      departureDateISO: dep?.dateISO || exp.dateISO,
      dateLabel: dep?.dateLabel || exp.dateLabel,
      meetingPoint: exp.meetingPoint,
      userId: user.id,
      firebaseUid: auth.currentUser.uid,
      bookedByName: user.fullName,
      bookedByEmail: user.email,
      bookingFor,
      fullName: String(body.fullName || user.fullName),
      email: String(body.email || user.email).toLowerCase(),
      documentId: String(body.documentId || user.documentId || ''),
      emergencyPhone: String(body.emergencyPhone || user.emergencyPhone || user.phone || ''),
      spots,
      travelers,
      subtotalCOP: pricing.subtotalCOP,
      discountPercent: pricing.discountPercent,
      discountAmountCOP: pricing.discountAmountCOP,
      totalCOP: pricing.totalCOP,
      createdAt: nowIso,
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
      paymentReceiptUrl: receiptUrl,
      paymentReceiptCloudUrl: receiptCloudUrl,
      paymentReceiptKind: 'image',
      paymentReceiptName:
        String(body.paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago',
      paymentReceiptUploadedAt: nowIso,
      paymentChannel: body.paymentChannel as Reservation['paymentChannel'],
      ...(typeof body.receiptReference === 'string' && body.receiptReference.trim()
        ? { receiptReference: body.receiptReference.trim() }
        : {}),
      ...(typeof body.receiptHash === 'string' && body.receiptHash.trim()
        ? { receiptHash: body.receiptHash.trim() }
        : {}),
      bookingCategory: 'expedition',
    };
    try {
      await saveReservationToCloud(reservation, { strict: true });
    } catch (err) {
      return fail(
        err instanceof Error ? err.message : 'No se pudo guardar la reserva en la nube.',
        503
      );
    }
    return ok({ reservation, expedition: exp }, 201);
  }

  // 5. Private Guide Bookings (including custom specialties & companions!)
  if (path === '/api/guide-bookings' && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || !auth.currentUser) {
      return fail('Inicia sesión con Google para contratar un líder de expedición.', 401);
    }
    const state = await loadMergedSiteState();
    const guideId = String(body.guideId || '').trim();
    const guide = state.guides.find((g) => g.id === guideId);
    if (!guide) return fail('Líder de expedición no encontrado.', 404);
    const routeType = body.routeType;
    const days = Math.floor(Number(body.days) || 0);
    const groupSize = Math.floor(Number(body.groupSize) || 1);
    const startDateISO = String(body.startDateISO || '').trim();
    const validation = validatePrivateGuideBookingInput({
      guideId,
      routeType,
      days,
      groupSize,
      startDateISO,
      fullName: String(body.fullName || ''),
      email: String(body.email || ''),
      documentId: String(body.documentId || ''),
      phone: String(body.phone || ''),
      viaticosAccepted: body.viaticosAccepted === true,
    });
    if (!validation.valid || !isValidPrivateGuideRouteType(routeType)) {
      return fail('Revisa los datos de contratación del líder de expedición.', 400, validation.errors);
    }
    const selectedAddonIds = Array.isArray(body.selectedSpecialtyAddonIds)
      ? body.selectedSpecialtyAddonIds.map((id) => String(id || '').trim()).filter(Boolean)
      : [];
    const companionIds =
      guide.allowCompanion && Array.isArray(body.companionGuideIds)
        ? Array.from(
            new Set(body.companionGuideIds.map((id) => String(id || '').trim()).filter(Boolean))
          )
        : [];
    const companionGuides = companionIds
      .filter((id) => id !== guide.id)
      .map((id) => state.guides.find((g) => g.id === id))
      .filter((g): g is Guide => Boolean(g));
    const pricing = calculatePrivateGuidePricing({
      guide,
      routeType,
      days,
      selectedAddonIds,
      companionGuides,
    });
    const daysLabel = pricing.days === 1 ? '1 día' : `${pricing.days} días`;
    const companionNamesLabel =
      pricing.companions.length > 0
        ? ` + ${pricing.companions.map((c) => c.guideName).join(', ')}`
        : '';
    const guidePaymentChannel = normalizePaymentChannel(body.paymentChannel);
    if (!guidePaymentChannel) {
      return fail(
        'Selecciona primero Nequi, Llave o Daviplata antes de contratar al líder de expedición.',
        400,
        { paymentChannel: 'Selecciona un medio de pago válido.' }
      );
    }
    const rawGuideReceiptUrl = String(
      body.paymentReceiptUrl || body.paymentReceiptCloudUrl || ''
    ).trim();
    const guideReceiptCheck = validateReservationPaymentReceipt({
      url: rawGuideReceiptUrl,
      kind: typeof body.paymentReceiptKind === 'string' ? body.paymentReceiptKind : 'image',
    });
    if (!guideReceiptCheck.ok || !guideReceiptCheck.normalizedUrl) {
      return fail(
        guideReceiptCheck.error ||
          'Debes subir el comprobante de pago verificado antes de confirmar la contratación del líder de expedición.',
        400,
        {
          paymentReceipt:
            guideReceiptCheck.error || 'Sube un comprobante de pago válido antes de continuar.',
        }
      );
    }
    const receiptUrl = guideReceiptCheck.normalizedUrl;
    const nowIso = new Date().toISOString();
    const reservation: Reservation = {
      id: makeShortId('res'),
      code: makePassCode('NT-GUIA'),
      expeditionId: `private-guide:${guide.id}`,
      expeditionTitle: `Líder de Expedición Privado · ${guide.name}${companionNamesLabel} (${pricing.routeLabel} · ${daysLabel})`,
      departureDateISO: startDateISO,
      dateLabel: `${formatDateISOToSpanishLabel(startDateISO)} (${daysLabel})`,
      meetingPoint: String(body.destinationNote || '').trim() || `${pricing.routeLabel} · ${guide.territory}`,
      userId: user.id,
      firebaseUid: auth.currentUser.uid,
      bookedByName: user.fullName,
      bookedByEmail: user.email,
      bookingFor: 'self',
      fullName: String(body.fullName || user.fullName),
      email: String(body.email || user.email).toLowerCase(),
      documentId: String(body.documentId || user.documentId || ''),
      emergencyPhone: String(body.phone || ''),
      spots: groupSize,
      travelers: [
        {
          fullName: String(body.fullName || user.fullName),
          documentId: String(body.documentId || user.documentId || ''),
          age: user.age || 0,
          gender: 'Prefiero no decirlo',
          phone: String(body.phone || ''),
          email: String(body.email || user.email).toLowerCase(),
          nationality: 'Colombia',
        },
      ],
      subtotalCOP: pricing.totalCOP,
      discountPercent: 0,
      discountAmountCOP: 0,
      totalCOP: pricing.totalCOP,
      createdAt: nowIso,
      status: 'Pendiente de pago',
      paymentStatus: 'Pendiente',
      paymentReference: PRIVATE_GUIDE_VIATICOS_NOTICE,
      paymentReceiptUrl: receiptUrl,
      paymentReceiptCloudUrl: receiptUrl,
      paymentReceiptKind: 'image',
      paymentReceiptName:
        String(body.paymentReceiptName || '').trim().slice(0, 80) || 'Comprobante de pago',
      paymentReceiptUploadedAt: nowIso,
      paymentChannel: guidePaymentChannel,
      ...(typeof body.receiptReference === 'string' && body.receiptReference.trim()
        ? { receiptReference: body.receiptReference.trim() }
        : {}),
      ...(typeof body.receiptHash === 'string' && body.receiptHash.trim()
        ? { receiptHash: body.receiptHash.trim() }
        : {}),
      bookingCategory: 'private-guide',
      guideId: guide.id,
      guideName: guide.name,
      privateRouteType: pricing.routeType,
      privateRouteLabel: pricing.routeLabel,
      privateDays: pricing.days,
      dailyRateCOP: pricing.dailyRateCOP,
      privateDestination: String(body.destinationNote || '').trim() || undefined,
      ...(pricing.companions.length > 0 ? { privateCompanionGuides: pricing.companions } : {}),
      ...(pricing.addons.length > 0 ? { privateSpecialtyAddons: pricing.addons } : {}),
      viaticosAccepted: true,
    };
    try {
      await saveReservationToCloud(reservation, { strict: true });
    } catch (err) {
      return fail(
        err instanceof Error ? err.message : 'No se pudo guardar la contratación en la nube.',
        503
      );
    }
    return ok({ reservation }, 201);
  }

  // 6. Store Orders
  if (path === '/api/orders' && method === 'POST') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || !auth.currentUser) {
      return fail('Inicia sesión con Google para confirmar tu pedido.', 401);
    }
    const items = Array.isArray(body.items) ? (body.items as Order['items']) : [];
    if (items.length === 0) {
      return fail('Tu carrito está vacío. Agrega al menos un producto antes de confirmar.', 400);
    }
    const cartItems = items.map((item) => ({
      ...item,
      imageUrl: '',
      maxStock: 99,
    }));
    const totals = calculateCartTotals(cartItems);
    const paymentMethod: Order['paymentMethod'] =
      body.paymentMethod === 'Contra entrega' ? 'Contra entrega' : 'Transferencia bancaria';
    const orderReceiptUrl =
      typeof body.paymentReceiptUrl === 'string' && body.paymentReceiptUrl.trim()
        ? body.paymentReceiptUrl.trim()
        : typeof body.paymentReceiptCloudUrl === 'string' && body.paymentReceiptCloudUrl.trim()
        ? body.paymentReceiptCloudUrl.trim()
        : undefined;
    if (paymentMethod === 'Transferencia bancaria') {
      const check = validateReservationPaymentReceipt({ url: orderReceiptUrl || '', kind: 'image' });
      if (!check.ok) {
        return fail(check.error || 'Debes subir el comprobante de pago antes de confirmar el pedido.', 400);
      }
    }
    const orderCloudReceiptUrl =
      typeof body.paymentReceiptCloudUrl === 'string' &&
      (isCloudReceiptRef(body.paymentReceiptCloudUrl) || isCloudMediaRef(body.paymentReceiptCloudUrl))
        ? body.paymentReceiptCloudUrl.trim()
        : orderReceiptUrl &&
          (isCloudReceiptRef(orderReceiptUrl) || isCloudMediaRef(orderReceiptUrl))
        ? orderReceiptUrl
        : undefined;
    const order: Order = {
      id: makeShortId('ord'),
      orderNumber: makePassCode('NT-PED'),
      userId: user.id,
      firebaseUid: auth.currentUser.uid,
      customerName: String(body.customerName || user.fullName),
      email: String(body.email || user.email).toLowerCase(),
      phone: String(body.phone || user.phone || ''),
      city: String(body.city || body.shippingCity || user.city || 'Pasto, Nariño'),
      address: String(body.address || body.shippingAddress || ''),
      paymentMethod,
      items,
      subtotalCOP: totals.subtotalCOP,
      shippingCOP: totals.shippingCOP,
      totalCOP: totals.totalCOP,
      paymentStatus: 'Pendiente',
      status: 'Confirmado',
      createdAt: new Date().toISOString(),
      paymentReceiptUrl: orderReceiptUrl,
      paymentReceiptCloudUrl: orderCloudReceiptUrl,
      paymentChannel: body.paymentChannel as Order['paymentChannel'],
    };
    try {
      await saveOrderToCloud(order, { strict: true });
    } catch (err) {
      return fail(
        err instanceof Error ? err.message : 'No se pudo guardar el pedido en la nube.',
        503
      );
    }
    let updatedProducts: Product[] = [];
    try {
      const state = await loadMergedSiteState();
      updatedProducts = state.products.map((prod) => {
        const qty = items
          .filter((it) => it.productId === prod.id)
          .reduce((sum, it) => sum + Math.max(0, Math.floor(Number(it.quantity) || 0)), 0);
        return qty > 0
          ? { ...prod, stock: Math.max(0, (Number(prod.stock) || 0) - qty) }
          : prod;
      });
    } catch {
      updatedProducts = [];
    }
    return ok({ order, products: updatedProducts }, 201);
  }

  // 7. Inquiries / Support
  if (path === '/api/inquiries' && method === 'POST') {
    const fbUser = auth.currentUser;
    const inquiry: Inquiry = {
      id: makeShortId('inq'),
      source: body.source === 'soporte' ? 'soporte' : 'territorio',
      firebaseUid: fbUser?.uid || null,
      name: String(body.name || fbUser?.displayName || 'Caminante'),
      email: String(body.email || fbUser?.email || '').toLowerCase(),
      phone: typeof body.phone === 'string' ? body.phone : undefined,
      organization: typeof body.organization === 'string' ? body.organization : undefined,
      topic: String(body.topic || 'Consulta'),
      message: String(body.message || ''),
      resolved: false,
      createdAt: new Date().toISOString(),
      messages: [],
    };
    if (canWriteToCloud()) {
      await saveInquiryToCloud(inquiry);
    }
    return ok({ inquiry }, 201);
  }

  if (path === '/api/inquiries/mine' && method === 'GET') {
    if (!auth.currentUser?.uid) return ok({ inquiry: null });
    const op = await loadOperationalCloudState({ isAdmin: false, uid: auth.currentUser.uid });
    const mine = op.inquiries.find((i) => i.source === 'soporte') || null;
    return ok({ inquiry: mine });
  }

  // 8. Admin Overview & Direct Firestore CRUD
  if (path === '/api/admin/overview' && method === 'GET') {
    const user = await buildMemberFromFirebaseUser();
    if (!user || user.role !== 'admin' || !user.adminRole) {
      return fail('Se requiere una cuenta de administrador autorizada.', 403);
    }
    const [state, op, registry, staffAccounts, staffInvitations, blockedDocuments] =
      await Promise.all([
        loadMergedSiteState(),
        loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
        resolveAdminRegistry(),
        loadStaffAccountsFromCloud(),
        loadStaffInvitationsFromCloud(),
        loadBlockedDocumentsFromCloud(),
      ]);
    const adminAccounts = buildMergedAdminAccounts(registry, staffAccounts);
    const overview: AdminOverviewPayload = {
      users: op.users,
      reservations: op.reservations,
      orders: op.orders,
      inquiries: op.inquiries,
      reviews: state.reviews,
      mediaLibrary: [],
      usersCount: op.users.length,
      siteConfig: state.siteConfig,
      adminEmails: adminAccounts.filter((a) => a.active).map((a) => a.email),
      adminAccounts,
      primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
      currentAdminRole: user.adminRole,
      currentAdminEmail: user.email,
      linkedGuideId: user.linkedGuideId ?? null,
      permissions: getAdminPermissions(user.adminRole),
      hasLocalPassword: false,
      hasOwnPassword: false,
      staffInvitations,
      blockedDocuments,
      newRegistrationsCount: 0,
      analyticsBuckets: [],
      eventWhatsappDispatches: op.eventWhatsappDispatches,
      guestConsents: op.guestConsents,
      deletedRecordIds: op.deletedRecordIds,
    };
    return ok(overview as unknown as Record<string, unknown>);
  }

  if (path === '/api/admin/sync-from-cloud' && method === 'POST') {
    return ok({ ok: true });
  }

  if (
    (path === '/api/admin/upload' ||
      path === '/api/admin/media' ||
      path === '/api/admin/guides/upload-photo') &&
    method === 'POST'
  ) {
    if (!canWriteToCloud()) return fail('Inicia sesión como administrador con Google.', 401);
    const dataBase64 = String(body.dataBase64 || '');
    const filename = String(body.filename || 'imagen.jpg');
    const mimeType = String(body.mimeType || 'image/jpeg');
    let cloudRef: string;
    try {
      cloudRef = await uploadImageToCloudMedia(dataBase64, filename, mimeType);
    } catch {
      return fail('No se pudo subir la imagen a la nube. Verifica tus permisos de administrador.', 400);
    }
    if (!cloudRef) return fail('No se pudo subir la imagen a la nube.', 400);
    const asset: MediaAsset = {
      id: makeShortId('med'),
      name: filename,
      kind: 'image',
      mimeType,
      sizeBytes: Math.round((dataBase64.length * 3) / 4),
      url: cloudRef,
      uploadedAt: new Date().toISOString(),
    };
    return ok({ asset, mediaLibrary: [asset] }, 201);
  }

  if ((path === '/api/admin/site-config' || path === '/api/admin/store-header') && method === 'PUT') {
    const state = await loadMergedSiteState();
    const prevUrls = Array.from(collectReferencedMediaUrls({ siteConfig: state.siteConfig }));
    const nextConfig: SiteConfig = { ...state.siteConfig, ...(body as Partial<SiteConfig>) };
    await saveSiteConfigToCloud(nextConfig);
    const nextRefs = collectReferencedMediaUrls({ ...state, siteConfig: nextConfig });
    void pruneReplacedCloudMedia(prevUrls, nextRefs);
    return ok({ siteConfig: nextConfig });
  }

  // Guides CRUD
  if (path === '/api/admin/guides' && method === 'POST') {
    const state = await loadMergedSiteState();
    const name = String(body.name || '').trim();
    if (!name) return fail('Nombre obligatorio.', 400);
    const normalizedSpecs = normalizeGuideSpecialties(body.specialties, body.specialty);
    const guide: Guide = {
      id: makeShortId('guide'),
      name,
      role: String(body.role || 'Líder de Expedición Comunitario').trim(),
      specialty: normalizedSpecs[0],
      specialties: normalizedSpecs,
      territory: String(body.territory || 'Pasto, Nariño').trim(),
      yearsExperience: Math.max(1, Math.floor(Number(body.yearsExperience) || 3)),
      languages: Array.isArray(body.languages) && body.languages.length > 0
        ? (body.languages as string[])
        : ['Español'],
      certifications: Array.isArray(body.certifications) && body.certifications.length > 0
        ? (body.certifications as string[])
        : ['Liderazgo Comunitario en Expediciones'],
      bio: String(body.bio || '').trim(),
      initials: initialsFromName(name),
      ...(typeof body.photoUrl === 'string' && body.photoUrl.trim()
        ? { photoUrl: body.photoUrl.trim() }
        : {}),
      expeditionSlugs: [],
      privateRates: normalizeGuidePrivateRates(body.privateRates),
      disabledPrivateRoutes: normalizeDisabledPrivateRoutes(body.disabledPrivateRoutes),
      customSpecialtyRates: normalizeGuideCustomSpecialtyRates(body.customSpecialtyRates),
      allowCompanion: Boolean(body.allowCompanion),
    };
    const nextGuides = [...state.guides, guide];
    await syncGuidesToCloud(nextGuides);
    return ok({ guide, guides: nextGuides, linkedGuideId: guide.id }, 201);
  }

  const guideMatch = path.match(/^\/api\/admin\/guides\/([^/]+)$/);
  if (guideMatch && method === 'PUT') {
    const id = decodeURIComponent(guideMatch[1]);
    const state = await loadMergedSiteState();
    const idx = state.guides.findIndex((g) => g.id === id);
    if (idx === -1) return fail('Líder de expedición no encontrado.', 404);
    const current = state.guides[idx];
    const normalizedSpecs =
      body.specialties !== undefined || body.specialty !== undefined
        ? normalizeGuideSpecialties(body.specialties, body.specialty)
        : current.specialties || [current.specialty];
    const updated: Guide = {
      ...current,
      ...(typeof body.name === 'string' && body.name.trim()
        ? { name: body.name.trim(), initials: initialsFromName(body.name.trim()) }
        : {}),
      ...(typeof body.role === 'string' ? { role: body.role.trim() } : {}),
      specialty: normalizedSpecs[0],
      specialties: normalizedSpecs,
      ...(typeof body.territory === 'string' ? { territory: body.territory.trim() } : {}),
      ...(body.yearsExperience !== undefined
        ? { yearsExperience: Math.max(1, Math.floor(Number(body.yearsExperience) || 1)) }
        : {}),
      ...(typeof body.bio === 'string' ? { bio: body.bio.trim() } : {}),
      ...(body.photoUrl !== undefined
        ? { photoUrl: typeof body.photoUrl === 'string' && body.photoUrl.trim() ? body.photoUrl.trim() : undefined }
        : {}),
      ...(body.privateRates !== undefined
        ? { privateRates: normalizeGuidePrivateRates(body.privateRates) }
        : {}),
      ...(body.disabledPrivateRoutes !== undefined
        ? { disabledPrivateRoutes: normalizeDisabledPrivateRoutes(body.disabledPrivateRoutes) }
        : {}),
      ...(body.customSpecialtyRates !== undefined
        ? { customSpecialtyRates: normalizeGuideCustomSpecialtyRates(body.customSpecialtyRates) }
        : {}),
      ...(body.allowCompanion !== undefined ? { allowCompanion: Boolean(body.allowCompanion) } : {}),
    };
    const nextGuides = state.guides.map((g, i) => (i === idx ? updated : g));
    await syncGuidesToCloud(nextGuides);
    if (current.photoUrl && current.photoUrl !== updated.photoUrl) {
      const nextRefs = collectReferencedMediaUrls({ ...state, guides: nextGuides });
      void pruneReplacedCloudMedia([current.photoUrl], nextRefs);
    }
    return ok({ guide: updated, guides: nextGuides, expeditions: state.expeditions });
  }

  if (guideMatch && method === 'DELETE') {
    const id = decodeURIComponent(guideMatch[1]);
    const state = await loadMergedSiteState();
    const removed = state.guides.find((g) => g.id === id);
    const nextGuides = state.guides.filter((g) => g.id !== id);
    await syncGuidesToCloud(nextGuides);
    await recordAdminTombstoneInCloud('guides', id);
    if (removed?.photoUrl) {
      const nextRefs = collectReferencedMediaUrls({ ...state, guides: nextGuides });
      void pruneReplacedCloudMedia([removed.photoUrl], nextRefs);
    }
    return ok({ guides: nextGuides });
  }

  // Expeditions CRUD
  if (path === '/api/admin/expeditions' && method === 'POST') {
    const state = await loadMergedSiteState();
    const exp = {
      ...(body as Partial<Expedition>),
      id: makeShortId('exp'),
      slug: slugify(String(body.title || 'expedicion')),
    } as Expedition;
    const nextExps = [exp, ...state.expeditions];
    await syncExpeditionsToCloud(nextExps);
    return ok({ expedition: exp, expeditions: nextExps }, 201);
  }

  const expMatch = path.match(/^\/api\/admin\/expeditions\/([^/]+)$/);
  if (expMatch && method === 'PUT') {
    const id = decodeURIComponent(expMatch[1]);
    const state = await loadMergedSiteState();
    const idx = state.expeditions.findIndex((e) => e.id === id);
    if (idx === -1) return fail('Expedición no encontrada.', 404);
    const current = state.expeditions[idx];
    const prevUrls = Array.from(collectReferencedMediaUrls({ expeditions: [current] }));
    const updated = { ...current, ...(body as Partial<Expedition>) } as Expedition;
    const nextExps = state.expeditions.map((e, i) => (i === idx ? updated : e));
    await syncExpeditionsToCloud(nextExps);
    const nextRefs = collectReferencedMediaUrls({ ...state, expeditions: nextExps });
    void pruneReplacedCloudMedia(prevUrls, nextRefs);
    return ok({ expedition: updated, expeditions: nextExps });
  }

  if (expMatch && method === 'DELETE') {
    const id = decodeURIComponent(expMatch[1]);
    const state = await loadMergedSiteState();
    const removed = state.expeditions.find((e) => e.id === id);
    const prevUrls = removed ? Array.from(collectReferencedMediaUrls({ expeditions: [removed] })) : [];
    const nextExps = state.expeditions.filter((e) => e.id !== id);
    await syncExpeditionsToCloud(nextExps);
    await recordAdminTombstoneInCloud('expeditions', id);
    if (prevUrls.length > 0) {
      const nextRefs = collectReferencedMediaUrls({ ...state, expeditions: nextExps });
      void pruneReplacedCloudMedia(prevUrls, nextRefs);
    }
    return ok({ expeditions: nextExps });
  }

  // Products CRUD
  if (path === '/api/admin/products' && method === 'POST') {
    const state = await loadMergedSiteState();
    const prod = {
      ...(body as Partial<Product>),
      id: makeShortId('prod'),
      slug: slugify(String(body.name || 'producto')),
    } as Product;
    const nextProds = [prod, ...state.products];
    await syncProductsToCloud(nextProds);
    return ok({ product: prod, products: nextProds }, 201);
  }

  const prodMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (prodMatch && method === 'PUT') {
    const id = decodeURIComponent(prodMatch[1]);
    const state = await loadMergedSiteState();
    const idx = state.products.findIndex((p) => p.id === id);
    if (idx === -1) return fail('Producto no encontrado.', 404);
    const current = state.products[idx];
    const updated = { ...current, ...(body as Partial<Product>) } as Product;
    const nextProds = state.products.map((p, i) => (i === idx ? updated : p));
    await syncProductsToCloud(nextProds);
    if (current.imageUrl && current.imageUrl !== updated.imageUrl) {
      const nextRefs = collectReferencedMediaUrls({ ...state, products: nextProds });
      void pruneReplacedCloudMedia([current.imageUrl], nextRefs);
    }
    return ok({ product: updated, products: nextProds });
  }

  if (prodMatch && method === 'DELETE') {
    const id = decodeURIComponent(prodMatch[1]);
    const state = await loadMergedSiteState();
    const removed = state.products.find((p) => p.id === id);
    const nextProds = state.products.filter((p) => p.id !== id);
    await syncProductsToCloud(nextProds);
    await recordAdminTombstoneInCloud('products', id);
    if (removed?.imageUrl) {
      const nextRefs = collectReferencedMediaUrls({ ...state, products: nextProds });
      void pruneReplacedCloudMedia([removed.imageUrl], nextRefs);
    }
    return ok({ products: nextProds });
  }

  // Posts CRUD
  if (path === '/api/posts' && method === 'POST') {
    const state = await loadMergedSiteState();
    const rawBody = body.body ?? body.bodyText ?? '';
    const bodyLines = Array.isArray(rawBody)
      ? rawBody.map((line) => String(line || '')).filter(Boolean)
      : String(rawBody)
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
    const excerptSource = bodyLines.join(' ');
    const post: CommunityPost = {
      id: makeShortId('post'),
      slug: slugify(String(body.title || 'publicacion')),
      title: String(body.title || 'Publicación'),
      category: (body.category as CommunityPost['category']) || 'Anuncio',
      author: String(body.authorName || body.author || auth.currentUser?.displayName || 'Equipo Nariño Tribu'),
      dateLabel: formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10)),
      readTime: '2 min',
      excerpt: excerptSource.slice(0, 140),
      body: bodyLines,
      comments: [],
      ...(typeof body.imageUrl === 'string' && body.imageUrl ? { imageUrl: body.imageUrl } : {}),
      ...(typeof body.videoUrl === 'string' && body.videoUrl ? { videoUrl: body.videoUrl } : {}),
      ...(typeof body.audioUrl === 'string' && body.audioUrl ? { audioUrl: body.audioUrl } : {}),
      ...(typeof body.audioTitle === 'string' && body.audioTitle ? { audioTitle: body.audioTitle } : {}),
    };
    const nextPosts = [post, ...state.posts];
    await syncPostsToCloud(nextPosts);
    return ok({ post, posts: nextPosts }, 201);
  }

  const postMatch = path.match(/^\/api\/admin\/posts\/([^/]+)$/);
  if (postMatch && method === 'PUT') {
    const id = decodeURIComponent(postMatch[1]);
    const state = await loadMergedSiteState();
    const idx = state.posts.findIndex((p) => p.id === id);
    if (idx === -1) return fail('Publicación no encontrada.', 404);
    const incoming = { ...(body as Partial<CommunityPost> & { bodyText?: string }) };
    const nextBody =
      Array.isArray(incoming.body)
        ? incoming.body
        : typeof incoming.bodyText === 'string'
        ? incoming.bodyText.split('\n').map((l) => l.trim()).filter(Boolean)
        : state.posts[idx].body;
    delete incoming.bodyText;
    const currentPost = state.posts[idx];
    const prevUrls = Array.from(collectReferencedMediaUrls({ posts: [currentPost] }));
    const updated: CommunityPost = {
      ...currentPost,
      ...incoming,
      body: nextBody,
      excerpt: incoming.excerpt || nextBody.join(' ').slice(0, 140),
    };
    const nextPosts = state.posts.map((p, i) => (i === idx ? updated : p));
    await syncPostsToCloud(nextPosts);
    const nextRefs = collectReferencedMediaUrls({ ...state, posts: nextPosts });
    void pruneReplacedCloudMedia(prevUrls, nextRefs);
    return ok({ post: updated, posts: nextPosts });
  }

  if (postMatch && method === 'DELETE') {
    const id = decodeURIComponent(postMatch[1]);
    const state = await loadMergedSiteState();
    const removed = state.posts.find((p) => p.id === id);
    const prevUrls = removed ? Array.from(collectReferencedMediaUrls({ posts: [removed] })) : [];
    const nextPosts = state.posts.filter((p) => p.id !== id);
    await syncPostsToCloud(nextPosts);
    await recordAdminTombstoneInCloud('posts', id);
    if (prevUrls.length > 0) {
      const nextRefs = collectReferencedMediaUrls({ ...state, posts: nextPosts });
      void pruneReplacedCloudMedia(prevUrls, nextRefs);
    }
    return ok({ posts: nextPosts });
  }

  // Reviews CRUD (1 review per registered account; editable only if rating <= 4)
  if (path === '/api/reviews' && method === 'POST') {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      return fail('Inicia sesión con tu cuenta registrada para dejar tu reseña.', 401);
    }
    const state = await loadMergedSiteState();
    const existing = state.reviews.find((r) => r.authorUserId && r.authorUserId === uid);
    if (existing) {
      return fail(
        existing.rating <= 4
          ? 'Tu cuenta ya tiene una reseña registrada. Puedes modificarla desde el botón «Modificar reseña».'
          : 'Tu cuenta ya publicó una reseña. Solo se permite una reseña por cuenta registrada.',
        409
      );
    }
    const review: UserReview = {
      id: makeShortId('rev'),
      authorName: String(body.authorName || auth.currentUser?.displayName || 'Caminante'),
      originCity: String(body.originCity || 'Pasto, Nariño'),
      expeditionName: String(body.expeditionName || 'Expedición Nariño Tribu'),
      rating: Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5))),
      comment: String(body.comment || ''),
      dateLabel: formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10)),
      featured: false,
      authorUserId: uid,
    };
    const nextReviews = [review, ...state.reviews];
    await syncReviewsToCloud(nextReviews);
    return ok({ review, reviews: nextReviews }, 201);
  }

  const ownReviewMatch = path.match(/^\/api\/reviews\/([^/]+)$/);
  if (ownReviewMatch && (method === 'PATCH' || method === 'PUT')) {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      return fail('Inicia sesión con tu cuenta registrada para modificar tu reseña.', 401);
    }
    const id = decodeURIComponent(ownReviewMatch[1]);
    const state = await loadMergedSiteState();
    const existing = state.reviews.find((r) => r.id === id);
    if (!existing) return fail('Reseña no encontrada.', 404);
    if (!existing.authorUserId || existing.authorUserId !== uid) {
      return fail('Solo puedes modificar tu propia reseña.', 403);
    }
    if (existing.rating > 4) {
      return fail(
        'Solo puedes modificar tu reseña si su calificación actual es de 4 estrellas o menos.',
        403
      );
    }
    const updated: UserReview = {
      ...existing,
      originCity: String(body.originCity ?? existing.originCity),
      expeditionName: String(body.expeditionName ?? existing.expeditionName),
      rating: Math.max(1, Math.min(5, Math.round(Number(body.rating ?? existing.rating) || 5))),
      comment: String(body.comment ?? existing.comment),
      dateLabel: formatDateISOToSpanishLabel(new Date().toISOString().slice(0, 10)),
      featured: false,
    };
    const nextReviews = state.reviews.map((r) => (r.id === id ? updated : r));
    await syncReviewsToCloud(nextReviews);
    return ok({ review: updated, reviews: nextReviews });
  }

  const reviewMatch = path.match(/^\/api\/admin\/reviews\/([^/]+)$/);
  if (reviewMatch && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(reviewMatch[1]);
    const state = await loadMergedSiteState();
    const nextReviews = state.reviews.map((r) =>
      r.id === id ? { ...r, featured: Boolean(body.featured) } : r
    );
    await syncReviewsToCloud(nextReviews);
    return ok({ reviews: nextReviews });
  }

  if (reviewMatch && method === 'DELETE') {
    const id = decodeURIComponent(reviewMatch[1]);
    const state = await loadMergedSiteState();
    const nextReviews = state.reviews.filter((r) => r.id !== id);
    await syncReviewsToCloud(nextReviews);
    await recordAdminTombstoneInCloud('reviews', id);
    return ok({ reviews: nextReviews });
  }

  // Staff accounts via Firestore admins_registry + staff_accounts (preserves exact roles)
  if ((path === '/api/admin/admins' || path === '/api/admin/staff-accounts') && method === 'POST') {
    const [registry, existingStaff] = await Promise.all([
      resolveAdminRegistry(),
      loadStaffAccountsFromCloud(),
    ]);
    const accounts = buildMergedAdminAccounts(registry, existingStaff);
    const email = String(body.email || '').trim().toLowerCase();
    const role = (body.role as AdminRole) || 'sub_principal';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail('Ingresa un correo válido.', 400);
    }
    const newAccount: AdminAccount = {
      email,
      fullName: String(body.fullName || email.split('@')[0]),
      role,
      linkedGuideId: (body.linkedGuideId as string | null) ?? null,
      active: body.active !== false,
      addedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const nextAccounts: AdminAccount[] = [
      ...accounts.filter((a) => a.email !== email),
      newAccount,
    ];
    await Promise.all([
      syncAdminsRegistryToCloud(nextAccounts, { mode: 'merge' }),
      saveStaffAccountToCloud(newAccount).catch(() => {}),
    ]);
    return ok(
      {
        adminEmails: nextAccounts.filter((a) => a.active).map((a) => a.email),
        adminAccounts: nextAccounts,
      },
      201
    );
  }

  const adminEmailMatch = path.match(/^\/api\/admin\/admins\/([^/]+)$/);
  if (adminEmailMatch && method === 'PATCH') {
    const email = decodeURIComponent(adminEmailMatch[1]).trim().toLowerCase();
    const [registry, existingStaff] = await Promise.all([
      resolveAdminRegistry(),
      loadStaffAccountsFromCloud(),
    ]);
    const accounts = buildMergedAdminAccounts(registry, existingStaff);
    const prevAccount = accounts.find((a) => a.email === email);
    let updatedAccount: AdminAccount | undefined;
    const nextAccounts = accounts.map((a) => {
      if (a.email !== email) return a;
      updatedAccount = {
        ...a,
        ...(typeof body.fullName === 'string' ? { fullName: body.fullName } : {}),
        ...(typeof body.role === 'string' ? { role: body.role as AdminRole } : {}),
        ...(body.active !== undefined ? { active: Boolean(body.active) } : {}),
        ...(body.linkedGuideId !== undefined
          ? { linkedGuideId: (body.linkedGuideId as string | null) ?? null }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      return updatedAccount;
    });
    const isExplicitRemovalOrDemotion =
      body.active === false ||
      (typeof body.role === 'string' &&
        prevAccount?.role === 'principal' &&
        body.role !== 'principal');
    await Promise.all([
      syncAdminsRegistryToCloud(nextAccounts, {
        mode: isExplicitRemovalOrDemotion ? 'replace' : 'merge',
      }),
      updatedAccount ? saveStaffAccountToCloud(updatedAccount).catch(() => {}) : Promise.resolve(),
    ]);
    return ok({
      adminEmails: nextAccounts.filter((a) => a.active).map((a) => a.email),
      adminAccounts: nextAccounts,
    });
  }

  if (adminEmailMatch && method === 'DELETE') {
    const email = decodeURIComponent(adminEmailMatch[1]).trim().toLowerCase();
    if (email === PRIMARY_ADMIN_EMAIL.trim().toLowerCase()) {
      return fail('No se puede eliminar la cuenta fundadora principal.', 400);
    }
    const [registry, existingStaff] = await Promise.all([
      resolveAdminRegistry(),
      loadStaffAccountsFromCloud(),
    ]);
    const nextAccounts = buildMergedAdminAccounts(registry, existingStaff).filter(
      (a) => a.email !== email
    );
    await Promise.all([
      syncAdminsRegistryToCloud(nextAccounts, { mode: 'replace' }),
      deleteStaffAccountFromCloud(email),
    ]);
    return ok({
      adminEmails: nextAccounts.filter((a) => a.active).map((a) => a.email),
      adminAccounts: nextAccounts,
    });
  }

  // Reservation status update & delete in Firestore
  const adminResMatch = path.match(/^\/api\/admin\/reservations\/([^/]+)$/);
  if (adminResMatch && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(adminResMatch[1]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.reservations.find((r) => r.id === id);
    if (!target) return fail('Reserva no encontrada.', 404);
    const updated: Reservation = { ...target, ...(body as Partial<Reservation>) };
    await saveReservationToCloud(updated);
    const nextList = op.reservations.map((r) => (r.id === id ? updated : r));
    const state = await loadMergedSiteState();
    return ok({ reservation: updated, reservations: nextList, expeditions: state.expeditions });
  }

  if (adminResMatch && method === 'DELETE') {
    const id = decodeURIComponent(adminResMatch[1]);
    const docId = sanitizeDocId(id, 'res');
    await deleteDoc(doc(db, 'reservations', docId));
    await recordAdminTombstoneInCloud('reservations', id);
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    return ok({
      deletedId: id,
      reservations: op.reservations.filter((r) => r.id !== id),
      expeditions: state.expeditions,
    });
  }

  // Order status update & delete in Firestore
  const adminOrderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
  if (adminOrderMatch && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(adminOrderMatch[1]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.orders.find((o) => o.id === id);
    if (!target) return fail('Pedido no encontrado.', 404);
    const updated: Order = { ...target, ...(body as Partial<Order>) };
    await saveOrderToCloud(updated);
    const nextList = op.orders.map((o) => (o.id === id ? updated : o));
    const state = await loadMergedSiteState();
    return ok({ order: updated, orders: nextList, products: state.products });
  }

  if (adminOrderMatch && method === 'DELETE') {
    const id = decodeURIComponent(adminOrderMatch[1]);
    const docId = sanitizeDocId(id, 'ord');
    await deleteDoc(doc(db, 'orders', docId));
    await recordAdminTombstoneInCloud('orders', id);
    const [op, state] = await Promise.all([
      loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid }),
      loadMergedSiteState(),
    ]);
    return ok({
      deletedId: id,
      orders: op.orders.filter((o) => o.id !== id),
      products: state.products,
    });
  }

  // Inquiry update & delete in Firestore
  const adminInqMatch = path.match(/^\/api\/admin\/inquiries\/([^/]+)$/);
  if (adminInqMatch && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(adminInqMatch[1]);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    const target = op.inquiries.find((i) => i.id === id);
    if (!target) return fail('Consulta no encontrada.', 404);
    const updated: Inquiry = { ...target, ...(body as Partial<Inquiry>) };
    await saveInquiryToCloud(updated);
    const nextList = op.inquiries.map((i) => (i.id === id ? updated : i));
    return ok({ inquiry: updated, inquiries: nextList });
  }

  if (adminInqMatch && method === 'DELETE') {
    const id = decodeURIComponent(adminInqMatch[1]);
    const docId = sanitizeDocId(id, 'inq');
    await deleteDoc(doc(db, 'inquiries', docId));
    await recordAdminTombstoneInCloud('inquiries', id);
    const op = await loadOperationalCloudState({ isAdmin: true, uid: auth.currentUser?.uid });
    return ok({ deletedId: id, inquiries: op.inquiries.filter((i) => i.id !== id) });
  }

  if ((path === '/api/admin/users/mark-seen' || path === '/api/admin/mark-users-seen') && method === 'POST') {
    const nowIso = new Date().toISOString();
    try {
      window.localStorage.setItem('narino_tribu_last_seen_users_at', nowIso);
    } catch {
      // ignore storage errors
    }
    return ok({ ok: true, lastSeenNewUsersAt: nowIso, newRegistrationsCount: 0 });
  }

  if (path === '/api/analytics/track' && method === 'POST') {
    return ok({ ok: true });
  }

  // Handle all remaining Cloudflare/Firestore endpoints (invitations, blocked docs, QR check-in, payments, comments, support threads, WhatsApp campaigns, etc.)
  const extraResult = await handleStaticCloudExtraRequest(path, method, body, params, {
    ok,
    fail,
    makeShortId,
    loadMergedSiteState,
    buildMemberFromFirebaseUser,
  });
  if (extraResult) return extraResult;

  return fail('La acción solicitada no está disponible o no fue encontrada.', 404);
}
