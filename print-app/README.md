# HelloTable Print (Android)

An Android app that prints HelloTable KOTs from a tablet or phone on paired **Bluetooth** printers (SPP) and **Wi‑Fi/LAN** printers (TCP 9100).
- It runs as a foreground service with a "Printing" notification, so it keeps printing when the screen is off.
- It starts again after a reboot.

**Build:** `gradlew.bat assembleDebug` (needs JDK 17 and the Android SDK; put `sdk.dir=C:/path/to/Android/Sdk` in `local.properties`). The APK lands in `app/build/outputs/apk/debug/`. For a release build, use Android Studio › Build › Generate Signed APK.
- minSdk 24 (Android 7), targetSdk 34.
- Gradle 8.9, AGP 8.5.2, Kotlin 1.9.24. Its only dependency is OkHttp.

**Status:** compiles (debug APK builds cleanly), but **not yet device-tested**. Before rollout, test it on a real tablet with a Bluetooth printer.

Setup for restaurants: [../docs/kot-printing-setup.md](../docs/kot-printing-setup.md) §3.
