# KOT Printing: Setup Guide

Covers three things: running it on your dev machine with no printer (§1), deploying it (§2), and setting up a real restaurant (§3). The design and the reasons behind it are in [kot-printing-plan.md](kot-printing-plan.md).

## What's in the repo

| Part | Where | What it does |
|---|---|---|
| Backend module | `backend/app/modules/printing/` | Routes dishes to stations, lays out the KOT, renders ESC/POS or an image, runs the job queue, retries, switches to the backup printer, sends alerts, handles device pairing, and talks to PrintNode (optional) |
| Panel page | `frontend/.../views/PrintersView.jsx` (sidebar: **Printers**) | Devices, printers, stations, rules, recent prints, previews. The order drawer gets **Print / Reprint KOT**. |
| Windows Print Bridge | `print-bridge/` (Go) | A Windows service that prints to LAN, USB (Windows printer) and COM/Bluetooth printers, and finds printers by itself |
| Android app | `print-app/` (Kotlin) | Prints to Bluetooth and Wi‑Fi printers from a tablet, in the background |
| Virtual printer | `tools/fake_printer.py` | Pretends to be a network KOT printer and saves every ticket as a PNG |

---

## 1. Try it on your machine without a printer

**Terminal 1: virtual printer**
```
cd AI-Water
backend\.venv\Scripts\python tools\fake_printer.py
```
For a second station, run another one: `--port 9101 --name Bar`. For 58mm paper, add `--width 384`.

**Terminal 2: backend.** Run `run_backend.bat` as usual. Restart it if it was already running: new indexes and the print sweeper start at boot.

**Terminal 3: panel.** Run `run_frontend.bat`.

**Terminal 4: build the Print Bridge** (needs Go 1.22 or newer):
```
cd AI-Water\print-bridge
go build -o dist\printbridge.exe .
```

**In the panel** (sign in as the owner):
1. Go to **Printers › Connect a device › Windows PC**. Copy the command it shows and run it in Terminal 4:
   ```
   dist\printbridge.exe pair 123456 --server http://localhost:8000
   dist\printbridge.exe run
   ```
   Within a few seconds the device shows **Online**. `run` keeps it in the window. Use `install` only on a real restaurant PC.
2. Click **Add printer**. Under "Found by …", click the `127.0.0.1` / LAN chip, or type IP `127.0.0.1`. Pick the model **Generic 80mm**, then click **Add printer**.
3. Click **Test print**. Terminal 1 shows the ticket, and the PNG lands in `tools/out/`.
4. Place an order from **New order** (it goes straight to Preparing), or accept a QR order. The KOT prints within about a second.
5. Optional: under **Kitchen stations**, add *Bar* on the second fake printer (port 9101) with the *Beverages* category. An order with a coffee and a burger then prints two KOTs.
6. Failure test: stop the fake printer (Ctrl+C) and place an order. After about a minute the panel rings: **"KOT #n didn't print"**. Start the fake printer again, then click **Retry** under Recent prints.

**Test the USB path without USB:** in Windows Settings › Printers, add a printer with the **Generic / Text Only** driver on a **Standard TCP/IP port** pointing to `127.0.0.1`. In the panel, choose *USB printer installed in Windows* and that printer's name. The job then goes through the real Windows print queue into the fake printer.

**Tests:**
```
cd backend
.venv\Scripts\python -m pytest tests\test_printing.py -q
```

---

## 2. Deploy

**Backend.** No new environment variables are needed. Indexes are created at startup. For Hindi and other Indian scripts on KOTs, the server needs fonts and text shaping:
- Debian/Ubuntu images: `apt-get install -y fonts-noto-core libraqm0`
- Without these, Latin-script KOTs still print as text. Non-Latin dish names print as an image with a fallback font, and conjuncts may not join properly.
- Optional: `KOT_FONT_PATH=/path/to/font.ttf` overrides the Latin font.

**Frontend.** Build and deploy as usual.

**Print Bridge release.** Build `GOOS=windows GOARCH=amd64 go build -ldflags "-s -w" -o printbridge.exe .` from `print-bridge/`. Before handing it to restaurants:
- Sign it with a code-signing certificate. Without one, Windows SmartScreen warns "unknown publisher".
- Host it at a fixed URL, and replace the "ask HelloTable support for the link" line in the pairing drawer (`PrintersView.jsx`) with that URL.

**Android app.**
1. Test build: run `gradlew.bat assembleDebug` in `print-app/`, or open the folder in Android Studio.
2. Release: from `backend/`, run `venv\Scripts\python -m scripts.publish_print_app`. It builds the signed APK and uploads it to the public R2 bucket. Restaurants download it from **Printers › Connect a device › Android tablet** (a button, plus a QR code for scanning from the PC screen). Raise the version first: see `print-app/README.md`.
3. Keep the signing key (`print-app/keystore.properties` and `.jks`, not in git) backed up: updates must be signed with the same key.
4. The app compiles, but it hasn't been run on a device yet. Test it on a real tablet with a Bluetooth printer before rollout.

---

## 3. Set up a restaurant

**Windows PC with a USB or LAN printer** (most restaurants):
1. Install the printer's own Windows driver if it's USB, and check it prints a Windows test page.
2. In the panel, go to **Printers › Connect a device › Windows PC** and copy the command.
3. On the PC, put `printbridge.exe` in a folder, open **Command Prompt as Administrator** there, and run:
   ```
   printbridge pair <code> --server https://<your-api-host>
   printbridge install
   ```
   The service starts with Windows and restarts itself if it crashes. The log is at `C:\ProgramData\HelloTablePrintBridge\bridge.log`.
4. In the panel, click **Add printer** and pick it from "Found by …":
   - a Windows printer name for USB
   - an IP for a LAN printer (print the printer's self-test page to see its IP; usually you hold FEED while switching it on)
5. Pick the model, then click **Test print**.
6. Optional: set up stations, backup printers, and copies.

**Android tablet with a Bluetooth printer:**
1. Pair the printer in Android Bluetooth settings. The PIN is usually `0000` or `1234`.
2. Install HelloTable Print. In the panel, go to **Printers › Connect a device › Android tablet**, then enter the server address and code in the app.
3. Allow **Nearby devices** and **Notifications**, and accept "ignore battery optimisation". Without these, Android may stop printing when the screen is off.
4. In the panel, click **Add printer**, pick the device, choose **Bluetooth**, and pick the paired printer from "Found by …".

**Bluetooth printer on a Windows PC:** pair it in Windows. It gets an *outgoing COM port*, which you can see under Bluetooth › More Bluetooth settings › COM Ports. Add it as **COM / serial port** with that COM number.

**Already using PrintNode:** go to **Printers › When KOTs print › PrintNode**, paste the API key, then add the printer with **Connection: PrintNode**.

## Checks after setup

- [ ] **Test print** comes out cleanly, and the width and cut are right. If text is garbled, set **Text: Always as a picture**.
- [ ] A real order prints a KOT within a few seconds of being accepted.
- [ ] Unplug the printer and place an order: the panel shows "didn't print" within about a minute.
- [ ] Restart the PC or tablet: the device comes back **Online** without anyone touching it.
