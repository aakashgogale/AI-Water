"use client";
import * as React from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  MessageCircle,
  Minus,
  Send,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { formatDateTimeIST, todayIST } from "@/shared/lib/formatTime";
import { usePanelAuth } from "../api/client";
import { useAccess, useBriefHistory, useCafe, useDailyBrief, useSendBrief, useUpdateCafe } from "../api/hooks";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Input,
  OwnerOnly,
  PageHeader,
  Select,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TextField,
  TH,
  THead,
  Toggle,
  TR,
} from "../components/ui";

const shiftDay = (iso, by) => {
  const d = new Date(`${iso}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

function Change({ pct, vs }) {
  if (pct == null) return <span>{vs ? `Nothing to compare with ${vs}` : "—"}</span>;
  const flat = Math.abs(pct) < 0.5;
  const Icon = flat ? Minus : pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-flex items-center gap-0.5 font-semibold", flat ? "text-text-muted" : pct > 0 ? "text-tone-green-fg" : "text-tone-red-fg")}>
        <Icon className="size-3.5" aria-hidden="true" />
        {flat ? "Same" : `${pct > 0 ? "+" : ""}${Math.round(pct)}%`}
      </span>
      <span>vs {vs}</span>
    </span>
  );
}

const HIGHLIGHT = {
  bad: { Icon: AlertTriangle, cls: "text-tone-red-fg" },
  good: { Icon: CheckCircle2, cls: "text-tone-green-fg" },
  info: { Icon: Info, cls: "text-text-subtle" },
};

export function DailyReportView() {
  const role = usePanelAuth((s) => s.session?.role);
  const today = todayIST();
  const [date, setDate] = React.useState(null); // null = today, refreshed live
  const shown = date ?? today;
  const { data, isLoading, error } = useDailyBrief(date ?? undefined);
  const send = useSendBrief();
  const { can } = useAccess();
  // Staff with the Reports right see the figures; the WhatsApp settings and history stay the owner's.
  const owner = role !== "staff";
  if (!owner && !can("reports")) return <OwnerOnly />;

  const go = (iso) => setDate(!iso || iso >= today ? null : iso);
  const wa = data?.whatsapp;

  return (
    <div>
      <PageHeader
        title="Daily report"
        description="Your day in one page: sales, kitchen speed, guest ratings and what needs attention. The same summary can go to your WhatsApp every night."
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" aria-label="Previous day" onClick={() => go(shiftDay(shown, -1))}>
                <ChevronLeft />
              </Button>
              <Input
                type="date"
                aria-label="Day"
                className="h-8 w-[150px]"
                value={shown}
                max={today}
                onChange={(e) => e.target.value && go(e.target.value)}
              />
              <Button size="icon" variant="ghost" aria-label="Next day" onClick={() => go(shiftDay(shown, 1))} disabled={!date}>
                <ChevronRight />
              </Button>
              {date && <Button size="sm" variant="ghost" onClick={() => setDate(null)}>Today</Button>}
            </div>
            {data?.share_url && (
              <a
                href={data.share_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#25D366] px-3 text-[13px] font-medium text-white shadow-hairline hover:bg-[#1ebe5b] [&_svg]:size-4"
              >
                <MessageCircle aria-hidden="true" /> Share on WhatsApp
              </a>
            )}
            {wa?.server_ready && wa?.number && (
              <Button variant="primary" onClick={() => send.mutate({ date: date ?? undefined })} loading={send.isPending}>
                <Send aria-hidden="true" /> Send now
              </Button>
            )}
          </>
        }
      />

      {error ? (
        <Card className="p-6 text-[13px] text-tone-red-fg">{error.message}</Card>
      ) : isLoading || !data ? (
        <div className="space-y-6">
          <Skeleton className="h-40 rounded-card" />
          <Skeleton className="h-[92px] rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      ) : (
        <Report data={data} />
      )}

      {owner && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
          <HistoryCard selected={shown} onPick={go} />
          <WhatsAppCard data={data} />
        </div>
      )}
    </div>
  );
}

function Report({ data }) {
  const b = data.brief;
  const s = b.sales;
  const f = b.feedback;
  const k = b.kitchen;
  const lastWeek = `last ${s.last_week_label.split(",")[0]}`;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={`${b.is_today ? "Today so far" : b.label}`}
          description={b.is_today ? `Live, updates every minute · as of ${formatDateTimeIST(b.as_of)}` : `${b.label} · full day`}
          actions={data.delivery && <DeliveryBadge d={data.delivery} />}
        />
        <ul className="divide-y divide-border">
          {b.highlights.map((h) => {
            const { Icon, cls } = HIGHLIGHT[h.tone];
            return (
              <li key={h.text} className="flex items-start gap-2.5 px-4 py-2.5 text-[13px] text-text">
                <Icon className={cn("mt-0.5 size-4 shrink-0", cls)} aria-hidden="true" />
                {h.text}
              </li>
            );
          })}
        </ul>
      </Card>

      <StatGroup>
        <Stat label="Sales" value={formatCurrency(s.revenue_paise)} sub={<Change pct={s.vs_last_week_pct} vs={lastWeek} />} />
        <Stat label="Orders" value={s.orders} sub={<Change pct={s.orders_vs_last_week_pct} vs={lastWeek} />} />
        <Stat
          label="Avg. order value"
          value={formatCurrency(s.avg_order_value_paise)}
          sub={s.week_avg_revenue_paise ? <Change pct={s.vs_week_avg_pct} vs="a usual day (sales)" /> : "No earlier week to compare"}
        />
        <Stat
          label="Guest rating"
          value={f.avg_rating == null ? "—" : `${f.avg_rating}★`}
          sub={f.count ? `${f.count} rating${f.count === 1 ? "" : "s"} · ${f.complaints} complaint${f.complaints === 1 ? "" : "s"}` : "No ratings yet"}
        />
      </StatGroup>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader title="Best sellers" description={b.peak_hour ? `Busiest hour ${b.peak_hour.label} (${b.peak_hour.orders} orders)` : "No orders yet"} />
          {b.top_dishes.length ? (
            <ol className="divide-y divide-border">
              {b.top_dishes.map((d, i) => (
                <li key={d.name} className="flex items-center justify-between gap-3 px-4 py-2 text-[13px]">
                  <span className="truncate text-text"><span className="mr-2 tabular-nums text-text-subtle">{i + 1}</span>{d.name}</span>
                  <span className="tabular-nums text-text">{d.quantity}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-xs text-text-subtle">Nothing sold yet.</p>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Kitchen"
            description={k.avg_minutes == null ? "No order has been marked ready yet" : `Orders ready in ${Math.round(k.avg_minutes)} min on average`}
          />
          <div className="space-y-2 p-4 text-[13px]">
            <Line label={`Took ${k.late_minutes} min or more`} value={k.late_orders} bad={k.late_orders > 0} />
            {k.slowest.length > 0 && <p className="pt-1 text-xs font-medium text-text-muted">Longest waits</p>}
            {k.slowest.map((w) => (
              <Line key={w.order_no} label={`Table ${w.table_number} · ${w.order_no}`} value={`${w.minutes} min`} bad={w.minutes >= k.late_minutes} />
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Guests"
            actions={<Link to="/restaurant/reviews" className="text-xs font-medium text-text-muted underline hover:text-text">Reviews</Link>}
          />
          <div className="space-y-2 p-4 text-[13px]">
            <Line label="New guests" value={b.guests.new} />
            <Line label="Came back again" value={b.guests.returning} />
            <Line label="Complaints still open" value={f.open_complaints} bad={f.open_complaints > 0} />
            <Line label="Opened your Google review page" value={f.google_clicks} />
            {f.top_complaints.length > 0 && (
              <p className="pt-1 text-xs text-text-muted">Complaints about: {f.top_complaints.map((t) => `${t.label} (${t.count})`).join(", ")}</p>
            )}
            {f.disliked_dishes.length > 0 && (
              <p className="text-xs text-text-muted">Thumbs down: {f.disliked_dishes.map((d) => `${d.name} (${d.dislikes})`).join(", ")}</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Money" />
          <div className="space-y-2 p-4 text-[13px]">
            <Line label="Payments confirmed" value={formatCurrency(s.collected_paise)} />
            <Line label={`UPI to verify (${s.to_verify.orders})`} value={formatCurrency(s.to_verify.amount_paise)} bad={s.to_verify.orders > 0} />
            <Line label="Discounts given" value={formatCurrency(s.discount_paise)} />
            <Line label={`Cancelled (${b.cancelled.orders})`} value={formatCurrency(b.cancelled.amount_paise)} bad={b.cancelled.orders > 0} />
            <Line label={`Expired unpaid (${b.expired.orders})`} value={formatCurrency(b.expired.amount_paise)} />
          </div>
        </Card>

        <Card>
          <CardHeader title="HelloTable extras" />
          <div className="space-y-2 p-4 text-[13px]">
            <Line label={`AI waiter orders (${b.ai_waiter.orders})`} value={formatCurrency(b.ai_waiter.revenue_paise)} />
            <Line label="Orders with a deal" value={b.deals.orders} />
          </div>
        </Card>

        {b.is_today && (
          <Card>
            <CardHeader
              title="Out of stock now"
              actions={<Link to="/restaurant/menu" className="text-xs font-medium text-text-muted underline hover:text-text">Menu</Link>}
            />
            <p className="p-4 text-[13px] text-text">{b.out_of_stock.length ? b.out_of_stock.join(", ") : "Every dish is available."}</p>
          </Card>
        )}
      </div>
    </div>
  );
}

function Line({ label, value, bad }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="truncate text-text-muted">{label}</span>
      <span className={cn("shrink-0 tabular-nums font-medium", bad ? "text-tone-red-fg" : "text-text")}>{value}</span>
    </div>
  );
}

function DeliveryBadge({ d }) {
  if (d.status === "sent") return <Badge tone="green" dot>Sent to WhatsApp {d.at ? formatDateTimeIST(d.at).split(",").pop() : ""}</Badge>;
  if (d.status === "failed") return <Badge tone="red" dot title={d.error}>WhatsApp send failed</Badge>;
  return <Badge tone="amber" dot>Sending…</Badge>;
}

function HistoryCard({ selected, onPick }) {
  const { data: rows = [], isLoading } = useBriefHistory(14);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Last 14 days" description="Pick a day to open its report." />
      {isLoading ? (
        <div className="p-4"><Skeleton className="h-48" /></div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <tr>
                <TH>Day</TH>
                <TH align="right">Sales</TH>
                <TH align="right">Orders</TH>
                <TH align="right">Rating</TH>
                <TH align="right">Complaints</TH>
                <TH align="right">WhatsApp</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.date} onClick={() => onPick(r.date)} className={cn("cursor-pointer", r.date === selected && "bg-surface-alt")}>
                  <TD className="font-medium">{r.label}</TD>
                  <TD align="right" className="tabular-nums">{formatCurrency(r.revenue_paise)}</TD>
                  <TD align="right" className="tabular-nums">{r.orders}</TD>
                  <TD align="right" className="tabular-nums">{r.avg_rating == null ? "—" : `${r.avg_rating}★`}</TD>
                  <TD align="right" className={cn("tabular-nums", r.complaints && "text-tone-red-fg")}>{r.complaints || "—"}</TD>
                  <TD align="right" className="text-xs">
                    {r.whatsapp === "sent" ? <span className="text-tone-green-fg">Sent</span> : r.whatsapp === "failed" ? <span className="text-tone-red-fg">Failed</span> : <span className="text-text-subtle">—</span>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Card>
  );
}

const HOURS = [
  { value: 21, label: "9 PM · today's report" },
  { value: 22, label: "10 PM · today's report" },
  { value: 23, label: "11 PM · today's report" },
  { value: 7, label: "7 AM · yesterday's report" },
  { value: 8, label: "8 AM · yesterday's report" },
  { value: 9, label: "9 AM · yesterday's report" },
  { value: 10, label: "10 AM · yesterday's report" },
];

function WhatsAppCard({ data }) {
  const { data: cafe } = useCafe();
  const update = useUpdateCafe();
  const saved = cafe?.daily_brief;
  const [form, setForm] = React.useState(null);
  React.useEffect(() => {
    if (saved) setForm({ enabled: saved.enabled, whatsapp_number: saved.whatsapp_number ? `+${saved.whatsapp_number}` : "", send_hour: saved.send_hour });
  }, [saved?.enabled, saved?.whatsapp_number, saved?.send_hour]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return <Skeleton className="h-72 rounded-card" />;
  const digits = form.whatsapp_number.replace(/\D/g, "");
  const numberOk = !digits || digits.length === 10 || (digits.length >= 11 && digits.length <= 15);
  // Same rule as the server: a bare 10-digit number is Indian.
  const bare = digits.replace(/^0+/, "");
  const normalised = bare.length === 10 ? `91${bare}` : bare;
  const dirty = form.enabled !== saved.enabled || form.send_hour !== saved.send_hour || normalised !== (saved.whatsapp_number ?? "");
  const save = () =>
    update.mutate({ daily_brief: { enabled: form.enabled, whatsapp_number: form.whatsapp_number.trim() || null, send_hour: Number(form.send_hour) } });
  const serverReady = data?.whatsapp?.server_ready;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Send to my WhatsApp" description="Get this report on WhatsApp every day without opening the panel." />
        <div className="space-y-4 p-4">
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5">
            <span className="text-[13px] text-text">Send the report every day</span>
            <Toggle label="Send the report every day" checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} />
          </label>
          <TextField
            label="WhatsApp number"
            inputMode="tel"
            maxLength={20}
            placeholder="+91 98765 43210"
            value={form.whatsapp_number}
            onChange={(e) => setForm((f) => ({ ...f, whatsapp_number: e.target.value }))}
            error={!numberOk ? "Use the full number with country code." : undefined}
            hint="Also used by the Share button to open your own chat."
          />
          <Select label="When" value={form.send_hour} onChange={(e) => setForm((f) => ({ ...f, send_hour: Number(e.target.value) }))}>
            {HOURS.some((h) => h.value === form.send_hour) ? null : <option value={form.send_hour}>{form.send_hour}:00</option>}
            {HOURS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
          </Select>
          {!serverReady && (
            <p className="rounded-md bg-tone-amber-soft px-3 py-2 text-xs text-tone-amber-fg">
              Automatic sending is not switched on for HelloTable yet, so your settings are saved but nothing is sent on its own. Until then, use
              “Share on WhatsApp” at the top. It opens WhatsApp with this report typed out.
            </p>
          )}
          {form.enabled && !digits && <p className="text-xs text-tone-red-fg">Add your number to receive the report.</p>}
          <div className="flex justify-end">
            <Button variant="primary" onClick={save} disabled={!dirty || !numberOk} loading={update.isPending}>Save</Button>
          </div>
        </div>
      </Card>

      {data && (
        <Card>
          <CardHeader title="Message preview" description="What WhatsApp shows when you share this day." />
          <pre className="whitespace-pre-wrap break-words p-4 font-sans text-[13px] leading-5 text-text">{data.whatsapp_text}</pre>
        </Card>
      )}
    </div>
  );
}

export default DailyReportView;
