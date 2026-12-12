'use strict';
/*
 * 9.9 Sicherung der Plugin-Daten (Einstellungen + eigener Datenordner) als Datei „.nxpbak“.
 * Eigenes Format: ein gewöhnliches ZIP (backend/nxp.js) mit
 *   backup.json            { kind: "nexus-plugin-backup", format: 1, created, app, plugins: [{ id, version, files }] }
 *   data/<plugin-id>/…     Dateien aus dem Datenordner des Plugins (settings.json, storage.json, eigene Dateien)
 * NIE enthalten: secrets.enc (mit dem Schlüssel dieses Rechners verschlüsselt, gehört nicht in eine Datei), die Rechte des
 * Plugins und alles, was nicht im eigenen Datenordner liegt. Die Datei ist NICHT verschlüsselt – deshalb keine Zugangsdaten darin.
 *
 * Wiederherstellen ist streng: nur für bereits installierte Plugins, nur in deren eigenen Datenordner, jeder Pfad wird geprüft
 * (readZip: kein „..“, keine absoluten Pfade, keine Links, Größen- und CRC-Prüfung), settings.json läuft erneut durch das
 * Schema des Plugins, storage.json muss ein JSON-Objekt unter dem Speicherlimit sein. Rechte werden NIE aus der Datei
 * übernommen. Vor dem Überschreiben bleibt eine Kopie des alten Datenordners (base/spare/<id>-<zeit>, die letzten 2).
 * Eigene Umsetzung für GhostNode Labs (kein fremder Code).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readZip, writeZip, cleanName } = require('./nxp');
const { str, UserError } = require('./util');
const PS = require('./pluginsettings');

const KIND = 'nexus-plugin-backup';
const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const SKIP = new Set(['secrets.enc']);                                   // nie sichern / nie einspielen
const B_LIMITS = { files: 1000, total: 32 * 1048576, file: 3 * 1048576, packed: 16 * 1048576 };
const STORE_MAX = 512 * 1024;
const KEEP_SPARE = 2;

/** alle Dateien eines Datenordners (relativ, mit „/“), ohne Links, ohne secrets.enc und Temp-Dateien */
function walk(dir, rel = '', out = [], skipped = []) {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { files: out, skipped }; }
    for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) {
        const r = rel ? rel + '/' + e.name : e.name;
        if (e.isSymbolicLink()) { skipped.push(r); continue; }
        if (e.isDirectory()) { walk(path.join(dir, e.name), r, out, skipped); continue; }
        if (!e.isFile()) continue;
        if (SKIP.has(r) || /\.tmp$/.test(r) || !cleanName(r)) { if (!SKIP.has(r) && !/\.tmp$/.test(r)) skipped.push(r); continue; }
        out.push(r);
    }
    return { files: out, skipped };
}

class PluginBackup {
    constructor(pl) { this.pl = pl; this.pending = {}; }
    get spareDir() { return path.join(this.pl.base, 'spare'); }

    /** ids: Liste oder leer = alle installierten Plugins → { file, data (Buffer), plugins, skipped } */
    exportFile(ids) {
        const state = this.pl.state(), all = Object.keys(state).filter(id => this.pl.manifest(id));
        const want = ids && ids.length ? ids.map(str) : all;
        for (const id of want) if (!ID.test(id) || !all.includes(id)) throw new UserError('Unbekanntes Plugin: ' + id.slice(0, 40));
        if (!want.length) throw new UserError('Es sind keine Plugins installiert.');
        const files = {}, plugins = [], skipped = [];
        let total = 0;
        for (const id of want) {
            const dir = this.pl.dataDir(id), w = walk(dir);
            let n = 0;
            for (const rel of w.files) {
                const f = path.join(dir, ...rel.split('/'));
                let st; try { st = fs.statSync(f); } catch (e) { continue; }
                if (st.size > B_LIMITS.file) { skipped.push(id + '/' + rel); continue; }
                total += st.size;
                if (total > B_LIMITS.total || Object.keys(files).length >= B_LIMITS.files - 1) throw new UserError('Die Plugin-Daten sind zu groß für eine Sicherungsdatei – bitte einzelne Plugins sichern.');
                files['data/' + id + '/' + rel] = fs.readFileSync(f); n++;
            }
            skipped.push(...w.skipped.map(s => id + '/' + s));
            plugins.push({ id, version: (this.pl.manifest(id) || {}).version || '', files: n });
        }
        const head = { kind: KIND, format: 1, created: new Date().toISOString(), app: 'vrc', version: this.pl.version(), plugins };
        const data = writeZip(Object.assign({ 'backup.json': JSON.stringify(head) }, files));
        if (data.length > B_LIMITS.packed) throw new UserError('Die Sicherungsdatei wäre zu groß – bitte einzelne Plugins sichern.');
        const day = new Date().toISOString().slice(0, 10);
        return { file: 'nexus-plugins-' + (want.length === 1 ? want[0] : 'alle') + '-' + day + '.nxpbak', data, plugins, skipped };
    }

    /** Datei prüfen und Vorschau liefern (schreibt nichts) */
    inspect(buf) {
        let zip;
        try { zip = readZip(buf, { limits: B_LIMITS }); } catch (e) { throw new UserError(e instanceof UserError ? e.message.replace('Plugin-Paket', 'Sicherungsdatei') : 'Das ist keine gültige Plugin-Sicherung.'); }
        let head; try { head = JSON.parse((zip['backup.json'] || Buffer.alloc(0)).toString('utf8')); } catch (e) { head = null; }
        if (!head || head.kind !== KIND || head.format !== 1 || !Array.isArray(head.plugins)) throw new UserError('Das ist keine Plugin-Sicherung von VRC Nexus (oder sie ist von einer neueren Version).');
        const groups = {};
        for (const name of Object.keys(zip)) {
            if (name === 'backup.json') continue;
            const m = /^data\/([a-z0-9][a-z0-9-]{1,39})\/(.+)$/.exec(name);
            if (!m) throw new UserError('Unerwarteter Eintrag in der Sicherung: ' + name.slice(0, 80));
            (groups[m[1]] = groups[m[1]] || {})[m[2]] = zip[name];
        }
        const plugins = Object.keys(groups).sort().map(id => {
            const fl = groups[id], m = this.pl.manifest(id), inst = !!(m && this.pl.state()[id]);
            const names = Object.keys(fl), size = names.reduce((a, k) => a + fl[k].length, 0);
            const entry = { id, name: inst ? m.name : id, installed: inst, version: str((head.plugins.find(p => p && p.id === id) || {}).version), now: inst ? m.version : '',
                files: names.length, size, settings: names.includes('settings.json'), storage: names.includes('storage.json'), ok: inst, why: inst ? '' : 'Plugin ist nicht installiert – wird übersprungen.' };
            if (inst) {
                const bad = this.check(m, fl);
                if (bad) { entry.ok = false; entry.why = bad; }
            }
            return entry;
        });
        if (!plugins.length) throw new UserError('Die Sicherung enthält keine Plugin-Daten.');
        for (const k of Object.keys(this.pending)) if (Date.now() - this.pending[k].at > 600000) delete this.pending[k];
        const token = crypto.randomBytes(12).toString('hex');
        this.pending[token] = { groups, at: Date.now() };
        return { token, created: str(head.created).slice(0, 40), plugins };
    }

    /** Inhalt eines Plugins prüfen → Fehlertext oder '' */
    check(manifest, fl) {
        for (const name of Object.keys(fl)) if (SKIP.has(name)) return 'Enthält Zugangsdaten (secrets.enc) – wird nicht eingespielt.';
        if (fl['storage.json']) {
            if (fl['storage.json'].length > STORE_MAX) return 'storage.json ist größer als das Speicherlimit (512 KB).';
            let j; try { j = JSON.parse(fl['storage.json'].toString('utf8')); } catch (e) { return 'storage.json ist kein gültiges JSON.'; }
            if (!j || typeof j !== 'object' || Array.isArray(j)) return 'storage.json muss ein JSON-Objekt sein.';
        }
        if (fl['settings.json']) {
            let j; try { j = JSON.parse(fl['settings.json'].toString('utf8')); } catch (e) { return 'settings.json ist kein gültiges JSON.'; }
            if (!j || typeof j !== 'object' || Array.isArray(j)) return 'settings.json muss ein JSON-Objekt sein.';
            if (!(manifest.settings || []).length) return 'Das Plugin hat keine Einstellungs-Seite – settings.json passt nicht.';
        }
        return '';
    }

    /** einspielen: nur die angehakten, installierten, geprüften Plugins; alte Daten bleiben als Kopie */
    async apply(token, ids) {
        const p = this.pending[str(token)];
        if (!p) throw new UserError('Die Prüfung ist abgelaufen – bitte die Datei noch einmal auswählen.');
        delete this.pending[str(token)];
        const pick = new Set((Array.isArray(ids) ? ids : str(ids).split(',')).map(x => str(x).trim()).filter(Boolean));
        const done = [], skipped = [];
        for (const id of Object.keys(p.groups).sort()) {
            if (!pick.has(id)) continue;
            const m = this.pl.manifest(id), fl = p.groups[id];
            if (!ID.test(id) || !m || !this.pl.state()[id]) { skipped.push(id); continue; }
            const bad = this.check(m, fl);
            if (bad) { skipped.push(id); continue; }
            await this.restoreOne(id, m, fl);
            done.push(id);
        }
        if (!done.length) throw new UserError('Nichts eingespielt – kein gültiges Plugin ausgewählt.');
        return { done, skipped };
    }

    async restoreOne(id, m, fl) {
        const pl = this.pl, data = pl.dataDir(id), stamp = Date.now();
        const r = pl.run[id], wasRunning = !!(r && r.child);
        await pl.stopOne(id);
        const tmp = data + '.import-' + stamp;
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.mkdirSync(tmp, { recursive: true });
        try {
            for (const [rel, buf] of Object.entries(fl)) {
                const f = path.join(tmp, ...rel.split('/'));
                if (!f.startsWith(tmp + path.sep)) throw new UserError('Unerlaubter Pfad.');
                fs.mkdirSync(path.dirname(f), { recursive: true });
                let out = buf;
                if (rel === 'settings.json') {   // erneut durch das Schema – nie ungeprüfte Werte ans Plugin
                    let raw = {}; try { raw = JSON.parse(buf.toString('utf8')); } catch (e) { raw = {}; }
                    out = Buffer.from(JSON.stringify(PS.sanitize(m.settings || [], raw)));
                }
                fs.writeFileSync(f, out);
            }
            // die eigenen Zugangsdaten dieses Rechners bleiben, wie sie sind
            try { fs.copyFileSync(path.join(data, 'secrets.enc'), path.join(tmp, 'secrets.enc')); } catch (e) { /* keine vorhanden */ }
            // Kopie des alten Standes, dann tauschen
            if (fs.existsSync(data)) {
                fs.mkdirSync(this.spareDir, { recursive: true });
                fs.cpSync(data, path.join(this.spareDir, id + '-' + stamp), { recursive: true, verbatimSymlinks: true });
                this.prune(id);
                fs.rmSync(data, { recursive: true, force: true });
            }
            fs.renameSync(tmp, data);
        } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
        if (r) { delete r.store; delete r.sec; r.restarts = []; }   // Zwischenspeicher des Plugins verwerfen
        if (wasRunning && (pl.state()[id] || {}).enabled && pl.app.db.setting('plugins_paused', '') !== '1') await pl.startOne(id).catch(() => {});
    }
    prune(id) {
        try {
            const old = fs.readdirSync(this.spareDir).filter(n => n.startsWith(id + '-') && /^\d+$/.test(n.slice(id.length + 1))).sort();
            for (const n of old.slice(0, Math.max(0, old.length - KEEP_SPARE))) fs.rmSync(path.join(this.spareDir, n), { recursive: true, force: true });
        } catch (e) { /* egal */ }
    }
}

module.exports = { PluginBackup, KIND, B_LIMITS };
