"""
Builds the HelloTable Print Android app and publishes it to R2, so the Printers page offers it for download.

    cd backend
    venv\\Scripts\\python -m scripts.publish_print_app            # build a signed release, then upload it
    venv\\Scripts\\python -m scripts.publish_print_app --no-build # upload the release APK built last

Before each new release, raise versionCode and versionName in print-app/app/build.gradle.kts (and APP_VERSION
in Api.kt). It uses the R2 settings in backend/.env. The Printers page picks the new version up within 5 minutes.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app.modules.printing.apps import publish_android_app  # noqa: E402

PRINT_APP = BACKEND.parent / "print-app"
RELEASE_DIR = PRINT_APP / "app" / "build" / "outputs" / "apk" / "release"


def build() -> None:
    if not (PRINT_APP / "keystore.properties").exists():
        sys.exit("print-app/keystore.properties is missing: the release can't be signed. See print-app/README.md.")
    gradle = PRINT_APP / ("gradlew.bat" if sys.platform == "win32" else "gradlew")
    print("Building the signed release APK...")
    subprocess.run([str(gradle), "assembleRelease", "--console=plain", "-q"], cwd=PRINT_APP, check=True)


def built_apk() -> tuple:
    meta_file = RELEASE_DIR / "output-metadata.json"
    if not meta_file.exists():
        sys.exit("No release build found. Run without --no-build.")
    element = json.loads(meta_file.read_text())["elements"][0]
    apk = RELEASE_DIR / element["outputFile"]
    if "unsigned" in apk.name:
        sys.exit(f"{apk.name} is unsigned, and tablets won't install it. Check print-app/keystore.properties.")
    return apk, element["versionName"], element.get("versionCode")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--no-build", action="store_true", help="upload the last release build instead of building")
    args = parser.parse_args()
    if not args.no_build:
        build()
    apk, version, code = built_apk()
    print(f"Uploading {apk.name} (version {version}, {apk.stat().st_size / 1e6:.1f} MB)...")
    result = publish_android_app(apk, version, code)
    print(f"Published HelloTable Print {version}: {result['url']}")


if __name__ == "__main__":
    main()
