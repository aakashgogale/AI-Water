'use client';

import * as React from 'react';
import {
  KeyRound,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Skeleton } from '@/shared/ui/skeleton';
import { usePanelAuth } from '../api/client';
import { useCreateStaff, useResetStaffPassword, useStaff, useUpdateStaff } from '../api/hooks';
import { Drawer, OwnerOnly, PageHeader, Select, TextField, Toggle } from '../components/ui';

export function StaffView() {
  const session = usePanelAuth((s) => s.session);
  const { data: staff, isLoading } = useStaff();
  const update = useUpdateStaff();
  const reset = useResetStaffPassword();
  const [adding, setAdding] = React.useState(false);

  if (session?.role === 'staff') return <OwnerOnly />;

  return (
    <>
      <PageHeader
        title="Team & Access Permissions"
        subtitle="Manage staff credentials for servers, cashiers, and kitchen team. Every status change tracks who acted."
        actions={
          <Button size="sm" onClick={() => setAdding(true)} className="shadow-xs font-semibold">
            <UserPlus className="w-4 h-4 mr-1.5" /> Add Team Member
          </Button>
        }
      />

      {/* Permissions Guide Banner */}
      <div className="mb-6 p-4 rounded-2xl border border-border/80 bg-surface-alt/50 text-xs text-text-muted space-y-2">
        <div className="flex items-center gap-2 text-text font-bold text-sm">
          <Shield className="w-4 h-4 text-brand-500" /> Role & Access Permissions Breakdown
        </div>
        <p className="leading-relaxed">
          <b className="text-text">Staff:</b> Can operate live service — accept & transition table orders, approve UPI payments, attend diner assistance calls, and toggle sold-out menu items.
        </p>
        <p className="leading-relaxed">
          <b className="text-text">Owner:</b> Full administrative access — view gross revenue reports, export customer lists, modify tax & UPI settings, add or deactivate staff accounts.
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
          <ul className="divide-y divide-border/60">
            {staff?.map((m) => {
              const isMe = m.id === meId(session?.access_token);
              const initials = m.name
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();

              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-4 p-4 hover:bg-surface-alt/30 transition-colors">
                  <div className="flex items-center gap-3 min-w-[220px]">
                    <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 font-black text-sm flex items-center justify-center shrink-0 border border-brand-200/60">
                      {initials}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-text text-sm">{m.name}</span>
                        {isMe && (
                          <span className="text-[10px] font-bold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded border border-brand-200">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-text-muted mt-0.5">{m.email}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    {/* Role dropdown */}
                    <div className="w-32">
                      <select
                        aria-label="Staff Role"
                        value={m.role}
                        disabled={isMe}
                        onChange={(e) => update.mutate({ id: m.id, patch: { role: e.target.value as 'staff' | 'owner' } })}
                        className="w-full px-3 py-1.5 text-xs font-semibold rounded-xl border border-border bg-bg text-text focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60"
                      >
                        <option value="staff">Staff Access</option>
                        <option value="owner">Owner Access</option>
                      </select>
                    </div>

                    {/* Active Toggle */}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold">
                        {m.is_active ? (
                          <span className="text-emerald-600 font-bold">Active</span>
                        ) : (
                          <span className="text-text-muted">Disabled</span>
                        )}
                      </span>
                      <Toggle
                        size="sm"
                        checked={m.is_active}
                        disabled={isMe}
                        onChange={(v) => update.mutate({ id: m.id, patch: { is_active: v } })}
                      />
                    </div>

                    {/* Password reset button */}
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs font-semibold h-8"
                      onClick={() => {
                        const pwd = window.prompt(`Set new password for ${m.name} (min 6 characters):`);
                        if (pwd && pwd.length >= 6) {
                          reset.mutate({ id: m.id, password: pwd });
                        }
                      }}
                    >
                      <KeyRound className="w-3.5 h-3.5 mr-1" /> Reset Password
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AddStaffDrawer open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function meId(token?: string): string | null {
  try {
    return token ? JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub : null;
  } catch {
    return null;
  }
}

function AddStaffDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateStaff();
  const [form, setForm] = React.useState({ name: '', email: '', password: '', role: 'staff' as 'staff' | 'owner' });

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Create Staff Member Login"
      description="Provide an email and password for your team member to sign in to the restaurant panel."
      footer={
        <Button type="submit" form="add-staff-form" fullWidth isLoading={create.isPending} className="font-bold shadow-sm">
          Create Account
        </Button>
      }
    >
      <form
        id="add-staff-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(form, {
            onSuccess: () => {
              setForm({ name: '', email: '', password: '', role: 'staff' });
              onClose();
            },
          });
        }}
      >
        <TextField
          label="Full Name"
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. Rahul Sharma"
        />

        <TextField
          label="Email Address (Login ID)"
          type="email"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="e.g. rahul@yourcafe.com"
        />

        <TextField
          label="Initial Password"
          type="text"
          minLength={6}
          required
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          hint="Minimum 6 characters. Team member can change it later."
        />

        <Select
          label="Access Level"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value as 'staff' | 'owner' })}
        >
          <option value="staff">Staff (Orders, Payments, Menu, KDS)</option>
          <option value="owner">Owner (Full admin & reports access)</option>
        </Select>
      </form>
    </Drawer>
  );
}
