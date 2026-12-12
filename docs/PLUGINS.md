# VRC Nexus plugins (`.nxp`)

Plugins extend the **Windows/PC app** of VRC Nexus (from 3.6.0). The Android app does not load plugins.
VRC Nexus is only the loader: it installs packages, shows the requested permissions, runs every plugin
isolated in its own process and draws the plugin's panel.

## Package format

A `.nxp` file is a normal ZIP archive with `plugin.json` in its root:

```
my-plugin.nxp
├── plugin.json
├── main.js
└── lib/helper.js      (optional, more files)
```

Limits: max. 200 files, 3 MB per file, 8 MB unpacked, 6 MB packed. No absolute paths, no `..`, no links.

### `plugin.json`

```json
{
  "format": 1,
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "author": "Your name",
  "description": "What it does.",
  "icon": "🧩",
  "main": "main.js",
  "nexus": ">=3.6.0",
  "permissions": ["chatbox"],
  "homepage": "https://example.com"
}
```

| Field | Required | Notes |
|---|---|---|
| `format` | yes | `1`, or `2` for Plugins 2.0 (settings page, own panel, see [Plugins 2.0](#plugins-20-format-2-from-940)) |
| `id` | yes | `a-z`, `0-9`, `-`, 2–40 characters; installing the same id again updates the plugin |
| `main` | no | entry file, default `main.js` |
| `nexus` | no | minimum VRC Nexus version |
| `apps` | no | apps the plugin is for: `"vrc"` (VRC Nexus), `"d2"` (D2 Nexus) or both, e.g. `["vrc", "d2"]`; default `["vrc"]` (since 8.1.0) |
| `d2nexus` | no | minimum D2 Nexus version (only read by D2 Nexus) |
| `tags` | no | up to 8 tags, shown and filterable in the marketplace |
| `permissions` | no | see below; anything not listed is refused at runtime |
| `groups` | with `vrchat` | up to 5 VRChat group IDs (`grp_…`) the plugin may manage; shown in the install dialog |

### Permissions

| Permission | Allows |
|---|---|
| `chatbox` | `nexus.chatbox.send()`, `nexus.chatbox.typing()` (max. one message per 1.5 s, blocked in private mode) |
| `osc` | `nexus.osc.set()`, `nexus.osc.params()`, `param` events (max. 30 OSC messages per second) |
| `notify` | `nexus.notify()` (max. one per 5 s) |
| `game` | `game` events and `nexus.game.state()` |
| `net` | `fetch`, `WebSocket` and the `http`/`https`/`net`/`tls`/`dns` modules |
| `vrchat` | `nexus.vrchat.get/post/put/delete` for the groups listed in `"groups"` (since 3.8.0) |
| `ghostnode` | `nexus.ghostnode.status()`, `login()`, `get(path, query)`, `post(path, body)` with the user's GhostNode website sign-in (since 8.1.0, also in D2 Nexus) |
| `destiny` | D2 Nexus only: `nexus.destiny.*`. Allowed in a package for both apps, but never granted in VRC Nexus |
| `adult` | 🔞 *** – format 2 only. Only works behind the app's 18+ gates, is never pre-selected in the install dialog and is revoked by panic. Not accepted in the public marketplace. |

Storage (`nexus.storage`), secrets (`nexus.secrets`) and the panel (`nexus.ui`) need no permission.

**`vrchat` endpoints** (only for the listed groups, with the user's VRChat account, max. 20 requests per 10 s):
`GET /groups/{id}`, `GET …/instances|requests|posts|members|members/{usr}|bans|auditLogs|roles|invites|announcement`,
`POST …/posts|bans|invites`, `PUT …/requests/{usr}` (`{ "action": "accept" | "reject" }`), `PUT …/members/{usr}`,
`DELETE …/posts/{gpst}|members/{usr}|bans/{usr}|invites/{usr}`, plus `GET /users/{usr}` and `GET /worlds/{wrld}`.
Deleting/transferring a group and account endpoints are never allowed.

## Sandbox

Every plugin runs in its own Node process started with Node's permission model:

- read access only to the plugin's own folder, write access only to its own data folder
- no child processes, no worker threads, no native addons, no `eval`/`new Function`, no dynamic `import()`
- `require()` only for its own files and the built-in modules `path`, `util`, `events`, `url`, `buffer`,
  `string_decoder`, `querystring`, `assert`, `crypto`, `timers`, `zlib` (plus network modules with `net`)
- memory limit 128 MB; a crashing plugin is restarted at most 3 times within 5 minutes
- no signals to other processes (`process.kill` and similar are disabled inside the plugin process, since 9.4.0)
- **watchdog (since 9.4.0):** the app pings every plugin every 5 s; a plugin whose event loop does not answer
  for 20 s (endless loop) is killed. Every call is size-limited (256 KB) and rate-limited (60 calls per second;
  a plugin that floods the app with hundreds of calls per second is killed)

Everything that touches the app goes through the `nexus` object and is checked against the permissions
the user confirmed. Still: only install plugins from sources you trust.

## API

The entry file gets a global-like `nexus` object (like `require`/`module` in Node):

```js
nexus.on('start', async () => {
  const count = await nexus.storage.get('count', 0);
  await nexus.ui.set([
    { type: 'heading', text: 'Hello' },
    { type: 'stat', label: 'Clicks', value: String(count) },
    { type: 'button', id: 'click', label: 'Click me', style: 'gold' },
  ]);
});

nexus.on('ui', async ev => {
  if (ev.id === 'click') {
    const count = (await nexus.storage.get('count', 0)) + 1;
    await nexus.storage.set('count', count);
    await nexus.chatbox.send('Clicked ' + count + ' times');   // needs "chatbox"
  }
});
```

Alternatively `module.exports = { start(nexus) {}, stop(nexus) {} }` or `module.exports = nexus => {}`.

| Call | Returns |
|---|---|
| `nexus.plugin` | `{ id, name, version, permissions }` |
| `nexus.log(...)`, `console.log/warn/error` | written to the plugin log (📜 in the app) |
| `nexus.on(event, fn)` / `nexus.off(event, fn)` | events: `start`, `stop`, `ui`, `param`, `game` |
| `nexus.chatbox.send(text, { sound })` | Promise |
| `nexus.chatbox.typing(on)` | Promise |
| `nexus.osc.set(name, value, type)` | `type`: `bool`, `int` (0–255), `float` |
| `nexus.osc.params()` | known avatar parameters `{ name: value }` |
| `nexus.notify(title, body)` | Windows notification |
| `nexus.storage.get(key, default)` / `set(key, value)` / `all()` | JSON storage, max. 512 KB per plugin; `set(key, null)` deletes |
| `nexus.secrets.get(key)` / `set(key, value)` / `has(key)` | encrypted storage for tokens/passwords (max. 30); never shown in the UI |
| `nexus.vrchat.get(path, query)` / `post(path, body)` / `put(path, body)` / `delete(path)` | VRChat API, permission `vrchat` |
| `nexus.ui.set(items)` | replaces the plugin panel |
| `nexus.game.state()` | `{ running, world, players }` |
| `nexus.app.version()` | app version |
| `nexus.app.id` / `nexus.app.name` | `"vrc"` / `"VRC Nexus"` or `"d2"` / `"D2 Nexus"` – check it before using app-specific calls (since 8.1.0) |
| `nexus.ghostnode.status()` / `login()` | GhostNode account status `{ connected, user, admin }`; `login()` opens the browser sign-in |
| `nexus.ghostnode.get(path, query)` / `post(path, body)` | website web API (`api.php`) with the user's sign-in; only `me`, `market`, `versions`, `versions/latest` and `admin/*` (`overview`, `market`, `market/review`, `users`, `users/active`, `audit`, `d2`). Admin paths only work for admin accounts – the website checks every request. Max. 30 requests per 10 s |
| `nexus.destiny.characters()` / `inventory()` / `milestones()` / `vendors(cid)` / `clan()` / `activity(type, id)` | D2 Nexus only, permission `destiny` |

### Events

- `ui`: `{ type: 'click' | 'change', id, value, values }` – `values` holds all inputs/toggles of the panel by id
- `param`: `{ name, value }` – avatar parameter received via OSC
- `game`: `{ kind, ts, world, player }` – from the VRChat log (e.g. `world_join`, `player_join`, `player_left`)

### Panel items (`nexus.ui.set`)

The app draws these itself (no HTML from plugins, all text is escaped); max. 100 items.

| `type` | Fields |
|---|---|
| `heading` | `text` |
| `text` | `text` (line breaks allowed) |
| `divider` | – |
| `stat` | `label`, `value` |
| `list` | `items` (array of strings) |
| `button` | `id`, `label`, `style` (`gold`, `danger`) |
| `input` | `id`, `label`, `value`, `placeholder`, `multiline`, `secret` (password field, value never prefilled) |
| `select` | `id`, `label`, `value`, `options` (`[[value, label], …]`) – sends a `change` event |
| `toggle` | `id`, `label`, `value` (boolean) |

## Plugins 2.0 (format 2, from 9.4.0)

Format 2 adds three things on top of format 1. Format-1 plugins keep working unchanged with the permissions
they were installed with; an app older than 9.4.0 refuses format-2 packages with "unknown plugin format".
Set `"nexus": ">=9.4.0"` in format-2 manifests.

- **Permissions are chosen by the user.** The install dialog lists every requested permission with a checkbox;
  the user may untick any of them and can change them later on the plugin card. Write your plugin so that it
  still works (or explains what is missing) when a permission is not granted: check `nexus.plugin.permissions`
  and handle rejected calls.
- **Settings page** (`"settings"`): a declarative schema. VRC Nexus draws the page itself in the plugin's tab,
  validates every value and stores it per plugin. Plugins never ship HTML for it.
- **Own panel** (`"panel"`): one self-contained HTML file that runs in a sandboxed frame and talks only to its own plugin.

A complete example lives in `apps/vrc-nexus/plugins/src/counter-v2` (pack it with the script below).

```json
{
  "format": 2,
  "id": "counter-v2",
  "name": "Counter",
  "version": "1.0.0",
  "nexus": ">=9.4.0",
  "main": "main.js",
  "permissions": ["chatbox"],
  "settings": [
    { "id": "announce", "type": "toggle", "label": "Show the count in the chatbox", "default": false },
    { "id": "step", "type": "number", "label": "Step", "min": 1, "max": 10, "step": 1, "default": 1 },
    { "id": "prefix", "type": "text", "label": "Prefix", "maxLength": 40, "default": "Count:" },
    { "id": "mode", "type": "select", "label": "Display", "options": [["plain", "Number only"], ["bar", "With bar"]] },
    { "id": "color", "type": "color", "label": "Colour", "default": "#00e5ff" },
    { "id": "words", "type": "list", "label": "Milestone words", "maxItems": 5, "maxLength": 30 }
  ],
  "panel": { "file": "panel.html", "title": "Counter", "height": 220 }
}
```

### Settings schema

Up to 40 fields. Every field has `id` (`a-z`, `0-9`, `_`, starts with a letter, max. 32 characters, unique),
`type`, `label` (max. 80 characters) and optional `help` (max. 300 characters). An invalid schema is refused at
install time with a message naming the field, so mistakes show up immediately.

| `type` | Extra fields | Value |
|---|---|---|
| `toggle` | `default` (boolean) | `true` / `false` |
| `number` | `min`, `max`, `step` (> 0), `default` (must be within the limits and on a step) | number |
| `text` | `maxLength` (1–2000, default 200), `multiline`, `placeholder`, `default` | string without control characters (line breaks only with `multiline`) |
| `select` | `options`: 1–50 entries as `"value"`, `["value", "label"]` or `{ "value", "label" }`; `default` (default: first option) | one of the values |
| `color` | `default` (`#rrggbb`, default `#00e5ff`) | `#rrggbb` (lower case) |
| `list` | `maxItems` (1–100, default 20), `maxLength` per item (1–200, default 100), `default` (array) | array of strings (empty entries are dropped) |

In the plugin:

```js
const cfg = await nexus.settings.all();          // all values (defaults filled in)
const step = await nexus.settings.get('step', 1);
nexus.on('settings', values => { /* the user saved the page */ });
```

The values are stored in the plugin's data folder and re-validated whenever they are read: unknown keys are
dropped and invalid values fall back to the default, even if the file was edited by hand. A plugin cannot write
its settings – only the user can, on the settings page. Use `nexus.storage` for the plugin's own state.

### Own panel

`"panel": { "file": "panel.html", "title": "…", "height": 360 }` – `file` must be an `.html` file in the package
(max. 512 KB), `height` 120–1200 px (default 360). The app shows it in the plugin's tab inside an
`<iframe sandbox="allow-scripts">`, served from `app://nexus/plugin-panel/<id>` with its own Content-Security-Policy:

```
sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none';
object-src 'none'; base-uri 'none'; form-action 'none'
```

What that means for authors:

- Put all scripts, styles and images **inline** in the one HTML file (images as `data:` URLs). Only that file is served.
- The panel has an opaque origin: no access to the app page, its storage, cookies or API, no network
  (`fetch`, `WebSocket`, forms), no pop-ups, no top-level navigation. Anything that needs data or permissions
  goes through your plugin, which is checked against the granted permissions.
- The main app window keeps its strict policy (`script-src 'self'`) – the panel's inline scripts only run inside the frame.

**Message bridge** (all messages are objects with `nexus: 'panel'`; JSON only, max. 32 KB, max. 20 per second each way):

| Direction | Message | Meaning |
|---|---|---|
| panel → app | `{ nexus: 'panel', type: 'ready' }` | panel loaded; the app answers with `hello` |
| panel → app | `{ nexus: 'panel', type: 'resize', height }` | set the frame height (120–1200 px) |
| panel → plugin | `{ nexus: 'panel', type: 'send', data }` | arrives in the plugin as `nexus.on('panel', data => …)` |
| app → panel | `{ nexus: 'panel', type: 'hello', plugin, lang, theme, reducedMotion, contrast }` | `theme` has `bg`, `fg`, `text`, `muted`, `accent`, `accent2`, `danger`, `border`, `font` of the current app theme – use them so the panel matches every theme |
| plugin → panel | `nexus.panel.send(data)` | arrives in the panel as `{ nexus: 'panel', type: 'message', data }` |

```js
// panel.html (inline script)
const send = data => parent.postMessage({ nexus: 'panel', type: 'send', data }, '*');
window.addEventListener('message', e => {
  if (e.source !== parent || !e.data || e.data.nexus !== 'panel') return;
  if (e.data.type === 'message') render(e.data.data);
});
parent.postMessage({ nexus: 'panel', type: 'ready' }, '*');
```

`'*'` is correct here: the sandboxed frame has no origin of its own. The app only accepts messages from the frame
it created and forwards them only to that plugin. Design the panel to the app's rules: text at least 12 px,
contrast at least 4.5:1, hit targets at least 28 px, visible focus, keyboard usable, respect `prefers-reduced-motion`.

### Plugins 2.0 API additions

| Call | Returns |
|---|---|
| `nexus.settings.all()` / `get(key, default)` | values of the settings page |
| `nexus.panel.send(data)` | sends JSON to the own panel (needs `"panel"`) |
| `nexus.adult.*` | 🔞 *** (permission `adult`) |

New events: `settings` (all values after the user saved), `panel` (data from the own panel).
These calls also exist in plugins that run in an app without Plugins 2.0 support; there they reject with
"unknown function", so check `nexus.app.version()` if you target older versions.

## Packing

```
node apps/vrc-nexus/scripts/plugin-pack.js path/to/my-plugin [out.nxp]
```

Without arguments the script builds the bundled example `apps/vrc-nexus/plugins/src/text-plugin` →
`apps/vrc-nexus/plugins/text-plugin.nxp`. In the app: 🧩 Plugins → 📦 Install plugin (.nxp).
The Plugins 2.0 example: `node apps/vrc-nexus/scripts/plugin-pack.js apps/vrc-nexus/plugins/src/counter-v2 counter-v2.nxp`
(needs an app version that accepts its `"nexus": ">=9.4.0"`).

**Plugin SDK (from 9.9.0):** templates (`hello-world`, `chatbox`, `osc`, `panel`) in `apps/vrc-nexus/plugins/templates/`,
`plugin-pack.js --new <template> <folder> [id]` / `--check <folder>` / `--templates`, and the developer test mode in the app
(load a plugin from a local folder, same sandbox and permissions, never automatic). See [PLUGIN-SDK.md](PLUGIN-SDK.md).

**Back up plugin data (from 9.9.0):** Plugins → Settings → 💾 writes settings and data of one or all plugins to a `.nxpbak` file
(a ZIP with `backup.json` and `data/<id>/…`; never permissions or `secrets.enc`). Restoring previews first, writes only into the
data folder of installed plugins, runs `settings.json` through the plugin's schema again and keeps the old data in `spare/`.

## Marketplace (from 4.4.0)

Plugins can be published on the GhostNode website (`market.php`) and installed from the app under **Plugins → 🛒 Marketplace**.

- **Submit:** users with the permission *market.submit* upload a `.nxp`; it is checked with the same rules as the app (paths, sizes, `plugin.json`, permissions). Same `id` + higher `version` = update.
- **Review:** users with *market.manage* download the package, read the code and approve or reject it (with a reason). Only approved versions are public.
- **Catalog:** `market.php?api=index` returns the catalog signed with Ed25519. The key is created once on the server (`data/market/sign.key`, never in Git). The app remembers the public key on first use and rejects the catalog if it changes (users can re-learn it after an announced change).
- **Install:** the app only downloads from the marketplace address, checks size and SHA-256 against the signed catalog and then shows the normal permission dialog. Updates are shown with a badge.
- **In the app (9.9.0):** search, categories, sort (name, rating, downloads, newest), the average rating from the signed catalog (`rating`, `votes`; read only – rating happens on the website, the app links to it) and screenshots (`screenshots`: https URLs on the marketplace address only). Installing uses the same checked path (size + SHA-256 + permission dialog).
- **Plugins 2.0 (from 9.4.0):** the marketplace accepts `format` 2. The catalog entry carries `format`, `settings` (number of fields) and `panel` (boolean); the app and the website show a "Plugins 2.0" badge, the permissions and whether the plugin has a settings page and an own panel. Packages with the `adult` permission are not accepted in the public marketplace.

## Shared with D2 Nexus (from 8.1.0)

VRC Nexus and D2 Nexus (Destiny 2) use the same package format (D2 Nexus: format 1 only until it adds Plugins 2.0), the same plugin process (`backend/plugin-host.js` is identical in both apps) and the same marketplace. A plugin with `"apps": ["vrc", "d2"]` runs in both apps. The marketplace on the website shows the game(s) and tags of every plugin, and each app only lists plugins for itself.

The bundled **GhostNode admin panel** (`plugins/src/ghostnode-admin`) is an example of a plugin for both apps: it only uses the `ghostnode` permission.
