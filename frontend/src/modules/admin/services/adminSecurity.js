import { panelFetch, useAdminAuth } from '@/modules/restaurant/api/client';

/**
 * Admin accounts and security: the sign-in steps (password change, 2FA), the signed-in admin's own
 * security settings, managing other admins, and the sign-in history. Every call throws on failure so a
 * screen never shows success for something the server refused.
 */
const ADMIN = { noMock: true, admin: true };
const STEP = { noMock: true, anonymous: true };

// --------------------------------------------------------------------- sign-in steps (before login)

export const signInSteps = {
  changePassword: (challenge_token, new_password) =>
    panelFetch('/v1/auth/admin/password', { ...STEP, method: 'POST', body: { challenge_token, new_password } }),
  startSetup: (challenge_token) => panelFetch('/v1/auth/admin/2fa/setup', { ...STEP, method: 'POST', body: { challenge_token } }),
  activate: (challenge_token, code) =>
    panelFetch('/v1/auth/admin/2fa/activate', { ...STEP, method: 'POST', body: { challenge_token, code } }),
  verify: (challenge_token, { code, recovery_code }) =>
    panelFetch('/v1/auth/admin/2fa/verify', { ...STEP, method: 'POST', body: { challenge_token, code, recovery_code } }),
};

// --------------------------------------------------------------------- permissions

export function hasPermission(session, permission) {
  if (!permission) return true;
  return Array.isArray(session?.permissions) && session.permissions.includes(permission);
}

export function useAdminPermission(permission) {
  return useAdminAuth((s) => hasPermission(s.session, permission));
}

export const ROLE_LABELS = { super_admin: 'Super admin', support: 'Support', finance: 'Finance' };

/** Keeps a new token from the server (after a password change or signing out other devices). */
function keepToken(res) {
  if (res?.access_token) useAdminAuth.getState().update({ access_token: res.access_token });
  return res;
}

// --------------------------------------------------------------------- the signed-in admin

export const adminSecurity = {
  /** Fresh role, permissions and 2FA state; the shell calls this so a role change shows up without signing out. */
  async refreshMe() {
    const me = await panelFetch('/v1/admin/me', ADMIN);
    useAdminAuth.getState().update({
      name: me.name,
      email: me.email,
      admin_role: me.admin_role,
      permissions: me.permissions,
      mfa_enabled: me.mfa_enabled,
      require_2fa: me.require_2fa,
    });
    return me;
  },
  roles: () => panelFetch('/v1/admin/roles', ADMIN),
  changePassword: async (current_password, new_password) =>
    keepToken(await panelFetch('/v1/admin/me/password', { ...ADMIN, method: 'POST', body: { current_password, new_password } })),
  startSetup: () => panelFetch('/v1/admin/me/2fa/setup', { ...ADMIN, method: 'POST' }),
  activate: (code) => panelFetch('/v1/admin/me/2fa/activate', { ...ADMIN, method: 'POST', body: { code } }),
  newRecoveryCodes: (code) => panelFetch('/v1/admin/me/2fa/recovery-codes', { ...ADMIN, method: 'POST', body: { code } }),
  disable2fa: (password, code) => panelFetch('/v1/admin/me/2fa/disable', { ...ADMIN, method: 'POST', body: { password, code } }),
  signOutOthers: async () => keepToken(await panelFetch('/v1/admin/me/sign-out-others', { ...ADMIN, method: 'POST' })),
  myLogins: (before) => panelFetch('/v1/admin/me/logins', { ...ADMIN, query: { before, limit: 50 } }),
  allLogins: ({ admin_id, outcome, before } = {}) =>
    panelFetch('/v1/admin/security/logins', { ...ADMIN, query: { admin_id, outcome, before, limit: 100 } }),

  // managing admins (super admins)
  listAdmins: () => panelFetch('/v1/admin/admins', ADMIN),
  createAdmin: (body) => panelFetch('/v1/admin/admins', { ...ADMIN, method: 'POST', body }),
  updateAdmin: (id, body) => panelFetch(`/v1/admin/admins/${id}`, { ...ADMIN, method: 'PATCH', body }),
  resetPassword: (id) => panelFetch(`/v1/admin/admins/${id}/reset-password`, { ...ADMIN, method: 'POST' }),
  reset2fa: (id) => panelFetch(`/v1/admin/admins/${id}/reset-2fa`, { ...ADMIN, method: 'POST' }),
  signOutAdmin: (id) => panelFetch(`/v1/admin/admins/${id}/sign-out`, { ...ADMIN, method: 'POST' }),
};

export function formatWhen(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const OUTCOME_LABELS = {
  success: 'Signed in',
  wrong_password: 'Wrong password',
  wrong_2fa: 'Wrong 2FA code',
  locked: 'Blocked: too many attempts',
  inactive: 'Account switched off',
  password_changed: 'Password changed',
  '2fa_enabled': '2FA turned on',
  default_password_blocked: 'Blocked: default password',
  unlocked: 'Unlocked (reset)',
};

export const METHOD_LABELS = { 'pwd+otp': 'Password + app code', 'pwd+recovery': 'Password + recovery code', pwd: 'Password only' };
