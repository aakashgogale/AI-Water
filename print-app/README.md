# HelloTable Print (Android)

An Android app that prints HelloTable KOTs from a tablet or phone on paired **Bluetooth** printers (SPP) and **Wi‑Fi/LAN** printers (TCP 9100).
- It runs as a foreground service with a "Printing" notification, so it keeps printing when the screen is off.
- It starts again after a reboot.

**Build:** `gradlew.bat assembleDebug` (needs JDK 17 and the Android SDK; put `sdk.dir=C:/path/to/Android/Sdk` in `local.properties`). The APK lands in `app/build/outputs/apk/debug/`.

**Release and publish:** restaurants download the app from the Printers page (Connect a device › Android tablet). It's served from the public R2 bucket.
1. Raise `versionCode` and `versionName` in `app/build.gradle.kts`, and `APP_VERSION` in `Api.kt`.
2. From `backend/`, run `venv\Scripts\python -m scripts.publish_print_app`. It builds the signed release APK, uploads it to R2 using `backend/.env`, and points the Printers page at it (live within 5 minutes).

**Signing key:** `keystore.properties` and `hellotable-print-release.jks` in this folder. They are not in git. **Back both up somewhere safe.** Every update must be signed with this key, or tablets refuse to install it over the old version, and each restaurant would have to uninstall and pair again.
- minSdk 24 (Android 7), targetSdk 34.
- Gradle 8.9, AGP 8.5.2, Kotlin 1.9.24. Its only dependency is OkHttp.

**Status:** compiles (debug APK builds cleanly), but **not yet device-tested**. Before rollout, test it on a real tablet with a Bluetooth printer.

Setup for restaurants: [../docs/kot-printing-setup.md](../docs/kot-printing-setup.md) §3.
