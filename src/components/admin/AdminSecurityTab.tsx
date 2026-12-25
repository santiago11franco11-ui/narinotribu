import { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MailCheck,
  Power,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { tribuApi } from '../../utils/api';
import {
  getAdminRoleLabel,
  getAdminRoleOptionLabel,
  getAdminRoleSummary,
} from '../../utils/adminPermissions';
import type {
  AdminAccount,
  AdminRole,
  Guide,
  MemberUser,
  SecurityEmailNotification,
  StaffInvitation,
  StaffInvitationRole,
} from '../../types/tribu';

interface AdminSecurityTabProps {
  adminAccounts: AdminAccount[];
  registeredUsers?: MemberUser[];
  staffInvitations?: StaffInvitation[];
  primaryAdminEmail: string;
  currentAdminRole: AdminRole;
  currentAdminEmail: string;
  guides: Guide[];
  hasOwnPassword: boolean;
  securityNotifications: SecurityEmailNotification[];
  onAccountsUpdated: (
    accounts: AdminAccount[],
    emails: string[],
    meta?: { removedEmail?: string }
  ) => void;
  onInvitationsUpdated?: (invitations: StaffInvitation[]) => void;
  onPasswordUpdated: (payload: {
    hasOwnPassword: boolean;
    hasLocalPassword: boolean;
    securityNotifications: SecurityEmailNotification[];
  }) => void;
  onNotificationsUpdated: (notifications: SecurityEmailNotification[]) => void;
}

export function AdminSecurityTab({
  adminAccounts,
  registeredUsers = [],
  staffInvitations = [],
  primaryAdminEmail,
  currentAdminRole,
  currentAdminEmail,
  guides,
  hasOwnPassword,
  securityNotifications,
  onAccountsUpdated,
  onInvitationsUpdated,
  onPasswordUpdated,
  onNotificationsUpdated,
}: AdminSecurityTabProps) {
  const isPrincipal = currentAdminRole === 'principal';
  const isSubPrincipal = currentAdminRole === 'sub_principal';
  const canViewRoster = isPrincipal || isSubPrincipal;

  // Send role invitation to a registered email (Principal only)
  const [selectedSubscribedEmail, setSelectedSubscribedEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<StaffInvitationRole>('guia');
  const [newLinkedGuideId, setNewLinkedGuideId] = useState<string>('');
  const [newInviteMessage, setNewInviteMessage] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffActionKey, setStaffActionKey] = useState<string | null>(null);
  const [staffError, setStaffError] = useState('');
  const [staffSuccess, setStaffSuccess] = useState('');
  const [showInviteHistory, setShowInviteHistory] = useState(false);

  // Inline password set/reset for a staff member (Principal only)
  const [editingPwdEmail, setEditingPwdEmail] = useState<string | null>(null);
  const [staffResetPwd, setStaffResetPwd] = useState('');

  // Own password change with 2-step email verification (Principal & Sub-Principal)
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeSentInfo, setCodeSentInfo] = useState<{
    toEmail: string;
    deliveryMode: 'email' | 'preview';
    expiresInMinutes: number;
    previewCode?: string;
    subject: string;
    body: string;
  } | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  const existingStaffEmails = new Set(
    adminAccounts.filter((a) => a.active).map((a) => a.email.toLowerCase())
  );
  const eligibleSubscribedUsers = registeredUsers.filter(
    (u) => u.email && !existingStaffEmails.has(u.email.toLowerCase())
  );
  const pendingInvitations = staffInvitations.filter((inv) => inv.status === 'pending');
  const resolvedInvitations = staffInvitations.filter((inv) => inv.status !== 'pending');

  const handleSelectSubscribedUser = (emailValue: string) => {
    setSelectedSubscribedEmail(emailValue);
    if (!emailValue) return;
    const found = registeredUsers.find(
      (u) => u.email.toLowerCase() === emailValue.toLowerCase()
    );
    if (found) {
      setNewEmail(found.email);
      setNewFullName(found.fullName || '');
    }
  };

  const handleSendInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    setStaffSuccess('');
    const clean = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setStaffError('Ingresa o selecciona un correo electrónico inscrito válido.');
      return;
    }

    setStaffBusy(true);
    try {
      const res = await tribuApi.adminSendStaffInvitation({
        email: clean,
        fullName: newFullName.trim() || undefined,
        role: newRole,
        linkedGuideId: newRole === 'guia' ? newLinkedGuideId || null : null,
        message: newInviteMessage.trim() || undefined,
      });
      onInvitationsUpdated?.(res.staffInvitations);
      setSelectedSubscribedEmail('');
      setNewEmail('');
      setNewFullName('');
      setNewLinkedGuideId('');
      setNewInviteMessage('');
      setStaffSuccess(
        `Invitación enviada al perfil de ${clean} para el cargo de ${getAdminRoleOptionLabel(newRole)}. La persona podrá aceptarla o rechazarla desde su perfil.`
      );
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo enviar la invitación.');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleCancelInvitation = async (inv: StaffInvitation) => {
    setStaffError('');
    setStaffSuccess('');
    setStaffActionKey(`cancel-inv:${inv.id}`);
    try {
      const res = await tribuApi.adminCancelStaffInvitation(inv.id);
      onInvitationsUpdated?.(res.staffInvitations);
      setStaffSuccess(`Invitación pendiente para ${inv.email} cancelada.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo cancelar la invitación.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleToggleActive = async (account: AdminAccount) => {
    setStaffError('');
    setStaffSuccess('');
    setStaffActionKey(`toggle:${account.email}`);
    try {
      const nextActive = !account.active;
      const res = await tribuApi.adminUpdateStaffAccount(account.email, {
        active: nextActive,
      });
      onAccountsUpdated(res.adminAccounts, res.adminEmails);
      setStaffSuccess(
        nextActive
          ? `Perfil de ${account.email} activado correctamente.`
          : `Perfil de ${account.email} desactivado. Su acceso quedó suspendido de inmediato.`
      );
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo cambiar el estado del perfil.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleChangeRole = async (account: AdminAccount, nextRole: AdminRole) => {
    setStaffError('');
    setStaffSuccess('');
    setStaffActionKey(`role:${account.email}`);
    try {
      const res = await tribuApi.adminUpdateStaffAccount(account.email, {
        role: nextRole,
        linkedGuideId: nextRole === 'guia' ? account.linkedGuideId ?? null : null,
      });
      onAccountsUpdated(res.adminAccounts, res.adminEmails);
      setStaffSuccess(
        nextRole === 'principal'
          ? `${account.email} ahora tiene Administrador Principal (Derecho total) sobre toda la página.`
          : `Cargo de ${account.email} actualizado a ${getAdminRoleOptionLabel(nextRole)}.`
      );
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo actualizar el cargo.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleChangeLinkedGuide = async (account: AdminAccount, guideId: string) => {
    setStaffError('');
    setStaffSuccess('');
    setStaffActionKey(`guide:${account.email}`);
    try {
      const res = await tribuApi.adminUpdateStaffAccount(account.email, {
        linkedGuideId: guideId || null,
      });
      onAccountsUpdated(res.adminAccounts, res.adminEmails);
      setStaffSuccess(`Perfil de líder de expedición vinculado actualizado para ${account.email}.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo vincular el perfil de líder de expedición.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleSetStaffPassword = async (email: string) => {
    setStaffError('');
    setStaffSuccess('');
    if (staffResetPwd.trim().length < 8) {
      setStaffError('La contraseña asignada debe tener al menos 8 caracteres.');
      return;
    }
    setStaffActionKey(`pwd:${email}`);
    try {
      const res = await tribuApi.adminUpdateStaffAccount(email, {
        initialPassword: staffResetPwd.trim(),
      });
      onAccountsUpdated(res.adminAccounts, res.adminEmails);
      setEditingPwdEmail(null);
      setStaffResetPwd('');
      setStaffSuccess(
        `Contraseña de acceso configurada para ${email}. Ya puede ingresar con su correo y clave.`
      );
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo asignar la contraseña.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleRemoveStaff = async (email: string) => {
    setStaffError('');
    setStaffSuccess('');
    setStaffActionKey(`remove:${email}`);
    try {
      const res = await tribuApi.adminRemoveAdminEmail(email);
      onAccountsUpdated(res.adminAccounts, res.adminEmails, { removedEmail: email });
      setStaffSuccess(`Acceso revocado y perfil eliminado para ${email}.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'No se pudo revocar el acceso.');
    } finally {
      setStaffActionKey(null);
    }
  };

  const handleRequestCode = async () => {
    setPwdError('');
    setPwdSuccess('');
    setCodeBusy(true);
    try {
      const res = await tribuApi.adminRequestPasswordCode();
      setCodeSentInfo({
        toEmail: res.toEmail,
        deliveryMode: res.deliveryMode,
        expiresInMinutes: res.expiresInMinutes,
        previewCode: res.notification.verificationCode,
        subject: res.notification.subject,
        body: res.notification.message,
      });
      onNotificationsUpdated(res.securityNotifications);
    } catch (err) {
      setPwdError(
        err instanceof Error
          ? err.message
          : 'No se pudo enviar el código de verificación a tu correo.'
      );
    } finally {
      setCodeBusy(false);
    }
  };

  const handleConfirmPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    const cleanCode = verificationCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setPwdError(
        'Ingresa el código de 6 dígitos enviado a tu correo electrónico antes de guardar.'
      );
      return;
    }
    if (newPassword.length < 8) {
      setPwdError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Las contraseñas no coinciden.');
      return;
    }

    setPwdBusy(true);
    try {
      const res = await tribuApi.adminConfirmPasswordChange({
        password: newPassword,
        confirmPassword,
        verificationCode: cleanCode,
      });
      setNewPassword('');
      setConfirmPassword('');
      setVerificationCode('');
      setCodeSentInfo(null);
      onPasswordUpdated({
        hasOwnPassword: res.hasOwnPassword,
        hasLocalPassword: res.hasLocalPassword,
        securityNotifications: res.securityNotifications,
      });
      setPwdSuccess(
        `Tu contraseña se actualizó y enviamos un correo de notificación a ${currentAdminEmail}.`
      );
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'No se pudo verificar el código o cambiar la contraseña.'
      );
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div
      data-testid="admin-security-tab"
      className={
        canViewRoster
          ? 'grid grid-cols-1 xl:grid-cols-12 gap-6 items-start'
          : 'max-w-2xl space-y-6'
      }
    >
      {/* CARD 1: Team & Roles Management (Principal: Full CRUD + Requests Inbox | Sub-Principal: Read-only | Editor: Hidden) */}
      {canViewRoster && (
        <section
          data-testid={isPrincipal ? 'admin-staff-manager' : 'admin-staff-readonly'}
          className="xl:col-span-7 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-5"
        >
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#3E9E6E] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Jerarquía y perfiles del panel
            </p>
            <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
              Equipo autorizado ({adminAccounts.length})
            </h2>
            <p className="text-xs text-[#9AA59F] leading-relaxed">
              {isPrincipal
                ? 'Escoge un correo inscrito y envíale una invitación directa a su perfil para ocupar el cargo de Líder de Expedición, Sub-Principal o Administrador Principal (Derecho total). La persona decidirá si acepta o rechaza.'
                : 'Vista de consulta del equipo autorizado. Solo un Administrador Principal con derecho total puede enviar invitaciones, activar, desactivar o modificar perfiles.'}
            </p>
          </div>

          {/* Sent Role Invitations Inbox (Principal ONLY) */}
          {isPrincipal && (
            <div
              data-testid="staff-invitations-inbox"
              className={`rounded-xl border p-4 space-y-3 ${
                pendingInvitations.length > 0
                  ? 'border-[#D99B26]/55 bg-[#D99B26]/8'
                  : 'border-[#F3EFE6]/10 bg-[#0B0E0D]/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#F3EFE6] flex items-center gap-1.5">
                  <BellRing
                    className={`w-4 h-4 ${
                      pendingInvitations.length > 0 ? 'text-[#EAB344]' : 'text-[#9AA59F]'
                    }`}
                    aria-hidden="true"
                  />
                  Invitaciones enviadas
                  {pendingInvitations.length > 0 && (
                    <span
                      data-testid="staff-invitations-pending-count"
                      className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#D99B26] text-[#0B0E0D] font-mono text-[10px] font-bold"
                    >
                      {pendingInvitations.length} pendiente{pendingInvitations.length === 1 ? '' : 's'}
                    </span>
                  )}
                </p>

                {resolvedInvitations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowInviteHistory((v) => !v)}
                    className="text-[11px] font-mono text-[#9AA59F] hover:text-[#EAB344] underline-offset-2 hover:underline"
                  >
                    {showInviteHistory
                      ? 'Ocultar historial'
                      : `Ver historial (${resolvedInvitations.length})`}
                  </button>
                )}
              </div>

              {pendingInvitations.length === 0 ? (
                <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                  No hay invitaciones pendientes de respuesta. Cuando invites a un correo inscrito, le llegará una notificación directa en su perfil de Mi Tribu para aceptar o rechazar el cargo.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {pendingInvitations.map((inv) => {
                    const isInvBusy = staffActionKey === `cancel-inv:${inv.id}`;
                    return (
                      <li
                        key={inv.id}
                        data-testid={`staff-invitation-card-${inv.email}`}
                        className="rounded-xl border border-[#D99B26]/35 bg-[#121715] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-[#F3EFE6]">
                            {inv.fullName}{' '}
                            <span className="font-mono font-normal text-[#9AA59F]">
                              · {inv.email}
                            </span>
                          </p>
                          <p className="text-[11px] text-[#EAB344]">
                            Cargo ofrecido: {getAdminRoleLabel(inv.role)} · Esperando respuesta en su perfil
                          </p>
                          {inv.message && (
                            <p className="text-[11px] text-[#9AA59F] truncate">
                              “{inv.message}”
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isInvBusy}
                          onClick={() => void handleCancelInvitation(inv)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-red-500/35 text-xs font-semibold text-red-300 hover:bg-red-500/15 disabled:opacity-60 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          {isInvBusy ? 'Cancelando...' : 'Cancelar'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {showInviteHistory && resolvedInvitations.length > 0 && (
                <ul className="space-y-1.5 pt-2 border-t border-[#F3EFE6]/10">
                  {resolvedInvitations.slice(0, 8).map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA59F] bg-[#0B0E0D]/60 rounded-lg px-3 py-2"
                    >
                      <span className="truncate">
                        <strong className="text-[#F3EFE6]">{item.fullName}</strong> ({item.email}) ·{' '}
                        {getAdminRoleLabel(item.role)}
                      </span>
                      <span
                        className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                          item.status === 'accepted'
                            ? 'border-[#3E9E6E]/40 text-[#3E9E6E]'
                            : item.status === 'rejected'
                            ? 'border-red-500/35 text-red-300'
                            : 'border-[#F3EFE6]/15 text-[#9AA59F]'
                        }`}
                      >
                        {item.status === 'accepted'
                          ? 'Aceptada'
                          : item.status === 'rejected'
                          ? 'Rechazada'
                          : 'Cancelada'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {isPrincipal && (
            <form
              onSubmit={handleSendInvitation}
              noValidate
              data-testid="staff-invite-form"
              className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-[#EAB344] flex items-center gap-1.5">
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Invitar usuario inscrito a un cargo
              </p>

              {/* Quick picker for existing registered member accounts */}
              {eligibleSubscribedUsers.length > 0 && (
                <div>
                  <label
                    htmlFor="staff-subscribed-user-select"
                    className="block text-[11px] text-[#9AA59F] mb-1"
                  >
                    Escoger correo inscrito (autocompleta correo y nombre)
                  </label>
                  <select
                    id="staff-subscribed-user-select"
                    data-testid="staff-subscribed-user-select"
                    value={selectedSubscribedEmail}
                    onChange={(e) => handleSelectSubscribedUser(e.target.value)}
                    className="w-full rounded-lg border border-[#D99B26]/30 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  >
                    <option value="">
                      — Elegir entre {eligibleSubscribedUsers.length} correos inscritos o escribir correo —
                    </option>
                    {eligibleSubscribedUsers.map((u) => (
                      <option key={u.id} value={u.email}>
                        {u.fullName} · {u.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="staff-new-email" className="block text-[11px] text-[#9AA59F] mb-1">
                    Correo electrónico *
                  </label>
                  <input
                    id="staff-new-email"
                    data-testid="staff-new-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => {
                      setNewEmail(e.target.value);
                      setSelectedSubscribedEmail('');
                    }}
                    placeholder="usuario@gmail.com"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                </div>
                <div>
                  <label htmlFor="staff-new-name" className="block text-[11px] text-[#9AA59F] mb-1">
                    Nombre visible
                  </label>
                  <input
                    id="staff-new-name"
                    data-testid="staff-new-name"
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Ej. Laura Benavides"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                </div>
                <div>
                  <label htmlFor="staff-new-role" className="block text-[11px] text-[#9AA59F] mb-1">
                    Cargo a invitar *
                  </label>
                  <select
                    id="staff-new-role"
                    data-testid="staff-new-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as StaffInvitationRole)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  >
                    <option value="guia">Líder de Expedición (Perfil, base de datos y Escáner QR)</option>
                    <option value="sub_principal">Sub-Principal</option>
                    <option value="principal">Administrador Principal (Derecho total)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="staff-invite-msg" className="block text-[11px] text-[#9AA59F] mb-1">
                    Mensaje para su perfil (opcional)
                  </label>
                  <input
                    id="staff-invite-msg"
                    data-testid="staff-invite-msg"
                    type="text"
                    maxLength={400}
                    value={newInviteMessage}
                    onChange={(e) => setNewInviteMessage(e.target.value)}
                    placeholder="Ej. Te invitamos a apoyar las salidas"
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  />
                </div>
              </div>

              {newRole === 'guia' && (
                <div>
                  <label htmlFor="staff-new-guide" className="block text-[11px] text-[#9AA59F] mb-1">
                    Perfil de líder de expedición vinculado (opcional — solo podrá editar este perfil)
                  </label>
                  <select
                    id="staff-new-guide"
                    data-testid="staff-new-guide"
                    value={newLinkedGuideId}
                    onChange={(e) => setNewLinkedGuideId(e.target.value)}
                    className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-2 text-xs text-[#F3EFE6]"
                  >
                    <option value="">Sin vincular aún (podrá crear 1 perfil propio)</option>
                    {guides.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} · {g.territory}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {newRole === 'principal' && (
                <p className="text-[11px] text-[#EAB344] bg-[#D99B26]/10 border border-[#D99B26]/35 rounded-lg px-3 py-2 leading-relaxed">
                  Al aceptar <strong>Administrador Principal (Derecho total)</strong>, esta cuenta podrá hacer todos los cambios de la plataforma al igual que el usuario principal. La cuenta fundadora ({primaryAdminEmail}) seguirá protegida.
                </p>
              )}

              <p className="text-[11px] text-[#9AA59F] leading-relaxed">
                {getAdminRoleSummary(newRole)}
              </p>

              <button
                type="submit"
                data-testid="staff-invite-btn"
                disabled={staffBusy}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {staffBusy ? 'Enviando invitación...' : 'Enviar invitación al perfil'}
              </button>
            </form>
          )}

          {staffError && (
            <p
              role="alert"
              className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2"
            >
              {staffError}
            </p>
          )}
          {staffSuccess && (
            <p className="text-xs text-[#3E9E6E] bg-[#181F1C] border border-[#3E9E6E]/40 rounded-lg px-3 py-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{staffSuccess}</span>
            </p>
          )}

          <ul className="space-y-3 pt-2 border-t border-[#F3EFE6]/10">
            {adminAccounts.map((acc) => {
              const isFounderRow =
                acc.email.toLowerCase() === primaryAdminEmail.toLowerCase();
              const isSelfRow =
                acc.email.toLowerCase() === currentAdminEmail.toLowerCase();
              const isFullPrincipal = acc.role === 'principal';
              const canEditRow = isPrincipal && !isFounderRow && !isSelfRow;
              const linkedGuide = acc.linkedGuideId
                ? guides.find((g) => g.id === acc.linkedGuideId)
                : null;
              const isBusyRow = staffActionKey?.endsWith(`:${acc.email}`) ?? false;

              return (
                <li
                  key={acc.email}
                  data-testid={`staff-row-${acc.email}`}
                  className={`rounded-xl border px-4 py-3.5 space-y-3 ${
                    isFullPrincipal
                      ? 'border-[#D99B26]/45 bg-[#D99B26]/5'
                      : acc.active
                      ? 'border-[#F3EFE6]/12 bg-[#0B0E0D]/80'
                      : 'border-red-500/25 bg-[#0B0E0D]/40 opacity-80'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#F3EFE6] truncate">
                          {acc.fullName || acc.email}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border ${
                            isFullPrincipal
                              ? 'border-[#D99B26]/50 bg-[#D99B26]/15 text-[#EAB344]'
                              : acc.role === 'sub_principal'
                              ? 'border-[#3E9E6E]/45 bg-[#3E9E6E]/15 text-[#3E9E6E]'
                              : acc.role === 'guia'
                              ? 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200'
                              : 'border-[#F3EFE6]/20 bg-[#181F1C] text-[#F3EFE6]'
                          }`}
                        >
                          {isFullPrincipal && <Crown className="w-3 h-3" aria-hidden="true" />}
                          {isFullPrincipal && !isFounderRow
                            ? 'Principal · Derecho total'
                            : getAdminRoleLabel(acc.role)}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                            acc.active
                              ? 'border-[#3E9E6E]/35 bg-[#3E9E6E]/10 text-[#3E9E6E]'
                              : 'border-red-500/35 bg-red-950/40 text-red-300'
                          }`}
                        >
                          {acc.active ? 'Activo' : 'Desactivado'}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-[#9AA59F] truncate">{acc.email}</p>
                      <p className="text-[11px] text-[#9AA59F]">
                        {isFounderRow
                          ? 'Propietario fundador · No puede ser desactivado, degradado ni eliminado'
                          : isFullPrincipal
                          ? `Derecho total activo · ${
                              acc.hasPassword
                                ? 'Clave propia configurada · Acceso con Google y correo'
                                : 'Acceso con Google (puedes asignar clave propia)'
                            }`
                          : acc.role === 'editor' || acc.role === 'guia'
                          ? `Líder de expedición vinculado: ${linkedGuide ? linkedGuide.name : 'Sin vincular'} · ${
                              acc.hasPassword ? 'Clave propia configurada' : 'Acceso con Google'
                            }`
                          : acc.hasPassword
                          ? 'Clave propia configurada · Acceso con Google y correo'
                          : 'Acceso con Google (puedes asignar clave propia)'}
                      </p>
                    </div>

                    {isFounderRow ? (
                      <span
                        data-testid="primary-admin-protected-badge"
                        className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#EAB344] px-2.5 py-1 rounded-md border border-[#D99B26]/40 bg-[#D99B26]/10 shrink-0"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        Protegido
                      </span>
                    ) : isSelfRow ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#3E9E6E] px-2.5 py-1 rounded-md border border-[#3E9E6E]/40 bg-[#3E9E6E]/10 shrink-0">
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Tu sesión actual
                      </span>
                    ) : (
                      canEditRow && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {acc.role !== 'principal' && (
                            <button
                              type="button"
                              disabled={isBusyRow}
                              data-testid={`staff-promote-principal-${acc.email}`}
                              onClick={() => void handleChangeRole(acc, 'principal')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D99B26]/55 bg-[#D99B26]/12 text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-50"
                            >
                              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                              Dar derecho total
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusyRow}
                            data-testid={`staff-toggle-${acc.email}`}
                            onClick={() => void handleToggleActive(acc)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
                              acc.active
                                ? 'border-amber-500/40 text-[#EAB344] hover:bg-amber-500/15'
                                : 'border-[#3E9E6E]/50 text-[#3E9E6E] hover:bg-[#3E9E6E]/15'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                            {acc.active ? 'Desactivar' : 'Activar'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusyRow}
                            onClick={() => {
                              setEditingPwdEmail(editingPwdEmail === acc.email ? null : acc.email);
                              setStaffResetPwd('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F3EFE6]/15 text-xs text-[#F3EFE6] hover:border-[#D99B26] disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            Clave
                          </button>

                          <button
                            type="button"
                            disabled={isBusyRow}
                            data-testid={`staff-remove-${acc.email}`}
                            onClick={() => void handleRemoveStaff(acc.email)}
                            aria-label={`Eliminar acceso de ${acc.email}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-500/15 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Eliminar
                          </button>
                        </div>
                      )
                    )}
                  </div>

                  {/* Role & Linked Guide inline selectors for Principal */}
                  {canEditRow && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#F3EFE6]/8">
                      <div>
                        <label
                          htmlFor={`staff-role-select-${acc.email}`}
                          className="block text-[10px] font-mono text-[#9AA59F] mb-1"
                        >
                          Cargo asignado
                        </label>
                        <select
                          id={`staff-role-select-${acc.email}`}
                          data-testid={`staff-role-${acc.email}`}
                          disabled={isBusyRow}
                          value={acc.role}
                          onChange={(e) =>
                            void handleChangeRole(acc, e.target.value as AdminRole)
                          }
                          className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-1.5 text-xs text-[#F3EFE6]"
                        >
                          <option value="principal">Administrador Principal (Derecho total)</option>
                          <option value="sub_principal">Sub-Principal</option>
                          <option value="guia">Líder de Expedición (Perfil, base de datos y Escáner QR)</option>
                        </select>
                      </div>

                      {(acc.role === 'guia' || acc.role === 'editor') && (
                        <div>
                          <label
                            htmlFor={`staff-guide-select-${acc.email}`}
                            className="block text-[10px] font-mono text-[#9AA59F] mb-1"
                          >
                            Perfil de líder de expedición asignado
                          </label>
                          <select
                            id={`staff-guide-select-${acc.email}`}
                            data-testid={`staff-guide-${acc.email}`}
                            disabled={isBusyRow}
                            value={acc.linkedGuideId || ''}
                            onChange={(e) => void handleChangeLinkedGuide(acc, e.target.value)}
                            className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-2.5 py-1.5 text-xs text-[#F3EFE6]"
                          >
                            <option value="">Sin vincular</option>
                            {guides.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Optional inline password assignment for Principal */}
                  {canEditRow && editingPwdEmail === acc.email && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#F3EFE6]/8">
                      <input
                        type="password"
                        value={staffResetPwd}
                        onChange={(e) => setStaffResetPwd(e.target.value)}
                        placeholder={`Nueva clave para ${acc.email} (mín. 8)`}
                        aria-label={`Asignar clave para ${acc.email}`}
                        className="flex-1 rounded-lg border border-[#F3EFE6]/15 bg-[#121715] px-3 py-1.5 text-xs text-[#F3EFE6]"
                      />
                      <button
                        type="button"
                        disabled={isBusyRow}
                        onClick={() => void handleSetStaffPassword(acc.email)}
                        className="px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] whitespace-nowrap"
                      >
                        Guardar clave
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* CARD 2: Own Password Change with Email Verification & Notification (ALL roles) */}
      <section
        data-testid="admin-own-password-card"
        className={
          canViewRoster
            ? 'xl:col-span-5 rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-5'
            : 'rounded-2xl border border-[#F3EFE6]/12 bg-[#121715] p-6 space-y-5'
        }
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-mono text-[#EAB344] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              Cambio de contraseña verificado
            </p>
            <span
              className={`text-[11px] font-mono px-2.5 py-0.5 rounded-md border ${
                hasOwnPassword
                  ? 'border-[#3E9E6E]/40 bg-[#3E9E6E]/10 text-[#3E9E6E]'
                  : 'border-[#D99B26]/40 bg-[#D99B26]/10 text-[#EAB344]'
              }`}
            >
              {hasOwnPassword ? 'Contraseña propia activa' : 'Sin contraseña local'}
            </span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
            Cambiar mi contraseña
          </h2>
          <p className="text-xs text-[#9AA59F] leading-relaxed">
            {!canViewRoster
              ? 'En Acceso y Seguridad solo puedes modificar tu propia contraseña. Para proteger tu cuenta, enviaremos un correo de verificación y una notificación de confirmación a tu correo.'
              : 'Para cambiar tu contraseña, solicita primero un código de verificación que se enviará a tu correo registrado. Al completar el cambio recibirás un correo de confirmación.'}
          </p>
        </div>

        {/* Account Email Display */}
        <div className="rounded-xl border border-[#F3EFE6]/10 bg-[#0B0E0D] px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#9AA59F]">Correo de verificación y notificación</p>
            <p
              data-testid="pwd-owner-email"
              className="text-sm font-mono text-[#F3EFE6] truncate flex items-center gap-1.5 mt-0.5"
            >
              <Mail className="w-3.5 h-3.5 text-[#EAB344] shrink-0" aria-hidden="true" />
              <span className="truncate">{currentAdminEmail}</span>
            </p>
          </div>
          <span className="text-[10px] font-mono text-[#3E9E6E] px-2 py-0.5 rounded border border-[#3E9E6E]/35 bg-[#3E9E6E]/10 shrink-0">
            <Shield className="w-3 h-3 inline mr-1" aria-hidden="true" />
            {getAdminRoleLabel(currentAdminRole)}
          </span>
        </div>

        {/* Step 1: Request Email Verification Code */}
        <div className="space-y-3">
          <button
            type="button"
            data-testid="pwd-request-code-btn"
            disabled={codeBusy}
            onClick={() => void handleRequestCode()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#D99B26]/55 bg-[#181F1C] text-xs font-semibold text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] disabled:opacity-60 transition-colors"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            {codeBusy
              ? 'Enviando correo de verificación...'
              : codeSentInfo
              ? 'Reenviar código de verificación a mi correo'
              : 'Paso 1: Enviar código de verificación a mi correo'}
          </button>

          {codeSentInfo && (
            <div
              data-testid="pwd-code-sent-banner"
              className="rounded-xl border border-[#3E9E6E]/45 bg-[#0B0E0D] p-4 space-y-2 text-xs"
            >
              <p className="font-semibold text-[#3E9E6E] flex items-center gap-1.5">
                <MailCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Correo de verificación enviado a {codeSentInfo.toEmail}
              </p>
              <p className="text-[#9AA59F] leading-relaxed">
                Revisa tu bandeja de entrada. El código expira en {codeSentInfo.expiresInMinutes}{' '}
                minutos.
              </p>
              {codeSentInfo.deliveryMode === 'preview' && codeSentInfo.previewCode && (
                <div className="rounded-lg border border-[#D99B26]/40 bg-[#121715] p-3 space-y-1">
                  <p className="text-[11px] text-[#9AA59F]">
                    Vista previa del correo enviado ({codeSentInfo.subject}):
                  </p>
                  <p className="text-xs text-[#F3EFE6]">
                    Código de verificación:{' '}
                    <strong
                      data-testid="pwd-preview-code"
                      className="font-mono text-base tracking-widest text-[#EAB344]"
                    >
                      {codeSentInfo.previewCode}
                    </strong>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Enter Code + New Password */}
        <form onSubmit={handleConfirmPasswordChange} noValidate className="space-y-4 pt-2 border-t border-[#F3EFE6]/10">
          <div>
            <label htmlFor="sec-verify-code" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
              Paso 2: Código de verificación (6 dígitos)
            </label>
            <input
              id="sec-verify-code"
              data-testid="pwd-verification-code-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              placeholder="Ej. 482910"
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm font-mono tracking-widest text-[#F3EFE6]"
            />
          </div>

          <div>
            <label htmlFor="sec-pwd" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
              Nueva contraseña (mín. 8 caracteres)
            </label>
            <div className="relative">
              <input
                id="sec-pwd"
                data-testid="pwd-new-input"
                type={showPwd ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                placeholder="Mínimo 8 caracteres"
                className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] pl-3.5 pr-11 py-2.5 text-sm text-[#F3EFE6]"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#9AA59F] hover:text-[#F3EFE6]"
              >
                {showPwd ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sec-pwd-confirm" className="block text-xs font-medium text-[#F3EFE6] mb-1.5">
              Confirmar nueva contraseña
            </label>
            <input
              id="sec-pwd-confirm"
              data-testid="pwd-confirm-input"
              type={showPwd ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              minLength={8}
              placeholder="Repite tu nueva contraseña"
              className="w-full rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] px-3.5 py-2.5 text-sm text-[#F3EFE6]"
            />
          </div>

          {pwdError && (
            <p
              role="alert"
              className="text-xs text-red-400 bg-red-950/40 border border-red-500/30 rounded-lg px-3 py-2"
            >
              {pwdError}
            </p>
          )}
          {pwdSuccess && (
            <p
              data-testid="pwd-change-success"
              className="text-xs text-[#3E9E6E] bg-[#181F1C] border border-[#3E9E6E]/40 rounded-lg px-3 py-2 flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{pwdSuccess}</span>
            </p>
          )}

          <button
            type="submit"
            data-testid="pwd-confirm-submit-btn"
            disabled={pwdBusy}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-xs font-semibold hover:bg-[#EAB344] disabled:opacity-60"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            {pwdBusy ? 'Verificando y guardando...' : 'Verificar código y cambiar contraseña'}
          </button>
        </form>

        {/* Recent Email Notifications Sent to Caller */}
        {securityNotifications.length > 0 && (
          <div
            data-testid="security-email-log"
            className="pt-4 border-t border-[#F3EFE6]/10 space-y-2.5"
          >
            <p className="text-[11px] font-mono text-[#9AA59F] flex items-center gap-1.5">
              <MailCheck className="w-3.5 h-3.5 text-[#3E9E6E]" aria-hidden="true" />
              Notificaciones recientes enviadas a {currentAdminEmail}
            </p>
            <ul className="space-y-2">
              {securityNotifications.slice(0, 4).map((note) => (
                <li
                  key={note.id}
                  className="rounded-lg border border-[#F3EFE6]/10 bg-[#0B0E0D]/80 px-3 py-2.5 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#F3EFE6] truncate">{note.subject}</span>
                    <span className="text-[10px] font-mono text-[#9AA59F] shrink-0">
                      {new Intl.DateTimeFormat('es-CO', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(note.sentAt))}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9AA59F] leading-relaxed">{note.message}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
