import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  Gift,
  LogOut,
  Package,
  QrCode,
  Shield,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { BrandWordmark } from '../components/BrandWordmark';
import { ChangeReservationEventModal } from '../components/ChangeReservationEventModal';
import { CompleteProfileModal } from '../components/CompleteProfileModal';
import { ComprobantePreviewModal } from '../components/ComprobantePreviewModal';
import { InformedConsentModal } from '../components/InformedConsentModal';
import { QrPassCard } from '../components/QrPassCard';
import { signInWithGooglePopup } from '../firebase';
import { getAdminRoleLabel } from '../utils/adminPermissions';
import { ApiError, tribuApi } from '../utils/api';
import {
  canWriteToCloud,
  loadUserProfileFromCloud,
  saveUserProfileToCloud,
} from '../utils/cloudStore';
import { downloadOrderReceiptPdf } from '../utils/pdfReceipt';
import {
  CANCELLATION_POLICY_SUMMARY,
  formatCOP,
  getUserPurchaseConsentStatus,
  isUserEligibleForFirstTripDiscount,
  validateAuthInput,
} from '../utils/tribuLogic';
import type {
  Expedition,
  MemberUser,
  Order,
  Reservation,
  RoutePath,
  SiteConfig,
  StaffInvitation,
} from '../types/tribu';

interface AccesoPageProps {
  user: MemberUser | null;
  expeditions: Expedition[];
  reservations: Reservation[];
  orders: Order[];
  firstTripDiscountPercent: number;
  siteConfig?: Partial<SiteConfig> | null;
  onAuthSuccess: (
    user: MemberUser,
    reservations: Reservation[],
    orders: Order[],
    authMeta?: { isNewRegistration?: boolean; welcomeFirstTripDiscountPercent?: number }
  ) => void;
  onUserUpdated: (user: MemberUser) => void;
  onReservationCancelled: (reservation: Reservation, updatedExpedition?: Expedition | null) => void;
  onReservationChanged: (reservation: Reservation, updatedExpeditions: Expedition[]) => void;
  onLogout: () => Promise<void>;
  onNavigate: (path: RoutePath) => void;
}

export function AccesoPage({
  user,
  expeditions,
  reservations,
  orders,
  firstTripDiscountPercent,
  siteConfig,
  onAuthSuccess,
  onUserUpdated,
  onReservationCancelled,
  onReservationChanged,
  onLogout,
  onNavigate,
}: AccesoPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('Pasto, Nariño');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelFeedback, setCancelFeedback] = useState('');
  const [changingReservation, setChangingReservation] = useState<Reservation | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [consentViewerOpen, setConsentViewerOpen] = useState(false);
  const [previewOrder, setPreviewOrder] = useState<Order | null>(null);

  // Incoming role invitations sent by Administrador Principal
  const [myInvitations, setMyInvitations] = useState<StaffInvitation[]>([]);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState('');

  useEffect(() => {
    if (!user) {
      setMyInvitations([]);
      return;
    }
    let cancelled = false;
    void tribuApi
      .getMyStaffInvitations()
      .then((res) => {
        if (!cancelled) {
          setMyInvitations(res.invitations || []);
        }
      })
      .catch(() => {
        // ignore transient error
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.role]);

  const handleRespondInvitation = async (
    inv: StaffInvitation,
    decision: 'accept' | 'reject'
  ) => {
    setInviteError('');
    setInviteSuccess('');
    setInviteBusyId(inv.id);
    try {
      const res = await tribuApi.respondStaffInvitation(inv.id, decision);
      setMyInvitations(res.invitations || []);
      if (decision === 'accept' && res.user) {
        onUserUpdated(res.user);
        setInviteSuccess(
          `¡Aceptaste el cargo de ${getAdminRoleLabel(inv.role)}! Ya puedes abrir el Panel Administrador.`
        );
      } else {
        setInviteSuccess(
          `Rechazaste la invitación al cargo de ${getAdminRoleLabel(inv.role)}.`
        );
      }
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'No se pudo procesar tu respuesta en este momento.'
      );
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const localErrors = validateAuthInput(mode, {
      fullName,
      email,
      password,
      confirmPassword,
    });
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      if (mode === 'register') {
        const res = await tribuApi.register({ fullName, email, password, confirmPassword, city });
        onAuthSuccess(res.user, res.userReservations, res.userOrders, {
          isNewRegistration: res.isNewRegistration ?? true,
          welcomeFirstTripDiscountPercent:
            res.welcomeFirstTripDiscountPercent ?? firstTripDiscountPercent,
        });
      } else {
        const res = await tribuApi.login({ email, password });
        onAuthSuccess(res.user, res.userReservations, res.userOrders);
      }
    } catch (err) {
      if (err instanceof ApiError && err.errors) {
        setErrors(err.errors);
      } else {
        setErrors({ general: err instanceof Error ? err.message : 'Error de autenticación.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setErrors({});
    setSubmitting(true);
    try {
      const res = await tribuApi.login({ email: 'demo@narinotribu.co', password: 'tribu2026' });
      onAuthSuccess(res.user, res.userReservations, res.userOrders);
    } catch (err) {
      setErrors({ general: err instanceof Error ? err.message : 'Error al iniciar sesión demo.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrors({});
    setGoogleBusy(true);
    try {
      const { idToken, uid } = await signInWithGooglePopup();
      const cloudProfile = await loadUserProfileFromCloud(uid).catch(() => null);
      const res = await tribuApi.loginWithGoogle(idToken, cloudProfile);
      if (
        res.user.profileCompleted &&
        (!cloudProfile?.profileCompleted || !cloudProfile?.consentSignatureDataUrl) &&
        canWriteToCloud()
      ) {
        void saveUserProfileToCloud({ ...res.user, firebaseUid: uid });
      }
      onAuthSuccess(res.user, res.userReservations, res.userOrders, {
        isNewRegistration: res.isNewRegistration,
        welcomeFirstTripDiscountPercent: res.welcomeFirstTripDiscountPercent,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No fue posible iniciar sesión con Google.';
      if (msg.includes('popup-closed-by-user')) {
        setErrors({ general: 'Se cerró la ventana de Google antes de completar el ingreso.' });
      } else {
        setErrors({ general: msg });
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleCancelReservation = async (res: Reservation) => {
    setCancellingId(res.id);
    setCancelFeedback('');
    try {
      const result = await tribuApi.cancelReservation(res.id, 'Cancelada por el caminante desde Mi Tribu');
      onReservationCancelled(result.reservation, result.expedition);
      setCancelFeedback(
        `Reserva ${res.code} cancelada. Los cupos fueron liberados y se envió una notificación urgente al administrador.`
      );
    } catch (err) {
      setCancelFeedback(
        err instanceof Error ? err.message : 'No se pudo cancelar la reserva en este momento.'
      );
    } finally {
      setCancellingId(null);
    }
  };

  if (user) {
    const purchaseConsentStatus = getUserPurchaseConsentStatus(user);
    const hasCompleteConsent = purchaseConsentStatus.canPurchase;
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#F3EFE6]/10">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#3E9E6E] flex items-center gap-1.5">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              {user.role === 'admin' ? 'Administrador verificado' : 'Miembro activo'} · {user.city}
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3EFE6]">
              Hola, {user.fullName}
            </h1>
            <p className="text-sm text-[#9AA59F]">{user.email}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors"
              >
                <Shield className="w-4 h-4" aria-hidden="true" />
                Abrir Panel Administrador
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] text-xs font-semibold text-[#F3EFE6] hover:border-red-400/60 hover:text-red-300 transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </div>

        {/* Bono de descuento de primer viaje si aún no ha reservado */}
        {firstTripDiscountPercent > 0 && isUserEligibleForFirstTripDiscount(user, reservations) && (
          <section
            data-testid="mi-tribu-first-trip-bonus-card"
            className="rounded-xl border border-[#D99B26]/50 bg-gradient-to-r from-[#D99B26]/14 via-[#121715] to-[#3E9E6E]/12 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl border border-[#D99B26]/45 bg-[#D99B26]/15 flex items-center justify-center text-[#EAB344] shrink-0">
                <Gift className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-semibold text-[#F3EFE6]">
                  Te ganaste un bono de descuento para tu primer salida con la tribu:{' '}
                  <span className="text-[#EAB344] font-mono">{firstTripDiscountPercent}% OFF</span>
                </p>
                <p className="text-xs text-[#9AA59F] leading-relaxed">
                  Válido únicamente para tu <strong className="text-[#F3EFE6]">cupo principal</strong> en tu primera expedición. Se aplicará automáticamente al reservar.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/expediciones')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] transition-colors whitespace-nowrap shrink-0"
            >
              Usar bono en expediciones
            </button>
          </section>
        )}

        {/* Mi Perfil y Consentimiento Informado */}
        <section
          data-testid="mi-tribu-profile-card"
          className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            hasCompleteConsent
              ? 'border-[#3E9E6E]/35 bg-[#121715]'
              : 'border-[#D99B26]/45 bg-[#D99B26]/8'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold flex items-center gap-1.5 text-[#F3EFE6]">
              {hasCompleteConsent ? (
                <CheckCircle2 className="w-4 h-4 text-[#3E9E6E] shrink-0" aria-hidden="true" />
              ) : (
                <FileText className="w-4 h-4 text-[#EAB344] shrink-0" aria-hidden="true" />
              )}
              <span>
                {hasCompleteConsent
                  ? 'Registro completo y consentimiento informado aprobado'
                  : 'Completa tus datos de caminante y consentimiento informado para habilitar compras'}
              </span>
            </p>
            <p className="text-xs text-[#9AA59F] leading-relaxed">
              {hasCompleteConsent && user.documentId ? (
                <>
                  Documento:{' '}
                  <span className="font-mono text-[#F3EFE6]">
                    {user.documentType || 'C.C.'} {user.documentId}
                  </span>
                  {user.eps ? ` · EPS: ${user.eps}` : ''}
                  {user.bloodType ? ` · RH: ${user.bloodType}` : ''}
                  {(user.consentVersions?.length || 0) > 1 ? (
                    <span
                      data-testid="mi-tribu-consent-versions-count"
                      className="text-[#EAB344] font-medium"
                    >
                      {' '}
                      · {user.consentVersions!.length} versiones de consentimiento guardadas
                    </span>
                  ) : null}
                  {' · '}Tus datos quedan bloqueados en tus reservas para compra directa. Si deseas
                  cambiarlos, modifica tu consentimiento aquí (todas las versiones anteriores se
                  conservan).
                </>
              ) : (
                <>
                  Registra todos tus datos personales, EPS, tipo de sangre (RH), contacto de emergencia,
                  firma manuscrita y aprueba el consentimiento informado para habilitar compras en
                  expediciones, tienda y líderes de expedición privados.
                  {purchaseConsentStatus.missingLabels.length > 0
                    ? ` Pendiente: ${purchaseConsentStatus.missingLabels.join(', ')}.`
                    : ''}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasCompleteConsent && (
              <button
                type="button"
                data-testid="mi-tribu-view-consent-btn"
                onClick={() => setConsentViewerOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D99B26]/50 bg-[#D99B26]/12 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Ver mi consentimiento
                {(user.consentVersions?.length || 0) > 1
                  ? ` (${user.consentVersions!.length})`
                  : ''}
              </button>
            )}
            <button
              type="button"
              data-testid="mi-tribu-edit-profile-btn"
              onClick={() => setProfileModalOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                hasCompleteConsent
                  ? 'border border-[#F3EFE6]/15 bg-[#0B0E0D] text-[#F3EFE6] hover:border-[#D99B26]'
                  : 'bg-[#D99B26] text-[#0B0E0D] hover:bg-[#EAB344]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              {hasCompleteConsent
                ? 'Modificar datos y consentimiento'
                : 'Completar registro y términos'}
            </button>
          </div>
        </section>

        {/* Notificación de invitación de cargo enviada por el Administrador Principal */}
        {(() => {
          const pendingInvite = myInvitations.find((inv) => inv.status === 'pending') || null;
          if (!pendingInvite && !inviteSuccess && !inviteError) return null;
          return (
            <section
              data-testid="mi-tribu-staff-invitation-card"
              className="rounded-xl border border-[#D99B26]/55 bg-gradient-to-r from-[#D99B26]/14 via-[#121715] to-[#121715] p-5 space-y-3"
            >
              {pendingInvite && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-mono uppercase tracking-wider text-[#EAB344] flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Invitación de cargo pendiente
                      </p>
                      <h2 className="text-sm sm:text-base font-bold text-[#F3EFE6]">
                        {pendingInvite.invitedByName || 'El Administrador Principal'} te invitó a ser{' '}
                        <span className="text-[#EAB344]">
                          {getAdminRoleLabel(pendingInvite.role)}
                        </span>
                      </h2>
                      <p className="text-xs text-[#9AA59F] leading-relaxed">
                        Enviada desde{' '}
                        <span className="font-mono text-[#F3EFE6]">{pendingInvite.invitedBy}</span>.
                        Si aceptas, se activará tu acceso al Panel Administrador con este cargo.
                      </p>
                      {pendingInvite.message && (
                        <p className="text-xs text-[#E4DFD3] bg-[#0B0E0D]/80 border border-[#F3EFE6]/10 rounded-lg px-3 py-2 mt-1">
                          “{pendingInvite.message}”
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      data-testid="mi-tribu-invite-accept-btn"
                      disabled={inviteBusyId === pendingInvite.id}
                      onClick={() => void handleRespondInvitation(pendingInvite, 'accept')}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#3E9E6E] text-[#0B0E0D] text-xs font-semibold hover:bg-[#4BB680] disabled:opacity-60 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      {inviteBusyId === pendingInvite.id ? 'Procesando...' : 'Aceptar cargo'}
                    </button>
                    <button
                      type="button"
                      data-testid="mi-tribu-invite-reject-btn"
                      disabled={inviteBusyId === pendingInvite.id}
                      onClick={() => void handleRespondInvitation(pendingInvite, 'reject')}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-red-500/40 text-xs font-semibold text-red-300 hover:bg-red-500/15 disabled:opacity-60 transition-colors"
                    >
                      Rechazar
                    </button>
                  </div>
                </div>
              )}

              {inviteSuccess && (
                <p
                  data-testid="mi-tribu-invite-success"
                  className="text-xs text-[#3E9E6E] bg-[#0B0E0D] border border-[#3E9E6E]/40 rounded-lg px-3.5 py-2.5 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{inviteSuccess}</span>
                </p>
              )}

              {inviteError && (
                <p
                  role="alert"
                  className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2"
                >
                  {inviteError}
                </p>
              )}
            </section>
          );
        })()}

        {/* Mis Pases QR */}
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold text-[#F3EFE6] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
              Mis Pases QR de Expedición ({reservations.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/expediciones')}
              className="text-xs font-semibold text-[#EAB344] hover:underline"
            >
              Reservar nueva ruta
            </button>
          </div>

          <div
            data-testid="mi-tribu-cancellation-policy"
            className="rounded-xl border border-[#D99B26]/30 bg-[#121715] px-4 py-3 text-xs text-[#9AA59F] flex items-start gap-2.5 leading-relaxed"
          >
            <Clock className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong className="text-[#EAB344]">Política de cancelaciones:</strong>{' '}
              {CANCELLATION_POLICY_SUMMARY} Una vez dentro de ese plazo, ya pasó el tiempo de
              política de cancelación y la acción no estará habilitada.
            </p>
          </div>

          {cancelFeedback && (
            <p className="text-xs font-mono text-[#EAB344] bg-[#D99B26]/10 border border-[#D99B26]/30 rounded-lg px-3.5 py-2.5">
              {cancelFeedback}
            </p>
          )}

          {reservations.length === 0 ? (
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-8 text-center space-y-3">
              <p className="text-sm text-[#9AA59F]">Aún no tienes reservas registradas con esta cuenta.</p>
              <button
                type="button"
                onClick={() => onNavigate('/expediciones')}
                className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold"
              >
                Explorar expediciones
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {reservations.map((res) => {
                const matchedExp = expeditions.find((e) => e.id === res.expeditionId);
                return (
                  <QrPassCard
                    key={res.id}
                    reservation={res}
                    expeditionDateISO={matchedExp?.dateISO}
                    siteConfig={siteConfig}
                    onCancel={handleCancelReservation}
                    onChangeEvent={(r) => setChangingReservation(r)}
                    onReceiptUploaded={(updated) => {
                      onReservationChanged(updated, expeditions);
                      setCancelFeedback(
                        `Comprobante de pago subido para ${updated.code}. El administrador ya puede revisarlo.`
                      );
                    }}
                    cancelling={cancellingId === res.id}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Mis Pedidos Tienda */}
        <section className="space-y-5 pt-6 border-t border-[#F3EFE6]/10">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold text-[#F3EFE6] flex items-center gap-2">
              <Package className="w-5 h-5 text-[#D99B26]" aria-hidden="true" />
              Historial de Pedidos ({orders.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/tienda')}
              className="text-xs font-semibold text-[#EAB344] hover:underline"
            >
              Ir a la Tienda
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-8 text-center">
              <p className="text-sm text-[#9AA59F]">Todavía no has realizado pedidos en la tienda.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((ord) => (
                <article
                  key={ord.id}
                  className="rounded-xl border border-[#F3EFE6]/10 bg-[#121715] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-[#EAB344] font-semibold">{ord.orderNumber}</span>
                    <span className="text-[#3E9E6E]">{ord.status} · {ord.paymentMethod}</span>
                  </div>
                  <ul className="text-sm text-[#F3EFE6]/90 space-y-1">
                    {ord.items.map((it) => (
                      <li key={`${it.productId}-${it.variant}`} className="flex justify-between gap-3">
                        <span>
                          {it.quantity}× {it.name} ({it.variant})
                        </span>
                        <span className="font-mono tabular-nums text-[#9AA59F]">
                          {formatCOP(it.priceCOP * it.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="pt-2 border-t border-[#F3EFE6]/10 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                    <span className="text-[#9AA59F] font-normal">Envío a {ord.city}</span>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {ord.status !== 'Cancelado' &&
                      (ord.paymentStatus === 'Verificado' ||
                        ord.status === 'Pagado' ||
                        ord.status === 'Enviado') ? (
                        <>
                          <button
                            type="button"
                            data-testid={`view-order-comprobante-${ord.id}`}
                            onClick={() => setPreviewOrder(ord)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#D99B26]/55 bg-[#D99B26]/15 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26]/25 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            Ver comprobante
                          </button>
                          <button
                            type="button"
                            data-testid={`download-order-pdf-${ord.id}`}
                            onClick={() => void downloadOrderReceiptPdf(ord, { siteConfig })}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-bold hover:bg-[#EAB344] transition-colors"
                          >
                            <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                            Descargar comprobante PDF
                          </button>
                        </>
                      ) : (
                        <span
                          data-testid={`order-invoice-pending-${ord.id}`}
                          className="text-[11px] font-normal text-[#9AA59F]"
                        >
                          {ord.status === 'Cancelado'
                            ? 'Pedido cancelado'
                            : 'Comprobante disponible al verificar pago'}
                        </span>
                      )}
                      <span className="font-mono tabular-nums text-[#F3EFE6]">{formatCOP(ord.totalCOP)}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <ComprobantePreviewModal
          open={Boolean(previewOrder)}
          order={previewOrder}
          siteConfig={siteConfig}
          onClose={() => setPreviewOrder(null)}
        />
        <ChangeReservationEventModal
          reservation={changingReservation}
          expeditions={expeditions}
          onClose={() => setChangingReservation(null)}
          onChanged={(updatedRes, updatedExps, summary) => {
            onReservationChanged(updatedRes, updatedExps);
            setCancelFeedback(summary);
          }}
        />
        <CompleteProfileModal
          open={profileModalOpen}
          user={user}
          mandatory={false}
          onCompleted={(updated) => {
            onUserUpdated(updated);
            setProfileModalOpen(false);
            setCancelFeedback('Tus datos de registro y consentimiento informado fueron guardados.');
          }}
          onClose={() => setProfileModalOpen(false)}
        />
        <InformedConsentModal
          open={consentViewerOpen}
          versions={user.consentVersions}
          data={{
            fullName: user.fullName,
            documentType: user.documentType || 'C.C.',
            documentId: user.documentId || '',
            documentIssuePlace: user.documentIssuePlace || '',
            birthDate: user.birthDate || '',
            age: user.age ?? '',
            email: user.email,
            phone: user.phone || '',
            eps: user.eps || '',
            bloodType: user.bloodType || '',
            medicalConditions: user.medicalConditions || '',
            emergencyContactName: user.emergencyContactName || '',
            emergencyPhone: user.emergencyPhone || '',
            city: user.city,
            signatureDataUrl: user.consentSignatureDataUrl,
            signedDateLabel: user.consentAcceptedAt
              ? new Intl.DateTimeFormat('es-CO', {
                  year: 'numeric',
                  month: 'long',
                  day: '2-digit',
                }).format(new Date(user.consentAcceptedAt))
              : undefined,
          }}
          onClose={() => setConsentViewerOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
      <div className="max-w-md mx-auto text-center space-y-2.5">
        <div className="flex justify-center pb-1">
          <BrandWordmark alt="Nariño Tribu" className="h-11 sm:h-12" />
        </div>
        <p className="text-xs font-mono text-[#EAB344]">Portal de la comunidad</p>
        <h1 className="font-display text-3xl font-bold text-[#F3EFE6]">
          {mode === 'login' ? 'Ingresar a Nariño Tribu' : 'Unirse a la Tribu'}
        </h1>
        <p className="text-sm text-[#9AA59F]">
          {mode === 'login'
            ? 'Consulta tus pases QR de expedición, historial de pedidos y participa en el foro.'
            : 'Crea tu perfil de caminante para guardar tus pases QR y recibir anuncios de temporada.'}
        </p>
      </div>

      {/* Mode switcher */}
      <div className="max-w-md mx-auto grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#121715] border border-[#F3EFE6]/10">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setErrors({});
          }}
          aria-pressed={mode === 'login'}
          className={`py-2.5 text-xs font-semibold rounded-lg transition-colors ${
            mode === 'login' ? 'bg-[#D99B26] text-[#0B0E0D]' : 'text-[#9AA59F] hover:text-[#F3EFE6]'
          }`}
        >
          Iniciar sesión
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setErrors({});
          }}
          aria-pressed={mode === 'register'}
          className={`py-2.5 text-xs font-semibold rounded-lg transition-colors ${
            mode === 'register' ? 'bg-[#D99B26] text-[#0B0E0D]' : 'text-[#9AA59F] hover:text-[#F3EFE6]'
          }`}
        >
          Crear cuenta
        </button>
      </div>

      <div className="w-full mx-auto rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-center lg:items-start">
        <aside
          data-testid={mode === 'login' ? 'login-welcome-mascot' : 'register-welcome-mascot'}
          aria-label="Bienvenida de Nariño Tribu"
          className="lg:col-span-5 flex flex-col items-center text-center pb-6 lg:pb-0 lg:pr-8 lg:pt-2 border-b lg:border-b-0 lg:border-r border-[#F3EFE6]/10 select-none"
        >
          <div
            data-testid={mode === 'login' ? 'login-welcome-speech' : 'register-welcome-speech'}
            className="relative mb-3 max-w-[260px] sm:max-w-[280px] rounded-xl border border-[#D99B26]/40 bg-[#262417] px-4 py-2.5 shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
          >
            <p className="font-display text-xs sm:text-sm font-bold tracking-wide text-[#F3EFE6] uppercase leading-snug">
              {mode === 'login'
                ? 'LISTO PARA UNA NUEVA AVENTURA CON LA TRIBU.'
                : 'BIENVENIDO A LA TRIBU'}
            </p>
            <span
              aria-hidden="true"
              className="absolute left-1/2 -bottom-2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 bg-[#262417] border-r border-b border-[#D99B26]/40"
            />
          </div>

          <img
            src={
              mode === 'login'
                ? '/assets/aistudio/Gu_a_aventurera_Nari_o_Tribu_e0ca8e1f.png'
                : '/assets/aistudio/Ni_o_Andino_con_Poncho_Colorido_def3a32c.png'
            }
            alt={
              mode === 'login'
                ? 'Líder de expedición aventurera de Nariño Tribu diciendo LISTO PARA UNA NUEVA AVENTURA CON LA TRIBU.'
                : 'Caminante andino con poncho de Nariño Tribu diciendo BIENVENIDO A LA TRIBU'
            }
            referrerPolicy="no-referrer"
            className="w-44 sm:w-52 lg:w-64 h-auto max-h-[240px] sm:max-h-[280px] lg:max-h-[310px] object-contain drop-shadow-[0_16px_28px_rgba(0,0,0,0.55)]"
          />

          {mode === 'register' && firstTripDiscountPercent > 0 && (
            <div
              data-testid="register-first-trip-teaser"
              className="mt-4 w-full text-left rounded-xl border border-[#D99B26]/40 bg-[#D99B26]/10 px-4 py-3 flex items-start gap-3"
            >
              <Gift className="w-4 h-4 text-[#EAB344] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs text-[#F3EFE6] leading-relaxed">
                Al registrarte recibes un{' '}
                <strong className="text-[#EAB344]">{firstTripDiscountPercent}% de descuento</strong>{' '}
                para tu primera salida con la tribu (válido únicamente para tu cupo principal).
              </p>
            </div>
          )}
        </aside>

        <div className="lg:col-span-7 space-y-5">
          {/* Google Sign-In */}
          <button
            type="button"
            data-testid="google-signin-btn"
            onClick={handleGoogleSignIn}
            disabled={googleBusy || submitting}
            className="w-full py-2.5 px-4 rounded-lg border border-[#F3EFE6]/20 bg-[#F3EFE6] text-[#0B0E0D] text-sm font-semibold hover:bg-white disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29a12 12 0 0 0 0 10.78l4-3.1z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.59 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1c.94-2.84 3.59-4.95 6.71-4.95z"
              />
            </svg>
            <span>{googleBusy ? 'Conectando con Google...' : 'Continuar con Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] font-mono text-[#9AA59F]">
            <span className="h-px flex-1 bg-[#F3EFE6]/12" aria-hidden="true" />
            <span>o con correo y contraseña</span>
            <span className="h-px flex-1 bg-[#F3EFE6]/12" aria-hidden="true" />
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {errors.general && (
              <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2">
                {errors.general}
              </p>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Nombre completo
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Sofía Delgado"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                  {errors.fullName && <p className="text-xs text-red-400 mt-1">{errors.fullName}</p>}
                </div>

                <div>
                  <label htmlFor="auth-city" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                    Ciudad o municipio
                  </label>
                  <input
                    id="auth-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                Correo electrónico
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="caminante@correo.co"
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
              />
              {errors.email && <p className="text-xs text-red-400 mt-1">{errors.email}</p>}
            </div>

            <div>
              <label htmlFor="auth-pwd" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="auth-pwd"
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] pl-3.5 pr-11 py-2.5 text-sm text-[#F3EFE6]"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((p) => !p)}
                  aria-label={showPwd ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6]"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
              {errors.password && <p className="text-xs text-red-400 mt-1">{errors.password}</p>}
            </div>

            {mode === 'register' && (
              <div>
                <label htmlFor="auth-pwd2" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
                  Confirmar contraseña
                </label>
                <input
                  id="auth-pwd2"
                  type={showPwd ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repite tu contraseña"
                  className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
                />
                {errors.confirmPassword && (
                  <p className="text-xs text-red-400 mt-1">{errors.confirmPassword}</p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] disabled:opacity-60 transition-colors"
            >
              {submitting
                ? 'Verificando...'
                : mode === 'login'
                ? 'Ingresar'
                : 'Crear cuenta en la Tribu'}
            </button>
          </form>

          <div className="pt-4 border-t border-[#F3EFE6]/10 space-y-2.5">
            <p className="text-xs text-[#9AA59F] text-center">
              ¿Quieres probar el portal con un pase QR de ejemplo?
            </p>
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={submitting || googleBusy}
              className="w-full py-2.5 px-4 rounded-lg border border-[#F3EFE6]/15 bg-[#181F1C] text-xs font-semibold text-[#F3EFE6] hover:border-[#D99B26]/60 hover:text-[#EAB344] transition-colors"
            >
              Entrar con cuenta de demostración
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="w-full py-2 px-4 rounded-lg text-xs font-mono text-[#9AA59F] hover:text-[#EAB344] transition-colors flex items-center justify-center gap-1.5"
            >
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              Acceso Administrador
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
