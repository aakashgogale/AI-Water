import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAdminAuth } from '@/modules/restaurant/api/client';
import { hasPermission, ROLE_LABELS } from '../services/adminSecurity';
import { permissionForPath } from './AdminShell';

/** Shows a page only to admins whose role allows it (the server checks again on every request). */
export function PermissionGuard({ children }) {
  const { pathname } = useLocation();
  const session = useAdminAuth((s) => s.session);
  const needed = permissionForPath(pathname);
  if (hasPermission(session, needed)) return children;
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-800">
        <Lock className="size-5" />
      </span>
      <h2 className="mt-4 text-lg font-bold text-zinc-900 dark:text-white">Not part of your role</h2>
      <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">
        Your role ({ROLE_LABELS[session?.admin_role] || 'Admin'}) does not include this page. Ask a super admin if you need it.
      </p>
      <Link to="/admin/security" className="mt-5 inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-zinc-900">
        Go to my account
      </Link>
    </div>
  );
}

export default PermissionGuard;
