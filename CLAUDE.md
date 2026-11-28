# VRC Nexus – working rules

- Answer the owner in **German**; decide sensibly yourself instead of asking ("wähle immer die logische Anforderung").
- Repo layout: desktop app `apps/vrc-nexus` (Electron; `backend/`, `renderer/`, tests `npm test`), Android `apps/vrc-nexus-android` (`node build.mjs`), watch `apps/vrc-nexus-watch` (Wear OS app + watch face), live service `apps/nexus-live`. Every push builds a release (tag `vrc-nexus-v<version>`); bump `version` in both `package.json` files and `VERSION` in `backend/vrchat.js`.
- No secrets in code, Git or chat (only GitHub secrets / env vars). Never ask for passwords; never store the VRChat password.
- Tests with mocks only, never against real accounts.
- Do not copy code from other tools (VRCX, MagicChatbox, OscGoesBrrr, HRtoVRChat …) – reading for ideas is fine; own implementation and design. Buttplug spec: own implementation.
- Open libraries, public APIs and similar are generally allowed (owner's OK, 2026-11-28) – pin versions, check the license (the app is AGPL-3.0-only), API keys only as secrets/env.
- **Layout: always the 4-column grid (masonry)** – four equal columns (2 on narrow, 1 on phones); every card is S (1 col), M (2, default), L (3) or XL (4, full width) via class `sz-s|m|l|xl`; free space on the right is filled, no gaps, no overlaps (owner, 2026-11-28). Check all pages before pushing.
- **Layout: always use the full width between the sidebars** (no max-width containers). **Basic rule: windows and pop-ups always sit between the sidebars (sidebar | content | sidebar)** – sidebars stay visible (owner, 2026-11-28).
- Never weaken the owner lock, age verification (Verified 18+) or panic/safeword/stop. Panic = NSFW content and tools off; Stop = toys stop.
- UI texts German; new strings in `apps/vrc-nexus/renderer/i18n/*.tsv` (de, en, fr, ja; no duplicates), then `node scripts/i18n-build.js`.
- README/changelog in English with "### New in X". **NSFW details only in `backend/CHANGELOG-NSFW.md`**; README and public notes write "🔞 ***".
- Commit messages neutral. No PRs unless asked. Never publish the owner's e-mail address.
- **Design rules (owner, 2026-11-28): always follow the skills `apple-design` and `brand-guidelines`.** `apple-design` = Apple HIG as principles (readable text ≥ 12px, contrast ≥ 4.5:1 in every theme, hit targets ≥ 28px / 44px touch, visible focus, keyboard use, reduced motion/transparency/increased contrast respected, blur only on floating layers, one prominent action per view). `brand-guidelines` = only its principles applied to GhostNode's own identity: calm base colours, one primary accent plus at most two secondary accents, one heading font and one body font, text colour chosen by background. The Anthropic palette itself (#141413 / #faf9f5 / #b0aea5 / #e8e6dc, accents #d97757 orange, #6a9bcc blue, #788c5d green; Poppins headings / Lora body with Arial / Georgia fallback, fonts not bundled) exists only as the optional theme **"Warm"**; the GhostNode look (dark, cyan/gold) stays the default.

## What the parts do
- **`apps/vrc-nexus`** – the Windows desktop app (Electron, AGPL-3.0-only). Companion for VRChat: friends & locations, history/statistics, game log + OSC/OSCQuery, chatbox modules, voice (STT/TTS/subtitles), avatar debugger & presets, worlds/avatars/groups (moderation, instances, instance queue, avatar per world, world watch list), stream bot + OBS, Stream Deck plugin, plugins (.nxp), local Client-API (WebSocket), SteamVR helper (`overlay/Program.cs`: HUD overlay, devices/batteries, play-area profiles, render resolution, trackers), encrypted E2E chat/calls, Nexus account/community via the website, 🔞 area (only Verified 18+ + unlock; details only in `backend/CHANGELOG-NSFW.md`). Data stays local in the user's `userData` (SQLite).
- **`apps/vrc-nexus-android`** – Android app built from the same renderer/backend (`node build.mjs`), standalone, no PC functions.
- **`apps/vrc-nexus-watch`** – Wear OS app (plain Java, heart rate, panic, menus, toy remote, batteries) + watch face; talks to the desktop app on the LAN (`backend/watch.js`).
- **`apps/nexus-live`** – real-time WebSocket service on the GhostNode root server (remote control, live events), checks rights with the website.
- **`apps/hyperate-relay`** – keeps the HypeRate API key on the server; apps get heart rate via SSE.
- **`apps/nexus-pet`** – separate Android virtual-pet app (Geistling).
- **`apps/twitch-extension`** – Twitch panel extension fed by the desktop app via the website (EBS).
- **`apps/unity-tools`** – Unity editor helpers for avatar/world creators (VIP board, toy bridge …).
- **`apps/woltlab-plugin`** – WoltLab Suite package with VRChat BBCodes.
- **CI** (`.github/workflows`): `vrc-nexus-app.yml` (Windows release), `vrc-nexus-android.yml` (Android, watch, watch face, pet, Twitch zip), Discord news, Patreon supporters.

## Backup policy
- **Git is the backup for code.** Commit locally after every finished step (small, neutral commits). The cloud container is temporary – work that exists only there is lost when the session ends.
- **Release work that must not be built yet** (the owner said "wait until everything is done"): never push it to the working branch (every push there builds a release). Back it up to a branch **`backup/<topic>`** instead – both release workflows ignore `backup/**`. Delete the backup branch after the release is out.
- **Before risky operations** (merge of many branches, rebase, `reset --hard`, mass search-and-replace, schema/migration changes) create a local safety point: `git branch backup/<date>-<topic>` (or a tag). Never force-push the working branch or `main`, never rewrite pushed history.
- **Helper agents** work in git worktrees under `.claude/worktrees/` (excluded via `.git/info/exclude`, never committed); the lead reviews, merges and runs `npm test` before anything is pushed. Remove worktrees after merging.
- **User data is never in Git** (no real accounts, tokens, databases or logs; tests use mocks only).
- **User data backups in the app:** encrypted cloud backup of the app database (`backend/cloudbackup.js`: gzip + AES-256-GCM with the user's backup password, uploaded to their own dashboard, last N kept; restore is applied on next start and the old DB file stays as a spare – `backend/db.js`), plus settings export/import (`backend/clienttools.js`, never imports server addresses/webhooks). Don't weaken these: no plaintext uploads, no silent overwrite without a spare copy.
- **DB changes** must be backward-compatible and migrate on start; never delete user data in a migration without keeping a copy.
