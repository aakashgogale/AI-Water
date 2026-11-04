"use client";
import * as React from "react";
import { Download, Search, Users } from "lucide-react";
import { formatCurrency } from "@/shared/lib/formatCurrency";
import { formatDateTimeIST } from "@/shared/lib/formatTime";
import { usePanelAuth } from "../api/client";
import { useCustomers } from "../api/hooks";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  OwnerOnly,
  PageHeader,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Toggle,
  downloadCsv,
} from "../components/ui";

export function CustomersView() {
  const role = usePanelAuth((s) => s.session?.role);
  const [search, setSearch] = React.useState("");
  const [q, setQ] = React.useState("");
  const [consentOnly, setConsentOnly] = React.useState(false);
  const { data: customers = [], isLoading } = useCustomers(q, consentOnly);

  React.useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(id);
  }, [search]);

  if (role === "staff") return <OwnerOnly />;

  const repeatGuests = customers.filter((c) => c.visits > 1).length;
  const consented = customers.filter((c) => c.marketing_consent).length;
  const totalSpend = customers.reduce((sum, c) => sum + (c.total_spend_paise || 0), 0);

  const exportCsv = () =>
    downloadCsv(`customers${consentOnly ? "-consented" : ""}.csv`, [
      ["Name", "Phone", "Marketing consent", "Visits", "Orders", "Total spend (₹)", "Last order (IST)"],
      ...customers.map((c) => [
        c.name ?? "",
        c.phone,
        c.marketing_consent ? "yes" : "no",
        c.visits,
        c.orders,
        c.total_spend_paise / 100,
        formatDateTimeIST(c.last_order_at),
      ]),
    ]);

  return (
    <div>
      <PageHeader
        title="Guests"
        description="Diners who left a phone number while ordering, with their visits, spend and marketing consent."
        actions={
          <Button onClick={exportCsv} disabled={!customers.length}>
            <Download />
            Export CSV
          </Button>
        }
      />

      <StatGroup className="mb-6">
        <Stat label="Guests" value={customers.length} sub={consentOnly ? "Opted-in guests only" : "Matching the current filter"} />
        <Stat label="Repeat guests" value={repeatGuests} sub="More than one visit" />
        <Stat label="Opted in to offers" tone="green" value={consented} sub="Consent recorded (DPDP)" />
        <Stat label="Total spend" value={formatCurrency(totalSpend)} sub="Across these guests" />
      </StatGroup>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
            <Input
              type="search"
              aria-label="Search guests"
              placeholder="Search by name or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-[13px]"
            />
          </div>
          <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] text-text-muted">
            <Toggle size="sm" label="Only guests who opted in" checked={consentOnly} onChange={setConsentOnly} />
            Only guests who opted in to offers
          </label>
        </div>

        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : customers.length === 0 ? (
          <EmptyState
            bare
            icon={<Users />}
            title={q || consentOnly ? "No guests match" : "No guests yet"}
            description={
              q || consentOnly
                ? "Try a different name or phone number, or turn off the consent filter."
                : "Guests appear here when diners enter their mobile number while ordering at the table."
            }
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Guest</TH>
                <TH>Phone</TH>
                <TH>Consent</TH>
                <TH align="right">Visits</TH>
                <TH align="right">Orders</TH>
                <TH align="right">Lifetime spend</TH>
                <TH>Last visit</TH>
              </tr>
            </THead>
            <TBody>
              {customers.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Initials name={c.name || "Guest"} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text">{c.name || "Guest"}</p>
                        <p className="text-xs text-text-subtle">{c.visits > 1 ? "Repeat guest" : "First visit"}</p>
                      </div>
                    </div>
                  </TD>
                  <TD className="whitespace-nowrap font-mono text-xs text-text-muted">{c.phone}</TD>
                  <TD>
                    {c.marketing_consent ? (
                      <Badge tone="green" dot>Opted in</Badge>
                    ) : (
                      <Badge tone="gray">No consent</Badge>
                    )}
                  </TD>
                  <TD align="right">{c.visits}</TD>
                  <TD align="right" className="text-text-muted">{c.orders}</TD>
                  <TD align="right" className="font-medium">{formatCurrency(c.total_spend_paise)}</TD>
                  <TD className="whitespace-nowrap text-xs tabular-nums text-text-muted">{formatDateTimeIST(c.last_order_at) || "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function Initials({ name }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-strong text-[11px] font-semibold text-text-muted">
      {initials || "?"}
    </span>
  );
}
