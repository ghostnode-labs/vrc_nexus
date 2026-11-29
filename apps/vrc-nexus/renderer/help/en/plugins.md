---
title: Plugins
summary: Install extensions in the .nxp format, check permissions, pause them and find them in the marketplace.
keywords: plugins extensions nxp install permissions marketplace pause log ghostnode account admin panel plugins 2.0 settings settings page own panel
---
## What plugins are
Plugins extend VRC Nexus and use the **.nxp** format. Every plugin runs sandboxed in its own process and may only do what you allow at installation. Still, install plugins only from sources you trust. The page exists only in the Windows app.

## Installing
1. Open **Plugins → Settings** and choose **Install plugin (.nxp)**.
2. The app shows what the plugin wants (“The plugin wants to: …”). Check the permissions and confirm with **Allow & install** – or cancel.
3. The plugin appears as its own tab. Switch it on or off at the top; **Restart** and **Log** help with problems.

## Plugins 2.0
Plugins in the new format (badge **✦ Plugins 2.0**) bring more:
- **Choose permissions one by one:** in the install dialog, untick every permission you do not want to allow. Later you change them on the plugin card.
- **Settings page:** the plugin's tab has a **⚙ Settings** card. VRC Nexus draws it itself and checks every input; **↺ Defaults** resets everything.
- **Own panel:** some plugins show their own interface. It runs sandboxed and has no access to the app, your account or the internet – it only talks to its plugin.
- **Watchdog:** a plugin that hangs or floods the app with requests is stopped automatically. You see the reason on the plugin card and in the log.

## Marketplace
In the **Marketplace** tab you search for plugins. The catalogue is signed and every package is checked for authenticity before installation – you still confirm the permissions yourself. Updates are shown in the tab.

## Emergency stop
**Pause all plugins** stops every plugin immediately; this stays so even after a restart until you switch it off again.

## Your own plugins
How to write plugins is described in `docs/PLUGINS.md` in the repository. Plugins with the “GhostNode account” permission use the sign-in you make once under Plugins → Settings.
