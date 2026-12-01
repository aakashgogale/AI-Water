"use client";
import * as React from "react";
import { KeyRound, Pencil, ShieldCheck, UserPlus, Users } from "lucide-react";
import { usePanelAuth } from "../api/client";
import { useAccess, useCreateStaff, useResetStaffPassword, useStaff, useUpdateStaff } from "../api/hooks";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Drawer,
  EmptyState,
  IconButton,
  OwnerOnly,
  PageHeader,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  Toggle,
} from "../components/ui";

export function StaffView() {
  const session = usePanelAuth((s) => s.session);
  const { data: staff, isLoading } = useStaff();
  const update = useUpdateStaff();
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  const [resetting, setResetting] = React.useState(null);
  const [granting, setGranting] = React.useState(null);
  const { catalog } = useAccess();
  if (session?.role === "staff") return <OwnerOnly />;

  const me = meId(session?.access_token);

  return (
    <div>
      <PageHeader
        title="Staff"
        description="Everyone who can sign in to this restaurant's panel. Changes take effect within a few seconds."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus />
            Add staff member
          </Button>
        }
      />

      <Card className="mb-6 overflow-hidden">
        <CardHeader title="Team" description={staff ? `${staff.length} member${staff.length === 1 ? "" : "s"}` : undefined} />
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : !staff?.length ? (
          <EmptyState
            bare
            icon={<Users />}
            title="No staff yet"
            description="Add your servers and cashiers so they can take orders and verify payments."
            action={
              <Button variant="primary" onClick={() => setAdding(true)}>
                Add staff member
              </Button>
            }
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Role</TH>
                <TH>Can use</TH>
                <TH>Access</TH>
                <TH align="right">
                  <span className="sr-only">Actions</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {staff.map((m) => {
                const isMe = m.id === me;
                const locked = isMe || m.role !== "staff";
                return (
                  <TR key={m.id}>
                    <TD>
                      <div className="flex items-center gap-2.5">
                        <Initials name={m.name} />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 truncate font-medium text-text">
                            {m.name}
                            {isMe && <span className="text-xs font-normal text-text-subtle">You</span>}
                          </p>
                          <p className="truncate text-xs text-text-muted">{m.email}</p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <Badge tone={m.role === "owner" ? "violet" : "gray"}>{m.role === "owner" ? "Owner" : "Staff"}</Badge>
                    </TD>
                    <TD>
                      <AccessSummary member={m} catalog={catalog} onChange={!locked ? () => setGranting(m) : undefined} />
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2.5">
                        <Toggle
                          size="sm"
                          label={`${m.is_active ? "Disable" : "Enable"} ${m.name}`}
                          checked={m.is_active}
                          disabled={locked || update.isPending}
                          onChange={(v) => update.mutate({ id: m.id, patch: { is_active: v } })}
                        />
                        <span className={m.is_active ? "text-[13px] text-text" : "text-[13px] text-text-subtle"}>
                          {m.is_active ? "Active" : "Disabled"}
                        </span>
                      </div>
                    </TD>
                    <TD align="right">
                      <div className="flex items-center justify-end gap-1">
                        {!locked && (
                          <IconButton label={`Rename ${m.name}`} size="icon-sm" onClick={() => setEditing(m)}>
                            <Pencil />
                          </IconButton>
                        )}
                        {(!locked || isMe) && (
                          <Button size="sm" variant="ghost" onClick={() => setResetting(m)}>
                            <KeyRound />
                            Reset password
                          </Button>
                        )}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="What each role can do" />
        <dl className="divide-y divide-border text-[13px]">
          <div className="grid gap-1 px-4 py-3 sm:grid-cols-[120px_1fr]">
            <dt className="font-medium text-text">Staff</dt>
            <dd className="text-text-muted">
              Only what you tick for them: orders and the kitchen, counter orders, payments, tables, marking dishes sold out,
              editing the menu, deals, reviews, printers and pausing ordering. Change it any time; it applies within seconds.
            </dd>
          </div>
          <div className="grid gap-1 px-4 py-3 sm:grid-cols-[120px_1fr]">
            <dt className="font-medium text-text">Owner</dt>
            <dd className="text-text-muted">
              Everything staff can do, plus reports, guest exports, tax and UPI settings, and managing staff accounts.
            </dd>
          </div>
        </dl>
      </Card>

      <AddStaffDrawer open={adding} onClose={() => setAdding(false)} />
      <RenameDrawer member={editing} onClose={() => setEditing(null)} />
      <ResetPasswordDrawer member={resetting} onClose={() => setResetting(null)} />
      <AccessDrawer member={granting} catalog={catalog} onClose={() => setGranting(null)} />
    </div>
  );
}

function meId(token) {
  try {
    return token ? JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub : null;
  } catch {
    return null;
  }
}

function Initials({ name }) {
  const initials = (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-strong text-[11px] font-semibold text-text-muted">
      {initials}
    </span>
  );
}

const EMPTY_FORM = { name: "", email: "", password: "", role: "staff" };

/**
 * The owner ticks what a staff login may use. `value` is the list of permission keys; `catalog` comes from the
 * server ({key, label, description}) so the boxes always match what it enforces.
 */
function PermissionPicker({ catalog, value, onChange }) {
  const all = catalog.map((p) => p.key);
  const allOn = all.length > 0 && all.every((k) => value.includes(k));
  const ordered = (keys) => all.filter((k) => keys.includes(k));
  const toggle = (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : ordered([...value, key]));
  // Sections come from the server's groups, in its order: a new right shows up in the right section by itself.
  const groups = [];
  catalog.forEach((p) => {
    const key = p.group || 'other';
    const g = groups.find((x) => x.key === key);
    if (g) g.items.push(p);
    else groups.push({ key, label: p.group_label || 'Other', items: [p] });
  });
  if (!catalog.length) return <Skeleton className="h-40" />;
  return (
    <fieldset className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-[13px] font-medium text-text">What they can use</legend>
        <button type="button" onClick={() => onChange(allOn ? [] : all)} className="text-xs font-medium text-text-muted hover:text-text cursor-pointer">
          {allOn ? 'Clear all' : 'Select all'}
        </button>
      </div>
      {groups.map((g) => {
        const keys = g.items.map((p) => p.key);
        const groupOn = keys.every((k) => value.includes(k));
        return (
          <div key={g.key} className="rounded-lg border border-border">
            <div className="flex items-center justify-between border-b border-border bg-surface-alt/60 px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">{g.label}</span>
              <button type="button" className="text-xs font-medium text-text-muted hover:text-text cursor-pointer"
                onClick={() => onChange(groupOn ? value.filter((k) => !keys.includes(k)) : ordered([...value, ...keys]))}>
                {groupOn ? 'None' : 'All'}
              </button>
            </div>
            <div className="divide-y divide-border">
              {g.items.map((p) => {
                const id = `perm-${p.key}`;
                return (
                  <label key={p.key} htmlFor={id} className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-alt/60">
                    <input id={id} type="checkbox" checked={value.includes(p.key)} onChange={() => toggle(p.key)}
                      className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-border-strong accent-tone-blue" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[13px] font-medium text-text">
                        {p.label}
                        {p.sensitive && <span className="rounded bg-tone-amber-soft px-1.5 text-[10px] font-semibold text-tone-amber-fg">MONEY</span>}
                      </span>
                      <span className="block text-xs text-text-muted">{p.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="text-xs text-text-subtle">
        {value.length === 0
          ? 'Tick at least one, or they can only sign in and see help.'
          : 'Money rights are never given by default. The staff list, settings, P&L and your plan always stay with the owner.'}
      </p>
    </fieldset>
  );
}

/** "Everything", "3 of 10" or "Owner": what this person can use, with a way to change it for staff. */
function AccessSummary({ member, catalog, onChange }) {
  if (member.role !== "staff") return <span className="text-[13px] text-text-muted">Everything</span>;
  const granted = member.permissions ?? catalog.map((p) => p.key);
  const total = catalog.length || granted.length;
  const labels = catalog.filter((p) => granted.includes(p.key)).map((p) => p.label);
  const text = granted.length >= total ? "Everything" : granted.length === 0 ? "Nothing yet" : `${granted.length} of ${total}`;
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-text" title={labels.join(", ")}>
        {text}
      </span>
      {onChange && (
        <Button size="sm" variant="ghost" onClick={onChange}>
          <ShieldCheck />
          Change
        </Button>
      )}
    </div>
  );
}

function AccessDrawer({ member, catalog, onClose }) {
  const update = useUpdateStaff();
  const [perms, setPerms] = React.useState([]);
  const [tables, setTables] = React.useState('');
  React.useEffect(() => setPerms(member?.permissions ?? catalog.map((p) => p.key)), [member, catalog]);
  React.useEffect(() => setTables((member?.assigned_tables ?? []).join(', ')), [member]);
  const assigned = tables.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);

  return (
    <Drawer
      open={Boolean(member)}
      onOpenChange={(o) => !o && onClose()}
      title={member ? `What ${member.name} can use` : "Access"}
      description="Takes effect within a few seconds, even if they are signed in right now."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={update.isPending}
            onClick={() => update.mutate({ id: member.id, patch: { permissions: perms, ...(perms.includes('captain') ? { assigned_tables: assigned } : {}) } }, { onSuccess: onClose })}
          >
            Save access
          </Button>
        </>
      }
    >
      <PermissionPicker catalog={catalog} value={perms} onChange={setPerms} />
      {perms.includes('captain') && (
        <div className="mt-4">
          <TextField
            label="Captain's tables"
            optional
            value={tables}
            onChange={(e) => setTables(e.target.value)}
            placeholder="e.g. 1, 2, 3, 7"
            hint="Table numbers this captain serves. Leave empty for every table."
          />
        </div>
      )}
    </Drawer>
  );
}

function AddStaffDrawer({ open, onClose }) {
  const create = useCreateStaff();
  const { catalog } = useAccess();
  const [form, setForm] = React.useState(EMPTY_FORM);
  const [perms, setPerms] = React.useState(null); // null until the owner changes a box: everything
  const chosen = perms ?? catalog.filter((p) => !p.sensitive).map((p) => p.key);
  const close = () => {
    setForm(EMPTY_FORM);
    setPerms(null);
    onClose();
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && close()}
      title="Add staff member"
      description="They sign in to this panel with the email and password you set here."
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" form="add-staff-form" variant="primary" loading={create.isPending}>
            Create account
          </Button>
        </>
      }
    >
      <form
        id="add-staff-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ ...form, permissions: chosen }, { onSuccess: close });
        }}
      >
        <TextField label="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Rahul Sharma" />
        <TextField
          label="Email"
          type="email"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="rahul@yourcafe.com"
          hint="Used as their sign-in ID."
        />
        <TextField
          label="Initial password"
          type="text"
          minLength={6}
          required
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          hint="At least 6 characters. Share it with them privately."
        />
        <PermissionPicker catalog={catalog} value={chosen} onChange={setPerms} />
      </form>
    </Drawer>
  );
}

function RenameDrawer({ member, onClose }) {
  const update = useUpdateStaff();
  const [name, setName] = React.useState("");
  React.useEffect(() => setName(member?.name ?? ""), [member]);

  return (
    <Drawer
      open={Boolean(member)}
      onOpenChange={(o) => !o && onClose()}
      title="Edit staff member"
      description={member?.email}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="rename-staff-form" variant="primary" loading={update.isPending} disabled={!name.trim() || name.trim() === member?.name}>
            Save changes
          </Button>
        </>
      }
    >
      <form
        id="rename-staff-form"
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ id: member.id, patch: { name: name.trim() } }, { onSuccess: onClose });
        }}
      >
        <TextField label="Full name" required value={name} onChange={(e) => setName(e.target.value)} />
      </form>
    </Drawer>
  );
}

function ResetPasswordDrawer({ member, onClose }) {
  const reset = useResetStaffPassword();
  const [password, setPassword] = React.useState("");
  React.useEffect(() => setPassword(""), [member]);
  const tooShort = password.length > 0 && password.length < 6;

  return (
    <Drawer
      open={Boolean(member)}
      onOpenChange={(o) => !o && onClose()}
      title="Reset password"
      description={member ? `Set a new password for ${member.name}.` : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="reset-password-form" variant="primary" loading={reset.isPending} disabled={password.length < 6}>
            Set password
          </Button>
        </>
      }
    >
      <form
        id="reset-password-form"
        onSubmit={(e) => {
          e.preventDefault();
          reset.mutate({ id: member.id, password }, { onSuccess: onClose });
        }}
      >
        <TextField
          label="New password"
          type="text"
          autoComplete="new-password"
          minLength={6}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={tooShort ? "Use at least 6 characters." : undefined}
          hint="Their current sessions keep working until they sign out."
        />
      </form>
    </Drawer>
  );
}
