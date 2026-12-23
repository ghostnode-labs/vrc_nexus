'use strict';
/*
 * 8.0.2: 🔄 Verschlüsselter Einstellungs-Abgleich zwischen deinen Geräten (PC, Laptop, Handy).
 * 9.2 (Abgleich 2.0):
 *   • Eigenes Abgleich-Passwort (optional; ohne gilt wie bisher das Sicherungs-Passwort der Cloud-Sicherung).
 *     Schlüssel per scrypt (N = 2^17, r = 8, p = 1 → 128 MiB, 32 Byte), AES-256-GCM, Kopf (Format, KDF-Werte, Salz) als AAD
 *     mit-authentifiziert. Nur dieser verschlüsselte Block verlässt das Gerät – der Server (client.php sync_get/sync_put
 *     bzw. die Heimnetz-Zentrale) sieht nur Zufallsdaten. Ohne gzip: Einstellungen sind klein, und die Handy-App hat kein zlib.
 *   • Versioniert je Einstellung: jeder Eintrag trägt Zeitpunkt + Gerät; es gewinnt die jüngere Änderung (last-writer-wins
 *     je Einstellung), gelöschte Einträge bleiben als „Grabstein“ (90 Tage), damit sie nicht von alten Geräten zurückkommen.
 *     Gleichstand → der Stand auf dem Server (zuerst oben). Erster Abgleich eines Geräts: der vorhandene Stand gewinnt.
 *   • Konflikte (hier UND dort seit dem letzten Abgleich geändert) werden gemerkt und in den Einstellungen angezeigt;
 *     „Meine behalten“ setzt den eigenen Wert wieder und gleicht ab.
 *   • Inhalt: wie „Einstellungen exportieren“ (clienttools.js – ohne Geheimnisse, Tokens, Schlüssel, Server-Adressen und
 *     Webhooks), zusätzlich ohne gerätespezifische Werte (Ordner, Ports, eigene Dateien). Dazu Komfort, Pausen-Coach und
 *     Smart-Home-Regeln. Der Energie-Modus bleibt je Gerät.
 *   • Automatisch beim Start (kurz verzögert) und alle N Minuten (5/10/30/60), wenn eingeschaltet, oder per Knopf.
 *   • Ältere Stände (Format 1, mit dem Sicherungs-Passwort) werden noch gelesen und beim nächsten Hochladen ersetzt.
 */
const os = require('os');
const crypto = require('crypto');
const { str, int, cut, UserError } = require('./util');

const EXTRA = ['comfort_cfg', 'coach_cfg', 'smarthome_cfg'];
const HUB = 'x:nsfw_hub';   // 9.4: 🔞 gemeinsame Grenzen (eigene Regeln: backend/nsfwhub.js applyRemote)   // Energie-Modus bleibt je Gerät (Laptop ≠ PC)
/** gerätespezifisch – nie abgleichen (zusätzlich zu den Ausschlüssen von exportSettings) */
const DEVICE_ONLY = /(_dir|_path|_port|_file|_device|_mic|_speaker)$|^adv\.|^int\.api_/i;
const LOCAL_VALUE = /^local:/;
const SECRETISH = /(token|secret|passw|api_?key|webhook|_url$|^url$|host|^targets$|device)/i;   // eigene Datei (Hintergrund, Schrift) liegt nur auf diesem Gerät
const EVERY_OPTS = [5, 10, 30, 60];
const TOMB_DAYS = 90;
const MAGIC = Buffer.from('NXS2');
const MAX_B64 = 700000;   // Grenze von client.php sync_put
/** scrypt-Kosten: Hochladen immer mit KDF, Öffnen nur ab MIN (Schutz gegen schwache Werte von einem manipulierten Server) */
const KDF = { logN: 17, r: 8, p: 1 };
const MIN = { logN: 17 };

const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, kk) => { o[kk] = x[kk]; return o; }, {}) : x));
const hash = v => crypto.createHash('sha256').update(stable(v === undefined ? null : v)).digest('hex').slice(0, 20);
const REG = new WeakMap();   // App → ihre Abgleich-Instanzen (Dashboard + Heimnetz)
const keyCache = new Map();   // nur im Speicher: abgeleitete Schlüssel je (Passwort, Salz, Kosten) – scrypt ist absichtlich langsam

function scrypt(pass, salt, logN, r, p) {
    const id = crypto.createHash('sha256').update(str(pass)).update(salt).update([logN, r, p].join(',')).digest('hex');
    if (keyCache.has(id)) return Promise.resolve(keyCache.get(id));
    const N = 2 ** logN, maxmem = 128 * N * r * p + 64 * 1048576;
    return new Promise((res, rej) => {
        const done = (e, k) => { if (e) return rej(e); if (keyCache.size > 8) keyCache.clear(); keyCache.set(id, Buffer.from(k)); res(Buffer.from(k)); };
        if (typeof crypto.scrypt === 'function') crypto.scrypt(str(pass), salt, 32, { N, r, p, maxmem }, done);
        else try { done(null, crypto.scryptSync(str(pass), salt, 32, { N, r, p, maxmem })); } catch (e) { rej(e); }
    });
}

class SettingSync {
    /** opts (8.0.4): key = eigener Zustand, link = () => Transport mit base()/token()/req() (Standard: Dashboard-Verbindung), name = Timer-Name */
    constructor(app, crypt, opts = {}) {
        this.app = app; this.crypt = crypt; this.timer = null; this.first = null; this.busy = false; this.applying = false;
        this.key = opts.key || 'sync_state'; this.linkFn = opts.link || (() => this.app.link); this.name = opts.name || 'settingsync';
        this.noLink = opts.noLink || 'Erst die Dashboard-Verbindung einrichten (Einstellungen → Verbindung).';
        this.kdf = Object.assign({}, KDF, opts.kdf || {}); this.min = Object.assign({}, MIN, opts.min || {});
        // echte Änderungszeit je Einstellung merken (genauer als „beim Abgleich bemerkt“)
        if (app.settings && typeof app.settings.onChange === 'function') app.settings.onChange(changed => { if (!this.applying) this.touch((changed || []).map(k => 's:' + k)); });
        if (app && typeof app === 'object') { if (!REG.has(app)) REG.set(app, new Set()); REG.get(app).add(this); }
    }
    /** Bereiche (Komfort, Coach, Smart-Home) melden ihre Änderungen hier – für die echte Änderungszeit */
    static changed(app, key) { for (const s of (REG.get(app) || [])) { try { if (!s.applying) s.touch([key]); } catch (e) { /* egal */ } } }
    link() { return this.linkFn(); }
    state() {
        const d = { on: false, every: 10, rev: 0, last: 0, err: '', applied: 0, pushed: 0, base: null, doc: null, conflicts: [] };
        try { return Object.assign(d, JSON.parse(this.app.db.setting(this.key, '{}'))); } catch (e) { return d; }
    }
    save(st) { this.app.db.setSetting(this.key, JSON.stringify(st)); return st; }
    dirty() { try { return JSON.parse(this.app.db.setting(this.key + '_dirty', '{}')) || {}; } catch (e) { return {}; } }
    touch(keys, t = Date.now()) { if (!keys.length) return; const d = this.dirty(); for (const k of keys) d[k] = t; this.app.db.setSetting(this.key + '_dirty', JSON.stringify(d)); }

    // ---------- Abgleich-Passwort ----------
    ownPass() { if (!this.crypt) return ''; try { return JSON.parse(this.crypt.decrypt(this.app.db.setting('sync_pass', '')) || '{}').p || ''; } catch (e) { return ''; } }
    passSource() { return this.ownPass() ? 'sync' : this.app.backup && this.app.backup.pass() ? 'backup' : ''; }
    pass() { return this.ownPass() || (this.app.backup ? this.app.backup.pass() : ''); }
    setPass(p) {
        p = str(p);
        if (p && p.length < 10) throw new UserError('Das Abgleich-Passwort braucht mindestens 10 Zeichen.');
        if (p && !this.crypt) throw new UserError('Passwort kann hier nicht sicher gespeichert werden.');
        this.app.db.setSetting('sync_pass', p ? this.crypt.encrypt(JSON.stringify({ p })) : '');   // nur verschlüsselt (Geräteschlüssel), nie im Klartext
        const st = this.state(); st.err = ''; this.save(st);
    }
    device() { return str(os.hostname()).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || (this.app.mobile ? 'Handy' : 'PC'); }

    /** lokaler Stand als flaches Objekt: „s:<einstellung>“ und „x:<bereich>“ (skip = hier vorhanden, aber gerätespezifisch) */
    local(skip) {
        const out = {};
        const ex = this.app.ctools ? this.app.ctools.exportSettings().settings : {};
        for (const [k, v] of Object.entries(ex)) { if (SettingSync.syncable('s:' + k, v)) out['s:' + k] = v; else if (skip) skip.add('s:' + k); }
        for (const k of EXTRA) {
            let v = null; try { v = JSON.parse(this.app.db.setting(k, 'null')); } catch (e) { v = null; }
            if (v && typeof v === 'object' && !Array.isArray(v)) out['x:' + k] = SettingSync.strip(v);
        }
        // 9.4: 18+-Einstellungen (18+-Zentrale) – nur mit Abgleich an + Einverständnis; gesperrt/privat → hier nicht anfassen; „nur lokal“ → einmal vom Server entfernen
        const h = this.app.nsfwhub;
        if (h) { const v = h.syncValue(); if (v === 'skip') { if (skip) skip.add(HUB); } else if (v) out[HUB] = v; }
        return out;
    }
    /** Bereiche (Komfort, Coach, Smart-Home-Regeln): Geheimnisse/Adressen auf oberster Ebene nie mitschicken (Schutz, falls dort je eins landet) */
    static strip(o) { const out = {}; for (const [k, v] of Object.entries(o || {})) if (!SECRETISH.test(k)) out[k] = v; return out; }
    static syncable(k, v) {
        if (k === HUB) return true;
        if (k.startsWith('x:')) return EXTRA.includes(k.slice(2));
        if (!k.startsWith('s:')) return false;
        const s = k.slice(2);
        if (DEVICE_ONLY.test(s) || require('./clienttools').IMPORT_DENY.test(s)) return false;
        return !(typeof v === 'string' && LOCAL_VALUE.test(v));
    }
    defaultOf(k) { try { const f = this.app.settings.schema().fields.find(x => x.key === k); return f ? f.def : undefined; } catch (e) { return undefined; } }
    /** gewonnene Einträge übernehmen (nur, was sich vom lokalen Stand unterscheidet) */
    apply(doc, mine, skip = new Set()) {
        const s = {};
        let n = 0;
        this.applying = true;
        try {
            for (const [k, e] of Object.entries(doc)) {
                if (skip.has(k) || !SettingSync.syncable(k, e.v)) continue;   // gerätespezifischer Wert hier → bleibt
                if (k === HUB) { if (!e.del && this.app.nsfwhub) n += this.app.nsfwhub.applyRemote(e.v, e.d) ? 1 : 0; continue; }   // 9.4: nur sicherer machen; Lockern wartet auf Bestätigung, Löschen nie
                if (e.del) {
                    if (!(k in mine)) continue;
                    if (k.startsWith('x:')) { this.app.db.setSetting(k.slice(2), ''); n++; }
                    else { const d = this.defaultOf(k.slice(2)); if (d !== undefined && hash(d) !== hash(mine[k])) { s[k.slice(2)] = d; n++; } }
                    continue;
                }
                if (k in mine && hash(e.v) === hash(mine[k])) continue;
                if (k.startsWith('s:')) { s[k.slice(2)] = e.v; n++; }
                else if (e.v && typeof e.v === 'object' && !Array.isArray(e.v)) {   // eigene geheime/gerätespezifische Felder bleiben erhalten
                    let cur = {}; try { cur = JSON.parse(this.app.db.setting(k.slice(2), '{}')) || {}; } catch (x) { cur = {}; }
                    const keepLocal = {}; for (const [kk, vv] of Object.entries(cur)) if (SECRETISH.test(kk)) keepLocal[kk] = vv;
                    this.app.db.setSetting(k.slice(2), JSON.stringify(Object.assign(SettingSync.strip(e.v), keepLocal))); n++;
                }
            }
            if (Object.keys(s).length && this.app.ctools) { try { this.app.ctools.importSettings({ settings: s }); } catch (e) { /* nichts Passendes */ } }
        } finally { this.applying = false; }
        return n;
    }

    /**
     * Zusammenführen je Einstellung (last-writer-wins). theirs/prev: { key: { v | del, t, d } }, mine: lokale Werte,
     * base: Hash je Schlüssel beim letzten Abgleich (null = erster Abgleich dieses Geräts), dirty: echte Änderungszeiten.
     * → { doc, conflicts, changed }
     */
    static merge({ theirs, prev, mine, base, skip = new Set(), dirty = {}, device = '', now = Date.now() }) {
        theirs = theirs || {}; prev = prev || {};
        const first = !base, hasRemote = Object.keys(theirs).length > 0;
        let seen = 0;
        for (const e of [...Object.values(theirs), ...Object.values(prev)]) seen = Math.max(seen, int(e.t));
        const stamp = k => (dirty[k] ? int(dirty[k]) : Math.max(now, seen + 1));
        // lokale Einträge
        const loc = {}, changed = new Set();
        for (const [k, v] of Object.entries(mine)) {
            const h = hash(v);
            if (first) { loc[k] = { v, t: hasRemote ? 0 : now, d: device }; if (!hasRemote) changed.add(k); continue; }
            if (base[k] === h && prev[k]) { loc[k] = prev[k]; continue; }   // seit dem letzten Abgleich unverändert (auch nach übernommenem Grabstein)
            loc[k] = { v, t: stamp(k), d: device }; changed.add(k);
        }
        if (!first) for (const k of Object.keys(base)) if (!(k in mine) && !skip.has(k)) { loc[k] = { del: 1, t: stamp(k), d: device }; changed.add(k); }   // hier gelöscht → Grabstein
        for (const [k, e] of Object.entries(prev)) if (!(k in loc) && !(k in mine)) loc[k] = e;   // Unbekanntes/Grabsteine weitertragen
        // zusammenführen
        const doc = {}, conflicts = [], cutoff = now - TOMB_DAYS * 86400000;
        for (const k of new Set([...Object.keys(theirs), ...Object.keys(loc)])) {
            const t = theirs[k], m = loc[k];
            let win = !m ? t : !t ? m : int(m.t) > int(t.t) ? m : t;   // Gleichstand → der Stand oben
            if (m && t && changed.has(k) && !first && int(t.t) > int((prev[k] || {}).t) && hash(t.del ? '\u0000del' : t.v) !== hash(m.del ? '\u0000del' : m.v))
                conflicts.push({ key: k, mine: m.del ? null : m.v, theirs: t.del ? null : t.v, won: win === m ? 'mine' : 'theirs', device: str(t.d), at: now });
            if (win.del && int(win.t) < cutoff) continue;   // alte Grabsteine aufräumen
            doc[k] = win.del ? { del: 1, t: int(win.t), d: str(win.d) } : { v: win.v, t: int(win.t), d: str(win.d) };
        }
        return { doc, conflicts, changed: [...changed] };
    }

    // ---------- Verschlüsselung (Format 2) ----------
    async seal(obj, pass, salt) {
        const { logN, r, p } = this.kdf;
        salt = salt && salt.length === 16 ? salt : crypto.randomBytes(16);
        const head = Buffer.concat([MAGIC, Buffer.from([logN, r, p]), salt]), iv = crypto.randomBytes(12);
        const key = await scrypt(pass, salt, logN, r, p);
        const c = crypto.createCipheriv('aes-256-gcm', key, iv);
        c.setAAD(head);
        const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
        return Buffer.concat([head, iv, c.getAuthTag(), body]).toString('base64');
    }
    /** → { obj, salt } ; liest auch Format 1 (8.0.2, gzip + Sicherungs-Format) */
    async open(b64, pass) {
        const blob = Buffer.from(str(b64), 'base64');
        if (blob.subarray(0, 4).toString('latin1') === 'NXB1') {
            const { CloudBackup } = require('./cloudbackup');
            return { obj: JSON.parse(CloudBackup.open(blob, pass).toString('utf8')), salt: null };
        }
        if (blob.length < 51 || !blob.subarray(0, 4).equals(MAGIC)) throw new UserError('Unbekanntes Abgleich-Format – bitte VRC Nexus auf allen Geräten aktualisieren.');
        const [logN, r, p] = blob.subarray(4, 7), salt = blob.subarray(7, 23), head = blob.subarray(0, 23);
        if (logN < this.min.logN || logN > 20 || r !== 8 || p < 1 || p > 4) throw new UserError('Abgleich-Daten mit unsicheren Schlüssel-Werten abgelehnt.');
        const key = await scrypt(pass, salt, logN, r, p);
        const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(23, 35));
        d.setAAD(head); d.setAuthTag(blob.subarray(35, 51));
        let plain;
        try { plain = Buffer.concat([d.update(blob.subarray(51)), d.final()]); } catch (e) { throw new UserError('Falsches Abgleich-Passwort – auf allen Geräten muss das gleiche eingetragen sein.'); }
        const own = logN === this.kdf.logN && r === this.kdf.r && p === this.kdf.p;
        return { obj: JSON.parse(plain.toString('utf8')), salt: own ? Buffer.from(salt) : null };
    }
    /** Format 1 (flach) → Einträge */
    static entriesOf(obj) {
        if (!obj || typeof obj !== 'object') return {};
        if (obj.v === 2 && obj.entries && typeof obj.entries === 'object') {
            const out = {};
            for (const [k, e] of Object.entries(obj.entries)) if (e && typeof e === 'object' && /^[sx]:/.test(k) && k.length < 120) out[k] = e.del ? { del: 1, t: int(e.t), d: cut(str(e.d), 40) } : { v: e.v, t: int(e.t), d: cut(str(e.d), 40) };
            return out;
        }
        const at = int(obj.at), out = {};
        for (const [k, v] of Object.entries(obj.data || {})) if (/^[sx]:/.test(k)) out[k] = { v, t: at, d: cut(str(obj.device), 40) };
        return out;
    }

    async sync(now = Date.now()) {
        const pass = this.pass(), link = this.link();
        if (!pass) throw new UserError('Erst ein Abgleich-Passwort festlegen (oder unter „Cloud-Sicherung“ ein Sicherungs-Passwort) – auf allen Geräten das gleiche.');
        if (!link || !link.base() || !link.token()) throw new UserError(this.noLink);
        if (this.busy) throw new UserError('Abgleich läuft schon.');
        this.busy = true;
        const st = this.state();
        try {
            for (let tries = 0; tries < 3; tries++) {
                const remote = await link.req('GET', 'sync_get');
                let theirs = {}, salt = null, fmt = 0;
                if (int(remote.rev) > 0 && remote.data) { const o = await this.open(remote.data, pass); theirs = SettingSync.entriesOf(o.obj); salt = o.salt; fmt = o.obj && o.obj.v === 2 ? 2 : 1; }
                const skip = new Set(), mine = this.local(skip), dirty = this.dirty(), device = this.device();
                let base0 = st.base, prev = st.doc;
                if (!base0 && st.snap && typeof st.snap === 'object') {   // Umstieg von Format 1: letzter gemeinsamer Stand als Ausgangspunkt
                    base0 = {}; prev = {};
                    for (const [k, v] of Object.entries(st.snap)) { base0[k] = hash(v); prev[k] = { v, t: 0, d: '' }; }
                }
                const { doc, conflicts } = SettingSync.merge({ theirs, prev, mine, base: base0, skip, dirty, device, now });
                const pulled = this.apply(doc, mine, skip);
                const after = this.local(), base = {};
                for (const [k, v] of Object.entries(after)) base[k] = hash(v);
                const done = rev => {
                    Object.assign(st, { rev, doc, base, last: now, err: '', applied: (st.applied || 0) + pulled }); delete st.snap;
                    if (conflicts.length) st.conflicts = conflicts.concat(st.conflicts || []).slice(0, 20);
                    this.save(st);
                    const d = this.dirty(); for (const k of Object.keys(d)) if (int(d[k]) <= now) delete d[k];
                    this.app.db.setSetting(this.key + '_dirty', JSON.stringify(d));
                };
                const cmsg = conflicts.length ? ' \uE01E ' + conflicts.length + ' Konflikt(e) – siehe Liste.' : '';
                if (int(remote.rev) > 0 && fmt === 2 && hash(doc) === hash(theirs)) {   // gleicher Stand wie oben → nichts hochzuladen
                    done(int(remote.rev));
                    return { pulled, pushed: false, rev: st.rev, new_conflicts: conflicts.length, msg: (pulled ? '\uE006 ' + pulled + ' Einstellung(en) von „' + str(remote.device) + '“ übernommen.' : '\uE00C Alles ist abgeglichen.') + cmsg };
                }
                const data = await this.seal({ v: 2, at: now, device, entries: doc }, pass, salt);
                if (data.length > MAX_B64) throw new UserError('Zu viele Einstellungen für den Abgleich (höchstens ~500 KB).');
                try {
                    const r = await link.req('POST', 'sync_put', { base: int(remote.rev), device, data });
                    done(int(r.rev)); st.pushed = (st.pushed || 0) + 1; this.save(st);
                    return { pulled, pushed: true, rev: st.rev, new_conflicts: conflicts.length, msg: (pulled ? '\uE006 ' + pulled + ' übernommen, ' : '') + '\uE007 Stand hochgeladen.' + cmsg };
                } catch (e) { if (!/409/.test(e.message)) throw e; }   // jemand war schneller → neu holen und zusammenführen
            }
            throw new UserError('Abgleich gerade nicht möglich (viele gleichzeitige Änderungen) – gleich noch einmal.');
        } catch (e) { const s2 = this.state(); s2.err = e.message; this.save(s2); throw e; }
        finally { this.busy = false; }
    }
    /** „Meine behalten“: eigenen Wert aus einem Konflikt wieder setzen und als neueste Änderung abgleichen */
    async keep(key) {
        const st = this.state(), c = (st.conflicts || []).find(x => x.key === str(key));
        if (!c) throw new UserError('Konflikt nicht gefunden.');
        const mine = {}; mine[c.key] = c.mine;
        this.applying = true;
        try {
            if (c.key === HUB) { /* 18+: der eigene Stand gilt hier schon – nur als neueste Änderung abgleichen */ }
            else if (c.key.startsWith('x:') && EXTRA.includes(c.key.slice(2))) this.app.db.setSetting(c.key.slice(2), c.mine ? JSON.stringify(c.mine) : '');
            else if (c.key.startsWith('s:') && this.app.ctools && SettingSync.syncable(c.key, c.mine)) this.app.ctools.importSettings({ settings: { [c.key.slice(2)]: c.mine } });
        } finally { this.applying = false; }
        this.touch([c.key], Date.now() + 1);
        st.conflicts = st.conflicts.filter(x => x.key !== c.key); this.save(st);
        return this.sync();
    }
    every() { const e = int(this.state().every); return (EVERY_OPTS.includes(e) ? e : 10) * 60000; }
    start() {
        if (this.timer) return;
        let last = Date.now();
        const tick = () => {
            if (!this.state().on || (this.app.energy && this.app.energy.skip(this.name, this.every()))) return;
            last = Date.now(); this.sync().catch(() => {});
        };
        this.first = setTimeout(tick, 20000);   // kurz nach dem Start einmal
        this.timer = setInterval(() => { if (Date.now() - last >= this.every() - 1000) tick(); }, 60000);
        if (this.first.unref) this.first.unref();
        if (this.timer.unref) this.timer.unref();
    }
    stop() { clearInterval(this.timer); clearTimeout(this.first); this.timer = null; this.first = null; }
    label(k) {
        if (k === HUB) return '18+ ***';
        if (k.startsWith('x:')) return { comfort_cfg: 'Komfort', coach_cfg: 'Pausen-Coach', smarthome_cfg: 'Smart-Home' }[k.slice(2)] || k.slice(2);
        try { const f = this.app.settings.schema().fields.find(x => x.key === k.slice(2)); return f ? f.label : k.slice(2); } catch (e) { return k.slice(2); }
    }
    status() {
        const st = this.state(), show = v => (v === null || v === undefined ? '–' : cut(typeof v === 'object' ? JSON.stringify(v) : str(v), 60));
        return { on: st.on, every: this.every() / 60000, every_opts: EVERY_OPTS, rev: st.rev, last: st.last, err: st.err, applied: st.applied || 0, pushed: st.pushed || 0,
            has_pass: !!this.pass(), pass_source: this.passSource(), linked: (l => !!(l && l.base() && l.token()))(this.link()), device: this.device(),
            conflicts: (st.conflicts || []).map(c => ({ key: c.key, label: this.label(c.key), mine: c.key === HUB ? '***' : show(c.mine), theirs: c.key === HUB ? '***' : show(c.theirs), won: c.won, device: c.device, at: c.at })) };
    }
    async action(act, input) {
        switch (act) {
            case 'sync_status': return this.status();
            case 'sync_on': {
                const st = this.state(); st.on = input.on === '1' || input.on === true;
                if (input.every !== undefined && EVERY_OPTS.includes(int(input.every))) st.every = int(input.every);
                this.save(st);
                if (st.on) { try { const r = await this.sync(); return Object.assign(this.status(), r); } catch (e) { return Object.assign(this.status(), { msg: '\uE01E ' + e.message }); } }
                return Object.assign(this.status(), { msg: 'Abgleich aus.' });
            }
            case 'sync_every': { const e = int(input.every); if (!EVERY_OPTS.includes(e)) throw new UserError('Ungültiger Abstand.'); const st = this.state(); st.every = e; this.save(st); return Object.assign(this.status(), { msg: 'Gespeichert.' }); }
            case 'sync_pass': {
                this.setPass(input.pass);
                return Object.assign(this.status(), { msg: str(input.pass) ? 'Abgleich-Passwort gespeichert (verschlüsselt). Auf allen Geräten das gleiche eintragen – ohne kann niemand den Abgleich lesen, auch der Server nicht.' : 'Abgleich-Passwort entfernt – es gilt wieder das Sicherungs-Passwort.' });
            }
            case 'sync_now': return Object.assign(await this.sync(), this.status());
            case 'sync_keep': return Object.assign(await this.keep(input.key), this.status());
            case 'sync_conflicts_clear': { const st = this.state(); st.conflicts = []; this.save(st); return Object.assign(this.status(), { msg: 'Liste geleert.' }); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}
module.exports = { SettingSync, EXTRA, KDF, DEVICE_ONLY, HUB };
