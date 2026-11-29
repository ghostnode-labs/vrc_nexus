---
title: Plugins
summary: Install extensions in the .nxp format, check permissions, pause them and find them in the marketplace.
keywords: plugins extensions nxp install permissions marketplace pause log ghostnode account admin panel
---
## What plugins are
Plugins extend VRC Nexus and use the **.nxp** format. Every plugin runs sandboxed in its own process and may only do what you allow at installation. Still, install plugins only from sources you trust. The page exists only in the Windows app.

## Installing
1. Open **Plugins → Settings** and choose **Install plugin (.nxp)**.
2. The app shows what the plugin wants (“The plugin wants to: …”). Check the permissions and confirm with **Allow & install** – or cancel.
3. The plugin appears as its own tab. Switch it on or off at the top; **Restart** and **Log** help with problems.

## Marketplace
In the **Marketplace** tab you search for plugins. The catalogue is signed and every package is checked for authenticity before installation – you still confirm the permissions yourself. Updates are shown in the tab.

## Emergency stop
**Pause all plugins** stops every plugin immediately; this stays so even after a restart until you switch it off again.

## Your own plugins
How to write plugins is described in `docs/PLUGINS.md` in the repository. Plugins with the “GhostNode account” permission use the sign-in you make once under Plugins → Settings.
