import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_ADMIN_TABS,
  PRIMARY_ADMIN_EMAIL,
  canEditGuideProfile,
  canManageStaffAccount,
  getAdminPermissions,
  getDefaultAdminTab,
  getVisibleAdminTabs,
  isPinOnlyPostUpdate,
  isValidAdminRole,
  normalizeAdminAccounts,
  normalizeBlockedDocumentId,
  validateStaffAccessRequestInput,
} from './adminPermissions';

test('normalizeAdminAccounts keeps immutable founding primary first, preserves co-principals, and migrates legacy editor to guia', () => {
  const normalized = normalizeAdminAccounts(
    [
      {
        email: PRIMARY_ADMIN_EMAIL,
        role: 'editor',
        active: false,
      },
      {
        email: 'segundo@gmail.com',
        role: 'principal',
        active: true,
      },
      {
        email: 'legado.editor@gmail.com',
        role: 'editor',
        active: true,
        linkedGuideId: 'guide-1',
      },
    ],
    ['legado@gmail.com'],
    PRIMARY_ADMIN_EMAIL
  );

  const primary = normalized.find((a) => a.email === PRIMARY_ADMIN_EMAIL);
  assert.ok(primary);
  assert.equal(primary.role, 'principal');
  assert.equal(primary.active, true);
  assert.equal(normalized[0].email, PRIMARY_ADMIN_EMAIL);

  const second = normalized.find((a) => a.email === 'segundo@gmail.com');
  assert.ok(second);
  assert.equal(second.role, 'principal');
  assert.equal(second.active, true);

  const legacy = normalized.find((a) => a.email === 'legado@gmail.com');
  assert.ok(legacy);
  assert.equal(legacy.role, 'sub_principal');
  assert.equal(legacy.active, true);

  const migratedGuide = normalized.find((a) => a.email === 'legado.editor@gmail.com');
  assert.ok(migratedGuide);
  assert.equal(migratedGuide.role, 'guia');
  assert.equal(migratedGuide.linkedGuideId, 'guide-1');
});

test('isValidAdminRole only accepts principal, sub_principal, and guia (editor removed)', () => {
  assert.equal(isValidAdminRole('principal'), true);
  assert.equal(isValidAdminRole('sub_principal'), true);
  assert.equal(isValidAdminRole('guia'), true);
  assert.equal(isValidAdminRole('editor'), false);
});

test('canManageStaffAccount allows granting principal full access while protecting founder and preventing self-lockout', () => {
  assert.equal(
    canManageStaffAccount({
      actorRole: 'sub_principal',
      targetEmail: 'otro@gmail.com',
      action: 'create',
      nextRole: 'guia',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    false
  );
  assert.equal(
    canManageStaffAccount({
      actorRole: 'guia',
      targetEmail: 'otro@gmail.com',
      action: 'toggle_active',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    false
  );

  // Even a co-principal cannot remove/demote/deactivate the founding primary admin
  assert.equal(
    canManageStaffAccount({
      actorRole: 'principal',
      actorEmail: 'coprincipal@gmail.com',
      targetEmail: PRIMARY_ADMIN_EMAIL,
      action: 'delete',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    false
  );

  // A co-principal cannot deactivate, delete, or demote themselves
  assert.equal(
    canManageStaffAccount({
      actorRole: 'principal',
      actorEmail: 'coprincipal@gmail.com',
      targetEmail: 'coprincipal@gmail.com',
      action: 'toggle_active',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    false
  );
  assert.equal(
    canManageStaffAccount({
      actorRole: 'principal',
      actorEmail: 'coprincipal@gmail.com',
      targetEmail: 'coprincipal@gmail.com',
      action: 'update',
      nextRole: 'sub_principal',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    false
  );

  // Any principal (founder or co-admin) CAN grant full access or manage other roles
  assert.equal(
    canManageStaffAccount({
      actorRole: 'principal',
      actorEmail: PRIMARY_ADMIN_EMAIL,
      targetEmail: 'otro@gmail.com',
      action: 'create',
      nextRole: 'principal',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    true
  );
  assert.equal(
    canManageStaffAccount({
      actorRole: 'principal',
      actorEmail: 'coprincipal@gmail.com',
      targetEmail: 'sub@gmail.com',
      action: 'update',
      nextRole: 'guia',
      primaryEmail: PRIMARY_ADMIN_EMAIL,
    }).allowed,
    true
  );
});

test('validateStaffAccessRequestInput accepts guia, sub_principal, principal and rejects editor', () => {
  const defaultRole = validateStaffAccessRequestInput({ message: '  Soy guía local en Pasto  ' });
  assert.equal(defaultRole.ok, true);
  if (defaultRole.ok) {
    assert.equal(defaultRole.requestedRole, 'guia');
    assert.equal(defaultRole.message, 'Soy guía local en Pasto');
  }

  assert.equal(validateStaffAccessRequestInput({ requestedRole: 'sub_principal', message: '' }).ok, true);
  assert.equal(validateStaffAccessRequestInput({ requestedRole: 'principal', message: '' }).ok, true);
  assert.equal(validateStaffAccessRequestInput({ requestedRole: 'editor', message: '' }).ok, false);
  assert.equal(validateStaffAccessRequestInput({ requestedRole: 'guia', message: 'a'.repeat(401) }).ok, false);
});

test('getAdminPermissions and visible tabs match exact rules for principal, sub_principal, and guia', () => {
  const principalPerms = getAdminPermissions('principal');
  assert.equal(principalPerms.canManageStaff, true);
  assert.equal(principalPerms.canViewPayments, true);
  assert.equal(principalPerms.canViewAnalytics, true);
  assert.equal(principalPerms.canArchiveDatabase, true);
  assert.equal(principalPerms.canDeleteProducts, true);
  assert.equal(principalPerms.canEditBrand, true);
  assert.equal(principalPerms.canChangeOwnPassword, true);
  assert.deepEqual(getVisibleAdminTabs('principal'), ALL_ADMIN_TABS);
  assert.equal(getDefaultAdminTab('principal'), 'finanzas');

  const subPerms = getAdminPermissions('sub_principal');
  assert.equal(subPerms.canManageStaff, false);
  assert.equal(subPerms.canViewPayments, true);
  assert.equal(subPerms.canViewAnalytics, true);
  assert.equal(subPerms.canArchiveDatabase, true);
  assert.equal(subPerms.canExportEventExcel, true);
  assert.equal(subPerms.canDeleteProducts, true);
  assert.equal(subPerms.canEditBrand, true);
  assert.equal(subPerms.canChangeOwnPassword, true);
  assert.deepEqual(getVisibleAdminTabs('sub_principal'), ALL_ADMIN_TABS);

  // Guía exposes STRICTLY 3 tabs: escaner, datos, guias (seguridad hidden)
  const guiaPerms = getAdminPermissions('guia');
  assert.equal(guiaPerms.isGuide, true);
  assert.equal(guiaPerms.isEditor, false);
  assert.equal(guiaPerms.canScanQrCheckIn, true);
  assert.equal(guiaPerms.canViewDatabase, true);
  assert.equal(guiaPerms.canExportEventExcel, true);
  assert.equal(guiaPerms.canModifyDatabase, false);
  assert.equal(guiaPerms.canArchiveDatabase, false);
  assert.equal(guiaPerms.canEditOwnGuideOnly, true);
  assert.equal(guiaPerms.canManageAllGuides, false);
  assert.equal(guiaPerms.canDeleteGuides, false);
  assert.equal(guiaPerms.canChangeOwnPassword, false);
  assert.equal(guiaPerms.canManageStaff, false);
  assert.equal(guiaPerms.canViewPayments, false);
  assert.equal(guiaPerms.canViewAnalytics, false);
  assert.equal(guiaPerms.canViewSupport, false);
  assert.equal(guiaPerms.canManageExpeditions, false);
  assert.equal(guiaPerms.canManageProducts, false);
  assert.equal(guiaPerms.canViewCommunity, false);
  assert.equal(guiaPerms.canViewBrand, false);
  assert.equal(guiaPerms.canUploadMedia, false);

  assert.deepEqual(getVisibleAdminTabs('guia'), ['escaner', 'datos', 'guias']);
  assert.equal(getDefaultAdminTab('guia'), 'escaner');

  // Legacy 'editor' resolves to the exact same restricted tabs as 'guia'
  assert.deepEqual(getVisibleAdminTabs('editor'), ['escaner', 'datos', 'guias']);
  assert.equal(getDefaultAdminTab('editor'), 'escaner');
});

test('canEditGuideProfile restricts guia strictly to own linked guide', () => {
  assert.equal(
    canEditGuideProfile({ actorRole: 'principal', linkedGuideId: null, targetGuideId: 'guide-1' }),
    true
  );
  assert.equal(
    canEditGuideProfile({ actorRole: 'sub_principal', linkedGuideId: null, targetGuideId: 'guide-2' }),
    true
  );
  assert.equal(
    canEditGuideProfile({ actorRole: 'guia', linkedGuideId: 'guide-3', targetGuideId: 'guide-3' }),
    true
  );
  assert.equal(
    canEditGuideProfile({ actorRole: 'guia', linkedGuideId: 'guide-3', targetGuideId: 'guide-1' }),
    false
  );
  assert.equal(
    canEditGuideProfile({ actorRole: 'guia', linkedGuideId: null, targetGuideId: 'guide-1' }),
    false
  );
});

test('normalizeBlockedDocumentId strips separators and uppercases cédula consistently', () => {
  assert.equal(normalizeBlockedDocumentId('1.085.345.678'), '1085345678');
  assert.equal(normalizeBlockedDocumentId(' 1085-345 678 '), '1085345678');
  assert.equal(normalizeBlockedDocumentId('cc ab-123'), 'CCAB123');
});

test('isPinOnlyPostUpdate accepts only boolean pinned toggle and rejects content edits', () => {
  assert.equal(isPinOnlyPostUpdate({ pinned: true }), true);
  assert.equal(isPinOnlyPostUpdate({ pinned: false }), true);
  assert.equal(isPinOnlyPostUpdate({ pinned: true, title: 'Editado' }), false);
  assert.equal(isPinOnlyPostUpdate({ bodyText: 'Texto cambiado' }), false);
  assert.equal(isPinOnlyPostUpdate({}), false);
  assert.equal(isPinOnlyPostUpdate(null), false);
});
