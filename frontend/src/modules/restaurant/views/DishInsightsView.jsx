"use client";
import * as React from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Download, Info, Lightbulb, Microscope, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { usePanelAuth } from "../api/client";
import { useDishInsights } from "../api/hooks";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  ChipToggle,
  EmptyState,
  Input,
  OwnerOnly,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  downloadCsv,
} from "../components/ui";

const PERIODS = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
];

const VERDICT_HELP = {
  star: "Many guests see it and many order it.",
  hidden_gem: "Few guests see it, but most who do order it.",
  skipped: "Many guests see it, but few order it.",
  low_interest: "Few guests see it and few order it.",
  unseen: "No guest has scrolled to it yet.",
  learning: "Not enough guests have seen it to judge yet.",
};
const QUADRANTS = ["star", "hidden_gem", "skipped", "low_interest"];

const pct = (v) => (v == null ? "—" : `${Math.round(v)}%`);
const dateLabel = (iso) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "";

function VerdictBadge({ verdict, verdicts }) {
  const v = verdicts?.[verdict] ?? { label: verdict, tone: "gray" };
  return <Badge tone={v.tone} dot>{v.label}</Badge>;
}

export function DishInsightsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [days, setDays] = React.useState(30);
  const { data, isLoading, isFetching } = useDishInsights(days);
  if (role === "staff") return <OwnerOnly />;

  return (
    <div>
      <PageHeader
        title="Dish insights"
        description="Every dish from the moment a guest sees it on their phone to ordering it, and ordering it again. Your till can only tell you what sold. This shows what guests looked at and skipped, and why."
        actions={<Segmented label="Period" value={days} onChange={setDays} options={PERIODS} />}
        meta={isFetching && data ? <span className="text-xs text-text-subtle">Updating…</span> : null}
      />

      {isLoading || !data ? (
        <div className="space-y-6">
          <Skeleton className="h-[92px] rounded-card" />
          <Skeleton className="h-56 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </div>
      ) : (
        <div className="space-y-6">
          {!data.tracking_since && (
            <Callout icon={<Info />} title="Counting starts with the next guest">
              From now on, each time a guest has a dish on their screen for about a second, or adds it to the cart, it is counted once
              a day. Verdicts appear once a dish has been seen by {data.min_seen} guests.
            </Callout>
          )}
          <Headline data={data} />
          <ActionsCard data={data} />
          <MatrixCard data={data} />
          <DishTable data={data} />
        </div>
      )}
    </div>
  );
}

function Headline({ data }) {
  const s = data.summary;
  return (
    <StatGroup>
      <Stat label="Guests who browsed" value={s.browsing_guests} sub={data.tracking_since ? `counted since ${dateLabel(data.tracking_since)}` : "No visits counted yet"} />
      <Stat label="Browsed, then ordered" value={pct(s.browse_to_order_pct)} sub={`${s.ordering_guests} guest${s.ordering_guests === 1 ? "" : "s"} ordered`} />
      <Stat
        label="Your typical dish"
        value={data.typical_conversion_pct == null ? "—" : `${Math.round(data.typical_conversion_pct)}%`}
        sub="of guests who see it order it"
      />
      <Stat
        label="Missed sales (estimate)"
        tone={s.missed_revenue_paise ? "amber" : undefined}
        value={formatCurrency(s.missed_revenue_paise)}
        sub={`if weak dishes sold like your typical one, last ${data.days} days`}
      />
    </StatGroup>
  );
}

function ActionsCard({ data }) {
  return (
    <Card>
      <CardHeader title="Do these first" description="The dishes where a small change should bring the most orders, biggest first." />
      {data.actions.length === 0 ? (
        <EmptyState
          bare
          icon={<Lightbulb />}
          title="Nothing to fix yet"
          description={data.summary.browsing_guests ? "Every dish with enough data is doing at least as well as your typical dish." : "Suggestions appear once guests start browsing your menu."}
        />
      ) : (
        <ul className="divide-y divide-border">
          {data.actions.map((a) => (
            <li key={a.item_id} className="flex gap-3 px-4 py-3">
              {a.image_url ? (
                <img src={a.image_url} alt="" className="size-12 shrink-0 rounded-md object-cover" loading="lazy" />
              ) : (
                <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-surface-alt text-xs text-text-subtle">No photo</span>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-text">{a.name}</span>
                  <VerdictBadge verdict={a.verdict} verdicts={data.verdicts} />
                  <span className="text-xs text-text-subtle">
                    {a.category} · seen by {a.seen} · {pct(a.conversion_pct)} ordered
                    {a.missed_revenue_paise > 0 && <> · about {formatCurrency(a.missed_revenue_paise)} missed</>}
                  </span>
                </div>
                <ul className="space-y-0.5">
                  {a.advice.map((t) => (
                    <li key={t} className="flex gap-1.5 text-[13px] text-text">
                      <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-tone-amber" aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to={`/restaurant/menu/item/${a.item_id}`}
                className="h-7 shrink-0 self-start rounded-md border border-border px-2.5 text-[13px] font-medium leading-7 text-text hover:bg-surface-alt"
              >
                Edit dish
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The four verdicts as a 2×2: how many guests see a dish against how many of them order it. */
function MatrixCard({ data }) {
  const counts = data.summary.counts;
  const cell = (key) => {
    const v = data.verdicts[key];
    const names = data.dishes.filter((d) => d.verdict === key).slice(0, 4).map((d) => d.name);
    return (
      <div key={key} className="min-w-0 bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <Badge tone={v.tone} dot>{v.label}</Badge>
          <span className="text-lg font-semibold tabular-nums text-text">{counts[key]}</span>
        </div>
        <p className="mt-1 text-xs text-text-muted">{VERDICT_HELP[key]}</p>
        {names.length > 0 && <p className="mt-2 truncate text-[13px] text-text">{names.join(", ")}{counts[key] > names.length ? "…" : ""}</p>}
      </div>
    );
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Your menu at a glance"
        description={`Judged against your own typical dish. ${counts.unseen} not seen yet · ${counts.learning} still collecting data.`}
      />
      <div className="grid grid-cols-[auto_1fr] text-xs text-text-subtle">
        <div className="flex items-center justify-center px-1 [writing-mode:vertical-rl] rotate-180">guests who order it →</div>
        <div>
          <div className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2">
            {cell("hidden_gem")}
            {cell("star")}
            {cell("low_interest")}
            {cell("skipped")}
          </div>
          <p className="py-1.5 text-center">guests who see it →</p>
        </div>
      </div>
    </Card>
  );
}

const COLUMNS = [
  { key: "name", label: "Dish", align: "left" },
  { key: "seen", label: "Seen" },
  { key: "added", label: "Added" },
  { key: "quantity", label: "Sold" },
  { key: "conversion_pct", label: "Ordered" },
  { key: "cart_drop_pct", label: "Left in cart" },
  { key: "repeat_guests", label: "Came back" },
  { key: "likes", label: "Guests" },
  { key: "revenue_paise", label: "Sales" },
  { key: "verdict", label: "Verdict", align: "left" },
];

function DishTable({ data }) {
  const [q, setQ] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [verdict, setVerdict] = React.useState("");
  const [sort, setSort] = React.useState({ key: "seen", dir: -1 });
  const categories = React.useMemo(() => [...new Set(data.dishes.map((d) => d.category))].sort(), [data.dishes]);

  const rows = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = data.dishes.filter(
      (d) => (!needle || d.name.toLowerCase().includes(needle)) && (!category || d.category === category) && (!verdict || d.verdict === verdict)
    );
    const val = (d) => (sort.key === "likes" ? d.likes - d.dislikes : d[sort.key]);
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * sort.dir;
    });
  }, [data.dishes, q, category, verdict, sort]);

  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: key === "name" ? 1 : -1 }));

  const exportCsv = () =>
    downloadCsv(`dish-insights-${data.days}d.csv`, [
      ["Dish", "Category", "Price (₹)", "Seen by", "Added by", "Sold", "Ordered %", "Left in cart %", "Came back", "Thumbs up", "Thumbs down", "Sales (₹)", "Verdict", "Advice"],
      ...rows.map((d) => [
        d.name, d.category, d.price_paise / 100, d.seen, d.added, d.quantity, d.conversion_pct ?? "", d.cart_drop_pct ?? "",
        d.repeat_guests, d.likes, d.dislikes, d.revenue_paise / 100, data.verdicts[d.verdict]?.label, d.advice.join(" "),
      ]),
    ]);

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="All dishes"
        description={`Last ${data.days} days. Seen and added count guests, once a day each.`}
        actions={<Button size="sm" onClick={exportCsv}><Download aria-hidden="true" /> CSV</Button>}
      />
      <div className="flex flex-col gap-2 border-b border-border p-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="h-8 pl-8" aria-label="Search dishes" />
        </div>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className="h-8" wrapperClassName="lg:w-48">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <div className="flex flex-wrap gap-1.5">
          <ChipToggle active={!verdict} onClick={() => setVerdict("")}>All</ChipToggle>
          {[...QUADRANTS, "unseen", "learning"].map((k) => (
            <ChipToggle key={k} active={verdict === k} onClick={() => setVerdict(verdict === k ? "" : k)}>
              {data.verdicts[k].label} <span className="tabular-nums opacity-60">{data.summary.counts[k]}</span>
            </ChipToggle>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState bare icon={<Microscope />} title="No dishes match" description="Try another search or filter." />
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[960px]">
            <THead>
              <tr>
                {COLUMNS.map((c) => (
                  <TH key={c.key} align={c.align ?? "right"}>
                    <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-text">
                      {c.label}
                      {sort.key === c.key && (sort.dir > 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                  </TH>
                ))}
              </tr>
            </THead>
            <TBody>
              {rows.map((d) => (
                <DishRow key={d.item_id} d={d} data={data} />
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Card>
  );
}

function DishRow({ d, data }) {
  const [open, setOpen] = React.useState(false);
  const trend = d.quantity - d.prev_quantity;
  return (
    <>
      <TR onClick={() => setOpen((o) => !o)} className="cursor-pointer">
        <TD>
          <div className="min-w-0">
            <p className={cn("truncate font-medium text-text", !d.is_available && "text-text-muted line-through")}>{d.name}</p>
            <p className="truncate text-xs text-text-subtle">
              {d.category} · {formatCurrency(d.price_paise)}
              {!d.has_photo && " · no photo"}
              {!d.is_available && " · out of stock"}
            </p>
          </div>
        </TD>
        <TD align="right" className="tabular-nums">{d.seen}</TD>
        <TD align="right" className="tabular-nums">{d.added}</TD>
        <TD align="right" className="tabular-nums">
          {d.quantity}
          {trend !== 0 && (d.quantity || d.prev_quantity) ? (
            <span className={cn("ml-1 text-xs", trend > 0 ? "text-tone-green-fg" : "text-tone-red-fg")}>{trend > 0 ? `+${trend}` : trend}</span>
          ) : null}
        </TD>
        <TD align="right">
          <div className="flex items-center justify-end gap-2">
            <div className="hidden h-1.5 w-14 rounded-full bg-surface-alt sm:block">
              <div
                className={cn("h-1.5 rounded-full", data.typical_conversion_pct != null && d.conversion_pct >= data.typical_conversion_pct ? "bg-tone-green" : "bg-tone-amber")}
                style={{ width: `${d.conversion_pct ?? 0}%` }}
              />
            </div>
            <span className="w-9 tabular-nums">{pct(d.conversion_pct)}</span>
          </div>
        </TD>
        <TD align="right" className={cn("tabular-nums", d.cart_drop_pct >= 50 && d.added >= 5 && "font-medium text-tone-red-fg")}>{pct(d.cart_drop_pct)}</TD>
        <TD align="right" className="tabular-nums">{d.repeat_guests || "—"}</TD>
        <TD align="right">
          <span className="inline-flex items-center gap-2 tabular-nums">
            <span className={cn("inline-flex items-center gap-0.5", d.likes ? "text-tone-green-fg" : "text-text-subtle")}><ThumbsUp className="size-3" aria-hidden="true" />{d.likes}</span>
            <span className={cn("inline-flex items-center gap-0.5", d.dislikes ? "text-tone-red-fg" : "text-text-subtle")}><ThumbsDown className="size-3" aria-hidden="true" />{d.dislikes}</span>
          </span>
        </TD>
        <TD align="right" className="tabular-nums">{formatCurrency(d.revenue_paise)}</TD>
        <TD><VerdictBadge verdict={d.verdict} verdicts={data.verdicts} /></TD>
      </TR>
      {open && (
        <tr className="bg-surface-alt/40">
          <td colSpan={COLUMNS.length} className="px-4 py-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs text-text-muted">{VERDICT_HELP[d.verdict]}</p>
                {d.advice.length ? (
                  d.advice.map((t) => (
                    <p key={t} className="flex gap-1.5 text-[13px] text-text">
                      <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-tone-amber" aria-hidden="true" />{t}
                    </p>
                  ))
                ) : (
                  <p className="text-[13px] text-text-muted">Nothing to change right now.</p>
                )}
                <p className="text-xs text-text-subtle">
                  {d.added ? `${pct(d.add_rate_pct)} of guests who saw it added it. ` : ""}
                  {d.repeat_pct != null ? `${pct(d.repeat_pct)} of guests who ordered it (with a phone number) came back for it. ` : ""}
                  Last period: {d.prev_quantity} sold.
                </p>
              </div>
              <Link to={`/restaurant/menu/item/${d.item_id}`} className="shrink-0 text-[13px] font-medium text-text underline">Edit dish</Link>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export default DishInsightsView;
