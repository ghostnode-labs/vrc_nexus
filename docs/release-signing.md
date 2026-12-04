# Release signing for app updates (VRC Nexus desktop)

Since 9.4 the desktop app installs an update **only** if the downloaded file carries a valid
Ed25519 signature made with the GhostNode release key. Windows code signing (SignPath /
Authenticode) stays as it is – this is an additional check done by the app itself.

## How it works

- Every release file (`VRC-Nexus-<ver>-Setup.exe`, `-portable.exe`, AppImage, tar.gz, dmg, zip)
  gets a companion file `<file>.sig` (small JSON).
- The signature covers `ghostnode-update-v1`, the app id (`vrc-nexus`), the version, the file
  name, the size and the SHA-256 of the file. A file from an older release can therefore not be
  passed off as a newer version.
- CI signs in the build jobs with `apps/vrc-nexus/scripts/update-sign.js`, using the private key
  from the GitHub secret **`UPDATE_SIGNING_KEY`**. The key is only passed to that one step.
- The app pins the public key in `apps/vrc-nexus/backend/updsig.js` (`UPDATE_PUBKEY`). Before
  installing it downloads `<file>.sig`, then the file, checks size, SHA-256, version, name and
  signature, and deletes the file and refuses the update if anything does not match.
- Releases without `.sig` are not offered for automatic install on the PC. Android is not
  affected (the system checks the APK signature itself).
- CI fails (`node scripts/update-sign.js --check` in the test job) as long as `UPDATE_PUBKEY`
  is still the placeholder, and the signing step fails if the secret is missing or does not
  belong to the pinned public key. A broken setup therefore never produces a release the apps
  would reject.

## Since 9.6: one signed checksum list per release

Instead of one `.sig` per file, every release carries **one** asset
`VRC-Nexus-<version>-signaturen.json` (same key `UPDATE_SIGNING_KEY` / `UPDATE_PUBKEY`):

```json
{ "v": 2, "alg": "ed25519", "app": "vrc-nexus", "version": "9.6.0",
  "files": { "VRC-Nexus-9.6.0-Setup.exe": { "size": 123, "sha256": "<64 hex>" }, "…": {} },
  "signed_at": "2026-12-04T10:00:00Z", "sig": "<base64, 64-byte Ed25519 signature>" }
```

The signature covers this exact UTF-8 text (lines joined with `\n`, no trailing newline):

```
ghostnode-update-list-v2
<app>
<version>
<signed_at>            (UTC, YYYY-MM-DDThh:mm:ssZ)
<number of files>
<name>\t<size>\t<sha256>   (one line per file, sorted by name in byte order)
```

File names match `^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$` (no tab/newline), sizes are positive
integers, hashes lowercase hex – so the text is unambiguous. JSON key order does not matter.

- The list covers every downloadable file of the release: Windows EXEs, Stream Deck plugin,
  Linux, macOS, the Unity package, the Android phone APK, watch app, watch face, Nexus Pet and
  the Twitch ZIP.
- CI: each build job writes an unsigned "piece" (`update-sign.js --piece`), and one job
  `signaturen` per workflow merges the pieces into the list on the release
  (`scripts/siglist-publish.sh`: download the existing list, verify it with the pinned key,
  merge, sign once, upload, re-download and check). Both workflows use the concurrency group
  `vrc-nexus-signaturen`, so only one writer runs at a time. A tampered existing list stops the
  job instead of being overwritten silently.
- The app (`backend/updater.js`, `backend/updsig.js`) downloads the list, verifies the signature,
  app id and version, then checks size and SHA-256 of the downloaded file. A list with a bad
  signature always rejects the update; only if the file is simply missing from a valid list does
  the app fall back to `<file>.sig`.
- **Transition:** 9.6 and 9.7 also publish the old `<file>.sig` (installed apps ≤ 9.5.x only know
  those). From 9.8 on only the list is published: `LEGACY_SIG_UNTIL = '9.7'` in
  `backend/updsig.js` (CI uses `update-sign.js --legacy-auto`; `LEGACY_SIG=1|0` forces it on/off).

## One-time setup (owner)

Do this on your own computer, not in CI and not in a shared folder. Never commit the private key.

1. Create the key pair (OpenSSL 1.1.1 or newer):

   ```sh
   openssl genpkey -algorithm ed25519 -out update-signing.pem
   openssl pkey -in update-signing.pem -pubout
   ```

   The second command prints the public key. The middle line (60 characters, starts with
   `MCowBQYDK2VwAyEA`) is what the app needs. Alternatively:

   ```sh
   node apps/vrc-nexus/scripts/update-sign.js --pub update-signing.pem
   ```

2. Store the private key as a repository secret (GitHub → Settings → Secrets and variables →
   Actions → New repository secret), name **`UPDATE_SIGNING_KEY`**, value = the complete content
   of `update-signing.pem` including the `-----BEGIN PRIVATE KEY-----` lines. With the GitHub CLI:

   ```sh
   gh secret set UPDATE_SIGNING_KEY -R ghostnode-labs/vrc_nexus < update-signing.pem
   ```

3. Put the public key into `apps/vrc-nexus/backend/updsig.js`:

   ```js
   const UPDATE_PUBKEY = 'MCowBQYDK2VwAyEA…';   // your 60-character line
   ```

   and commit that change (the public key is not secret).

4. Keep `update-signing.pem` offline (password manager or an encrypted USB stick), then delete
   the working copy. If it is ever lost, create a new pair and pin the new public key – installed
   apps then need one manual update (download from the release page), because they only trust
   the old key.

D2 Nexus uses the same format (`app` = `d2-nexus`) with its own pinned key; you may use the same
key pair for both repositories or a separate one.

## Optional hardening

- Put `UPDATE_SIGNING_KEY` into a GitHub **environment** (for example `release`) with required
  reviewers and add `environment: release` to the build jobs; every release then needs a manual
  approval.
- Turn on branch protection for the working branch and require 2FA in the organization.

## Releases are built only from

- the working branch `claude/friendly-gates-kzgsll` and
- tags `vrc-nexus-v*`.

Pushes to any other branch (helper branches, `backup/**`) do not run the release workflows, and a
manual "Run workflow" on another branch skips all jobs.
