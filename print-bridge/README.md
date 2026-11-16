# HelloTable Print Bridge

A small Windows service that prints HelloTable KOTs on the restaurant's printers:
- LAN/Wi‑Fi (raw TCP 9100)
- USB printers installed in Windows (sent as a raw job through the print queue)
- COM ports, which includes Bluetooth printers paired with Windows

It connects out to the HelloTable API and never listens on the network.

```
go build -o dist/printbridge.exe .                 # Windows
GOOS=linux GOARCH=arm64 go build -o dist/printbridge-linux-arm64 .   # Raspberry Pi (LAN/COM; CUPS for USB)

printbridge pair <code> --server https://api.example.com [--name "Counter PC"]
printbridge install        # Windows service, auto-start (run as Administrator)
printbridge run            # foreground, for testing
printbridge discover       # list printers this PC can see
printbridge test tcp:192.168.1.50 | windows:"EPSON TM-T82 Receipt" | com:COM5
printbridge uninstall
```

- Config and the printed-job log live in `%ProgramData%\HelloTablePrintBridge` (set `PRINTBRIDGE_DIR` to override).
- How it works: a WebSocket wakes it when a job arrives, and it also polls every 20 seconds as a fallback. Each job is acknowledged.
- Jobs already printed are remembered for 48 hours, so a retried job is confirmed without printing twice.

Full setup: [../docs/kot-printing-setup.md](../docs/kot-printing-setup.md).
