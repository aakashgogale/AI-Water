"use client";
import * as React from "react";
import { AlertTriangle, Bluetooth, Cable, Cloud, Copy, Download, Laptop, Monitor, Plus, Printer, RefreshCw, Smartphone, Trash2, Wifi } from "lucide-react";
import QRCode from "qrcode";
import { cn } from "@/shared/lib/cn";
import { buttonVariants } from "@/shared/ui/button";
import { formatDateTimeIST, formatTimeIST } from "@/shared/lib/formatTime";
import { env } from "@/shared/config/env";
import { usePanelAuth } from "../api/client";
import { BillFormatCard } from "../components/BillFormatCard";
import {
  createPairingCode,
  printPreviewBlob,
  useDeletePrinter,
  useDeleteStation,
  useFullMenu,
  usePrintJobs,
  usePrintNodePrinters,
  usePrinting,
  useRetryPrint,
  useRevokeAgent,
  useSavePrinter,
  useSavePrintSettings,
  useSaveStation,
  useTestPrint,
} from "../api/hooks";
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  ChipToggle,
  Drawer,
  EmptyState,
  FormSection,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  TextField,
  Toggle,
} from "../components/ui";

const CONNECTION = {
  tcp: { label: "Wi-Fi / LAN", icon: Wifi },
  windows: { label: "USB (Windows printer)", icon: Cable },
  com: { label: "COM port", icon: Cable },
  bluetooth: { label: "Bluetooth", icon: Bluetooth },
  usb: { label: "USB", icon: Cable },
};

const STATUS_TONE = { online: "green", retrying: "amber", error: "red", offline: "amber", unknown: "gray" };
const STATUS_LABEL = { online: "Working", retrying: "Retrying", error: "Error", offline: "Offline", unknown: "Not used yet" };
const JOB_TONE = { printed: "green", queued: "blue", sent: "blue", failed: "red", cancelled: "gray" };
const JOB_LABEL = { printed: "Printed", queued: "Waiting", sent: "Printing", failed: "Failed", cancelled: "Cancelled" };

/** A job that already had a try and is waiting for the next one. */
const isRetrying = (j) => j.status === "queued" && j.attempts > 0;

function seconds(from, to) {
  if (!from || !to) return null;
  const s = (new Date(to) - new Date(from)) / 1000;
  return Number.isFinite(s) && s >= 0 ? (s < 10 ? s.toFixed(1) : Math.round(s)) : null;
}

/** Where a KOT's time went: getting to the print device, then the printer itself. */
function jobTimings(j) {
  if (j.status !== "printed") return null;
  const reach = seconds(j.created_at, j.first_sent_at);
  const print = seconds(j.sent_at, j.printed_at);
  const total = seconds(j.created_at, j.printed_at);
  const retries = Math.max((j.attempts || 1) - 1, 0);
  const parts = [
    total != null && `${total}s total`,
    reach != null && `device got it in ${reach}s`,
    print != null && `printer took ${print}s`,
    retries > 0 && `${retries} ${retries === 1 ? "retry" : "retries"}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
const KIND_LABEL = { kot: "KOT", kot_void: "Cancelled KOT", test: "Test print", bill: "Bill" };

export function PrintersView() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== "staff";
  const { data, isLoading, error } = usePrinting();
  const [printerDrawer, setPrinterDrawer] = React.useState(null); // {} = new, printer = edit
  const [stationDrawer, setStationDrawer] = React.useState(null);
  const [pairing, setPairing] = React.useState(false);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-48 rounded-card" />
        <Skeleton className="h-48 rounded-card" />
      </div>
    );
  }
  if (error || !data) return <EmptyState title="Couldn't load printers" body={error?.message ?? "Try again in a moment."} />;

  const { printers, stations, agents, settings, failed_today: failedToday } = data;
  const offlineAgents = agents.filter((a) => !a.online && printers.some((p) => p.agent_id === a.id && p.enabled));

  return (
    <div className="pb-16">
      <PageHeader
        title="Printers"
        description="Kitchen order tickets (KOTs) print by themselves when an order goes to the kitchen. Connect a device at the restaurant, add your printers, and choose which dishes go to which printer."
        actions={
          isOwner && (
            <Button variant="primary" onClick={() => setPrinterDrawer({})} disabled={!agents.length && !settings.printnode_connected}>
              <Plus /> Add printer
            </Button>
          )
        }
      />

      <div className="max-w-5xl space-y-6">
        {isOwner && <BillFormatCard />}
        {failedToday > 0 && (
          <Callout tone="red" icon={<AlertTriangle />} title={`${failedToday} KOT${failedToday > 1 ? "s" : ""} didn't print today`}>
            Check the printer has paper and is switched on, then press Retry under Recent prints.
          </Callout>
        )}
        {offlineAgents.map((a) => (
          <Callout key={a.id} tone="amber" icon={<AlertTriangle />} title={`${a.name} is offline`}>
            KOTs for its printers can't print. Check the {a.platform === "android" ? "tablet is on and the app is open" : "PC is on and connected to the internet"}.
          </Callout>
        ))}

        <SetupSteps agents={agents} printers={printers} />

        <DevicesCard agents={agents} isOwner={isOwner} onAdd={() => setPairing(true)} />
        <PrintersCard printers={printers} isOwner={isOwner} onEdit={setPrinterDrawer} billPrinterId={settings.bill_printer_id} />
        <StationsCard stations={stations} printers={printers} isOwner={isOwner} onEdit={setStationDrawer} />
        {isOwner && <RulesCard settings={settings} printers={printers} />}
        <JobsCard />
      </div>

      {pairing && <PairingDrawer onClose={() => setPairing(false)} />}
      {printerDrawer && (
        <PrinterDrawer printer={printerDrawer} data={data} onClose={() => setPrinterDrawer(null)} />
      )}
      {stationDrawer && <StationDrawer station={stationDrawer} printers={printers} onClose={() => setStationDrawer(null)} />}
    </div>
  );
}

function SetupSteps({ agents, printers }) {
  if (agents.length && printers.length) return null;
  const steps = [
    { done: agents.length > 0, title: "Connect a device", body: "The Windows PC or Android tablet the printers are connected to." },
    { done: printers.length > 0, title: "Add your printers", body: "Pick them from what the device found, then press Test print." },
    { done: false, title: "Optional: kitchen stations", body: "Send drinks to the bar printer and food to the kitchen." },
  ];
  return (
    <Card>
      <div className="grid gap-px overflow-hidden rounded-card sm:grid-cols-3">
        {steps.map((s, i) => (
          <div key={s.title} className="flex gap-3 p-4">
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                s.done ? "bg-tone-green text-white" : "bg-surface-alt text-text-muted"
              )}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <div>
              <p className="text-[13px] font-semibold text-text">{s.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-text-muted">{s.body}</p>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ devices

function DevicesCard({ agents, isOwner, onAdd }) {
  const revoke = useRevokeAgent();
  return (
    <Card>
      <CardHeader
        title="Print devices"
        description="A Windows PC running the Print Bridge, or an Android tablet running the HelloTable app. It sends KOTs to the printers it can reach."
        actions={isOwner && <Button onClick={onAdd}><Plus /> Connect a device</Button>}
      />
      {agents.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-text-muted">No device connected yet.</p>
      ) : (
        <ul className="divide-y divide-border/70 border-t border-border/70">
          {agents.map((a) => {
            const Icon = a.platform === "android" ? Smartphone : a.platform === "windows" ? Monitor : Laptop;
            return (
              <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                <Icon className="size-5 text-text-subtle" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-text">{a.name}</p>
                  <p className="text-xs text-text-muted">
                    {a.platform === "android" ? "Android app" : "Print Bridge"} {a.version ? `${a.version} · ` : ""}
                    {a.online ? "connected" : `last seen ${formatDateTimeIST(a.last_seen_at) || "never"}`}
                  </p>
                </div>
                <Badge tone={a.online ? "green" : "amber"} dot>{a.online ? "Online" : "Offline"}</Badge>
                {isOwner && (
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    onClick={() => window.confirm(`Remove ${a.name}? Its printers stop printing until you connect it again.`) && revoke.mutate(a.id)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function PairingDrawer({ onClose }) {
  const [code, setCode] = React.useState(null);
  const [err, setErr] = React.useState(null);
  const [now, setNow] = React.useState(Date.now());
  const [platform, setPlatform] = React.useState("windows");
  const server = (import.meta.env.VITE_API_BASE_URL || import.meta.env.NEXT_PUBLIC_API_BASE_URL || window.location.origin).replace(/\/$/, "");

  const fresh = React.useCallback(() => {
    setErr(null);
    createPairingCode().then(setCode).catch((e) => setErr(e.message));
  }, []);
  React.useEffect(fresh, [fresh]);
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const left = code ? Math.max(0, Math.floor((new Date(code.expires_at).getTime() - now) / 1000)) : 0;
  const command = code ? `printbridge pair ${code.code} --server ${server}` : "";

  return (
    <Drawer open onOpenChange={onClose} title="Connect a print device" description="The code works once and for 10 minutes.">
      <div className="space-y-5">
        <div className="rounded-card border border-border bg-surface-alt/50 p-5 text-center">
          {err ? (
            <p className="text-[13px] text-tone-red-fg">{err}</p>
          ) : code ? (
            <>
              <p className="font-mono text-4xl font-semibold tracking-[0.3em] text-text">{code.code}</p>
              <p className="mt-2 text-xs text-text-muted">
                {left > 0 ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Expired"}
              </p>
            </>
          ) : (
            <Skeleton className="mx-auto h-10 w-48" />
          )}
          {(left === 0 || err) && code !== null && (
            <Button size="sm" className="mt-3" onClick={fresh}><RefreshCw /> New code</Button>
          )}
        </div>

        <Segmented
          value={platform}
          onChange={setPlatform}
          options={[{ value: "windows", label: "Windows PC", icon: Monitor }, { value: "android", label: "Android tablet", icon: Smartphone }]}
        />

        {platform === "windows" ? (
          <ol className="list-decimal space-y-3 pl-5 text-[13px] leading-5 text-text">
            <li>On the PC the printers are connected to, download <b>printbridge.exe</b> (ask HelloTable support for the link).</li>
            <li>
              Open <b>Command Prompt as Administrator</b> in the download folder and run:
              <div className="mt-2 flex items-center gap-2 rounded-md bg-surface-alt px-3 py-2 font-mono text-xs">
                <span className="min-w-0 flex-1 break-all">{command || "…"}</span>
                <Button size="icon-sm" variant="ghost" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(command)}><Copy /></Button>
              </div>
            </li>
            <li>Then run <code className="rounded bg-surface-alt px-1.5 py-0.5 text-xs">printbridge install</code> so it starts with Windows.</li>
            <li>The PC appears under Print devices within a minute, with the printers it found.</li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-3 pl-5 text-[13px] leading-5 text-text">
            <li>
              Install the <b>HelloTable Print</b> app on the tablet.
              <AndroidAppDownload />
            </li>
            <li>Pair the Bluetooth printer in the tablet's Bluetooth settings (PIN is usually 0000 or 1234).</li>
            <li>Open the <b>HelloTable Print</b> app, tap <b>Connect</b>, and enter the server address and the code above.</li>
            <li>Keep the app's "Printing" notification on: it lets KOTs print with the screen off.</li>
          </ol>
        )}
      </div>
    </Drawer>
  );
}

/**
 * Download for the Android print app, hosted in R2. The QR code lets a tablet grab it straight from the
 * PC screen; on the tablet itself, the button downloads it.
 */
function AndroidAppDownload() {
  const { data, isLoading } = usePrinting({ poll: false });
  const app = data?.apps?.android;
  const [qr, setQr] = React.useState(null);
  React.useEffect(() => {
    if (!app?.url) return undefined;
    let live = true;
    QRCode.toDataURL(app.url, { width: 240, margin: 1, errorCorrectionLevel: "M" })
      .then((d) => live && setQr(d))
      .catch(() => live && setQr(null));
    return () => {
      live = false;
    };
  }, [app?.url]);

  if (isLoading) return <Skeleton className="mt-2 h-24 w-full" />;
  if (!app) return <p className="mt-1 text-xs text-text-muted">The download isn't available yet. Ask HelloTable support for the app.</p>;
  const size = app.size_bytes ? ` · ${(app.size_bytes / 1e6).toFixed(1)} MB` : "";
  return (
    <div className="mt-2 flex flex-col gap-3 rounded-md border border-border bg-surface-alt/50 p-3 sm:flex-row sm:items-center">
      {qr && <img src={qr} alt="QR code to download the HelloTable Print app" className="size-28 shrink-0 self-center rounded bg-white p-1" />}
      <div className="min-w-0 space-y-2">
        <a href={app.url} download className={buttonVariants({ size: "sm" })}>
          <Download /> Download app
        </a>
        <p className="text-xs text-text-muted">Version {app.version}{size}. Scan the code with the tablet's camera, or open this page on the tablet and tap Download.</p>
        <p className="text-xs text-text-muted">When Android asks, allow installing apps from this source (Chrome or Files).</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ printers

function connectionText(p) {
  if (p.delivery === "printnode") return `PrintNode printer #${p.printnode_printer_id}`;
  const t = p.transport || {};
  const via = p.agent_name ? ` · via ${p.agent_name}` : "";
  if (t.type === "tcp") return `${t.address}:${t.port || 9100}${via}`;
  if (t.type === "windows") return `“${t.queue}”${via}`;
  return `${t.address || ""}${via}`;
}

function PrintersCard({ printers, isOwner, onEdit, billPrinterId }) {
  const test = useTestPrint();
  const [preview, setPreview] = React.useState(null);
  return (
    <Card>
      <CardHeader title="Printers" description="Each printer's connection and paper size. Press Test print after adding one." />
      {printers.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-text-muted">No printers yet. Connect a device first, then add the printers it found.</p>
      ) : (
        <Table className="border-t border-border/70">
          <THead>
            <tr>
              <TH>Printer</TH>
              <TH>Connection</TH>
              <TH>Status</TH>
              <TH align="right"> </TH>
            </tr>
          </THead>
          <TBody>
            {printers.map((p) => {
              const conn = p.delivery === "printnode" ? { label: "PrintNode", icon: Cloud } : CONNECTION[p.transport?.type] ?? CONNECTION.tcp;
              const Icon = conn.icon;
              return (
                <TR key={p.id}>
                  <TD>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-text-muted">
                      {p.profile.paper_mm}mm{p.shared ? " · shared with another POS" : ""}{p.enabled ? "" : " · switched off"}
                      {(billPrinterId === p.id || (!billPrinterId && printers.length === 1)) && " · prints bills"}
                    </p>
                  </TD>
                  <TD>
                    <p className="flex items-center gap-1.5 text-[13px]"><Icon className="size-3.5 text-text-subtle" />{conn.label}</p>
                    <p className="text-xs text-text-muted">{connectionText(p)}</p>
                  </TD>
                  <TD>
                    <Badge tone={p.agent_online === false ? "amber" : STATUS_TONE[p.status] ?? "gray"} dot>
                      {p.agent_online === false ? "Device offline" : STATUS_LABEL[p.status] ?? p.status}
                    </Badge>
                    {p.last_error && (p.status === "error" || p.status === "retrying") && (
                      <p className={cn("mt-1 max-w-[260px] truncate text-xs", p.status === "error" ? "text-tone-red-fg" : "text-text-muted")} title={p.last_error}>
                        {p.status === "retrying" ? `Trying again by itself. Last try: ${p.last_error}` : p.last_error}
                      </p>
                    )}
                  </TD>
                  <TD align="right">
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(p)}>Preview</Button>
                      <Button size="sm" onClick={() => test.mutate(p.id)} loading={test.isPending && test.variables === p.id}>
                        <Printer /> Test print
                      </Button>
                      {isOwner && <Button size="sm" variant="ghost" onClick={() => onEdit(p)}>Edit</Button>}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {preview && (
        <Drawer open onOpenChange={() => setPreview(null)} title={`${preview.name}: sample KOT`} description="Exactly how a ticket is laid out on this paper width.">
          <TicketImage path={`/v1/printing/printers/${preview.id}/preview.png`} />
        </Drawer>
      )}
    </Card>
  );
}

function TicketImage({ path }) {
  const [url, setUrl] = React.useState(null);
  const [err, setErr] = React.useState(null);
  React.useEffect(() => {
    let objectUrl;
    setUrl(null);
    printPreviewBlob(path)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => setErr(e.message));
    return () => objectUrl && URL.revokeObjectURL(objectUrl);
  }, [path]);
  if (err) return <p className="text-[13px] text-tone-red-fg">{err}</p>;
  if (!url) return <Skeleton className="mx-auto h-96 w-72" />;
  return (
    <div className="flex justify-center rounded-card bg-surface-alt p-4">
      <img src={url} alt="Ticket preview" className="max-w-full bg-white shadow-pop" style={{ imageRendering: "pixelated", width: 300 }} />
    </div>
  );
}

const EMPTY_PRINTER = {
  name: "",
  delivery: "agent",
  agent_id: "",
  transport: { type: "tcp", address: "", port: 9100, queue: "", baud: null },
  printnode_printer_id: null,
  profile: { model: "generic_80", text_mode: "auto", cutter: true, beeper: true },
  enabled: true,
  shared: false,
};

function PrinterDrawer({ printer, data, onClose }) {
  const editing = Boolean(printer.id);
  const [form, setForm] = React.useState(() =>
    editing
      ? {
          ...EMPTY_PRINTER,
          ...printer,
          agent_id: printer.agent_id ?? "",
          transport: { ...EMPTY_PRINTER.transport, ...(printer.transport || {}) },
          profile: { model: printer.profile.model, text_mode: printer.profile.text_mode, cutter: printer.profile.cutter, beeper: printer.profile.beeper },
        }
      : { ...EMPTY_PRINTER, agent_id: data.agents.find((a) => a.online)?.id ?? data.agents[0]?.id ?? "", delivery: data.agents.length ? "agent" : "printnode" }
  );
  const save = useSavePrinter();
  const remove = useDeletePrinter();
  const pn = usePrintNodePrinters(form.delivery === "printnode" && data.settings.printnode_connected);
  const agent = data.agents.find((a) => a.id === form.agent_id);
  const t = form.transport;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setT = (patch) => setForm((f) => ({ ...f, transport: { ...f.transport, ...patch } }));
  const setP = (patch) => setForm((f) => ({ ...f, profile: { ...f.profile, ...patch } }));

  const pick = (d) => {
    setT({ type: d.type, address: d.address ?? "", port: d.port ?? 9100, queue: d.queue ?? "" });
    if (!form.name) set({ name: d.type === "windows" ? d.queue : d.type === "tcp" ? "Kitchen printer" : d.name || "Printer" });
  };

  const valid =
    form.name.trim() &&
    (form.delivery === "printnode"
      ? form.printnode_printer_id
      : form.agent_id && (t.type === "windows" ? t.queue : t.address));

  const submit = () => {
    const transport = { type: t.type };
    if (t.type === "tcp") Object.assign(transport, { address: t.address.trim(), port: Number(t.port) || 9100 });
    if (t.type === "windows") transport.queue = t.queue;
    if (t.type === "com" || t.type === "bluetooth") Object.assign(transport, { address: t.address.trim(), baud: t.baud ? Number(t.baud) : null });
    const body = {
      id: printer.id,
      name: form.name.trim(),
      delivery: form.delivery,
      agent_id: form.delivery === "agent" ? form.agent_id : null,
      transport: form.delivery === "agent" ? transport : null,
      printnode_printer_id: form.delivery === "printnode" ? Number(form.printnode_printer_id) : null,
      profile: form.profile,
      enabled: form.enabled,
      // Only a Bluetooth link is held open between tickets, so only there does sharing change anything.
      shared: form.delivery === "agent" && t.type === "bluetooth" ? Boolean(form.shared) : false,
    };
    save.mutate(body, { onSuccess: onClose });
  };

  const discovered = agent?.discovered ?? [];

  return (
    <Drawer
      open
      wide
      onOpenChange={onClose}
      title={editing ? `Edit ${printer.name}` : "Add a printer"}
      footer={
        <>
          {editing && (
            <Button variant="danger-ghost" className="mr-auto" onClick={() => window.confirm(`Remove ${printer.name}?`) && remove.mutate(printer.id, { onSuccess: onClose })}>
              <Trash2 /> Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={submit}>{editing ? "Save" : "Add printer"}</Button>
        </>
      }
    >
      <div className="divide-y divide-border">
        <FormSection title="Name" description="As the kitchen calls it.">
          <TextField label="Printer name" maxLength={60} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Kitchen printer" />
          <label className="flex items-center justify-between gap-4 text-[13px]">
            Printing on
            <Toggle label="Printing on" checked={form.enabled} onChange={(v) => set({ enabled: v })} />
          </label>
        </FormSection>

        <FormSection title="How it's connected">
          {data.settings.printnode_connected && (
            <Segmented
              value={form.delivery}
              onChange={(v) => set({ delivery: v })}
              options={[{ value: "agent", label: "Through a print device" }, { value: "printnode", label: "PrintNode" }]}
            />
          )}
          {form.delivery === "agent" ? (
            <>
              <Select label="Device" value={form.agent_id} onChange={(e) => set({ agent_id: e.target.value })}>
                {data.agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}{a.online ? "" : " (offline)"}</option>
                ))}
              </Select>
              {discovered.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[13px] font-medium text-text">Found by {agent.name}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {discovered.map((d, i) => {
                      const active = d.type === t.type && (d.type === "windows" ? d.queue === t.queue : d.address === t.address);
                      const Icon = (CONNECTION[d.type] ?? CONNECTION.tcp).icon;
                      return (
                        <ChipToggle key={i} active={active} onClick={() => pick(d)}>
                          <Icon className="size-3.5" />
                          {d.type === "tcp" ? d.address : d.queue || d.name || d.address}
                        </ChipToggle>
                      );
                    })}
                  </div>
                </div>
              )}
              <Select label="Connection" value={t.type} onChange={(e) => setT({ type: e.target.value })}>
                <option value="tcp">Wi-Fi / LAN (network printer)</option>
                {agent?.platform !== "android" && <option value="windows">USB printer installed in Windows</option>}
                <option value="bluetooth">Bluetooth</option>
                {agent?.platform !== "android" && <option value="com">COM / serial port</option>}
              </Select>
              {t.type === "tcp" && (
                <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
                  <TextField label="IP address" value={t.address} onChange={(e) => setT({ address: e.target.value })} placeholder="192.168.1.50" hint="Print the printer's self-test page (hold FEED while switching on) to see its IP." />
                  <TextField label="Port" type="number" value={t.port ?? 9100} onChange={(e) => setT({ port: e.target.value })} />
                </div>
              )}
              {t.type === "windows" && (
                <TextField label="Windows printer name" value={t.queue} onChange={(e) => setT({ queue: e.target.value })} placeholder="EPSON TM-T82 Receipt" hint="Exactly as in Windows Settings > Printers. Pick it above if the device found it." />
              )}
              {(t.type === "com" || t.type === "bluetooth") && (
                <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                  <TextField
                    label={agent?.platform === "android" ? "Bluetooth address" : "COM port"}
                    value={t.address}
                    onChange={(e) => setT({ address: e.target.value })}
                    placeholder={agent?.platform === "android" ? "00:11:22:33:44:55" : "COM5"}
                    hint={agent?.platform === "android" ? "Pick the paired printer above." : "A Bluetooth printer paired with Windows shows up as an outgoing COM port."}
                  />
                  {t.type === "com" && <TextField label="Speed (baud)" optional type="number" value={t.baud ?? ""} onChange={(e) => setT({ baud: e.target.value })} placeholder="9600" />}
                </div>
              )}
            </>
          ) : (
            <Select label="PrintNode printer" value={form.printnode_printer_id ?? ""} onChange={(e) => set({ printnode_printer_id: e.target.value })}
              hint={pn.isLoading ? "Loading your PrintNode printers…" : pn.error ? pn.error.message : undefined}>
              <option value="">Choose…</option>
              {(pn.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name} · {p.computer} ({p.state})</option>
              ))}
            </Select>
          )}
        </FormSection>

        {form.delivery === "agent" && t.type === "bluetooth" && (
          <FormSection
            title="Shared with another POS"
            description="Turn on if another billing app (for example Petpooja) also prints to this Bluetooth printer."
          >
            <label className="flex items-center justify-between gap-4 text-[13px]">
              Also used by another app
              <Toggle label="Also used by another app" checked={Boolean(form.shared)} onChange={(v) => set({ shared: v })} />
            </label>
            <p className="mt-2 text-xs leading-5 text-text-muted">
              A Bluetooth printer talks to one device at a time. When this is on, the tablet lets go of the printer right after
              each KOT, so the other app can print too. Each KOT then takes 1-3 seconds longer to start. Needs HelloTable Print
              1.0.4 or newer on the tablet{agent?.version ? ` (this one has ${agent.version})` : ""}.
            </p>
          </FormSection>
        )}

        <FormSection title="Printer model" description="Sets the paper width. Pick Generic 80mm or 58mm if yours isn't listed.">
          <Select label="Model" value={form.profile.model} onChange={(e) => setP({ model: e.target.value })}>
            {data.profiles.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </Select>
          <Select
            label="Text"
            value={form.profile.text_mode}
            onChange={(e) => setP({ text_mode: e.target.value })}
            hint="Automatic prints Hindi and other scripts as a picture, which every printer can do."
          >
            <option value="auto">Automatic (recommended)</option>
            <option value="text">Always text (fastest)</option>
            <option value="image">Always as a picture (for printers that garble text)</option>
          </Select>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5 text-[13px]">
              Cut the paper <Toggle label="Cut the paper" checked={form.profile.cutter} onChange={(v) => setP({ cutter: v })} />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5 text-[13px]">
              Beep on new KOT <Toggle label="Beep" checked={form.profile.beeper} onChange={(v) => setP({ beeper: v })} />
            </label>
          </div>
        </FormSection>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ stations

function StationsCard({ stations, printers, isOwner, onEdit }) {
  const name = (id) => printers.find((p) => p.id === id)?.name;
  return (
    <Card>
      <CardHeader
        title="Kitchen stations"
        description="Split one order across printers: drinks to the bar, tandoor items to the tandoor. Dishes not assigned anywhere go to the main station."
        actions={isOwner && printers.length > 0 && <Button onClick={() => onEdit({})}><Plus /> Add station</Button>}
      />
      {stations.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-text-muted">
          {printers.length ? `No stations: every KOT prints on ${printers[0].name}.` : "Add a printer first."}
        </p>
      ) : (
        <ul className="divide-y divide-border/70 border-t border-border/70">
          {stations.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13px] font-medium text-text">
                  {s.name} {s.is_default && <Badge tone="blue">Main</Badge>}
                </p>
                <p className="text-xs text-text-muted">
                  {name(s.printer_id) ? `Prints on ${name(s.printer_id)}` : "No printer: its KOTs won't print"}
                  {name(s.backup_printer_id) ? ` · backup ${name(s.backup_printer_id)}` : ""}
                  {s.copies > 1 ? ` · ${s.copies} copies` : ""}
                </p>
                {(s.categories.length > 0 || s.is_default) && (
                  <p className="mt-1 text-xs text-text-subtle">
                    {s.categories.length ? s.categories.join(", ") : ""}
                    {s.is_default ? `${s.categories.length ? " + " : ""}everything else` : ""}
                  </p>
                )}
              </div>
              {isOwner && <Button size="sm" variant="ghost" onClick={() => onEdit(s)}>Edit</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function StationDrawer({ station, printers, onClose }) {
  const editing = Boolean(station.id);
  const { data: menu } = useFullMenu();
  const [form, setForm] = React.useState({
    name: station.name ?? "",
    printer_id: station.printer_id ?? printers[0]?.id ?? "",
    backup_printer_id: station.backup_printer_id ?? "",
    copies: station.copies ?? 1,
    categories: station.categories ?? [],
    item_ids: station.item_ids ?? [],
    is_default: station.is_default ?? false,
  });
  const save = useSaveStation();
  const remove = useDeleteStation();
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const categories = (menu?.categories ?? []).map((c) => c.name);
  const toggleCat = (c) => set({ categories: form.categories.includes(c) ? form.categories.filter((x) => x !== c) : [...form.categories, c] });

  return (
    <Drawer
      open
      onOpenChange={onClose}
      title={editing ? `Edit ${station.name}` : "Add a station"}
      footer={
        <>
          {editing && (
            <Button variant="danger-ghost" className="mr-auto" onClick={() => remove.mutate(station.id, { onSuccess: onClose })}>
              <Trash2 /> Remove
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!form.name.trim() || !form.printer_id}
            loading={save.isPending}
            onClick={() => save.mutate({ id: station.id, ...form, name: form.name.trim(), backup_printer_id: form.backup_printer_id || null, copies: Number(form.copies) || 1 }, { onSuccess: onClose })}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <TextField label="Station name" maxLength={40} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Bar" hint="Printed in large letters at the top of the KOT." />
        <Select label="Printer" value={form.printer_id} onChange={(e) => set({ printer_id: e.target.value })}>
          {printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select label="Backup printer" optional value={form.backup_printer_id} onChange={(e) => set({ backup_printer_id: e.target.value })} hint="Used automatically if the main one doesn't print within a minute.">
          <option value="">None</option>
          {printers.filter((p) => p.id !== form.printer_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <TextField label="Copies" type="number" min={1} max={5} value={form.copies} onChange={(e) => set({ copies: e.target.value })} className="max-w-[120px]" />
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-text">Menu categories for this station</p>
          {categories.length === 0 ? (
            <p className="text-xs text-text-muted">Your menu has no categories yet.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <ChipToggle key={c} active={form.categories.includes(c)} onClick={() => toggleCat(c)}>{c}</ChipToggle>
              ))}
            </div>
          )}
        </div>
        <label className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5 text-[13px]">
          Main station (gets every dish not assigned elsewhere)
          <Toggle label="Main station" checked={form.is_default} onChange={(v) => set({ is_default: v })} />
        </label>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ rules

function RulesCard({ settings, printers }) {
  const save = useSavePrintSettings();
  const [key, setKey] = React.useState("");
  const row = (label, field) => (
    <label className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5 text-[13px]">
      {label}
      <Toggle label={label} checked={settings[field]} onChange={(v) => save.mutate({ [field]: v })} />
    </label>
  );
  return (
    <Card>
      <CardHeader title="When things print" />
      <div className="divide-y divide-border px-5">
        <FormSection title="Automatic printing" description="Turn off to print KOTs only by hand from the order.">
          {row("Print KOTs automatically", "auto_print")}
          {settings.auto_print && (
            <Segmented
              value={settings.trigger}
              onChange={(v) => save.mutate({ trigger: v })}
              options={[{ value: "accept", label: "When staff accept the order" }, { value: "create", label: "As soon as it's placed" }]}
            />
          )}
        </FormSection>
        <FormSection
          title="Bills"
          description="Print bill sends the customer's bill here, from any phone or computer. With no printer chosen, bills open in the browser to print."
        >
          <Select
            label="Bill printer"
            value={settings.bill_printer_id ?? ""}
            onChange={(e) => save.mutate({ bill_printer_id: e.target.value })}
          >
            <option value="">{printers.length === 1 ? `Automatic (${printers[0].name})` : "None: print from the browser"}</option>
            {printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </FormSection>
        <FormSection title="On the ticket">
          {row("Print a CANCELLED slip when an order is cancelled", "void_kot")}
          {row("Show prices on KOTs", "show_prices")}
        </FormSection>
        <FormSection title="PrintNode" description="Optional. Only if you already use PrintNode instead of the HelloTable Print Bridge.">
          {settings.printnode_connected ? (
            <div className="flex items-center gap-3">
              <Badge tone="green" dot>Connected</Badge>
              <Button size="sm" variant="danger-ghost" onClick={() => save.mutate({ printnode_api_key: "" })}>Disconnect</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <TextField type="password" placeholder="PrintNode API key" value={key} onChange={(e) => setKey(e.target.value)} />
              <Button disabled={!key.trim()} loading={save.isPending} onClick={() => save.mutate({ printnode_api_key: key.trim() }, { onSuccess: () => setKey("") })}>
                Connect
              </Button>
            </div>
          )}
        </FormSection>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ recent prints

function JobsCard() {
  const { data: jobs = [], isLoading } = usePrintJobs();
  const retry = useRetryPrint();
  const [preview, setPreview] = React.useState(null);
  return (
    <Card>
      <CardHeader title="Recent prints" description="Every KOT and test print, newest first." />
      {isLoading ? (
        <Skeleton className="m-5 h-24" />
      ) : jobs.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-text-muted">Nothing printed yet.</p>
      ) : (
        <Table className="border-t border-border/70">
          <THead>
            <tr>
              <TH>Time</TH>
              <TH>Ticket</TH>
              <TH>Printer</TH>
              <TH>Status</TH>
              <TH align="right"> </TH>
            </tr>
          </THead>
          <TBody>
            {jobs.map((j) => (
              <TR key={j.id}>
                <TD className="whitespace-nowrap text-[13px] text-text-muted">{formatTimeIST(j.created_at)}</TD>
                <TD>
                  <p className="text-[13px] font-medium">
                    {KIND_LABEL[j.kind] ?? j.kind}{j.kot_no ? ` #${j.kot_no}` : ""}{j.reprint ? " (reprint)" : ""}
                  </p>
                  <p className="text-xs text-text-muted">{[j.place, j.station].filter(Boolean).join(" · ")}</p>
                </TD>
                <TD className="text-[13px]">{j.printer_name}</TD>
                <TD>
                  <Badge tone={isRetrying(j) ? "amber" : JOB_TONE[j.status] ?? "gray"} dot>{isRetrying(j) ? "Retrying" : JOB_LABEL[j.status] ?? j.status}</Badge>
                  {j.last_error && j.status !== "printed" && <p className="mt-1 max-w-[240px] truncate text-xs text-text-muted" title={j.last_error}>{j.last_error}</p>}
                  {jobTimings(j) && <p className="mt-1 text-xs text-text-muted">{jobTimings(j)}</p>}
                </TD>
                <TD align="right">
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setPreview(j)}>View</Button>
                    {j.status === "failed" && (
                      <Button size="sm" onClick={() => retry.mutate(j.id)} loading={retry.isPending && retry.variables === j.id}>Retry</Button>
                    )}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {preview && (
        <Drawer open onOpenChange={() => setPreview(null)} title={`${KIND_LABEL[preview.kind] ?? "Ticket"}${preview.kot_no ? ` #${preview.kot_no}` : ""}`} description={preview.printer_name}>
          <TicketImage path={`/v1/printing/jobs/${preview.id}/preview.png`} />
        </Drawer>
      )}
    </Card>
  );
}

export default PrintersView;
