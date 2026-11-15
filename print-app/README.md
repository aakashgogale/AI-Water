# HelloTable Print (Android)

An Android app that prints HelloTable KOTs from a tablet or phone on paired **Bluetooth** printers (SPP) and **Wi‑Fi/LAN** printers (TCP 9100).
- It runs as a foreground service with a "Printing" notification, so it keeps printing when the screen is off.
- It starts again after a reboot.

**Build:** open this folder in Android Studio, let it sync (it creates the Gradle wrapper), then use Build › Generate Signed APK.
- minSdk 24, targetSdk 34.
- Its only dependency is OkHttp.

**Status:** written but **not yet compiled or device-tested**. There was no Android SDK on the machine it was written on. Before rollout, build it and test with a real Bluetooth printer.

Setup for restaurants: [../docs/kot-printing-setup.md](../docs/kot-printing-setup.md) §3.
