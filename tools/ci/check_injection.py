"""
Fails when the repository contains the kind of code injection this project has been hit by (twice, Nov 2026):

  1. Code hidden behind padding: a line with a long run of spaces/tabs followed by more code, so the code sits far
     off-screen to the right in editors and diffs (it was appended to frontend/tailwind.config.js and to `init`).
  2. A package.json script that runs something before the real command ("node init && vite build") or an npm
     install hook (preinstall / install / postinstall / prepare) that runs code when dependencies are installed.
  3. A .gitignore that stops ignoring .env files (the injection removed those lines, so secrets would be committed).

It reads files only; it never runs anything from the repository. CI runs it before any job that does.
Usage: python tools/ci/check_injection.py [repo_root]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
# A run of 40+ spaces/tabs followed by something that is not whitespace, on a line over 500 characters.
PADDED_CODE = re.compile(r"[ \t]{40,}\S")
LONG_LINE = 500
INSTALL_HOOKS = {"preinstall", "install", "postinstall", "prepare", "preprepare", "postprepare"}
# Scripts that run a bare file (no extension) before the real command, as the injection did: "node init && vite".
SNEAKY_PREFIX = re.compile(r"(^|&&|;)\s*node\s+[\w./-]*\binit\b(?!\.)")
BINARY = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".mp3", ".wav", ".jar", ".jks", ".ttf", ".woff", ".woff2",
          ".pdf", ".zip", ".keystore", ".apk", ".exe", ".dll"}
REQUIRED_IGNORES = (".env",)


def tracked_files():
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-z"], capture_output=True, check=True).stdout
    return [p for p in out.decode("utf-8", "replace").split("\0") if p]


def main() -> int:
    problems = []
    for rel in tracked_files():
        path = ROOT / rel
        if path.suffix.lower() in BINARY or not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for no, line in enumerate(text.splitlines(), 1):
            if len(line) > LONG_LINE and PADDED_CODE.search(line):
                problems.append(f"{rel}:{no}: code hidden behind {len(line)}-character padded line")
                break
        if path.name == "package.json":
            try:
                scripts = (json.loads(text) or {}).get("scripts") or {}
            except ValueError:
                problems.append(f"{rel}: not valid JSON")
                continue
            for name, command in scripts.items():
                if name in INSTALL_HOOKS:
                    problems.append(f"{rel}: install hook script '{name}': {command!r} (runs on npm install)")
                if SNEAKY_PREFIX.search(str(command)):
                    problems.append(f"{rel}: script '{name}' runs an extra file first: {command!r}")
    gitignore = ROOT / ".gitignore"
    if gitignore.is_file():
        lines = {l.strip() for l in gitignore.read_text(encoding="utf-8", errors="replace").splitlines()}
        for entry in REQUIRED_IGNORES:
            if entry not in lines:
                problems.append(f".gitignore no longer ignores '{entry}' (secrets could be committed)")
    if problems:
        print("Possible code injection found. Do not run, build or merge this code until it is checked:\n")
        print("\n".join(f"  - {p}" for p in problems))
        return 1
    print("No code injection patterns found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
