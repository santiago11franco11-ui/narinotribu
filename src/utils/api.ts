import type {
  AdminAccount,
  AdminOverviewPayload,
  AdminRole,
  AnalyticsDailyBucket,
  BlockedDocumentEntry,
  BookingForType,
  CommunityPost,
  DonationPaymentStatus,
  EventWhatsappDispatch,
  Expedition,
  GuestConsentProfile,
  Guide,
  Inquiry,
  InquiryAttachment,
  MediaAsset,
  MemberUser,
  Order,
  OrderStatus,
  PaymentChannel,
  PaymentVerificationStatus,
  PostComment,
  PrivateGuideRouteType,
  Product,
  QrCheckInResponse,
  ReceiptValidationSummary,
  Reservation,
  ReservationEmailRecord,
  ReservationStatus,
  SecurityEmailNotification,
  SiteConfig,
  StaffInvitation,
  StaffInvitationRole,
  TravelerInfo,
  TravelerLookupProfile,
  UserReview,
} from '../types/tribu';
import type { DeletedRecordIds, SectionTimestamps } from './cloudSyncHelpers';
import {
  handleStaticCloudRequest,
  isStaticCloudMode,
  markStaticCloudMode,
} from './cloudFallback';

export interface BootstrapPayload {
  user: MemberUser | null;
  expeditions: Expedition[];
  products: Product[];
  guides: Guide[];
  posts: CommunityPost[];
  reviews: UserReview[];
  siteConfig: SiteConfig;
  userReservations: Reservation[];
  userOrders: Order[];
  adminNeedsSetup: boolean;
  contentUpdatedAt?: SectionTimestamps;
}

export class ApiError extends Error {
  errors?: Record<string, string>;
  status: number;

  constructor(message: string, status: number, errors?: Record<string, string>) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token && token.trim() ? token.trim() : null;
}

export function clearSessionToken(): void {
  memorySessionToken = null;
}

export function hasSessionToken(): boolean {
  return Boolean(memorySessionToken);
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

const TRANSIENT_RETRY_DELAYS_MS = [1200, 2500];

export function shouldRetryApiResponse(status: number, parsedJson: boolean): boolean {
  if (status === 429) return false;
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  if (status >= 200 && status < 300 && !parsedJson) return true;
  return false;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  if (isStaticCloudMode()) {
    const cloudRes = await handleStaticCloudRequest(url, options);
    if (cloudRes.status >= 400) {
      throw new ApiError(
        String(cloudRes.data.message || 'No se pudo completar la acción en la nube.'),
        cloudRes.status,
        cloudRes.data.errors as Record<string, string> | undefined
      );
    }
    return cloudRes.data as T;
  }

  const { headers: customHeaders, ...restOptions } = options || {};
  const mergedHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (memorySessionToken) {
    mergedHeaders.Authorization = `Bearer ${memorySessionToken}`;
  }
  if (customHeaders && typeof customHeaders === 'object' && !Array.isArray(customHeaders)) {
    Object.assign(mergedHeaders, customHeaders as Record<string, string>);
  }

  for (let attempt = 0; attempt <= TRANSIENT_RETRY_DELAYS_MS.length; attempt++) {
    const canRetry = attempt < TRANSIENT_RETRY_DELAYS_MS.length;
    let res: Response;
    try {
      res = await fetch(url, {
        credentials: 'include',
        ...restOptions,
        headers: mergedHeaders,
      });
    } catch {
      if (canRetry) {
        await sleep(TRANSIENT_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw new ApiError(
        'No se pudo conectar con el servidor. Verifica tu conexión e inténtalo de nuevo.',
        0
      );
    }

    const rawText = await res.text().catch(() => '');
    let data: Record<string, unknown> = {};
    let parsedJson = true;
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        } else {
          parsedJson = false;
        }
      } catch {
        parsedJson = false;
        data = {};
      }
    } else if (!res.ok) {
      parsedJson = false;
    }

    // Detect static-only hosting (no Worker or API backend handling /api/*)
    const isHtmlSpaFallback = !parsedJson && /^\s*</.test(rawText);
    const isMissingBootstrap = res.status === 404 && url.startsWith('/api/bootstrap');
    if (res.status === 405 || isHtmlSpaFallback || isMissingBootstrap) {
      markStaticCloudMode();
      const cloudRes = await handleStaticCloudRequest(url, options);
      if (cloudRes.status >= 400) {
        throw new ApiError(
          String(cloudRes.data.message || 'No se pudo completar la acción en la nube.'),
          cloudRes.status,
          cloudRes.data.errors as Record<string, string> | undefined
        );
      }
      return cloudRes.data as T;
    }

    if (canRetry && shouldRetryApiResponse(res.status, parsedJson)) {
      await sleep(TRANSIENT_RETRY_DELAYS_MS[attempt]);
      continue;
    }

    if (!res.ok) {
      const serverMsg =
        typeof data.message === 'string' && data.message.trim() ? data.message.trim() : '';
      const fallbackMsg =
        res.status === 429
          ? 'Demasiadas solicitudes en este momento. Espera unos segundos e inténtalo de nuevo.'
          : res.status === 401 || res.status === 403
          ? 'Tu sesión no tiene permisos válidos. Vuelve a iniciar sesión.'
          : res.status === 502 || res.status === 503 || res.status === 504
          ? 'El servidor se está reiniciando. Espera un momento e intenta de nuevo.'
          : `Error del servidor (código ${res.status}). Inténtalo de nuevo.`;
      throw new ApiError(
        serverMsg || fallbackMsg,
        res.status,
        data.errors as Record<string, string> | undefined
      );
    }

    if (!parsedJson) {
      throw new ApiError(
        'El servidor se está iniciando en este momento. Espera unos segundos e intenta de nuevo.',
        res.status || 502
      );
    }

    if (typeof data.sessionToken === 'string' && data.sessionToken.trim()) {
      setSessionToken(data.sessionToken);
    }

    return data as T;
  }

  throw new ApiError(
    'El servidor tardó demasiado en responder. Intenta de nuevo en unos segundos.',
    503
  );
}

export const tribuApi = {
  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),

  loginWithGoogle: (idToken: string, cloudProfile?: Partial<MemberUser> | null) =>
    request<{
      user: MemberUser;
      sessionToken?: string;
      userReservations: Reservation[];
      userOrders: Order[];
      isNewRegistration?: boolean;
      welcomeFirstTripDiscountPercent?: number;
      adminOverview?: AdminOverviewPayload;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken, ...(cloudProfile ? { cloudProfile } : {}) }),
    }),

  hydrateProfileFromCloud: (idToken: string, profile: Partial<MemberUser>) =>
    request<{ user: MemberUser }>('/api/auth/hydrate-profile-from-cloud', {
      method: 'POST',
      body: JSON.stringify({ idToken, profile }),
    }),

  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    city: string;
  }) =>
    request<{
      user: MemberUser;
      sessionToken?: string;
      userReservations: Reservation[];
      userOrders: Order[];
      isNewRegistration?: boolean;
      welcomeFirstTripDiscountPercent?: number;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{
      user: MemberUser;
      sessionToken?: string;
      userReservations: Reservation[];
      userOrders: Order[];
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: async () => {
    try {
      return await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      clearSessionToken();
    }
  },

  completeProfile: (payload: {
    fullName: string;
    documentType: string;
    documentId: string;
    documentIssuePlace: string;
    birthDate: string;
    age?: number;
    gender: string;
    city: string;
    phone: string;
    eps: string;
    bloodType: string;
    medicalConditions?: string;
    emergencyContactName: string;
    emergencyPhone: string;
    nationality?: string;
    consentSignatureDataUrl: string;
    consentAccepted: boolean;
  }) =>
    request<{ user: MemberUser }>('/api/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupTravelerByDocument: (
    documentId: string,
    opts?: {
      expeditionId?: string;
      departureId?: string;
      departureDateISO?: string;
      mode?: 'booking' | 'claim';
    }
  ) => {
    const params = new URLSearchParams({ documentId });
    if (opts?.expeditionId) params.set('expeditionId', opts.expeditionId);
    if (opts?.departureId) params.set('departureId', opts.departureId);
    if (opts?.departureDateISO) params.set('departureDateISO', opts.departureDateISO);
    if (opts?.mode) params.set('mode', opts.mode);
    return request<{
      found: boolean;
      profile: TravelerLookupProfile | null;
      alreadyRegisteredInEvent?: boolean;
      existingReservationCode?: string;
      ownedByOtherAccount?: boolean;
    }>(`/api/travelers/lookup?${params.toString()}`);
  },

  createReservation: (payload: {
    expeditionId: string;
    departureId?: string;
    bookingFor: BookingForType;
    emergencyPhone: string;
    spots: number;
    travelers: TravelerInfo[];
    paymentReceiptUrl?: string;
    paymentReceiptCloudUrl?: string;
    paymentReceiptKind?: 'image' | 'video';
    paymentReceiptName?: string;
    paymentChannel?: PaymentChannel;
    receiptReference?: string;
    receiptHash?: string;
  }) =>
    request<{
      reservation: Reservation;
      expedition: Expedition;
      emailNotification?: ReservationEmailRecord;
    }>('/api/reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadReservationReceipt: (payload: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ asset: MediaAsset }>('/api/reservations/upload-receipt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  validateReservationReceipt: (payload: {
    filename?: string;
    mimeType: string;
    dataBase64: string;
    verifyMimeType?: string;
    verifyDataBase64?: string;
    totalCOP: number;
    selectedChannel: PaymentChannel;
    saveOnValid?: boolean;
  }) =>
    request<{ ok: boolean; validation: ReceiptValidationSummary; asset?: MediaAsset }>(
      '/api/reservations/validate-receipt',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  validateDonationReceipt: (payload: {
    filename?: string;
    mimeType: string;
    dataBase64: string;
    verifyMimeType?: string;
    verifyDataBase64?: string;
    selectedChannel?: PaymentChannel;
    saveOnValid?: boolean;
  }) =>
    request<{ ok: boolean; validation: ReceiptValidationSummary; asset?: MediaAsset }>(
      '/api/donations/validate-receipt',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  attachReservationReceipt: (
    id: string,
    payload: {
      paymentReceiptUrl: string;
      paymentReceiptCloudUrl?: string;
      paymentReceiptKind: 'image' | 'video';
      paymentReceiptName?: string;
    }
  ) =>
    request<{ reservation: Reservation }>(
      `/api/reservations/${encodeURIComponent(id)}/receipt`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  submitAdditionalReservationPayment: (
    id: string,
    payload: {
      paymentReceiptUrl: string;
      paymentReceiptCloudUrl?: string;
      paymentReceiptKind: 'image' | 'video';
      paymentReceiptName?: string;
      paymentChannel: PaymentChannel;
    }
  ) =>
    request<{
      reservation: Reservation;
      paymentEntry: import('../types/tribu').ReservationPaymentEntry;
      summary: import('./paymentLedger').ReservationPaymentSummary;
    }>(
      `/api/reservations/${encodeURIComponent(id)}/additional-payment`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  createPrivateGuideBooking: (payload: {
    guideId: string;
    routeType: PrivateGuideRouteType;
    days: number;
    groupSize: number;
    startDateISO: string;
    destinationNote?: string;
    fullName: string;
    email: string;
    documentId: string;
    phone: string;
    viaticosAccepted: boolean;
    selectedSpecialtyAddonIds?: string[];
    companionGuideIds?: string[];
    paymentReceiptUrl?: string;
    paymentReceiptCloudUrl?: string;
    paymentReceiptKind?: 'image' | 'video';
    paymentReceiptName?: string;
    paymentChannel?: PaymentChannel;
    receiptReference?: string;
    receiptHash?: string;
  }) =>
    request<{ reservation: Reservation; emailNotification?: ReservationEmailRecord }>(
      '/api/guide-bookings',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  cancelReservation: (id: string, reason?: string) =>
    request<{ reservation: Reservation; expedition: Expedition | null }>(
      `/api/reservations/${encodeURIComponent(id)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  changeReservationEvent: (
    id: string,
    payload: {
      targetExpeditionId: string;
      targetDepartureId: string;
      acknowledgeNoRefund?: boolean;
      reason?: string;
    }
  ) =>
    request<{
      reservation: Reservation;
      expeditions: Expedition[];
      changePricing: {
        previousTotalCOP: number;
        newTotalCOP: number;
        differenceCOP: number;
        differenceType: 'upgrade' | 'downgrade' | 'equal';
        balanceDueCOP: number;
        forfeitedDifferenceCOP: number;
        noRefundWarning: boolean;
      };
    }>(`/api/reservations/${encodeURIComponent(id)}/change-event`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupReservation: (code: string) =>
    request<{ reservation: Reservation }>(`/api/reservations/lookup?code=${encodeURIComponent(code)}`),

  createOrder: (payload: {
    customerName: string;
    email: string;
    phone: string;
    city: string;
    address: string;
    paymentMethod: 'Transferencia bancaria';
    paymentChannel?: PaymentChannel;
    paymentReceiptUrl?: string;
    paymentReceiptCloudUrl?: string;
    paymentReceiptKind?: 'image' | 'video';
    paymentReceiptName?: string;
    receiptReference?: string;
    receiptHash?: string;
    items: { productId: string; variant: string; quantity: number }[];
  }) =>
    request<{ order: Order; products: Product[] }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createPost: (payload: {
    title: string;
    category: CommunityPost['category'];
    body: string;
    authorName?: string;
    imageUrl?: string;
    videoUrl?: string;
    audioUrl?: string;
    audioTitle?: string;
  }) =>
    request<{ post: CommunityPost }>('/api/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadCommunityMedia: (payload: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ asset: MediaAsset }>('/api/community/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addComment: (postId: string, payload: { authorName: string; content: string }) =>
    request<{ comment: PostComment; post: CommunityPost }>(
      `/api/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  createReview: (payload: {
    authorName: string;
    originCity: string;
    expeditionName: string;
    rating: number;
    comment: string;
  }) =>
    request<{ review: UserReview }>('/api/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReview: (
    id: string,
    payload: {
      originCity: string;
      expeditionName: string;
      rating: number;
      comment: string;
    }
  ) =>
    request<{ review: UserReview }>(`/api/reviews/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  sendInquiry: (payload: {
    source: 'territorio' | 'soporte';
    name: string;
    email: string;
    phone?: string;
    organization?: string;
    topic: string;
    message: string;
    donationAmount?: number;
    donationCurrency?: 'COP' | 'USD';
    urgent?: boolean;
    attachmentUrl?: string;
    attachmentKind?: 'image' | 'video' | 'audio';
    attachmentName?: string;
    attachments?: InquiryAttachment[];
    receiptReferences?: string[];
  }) =>
    request<{ inquiry: Inquiry; threadToken?: string; requiresLoginForHistory?: boolean }>(
      '/api/inquiries',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  uploadSupportMedia: (payload: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ asset: MediaAsset }>('/api/support/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMySupportThread: () =>
    request<{ inquiry: Inquiry | null; threadToken: string | null }>('/api/inquiries/mine'),

  getSupportThread: (inquiryId: string, threadToken: string) =>
    request<{ inquiry: Inquiry }>(
      `/api/inquiries/${encodeURIComponent(inquiryId)}/thread`,
      {
        headers: { 'X-Support-Token': threadToken },
      }
    ),

  sendSupportMessage: (
    inquiryId: string,
    threadToken: string,
    payload: {
      text: string;
      attachmentUrl?: string;
      attachmentKind?: 'image' | 'video' | 'audio';
      attachmentName?: string;
      urgent?: boolean;
    }
  ) =>
    request<{ inquiry: Inquiry }>(`/api/inquiries/${encodeURIComponent(inquiryId)}/messages`, {
      method: 'POST',
      headers: { 'X-Support-Token': threadToken },
      body: JSON.stringify(payload),
    }),

  // Admin APIs
  adminStatus: () =>
    request<{
      isAdmin: boolean;
      adminRole: AdminRole | null;
      needsSetup: boolean;
      usesEnvPasscode: boolean;
      hasLocalPassword: boolean;
    }>('/api/admin/status'),

  adminClaim: (payload: { password: string; confirmPassword: string }) =>
    request<{ user: MemberUser; sessionToken?: string; adminOverview?: AdminOverviewPayload }>(
      '/api/admin/claim',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  adminLogin: (password: string, email?: string) =>
    request<{ user: MemberUser; sessionToken?: string; adminOverview?: AdminOverviewPayload }>(
      '/api/admin/login',
      {
        method: 'POST',
        body: JSON.stringify({ password, ...(email?.trim() ? { email: email.trim() } : {}) }),
      }
    ),

  adminOverview: () => request<AdminOverviewPayload>('/api/admin/overview'),

  adminAnalytics: () =>
    request<{
      analyticsBuckets: AnalyticsDailyBucket[];
      reservations: Reservation[];
      orders: Order[];
      expeditions: Expedition[];
      posts: CommunityPost[];
    }>('/api/admin/analytics'),

  adminRequestPasswordCode: () =>
    request<{
      ok: boolean;
      toEmail: string;
      deliveryMode: 'email' | 'preview';
      expiresInMinutes: number;
      notification: SecurityEmailNotification;
      securityNotifications: SecurityEmailNotification[];
    }>('/api/admin/password/request-code', {
      method: 'POST',
    }),

  adminConfirmPasswordChange: (payload: {
    password: string;
    confirmPassword: string;
    verificationCode: string;
  }) =>
    request<{
      ok: boolean;
      hasOwnPassword: boolean;
      hasLocalPassword: boolean;
      notification: SecurityEmailNotification;
      securityNotifications: SecurityEmailNotification[];
    }>('/api/admin/password/confirm', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getMyStaffInvitations: () =>
    request<{
      invitations: StaffInvitation[];
      isAlreadyStaff: boolean;
      adminRole: AdminRole | null;
    }>('/api/staff-invitations/mine'),

  respondStaffInvitation: (id: string, decision: 'accept' | 'reject') =>
    request<{
      invitation: StaffInvitation;
      invitations: StaffInvitation[];
      user?: MemberUser;
      sessionToken?: string;
      adminOverview?: AdminOverviewPayload;
    }>(`/api/staff-invitations/${encodeURIComponent(id)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  adminSendStaffInvitation: (payload: {
    email: string;
    fullName?: string;
    role: StaffInvitationRole;
    linkedGuideId?: string | null;
    message?: string;
  }) =>
    request<{
      invitation: StaffInvitation;
      staffInvitations: StaffInvitation[];
    }>('/api/admin/staff-invitations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminCancelStaffInvitation: (id: string) =>
    request<{
      staffInvitations: StaffInvitation[];
    }>(`/api/admin/staff-invitations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminBlockDocument: (payload: {
    documentId: string;
    fullName?: string;
    email?: string;
    reason?: string;
  }) =>
    request<{
      blockedDocument: BlockedDocumentEntry;
      blockedDocuments: BlockedDocumentEntry[];
    }>('/api/admin/blocked-documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUnblockDocument: (normalizedDocId: string) =>
    request<{
      blockedDocuments: BlockedDocumentEntry[];
    }>(`/api/admin/blocked-documents/${encodeURIComponent(normalizedDocId)}`, {
      method: 'DELETE',
    }),

  adminMarkUsersSeen: () =>
    request<{
      lastSeenNewUsersAt: string;
      newRegistrationsCount: number;
    }>('/api/admin/users/mark-seen', {
      method: 'POST',
    }),

  adminDeleteConsentVersion: (userId: string, versionId: string) =>
    request<{
      user: MemberUser;
      users: MemberUser[];
      deletedVersionId: string;
      deletedVersionNumber: number;
    }>(
      `/api/admin/users/${encodeURIComponent(userId)}/consent-versions/${encodeURIComponent(versionId)}`,
      {
        method: 'DELETE',
      }
    ),

  adminAddStaffAccount: (payload: {
    email: string;
    fullName?: string;
    role: AdminRole;
    active?: boolean;
    linkedGuideId?: string | null;
    initialPassword?: string;
  }) =>
    request<{
      adminEmails: string[];
      adminAccounts: AdminAccount[];
    }>('/api/admin/admins', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateStaffAccount: (
    email: string,
    payload: {
      fullName?: string;
      role?: AdminRole;
      active?: boolean;
      linkedGuideId?: string | null;
      initialPassword?: string;
    }
  ) =>
    request<{ adminEmails: string[]; adminAccounts: AdminAccount[] }>(
      `/api/admin/admins/${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  adminRemoveAdminEmail: (email: string) =>
    request<{ adminEmails: string[]; adminAccounts: AdminAccount[] }>(
      `/api/admin/admins/${encodeURIComponent(email)}`,
      {
        method: 'DELETE',
      }
    ),

  adminCreateExpedition: (payload: Partial<Expedition>) =>
    request<{ expedition: Expedition; expeditions: Expedition[] }>('/api/admin/expeditions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateExpedition: (id: string, payload: Partial<Expedition>) =>
    request<{ expedition: Expedition; expeditions: Expedition[] }>(
      `/api/admin/expeditions/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  adminDeleteExpedition: (id: string) =>
    request<{ expeditions: Expedition[] }>(`/api/admin/expeditions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminCreateGuide: (payload: Partial<Guide>) =>
    request<{ guide: Guide; guides: Guide[]; linkedGuideId?: string | null }>('/api/admin/guides', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateGuide: (id: string, payload: Partial<Guide>) =>
    request<{ guide: Guide; guides: Guide[]; expeditions: Expedition[] }>(
      `/api/admin/guides/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  adminDeleteGuide: (id: string) =>
    request<{ guides: Guide[] }>(`/api/admin/guides/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminCreateProduct: (
    payload: Omit<Partial<Product>, 'variants'> & { variants?: string | string[] }
  ) =>
    request<{ product: Product; products: Product[] }>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateProduct: (
    id: string,
    payload: Omit<Partial<Product>, 'variants'> & { variants?: string | string[] }
  ) =>
    request<{ product: Product; products: Product[] }>(
      `/api/admin/products/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  adminDeleteProduct: (id: string) =>
    request<{ products: Product[] }>(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminUpdatePost: (id: string, payload: Partial<CommunityPost> & { bodyText?: string }) =>
    request<{ post: CommunityPost; posts: CommunityPost[] }>(
      `/api/admin/posts/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  adminDeletePost: (id: string) =>
    request<{ posts: CommunityPost[] }>(`/api/admin/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminDeleteComment: (postId: string, commentId: string) =>
    request<{ post: CommunityPost; posts: CommunityPost[] }>(
      `/api/admin/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' }
    ),

  adminCheckInReservation: async (payload: {
    rawCode: string;
    expeditionId?: string;
  }): Promise<QrCheckInResponse> => {
    const invokeCloudCheckIn = async (): Promise<QrCheckInResponse> => {
      const cloudRes = await handleStaticCloudRequest('/api/admin/reservations/check-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (typeof cloudRes.data.outcome === 'string') {
        return cloudRes.data as unknown as QrCheckInResponse;
      }
      if (cloudRes.status >= 400) {
        const msg =
          typeof cloudRes.data.message === 'string' && cloudRes.data.message.trim()
            ? cloudRes.data.message.trim()
            : 'No se pudo procesar el escaneo del código QR.';
        throw new ApiError(msg, cloudRes.status);
      }
      return cloudRes.data as unknown as QrCheckInResponse;
    };

    if (isStaticCloudMode()) {
      return invokeCloudCheckIn();
    }

    const mergedHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (memorySessionToken) {
      mergedHeaders.Authorization = `Bearer ${memorySessionToken}`;
    }
    let res: Response;
    try {
      res = await fetch('/api/admin/reservations/check-in', {
        method: 'POST',
        credentials: 'include',
        headers: mergedHeaders,
        body: JSON.stringify(payload),
      });
    } catch {
      markStaticCloudMode();
      return invokeCloudCheckIn();
    }
    const rawText = await res.text().catch(() => '');
    const contentType = res.headers.get('content-type') || '';
    if (
      res.status === 404 ||
      res.status === 405 ||
      res.status === 502 ||
      res.status === 503 ||
      contentType.includes('text/html')
    ) {
      markStaticCloudMode();
      return invokeCloudCheckIn();
    }
    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        data = {};
      }
    }
    if (res.status === 401 || res.status === 403 || res.status >= 500) {
      const msg =
        typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : 'Tu sesión no tiene permisos para registrar asistencia.';
      throw new ApiError(msg, res.status);
    }
    if (typeof data.outcome === 'string') {
      return data as unknown as QrCheckInResponse;
    }
    throw new ApiError(
      typeof data.message === 'string' && data.message.trim()
        ? data.message.trim()
        : 'No se pudo procesar el escaneo del código QR.',
      res.status
    );
  },

  adminUpdateReservation: (
    id: string,
    payload: {
      status?: ReservationStatus;
      paymentStatus?: PaymentVerificationStatus;
      paymentReference?: string;
      cancellationReason?: string;
      refundAmountCOP?: number;
      refundMethod?: import('../types/tribu').RefundMethod;
      refundNote?: string;
      reactivate?: boolean;
    }
  ) =>
    request<{
      reservation: Reservation;
      reservations: Reservation[];
      expeditions: Expedition[];
      emailNotification?: ReservationEmailRecord;
    }>(
      `/api/admin/reservations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  adminRecordReservationPayment: (
    id: string,
    payload: {
      amountCOP: number;
      sentAt: string;
      kind: import('../types/tribu').PaymentEntryKind;
      reference?: string;
      note?: string;
    }
  ) =>
    request<{
      reservation: Reservation;
      paymentEntry: import('../types/tribu').ReservationPaymentEntry;
      reservations: Reservation[];
      expeditions: Expedition[];
      emailNotification?: ReservationEmailRecord;
    }>(
      `/api/admin/reservations/${encodeURIComponent(id)}/payments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  adminReviewReservationPaymentEntry: (
    id: string,
    entryId: string,
    payload: { action: 'verify' | 'reject'; note?: string }
  ) =>
    request<{
      reservation: Reservation;
      paymentEntry: import('../types/tribu').ReservationPaymentEntry;
      reservations: Reservation[];
      expeditions: Expedition[];
      emailNotification?: ReservationEmailRecord;
    }>(
      `/api/admin/reservations/${encodeURIComponent(id)}/payments/${encodeURIComponent(entryId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  adminSendAbonoReminder: (id: string) =>
    request<{
      reservation: Reservation;
      reservations: Reservation[];
      emailNotification: ReservationEmailRecord;
    }>(
      `/api/admin/reservations/${encodeURIComponent(id)}/abono-reminder`,
      {
        method: 'POST',
      }
    ),

  adminDeleteReservation: (id: string) =>
    request<{
      deletedId: string;
      reservations: Reservation[];
      expeditions: Expedition[];
      deletedRecordIds?: DeletedRecordIds;
    }>(`/api/admin/reservations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminDeleteReservationReceipt: (id: string) =>
    request<{ reservation: Reservation; reservations: Reservation[] }>(
      `/api/admin/reservations/${encodeURIComponent(id)}/receipt`,
      {
        method: 'DELETE',
      }
    ),

  adminDeleteOrder: (id: string) =>
    request<{
      deletedId: string;
      orders: Order[];
      products: Product[];
      deletedRecordIds?: DeletedRecordIds;
    }>(`/api/admin/orders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminUpdateOrder: (
    id: string,
    payload: {
      status?: OrderStatus;
      paymentStatus?: PaymentVerificationStatus;
      paymentReference?: string;
    }
  ) =>
    request<{ order: Order; orders: Order[]; products: Product[] }>(
      `/api/admin/orders/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  adminUpdateInquiry: (
    id: string,
    update:
      | boolean
      | {
          resolved?: boolean;
          urgent?: boolean;
          unreadByAdmin?: boolean;
          donationPaymentStatus?: DonationPaymentStatus;
          donationAmount?: number | string | null;
          donationCurrency?: 'COP' | 'USD';
          topic?: string;
        }
  ) =>
    request<{ inquiry?: Inquiry; inquiries: Inquiry[] }>(
      `/api/admin/inquiries/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(typeof update === 'boolean' ? { resolved: update } : update),
      }
    ),

  adminDeleteInquiry: (id: string) =>
    request<{ deletedId: string; inquiries: Inquiry[] }>(
      `/api/admin/inquiries/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    ),

  adminReplyInquiry: (
    id: string,
    payload: {
      text: string;
      attachmentUrl?: string;
      attachmentKind?: 'image' | 'video' | 'audio';
      attachmentName?: string;
    }
  ) =>
    request<{ inquiry: Inquiry; inquiries: Inquiry[] }>(
      `/api/admin/inquiries/${encodeURIComponent(id)}/reply`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  adminToggleReview: (id: string, featured: boolean) =>
    request<{ reviews: UserReview[] }>(`/api/admin/reviews/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ featured }),
    }),

  adminDeleteReview: (id: string) =>
    request<{ reviews: UserReview[] }>(`/api/admin/reviews/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminUpdateSiteConfig: (payload: Partial<SiteConfig>) =>
    request<{ siteConfig: SiteConfig }>('/api/admin/site-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminSaveEventWhatsappMessage: (eventId: string, messageText: string) =>
    request<{
      dispatch: EventWhatsappDispatch;
      eventWhatsappDispatches: Record<string, EventWhatsappDispatch>;
    }>(`/api/admin/events/${encodeURIComponent(eventId)}/whatsapp-campaign`, {
      method: 'PUT',
      body: JSON.stringify({ messageText }),
    }),

  adminRecordEventWhatsappSent: (
    eventId: string,
    payload: {
      messageText: string;
      recipients: Array<{
        phoneDigits: string;
        phoneDisplay?: string;
        travelerName?: string;
        documentId?: string;
      }>;
    }
  ) =>
    request<{
      dispatch: EventWhatsappDispatch;
      newlyRecordedCount: number;
      skippedAlreadySentCount: number;
      eventWhatsappDispatches: Record<string, EventWhatsappDispatch>;
    }>(`/api/admin/events/${encodeURIComponent(eventId)}/whatsapp-campaign/send`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminResetEventWhatsappHistory: (eventId: string, messageText?: string) =>
    request<{
      dispatch: EventWhatsappDispatch;
      eventWhatsappDispatches: Record<string, EventWhatsappDispatch>;
    }>(`/api/admin/events/${encodeURIComponent(eventId)}/whatsapp-campaign/reset`, {
      method: 'POST',
      body: JSON.stringify(messageText !== undefined ? { messageText } : {}),
    }),

  adminUpdateStoreHeader: (payload: {
    storeEyebrow?: string;
    storeTitle?: string;
    storeDescription?: string;
  }) =>
    request<{ siteConfig: SiteConfig }>('/api/admin/store-header', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminUploadMedia: (payload: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ asset: MediaAsset; mediaLibrary: MediaAsset[] }>('/api/admin/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUploadGuidePhoto: (payload: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ asset: MediaAsset; mediaLibrary: MediaAsset[] }>('/api/admin/guides/upload-photo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminDeleteMedia: (id: string) =>
    request<{ mediaLibrary: MediaAsset[] }>(`/api/admin/media/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminSyncFromCloud: (payload: {
    siteConfig?: SiteConfig | null;
    expeditions?: Expedition[] | null;
    guides?: Guide[] | null;
    products?: Product[] | null;
    posts?: CommunityPost[] | null;
    reviews?: UserReview[] | null;
    reservations?: Reservation[] | null;
    orders?: Order[] | null;
    inquiries?: Inquiry[] | null;
    guestConsents?: GuestConsentProfile[] | null;
    users?: Partial<MemberUser>[] | null;
    eventWhatsappDispatches?: Record<string, EventWhatsappDispatch> | null;
    deletedRecordIds?: Partial<DeletedRecordIds> | null;
    adminRegistry?: { emails: string[]; principalEmails: string[] } | null;
    cloudTimestamps?: SectionTimestamps;
  }) =>
    request<{
      ok: boolean;
      siteConfig: SiteConfig;
      expeditions: Expedition[];
      guides: Guide[];
      products: Product[];
      posts: CommunityPost[];
      reviews: UserReview[];
      reservations?: Reservation[];
      orders?: Order[];
      inquiries?: Inquiry[];
      guestConsents?: GuestConsentProfile[];
      users?: MemberUser[];
      eventWhatsappDispatches?: Record<string, EventWhatsappDispatch>;
      deletedRecordIds?: DeletedRecordIds;
      adminAccounts?: AdminAccount[];
      adminEmails?: string[];
      contentUpdatedAt?: SectionTimestamps;
    }>('/api/admin/sync-from-cloud', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  health: () =>
    request<{
      ok: boolean;
      mode: string;
      storage: string;
      usersCount: number;
      expeditionsCount: number;
      reservationsCount: number;
      timestamp: string;
    }>('/api/health'),

  adminMigrateCloudMedia: (
    items: Array<{ refUrl: string; dataBase64: string; mimeType: string; filename?: string }>
  ) =>
    request<{
      ok: boolean;
      migratedCount: number;
      replacements: Record<string, string>;
      siteConfig: SiteConfig;
      expeditions: Expedition[];
      guides: Guide[];
      products: Product[];
      posts: CommunityPost[];
    }>('/api/admin/migrate-cloud-media', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
};
