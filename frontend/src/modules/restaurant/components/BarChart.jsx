import * as React from "react";
import { cn } from "@/shared/lib/cn";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { Button, Table, TBody, TD, TH, THead, TR } from "./ui";

/** Rounds a paise amount up to a readable axis maximum (₹1,000, ₹2,500, ₹5,000, ...). */
export function niceAxisMax(paise) {
  const rupees = Math.max(1, paise / 100);
  const magnitude = 10 ** Math.floor(Math.log10(rupees));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= rupees) ?? 10;
  return step * magnitude * 100;
}

/**
 * Honest bar chart: one neutral colour, gridlines, and an exact value on hover or as a table.
 * data: [{ key, label, value (paise), sub, marker?, muted? }]
 *   marker - short text under that bar's label (e.g. "HelloTable"); muted - drawn lighter (e.g. before HelloTable).
 * reference: { value (paise), label } draws a dashed line across the plot (e.g. sales before HelloTable).
 * labelEvery: show every nth axis label (marked bars always keep theirs).
 */
export function BarChart({ data, compact = false, reference = null, labelEvery, periodLabel = "Period" }) {
  const [hover, setHover] = React.useState(null);
  const [asTable, setAsTable] = React.useState(false);
  const max = niceAxisMax(Math.max(0, reference?.value || 0, ...data.map((d) => d.value)));
  const ticks = [1, 0.5, 0];
  const every = labelEvery || (data.length > 14 ? 2 : 1);
  const height = compact ? "h-28" : "h-52";

  if (asTable) {
    return (
      <div>
        <Table className="rounded-md border border-border">
          <THead>
            <tr>
              <TH>{periodLabel}</TH>
              <TH align="right">Orders</TH>
              <TH align="right">Revenue</TH>
            </tr>
          </THead>
          <TBody>
            {data.map((d) => (
              <TR key={d.key}>
                <TD>
                  {d.label}
                  {d.marker && <span className="ml-2 text-xs text-text-subtle">{d.marker}</span>}
                </TD>
                <TD align="right" className="text-text-muted">{d.sub}</TD>
                <TD align="right" className="font-medium">{formatCurrency(d.value)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <div className="mt-3 text-right">
          <Button size="sm" variant="ghost" onClick={() => setAsTable(false)}>
            Show chart
          </Button>
        </div>
      </div>
    );
  }

  const active = hover != null ? data[hover] : null;

  return (
    <div>
      <div className="mb-3 flex h-5 items-baseline gap-2 text-[13px]">
        {active ? (
          <>
            <span className="font-medium text-text">{active.label}</span>
            <span className="tabular-nums text-text">{formatCurrency(active.value)}</span>
            <span className="text-text-subtle">{active.sub}</span>
          </>
        ) : (
          <span className="text-text-subtle">Hover a bar for exact figures</span>
        )}
      </div>

      <div className="flex gap-3">
        <div className={cn("flex w-14 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums text-text-subtle", height)}>
          {ticks.map((t) => (
            <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
              {formatCurrency(Math.round(max * t))}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <div className={cn("relative", height)} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-dashed border-border" style={{ bottom: `${t * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-end gap-1 sm:gap-1.5">
              {data.map((d, i) => {
                const h = d.value > 0 ? Math.max(2, (d.value / max) * 100) : 0;
                return (
                  <button
                    key={d.key}
                    type="button"
                    className="flex h-full flex-1 items-end justify-center"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    aria-label={`${d.label}: ${formatCurrency(d.value)}, ${d.sub}${d.marker ? `, ${d.marker}` : ""}`}
                    title={`${d.label}: ${formatCurrency(d.value)} (${d.sub})`}
                  >
                    <span
                      className={cn(
                        "w-full max-w-[32px] rounded-t-[3px] transition-colors",
                        hover === i ? "bg-inverse" : d.muted ? "bg-inverse/20" : hover == null ? "bg-inverse/70" : "bg-inverse/25"
                      )}
                      style={{ height: `${h}%` }}
                    />
                  </button>
                );
              })}
            </div>
            {reference?.value > 0 && (
              <div
                className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-tone-amber"
                style={{ bottom: `${(reference.value / max) * 100}%` }}
              >
                <span className="absolute right-0 -translate-y-full rounded bg-surface/90 px-1 text-[11px] font-medium text-text-muted">
                  {reference.label}
                </span>
              </div>
            )}
          </div>
          <div className="mt-2 flex gap-1 sm:gap-1.5">
            {data.map((d, i) => (
              <span key={d.key} className="flex-1 min-w-0 text-center text-[11px] leading-tight tabular-nums text-text-subtle">
                {/* With sparse labels (every > 1) the neighbouring columns are empty, so a label may spill into them. */}
                <span className={cn("block", every > 1 ? "-mx-8 whitespace-nowrap" : "truncate")}>
                  {i % every === 0 || d.marker ? d.label : ""}
                </span>
                {d.marker && <span className={cn("block font-semibold text-text", every > 1 ? "-mx-8 whitespace-nowrap" : "truncate")}>{d.marker}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="mt-3 text-right">
          <Button size="sm" variant="ghost" onClick={() => setAsTable(true)}>
            View as table
          </Button>
        </div>
      )}
    </div>
  );
}

export default BarChart;
