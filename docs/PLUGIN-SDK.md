# VRC Nexus plugin SDK

Everything you need to write, test, pack and share a plugin. Reference for the package format, permissions and the
`nexus` API: [PLUGINS.md](PLUGINS.md). This page is the practical path from "nothing" to a `.nxp` file.

## 1. Start from a template

```
node apps/vrc-nexus/scripts/plugin-pack.js --templates
node apps/vrc-nexus/scripts/plugin-pack.js --new hello-world my-plugin my-plugin-id
```

| Template | Shows | Permissions |
|---|---|---|
| `hello-world` | smallest plugin: UI blocks (`nexus.ui`), storage (`nexus.storage`), log | none |
| `chatbox` | send a text to the VRChat chatbox, handle errors (private mode, rate limit) | `chatbox` |
| `osc` | read avatar parameters (`param` events) and set them (`nexus.osc.set`) | `osc` |
| `panel` | Plugins 2.0: settings page (`settings` in `plugin.json`) and an own sandboxed panel (`panel.html`) | none |

The templates live in `apps/vrc-nexus/plugins/templates/`. `--new` copies one into an empty folder and sets the
plugin id. Edit `plugin.json` (name, author, description, permissions) and `main.js`.

## 2. Test locally (developer test mode)

In the app: **Plugins → Settings → 🧪 Developer test mode**. Switch it on (it asks once), enter the full path of your
plugin folder and press **Check & load**. The app shows the normal permission dialog; after you confirm, the plugin
runs.

Rules of the test mode:

- It is **off by default** and clearly marked (badge "🧪 Developer test" on the plugin card, banner in the settings).
- The plugin runs in the **same sandbox with the same permission checks** as every installed plugin – nothing is relaxed.
  You confirm the permissions each time you (re)load it.
- It is **never loaded or started automatically**: not at app start, not when files change. Use 🔄 on the card to read the
  folder again (manifest and package limits are checked again, you confirm the permissions again).
- Switching the test mode off stops all test plugins; they stay installed but do not run until you switch it on again.
- Panic, Stop and the 18+ gates apply exactly as for every other plugin.

Look at the plugin log (📜 on the card) for `nexus.log(...)` output and errors. A plugin that hangs or floods the app is
stopped by the watchdog (see PLUGINS.md, "Plugins 2.0").

## 3. Check and pack

```
node apps/vrc-nexus/scripts/plugin-pack.js --check my-plugin          # manifest, paths, limits - writes nothing
node apps/vrc-nexus/scripts/plugin-pack.js my-plugin my-plugin.nxp    # check + pack
```

The check is the same one the app runs when installing: valid `plugin.json`, allowed permissions, only relative paths,
no links, size limits (200 files, 3 MB per file, 8 MB unpacked, 6 MB packed), panel file present. Hidden files
(`.git`, `.env`, ...) and `node_modules` are never packed – bundle your dependencies yourself, and never put secrets in a plugin.

## 4. Share it

Install the `.nxp` from a file (**Plugins → Install plugin**) or submit it to the marketplace on the GhostNode website
(`market.php`, permission *market.submit*). The marketplace review reads the code and approves or rejects it; only
approved versions are public. Packages with the `adult` permission are never accepted in the public marketplace.

## Back up plugin data

**Plugins → Settings → 💾 Back up plugin data** (and 💾 on each plugin card) writes the settings and data of one or all
plugins into a `.nxpbak` file. Restoring shows a preview first and only writes into the data folder of plugins that are
installed. Not included: permissions and stored credentials (`nexus.secrets`) - the file is not encrypted. The previous
data stays as a copy in the `spare` folder next to the plugin data.

## Tips

- Keep `plugin.json` `"nexus"` at the lowest version that has what you use (`nexus.app.version()` at runtime).
- A plugin for both apps lists `"apps": ["vrc", "d2"]` and checks `nexus.app.id` before app-specific calls.
- Design panels to the app's rules: text at least 12 px, contrast 4.5:1, hit targets at least 28 px, visible focus,
  keyboard usable, respect `prefers-reduced-motion`.
