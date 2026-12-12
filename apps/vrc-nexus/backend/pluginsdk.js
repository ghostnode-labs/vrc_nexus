'use strict';
/*
 * 9.9 Plugin-SDK: gemeinsame Hilfen für den Pack-Befehl (scripts/plugin-pack.js) und den Test-Modus der App.
 *  - readDir(): Plugin-Ordner → Dateien (ohne versteckte Einträge, ohne node_modules, ohne Links; gleiche Grenzen wie ein .nxp)
 *  - pack(): Ordner → geprüftes Manifest + ZIP; dieselbe Prüfung wie bei einer installierten Datei (checkManifest, readZip)
 *  - scaffold(): neues Plugin aus einer Vorlage (plugins/templates/*) anlegen
 * Eigene Umsetzung für GhostNode Labs (kein fremder Code).
 */
const fs = require('fs');
const path = require('path');
const { writeZip, readZip, LIMITS } = require('./nxp');
const { UserError } = require('./util');

const TEMPLATES = { 'hello-world': 'Hallo Welt (ohne Rechte)', chatbox: 'Chatbox senden', osc: 'OSC lesen und setzen', panel: 'Einstellungs-Seite und eigenes Panel (Plugins 2.0)' };
const SKIP_DIRS = new Set(['node_modules', '__MACOSX']);
const templatesDir = () => path.join(__dirname, '..', 'plugins', 'templates');

function readDir(dir) {
    dir = path.resolve(String(dir || ''));
    let st; try { st = fs.statSync(dir); } catch (e) { throw new UserError('Ordner nicht gefunden: ' + dir.slice(0, 120)); }
    if (!st.isDirectory()) throw new UserError('Das ist kein Ordner: ' + dir.slice(0, 120));
    const files = {};
    let n = 0;
    (function walk(d, rel) {
        for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (e.name.startsWith('.') || SKIP_DIRS.has(e.name) || (!rel && /\.nxp$/i.test(e.name))) continue;
            const r = rel ? rel + '/' + e.name : e.name;
            if (e.isSymbolicLink()) throw new UserError('Verknüpfungen (Links) sind im Plugin nicht erlaubt: ' + r);
            if (e.isDirectory()) { walk(path.join(d, e.name), r); continue; }
            if (!e.isFile()) continue;
            if (++n > LIMITS.files) throw new UserError('Zu viele Dateien im Plugin (höchstens ' + LIMITS.files + ').');
            const f = path.join(d, e.name);
            if (fs.statSync(f).size > LIMITS.file) throw new UserError('Datei zu groß im Plugin: ' + r);
            files[r] = fs.readFileSync(f);
        }
    })(dir, '');
    if (!files['plugin.json']) throw new UserError('plugin.json fehlt im Ordner.');
    return files;
}

/** Ordner prüfen und packen → { files, manifest, zip } (wirft UserError mit verständlichem Text) */
function pack(dir, appVersion) {
    const { checkManifest } = require('./plugins');
    const files = readDir(dir);
    const manifest = checkManifest(files, appVersion || require('./vrchat').VERSION);
    const zip = writeZip(files);
    readZip(zip);   // Selbstprüfung: Grenzen, Pfade, Prüfsummen – wie bei jeder .nxp-Datei
    return { files, manifest, zip };
}

/** neues Plugin aus Vorlage: { dir, files } – schreibt nur in einen neuen oder leeren Ordner */
function scaffold(template, dest, id) {
    if (!TEMPLATES[template]) throw new UserError('Unbekannte Vorlage „' + String(template).slice(0, 30) + '“ (erlaubt: ' + Object.keys(TEMPLATES).join(', ') + ').');
    const src = path.join(templatesDir(), template), out = path.resolve(String(dest || ''));
    if (!dest) throw new UserError('Zielordner fehlt.');
    if (fs.existsSync(out) && fs.readdirSync(out).length) throw new UserError('Der Zielordner ist nicht leer: ' + out.slice(0, 120));
    const files = readDir(src);
    if (id !== undefined && !/^[a-z0-9][a-z0-9-]{1,39}$/.test(String(id))) throw new UserError('Ungültige Plugin-ID (nur a–z, 0–9 und „-“, 2–40 Zeichen).');
    fs.mkdirSync(out, { recursive: true });
    for (const [name, buf] of Object.entries(files)) {
        const f = path.join(out, ...name.split('/'));
        fs.mkdirSync(path.dirname(f), { recursive: true });
        let data = buf;
        if (name === 'plugin.json' && id) { const j = JSON.parse(buf.toString('utf8')); j.id = id; data = Buffer.from(JSON.stringify(j, null, 2) + '\n'); }
        fs.writeFileSync(f, data);
    }
    return { dir: out, files: Object.keys(files) };
}

module.exports = { TEMPLATES, readDir, pack, scaffold, templatesDir };
