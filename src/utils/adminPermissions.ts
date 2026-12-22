import type {
  AdminAccount,
  AdminPermissions,
  AdminRole,
  AdminTabId,
  StaffAccessRequestRole,
} from '../types/tribu';

export const PRIMARY_ADMIN_EMAIL = 'santiago11franco11@gmail.com';

export const ALL_ADMIN_TABS: AdminTabId[] = [
  'finanzas',
  'escaner',
  'analitica',
  'soporte',
  'datos',
  'viajes',
  'guias',
  'tienda',
  'comunidad',
  'territorio',
  'marca',
  'seguridad',
];

export function isValidAdminRole(value: unknown): value is AdminRole {
  return (
    value === 'principal' ||
    value === 'sub_principal' ||
    value === 'guia'
  );
}

export function getAdminRoleLabel(role: AdminRole): string {
  switch (role) {
    case 'principal':
      return 'Administrador Principal';
    case 'sub_principal':
      return 'Sub-Principal';
    case 'editor':
    case 'guia':
      return 'Líder de Expedición';
  }
}

export function getAdminRoleOptionLabel(role: AdminRole): string {
  switch (role) {
    case 'principal':
      return 'Administrador Principal (Derecho total)';
    case 'sub_principal':
      return 'Sub-Principal';
    case 'editor':
    case 'guia':
      return 'Líder de Expedición (Perfil, base de datos y Escáner QR)';
  }
}

export function getAdminRoleSummary(role: AdminRole): string {
  switch (role) {
    case 'principal':
      return 'Derecho total sobre toda la plataforma: finanzas, contenido, bloqueo por cédula, invitaciones de cargo y configuración completa.';
    case 'sub_principal':
      return 'Gestión completa de la operación, descarga del listado de asistentes en Excel y seguimiento de reservas sin modificar cargos ni bloqueos de cédula.';
    case 'editor':
    case 'guia':
      return 'Acceso exclusivo a 3 secciones: Escáner QR de asistencia, Base de datos (solo consulta/Excel para verificar asistencia) y su propio perfil de Líder de Expedición.';
  }
}

/**
 * Normalizes a document / cédula string for consistent blocking and comparisons.
 */
export function normalizeBlockedDocumentId(value: string): string {
  return String(value || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * Guarantees that the founding primary admin email ALWAYS exists as an immutable
 * active `principal`, migrates any legacy `editor` role safely to `guia`, and
 * preserves authorized co-principal accounts with full access ("Derecho total").
 */
export function normalizeAdminAccounts(
  rawAccounts: unknown,
  legacyEmails?: unknown,
  primaryEmail: string = PRIMARY_ADMIN_EMAIL
): AdminAccount[] {
  const cleanPrimary = primaryEmail.trim().toLowerCase();
  const byEmail = new Map<string, AdminAccount>();

  if (Array.isArray(rawAccounts)) {
    for (const entry of rawAccounts) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const email = String(item.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;

      const isPrimary = email === cleanPrimary;
      const rawRole = item.role;
      let role: AdminRole;
      if (isPrimary) {
        role = 'principal';
      } else if (rawRole === 'principal' || rawRole === 'sub_principal' || rawRole === 'guia') {
        role = rawRole;
      } else if (rawRole === 'editor') {
        // Legacy migration: Colaborador / Editor role was retired in favor of Guía
        role = 'guia';
      } else {
        role = 'sub_principal';
      }

      const fullName =
        typeof item.fullName === 'string' && item.fullName.trim()
          ? item.fullName.trim().slice(0, 80)
          : isPrimary
          ? 'Administrador Principal'
          : email.split('@')[0];

      const linkedGuideId =
        role === 'guia' &&
        typeof item.linkedGuideId === 'string' &&
        item.linkedGuideId.trim()
          ? item.linkedGuideId.trim().slice(0, 80)
          : null;

      byEmail.set(email, {
        email,
        fullName,
        role,
        active: isPrimary ? true : item.active !== false,
        linkedGuideId,
        hasPassword: Boolean(item.hasPassword),
        addedAt:
          typeof item.addedAt === 'string' && item.addedAt.trim()
            ? item.addedAt
            : new Date().toISOString(),
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
      });
    }
  }

  // Migrate any legacy adminEmails not yet present in adminAccounts
  if (Array.isArray(legacyEmails)) {
    for (const rawEmail of legacyEmails) {
      if (typeof rawEmail !== 'string') continue;
      const email = rawEmail.trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      if (byEmail.has(email)) continue;
      const isPrimary = email === cleanPrimary;
      byEmail.set(email, {
        email,
        fullName: isPrimary ? 'Administrador Principal' : email.split('@')[0],
        role: isPrimary ? 'principal' : 'sub_principal',
        active: true,
        linkedGuideId: null,
        hasPassword: false,
        addedAt: new Date().toISOString(),
      });
    }
  }

  // Always enforce the immutable founding primary admin record
  const existingPrimary = byEmail.get(cleanPrimary);
  byEmail.set(cleanPrimary, {
    email: cleanPrimary,
    fullName: existingPrimary?.fullName || 'Administrador Principal',
    role: 'principal',
    active: true,
    linkedGuideId: existingPrimary?.linkedGuideId ?? null,
    hasPassword: existingPrimary?.hasPassword ?? false,
    addedAt: existingPrimary?.addedAt || new Date().toISOString(),
    updatedAt: existingPrimary?.updatedAt,
  });

  // Sort: founding primary first, then other principals, sub_principals, guides, alphabetically
  const roleOrder: Record<AdminRole, number> = {
    principal: 0,
    sub_principal: 1,
    editor: 2,
    guia: 3,
  };

  return Array.from(byEmail.values()).sort((a, b) => {
    const aIsFounder = a.email === cleanPrimary ? 0 : 1;
    const bIsFounder = b.email === cleanPrimary ? 0 : 1;
    if (aIsFounder !== bIsFounder) return aIsFounder - bIsFounder;
    const diff = roleOrder[a.role] - roleOrder[b.role];
    if (diff !== 0) return diff;
    return a.email.localeCompare(b.email);
  });
}

export function getAdminPermissions(role: AdminRole): AdminPermissions {
  const isPrincipal = role === 'principal';
  const isSubPrincipal = role === 'sub_principal';
  // Treat any legacy 'editor' identically to 'guia'
  const isGuide = role === 'guia' || role === 'editor';
  const isEditor = false;
  const isLeader = isPrincipal || isSubPrincipal;

  return {
    role: isGuide ? 'guia' : role,
    isPrincipal,
    isSubPrincipal,
    isEditor,
    isGuide,
    // ONLY Principal (Derecho total) can invite/activate/deactivate/assign/remove profiles & block cédulas
    canManageStaff: isPrincipal,
    // Guides CANNOT see Payments or Analytics
    canViewPayments: isLeader,
    canViewAnalytics: isLeader,
    // Support chat is visible to Principal/Sub-Principal; hidden from Guides
    canViewSupport: isLeader,
    canEditSupportWhatsapp: isLeader,
    // Database: Guides can ONLY view event databases, open QR, and download Excel (no modify, no archive, no Sheets)
    canViewDatabase: true,
    canExportEventExcel: true,
    canModifyDatabase: isLeader,
    canArchiveDatabase: isLeader,
    // Expeditions / Events: hidden from Guides
    canManageExpeditions: isLeader,
    // Guides: Principal/Sub-Principal manage all guides; Guide edits ONLY their own guide profile
    canManageAllGuides: isLeader,
    canEditOwnGuideOnly: isGuide,
    canDeleteGuides: isLeader,
    // Store: hidden from Guides
    canManageProducts: isLeader,
    canDeleteProducts: isLeader,
    // Community: hidden from Guides
    canViewCommunity: isLeader,
    canPinCommunity: isLeader,
    canEditCommunity: isLeader,
    canDeleteCommunity: isLeader,
    // Brand / Background / About / Territory: hidden from Guides
    canViewBrand: isLeader,
    canEditBrand: isLeader,
    // Uploads: Guides only upload their own guide photo via dedicated endpoint
    canUploadMedia: isLeader,
    canDeleteMedia: isLeader,
    // Seguridad tab is hidden from Guides — strictly only Principal & Sub-Principal
    canChangeOwnPassword: isLeader,
    // All staff roles (including Guides) can scan QR passes to confirm arrival
    canScanQrCheckIn: true,
  };
}

export function getVisibleAdminTabs(role: AdminRole): AdminTabId[] {
  const perms = getAdminPermissions(role);
  return ALL_ADMIN_TABS.filter((tab) => {
    switch (tab) {
      case 'finanzas':
        return perms.canViewPayments;
      case 'escaner':
        return perms.canScanQrCheckIn;
      case 'analitica':
        return perms.canViewAnalytics;
      case 'soporte':
        return perms.canViewSupport;
      case 'datos':
        return perms.canViewDatabase;
      case 'viajes':
        return perms.canManageExpeditions;
      case 'guias':
        return perms.canManageAllGuides || perms.canEditOwnGuideOnly;
      case 'tienda':
        return perms.canManageProducts;
      case 'comunidad':
        return perms.canViewCommunity;
      case 'territorio':
      case 'marca':
        return perms.canViewBrand;
      case 'seguridad':
        return perms.canChangeOwnPassword;
    }
  });
}

export function getDefaultAdminTab(role: AdminRole): AdminTabId {
  if (role === 'guia' || role === 'editor') return 'escaner';
  return 'finanzas';
}

export function canManageStaffAccount(params: {
  actorRole: AdminRole;
  actorEmail?: string;
  targetEmail: string;
  action: 'create' | 'update' | 'toggle_active' | 'delete';
  nextRole?: AdminRole;
  primaryEmail?: string;
}): { allowed: boolean; reason?: string } {
  const primary = (params.primaryEmail || PRIMARY_ADMIN_EMAIL).trim().toLowerCase();
  const target = params.targetEmail.trim().toLowerCase();
  const actor = (params.actorEmail || '').trim().toLowerCase();

  if (params.actorRole !== 'principal') {
    return {
      allowed: false,
      reason:
        'Solo un Administrador Principal con derecho total puede invitar, activar, desactivar o modificar cargos del equipo.',
    };
  }

  if (target === primary) {
    return {
      allowed: false,
      reason:
        'El Administrador Principal fundador es permanente y no puede ser removido, degradado ni desactivado de ninguna forma.',
    };
  }

  if (
    actor &&
    target === actor &&
    (params.action === 'delete' ||
      params.action === 'toggle_active' ||
      (params.nextRole && params.nextRole !== 'principal'))
  ) {
    return {
      allowed: false,
      reason:
        'No puedes desactivar, eliminar ni reducir el nivel de tu propia cuenta de Administrador Principal.',
    };
  }

  return { allowed: true };
}

export function validateStaffAccessRequestInput(input: {
  requestedRole?: unknown;
  message?: unknown;
}):
  | { ok: true; requestedRole: StaffAccessRequestRole; message: string }
  | { ok: false; error: string } {
  const rawRole = input.requestedRole === undefined || input.requestedRole === ''
    ? 'guia'
    : input.requestedRole;
  if (rawRole !== 'guia' && rawRole !== 'sub_principal' && rawRole !== 'principal') {
    return {
      ok: false,
      error: 'Selecciona un cargo válido: Líder de Expedición, Sub-Principal o Administrador Principal.',
    };
  }
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (message.length > 400) {
    return {
      ok: false,
      error: 'El mensaje no puede superar 400 caracteres.',
    };
  }
  return {
    ok: true,
    requestedRole: rawRole,
    message,
  };
}

export function canEditGuideProfile(params: {
  actorRole: AdminRole;
  linkedGuideId?: string | null;
  targetGuideId: string;
}): boolean {
  if (params.actorRole === 'principal' || params.actorRole === 'sub_principal') {
    return true;
  }
  return Boolean(params.linkedGuideId && params.linkedGuideId === params.targetGuideId);
}

/**
 * Checks whether a PUT /api/admin/posts/:id payload attempts ONLY to pin/unpin
 * without editing title, category, author, excerpt, body, or media.
 */
export function isPinOnlyPostUpdate(payload: Record<string, unknown> | null | undefined): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const keys = Object.keys(payload).filter((k) => payload[k] !== undefined);
  if (keys.length === 0) return false;
  return keys.every((k) => k === 'pinned') && typeof payload.pinned === 'boolean';
}
