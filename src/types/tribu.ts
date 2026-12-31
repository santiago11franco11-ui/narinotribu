export type RoutePath =
  | '/'
  | '/expediciones'
  | '/tienda'
  | '/guias'
  | '/comunidad'
  | '/territorio'
  | '/acceso'
  | '/admin';

export type EcosystemType = 'Todos' | 'Páramo' | 'Volcán' | 'Laguna' | 'Bosque de Niebla' | 'Cañón';
export type DifficultyLevel = 'Todas' | 'Baja' | 'Media' | 'Alta';

export interface GroupDiscountTier {
  minSpots: number;
  percent: number;
}

export interface ExpeditionDeparture {
  id: string;
  dateISO: string;
  dateLabel: string;
  totalSpots: number;
  availableSpots: number;
}

export interface ExpeditionMediaItem {
  id: string;
  url: string;
  kind: 'auto' | 'image' | 'video' | 'social';
  title?: string;
}

export interface Expedition {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  ecosystem: Exclude<EcosystemType, 'Todos'>;
  municipality: string;
  altitudeMeters: number;
  duration: string;
  difficulty: Exclude<DifficultyLevel, 'Todas'>;
  dateISO: string;
  dateLabel: string;
  priceCOP: number;
  totalSpots: number;
  availableSpots: number;
  departures?: ExpeditionDeparture[];
  groupDiscountMinSpots?: number | null;
  groupDiscountPercent?: number;
  groupDiscountTiers?: GroupDiscountTier[];
  minorDiscountPercent?: number;
  minorMaxAge?: number;
  mealEnabled?: boolean;
  mealOptions?: string[];
  guideId: string;
  guideName: string;
  meetingPoint: string;
  imageUrl: string;
  videoUrl?: string;
  mediaGallery?: ExpeditionMediaItem[];
  featured?: boolean;
  isPromo?: boolean;
  description: string;
  includes: string[];
  itinerary: { time: string; activity: string }[];
}

export type ReservationStatus = 'Pendiente de pago' | 'Pagada' | 'Cancelada';
export type PaymentVerificationStatus = 'Pendiente' | 'Verificado' | 'Reembolsado';
export type PaymentEntryKind = 'abono' | 'pago_completo' | 'no_existe_cancelacion';
export type RefundMethod =
  | 'Transferencia bancaria'
  | 'Nequi'
  | 'Daviplata'
  | 'Efectivo'
  | 'Otro';
export type PaymentChannel = 'nequi' | 'llave' | 'daviplata';
export type ReceiptPaymentClassification = 'pago_completo' | 'abono' | 'invalid';

export interface ReceiptValidationSummary {
  ok: boolean;
  isPaymentReceipt: boolean;
  classification: ReceiptPaymentClassification;
  amountCOP: number;
  expectedTotalCOP: number;
  maxAbonoCOP: number;
  abonoAllowed: boolean;
  remainingBalanceCOP: number;
  destinationPhone?: string;
  destinationMatches: boolean;
  recipientName?: string;
  referenceNumber?: string;
  detectedPlatform?: string;
  detectedChannel?: PaymentChannel;
  selectedChannel?: PaymentChannel;
  channelWarning?: string;
  transactionDate?: string;
  duplicateOf?: DuplicateReceiptMatch;
  receiptHash?: string;
  reasons: string[];
  validatedAt: string;
}

export type ReceiptSourceType = 'reserva' | 'guia' | 'donacion' | 'tienda';

export interface DuplicateReceiptMatch {
  source: ReceiptSourceType;
  code: string;
  invoiceNumber?: string;
  referenceNumber: string;
  ownerName?: string;
}
export type BookingForType = 'self' | 'other';
export type TravelerGender = 'Femenino' | 'Masculino' | 'No binario' | 'Prefiero no decirlo';
export type DocumentType = 'C.C.' | 'T.I.' | 'C.E.' | 'Pasaporte' | 'R.C.';
export type BloodType = 'O+' | 'O-' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'No sabe';

export interface TravelerInfo {
  fullName: string;
  documentType?: DocumentType;
  documentId: string;
  documentIssuePlace?: string;
  birthDate?: string;
  age: number;
  gender: TravelerGender;
  departureCity?: string;
  phone?: string;
  eps?: string;
  bloodType?: BloodType;
  medicalConditions?: string;
  emergencyContactName?: string;
  emergencyPhone?: string;
  mealPreference?: string;
  email: string;
  nationality: string;
  isMinor?: boolean;
  minorConsentAccepted?: boolean;
  minorConsentAcceptedAt?: string;
  minorGuardianName?: string;
  minorGuardianDocumentId?: string;
  consentAccepted?: boolean;
  consentAcceptedAt?: string;
  consentSignatureDataUrl?: string;
}

export interface Reservation {
  id: string;
  code: string;
  expeditionId: string;
  expeditionTitle: string;
  departureId?: string;
  departureDateISO?: string;
  dateLabel: string;
  meetingPoint: string;
  userId: string | null;
  firebaseUid?: string | null;
  bookedByName?: string;
  bookedByEmail?: string;
  bookingFor?: BookingForType;
  fullName: string;
  email: string;
  documentId: string;
  emergencyPhone: string;
  spots: number;
  travelers?: TravelerInfo[];
  minorCount?: number;
  minorDiscountPercent?: number;
  minorDiscountAmountCOP?: number;
  firstTripDiscountPercent?: number;
  firstTripDiscountAmountCOP?: number;
  specialDiscountAmountCOP?: number;
  subtotalCOP?: number;
  discountPercent?: number;
  discountAmountCOP?: number;
  totalCOP: number;
  createdAt: string;
  status: ReservationStatus;
  paymentStatus: PaymentVerificationStatus;
  paymentReference?: string;
  paymentReceiptUrl?: string;
  paymentReceiptCloudUrl?: string;
  paymentReceiptKind?: 'image' | 'video';
  paymentReceiptName?: string;
  paymentReceiptUploadedAt?: string;
  paymentChannel?: PaymentChannel;
  receiptReference?: string;
  receiptHash?: string;
  receiptValidation?: ReceiptValidationSummary;
  paymentVerifiedAt?: string;
  receiptPurgedAt?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  refundAmountCOP?: number;
  refundMethod?: RefundMethod;
  refundNote?: string;
  refundedAt?: string;
  previousStatusBeforeCancel?: 'Pendiente de pago' | 'Pagada';
  previousPaymentStatusBeforeCancel?: 'Pendiente' | 'Verificado';
  previousExpeditionTitle?: string;
  previousDateLabel?: string;
  previousTotalCOP?: number;
  balanceDueCOP?: number;
  forfeitedDifferenceCOP?: number;
  noRefundAccepted?: boolean;
  eventChangedAt?: string;
  eventChangeNote?: string;
  bookingCategory?: 'expedition' | 'private-guide';
  guideId?: string;
  guideName?: string;
  privateRouteType?: PrivateGuideRouteType;
  privateRouteLabel?: string;
  privateDays?: number;
  dailyRateCOP?: number;
  privateDestination?: string;
  privateCompanionGuides?: PrivateCompanionGuideItem[];
  privateSpecialtyAddons?: PrivateSpecialtyAddonItem[];
  viaticosAccepted?: boolean;
  checkedIn?: boolean;
  checkedInAt?: string;
  checkedInByEmail?: string;
  checkedInByName?: string;
  paymentEntries?: ReservationPaymentEntry[];
  paidAmountCOP?: number;
  lastPaymentKind?: PaymentEntryKind;
  purchaseNumber?: number;
  invoiceSequence?: number;
  invoiceNumber?: string;
  invoiceIssuedAt?: string;
  abonoReminderSentAt?: string;
  abonoReminderDeliveryMode?: 'email' | 'preview';
  emailNotifications?: ReservationEmailRecord[];
}

export interface ReservationPaymentEntry {
  id: string;
  amountCOP: number;
  sentAt: string;
  kind: PaymentEntryKind;
  reference?: string;
  note?: string;
  recordedAt: string;
  recordedByEmail?: string;
  invoiceNumber?: string;
  paymentOrder?: number;
  source?: 'client' | 'admin';
  verificationStatus?: 'Pendiente' | 'Verificado' | 'Rechazado';
  paymentChannel?: PaymentChannel;
  receiptUrl?: string;
  receiptCloudUrl?: string;
  receiptKind?: 'image' | 'video';
  receiptName?: string;
  receiptHash?: string;
  receiptValidation?: ReceiptValidationSummary;
  extraDonationCOP?: number;
  verifiedAt?: string;
  verifiedByEmail?: string;
  receiptPurgedAt?: string;
}

export interface ReservationEmailRecord {
  id: string;
  type:
    | 'reservation_received'
    | 'payment_verified'
    | 'payment_not_found_cancelled'
    | 'abono_8day_reminder';
  toEmail: string;
  toEmails?: string[];
  subject: string;
  previewText: string;
  deliveryMode: 'email' | 'preview';
  sentAt: string;
}

export type QrCheckInOutcome =
  | 'checked_in'
  | 'already_used'
  | 'cancelled'
  | 'wrong_event'
  | 'not_found'
  | 'invalid_code';

export interface QrCheckInResponse {
  ok: boolean;
  outcome: QrCheckInOutcome;
  alreadyUsed: boolean;
  message: string;
  code: string;
  reservation?: Reservation;
  reservations?: Reservation[];
}

export type ProductCategory = 'Todos' | 'Indumentaria' | 'Artesanía' | 'Café y Territorio' | 'Equipamiento';

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: Exclude<ProductCategory, 'Todos'>;
  origin: string;
  artisan: string;
  priceCOP: number;
  stock: number;
  variants: string[];
  imageUrl: string;
  description: string;
  tag?: string;
}

export interface CartItem {
  productId: string;
  name: string;
  variant: string;
  priceCOP: number;
  quantity: number;
  imageUrl: string;
  maxStock: number;
}

export type OrderStatus = 'Confirmado' | 'Pagado' | 'Enviado' | 'Cancelado';

export interface Order {
  id: string;
  orderNumber: string;
  userId: string | null;
  firebaseUid?: string | null;
  customerName: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: 'Contra entrega' | 'Transferencia bancaria';
  items: { productId: string; name: string; variant: string; quantity: number; priceCOP: number }[];
  subtotalCOP: number;
  shippingCOP: number;
  totalCOP: number;
  createdAt: string;
  status: OrderStatus;
  paymentStatus: PaymentVerificationStatus;
  paymentReference?: string;
  receiptReference?: string;
  paymentChannel?: PaymentChannel;
  paymentReceiptUrl?: string;
  paymentReceiptCloudUrl?: string;
  paymentReceiptKind?: 'image' | 'video';
  paymentReceiptName?: string;
  paymentReceiptUploadedAt?: string;
  receiptHash?: string;
  receiptValidation?: ReceiptValidationSummary;
  paymentVerifiedAt?: string;
  receiptPurgedAt?: string;
  purchaseNumber?: number;
  invoiceSequence?: number;
  invoiceNumber?: string;
  invoiceIssuedAt?: string;
}

export interface BillingCounters {
  purchaseCount: number;
  invoiceCount: number;
}

export interface AccountingLedgerEntry {
  id: string;
  source: 'reserva' | 'guia' | 'tienda';
  sourceId: string;
  code: string;
  purchaseNumber?: number;
  invoiceSequence?: number;
  invoiceNumber?: string;
  invoiceIssuedAt?: string;
  eventTitle: string;
  eventDateISO?: string;
  customerName: string;
  customerDocumentId?: string;
  customerEmail: string;
  totalCOP: number;
  totalPaidCOP: number;
  paymentStatus: PaymentVerificationStatus;
  verifiedAt?: string;
  receiptReferences: string[];
  receiptHashes: string[];
  archivedAt: string;
}

export interface RetentionCleanupSummary {
  ranAt: string;
  purgedReceiptFilesCount: number;
  purgedReservationReceiptsCount: number;
  purgedOrderReceiptsCount: number;
  purgedPaymentEntryReceiptsCount: number;
  archivedInvoicesCount: number;
  preservedAccountingRecordsCount: number;
  removedInactiveUsersCount?: number;
}

export type GuideSpecialty = string;

export type PrivateGuideRouteType = 'volcan' | 'paramo' | 'nevado' | 'cascadas';

export interface GuidePrivateRates {
  volcan: number;
  paramo: number;
  nevado: number;
  cascadas: number;
}

export interface GuideCustomSpecialtyRate {
  id: string;
  label: string;
  dailyRateCOP: number;
}

export interface PrivateCompanionGuideItem {
  guideId: string;
  guideName: string;
  specialties?: string[];
  dailyRateCOP: number;
  subtotalCOP: number;
}

export interface PrivateSpecialtyAddonItem {
  id: string;
  label: string;
  dailyRateCOP: number;
  subtotalCOP: number;
}

export interface Guide {
  id: string;
  name: string;
  role: string;
  specialty: string;
  specialties?: string[];
  territory: string;
  yearsExperience: number;
  languages: string[];
  certifications: string[];
  bio: string;
  initials: string;
  photoUrl?: string;
  expeditionSlugs: string[];
  privateRates?: GuidePrivateRates;
  disabledPrivateRoutes?: PrivateGuideRouteType[];
  customSpecialtyRates?: GuideCustomSpecialtyRate[];
  allowCompanion?: boolean;
}

export type PostCategory = 'Todos' | 'Crónica' | 'Anuncio' | 'Foro' | 'Bitácora';

export interface PostComment {
  id: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface CommunityPost {
  id: string;
  slug: string;
  title: string;
  category: Exclude<PostCategory, 'Todos'>;
  author: string;
  dateLabel: string;
  readTime: string;
  pinned?: boolean;
  excerpt: string;
  body: string[];
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  audioTitle?: string;
  comments: PostComment[];
}

export interface InquiryAttachment {
  url: string;
  kind?: 'image' | 'video' | 'audio';
  name?: string;
  referenceNumber?: string;
}

export interface SupportMessage {
  id: string;
  sender: 'user' | 'admin';
  senderName: string;
  text: string;
  attachmentUrl?: string;
  attachmentKind?: 'image' | 'video' | 'audio';
  attachmentName?: string;
  attachments?: InquiryAttachment[];
  createdAt: string;
}

export type DonationCurrency = 'COP' | 'USD';
export type DonationPaymentStatus = 'Pendiente' | 'Verificado' | 'Rechazado';

export interface Inquiry {
  id: string;
  source: 'territorio' | 'soporte';
  firebaseUid?: string | null;
  name: string;
  email: string;
  phone?: string;
  organization?: string;
  topic: string;
  message: string;
  donationAmount?: number;
  donationCurrency?: DonationCurrency;
  donationPaymentStatus?: DonationPaymentStatus;
  donationVerifiedAt?: string;
  donationVerifiedBy?: string;
  attachmentUrl?: string;
  attachmentKind?: 'image' | 'video' | 'audio';
  attachmentName?: string;
  attachments?: InquiryAttachment[];
  receiptReferences?: string[];
  urgent?: boolean;
  unreadByAdmin?: boolean;
  lastMessageAt?: string;
  messages?: SupportMessage[];
  createdAt: string;
  resolved?: boolean;
}

export type AdminRole = 'principal' | 'sub_principal' | 'editor' | 'guia';

export type AdminTabId =
  | 'finanzas'
  | 'escaner'
  | 'analitica'
  | 'soporte'
  | 'datos'
  | 'viajes'
  | 'guias'
  | 'tienda'
  | 'comunidad'
  | 'territorio'
  | 'marca'
  | 'seguridad';

export interface AdminAccount {
  email: string;
  fullName: string;
  role: AdminRole;
  active: boolean;
  linkedGuideId?: string | null;
  hasPassword?: boolean;
  addedAt: string;
  updatedAt?: string;
}

export interface AdminPermissions {
  role: AdminRole;
  isPrincipal: boolean;
  isSubPrincipal: boolean;
  isEditor: boolean;
  isGuide: boolean;
  canManageStaff: boolean;
  canViewPayments: boolean;
  canViewAnalytics: boolean;
  canViewSupport: boolean;
  canEditSupportWhatsapp: boolean;
  canViewDatabase: boolean;
  canExportEventExcel: boolean;
  canModifyDatabase: boolean;
  canArchiveDatabase: boolean;
  canManageExpeditions: boolean;
  canManageAllGuides: boolean;
  canEditOwnGuideOnly: boolean;
  canDeleteGuides: boolean;
  canManageProducts: boolean;
  canDeleteProducts: boolean;
  canViewCommunity: boolean;
  canPinCommunity: boolean;
  canEditCommunity: boolean;
  canDeleteCommunity: boolean;
  canViewBrand: boolean;
  canEditBrand: boolean;
  canUploadMedia: boolean;
  canDeleteMedia: boolean;
  canChangeOwnPassword: boolean;
  canScanQrCheckIn: boolean;
}

export interface SecurityEmailNotification {
  id: string;
  toEmail: string;
  subject: string;
  message: string;
  verificationCode?: string;
  deliveryMode: 'email' | 'preview';
  sentAt: string;
}

export type StaffAccessRequestRole = 'guia' | 'sub_principal' | 'principal';
export type StaffAccessRequestStatus = 'pending' | 'approved' | 'rejected';

export interface StaffAccessRequest {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  requestedRole: StaffAccessRequestRole;
  message: string;
  status: StaffAccessRequestStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  assignedRole?: AdminRole;
  reviewNote?: string;
}

export type StaffInvitationRole = 'guia' | 'sub_principal' | 'principal';
export type StaffInvitationStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface StaffInvitation {
  id: string;
  email: string;
  fullName: string;
  role: StaffInvitationRole;
  linkedGuideId?: string | null;
  message?: string;
  invitedBy: string;
  invitedByName?: string;
  status: StaffInvitationStatus;
  createdAt: string;
  respondedAt?: string;
}

export interface BlockedDocumentEntry {
  documentIdNormalized: string;
  documentIdDisplay: string;
  fullName?: string;
  email?: string;
  reason?: string;
  blockedByEmail: string;
  blockedAt: string;
}

export interface MemberUser {
  id: string;
  firebaseUid?: string | null;
  fullName: string;
  email: string;
  city: string;
  joinedAt: string;
  role?: 'member' | 'admin';
  adminRole?: AdminRole;
  linkedGuideId?: string | null;
  authProvider?: 'google' | 'email';
  documentType?: DocumentType;
  documentId?: string;
  documentIssuePlace?: string;
  birthDate?: string;
  age?: number;
  gender?: TravelerGender;
  phone?: string;
  eps?: string;
  bloodType?: BloodType;
  medicalConditions?: string;
  emergencyContactName?: string;
  emergencyPhone?: string;
  nationality?: string;
  profileCompleted?: boolean;
  consentAcceptedAt?: string;
  consentSignatureDataUrl?: string;
  consentVersions?: ConsentVersion[];
  lastActiveAt?: string;
  lastLoginAt?: string;
  disabled?: boolean;
  disabledAt?: string;
}

export type ConsentVersionSource =
  | 'account_profile'
  | 'companion_booking'
  | 'claimed_from_booking';

export interface ConsentVersion {
  id: string;
  version: number;
  signedAt: string;
  source: ConsentVersionSource;
  fullName: string;
  documentType: DocumentType;
  documentId: string;
  documentIssuePlace: string;
  birthDate: string;
  age: number;
  gender: TravelerGender;
  city: string;
  email: string;
  phone: string;
  eps: string;
  bloodType?: BloodType;
  medicalConditions?: string;
  emergencyContactName: string;
  emergencyPhone: string;
  nationality: string;
  signatureDataUrl?: string;
}

export interface GuestConsentProfile {
  id: string;
  documentKey: string;
  documentType: DocumentType;
  documentId: string;
  fullName: string;
  documentIssuePlace: string;
  birthDate: string;
  age: number;
  gender: TravelerGender;
  departureCity: string;
  email: string;
  phone: string;
  eps: string;
  bloodType?: BloodType;
  medicalConditions?: string;
  emergencyContactName: string;
  emergencyPhone: string;
  nationality: string;
  consentAcceptedAt: string;
  consentSignatureDataUrl?: string;
  createdByUserId?: string | null;
  claimedByUserId?: string | null;
  claimedAt?: string;
  versions: ConsentVersion[];
}

export interface TravelerLookupProfile {
  fullName: string;
  documentType: DocumentType;
  documentId: string;
  documentIssuePlace: string;
  birthDate: string;
  age: number | '';
  gender: TravelerGender | '';
  departureCity: string;
  phone: string;
  email: string;
  eps: string;
  bloodType?: BloodType | '';
  medicalConditions?: string;
  emergencyContactName: string;
  emergencyPhone: string;
  nationality: string;
  hasRegisteredConsent: boolean;
  consentAcceptedAt?: string;
  consentSignatureDataUrl?: string;
  profileSource?: 'account' | 'guest_registry' | 'reservation';
  isUnclaimedGuest?: boolean;
  consentVersionsCount?: number;
}

export interface PastExcursion {
  id: string;
  title: string;
  dateLabel: string;
  location: string;
  participantsCount: number;
  summary: string;
  imageUrl: string;
  videoUrl?: string;
}

export interface UserReview {
  id: string;
  authorName: string;
  originCity: string;
  expeditionName: string;
  rating: number;
  comment: string;
  dateLabel: string;
  featured: boolean;
  authorUserId?: string;
}

export interface TerritoryActionLine {
  index: string;
  title: string;
  summary: string;
  points: string[];
}

export interface TerritoryEcosystem {
  title: string;
  locations: string;
  description: string;
}

export interface TerritoryPrinciple {
  title: string;
  body: string;
}

export interface TerritoryContent {
  eyebrow: string;
  headline: string;
  intro: string;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  manifestoEyebrow?: string;
  manifestoTitle: string;
  manifestoParagraphs: string[];
  quote: string;
  actionLinesEyebrow?: string;
  actionLinesTitle?: string;
  actionLines: TerritoryActionLine[];
  ecosystemsEyebrow?: string;
  ecosystemsTitle?: string;
  ecosystems?: TerritoryEcosystem[];
  principlesEyebrow?: string;
  principlesTitle?: string;
  principles?: TerritoryPrinciple[];
  donationEyebrow?: string;
  donationTitle?: string;
  donationIntro?: string;
  donationFormTitle?: string;
  donationPaymentLabel?: string;
  donationPaymentText?: string;
  donationPaymentCopyValue?: string;
  donationTypes?: string[];
}

export interface AboutContent {
  title: string;
  subtitle: string;
  description: string;
  rntNumber: string;
  rntStatusLabel: string;
  rntCertificateImageUrl?: string;
  storeEyebrow?: string;
  storeTitle?: string;
  storeDescription?: string;
  pastExcursions: PastExcursion[];
}

export type BackgroundPresetId =
  | 'obsidian-volcan'
  | 'bosque-niebla'
  | 'noche-cocha'
  | 'tierra-paramo'
  | 'custom';

export type BackgroundPatternId =
  | 'churos-viento'
  | 'lineas-topograficas'
  | 'churos-ancestrales'
  | 'pinturas-rupestres'
  | 'olas-mar'
  | 'hojas-naturaleza'
  | 'frailejones'
  | 'volcanes'
  | 'lluvia-paramo'
  | 'estrellas-andinas'
  | 'luciernagas-bosque'
  | 'aurora-nocturna'
  | 'colibries-niebla'
  | 'luna-fases'
  | 'copos-nieve'
  | 'hojas-otono'
  | 'flor-sakura';

export interface MediaAsset {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedAt: string;
}

export interface AudioTrack {
  id: string;
  title: string;
  url: string;
  mimeType: string;
  sizeBytes?: number;
  uploadedAt?: string;
}

export interface GoogleSheetsLinkConfig {
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  spreadsheetTitle: string | null;
  lastSyncedAt: string | null;
}

export interface ElectronicBillingConfig {
  legalName: string;
  commercialName: string;
  nit: string;
  dv: string;
  documentType: string;
  taxpayerType: string;
  taxRegime: string;
  taxResponsibilities: string;
  ciiuCode: string;
  ciiuDescription?: string;
  address: string;
  city: string;
  department: string;
  country: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  dianResolutionNumber: string;
  dianResolutionDate: string;
  dianResolutionValidMonths: number;
  dianRangeFrom: string;
  dianRangeTo: string;
  technicalKey?: string;
  softwareProvider: string;
  defaultPaymentMeans: string;
}

export interface SiteConfig {
  brandName: string;
  logoUrl: string | null;
  backgroundPreset: BackgroundPresetId;
  backgroundPattern?: BackgroundPatternId;
  backgroundPatternOpacity?: number;
  backgroundPatternRandomEnabled?: boolean;
  backgroundPatternRandomIntervalSec?: number;
  backgroundPatternMultiSelectEnabled?: boolean;
  backgroundPatternRandomPool?: BackgroundPatternId[];
  customBgColor: string;
  backgroundMediaUrl: string | null;
  backgroundMediaType: 'none' | 'image' | 'video';
  backgroundOpacity: number;
  audioTracks?: AudioTrack[];
  guideSpecialties?: string[];
  adminWhatsapp?: string;
  firstTripDiscountPercent?: number;
  about: AboutContent;
  territory: TerritoryContent;
  electronicBilling?: ElectronicBillingConfig;
  googleSheets?: GoogleSheetsLinkConfig;
  archivedEventDatabaseIds?: string[];
}

export type AnalyticsEntityType = 'page' | 'expedition' | 'post' | 'product';

export type AnalyticsGranularity = 'week' | 'month' | 'months' | 'year' | 'years';

export interface AnalyticsDailyBucket {
  dateISO: string; // YYYY-MM-DD
  entityType: AnalyticsEntityType;
  entityId: string;
  entityTitle: string;
  visits: number;
  totalDurationSec: number;
  durationSamples: number;
}

export interface EventWhatsappRecipientLog {
  phoneDigits: string;
  phoneDisplay: string;
  travelerName: string;
  documentId?: string;
  sentAt: string;
  messageSnapshot: string;
  sentByEmail?: string;
}

export interface EventWhatsappDispatch {
  eventId: string;
  messageText: string;
  updatedAt: string;
  updatedByEmail?: string;
  sentRecipients: EventWhatsappRecipientLog[];
}

export interface AdminOverviewPayload {
  users: MemberUser[];
  reservations: Reservation[];
  orders: Order[];
  inquiries: Inquiry[];
  reviews: UserReview[];
  mediaLibrary: MediaAsset[];
  usersCount: number;
  siteConfig: SiteConfig;
  adminEmails: string[];
  adminAccounts: AdminAccount[];
  primaryAdminEmail: string;
  currentAdminRole: AdminRole;
  currentAdminEmail: string;
  linkedGuideId: string | null;
  permissions: AdminPermissions;
  hasLocalPassword: boolean;
  hasOwnPassword: boolean;
  securityNotifications?: SecurityEmailNotification[];
  staffAccessRequests?: StaffAccessRequest[];
  pendingStaffRequestsCount?: number;
  staffInvitations?: StaffInvitation[];
  blockedDocuments?: BlockedDocumentEntry[];
  newRegistrationsCount?: number;
  lastSeenNewUsersAt?: string;
  analyticsBuckets?: AnalyticsDailyBucket[];
  eventWhatsappDispatches?: Record<string, EventWhatsappDispatch>;
  guestConsents?: GuestConsentProfile[];
  deletedRecordIds?: {
    reservations: string[];
    orders: string[];
    inquiries: string[];
    media: string[];
    expeditions: string[];
    guides: string[];
    products: string[];
    posts: string[];
    reviews: string[];
  };
}
