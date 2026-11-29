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
