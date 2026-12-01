'use client';

import * as React from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Copy, Plus, Settings2, Users } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { usePanelAuth } from '../api/client';
import { useReservationSettings, useReservationSlots, useReservations, useReservationWrite, useWaitlist } from '../api/hooks';
import {
  Badge, Button, Callout, Card, CardHeader, Drawer, EmptyState, FormSection, Input, PageHeader, Segmented, Skeleton, StatGroup, Stat,
  Table, TBody, TD, TH, THead, TR, TextField, Toggle,
} from '../components/ui';

/**
 * Reservations (M9): the day's bookings with one-tap status changes, the waitlist at the door, and the owner's settings.
 * Tables are held on the server for each booking's turn time, so two bookings never get the same table.
 */

const TZ = 'Asia/Kolkata';
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const shiftDay = (iso, n) => {
  const d = new Date(`${iso}T12:00:00+05:30`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
};
const hhmm = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const newRef = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const minutesSince = (at) => Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000));

const STATUS = {
  requested: ['To accept', 'amber'],
  confirmed: ['Confirmed', 'blue'],
  seated: ['Seated', 'green'],
  completed: ['Done', 'gray'],
  cancelled: ['Cancelled', 'gray'],
  no_show: ['No-show', 'red'],
  waiting: ['Waiting', 'blue'],
  called: ['Called', 'amber'],
};
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const NUMBERS = [
  ['slot_minutes', 'Bookable every (minutes)', 'Multiples of 15.'],
  ['turn_minutes', 'Table held for (minutes)', 'Turn time per booking.'],
  ['lead_minutes', 'Online: notice needed (minutes)', ''],
  ['max_days_ahead', 'Online: days ahead', ''],
  ['min_party', 'Smallest party', ''],
  ['max_party_online', 'Online: biggest party', 'Bigger groups call you.'],
  ['last_booking_minutes', 'Last booking before closing (minutes)', ''],
  ['grace_minutes', 'No-show after (minutes late)', 'Also for waitlist parties who were called.'],
  ['reminder_hours', 'WhatsApp reminder (hours before)', '0 = no reminder.'],
  ['max_upcoming_per_phone', 'Online: upcoming bookings per mobile', 'Stops one person blocking tables.'],
];

function StatusBadge({ status }) {
  const [label, tone] = STATUS[status] || [status, 'gray'];
  return <Badge tone={tone} dot>{label}</Badge>;
}

const warn = (base) => (res) => (res?.warnings?.length ? `${base}. ${res.warnings.join('. ')}` : base);

export function ReservationsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const { data: settings, isLoading, isError, error } = useReservationSettings();
  const [tab, setTab] = React.useState('bookings');
  const [editing, setEditing] = React.useState(null); // null | {} (new) | booking
  const [showSettings, setShowSettings] = React.useState(false);

  if (isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (isError) {
    return (
      <div>
        <PageHeader title="Reservations" />
        <EmptyState icon={<CalendarClock />} title={error?.status === 402 ? 'Reservations are not on your plan' : 'Reservations are not available'}
          description={error?.status === 402 ? 'Upgrade to take table bookings and run a waitlist.' : 'Ask support to switch reservations on for your restaurant.'} />
      </div>
    );
  }
  return (
    <div>
      <PageHeader
        title="Reservations"
        description="Bookings by day and the waitlist at the door. A booked table is held for its turn time, so it is never booked twice."
        actions={
          <>
            {role !== 'staff' && <Button onClick={() => setShowSettings(true)}><Settings2 /> Settings</Button>}
            <Button variant="primary" onClick={() => setEditing({})}><Plus /> New booking</Button>
          </>
        }
      />
      {!settings.enabled && (
        <Callout tone="amber" className="mb-4" title="Bookings are off">
          Guests can't book yet and no messages are sent. {role !== 'staff' ? 'Switch it on in Settings.' : 'Ask the owner to switch it on.'}
        </Callout>
      )}
      <Segmented value={tab} onChange={setTab} label="Reservations" className="mb-4"
        options={[{ value: 'bookings', label: 'Bookings', icon: CalendarClock }, { value: 'waitlist', label: 'Waitlist', icon: Users }]} />
      {tab === 'bookings' ? <Bookings onEdit={setEditing} /> : <Waitlist />}
      {editing && <BookingDrawer booking={editing} onClose={() => setEditing(null)} />}
      {showSettings && <SettingsDrawer settings={settings} onClose={() => setShowSettings(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ bookings

function Bookings({ onEdit }) {
  const [date, setDate] = React.useState(todayIST());
  const { data, isLoading } = useReservations(date);
  const act = useReservationWrite((res) => warn('Updated')(res));
  const [seating, setSeating] = React.useState(null);
  const items = data?.items ?? [];
  const s = data?.summary;
  return (
    <Card>
      <CardHeader
        title={new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: TZ })}
        actions={
          <div className="flex items-center gap-1.5">
            <Button size="icon" variant="ghost" aria-label="Previous day" onClick={() => setDate(shiftDay(date, -1))}><ChevronLeft /></Button>
            <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-8 w-[150px]" aria-label="Day" />
            <Button size="icon" variant="ghost" aria-label="Next day" onClick={() => setDate(shiftDay(date, 1))}><ChevronRight /></Button>
            {date !== todayIST() && <Button size="sm" onClick={() => setDate(todayIST())}>Today</Button>}
          </div>
        }
      />
      {s && (
        <StatGroup className="border-b border-border">
          <Stat label="Bookings" value={s.bookings} />
          <Stat label="Guests" value={s.covers} />
          <Stat label="Seated" value={s.seated} />
          <Stat label="No-shows" value={s.no_shows} tone={s.no_shows ? 'red' : undefined} />
        </StatGroup>
      )}
      {isLoading ? <Skeleton className="m-5 h-40" /> : items.length === 0 ? (
        <EmptyState icon={<CalendarClock />} title="No bookings" description="Bookings from your booking link, phone and walk-ins show here." />
      ) : (
        <Table>
          <THead><TR><TH>Time</TH><TH>Guest</TH><TH>Party</TH><TH>Table</TH><TH>Status</TH><TH className="text-right">Actions</TH></TR></THead>
          <TBody>
            {items.map((b) => (
              <TR key={b.id} className={cn(['cancelled', 'no_show', 'completed'].includes(b.status) && 'opacity-60')}>
                <TD className="tabular-nums font-semibold">{hhmm(b.start_at)}</TD>
                <TD>
                  <div className="font-medium text-text">{b.name}</div>
                  <div className="text-xs text-text-muted">
                    {b.phone || 'no mobile'} · {b.source.replace('_', '-')} · #{b.code}
                    {b.guest.visits > 0 && <span> · {b.guest.visits} visit{b.guest.visits > 1 ? 's' : ''}</span>}
                    {b.guest.no_shows > 0 && <span className="font-semibold text-tone-red-fg"> · {b.guest.no_shows} no-show{b.guest.no_shows > 1 ? 's' : ''}</span>}
                  </div>
                  {b.notes && <div className="text-xs italic text-text-muted">“{b.notes}”</div>}
                </TD>
                <TD className="tabular-nums">{b.party_size}</TD>
                <TD>{b.table_numbers.length ? b.table_numbers.join(' + ') : <Badge tone="red">No table</Badge>}</TD>
                <TD><StatusBadge status={b.status} /></TD>
                <TD className="text-right">
                  <div className="flex flex-wrap justify-end gap-1">
                    {b.status === 'requested' && <Button size="sm" variant="primary" onClick={() => act.mutate({ path: `/${b.id}/confirm` })}>Accept</Button>}
                    {['requested', 'confirmed'].includes(b.status) && (
                      <>
                        <Button size="sm" variant="success" onClick={() => setSeating(b)}>Seat</Button>
                        <Button size="sm" onClick={() => onEdit(b)}>Change</Button>
                        <Button size="sm" variant="ghost" onClick={() => act.mutate({ path: `/${b.id}/no-show` })}>No-show</Button>
                        <Button size="sm" variant="danger-ghost" onClick={() => window.confirm(`Cancel ${b.name}'s booking?`) && act.mutate({ path: `/${b.id}/cancel`, body: { reason: 'cancelled by staff' } })}>Cancel</Button>
                      </>
                    )}
                    {b.status === 'seated' && <Button size="sm" onClick={() => act.mutate({ path: `/${b.id}/complete` })}>Done</Button>}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {seating && <SeatDrawer title={`Seat ${seating.name} (${seating.party_size})`} tables={data?.tables ?? []} multiple initial={seating.table_numbers}
        onClose={() => setSeating(null)} onSeat={(tables) => act.mutate({ path: `/${seating.id}/seat`, body: { tables } }, { onSuccess: () => setSeating(null) })}
        busy={act.isPending} />}
    </Card>
  );
}

function TablePicker({ tables, value, onChange, party, multiple = true }) {
  const toggle = (n) => onChange(multiple ? (value.includes(n) ? value.filter((x) => x !== n) : [...value, n]) : [n]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {tables.filter((t) => t.is_active).map((t) => (
        <button key={t.number} type="button" onClick={() => toggle(t.number)}
          className={cn('rounded-lg border px-2.5 py-1.5 text-xs', value.includes(t.number) ? 'border-accent bg-accent text-accent-fg' : 'border-border text-text',
            party && t.capacity < party && !value.includes(t.number) && 'opacity-50')}>
          {t.number} <span className="opacity-70">· {t.capacity}</span>
        </button>
      ))}
    </div>
  );
}

function SeatDrawer({ title, tables, initial = [], multiple, onClose, onSeat, busy }) {
  const [picked, setPicked] = React.useState(initial);
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title={title} description="Pick the table(s). If a booking is due there soon you'll see a warning."
      footer={<><Button onClick={onClose}>Back</Button><Button variant="success" loading={busy} disabled={!picked.length} onClick={() => onSeat(picked)}>Seat</Button></>}>
      <TablePicker tables={tables} value={picked} onChange={setPicked} multiple={multiple} />
    </Drawer>
  );
}

function BookingDrawer({ booking, onClose }) {
  const isNew = !booking.id;
  const startDay = booking.start_at ? new Date(booking.start_at).toLocaleDateString('en-CA', { timeZone: TZ }) : todayIST();
  const [form, setForm] = React.useState({
    date: startDay, time: booking.start_at ? hhmm(booking.start_at) : '', party: String(booking.party_size || 2), name: booking.name || '',
    phone: booking.phone || '', notes: booking.notes || '', tables: booking.table_numbers || [], walkIn: false, overbook: false, ref: newRef(),
  });
  const party = Number(form.party) || 0;
  const { data: slots } = useReservationSlots(form.date, party, !form.walkIn);
  const { data: day } = useReservations(form.date);
  const save = useReservationWrite(isNew ? (form.walkIn ? 'Walk-in seated' : 'Booked') : 'Booking changed');
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? e.target.value : e });
  const startAt = form.time ? `${form.date}T${form.time}:00+05:30` : null;
  const submit = () => {
    const common = { name: form.name.trim(), phone: form.phone.trim(), party_size: party, notes: form.notes.trim(), allow_overbook: form.overbook };
    if (isNew) {
      save.mutate({ path: '', body: { ...common, client_ref: form.ref, source: form.walkIn ? 'walk_in' : 'phone', start_at: form.walkIn ? undefined : startAt, table_numbers: form.tables } },
        { onSuccess: onClose });
    } else {
      save.mutate({ path: `/${booking.id}`, method: 'PATCH', body: { ...common, start_at: startAt, table_numbers: form.tables.length ? form.tables : undefined } }, { onSuccess: onClose });
    }
  };
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title={isNew ? 'New booking' : `Change ${booking.name}'s booking`}
      description="Times are free when a table that seats the party is free for the whole turn."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!party || (!form.walkIn && !form.time)} onClick={submit}>{isNew ? (form.walkIn ? 'Seat now' : 'Book') : 'Save'}</Button></>}>
      <div className="grid gap-4">
        {isNew && (
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
            <span className="text-[13px]">Walk-in (seat now)</span>
            <Toggle checked={form.walkIn} onChange={(v) => setForm({ ...form, walkIn: v })} label="Walk-in" />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {!form.walkIn && <TextField label="Day" type="date" value={form.date} onChange={set('date')} />}
          <TextField label="Guests" inputMode="numeric" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        </div>
        {!form.walkIn && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Time</p>
            <div className="flex flex-wrap gap-1.5">
              {(slots?.slots ?? []).map((s) => {
                const t = hhmm(s.at);
                return (
                  <button key={s.at} type="button" onClick={() => setForm({ ...form, time: t })}
                    className={cn('rounded-lg border px-2.5 py-1.5 text-xs tabular-nums', form.time === t ? 'border-accent bg-accent text-accent-fg' : 'border-border',
                      !s.available && form.time !== t && 'line-through opacity-50')}
                    title={s.available ? `${s.tables_free} table(s) free` : 'Full'}>
                    {t}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs text-text-muted">
              Other time <Input type="time" value={form.time} onChange={set('time')} className="h-8 w-[120px]" aria-label="Other time" />
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Name" value={form.name} onChange={set('name')} />
          <TextField label="Mobile" inputMode="tel" value={form.phone} onChange={set('phone')} hint="For the WhatsApp confirmation and reminder." />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Tables <span className="font-normal text-text-muted">(optional: we pick the smallest free table)</span></p>
          <TablePicker tables={day?.tables ?? []} value={form.tables} onChange={(v) => setForm({ ...form, tables: v })} party={party} />
        </div>
        <TextField label="Note" value={form.notes} onChange={set('notes')} placeholder="Birthday, high chair, window seat…" />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={form.overbook} onChange={(e) => setForm({ ...form, overbook: e.target.checked })} />
          Book even when no table is free (overbook)
        </label>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ waitlist

function Waitlist() {
  const { data, isLoading } = useWaitlist();
  const add = useReservationWrite('Added to the waitlist');
  const act = useReservationWrite((res) => warn(res?.status === 'called' ? (res.notified ? 'WhatsApp sent' : 'Marked as called') : 'Updated')(res));
  const [form, setForm] = React.useState({ name: '', phone: '', party: '2', ref: newRef() });
  const [seating, setSeating] = React.useState(null);
  const items = data?.items ?? [];
  const submit = (e) => {
    e.preventDefault();
    add.mutate({ path: '/waitlist', body: { client_ref: form.ref, name: form.name.trim(), phone: form.phone.trim(), party_size: Number(form.party) || 1 } },
      { onSuccess: () => setForm({ name: '', phone: '', party: '2', ref: newRef() }) });
  };
  return (
    <Card>
      <CardHeader title="Waitlist" description="Estimated waits come from when each table that seats the party will be free." />
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2 border-b border-border px-5 pb-4">
        <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} wrapperClassName="w-40" />
        <TextField label="Mobile" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} wrapperClassName="w-40" />
        <TextField label="Guests" inputMode="numeric" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value.replace(/\D/g, '').slice(0, 3) })} wrapperClassName="w-20" />
        <Button type="submit" variant="primary" loading={add.isPending} disabled={!Number(form.party)}><Plus /> Add</Button>
      </form>
      {isLoading ? <Skeleton className="m-5 h-32" /> : items.length === 0 ? (
        <EmptyState icon={<Users />} title="Nobody waiting" description="Add walk-ins here when the tables are full." />
      ) : (
        <Table>
          <THead><TR><TH>#</TH><TH>Guest</TH><TH>Party</TH><TH>Waiting</TH><TH>Estimate</TH><TH>Status</TH><TH className="text-right">Actions</TH></TR></THead>
          <TBody>
            {items.map((w) => (
              <TR key={w.id}>
                <TD className="tabular-nums font-semibold">{w.position}</TD>
                <TD>
                  <div className="font-medium">{w.name}</div>
                  <div className="text-xs text-text-muted">{w.phone || 'no mobile'}{w.source === 'online' ? ' · joined online' : ''}</div>
                </TD>
                <TD className="tabular-nums">{w.party_size}</TD>
                <TD className="tabular-nums text-text-muted">{minutesSince(w.joined_at)} min</TD>
                <TD className="tabular-nums">{w.estimated_wait_minutes == null ? <Badge tone="red">No table fits</Badge> : w.estimated_wait_minutes === 0 ? 'Now' : `~${w.estimated_wait_minutes} min`}</TD>
                <TD><StatusBadge status={w.status} /></TD>
                <TD className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" onClick={() => act.mutate({ path: `/waitlist/${w.id}/call` })}>{w.status === 'called' ? 'Call again' : 'Call'}</Button>
                    <Button size="sm" variant="success" onClick={() => setSeating(w)}>Seat</Button>
                    <Button size="sm" variant="danger-ghost" onClick={() => act.mutate({ path: `/waitlist/${w.id}/remove` })}>Remove</Button>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {seating && <SeatDrawer title={`Seat ${seating.name} (${seating.party_size})`} tables={data?.tables ?? []} multiple={false}
        onClose={() => setSeating(null)} busy={act.isPending}
        onSeat={(tables) => act.mutate({ path: `/waitlist/${seating.id}/seat`, body: { table: tables[0] } }, { onSuccess: () => setSeating(null) })} />}
    </Card>
  );
}

// ------------------------------------------------------------------ settings (owner)

const spansText = (spans) => (spans || []).map(([o, c]) => `${o}-${c}`).join(', ');
const parseSpans = (text) => text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split('-').map((x) => x.trim()));

function SettingsDrawer({ settings, onClose }) {
  const save = useReservationWrite('Reservation settings saved');
  const [form, setForm] = React.useState(() => ({
    ...Object.fromEntries(['enabled', 'online', 'review_online', 'waitlist_online'].map((k) => [k, Boolean(settings[k])])),
    ...Object.fromEntries(NUMBERS.map(([k]) => [k, String(settings[k] ?? '')])),
    hours: Object.fromEntries(DAYS.map(([d]) => [d, spansText(settings.hours?.[d])])),
  }));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const links = settings.slug ? [['Booking link', `${origin}/book/${settings.slug}`], ['Waitlist link', `${origin}/waitlist/${settings.slug}`]] : [];
  const submit = () => save.mutate({
    path: '/settings', method: 'PUT',
    body: {
      ...Object.fromEntries(['enabled', 'online', 'review_online', 'waitlist_online'].map((k) => [k, form[k]])),
      ...Object.fromEntries(NUMBERS.map(([k]) => [k, Number(form[k] || 0)])),
      hours: Object.fromEntries(DAYS.map(([d]) => [d, parseSpans(form.hours[d])])),
    },
  }, { onSuccess: onClose });
  const flag = (key, label, hint) => (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
      <span className="text-[13px]">{label}{hint && <span className="block text-xs text-text-muted">{hint}</span>}</span>
      <Toggle checked={form[key]} onChange={(v) => setForm({ ...form, [key]: v })} label={label} />
    </div>
  );
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title="Reservation settings"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={submit}>Save</Button></>}>
      <div className="divide-y divide-border">
        <FormSection title="Switches">
          <div className="grid gap-2">
            {flag('enabled', 'Reservations on', 'Bookings, the waitlist and their WhatsApp messages.')}
            {flag('online', 'Guests can book from the booking link')}
            {flag('review_online', 'Accept online bookings by hand', 'They wait as "To accept"; the table is held meanwhile.')}
            {flag('waitlist_online', 'Guests can join the waitlist from a link', 'Print it as a QR at the door.')}
          </div>
        </FormSection>
        {links.length > 0 && (
          <FormSection title="Share">
            <div className="grid gap-2">
              {links.map(([label, url]) => (
                <div key={label} className="flex items-center gap-2 text-[13px]">
                  <span className="w-28 shrink-0 text-text-muted">{label}</span>
                  <code className="min-w-0 flex-1 truncate rounded bg-surface-alt px-2 py-1 text-xs">{url}</code>
                  <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(url)}><Copy /> Copy</Button>
                </div>
              ))}
            </div>
          </FormSection>
        )}
        <FormSection title="Opening hours for bookings" description="Like 12:00-15:00, 19:00-23:30. Leave empty when closed. A closing time before the opening runs past midnight.">
          <div className="grid gap-2">
            {DAYS.map(([d, label]) => (
              <div key={d} className="flex items-center gap-3">
                <span className="w-10 text-[13px] font-medium">{label}</span>
                <Input value={form.hours[d]} onChange={(e) => setForm({ ...form, hours: { ...form.hours, [d]: e.target.value } })} placeholder="Closed" />
              </div>
            ))}
          </div>
        </FormSection>
        <div className="grid gap-3 py-4 sm:grid-cols-2">
          {NUMBERS.map(([key, label, hint]) => (
            <TextField key={key} label={label} hint={hint || undefined} inputMode="numeric" value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value.replace(/\D/g, '') })} />
          ))}
        </div>
      </div>
    </Drawer>
  );
}

export default ReservationsView;
