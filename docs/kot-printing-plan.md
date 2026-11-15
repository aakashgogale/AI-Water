# KOT Printing: Implementation Plan (trimmed scope)

> Status (15 Nov 2026): implemented. Setup and testing steps are in [kot-printing-setup.md](kot-printing-setup.md).

Goal: when an order is accepted, print the kitchen order ticket (KOT) automatically on the right printer in the kitchen. Cover the setups restaurants actually use:
- a **Windows billing PC** with a LAN/Wi‑Fi or USB printer
- an **Android tablet** with a Bluetooth or LAN printer

Everything else is deferred until customers ask for it (see §7).

Estimate: **about 6–7 weeks** for one developer, plus an optional 2–3 day quick win first.

---

## 1. The core constraint and the design

The backend runs in the cloud, and the panel is a web app. A web page can't open a raw socket to `192.168.1.50:9100`, can't talk to Bluetooth Classic printers, and can't reach a Windows USB printer that has a driver installed. Something has to run at the restaurant and do the sending.

**Design: the server renders, the device delivers.**

```
Order accepted ──► Backend: routing ─► KOT render (bytes per printer profile) ─► print_jobs (queued)
                                                                                    │
                          ┌──────────────── delivery channel ───────────────────────┤
                          ▼                          ▼                               ▼
                 Windows Print Bridge          Android app                 (optional, interim)
                 LAN 9100 + Windows       Bluetooth Classic + LAN            PrintNode API
                 print queue (USB)              (tablets)
                          └──────── ack: printed / failed ──────────┘──► job status + panel alert
```

- **The backend owns all formatting.** Each printer gets a finished byte stream, and every delivery channel is a pipe that writes bytes and reports back. Swapping or adding a channel never changes the KOT layout.
- **Delivery uses what we already have**: `EventBus` plus the WebSocket hub ([event_bus.py](../backend/app/modules/realtime/event_bus.py), [ws_hub.py](../backend/app/modules/realtime/ws_hub.py)). The hub already replays missed events with `resume`/`last_seq`, so a device that reconnects gets the jobs it missed.
- **Printing is driven by the job queue.** A job stays `queued` until a device confirms it. Retries, the backup printer, and an alert in the panel take care of failures.

---

## 2. Coverage in this scope

| Transport | Typical printers | Delivered by |
|---|---|---|
| LAN / Wi‑Fi raw TCP 9100 | Epson TM‑T82, TVS RP‑3230, Xprinter XP‑N160, Rongta, Posiflex, Star in ESC/POS mode | Windows Bridge, Android app |
| USB through the Windows print queue (driver installed) | Almost every USB thermal printer on Windows | Windows Bridge (raw job: `OpenPrinter`/`WritePrinter`, datatype `RAW`) |
| Bluetooth paired to the Windows PC | 58/80mm portables | Windows Bridge, through the paired COM port |
| Bluetooth Classic SPP | Low-cost 58/80mm portables (Everycom, Rugtek, Xprinter BT, Milestone) | Android app |
| USB / serial / LAN (interim) | Anything visible to a PC running PrintNode | PrintNode, optional |

**Command language:** ESC/POS, which covers Epson and nearly every clone. A **raster (bitmap) mode** sends the whole KOT as an image (`GS v 0`). It's used for printers that only partly support ESC/POS, and automatically for non-Latin text (Hindi, Marathi, Tamil and others), which ESC/POS code pages can't print.

**Printer profile:** paper width 58/80mm, dots (384/576), characters per line (32/48), code page, `text_mode` (native or raster), cutter, beeper. Built-in profiles: Generic 58mm, Generic 80mm, plus about 10 common models.

---

## 3. Backend (`backend/app/modules/printing/`): about 2 weeks

### Data model (MongoDB)

```
print_agents   { _id, cafe_id, name, platform(windows|android), version, token_hash, last_seen_at }
printers       { _id, cafe_id, name, agent_id|null, delivery(agent|printnode),
                 transport{ type: tcp|os_queue|com|bt_spp, address, port, queue_name, mac, printnode_id },
                 profile{ model_key, paper_mm, dots, cpl, codepage, text_mode, cutter, beeper },
                 status(online|offline|error), last_status_at }
stations       { _id, cafe_id, name, primary_printer_id, backup_printer_id, copies,
                 category_ids[], item_ids[], is_default }
print_jobs     { _id, cafe_id, order_id, kind(kot|kot_addon|kot_void|test), kot_no, station_id, printer_id,
                 payload_b64, status(queued|sent|printed|failed|cancelled), attempts, last_error,
                 idempotency_key, created_at, sent_at, printed_at }
counters       { cafe_id, key:"kot_no:YYYY-MM-DD", seq }     # the existing counters collection
```

### Files

| File | Responsibility |
|---|---|
| `models.py` | Pydantic schemas |
| `routing.py` | Splits an order's items into stations by item, then category, then the default station |
| `kot.py` | Builds a printer-independent `KotDoc`: KOT number, table/takeaway, order number, time, items with quantity, add-ons, `special_instructions`, order `notes`, ADD‑ON/VOID/REPRINT banner |
| `render/escpos.py` | `KotDoc` plus profile → ESC/POS bytes (large quantities, bold, cut, beep) |
| `render/raster.py` | Pillow and Noto fonts → 1‑bit bitmap → `GS v 0`. Also used for the PNG preview in the panel. |
| `jobs.py` | Creates jobs idempotently on `order_id+station+kind+revision`, dispatches them, retries with backoff, then the backup printer, then `failed` and an alert |
| `delivery/agent.py` | Sends the `print.job` event to the owning agent and handles `print.ack` |
| `delivery/printnode.py` | Optional: `POST /printjobs` with `contentType: raw_base64` and polls the job state |
| `router.py` | CRUD for printers, stations and agents; test print; reprint; preview PNG; pairing; job list |

### Triggers

The module subscribes to the `EventBus` on the server side, so the order endpoints don't need editing:
- `order.status_changed` to accepted (configurable: on accept or on create) → KOT per station.
- Items added to an order that already has a KOT → **ADD‑ON KOT** with only the new items.
- Item or order cancelled after printing → **VOID KOT**.
- Manual reprint → a KOT with a REPRINT banner, recorded in the audit log.

### Agent auth

1. In the panel, Settings › Printers › Add device shows a 6‑digit code that lasts 10 minutes.
2. The agent sends the code and gets a device token. Only its hash is stored. The token is scoped to the `print_agent` role and one cafe, and can be revoked.
3. The agent uses the token to get WebSocket tickets (a new role in `create_ws_ticket`).

`_should_deliver_event` sends `print.job` only to the agent that owns the printer.

---

## 4. Windows Print Bridge (`print-bridge/`): about 2.5 weeks

- **Go**, built as a single `.exe` and installed as a **Windows service** with a tray icon.
- Transports: TCP 9100, Windows print queue (raw), and COM port (Bluetooth paired to the PC, and USB‑serial).
- Discovery: lists Windows print queues and COM ports, scans the local subnet for port 9100, and checks mDNS `_pdl-datastream._tcp`. Results are reported to the backend, and the panel lists them as "Found printers" with **Add** and **Test print**.
- Resilience: an on-disk queue of jobs that haven't been acknowledged, dedupe by `job_id`, automatic reconnect with `resume`.
- Shipping: signed installer (code signing certificate, about $200–400/yr) and auto-update from a signed release manifest.

## 5. Android app (`print-app/`): about 2.5 weeks

- A small **native Kotlin app** (built as a standalone print agent rather than a Capacitor wrapper around the panel, which is less to maintain; staff use the panel in Chrome on the same tablet). It covers **Bluetooth Classic SPP** (RFCOMM `00001101‑0000‑1000‑8000‑00805F9B34FB`) and **TCP 9100**.
- A foreground service keeps the WebSocket open and prints even when the screen is off. Battery optimisation exemption is requested during setup.
- APK first, then the Play Store ($25 one-time).

## 6. Panel UI: Settings › Printers (part of the backend's 2 weeks)

- **Devices**: paired Bridges and Android apps, whether each is online, its version, Revoke.
- **Printers**: found and added printers, profile picker, **Test print**, **Preview** (a PNG of exactly what will print), status.
- **Stations**: Kitchen, Bar and others; categories and items; primary and backup printer; copies.
- **Rules**: print on accept or on create, ADD‑ON and VOID KOTs, show prices (off by default).
- **Jobs**: the last 200 jobs with status, error and Reprint. A failed KOT sets off the order ringtone and an alert in [PhoneAlerts.jsx](../frontend/src/modules/restaurant/components/PhoneAlerts.jsx).
- **Order drawer**: Reprint KOT button and a "KOT #12 printed 7:42 pm ✓" badge in [OrderDetailDrawer.jsx](../frontend/src/modules/restaurant/components/OrderDetailDrawer.jsx).

---

## 7. Phases

| Phase | Scope | Estimate |
|---|---|---|
| 0. Quick win (optional) | 58/80mm KOT HTML page plus a "Print KOT" button using `window.print()` | 2–3 days |
| **1. Backend + UI** | The `printing` module, ESC/POS and raster renderers, jobs, pairing, Settings › Printers, preview | 2 weeks |
| 1b. PrintNode interim (optional) | `delivery/printnode.py` so restaurants can print during PrintNode's 2 free months while the Bridge is built | 2–3 days |
| **2. Windows Print Bridge** | LAN, print queue, COM, discovery, signed installer, auto-update | 2.5 weeks |
| **3. Android app** | Capacitor app, Bluetooth Classic and LAN, foreground service | 2.5 weeks |

**Deferred until customers ask:** macOS/Linux/Raspberry Pi Bridge, direct USB without a driver (libusb), Bluetooth LE printers, browser direct printing (WebUSB/Web Serial/Web BT), Star CloudPRNT and Epson Server Direct Print, Star Line mode, paper‑out/cover‑open status, label printers, bills through the same pipeline.

---

## 8. Testing without a printer

All of this can be built and tested without owning a KOT printer. Real hardware is needed only once, at the end.

| Layer | How to test without a printer |
|---|---|
| KOT layout | The **Preview** endpoint renders the KOT as a PNG at the printer's real width. Golden tests compare it with reference images. |
| ESC/POS bytes | **Virtual printer** (`tools/fake_printer.py`): a TCP server on port 9100 that receives jobs, decodes the ESC/POS into a receipt image and text, and saves it to `tools/out/`. Decoding uses the open-source `escpos-tools` (`esc2html`) or our own decoder. CI uses it for byte-level checks. |
| Windows Bridge, LAN | Add a printer in the panel as `127.0.0.1:9100`, which points at the virtual printer. |
| Windows Bridge, print queue (USB path) | Add a Windows printer with the "Generic / Text Only" driver on a **Standard TCP/IP port pointing to 127.0.0.1:9100**. The raw job goes through the real Windows print queue into the virtual printer. |
| Android Bluetooth | A **second Android phone** running a virtual Bluetooth printer app (for example RawBT's open-source *Virtual POS printer*, which accepts ESC/POS over Bluetooth or port 9100 and shows the receipt). |
| Failure cases | The virtual printer has switches to drop the connection, hang, or reject. Test by restarting the Bridge mid-job and accepting two orders in the same second. The rule is exactly one KOT per station: no losses, no duplicates. |
| Final check | Buy **one cheap printer**: a 58mm Bluetooth+USB thermal (about ₹1,500–2,500) covers Bluetooth and USB, and an 80mm LAN+USB one (about ₹5,000–8,000) covers LAN. Or run the final check at a pilot restaurant on their own printer. |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Duplicate KOTs from retries or replays | Idempotency key per job, agent-side dedupe by `job_id`, reprints only on explicit request |
| A KOT is lost silently | A job stays queued until acknowledged. After 30s without an acknowledgement it goes to the backup printer and the panel rings. |
| Clone printers that only partly support ESC/POS | Raster mode for that printer |
| Android kills the background service | Foreground service, battery exemption during setup, a heartbeat alert in the panel when the agent goes quiet |
| SmartScreen or antivirus blocks the Bridge | Signed installer and signed updates |
| Security of devices at the restaurant | Device tokens scoped to one cafe, outbound-only connections, revocable from the panel |
