# Incident: malware injected into the repository (Nov 2026)

> Status: **repository cleaned 30 Nov 2026; secrets and machines still to be handled (see "Still to do").**

## What happened
Obfuscated JavaScript was hidden in the repository twice:
1. **First time (commit `37b3bb0`, before 22 Nov).** Removed by `b085bbc` on 22 Nov. That commit's message
   describes the code as one that "downloads and runs code from a remote server".
2. **Again after 22 Nov.** `main` was **force-pushed twice** with a replacement for the genuine GitHub merge of
   PR #24 (`0760769`, committed by GitHub's web UI):
   - `3b622f3` (between 22 Nov 19:18 and 23 Nov 11:14 IST);
   - then `2be72df` (before 25 Nov 11:17 IST).
   
   Both copy the original's message, author, date and parents, but were committed locally under
   *Aditya Kumar Junwal* and put the malware back. 23 other branches carried the same injection.

## How the injection looks (indicators)
- **Two new files, `init` and `frontend/init`.** About 30 harmless-looking lines, then one line of ~34,000
  characters: whitespace padding followed by obfuscated code that starts `var z = '...';(function(...`.
- **`frontend/tailwind.config.js`.** Starts with a `createRequire` header, and the same padding and code sit after
  the closing `};`. Vite loads this file on every `npm run dev` and `npm run build`.
- **Both `package.json` files.** `"dev"` and `"build"` become `node init && ...`.
- **`.gitignore`.** The `.env` and `.env.local` lines are replaced by `config.bat`.
- **On a machine where it ran:** an empty `.tmp` folder in the project root or in `frontend/`. The project
  PC has `frontend/.tmp`, created **16 Nov 2026 16:41 IST**.

## What was done on 30 Nov 2026 (no history rewritten, nothing deleted)
- **`main`:** clean-up commit `c8df110` on top of the infected `2be72df`. It restores exactly the tree of the
  genuine merge `0760769`. The infected version differed from it only in the injected files plus line endings.
- **23 other remote branches:** a clean-up commit on top of each (fast-forward pushes).
- **Local branches:** brought up to the cleaned commits, or given their own clean-up commit where they had
  diverged. The old `main` pointer is kept as tag `backup/main-0760769`.
- **Re-scan:** all 53 local and remote branches came up clean.
- **CI** (`.github/workflows/ci.yml`): `tools/ci/check_injection.py` now fails any PR with padded hidden code,
  `node <file> &&` prefixes or install hooks in `package.json` scripts, or a `.gitignore` that stops ignoring
  `.env`. Jobs that run repository code wait for it.

## Still to do (owners)
1. **GitHub → Settings → Branches → add a rule for `main`:** block force pushes and deletions, and require a pull
   request. Without this, a force-push can re-inject the code. Then check who force-pushed under the repo's
   **Activity** page (filter: force pushes).
2. **Suspend Aditya's write access** until his machine is cleaned. The re-injection came from his identity after
   he had cleaned it once.
3. **Treat the project PC as compromised.** Run a full Avira scan plus Microsoft Defender Offline (or the
   Microsoft Safety Scanner). Reinstalling Windows is the safe option.
4. **From a clean device, rotate:**
   - GitHub password, tokens and SSH keys, and review authorised OAuth apps and deploy keys;
   - the MongoDB Atlas database user password (check Atlas access and audit logs);
   - `SECRET_KEY` (see `backend/scripts/rotate_secret_key.py`);
   - AI, R2, Razorpay (platform), WhatsApp and SMTP credentials;
   - Vercel and Railway tokens;
   - passwords saved in the browser on that PC.
5. **If the Atlas credentials may have leaked:** an attacker with the database and the old `SECRET_KEY` could
   decrypt the restaurants' stored Razorpay key secrets. Check the Atlas logs. If there was access from unknown
   IPs, ask the restaurants to regenerate their Razorpay keys.
6. **Vercel:** check which commit each production deployment since 22 Nov was built from. Any build of `3b622f3`
   or `2be72df` (or an infected branch preview) ran the code on Vercel's build machine with that project's
   environment variables. Rotate those variables and redeploy from a clean commit.
7. **Developers:** never run `npm install`, `npm run dev` or `npm run build` on an old checkout or branch without
   pulling the cleaned version first. Each developer should check their machine for the `.tmp` folder.
