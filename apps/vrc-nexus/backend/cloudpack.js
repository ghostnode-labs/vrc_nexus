'use strict';
/*
 * 9.9 Inhalt der verschlüsselten Cloud-Sicherung (backend/cloudbackup.js) – mit Plugin-Daten.
 *
 * Verschlüsselung bleibt genau wie bisher (NXB1-Umschlag: scrypt N=16384/r=8/p=1, gzip, AES-256-GCM in CloudBackup.seal/open).
 * Neu ist nur, was IM verschlüsselten Umschlag steckt:
 *   - ohne Plugin-Daten: wie immer die SQLite-Datei selbst (beginnt mit „SQLite format 3“) – ältere Apps lesen das unverändert
 *   - mit Plugin-Daten:  Container „NXC1“
 *       0  4  Magic "NXC1"
 *       4  4  Länge der Datenbank (uint32, big endian)
 *       8  4  Länge des Plugin-ZIPs (uint32, big endian)
 *      12  …  SQLite-Datenbank, direkt danach das Plugin-ZIP – keine weiteren Bytes
 *     Ältere Apps prüfen nach dem Entschlüsseln auf „SQLite format 3“ und lehnen den Container deshalb sauber ab
 *     („Die Sicherung enthält keine gültige Datenbank.“) – sie überschreiben nichts.
 * Plugins mit dem Recht „adult“ (🔞, im Manifest angefragt oder erteilt/entzogen) werden NIE mitgesichert und nie eingespielt –
 * unabhängig von „streng lokal“ (9.9 Prüfung: sicherste Variante). Dateinamen werden ohne Groß/Klein verglichen (Windows).
 * Das Plugin-ZIP hat dasselbe Format wie die Plugin-Sicherungsdatei „.nxpbak“ (backup.json { kind: "nexus-plugin-backup", format: 1 }
 * + data/<plugin-id>/…), damit beide Wege dieselben Daten beschreiben. Nie enthalten: secrets.enc (an diesen Rechner gebunden),
 * die Rechte der Plugins, Links, Temp-Dateien, alles außerhalb der Datenordner.
 *
 * Einspielen (beim nächsten Start, zusammen mit der Datenbank – backend/db.js gibt die vorgemerkte Datei nur nach erfolgreichem
 * DB-Restore frei): nur für Plugins, die installiert sind (Code-Ordner mit Manifest UND im Plugin-Stand der Datenbank), nur in deren
 * eigenen Datenordner, jeder Pfad geprüft (readZip: kein „..“, keine absoluten Pfade, keine Links, Größen + CRC; hier zusätzlich
 * Zielpfad muss im Datenordner bleiben, Datenordner darf kein Link sein). Vorher wird der alte Datenordner als Ersatzkopie
 * weggelegt (plugins/spare/<id>-<zeit>-cloud, die letzten 3 je Plugin) – wie die DB-Datei „.vor-wiederherstellung“.
 * secrets.enc des Rechners bleibt erhalten. Eigene Umsetzung für GhostNode Labs.
 */
const fs = require('fs');
const path = require('path');
const { readZip, writeZip, cleanName } = require('./nxp');
const { UserError } = require('./util');

const MAGIC_C = Buffer.from('NXC1');
const SQLITE = 'SQLite format 3';
const KIND = 'nexus-plugin-backup';
const PID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const NEVER = new Set(['secrets.enc']);
/** Grenzen für die Plugin-Daten in der Cloud-Sicherung (Server nimmt höchstens NC_BACKUP_MAX_MB an – die DB braucht den meisten Platz) */
const LIMITS = { files: 2000, file: 4 * 1048576, total: 48 * 1048576, packed: 24 * 1048576 };
const STORE_MAX = 512 * 1024;
const SPARE_KEEP = 3;

/** Windows: Gerätenamen (CON, NUL, COM1 …) und Namen mit Punkt/Leerzeichen am Ende sind nie gewöhnliche Dateien */
const winBad = seg => /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(seg) || /[. ]$/.test(seg);
const isDb = b => Buffer.isBuffer(b) && b.length >= 16 && b.subarray(0, 15).toString('latin1') === SQLITE;

/** Klartext für den Umschlag: ohne ZIP die DB selbst (NXB1-kompatibel), sonst NXC1 */
function pack(db, zip) {
    db = Buffer.from(db);
    if (!isDb(db)) throw new UserError('Die Datenbank ist ungültig – Sicherung abgebrochen.');
    if (!zip || !zip.length) return db;
    if (zip.length > LIMITS.packed) throw new UserError('Die Plugin-Daten sind zu groß für die Cloud-Sicherung.');
    const head = Buffer.alloc(12);
    MAGIC_C.copy(head, 0);
    head.writeUInt32BE(db.length, 4);
    head.writeUInt32BE(zip.length, 8);
    return Buffer.concat([head, db, zip]);
}

/** entschlüsselter Inhalt → { db, zip|null, kind: 'NXB1'|'NXC1' } – wirft bei allem, was nicht exakt passt */
function unpack(plain) {
    if (!Buffer.isBuffer(plain)) throw new UserError('Die Sicherung enthält keine gültige Datenbank.');
    if (isDb(plain)) return { db: plain, zip: null, kind: 'NXB1' };
    if (plain.length < 12 + 16 || !plain.subarray(0, 4).equals(MAGIC_C)) throw new UserError('Die Sicherung enthält keine gültige Datenbank.');
    const dl = plain.readUInt32BE(4), zl = plain.readUInt32BE(8);
    if (12 + dl + zl !== plain.length || zl > LIMITS.packed) throw new UserError('Die Sicherung ist beschädigt (Längenangaben passen nicht).');
    const db = plain.subarray(12, 12 + dl), zip = plain.subarray(12 + dl);
    if (!isDb(db)) throw new UserError('Die Sicherung enthält keine gültige Datenbank.');
    if (zl) parseZip(zip);   // Aufbau schon beim Herunterladen prüfen – Einspielen prüft beim Start noch einmal
    return { db: Buffer.from(db), zip: zl ? Buffer.from(zip) : null, kind: 'NXC1' };
}

/** Plugin-ZIP lesen und streng prüfen → { head, groups: { id: { rel: Buffer } } } */
function parseZip(buf) {
    let files;
    try { files = readZip(buf, { limits: LIMITS }); }
    catch (e) { throw new UserError('Plugin-Daten in der Sicherung sind ungültig: ' + (e instanceof UserError ? e.message : 'beschädigt')); }
    let head = null;
    try { head = JSON.parse((files['backup.json'] || Buffer.alloc(0)).toString('utf8')); } catch (e) { head = null; }
    if (!head || head.kind !== KIND || head.format !== 1) throw new UserError('Plugin-Daten in der Sicherung haben ein unbekanntes Format.');
    const groups = {}, seen = {};
    for (const name of Object.keys(files)) {
        if (name === 'backup.json') continue;
        const m = /^data\/([^/]+)\/(.+)$/.exec(name);
        if (!m || !PID.test(m[1]) || !cleanName(m[2]) || m[2].split('/').some(winBad)) throw new UserError('Unerlaubter Pfad in den Plugin-Daten: ' + name.slice(0, 80));
        if (NEVER.has(m[2].toLowerCase())) throw new UserError('Die Sicherung enthält Zugangsdaten eines Plugins – wird nicht eingespielt.');
        const g = (groups[m[1]] = groups[m[1]] || {}), low = (seen[m[1]] = seen[m[1]] || new Set());
        if (low.has(m[2].toLowerCase())) throw new UserError('Doppelter Pfad in den Plugin-Daten (Groß/Klein): ' + name.slice(0, 80));
        low.add(m[2].toLowerCase());
        g[m[2]] = files[name];
    }
    return { head, groups };
}

/** Dateien eines Datenordners (relativ, „/“) – Links, secrets.enc und Temp-Dateien bleiben draußen */
function listData(dir) {
    const out = [];
    const step = (abs, rel) => {
        let list; try { list = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
        list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const d of list) {
            const r = rel ? rel + '/' + d.name : d.name;
            if (d.isSymbolicLink()) continue;
            if (d.isDirectory()) { step(path.join(abs, d.name), r); continue; }
            if (!d.isFile() || NEVER.has(r.toLowerCase()) || r.endsWith('.tmp') || !cleanName(r) || r.split('/').some(winBad)) continue;   // nur, was das Einspielen auch annimmt
            out.push(r);
        }
    };
    step(dir, '');
    return out;
}

/** 🔞-Plugin? (Recht „adult“ im Manifest angefragt, erteilt oder nach Panik entzogen) */
function isAdult(pl, id) {
    const m = pl.manifest(id) || {}, st = (pl.state() || {})[id] || {};
    return (Array.isArray(m.permissions) && m.permissions.includes('adult')) || (Array.isArray(st.perms) && st.perms.includes('adult')) || !!st.adultRevoked;
}
/** installiert = Code-Ordner mit Manifest UND im Plugin-Stand der (aktuellen) Datenbank */
function installedIds(pl) {
    const st = pl.state() || {};
    return Object.keys(st).filter(id => PID.test(id) && pl.manifest(id)).sort();
}

/** Plugin-Daten aller installierten Plugins als ZIP (oder null, wenn es keine gibt) → { zip, plugins, skipped } */
function collect(pl) {
    if (!pl) return { zip: null, plugins: [], skipped: [] };
    const files = {}, plugins = [], skipped = [];
    let total = 0, count = 0;
    for (const id of installedIds(pl)) {
        if (isAdult(pl, id)) { skipped.push(id + ' (18+)'); continue; }   // nie 18+-Daten in der Cloud-Sicherung
        const dir = pl.dataDir(id);
        try { if (fs.lstatSync(dir).isSymbolicLink()) { skipped.push(id); continue; } } catch (e) { continue; }
        let n = 0;
        for (const rel of listData(dir)) {
            let st; try { st = fs.lstatSync(path.join(dir, ...rel.split('/'))); } catch (e) { continue; }
            if (!st.isFile() || st.size > LIMITS.file) { skipped.push(id + '/' + rel); continue; }
            if (total + st.size > LIMITS.total || count + 2 > LIMITS.files) { skipped.push(id + '/' + rel); continue; }
            files['data/' + id + '/' + rel] = fs.readFileSync(path.join(dir, ...rel.split('/')));
            total += st.size; count++; n++;
        }
        if (n) plugins.push({ id, version: String((pl.manifest(id) || {}).version || ''), files: n });
    }
    if (!plugins.length) return { zip: null, plugins, skipped };
    const head = { kind: KIND, format: 1, created: new Date().toISOString(), app: 'vrc', source: 'cloud', version: typeof pl.version === 'function' ? pl.version() : '', plugins };
    const zip = writeZip(Object.assign({ 'backup.json': JSON.stringify(head) }, files));
    if (zip.length > LIMITS.packed) throw new UserError('Die Plugin-Daten sind zu groß für die Cloud-Sicherung (höchstens ' + Math.round(LIMITS.packed / 1048576) + ' MB gepackt).');
    return { zip, plugins, skipped };
}

/** Inhalt eines Plugins prüfen → Fehlertext oder '' */
function checkPlugin(fl) {
    const get = n => { const k = Object.keys(fl).find(x => x.toLowerCase() === n); return k === undefined ? null : fl[k]; };   // Windows: STORAGE.JSON = storage.json
    const store = get('storage.json'), sets = get('settings.json');
    if (store) {
        if (store.length > STORE_MAX) return 'storage.json ist zu groß';
        let j; try { j = JSON.parse(store.toString('utf8')); } catch (e) { return 'storage.json ist kein JSON'; }
        if (!j || typeof j !== 'object' || Array.isArray(j)) return 'storage.json ist kein JSON-Objekt';
    }
    if (sets) {
        let j; try { j = JSON.parse(sets.toString('utf8')); } catch (e) { return 'settings.json ist kein JSON'; }
        if (!j || typeof j !== 'object' || Array.isArray(j)) return 'settings.json ist kein JSON-Objekt';
    }
    return '';
}

/** Ersatzkopien eines Plugins: nur die letzten SPARE_KEEP behalten */
function pruneSpare(spare, id) {
    const rx = new RegExp('^' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-\\d{13}-cloud$');   // nur genau dieses Plugin („foo“ ≠ „foo-bar“)
    let names; try { names = fs.readdirSync(spare).filter(n => rx.test(n)).sort(); } catch (e) { return; }
    for (const n of names.slice(0, Math.max(0, names.length - SPARE_KEEP))) { try { fs.rmSync(path.join(spare, n), { recursive: true, force: true }); } catch (e) { /* bleibt liegen */ } }
}

/**
 * Plugin-Daten einspielen (beim Start, bevor Plugins laufen). pl: Plugins-Objekt (base, dataDir, manifest, state).
 * → { applied: [id], skipped: [{ id, why }], spare: [pfad] }
 */
function apply(pl, zip, stamp = Date.now()) {
    const { groups } = parseZip(zip);
    const inst = new Set(installedIds(pl));
    const base = path.resolve(pl.base), dataRoot = path.resolve(base, 'data'), spare = path.join(base, 'spare');
    const out = { applied: [], skipped: [], spare: [] };
    try { if (fs.lstatSync(dataRoot).isSymbolicLink()) throw new UserError('Plugin-Datenordner ist ein Link – nichts eingespielt.'); } catch (e) { if (e instanceof UserError) throw e; }
    for (const id of Object.keys(groups).sort()) {
        const fl = groups[id];
        if (!inst.has(id)) { out.skipped.push({ id, why: 'nicht installiert' }); continue; }
        if (isAdult(pl, id)) { out.skipped.push({ id, why: '18+-Plugin – nie aus der Cloud-Sicherung' }); continue; }
        const bad = checkPlugin(fl);
        if (bad) { out.skipped.push({ id, why: bad }); continue; }
        const dir = path.resolve(pl.dataDir(id));
        if (path.dirname(dir) !== dataRoot) { out.skipped.push({ id, why: 'Datenordner unerwartet' }); continue; }
        let st = null; try { st = fs.lstatSync(dir); } catch (e) { st = null; }
        if (st && !st.isDirectory()) { out.skipped.push({ id, why: 'Datenordner ist ein Link' }); continue; }
        // neuen Inhalt zuerst daneben aufbauen; erst wenn alles geschrieben ist, tauschen
        const tmp = path.join(dataRoot, '.' + id + '-cloud-' + stamp);
        let keep = null;
        try {
            fs.rmSync(tmp, { recursive: true, force: true });
            fs.mkdirSync(tmp, { recursive: true });
            for (const rel of Object.keys(fl)) {
                const target = path.resolve(tmp, ...rel.split('/'));
                if (!target.startsWith(tmp + path.sep)) throw new UserError('Pfad verlässt den Datenordner: ' + rel.slice(0, 80));
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, fl[rel], { flag: 'wx' });
            }
            if (st) {   // Zugangsdaten dieses Rechners behalten, alten Ordner als Ersatzkopie weglegen
                try { fs.copyFileSync(path.join(dir, 'secrets.enc'), path.join(tmp, 'secrets.enc')); } catch (e) { /* keine vorhanden */ }
                fs.mkdirSync(spare, { recursive: true });
                keep = path.join(spare, id + '-' + stamp + '-cloud');
                fs.renameSync(dir, keep);
                pruneSpare(spare, id);
            }
            fs.renameSync(tmp, dir);
            if (keep) out.spare.push(keep);
            out.applied.push(id);
        } catch (e) {
            try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (x) { /* egal */ }
            if (keep && !fs.existsSync(dir)) { try { fs.renameSync(keep, dir); } catch (x) { out.spare.push(keep); /* Ersatzkopie bleibt in spare/ */ } }
            out.skipped.push({ id, why: e instanceof UserError ? e.message : 'Schreiben fehlgeschlagen' });
        }
    }
    return out;
}

/** vorgemerkte Plugin-Daten (von db.js nach erfolgreichem DB-Restore freigegeben) einspielen und Datei löschen */
function applyStaged(pl, file) {
    if (!file || !fs.existsSync(file)) return null;
    let res;
    try { res = apply(pl, fs.readFileSync(file)); }
    catch (e) { res = { applied: [], skipped: [{ id: '*', why: e.message }], spare: [] }; }
    try { fs.unlinkSync(file); } catch (e) { /* egal */ }
    return res;
}

module.exports = { pack, unpack, parseZip, collect, apply, applyStaged, LIMITS, MAGIC_C };
