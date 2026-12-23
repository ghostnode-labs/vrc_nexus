'use strict';
/*
 * 3.6 Plugin-System (nur Windows-/PC-App) – der Client ist nur der Lader:
 *   - Paketformat „.nxp“ (ZIP mit plugin.json, siehe docs/PLUGINS.md), Installation nur aus einer Datei, die du selbst auswählst.
 *   - Vor der Installation zeigt die App Name, Autor:in und die verlangten Rechte; erst nach Bestätigung wird entpackt.
 *   - Jedes Plugin läuft in einem eigenen Prozess mit dem Node-Rechtemodell (nur eigener Ordner lesbar, nur eigener
 *     Datenordner schreibbar, keine Programme, keine Worker, keine Addons; Netz nur mit Recht „net“).
 *   - Alles, was die App betrifft, geht über Nachrichten an diese Klasse und wird gegen die erlaubten Rechte geprüft
 *     und gedrosselt (Chatbox, OSC, Hinweise). Die Oberfläche eines Plugins sind nur Bausteine, die die App selbst zeichnet.
 *
 * 9.4 Plugins 2.0 („format“: 2, Format 1 läuft unverändert weiter):
 *   - Rechte werden vor der Installation einzeln an-/abgewählt und bleiben später änderbar.
 *   - Einstellungs-Seite als Schema in plugin.json ("settings", backend/pluginsettings.js) – die App zeichnet und prüft sie.
 *   - Eigenes Panel ("panel": { "file": "panel.html" }): läuft in einem abgeschotteten Rahmen (sandbox allow-scripts, eigene
 *     undurchsichtige Herkunft, eigene CSP ohne Netz) und spricht nur per postMessage mit SEINEM Plugin – nie mit der App.
 *   - Wächter: Herzschlag (hängt ein Plugin, wird es beendet), Drosselung aller Aufrufe, Größengrenze je Nachricht.
 *   - Recht „adult“ (🔞): nur mit Verified 18+ + Freischaltung, nie während der Panik; die Panik entzieht es sofort, Stopp hält es an.
 *   - Plugins sehen nie Tokens, Passwörter oder Chat-Schlüssel (keine Schnittstelle dafür; nur eigene, verschlüsselte secrets).
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { readZip } = require('./nxp');
const { str, int, cut, UserError } = require('./util');
const PS = require('./pluginsettings');

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const PERMS = {
    chatbox: ['\uE03F', 'Text in die VRChat-Chatbox senden'],
    osc: ['\uE057', 'Avatar-Parameter lesen und setzen (OSC)'],
    notify: ['\uE030', 'Windows-Hinweise anzeigen'],
    game: ['\uE05C', 'Spiel-Ereignisse sehen (Welt betreten, Spieler kommen/gehen)'],
    net: ['\uE03D', 'Ins Internet verbinden'],
    vrchat: ['\uE029', 'VRChat-Gruppe verwalten – nur die genannte(n) Gruppe(n), mit deinem Konto'],   // 3.8
    ghostnode: ['◈', 'Dein GhostNode-Konto nutzen (Web-API mit deiner Anmeldung)'],   // 8.1 gemeinsam mit D2 Nexus
    adult: ['18+', '18+-Funktionen – nur mit Verified 18+ und Freischaltung, Panik entzieht das Recht'],   // 9.4 Plugins 2.0
};
/** 9.4: Rechte, die es nur ab Plugin-Format 2 gibt */
const V2_ONLY = new Set(['adult']);
const FORMATS = [1, 2];
/** 9.4 Wächter: Herzschlag, Drosselung, Größen */
// 9.4: alle laufenden Plugin-Prozesse – beim Beenden der App hart beenden. Ein Plugin in einer Endlosschleife bemerkt
// „disconnect“ nie (seine Ereignisschleife ist blockiert) und liefe sonst verwaist weiter.
const CHILDREN = new Set();
let exitHook = false;
function trackChild(child) {
    CHILDREN.add(child);
    child.once('exit', () => CHILDREN.delete(child));
    if (!exitHook) { exitHook = true; process.once('exit', () => { for (const c of CHILDREN) { try { c.kill('SIGKILL'); } catch (e) { /* schon weg */ } } }); }
}
const LIMITS = { pingMs: 5000, hangMs: 20000, callsPerSec: 60, killPerSec: 400, msgBytes: 256 * 1024, logsPerSec: 30, panelPerSec: 20, panelBytes: 32 * 1024, panelQueue: 50, panelFile: 512 * 1024 };
/** 8.1: Rechte, die nur D2 Nexus kennt – im Paket erlaubt (Plugins für beide Apps), hier aber nie erteilt */
const FOREIGN = { destiny: 'D2 Nexus' };
const APP = 'vrc';
const GRP = /^grp_[0-9a-f-]{36}$/;
/** 3.8: erlaubte VRChat-Aufrufe für Gruppen-Plugins (nur Gruppen aus plugin.json; nie Gruppe löschen/übertragen, nie Konto-Daten) */
function vrcAllowed(method, path, groups) {
    let m;
    if (method === 'GET' && /^\/users\/usr_[0-9a-f-]{36}$/.test(path)) return true;
    if (method === 'GET' && /^\/worlds\/wrld_[0-9a-f-]{36}$/.test(path)) return true;
    if (!(m = /^\/groups\/(grp_[0-9a-f-]{36})(?:\/(.*))?$/.exec(path)) || !groups.includes(m[1])) return false;
    const sub = m[2] || '';
    if (method === 'GET') return /^(|instances|requests|posts|members|members\/usr_[0-9a-f-]{36}|bans|auditLogs|roles|invites|announcement)$/.test(sub);
    if (method === 'POST') return /^(posts|bans|invites)$/.test(sub);
    if (method === 'PUT') return /^(requests\/usr_[0-9a-f-]{36}|members\/usr_[0-9a-f-]{36})$/.test(sub);
    if (method === 'DELETE') return /^(posts\/gpst_[0-9a-f-]{36}|members\/usr_[0-9a-f-]{36}|bans\/usr_[0-9a-f-]{36}|invites\/usr_[0-9a-f-]{36})$/.test(sub);
    return false;
}
const UI_TYPES = new Set(['heading', 'text', 'button', 'input', 'toggle', 'list', 'stat', 'divider', 'select']);
const LOG_KEEP = 200, STORE_MAX = 512 * 1024, RESTARTS = 3;

function versionAtLeast(have, need) {
    const a = str(have).split('.').map(Number), b = str(need).replace(/^>=\s*/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((a[i] || 0) > (b[i] || 0)) return true; if ((a[i] || 0) < (b[i] || 0)) return false; }
    return true;
}

/** plugin.json prüfen → bereinigtes Manifest */
function checkManifest(files, appVersion) {
    if (!files['plugin.json']) throw new UserError('plugin.json fehlt im Paket.');
    let m;
    try { m = JSON.parse(files['plugin.json'].toString('utf8')); } catch (e) { throw new UserError('plugin.json ist kein gültiges JSON.'); }
    if (!m || typeof m !== 'object') throw new UserError('plugin.json ist leer.');
    const format = int(m.format);
    if (!FORMATS.includes(format)) throw new UserError('Unbekanntes Plugin-Format (erwartet „format“: 1 oder 2) – evtl. braucht das Plugin eine neuere VRC Nexus.');
    if (!ID.test(str(m.id))) throw new UserError('Ungültige Plugin-ID (nur a–z, 0–9 und „-“, 2–40 Zeichen).');
    // zuerst die Mindestversion – sonst meldet eine ältere App bei neuen Rechten nur „Unbekannte Rechte“
    // 8.1: gemeinsames Format mit D2 Nexus – "apps" sagt, für welche App(s) das Plugin ist (ohne Angabe: nur VRC Nexus)
    const apps = [...new Set([].concat(m.apps || ['vrc']).map(str))].filter(x => /^[a-z0-9]{1,10}$/.test(x)).slice(0, 5);
    if (!apps.includes(APP)) throw new UserError('Dieses Plugin ist nur für ' + (apps.includes('d2') ? 'D2 Nexus' : apps.join(', ') || '?') + ' gebaut (plugin.json "apps").');
    if (m.nexus && !versionAtLeast(appVersion, m.nexus)) throw new UserError('Das Plugin braucht VRC Nexus ' + str(m.nexus).replace(/^>=\s*/, '') + ' oder neuer.');
    const main = str(m.main || 'main.js');
    if (!files[main] || !main.endsWith('.js')) throw new UserError('Die Hauptdatei „' + cut(main, 60) + '“ fehlt.');
    const perms = [...new Set([].concat(m.permissions || []).map(str))];
    const bad = perms.filter(p => !PERMS[p] && !FOREIGN[p]);
    if (bad.length) throw new UserError('Unbekannte Rechte: ' + bad.join(', '));
    const v2only = perms.filter(p => V2_ONLY.has(p));
    if (format < 2 && v2only.length) throw new UserError('Recht „' + v2only[0] + '“ gibt es erst ab Plugin-Format 2 ("format": 2).');
    const groups = [...new Set([].concat(m.groups || []).map(str))];
    if (groups.some(g => !GRP.test(g))) throw new UserError('Ungültige Gruppen-ID in plugin.json (grp_…).');
    if (groups.length > 5) throw new UserError('Höchstens 5 Gruppen je Plugin.');
    if (perms.includes('vrchat') && !groups.length) throw new UserError('Recht „vrchat“ braucht „groups“: ["grp_…"] in plugin.json.');
    return {
        id: str(m.id), name: cut(str(m.name).trim(), 60) || str(m.id), version: cut(str(m.version || '0.0.0'), 20), author: cut(str(m.author).trim(), 60),
        description: cut(str(m.description).trim(), 400), icon: cut(str(m.icon || '🧩'), 4), main, nexus: cut(str(m.nexus || ''), 20),
        permissions: perms.filter(p => PERMS[p]), foreign: perms.filter(p => FOREIGN[p]), apps, tags: [].concat(m.tags || []).map(x => cut(str(x), 20)).slice(0, 8),
        homepage: /^https:\/\/\S+$/.test(str(m.homepage)) ? cut(str(m.homepage), 200) : '', groups: perms.includes('vrchat') ? groups : [],
        // 9.4 Plugins 2.0 – bei Format 1 immer leer (alte Plugins bleiben genau wie sie waren)
        format, settings: format >= 2 ? PS.cleanSchema(m.settings) : [], panel: format >= 2 ? cleanPanel(m.panel, files) : null,
    };
}

/** 9.4: "panel": { "file": "panel.html", "title": "…", "height": 360 } – eine einzelne, in sich geschlossene HTML-Datei */
function cleanPanel(p, files) {
    if (p === undefined || p === null || p === false) return null;
    if (typeof p !== 'object' || Array.isArray(p)) throw new UserError('plugin.json "panel" muss ein Objekt sein.');
    const file = str(p.file || 'panel.html');
    if (!/^[\w-]+(\/[\w-]+)*\.html$/.test(file) || !files[file]) throw new UserError('plugin.json "panel": Datei „' + cut(file, 60) + '“ fehlt (nur .html im Paket).');
    if (files[file].length > LIMITS.panelFile) throw new UserError('plugin.json "panel": Datei zu groß (höchstens 512 KB).');
    const h = int(p.height) || 360;
    return { file, title: cut(str(p.title).trim(), 40), height: Math.max(120, Math.min(1200, h)) };
}

/** Bausteine der Plugin-Oberfläche bereinigen (die App zeichnet sie selbst, alles wird escaped) */
function cleanUi(items) {
    if (!Array.isArray(items)) throw new Error('ui.set erwartet eine Liste.');
    return items.slice(0, 100).filter(x => x && UI_TYPES.has(x.type)).map(x => {
        const o = { type: x.type };
        if (x.id !== undefined) o.id = cut(str(x.id).replace(/[^\w-]/g, ''), 40);
        for (const k of ['label', 'placeholder']) if (x[k] !== undefined) o[k] = cut(str(x[k]), 200);
        if (x.text !== undefined) o.text = cut(str(x.text), 2000);
        if (x.value !== undefined) o.value = typeof x.value === 'boolean' ? x.value : cut(str(x.value), 2000);
        if (x.multiline) o.multiline = true;
        if (x.secret) o.secret = true;   // 3.8: Passwort-Feld (Wert wird nie angezeigt)
        if (x.type === 'select' && Array.isArray(x.options)) o.options = x.options.slice(0, 50).map(op => Array.isArray(op) ? [cut(str(op[0]), 100), cut(str(op[1] === undefined ? op[0] : op[1]), 100)] : [cut(str(op), 100), cut(str(op), 100)]);
        if (x.style && ['gold', 'danger', ''].includes(x.style)) o.style = x.style;
        if (Array.isArray(x.items)) o.items = x.items.slice(0, 50).map(i => cut(str(i), 300));
        return o;
    });
}

class Plugins {
    constructor(app) {
        this.app = app;
        this.run = {};            // id → { child, ready, ui, logs, restarts, last }
        this.pending = {};        // Prüf-Token → { files, manifest, at }
        this.flag = null;         // funktionierende Rechtemodell-Option
    }
    get base() { return path.join((this.app.tools && this.app.tools.userData) || require('os').tmpdir(), 'plugins'); }
    codeDir(id) { return path.join(this.base, 'installed', id); }
    dataDir(id) { return path.join(this.base, 'data', id); }
    /** 9.9 Entwickler-Test-Modus: nur mit ausdrücklichem Schalter; Plugins aus einem lokalen Ordner laufen sonst nicht */
    devOn() { return this.app.db.setting('plugins_dev', '') === '1'; }
    state() { try { return JSON.parse(this.app.db.setting('plugins_state', '') || '{}') || {}; } catch (e) { return {}; } }
    saveState(s) { this.app.db.setSetting('plugins_state', JSON.stringify(s)); }
    manifest(id) { try { return JSON.parse(fs.readFileSync(path.join(this.codeDir(id), '.manifest.json'), 'utf8')); } catch (e) { return null; } }
    version() { return require('./vrchat').VERSION; }
    /** 8.1: GhostNode-Konto (gemeinsam mit D2 Nexus) – Anmeldung im Browser, Token verschlüsselt in der Profil-DB */
    gn() {
        if (!this._gn) {
            const { GnAccount } = require('./gnaccount');
            const db = this.app.db, host = (this.app.tools && this.app.tools.host) || {};
            this._gn = new GnAccount({
                base: () => String(process.env.NEXUS_MARKET_BASE || require('./servers').nexus()),
                get: k => { const v = db.setting(k, ''); if (!v) return null; try { return JSON.parse(v); } catch (e) { return null; } },
                set: (k, v) => db.setSetting(k, v === null || v === undefined ? '' : JSON.stringify(v)),
                crypt: { encrypt: x => this.crypt().encrypt(x), decrypt: x => this.crypt().decrypt(x) },
                openUrl: u => {
                    if (!/^https:\/\//.test(u)) return;
                    // 9.7.x: nur während des DNS-Ausweichwegs im eigenen App-Fenster (backend/loginwin.js), sonst wie bisher im System-Browser (RFC 8252)
                    if (host.openLogin && require('./loginwin').decide(u, require('./dnsfallback').default) === 'window') {
                        Promise.resolve().then(() => host.openLogin(u)).catch(() => { if (host.openExternal) host.openExternal(u); });
                        return;
                    }
                    if (host.openExternal) host.openExternal(u);
                }, app: APP,
            });
        }
        return this._gn;
    }
    rate(r, key, max, ms) { const now = Date.now(); r.q = r.q || {}; r.q[key] = (r.q[key] || []).filter(t => now - t < ms); if (r.q[key].length >= max) throw new Error('Zu viele Anfragen – bitte kurz warten.'); r.q[key].push(now); }
    bundled() {
        const dir = path.join(__dirname, '..', 'plugins');
        try { return fs.readdirSync(dir).filter(f => f.endsWith('.nxp') && f !== 'text-plugin.nxp').map(f => path.join(dir, f)); } catch (e) { return []; }
    }
    bak() { if (!this._bak) { const { PluginBackup } = require('./pluginbackup'); this._bak = new PluginBackup(this); } return this._bak; }
    mk() { if (!this.market) { const { Market } = require('./market'); this.market = new Market(this.app); } return this.market; }

    // ---------------- Installieren ----------------
    /** dev: Quellordner des Test-Modus (9.9) – die Prüfung ist dieselbe wie bei einer Datei */
    inspect(buf, dev) {
        const files = readZip(buf), m = checkManifest(files, this.version());
        for (const k of Object.keys(this.pending)) if (Date.now() - this.pending[k].at > 600000) delete this.pending[k];
        const token = crypto.randomBytes(12).toString('hex');
        this.pending[token] = { files, manifest: m, at: Date.now(), dev: dev || '' };
        const old = this.manifest(m.id), prev = ((this.state()[m.id] || {}).perms) || [];
        return { token, manifest: m, files: Object.keys(files).length, size: Object.values(files).reduce((a, b) => a + b.length, 0),
            update: old ? old.version : '', perms: m.permissions.map(p => ({ id: p, icon: PERMS[p][0], label: PERMS[p][1] + (p === 'vrchat' ? ': ' + m.groups.join(', ') : ''),
                suggest: old && (old.permissions || []).includes(p) ? prev.includes(p) : p !== 'adult', gate: p === 'adult' ? this.adultGate().reason : '' })),   // 9.4: 🔞 nie vorausgewählt
            foreign: m.foreign.map(p => ({ id: p, app: FOREIGN[p] })), format: m.format, v2: m.format >= 2, settings: m.settings.length, panel: !!m.panel, dev: !!dev };
    }
    /** chosen: Liste/kommagetrennte Rechte, die der Nutzer im Dialog angehakt hat (fehlt sie: alle angefragten – wie vor 9.4) */
    async install(token, chosen) {
        const p = this.pending[str(token)];
        if (!p) throw new UserError('Die Prüfung ist abgelaufen – bitte die Datei noch einmal auswählen.');
        delete this.pending[str(token)];
        if (p.dev && !this.devOn()) throw new UserError('Der Entwickler-Test-Modus ist aus.');
        const pick = chosen === undefined || chosen === null ? null : new Set((Array.isArray(chosen) ? chosen : str(chosen).split(',')).map(x => str(x).trim()).filter(Boolean));
        const m = p.manifest, dest = this.codeDir(m.id), tmp = dest + '.tmp-' + Date.now();
        await this.stopOne(m.id);
        fs.mkdirSync(tmp, { recursive: true });
        try {
            for (const [name, data] of Object.entries(p.files)) {
                const f = path.join(tmp, ...name.split('/'));
                if (!f.startsWith(tmp + path.sep)) throw new UserError('Unerlaubter Pfad.');
                fs.mkdirSync(path.dirname(f), { recursive: true });
                fs.writeFileSync(f, data);
            }
            fs.writeFileSync(path.join(tmp, '.manifest.json'), JSON.stringify(m));
            fs.rmSync(dest, { recursive: true, force: true });
            fs.renameSync(tmp, dest);
        } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
        fs.mkdirSync(this.dataDir(m.id), { recursive: true });
        const s = this.state();
        s[m.id] = { enabled: true, perms: m.permissions.filter(x => !pick || pick.has(x)), groups: m.groups || [], installed: Date.now() };   // Rechte = genau die bestätigten
        if (p.dev) s[m.id].dev = p.dev;   // 9.9 Test-Modus: Quelle merken, wird nie automatisch gestartet
        this.saveState(s);
        await this.startOne(m.id);
        return m;
    }
    async remove(id) {
        if (!ID.test(str(id))) throw new UserError('Unbekanntes Plugin.');
        await this.stopOne(id);
        fs.rmSync(this.codeDir(id), { recursive: true, force: true });
        fs.rmSync(this.dataDir(id), { recursive: true, force: true });
        const s = this.state(); delete s[id]; this.saveState(s);
        delete this.run[id];
    }
    list() {
        const s = this.state();
        return Object.keys(s).map(id => {
            const m = this.manifest(id), r = this.run[id] || {};
            if (!m) return null;
            const use = r.use || {}, granted = s[id].perms || [];
            return Object.assign({}, m, { dev: s[id].dev || '', enabled: !!s[id].enabled, perms: granted.map(p => ({ id: p, icon: (PERMS[p] || ['?'])[0], label: (PERMS[p] || ['', p])[1] + (p === 'vrchat' ? ': ' + (s[id].groups || []).join(', ') : '') })),
                // 8.0.2: alle angefragten Rechte mit an/aus und Nutzung seit dem Start
                rights: (m.permissions || []).map(p => ({ id: p, icon: (PERMS[p] || ['?'])[0], label: (PERMS[p] || ['', p])[1] + (p === 'vrchat' ? ': ' + (s[id].groups || []).join(', ') : ''), on: granted.includes(p), n: use[p] ? use[p].n : 0, last: use[p] ? use[p].last : 0 })),
                status: r.child && r.ready ? 'running' : r.child ? 'starting' : r.error ? 'error' : 'stopped', error: r.error || '', ui: r.ui || [],
                // 9.4 Plugins 2.0
                format: m.format || 1, v2: (m.format || 1) >= 2, settings: m.settings || [], panel: m.panel || null,
                adult: (m.permissions || []).includes('adult') ? { granted: granted.includes('adult'), open: this.adultOk(id), reason: this.adultGate().reason, held: !!r.toyHold } : null });
        }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    }

    // ---------------- Starten / Stoppen ----------------
    start() {
        this.applyCloudRestore();
        if (this.app.db.setting('plugins_paused', '') === '1') { this.hookOsc(); return; } for (const [id, s] of Object.entries(this.state())) if (s.enabled && !s.dev) this.startOne(id).catch(() => {}); this.hookOsc(); }   // 9.9: Test-Modus-Plugins starten nie von selbst   // 8.0.2: alle pausiert → nichts starten
    /** 9.9: Plugin-Daten aus einer eingespielten Cloud-Sicherung (NXC1) übernehmen – vor dem Start der Plugins, nur einmal */
    applyCloudRestore() {
        const f = this.app.db && this.app.db.file ? this.app.db.file + '.restore-plugins.ok' : '';
        if (!f) return null;
        const r = require('./cloudpack').applyStaged(this, f);
        if (r) this.cloudRestore = Object.assign({ at: Date.now() }, r);
        return r;
    }
    stop() { for (const id of Object.keys(this.run)) this.stopOne(id); }
    hookOsc() {
        const osc = this.app.game && this.app.game.osc;
        if (!osc || osc.__plugins) return;
        const prev = osc.onMessage;
        osc.onMessage = (a, args) => { if (prev) prev(a, args); this.onOsc(a, args); };
        osc.__plugins = true;
    }
    /** eigene Kopie des Prozess-Skripts (in der fertigen App liegt das Original im app.asar-Archiv) */
    hostFile() {
        const f = path.join(this.base, 'host', 'plugin-host.js'), src = fs.readFileSync(path.join(__dirname, 'plugin-host.js'), 'utf8');
        fs.mkdirSync(path.dirname(f), { recursive: true });
        let cur = ''; try { cur = fs.readFileSync(f, 'utf8'); } catch (e) { /* neu */ }
        if (cur !== src) fs.writeFileSync(f, src);
        return f;
    }
    async startOne(id) {
        const s = this.state()[id], m = this.manifest(id);
        if (!s || !m) throw new UserError('Plugin nicht gefunden.');
        if (this.run[id] && this.run[id].child) return;
        if (s.dev && !this.devOn()) throw new UserError('Der Entwickler-Test-Modus ist aus – dieses Plugin aus einem lokalen Ordner läuft nur, wenn er eingeschaltet ist.');
        const r = this.run[id] = Object.assign(this.run[id] || { logs: [], restarts: [] }, { error: '', ready: false, ui: (this.run[id] || {}).ui || [] });
        const host = this.hostFile(), code = this.codeDir(id), data = this.dataDir(id);
        fs.mkdirSync(data, { recursive: true });
        const flags = this.flag ? [this.flag] : ['--permission', '--experimental-permission'];
        for (const flag of flags) {
            const ok = await this.spawn(id, r, flag, host, code, data, m, s);
            if (ok === 'bad-flag') continue;
            if (ok) this.flag = flag;
            return;
        }
        r.error = 'Diese App-Version kann Plugins nicht abgeschottet starten – Plugin bleibt aus.';
        this.addLog(id, 'error', r.error);
    }
    spawn(id, r, flag, host, code, data, m, s) {
        return new Promise(resolve => {
            const env = { NODE_ENV: 'production' };
            for (const k of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[k]) env[k] = process.env[k];
            if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1';
            let child;
            try {
                child = cp.fork(host, [code, m.main, JSON.stringify({ id, name: m.name, version: m.version, perms: s.perms || [], app: APP, format: m.format || 1 })], {
                    execPath: process.execPath, env, cwd: data, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true, serialization: 'json',
                    execArgv: [flag, '--allow-fs-read=' + code, '--allow-fs-read=' + host, '--allow-fs-write=' + data, '--max-old-space-size=128', '--disallow-code-generation-from-strings'],
                });
            } catch (e) { r.error = e.message; return resolve(false); }
            r.child = child; r.hung = false; r.pong = Date.now(); trackChild(child);
            this.watch(id, r, child);   // 9.4: Herzschlag – hängt das Plugin, wird es beendet
            let err = '', settled = false;
            const done = v => { if (!settled) { settled = true; resolve(v); } };
            child.stderr.on('data', d => { err = (err + d).slice(-2000); });
            child.on('message', msg => this.onMessage(id, child, msg).then(() => { if (msg && msg.t === 'ready') done(true); }));
            child.on('error', e => { r.error = e.message; done(false); });
            child.on('exit', code_ => {
                if (r.hb && r.hb.child === child) { clearInterval(r.hb.t); r.hb = null; }
                if (r.child === child) { r.child = null; r.ready = false; }
                if (!settled && /bad option|unknown option|not allowed in NODE_OPTIONS/i.test(err)) return done('bad-flag');
                if (r.stopping) { r.stopping = false; return done(false); }
                if (code_ !== 0) {
                    r.error = r.hung ? 'Plugin hat nicht mehr reagiert und wurde beendet.' : r.flood ? 'Plugin hat die App mit Aufrufen überflutet und wurde beendet.'
                        : 'Plugin beendet (Code ' + code_ + ')' + (err ? ': ' + err.trim().split('\n').slice(-2).join(' ') : '');
                    r.flood = false;
                    this.addLog(id, 'error', r.error);
                    const now = Date.now(); r.restarts = (r.restarts || []).filter(t => now - t < 300000);
                    if (settled && r.restarts.length < RESTARTS && (this.state()[id] || {}).enabled && this.app.db.setting('plugins_paused', '') !== '1') { r.restarts.push(now); setTimeout(() => this.startOne(id).catch(() => {}), 2000); }
                }
                done(false);
            });
            const t = setTimeout(() => done(!!r.ready), 15000); if (t.unref) t.unref();
        });
    }
    /** 9.4: Herzschlag. Der Plugin-Prozess antwortet nur, wenn seine Ereignisschleife frei ist – eine Endlosschleife fällt so auf. */
    watch(id, r, child) {
        if (r.hb) clearInterval(r.hb.t);
        const t = setInterval(() => {
            if (r.child !== child) { clearInterval(t); return; }
            if (r.ready && Date.now() - r.pong > LIMITS.hangMs) {
                clearInterval(t);
                r.hung = true;
                this.addLog(id, 'error', 'Keine Antwort seit ' + Math.round((Date.now() - r.pong) / 1000) + ' s – Plugin wird beendet.');
                try { child.kill('SIGKILL'); } catch (e) { /* schon weg */ }
                return;
            }
            try { child.send({ t: 'ping', at: Date.now() }); } catch (e) { /* Plugin schon weg */ }
        }, LIMITS.pingMs);
        if (t.unref) t.unref();
        r.hb = { t, child };
    }
    stopOne(id) {
        const r = this.run[id];
        if (!r || !r.child) return Promise.resolve();
        const c = r.child;
        r.stopping = true;
        return new Promise(res => {
            const t = setTimeout(() => { try { c.kill(); } catch (e) { /* egal */ } res(); }, 1500);
            c.once('exit', () => { clearTimeout(t); res(); });
            try { c.send({ t: 'event', name: 'stop' }); setTimeout(() => { try { c.disconnect(); } catch (e) { /* egal */ } }, 300); } catch (e) { try { c.kill(); } catch (x) { /* egal */ } }
        }).then(() => { r.child = null; r.ready = false; });
    }
    emit(id, name, data) { const r = this.run[id]; if (r && r.child && r.ready) { try { r.child.send({ t: 'event', name, data }); } catch (e) { /* egal */ } } }
    has(id, perm) { const s = this.state()[id]; return !!(s && (s.perms || []).includes(perm)); }
    addLog(id, level, text) { const r = this.run[id] = this.run[id] || { logs: [], restarts: [] }; r.logs.push({ at: Date.now(), level, text: cut(str(text), 2000) }); if (r.logs.length > LOG_KEEP) r.logs.splice(0, r.logs.length - LOG_KEEP); }

    // ---------------- Ereignisse aus der App ----------------
    onGameEvent(e) { for (const id of Object.keys(this.run)) if (this.has(id, 'game')) this.emit(id, 'game', { kind: e.kind, ts: e.ts, world: e.world || e.world_name || '', player: e.player || e.name || '' }); }
    onOsc(a, args) {
        if (!/^\/avatar\/parameters\//.test(a)) return;
        for (const id of Object.keys(this.run)) if (this.has(id, 'osc')) this.emit(id, 'param', { name: a.slice(19), value: args && args[0] });
    }

    // ---------------- Nachrichten vom Plugin ----------------
    async onMessage(id, child, msg) {
        if (!msg || typeof msg !== 'object') return;
        const r = this.run[id];
        if (!r || r.child !== child) return;
        r.pong = Date.now();   // jede Nachricht zeigt: die Ereignisschleife lebt
        if (msg.t === 'pong') return;
        if (msg.t === 'ready') { r.ready = true; r.error = ''; this.emit(id, 'start', {}); this.emitSettings(id); return; }
        if (msg.t === 'log') { if (this.window(r, 'log', LIMITS.logsPerSec)) return this.addLog(id, ['info', 'warn', 'error'].includes(msg.level) ? msg.level : 'info', msg.text); return; }
        if (msg.t !== 'call') return;
        // 9.4 Wächter: Größe je Nachricht und Aufrufe pro Sekunde; wer die App flutet, wird beendet
        let size = 0; try { size = JSON.stringify(msg.args || []).length; } catch (e) { size = Infinity; }
        const n = this.count(r, 'call');
        if (n > LIMITS.killPerSec) { if (!r.flood) { r.flood = true; this.addLog(id, 'error', 'Mehr als ' + LIMITS.killPerSec + ' Aufrufe pro Sekunde – Plugin wird beendet.'); try { child.kill('SIGKILL'); } catch (e) { /* weg */ } } return; }
        if (size > LIMITS.msgBytes || n > LIMITS.callsPerSec) {
            try { child.send({ t: 'res', id: msg.id, error: size > LIMITS.msgBytes ? 'Nachricht zu groß (höchstens 256 KB).' : 'Zu viele Aufrufe (höchstens ' + LIMITS.callsPerSec + ' pro Sekunde).' }); } catch (e) { /* weg */ }
            return;
        }
        let value, error;
        try { value = await this.api(id, r, str(msg.api), Array.isArray(msg.args) ? msg.args : []); } catch (e) { error = e.message || String(e); }
        try { child.send({ t: 'res', id: msg.id, value, error }); } catch (e) { /* Plugin schon weg */ }
    }
    need(id, perm) {
        if (!this.has(id, perm)) throw new Error('Recht „' + perm + '“ fehlt oder ist gerade ausgeschaltet.');
        const r = this.run[id]; if (!r) return;   // 8.0.2: Nutzung je Recht zählen (Laufzeit-Kontrolle)
        const u = (r.use = r.use || {})[perm] = (r.use || {})[perm] || { n: 0, last: 0 };
        u.n++; u.last = Date.now();
    }
    /** Zähler pro laufender Sekunde → aktuelle Zahl */
    count(r, key) { const sec = Math.floor(Date.now() / 1000); r.win = r.win || {}; const w = r.win[key] = r.win[key] && r.win[key].sec === sec ? r.win[key] : { sec, n: 0 }; return ++w.n; }
    window(r, key, max) { return this.count(r, key) <= max; }
    throttle(r, key, ms) { const now = Date.now(); r.t = r.t || {}; if (now - (r.t[key] || 0) < ms) throw new Error('Zu schnell – bitte etwas warten.'); r.t[key] = now; }
    async api(id, r, name, a) {
        const g = this.app.game;
        switch (name) {
            case 'chatbox.send': {
                this.need(id, 'chatbox'); this.throttle(r, 'chat', 1500);
                if (g.isPrivate && g.isPrivate()) throw new Error('Privatmodus aktiv – Chatbox gesperrt.');
                await g.oscSend('chatbox', { text: cut(str(a[0]), 400), sound: a[1] && a[1].sound === false ? '' : '1', split: '1' });
                return true;
            }
            case 'chatbox.typing': this.need(id, 'chatbox'); await g.oscSend('typing', { on: a[0] ? '1' : '' }); return true;
            case 'osc.set': {
                this.need(id, 'osc');
                r.oscN = (r.oscW === Math.floor(Date.now() / 1000) ? r.oscN : 0) + 1; r.oscW = Math.floor(Date.now() / 1000);
                if (r.oscN > 30) throw new Error('Zu viele OSC-Nachrichten (höchstens 30 pro Sekunde).');
                const pn = str(a[0]).replace(/^\/?(avatar\/parameters\/)?/, '');
                if (!/^[\w./ -]{1,100}$/.test(pn)) throw new Error('Ungültiger Parametername.');
                const type = ['bool', 'int', 'float'].includes(a[2]) ? a[2] : 'float';
                await g.oscSend('param', { name: pn, type, value: type === 'bool' ? (a[1] ? '1' : '') : String(Number(a[1]) || 0) });
                return true;
            }
            case 'osc.params': this.need(id, 'osc'); return Object.fromEntries(Object.entries((g.osc && g.osc.params) || {}).slice(0, 500));
            case 'notify': {
                this.need(id, 'notify'); this.throttle(r, 'notify', 5000);
                const host = this.app.tools && this.app.tools.host;
                if (host && host.notify) host.notify(cut((this.manifest(id) || {}).name + ': ' + str(a[0]), 120), cut(str(a[1]), 300), false);
                return true;
            }
            case 'storage.get': return this.store(id)[str(a[0])];
            case 'storage.all': return this.store(id);
            case 'storage.set': {
                const st = this.store(id), k = cut(str(a[0]), 100);
                if (a[1] === undefined || a[1] === null) delete st[k]; else st[k] = a[1];
                const json = JSON.stringify(st);
                if (json.length > STORE_MAX) throw new Error('Plugin-Speicher voll (höchstens 512 KB).');
                fs.writeFileSync(path.join(this.dataDir(id), 'storage.json'), json);
                r.store = st;
                return true;
            }
            case 'ui.set': r.ui = cleanUi(a[0]); return true;
            // ---- 3.8: VRChat-Gruppe (nur erlaubte Pfade der eigenen Gruppen) ----
            case 'vrchat': {
                this.need(id, 'vrchat');
                const method = str(a[0]).toUpperCase(), p = str(a[1]).split('?')[0];
                const groups = (this.state()[id] || {}).groups || [];
                if (!vrcAllowed(method, p, groups)) throw new Error('VRChat-Aufruf nicht erlaubt: ' + method + ' ' + cut(p, 80));
                const now = Date.now(); r.vq = (r.vq || []).filter(t => now - t < 10000);
                if (r.vq.length >= 20) throw new Error('Zu viele VRChat-Anfragen – höchstens 20 in 10 Sekunden.');
                r.vq.push(now);
                const acc = this.app.vrc && this.app.vrc.account();
                if (!acc) throw new Error('Nicht mit VRChat angemeldet.');
                const q = a[2] && typeof a[2] === 'object' ? Object.fromEntries(Object.entries(a[2]).slice(0, 10).map(([k, v]) => [cut(str(k), 30), cut(str(v), 200)])) : {};
                const body = a[3] && typeof a[3] === 'object' ? a[3] : null;
                if (body && JSON.stringify(body).length > 20000) throw new Error('Anfrage zu groß.');
                return await this.app.vrc.call(acc, method, p, q, body);
            }
            // ---- 3.8: verschlüsselter Speicher für Zugangsdaten (Bot-Tokens) – nie in der Oberfläche sichtbar ----
            case 'secrets.get': return this.secrets(id)[cut(str(a[0]), 60)];
            case 'secrets.has': return this.secrets(id)[cut(str(a[0]), 60)] !== undefined;
            case 'secrets.set': {
                const sec = this.secrets(id), k = cut(str(a[0]), 60);
                if (a[1] === null || a[1] === undefined || a[1] === '') delete sec[k]; else sec[k] = cut(str(a[1]), 2000);
                if (Object.keys(sec).length > 30) throw new Error('Höchstens 30 Zugangsdaten je Plugin.');
                fs.writeFileSync(path.join(this.dataDir(id), 'secrets.enc'), this.crypt().encrypt(JSON.stringify(sec)));
                return true;
            }
            case 'game.state': { this.need(id, 'game'); const st = g.state || {}; return { running: !!st.running, world: str(st.world_name || st.world || ''), players: Array.isArray(st.players) ? st.players.length : int(st.players) }; }
            case 'app.version': return this.version();
            // ---- 9.4 Plugins 2.0 ----
            case 'settings.all': return this.settingsOf(id);
            case 'settings.get': { const v = this.settingsOf(id), k = str(a[0]); return Object.prototype.hasOwnProperty.call(v, k) ? v[k] : undefined; }
            case 'panel.send': {
                const m = this.manifest(id);
                if (!m || !m.panel) throw new Error('Dieses Plugin hat kein Panel (plugin.json "panel").');
                if (!this.window(r, 'panelOut', LIMITS.panelPerSec)) throw new Error('Zu viele Panel-Nachrichten (höchstens ' + LIMITS.panelPerSec + ' pro Sekunde).');
                const data = this.panelData(a[0]);
                r.panelOut = (r.panelOut || []).concat([data]).slice(-LIMITS.panelQueue);
                return true;
            }
            case 'adult.status': {
                // ohne Recht: nur „nein“, ohne Gründe (das Plugin erfährt nichts über den 18+-Status)
                if (!this.has(id, 'adult')) return { allowed: false };
                return { allowed: this.adultOk(id) };
            }
            case 'adult.toy': {
                this.needAdult(id, r);
                this.throttle(r, 'toy', 250);
                const lv = Math.max(0, Math.min(1, Number(a[0]) || 0)), ms = Math.max(100, Math.min(5000, int(a[1]) || 1000));
                await this.app.toys.action('toys_set', { device: 'all', level: String(lv) });
                clearTimeout(r.toyT);
                r.toyT = setTimeout(() => { if (this.app.toys) this.app.toys.action('toys_set', { device: 'all', level: '0' }).catch(() => {}); }, ms);   // nur kurze Impulse, endet von selbst
                if (r.toyT.unref) r.toyT.unref();
                return true;
            }
            case 'adult.stop': {   // Stoppen geht immer, auch ohne Recht
                clearTimeout(r.toyT);
                if (this.app.toys) await this.app.toys.action('toys_set', { device: 'all', level: '0' }).catch(() => {});
                return true;
            }
            // 8.1: GhostNode-Konto (Recht „ghostnode“) – gleiche Schnittstelle wie in D2 Nexus
            case 'ghostnode.status': this.need(id, 'ghostnode'); return this.gn().status();
            case 'ghostnode.login': this.need(id, 'ghostnode'); return this.gn().login();
            case 'ghostnode.get': this.need(id, 'ghostnode'); this.rate(r, 'gn', 30, 10000); return this.gn().api('GET', str(a[0]), a[1] || {});
            case 'ghostnode.post': this.need(id, 'ghostnode'); this.rate(r, 'gn', 30, 10000); return this.gn().api('POST', str(a[0]), a[1] || {});
            default:
                if (/^destiny\./.test(name)) throw new Error('Destiny-Funktionen gibt es nur in D2 Nexus (nexus.app.id prüfen).');
                throw new Error('Unbekannte Funktion: ' + name);
        }
    }
    // ---------------- 9.4: 🔞-Tor für Plugins ----------------
    /** offen nur mit Verified 18+ + Freischaltung (nsfw.access) und ohne aktive Panik. Gründe nur für die eigene Oberfläche. */
    adultGate() {
        const n = this.app.nsfw;
        if (!n) return { open: false, reason: 'Nicht verfügbar.' };
        let a; try { a = n.access(); } catch (e) { return { open: false, reason: 'Nicht verfügbar.' }; }
        if (!a.unlocked) return { open: false, reason: a.reason || 'Nicht freigeschaltet.' };
        if (n.panicActive && n.panicActive()) return { open: false, reason: 'Panik aktiv.' };
        // 9.4: dieselben gemeinsamen Grenzen wie alles andere (18+-Zentrale: Funktion „Plugins“ an, Einverständnis, kein Privat-Modus)
        const hub = this.app.nsfwhub;
        if (hub && typeof hub.gate === 'function') { let g; try { g = hub.gate('plugins'); } catch (e) { g = { ok: false, text: 'Nicht verfügbar.' }; } if (!g.ok) return { open: false, reason: g.text }; }
        return { open: true, reason: '' };
    }
    adultOk(id) { return this.has(id, 'adult') && this.adultGate().open; }
    needAdult(id, r) {
        this.need(id, 'adult');
        const g = this.adultGate();
        if (!g.open) throw new Error('Nicht freigeschaltet.');
        if (r.toyHold) throw new Error('Nach „Stopp“ angehalten – in den Plugin-Rechten neu erlauben.');
        if (!this.app.toys || (this.app.nsfw && !this.app.nsfw.access().features.includes('toys'))) throw new Error('Nicht verfügbar.');
    }
    /** Panik: Recht „adult“ allen Plugins SOFORT entziehen (muss danach von Hand neu erlaubt werden) */
    onPanic() {
        const s = this.state(); let n = 0;
        for (const [id, st] of Object.entries(s)) {
            const r = this.run[id];
            if (r) { clearTimeout(r.toyT); r.panelOut = []; }
            if ((st.perms || []).includes('adult')) { st.perms = st.perms.filter(p => p !== 'adult'); st.adultRevoked = Date.now(); n++; this.emit(id, 'adult', { allowed: false }); this.addLog(id, 'warn', 'Panik: Recht 18+ entzogen.'); }
        }
        if (n) this.saveState(s);
        return n;
    }
    /** Stopp (Spielzeug): laufende Impulse enden, Plugins mit 🔞 dürfen erst nach neuem Erlauben wieder steuern */
    onToysStop() {
        for (const [id, r] of Object.entries(this.run)) { clearTimeout(r.toyT); if (this.has(id, 'adult')) { r.toyHold = true; this.emit(id, 'adult', { allowed: false }); } }
    }

    // ---------------- 9.4: Einstellungen + Panel ----------------
    settingsFile(id) { return path.join(this.dataDir(id), 'settings.json'); }
    settingsOf(id) {
        const m = this.manifest(id);
        if (!m || !(m.settings || []).length) return {};
        let raw = {}; try { raw = JSON.parse(fs.readFileSync(this.settingsFile(id), 'utf8')); } catch (e) { raw = {}; }
        return PS.sanitize(m.settings, raw);   // immer neu prüfen – auch eine veränderte Datei liefert nur gültige Werte
    }
    saveSettings(id, input) {
        const m = this.manifest(id);
        if (!m || !this.state()[id]) throw new UserError('Plugin nicht gefunden.');
        if (!(m.settings || []).length) throw new UserError('Dieses Plugin hat keine Einstellungs-Seite.');
        const { values, errors } = PS.validate(m.settings, input, this.settingsOf(id));
        if (Object.keys(errors).length) return { ok: false, errors, values: this.settingsOf(id) };
        fs.mkdirSync(this.dataDir(id), { recursive: true });
        const f = this.settingsFile(id), tmp = f + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(values)); fs.renameSync(tmp, f);
        this.emitSettings(id);
        return { ok: true, values };
    }
    emitSettings(id) { const m = this.manifest(id); if (m && (m.settings || []).length) this.emit(id, 'settings', this.settingsOf(id)); }
    /** Daten zwischen Panel und Plugin: nur JSON, begrenzt */
    panelData(v) {
        let j; try { j = JSON.stringify(v === undefined ? null : v); } catch (e) { throw new Error('Panel-Nachricht muss JSON sein.'); }
        if (j === undefined) j = 'null';
        if (j.length > LIMITS.panelBytes) throw new Error('Panel-Nachricht zu groß (höchstens 32 KB).');
        return JSON.parse(j);
    }
    /** CSP des Panel-Rahmens: abgeschottet (eigene, undurchsichtige Herkunft), kein Netz, keine Formulare, keine Rahmen */
    panelCsp() {
        return ['sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:', 'media-src data:',
            "connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", 'frame-ancestors app: http://127.0.0.1:*'].join('; ');
    }
    /** GET /plugin-panel/<id> → { status, headers, body } – nur die Panel-Datei aus plugin.json, sonst nichts */
    panelPage(rest) {
        const no = () => ({ status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }, body: 'Nicht gefunden' });
        const id = str(rest).replace(/\/$/, '');   // genau „<id>“ – keine Unterpfade, keine weiteren Dateien
        if (!ID.test(id)) return no();
        const s = this.state()[id], m = this.manifest(id);
        if (!s || !s.enabled || !m || !m.panel) return no();
        const f = path.join(this.codeDir(id), ...m.panel.file.split('/'));
        if (!f.startsWith(this.codeDir(id) + path.sep)) return no();
        let body; try { body = fs.readFileSync(f); } catch (e) { return no(); }
        return { status: 200, body, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': this.panelCsp(), 'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=()' } };
    }
    crypt() { const c = this.app.vrc && this.app.vrc.crypt; if (!c) throw new Error('Verschlüsselung nicht verfügbar.'); return c; }
    secrets(id) {
        const r = this.run[id] = this.run[id] || { logs: [], restarts: [] };
        if (!r.sec) { try { r.sec = JSON.parse(this.crypt().decrypt(fs.readFileSync(path.join(this.dataDir(id), 'secrets.enc'), 'utf8'))) || {}; } catch (e) { r.sec = {}; } }
        return r.sec;
    }
    store(id) {
        const r = this.run[id] = this.run[id] || { logs: [], restarts: [] };
        if (!r.store) { try { r.store = JSON.parse(fs.readFileSync(path.join(this.dataDir(id), 'storage.json'), 'utf8')); } catch (e) { r.store = {}; } }
        return r.store;
    }

    // ---------------- Oberfläche ----------------
    example() { return path.join(__dirname, '..', 'plugins', 'text-plugin.nxp'); }
    async action(act, input, files) {
        switch (act) {
            case 'plug_open': {   // 3.8: Plugin-Ordner im Explorer öffnen
                const host = this.app.tools && this.app.tools.host, dir = str(input.id) && ID.test(str(input.id)) ? this.codeDir(str(input.id)) : this.base;
                fs.mkdirSync(dir, { recursive: true });
                if (host && host.openPath) host.openPath(dir);
                return { ok: true, path: dir };
            }
            // 9.9 Entwickler-Test-Modus: Plugin aus einem lokalen Ordner – nur mit Schalter, immer mit Rechte-Dialog, nie automatisch
            case 'plug_dev_set': {
                const on = input.on === '1';
                this.app.db.setSetting('plugins_dev', on ? '1' : '');
                if (!on) for (const [id, st] of Object.entries(this.state())) if (st.dev) await this.stopOne(id);
                return { items: this.list(), dev: on, msg: on ? '\uE06B Entwickler-Test-Modus ist an.' : 'Entwickler-Test-Modus ist aus – Test-Plugins wurden angehalten.' };
            }
            case 'plug_dev_inspect': {
                if (!this.devOn()) throw new UserError('Erst den Entwickler-Test-Modus einschalten.');
                const dir = str(input.dir).trim();
                const st = this.state(), id0 = str(input.id);
                const src = id0 && st[id0] && st[id0].dev ? st[id0].dev : dir;   // „Neu laden“ nimmt den gemerkten Ordner
                if (!src || !path.isAbsolute(src)) throw new UserError('Bitte den vollständigen Pfad zum Plugin-Ordner angeben.');
                const k = require('./pluginsdk').pack(src, this.version());
                return this.inspect(k.zip, src);
            }
            case 'plug_dev_new': {
                if (!this.devOn()) throw new UserError('Erst den Entwickler-Test-Modus einschalten.');
                if (!path.isAbsolute(str(input.dir).trim())) throw new UserError('Bitte den vollständigen Pfad zum neuen Ordner angeben.');
                const sdk = require('./pluginsdk'), r = sdk.scaffold(str(input.template), str(input.dir).trim(), str(input.pid) || undefined);
                return { dir: r.dir, files: r.files, msg: 'Vorlage angelegt.' };
            }
            case 'plug_list': return { dev: this.devOn(), templates: require('./pluginsdk').TEMPLATES, items: this.list(), perms: PERMS, example: fs.existsSync(this.example()), dir: this.base, bundled: this.bundled().map(f => path.basename(f, '.nxp')), paused: this.app.db.setting('plugins_paused', '') === '1' };
            case 'plug_inspect': {
                let buf = files && files.file && files.file.buffer;
                if (input.example === '1') buf = fs.readFileSync(this.example());
                if (input.bundled) { const f = this.bundled().find(x => path.basename(x, '.nxp') === str(input.bundled)); if (f) buf = fs.readFileSync(f); }
                if (!buf) throw new UserError('Bitte eine .nxp-Datei auswählen.');
                return this.inspect(buf);
            }
            // 9.9: Sicherung der Plugin-Daten (Datei .nxpbak; nie Rechte, nie Zugangsdaten)
            case 'plug_bak_export': {
                const e = this.bak().exportFile(str(input.id) ? [str(input.id)] : []);
                return { file: e.file, b64: e.data.toString('base64'), plugins: e.plugins, skipped: e.skipped, msg: e.plugins.length + ' Plugin(s) gesichert.' };
            }
            case 'plug_bak_inspect': {
                const buf = files && files.file && files.file.buffer;
                if (!buf) throw new UserError('Bitte eine .nxpbak-Datei auswählen.');
                return this.bak().inspect(buf);
            }
            case 'plug_bak_apply': {
                const r = await this.bak().apply(input.token, input.ids);
                return { items: this.list(), done: r.done, skipped: r.skipped, msg: r.done.length + ' Plugin(s) wiederhergestellt – die alten Daten liegen als Kopie im Ordner „spare“.' };
            }
            // 4.4: Marktplatz
            case 'plug_market': return await this.mk().list(input.refresh === '1');
            case 'plug_market_get': return await this.mk().get(str(input.id));
            case 'plug_market_relearn': return this.mk().relearn();
            // 8.1: GhostNode-Konto
            case 'plug_gn_status': return this.gn().status();
            case 'plug_gn_login': return await this.gn().login();
            case 'plug_gn_logout': return await this.gn().logout();
            case 'plug_gn_refresh': await this.gn().refresh(); return this.gn().status();
            case 'plug_install': { const m = await this.install(input.token, input.perms === undefined ? undefined : input.perms); return { items: this.list(), msg: m.name + ' ' + m.version + ' installiert.' }; }
            case 'plug_toggle': {
                const id = str(input.id), s = this.state();
                if (!s[id]) throw new UserError('Plugin nicht gefunden.');
                s[id].enabled = input.on === '1'; this.saveState(s);
                if (s[id].enabled) { if (this.run[id]) this.run[id].restarts = []; await this.startOne(id); } else await this.stopOne(id);
                return { items: this.list() };
            }
            // 8.0.2: einzelnes Recht an/aus (nur angefragte Rechte; Neustart, damit auch der Plugin-Prozess es sieht)
            case 'plug_perm': {
                const id = str(input.id), perm = str(input.perm), s = this.state(), m = this.manifest(id);
                if (!s[id] || !m) throw new UserError('Plugin nicht gefunden.');
                if (!(m.permissions || []).includes(perm)) throw new UserError('Dieses Recht hat das Plugin nicht angefragt.');
                const set = new Set(s[id].perms || []);
                if (input.on === '1') set.add(perm); else set.delete(perm);
                s[id].perms = (m.permissions || []).filter(p => set.has(p));
                if (perm === 'adult' && input.on === '1') { delete s[id].adultRevoked; if (this.run[id]) this.run[id].toyHold = false; }   // 9.4: neu erlaubt nach Panik/Stopp
                if (perm === 'adult' && input.on !== '1' && this.run[id]) clearTimeout(this.run[id].toyT);
                this.saveState(s);
                if (this.run[id] && this.run[id].child) { await this.stopOne(id); this.run[id].restarts = []; if (s[id].enabled && this.app.db.setting('plugins_paused', '') !== '1') await this.startOne(id).catch(() => {}); }
                return { items: this.list(), paused: this.app.db.setting('plugins_paused', '') === '1', msg: (PERMS[perm] || ['', perm])[1] + (input.on === '1' ? ' erlaubt.' : ' entzogen.') };
            }
            case 'plug_pause_all': {
                const on = input.on === '1';
                this.app.db.setSetting('plugins_paused', on ? '1' : '');
                if (on) await Promise.all(Object.keys(this.run).map(k => this.stopOne(k))); else for (const [id, st] of Object.entries(this.state())) if (st.enabled && !st.dev) await this.startOne(id).catch(() => {});
                return { items: this.list(), paused: on, msg: on ? '\uE035 Alle Plugins pausiert.' : '▶ Plugins laufen wieder.' };
            }
            case 'plug_restart': { const id = str(input.id); await this.stopOne(id); if (this.run[id]) this.run[id].restarts = []; await this.startOne(id); return { items: this.list() }; }
            case 'plug_remove': await this.remove(str(input.id)); return { items: this.list(), msg: 'Plugin entfernt.' };
            // 9.4 Plugins 2.0: Einstellungs-Seite (Schema) und Panel-Brücke
            case 'plug_settings': {
                const id = str(input.id), m = this.manifest(id);
                if (!m || !this.state()[id]) throw new UserError('Plugin nicht gefunden.');
                return { schema: m.settings || [], values: this.settingsOf(id) };
            }
            case 'plug_settings_save': {
                let v = {}; try { v = JSON.parse(str(input.values) || '{}'); } catch (e) { throw new UserError('Ungültige Eingabe.'); }
                const r = this.saveSettings(str(input.id), v);
                return Object.assign(r, r.ok ? { msg: 'Einstellungen gespeichert.' } : {});
            }
            case 'plug_settings_reset': {
                const id = str(input.id), m = this.manifest(id);
                if (!m || !this.state()[id]) throw new UserError('Plugin nicht gefunden.');
                return Object.assign(this.saveSettings(id, PS.defaults(m.settings || [])), { msg: 'Standardwerte wiederhergestellt.' });
            }
            case 'plug_panel_in': {   // Panel → eigenes Plugin (Ereignis „panel“)
                const id = str(input.id), m = this.manifest(id), st = this.state()[id];
                if (!m || !st || !m.panel) throw new UserError('Plugin nicht gefunden.');
                const r = this.run[id] = this.run[id] || { logs: [], restarts: [] };
                if (!this.window(r, 'panelIn', LIMITS.panelPerSec)) throw new UserError('Zu viele Panel-Nachrichten.');
                if (str(input.data).length > LIMITS.panelBytes) throw new UserError('Panel-Nachricht zu groß (höchstens 32 KB).');
                let data = null; try { data = JSON.parse(str(input.data) || 'null'); } catch (e) { throw new UserError('Panel-Nachricht muss JSON sein.'); }
                this.emit(id, 'panel', data);
                return { ok: true };
            }
            case 'plug_panel_out': {  // eigenes Plugin → Panel (abholen)
                const id = str(input.id), r = this.run[id];
                if (!this.state()[id]) throw new UserError('Plugin nicht gefunden.');
                const out = (r && r.panelOut) || []; if (r) r.panelOut = [];
                return { items: out, running: !!(r && r.child && r.ready) };
            }
            case 'plug_log': { const r = this.run[str(input.id)] || {}; return { logs: (r.logs || []).slice(-LOG_KEEP) }; }
            case 'plug_ui': {   // Klick / Eingabe in der Plugin-Oberfläche
                const id = str(input.id);
                if (!this.state()[id]) throw new UserError('Plugin nicht gefunden.');
                let values = {};
                try { values = JSON.parse(str(input.values) || '{}'); } catch (e) { values = {}; }
                const v = {}; for (const [k, x] of Object.entries(values).slice(0, 100)) v[cut(str(k), 40)] = typeof x === 'boolean' ? x : cut(str(x), 2000);
                this.emit(id, 'ui', { type: str(input.type) === 'change' ? 'change' : 'click', id: cut(str(input.el), 40), value: typeof values[str(input.el)] === 'boolean' ? values[str(input.el)] : v[str(input.el)], values: v });
                await new Promise(res => setTimeout(res, 250));   // dem Plugin kurz Zeit für ui.set geben
                return { items: this.list() };
            }
            default: throw new UserError('Unbekannte Plugin-Aktion.');
        }
    }
}

module.exports = { FOREIGN, APP, Plugins, checkManifest, cleanUi, cleanPanel, PERMS, V2_ONLY, LIMITS, vrcAllowed };
