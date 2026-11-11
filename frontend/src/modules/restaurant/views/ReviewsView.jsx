"use client";
import * as React from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ExternalLink, MessageSquareWarning, Phone, Star, ThumbsDown, ThumbsUp, Undo2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { formatDateTimeIST, minutesSince } from "@/shared/lib/formatTime";
import { usePanelAuth } from "../api/client";
import { useCafe, useFeedbackAction, useFeedbackList, useFeedbackSummary, useOpenComplaints } from "../api/hooks";
import { useNow } from "../components/OrderCard";
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardHeader,
  Dot,
  EmptyState,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
  Stat,
  StatGroup,
} from "../components/ui";

const PERIODS = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
];

const FILTERS = [
  { value: "all", label: "All" },
  { value: "complaints", label: "Complaints" },
  { value: "positive", label: "Happy" },
  { value: "resolved", label: "Resolved" },
];

export function Stars({ rating, size = "sm" }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={cn(
            size === "sm" ? "size-3.5" : "size-4",
            n <= rating ? (rating <= 3 ? "fill-tone-red text-tone-red" : "fill-tone-amber text-tone-amber") : "text-border-strong"
          )}
        />
      ))}
    </span>
  );
}

const ago = (iso, now) => {
  const m = minutesSince(iso, now);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} h ago`;
  return formatDateTimeIST(iso);
};

const minutesLabel = (m) => (m == null ? "—" : m < 60 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`);

export function ReviewsView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [days, setDays] = React.useState(30);
  const { data: summary, isLoading } = useFeedbackSummary(days);
  const { data: cafe } = useCafe();
  const fs = cafe?.feedback_settings;
  const isOwner = role !== "staff";

  return (
    <div>
      <PageHeader
        title="Guest reviews"
        description="Guests rate their meal from their phone once it is served. Low ratings come only to you, while the guest is still here. Happy guests are sent to your Google page."
        actions={<Segmented label="Period" value={days} onChange={setDays} options={PERIODS} />}
      />

      <div className="space-y-6">
        {fs && !fs.enabled && (
          <Callout tone="amber" icon={<MessageSquareWarning />} title="Guests are not being asked for a rating"
            actions={isOwner && <ButtonLink size="sm" to="/restaurant/settings">Turn on</ButtonLink>}>
            Turn ratings on in Settings to catch unhappy guests before they leave.
          </Callout>
        )}
        {fs?.enabled && !fs.google_review_url && (
          <Callout tone="blue" icon={<Star />} title="Add your Google review link"
            actions={isOwner && <ButtonLink size="sm" to="/restaurant/settings">Add link</ButtonLink>}>
            Guests who give {fs.google_threshold}★ or more will be asked to post the same review on Google. That is how your Google rating grows.
          </Callout>
        )}

        <OpenComplaints />

        {isLoading || !summary ? (
          <>
            <Skeleton className="h-[92px] rounded-card" />
            <Skeleton className="h-72 rounded-card" />
          </>
        ) : (
          <>
            <Headline s={summary} />
            <div className="grid gap-6 lg:grid-cols-2">
              <DistributionCard s={summary} />
              <TrendCard s={summary} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <TagsCard s={summary} />
              <DishesCard s={summary} />
            </div>
          </>
        )}

        <AllFeedback days={days} />
      </div>
    </div>
  );
}

function Headline({ s }) {
  const diff = s.avg_rating != null && s.prev_avg_rating != null ? Math.round((s.avg_rating - s.prev_avg_rating) * 10) / 10 : null;
  return (
    <StatGroup className="lg:grid-cols-5">
      <Stat
        label="Average rating"
        value={s.avg_rating == null ? "—" : `${s.avg_rating.toFixed(1)}★`}
        sub={diff == null ? `last ${s.days} days` : diff === 0 ? "same as the period before" : `${diff > 0 ? "+" : ""}${diff} vs the period before`}
      />
      <Stat
        label="Ratings"
        value={s.count}
        sub={s.response_rate_pct == null ? "No served orders yet" : `${s.response_rate_pct}% of served orders`}
      />
      <Stat label="Happy guests" tone="green" value={s.happy_pct == null ? "—" : `${s.happy_pct}%`} sub="Rated 4★ or 5★" />
      <Stat
        label="Complaints"
        tone="red"
        value={s.complaints}
        sub={s.avg_first_response_minutes == null ? `${s.open_complaints} open` : `Answered in ${minutesLabel(s.avg_first_response_minutes)} on avg.`}
      />
      <Stat
        label="Sent to Google"
        value={s.google_clicks}
        sub={s.google_prompted ? `of ${s.google_prompted} happy guests asked` : "No guests asked yet"}
      />
    </StatGroup>
  );
}

// ----------------------------------------------------------------------------- open complaints

export function OpenComplaints({ className }) {
  const { data: open = [] } = useOpenComplaints();
  const now = useNow();
  if (!open.length) return null;
  return (
    <Card className={cn("overflow-hidden border-tone-red-line", className)}>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Dot tone="red" pulse />
            Unhappy guests right now
            <span className="font-normal tabular-nums text-text-subtle">{open.length}</span>
          </span>
        }
        description="Go to the table, sort it out, then close it here. A guest you look after now rarely posts a bad review."
      />
      <ul className="divide-y divide-border">
        {open.map((c) => (
          <ComplaintRow key={c.id} c={c} now={now} />
        ))}
      </ul>
    </Card>
  );
}

function ComplaintRow({ c, now }) {
  const act = useFeedbackAction();
  const [closing, setClosing] = React.useState(false);
  const [note, setNote] = React.useState("");
  const disliked = c.dishes.filter((d) => d.vote < 0);

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[13px] font-semibold text-text">Table {c.table_number}</span>
        <Stars rating={c.rating} />
        {c.wants_manager && <Badge tone="red" dot>Wants the manager</Badge>}
        <span className="text-xs text-text-subtle">
          {c.customer_name || "Guest"} · {c.order_no} · {formatCurrency(c.order_total_paise)} · {ago(c.created_at, now)}
        </span>
      </div>
      {(c.tags.length > 0 || disliked.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {c.tags.map((t) => (
            <Badge key={t.key} tone="red">{t.label}</Badge>
          ))}
          {disliked.map((d) => (
            <Badge key={d.item_id} tone="gray">
              <ThumbsDown className="size-3" aria-hidden="true" /> {d.name}
            </Badge>
          ))}
        </div>
      )}
      {c.comment && <p className="text-[13px] text-text">“{c.comment}”</p>}

      {closing ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate({ id: c.id, action: "resolve", note }, { onSuccess: () => setClosing(false) });
          }}
        >
          <Input autoFocus maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you do? e.g. Replaced the soup, 10% off the bill" />
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="primary" loading={act.isPending}>Close complaint</Button>
            <Button type="button" size="sm" onClick={() => setClosing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {c.status === "open" ? (
            <Button size="sm" onClick={() => act.mutate({ id: c.id, action: "acknowledge" })} disabled={act.isPending}>
              On my way
            </Button>
          ) : (
            <span className="text-xs text-text-muted">{c.acknowledged_by || "Staff"} is on it</span>
          )}
          <Button size="sm" variant="primary" onClick={() => setClosing(true)}>
            <CheckCircle2 aria-hidden="true" /> Sorted it out
          </Button>
          {c.customer_phone && (
            <a href={`tel:${c.customer_phone}`} className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-text">
              <Phone className="size-3.5" aria-hidden="true" /> Call {c.customer_phone}
            </a>
          )}
        </div>
      )}
    </li>
  );
}

// ----------------------------------------------------------------------------- charts

function DistributionCard({ s }) {
  const max = Math.max(1, ...Object.values(s.distribution));
  return (
    <Card>
      <CardHeader title="Ratings" description={`How guests rated their meal, last ${s.days} days`} />
      <div className="space-y-2.5 p-4">
        {[5, 4, 3, 2, 1].map((star) => {
          const n = s.distribution[String(star)] || 0;
          return (
            <div key={star} className="flex items-center gap-3 text-[13px]">
              <span className="w-8 shrink-0 tabular-nums text-text-muted">{star}★</span>
              <div className="h-2 flex-1 rounded-full bg-surface-alt">
                <div
                  className={cn("h-2 rounded-full", star <= 3 ? "bg-tone-red" : "bg-tone-green")}
                  style={{ width: `${(n / max) * 100}%` }}
                />
              </div>
              <span className="w-8 shrink-0 text-right tabular-nums text-text">{n}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function TrendCard({ s }) {
  const [hover, setHover] = React.useState(null);
  const max = Math.max(1, ...s.trend.map((d) => d.count));
  const shown = hover ?? [...s.trend].reverse().find((d) => d.count) ?? null;
  const label = (iso) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  return (
    <Card>
      <CardHeader
        title="Ratings per day"
        description={shown ? `${label(shown.date)}: ${shown.count} rating${shown.count === 1 ? "" : "s"}${shown.avg ? `, avg ${shown.avg.toFixed(1)}★` : ""}` : "Each bar is one day; red when the day averaged 3★ or lower."}
      />
      <div className="flex h-40 items-end gap-px p-4" onMouseLeave={() => setHover(null)}>
        {s.trend.map((d) => (
          <button
            key={d.date}
            type="button"
            aria-label={`${label(d.date)}: ${d.count} ratings`}
            onMouseEnter={() => setHover(d)}
            onFocus={() => setHover(d)}
            className="flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={cn(
                "w-full rounded-t-sm",
                !d.count ? "bg-surface-alt" : d.avg <= 3 ? "bg-tone-red" : d.avg < 4 ? "bg-tone-amber" : "bg-inverse/70",
                hover?.date === d.date && "opacity-70"
              )}
              style={{ height: d.count ? `${Math.max(6, (d.count / max) * 100)}%` : "2px" }}
            />
          </button>
        ))}
      </div>
    </Card>
  );
}

function TagsCard({ s }) {
  const max = Math.max(1, ...s.tags.map((t) => t.count));
  return (
    <Card>
      <CardHeader title="What guests mention" description="Reasons picked by guests. Red ones are complaints." />
      <div className="space-y-2.5 p-4">
        {s.tags.length === 0 ? (
          <p className="text-xs text-text-subtle">Nothing yet. Guests pick reasons when they rate.</p>
        ) : (
          s.tags.map((t) => (
            <div key={t.key} className="flex items-center gap-3 text-[13px]">
              <span className="w-40 shrink-0 truncate text-text">{t.label}</span>
              <div className="h-2 flex-1 rounded-full bg-surface-alt">
                <div className={cn("h-2 rounded-full", t.negative ? "bg-tone-red" : "bg-tone-green")} style={{ width: `${(t.count / max) * 100}%` }} />
              </div>
              <span className="w-8 shrink-0 text-right tabular-nums text-text">{t.count}</span>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

function DishesCard({ s }) {
  return (
    <Card>
      <CardHeader
        title="Dishes guests called out"
        description="Thumbs up and down from the rating form."
        actions={<ButtonLink size="sm" variant="ghost" to="/restaurant/dish-insights">Dish insights</ButtonLink>}
      />
      {s.dishes.length === 0 ? (
        <p className="p-4 text-xs text-text-subtle">No dish has been called out yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {s.dishes.map((d) => (
            <li key={d.item_id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <span className="truncate text-text">{d.name}</span>
              <span className="flex shrink-0 items-center gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1 text-tone-green-fg"><ThumbsUp className="size-3.5" aria-hidden="true" />{d.likes}</span>
                <span className={cn("inline-flex items-center gap-1", d.dislikes ? "text-tone-red-fg" : "text-text-subtle")}><ThumbsDown className="size-3.5" aria-hidden="true" />{d.dislikes}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ----------------------------------------------------------------------------- every rating

function AllFeedback({ days }) {
  const [filter, setFilter] = React.useState("all");
  const { data: rows = [], isLoading } = useFeedbackList(filter, days);
  const act = useFeedbackAction();
  const now = useNow();

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Every rating"
        description={`Newest first, last ${days} days`}
        actions={<Segmented size="sm" label="Show" value={filter} onChange={setFilter} options={FILTERS} />}
      />
      {isLoading ? (
        <div className="p-4"><Skeleton className="h-32" /></div>
      ) : rows.length === 0 ? (
        <EmptyState bare icon={<Star />} title="No ratings here yet" description="Ratings appear the moment a guest sends one from their phone." />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
              <div className="w-28 shrink-0 space-y-1">
                <Stars rating={r.rating} />
                <p className="text-xs text-text-subtle">{ago(r.created_at, now)}</p>
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-[13px] text-text">
                  <span className="font-medium">Table {r.table_number}</span>
                  <span className="text-text-muted"> · {r.customer_name || "Guest"} · {r.order_no}</span>
                </p>
                {(r.tags.length > 0 || r.dishes.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.tags.map((t) => (
                      <Badge key={t.key} tone={r.sentiment === "negative" ? "red" : "green"}>{t.label}</Badge>
                    ))}
                    {r.dishes.map((d) => (
                      <Badge key={d.item_id} tone="gray">
                        {d.vote > 0 ? <ThumbsUp className="size-3" aria-hidden="true" /> : <ThumbsDown className="size-3" aria-hidden="true" />} {d.name}
                      </Badge>
                    ))}
                  </div>
                )}
                {r.comment && <p className="text-[13px] text-text">“{r.comment}”</p>}
                {r.status === "resolved" && (
                  <p className="text-xs text-text-muted">
                    Closed by {r.resolved_by}{r.resolution_note ? `: ${r.resolution_note}` : ""}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {r.google_clicked_at ? (
                  <Badge tone="blue"><ExternalLink className="size-3" aria-hidden="true" /> Opened Google</Badge>
                ) : r.google_prompted ? (
                  <Badge>Asked for Google</Badge>
                ) : null}
                {r.status === "open" || r.status === "acknowledged" ? (
                  <Badge tone="red" dot>Open</Badge>
                ) : r.status === "resolved" ? (
                  <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: r.id, action: "reopen" })} disabled={act.isPending}>
                    <Undo2 aria-hidden="true" /> Reopen
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border px-4 py-2 text-xs text-text-subtle">
        Google does not tell anyone whether a guest posted, so “Opened Google” means they opened your review page. Change the link in{" "}
        <Link to="/restaurant/settings" className="underline">Settings</Link>.
      </p>
    </Card>
  );
}

export default ReviewsView;
