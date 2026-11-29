---
title: Privacy & backups
summary: What stays local, how to back up and restore – database backup, cloud backup, exporting settings and settings sync.
keywords: privacy local data backup cloud password encrypted restore export import settings sync clean-up delete database sqlite
---
## Your data stays with you
VRC Nexus needs no server of its own. Friends, history, game log, notes and settings live in a **local database** in the app's data folder (Tools → Shortcuts → VRC Nexus data opens it). Your VRChat password is never stored; only the encrypted session cookie remains. “My VRChat year” and all statistics are calculated locally.

Only what you switch on yourself leaves your device: connection to the dashboard, Discord messages, translator, Rich Presence or stream services. Each of these is listed in the settings.

## Backups
- **Automatic database backup** – Settings → System → Backup (never, daily, weekly; you set how many backups are kept).
- **Cloud backup** – Settings → Dashboard. The database is compressed and encrypted with **your backup password** (at least 8 characters) before it is uploaded to your own dashboard. The dashboard only stores unreadable data. **Remember the password** – without it the backup cannot be opened. A restore is applied on the next start of the app; the old database stays as a spare.
- **Export/import settings** – Settings → Advanced → Data & maintenance. Server addresses and webhooks are never imported.
- **Settings sync** – keeps settings the same across your devices (Settings → System), end-to-end encrypted with its own sync password.

## Clean-up
Under Settings → System → Clean-up you decide how long friend history, game log, chart readings, notifications and the profile cache are kept. The game log is the basis of the yearly overview – shorter periods mean shorter recaps.
