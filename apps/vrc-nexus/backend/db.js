'use strict';
/*
 * Lokale Datenbank: SQLite als WebAssembly (sql.js) – kein Zusatzprogramm nötig.
 * Gleiches Schema wie die Server-Version (Spalte user_id ist hier immer 1), gespeichert in <Datenordner>/nexus.sqlite.
 * Änderungen werden gebündelt (nach 1,5 bis 5 s) und beim Beenden auf die Platte geschrieben.
 * Ausnahme Chat: Sitzungsstände müssen auf der Platte liegen, BEVOR eine Nachricht rausgeht. Dafür gibt es neben der Datenbank eine kleine
 * Zwischen-Datei (<Datei>.chat): keep() hängt dort die seit dem letzten Speichern geänderten Chat-Einstellungen an (Werte sind schon verschlüsselt),
 * save() macht sie überflüssig, beim Start wird sie nachgetragen, wenn sie neuer ist als die Datenbank (Zähler „keep_n“).
 */
const fs = require('fs');
const path = require('path');
const Z = require('./zeichen');

const SCHEMA_VERSION = 9;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS friend_banners (user_id TEXT NOT NULL, vrc_id TEXT NOT NULL, banner TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, vrc_id));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_cache (vrc_id TEXT PRIMARY KEY, data TEXT NOT NULL, fetched INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mutual_cache (vrc_id TEXT PRIMARY KEY, data TEXT NOT NULL, fetched INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (user_id INTEGER PRIMARY KEY, vrc_id TEXT NOT NULL, display_name TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '',
    cookies TEXT NOT NULL, me_json TEXT NOT NULL DEFAULT '{}', connected_at INTEGER NOT NULL, last_sync INTEGER NOT NULL DEFAULT 0, last_offline INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '', my_location TEXT NOT NULL DEFAULT '', fav_groups TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS friends (user_id INTEGER NOT NULL, vrc_id TEXT NOT NULL, display_name TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'offline',
    status TEXT NOT NULL DEFAULT '', status_desc TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    avatar_thumb TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '', last_login TEXT NOT NULL DEFAULT '', since INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0, fav_group TEXT NOT NULL DEFAULT '', friend_since INTEGER NOT NULL DEFAULT 0, pronouns TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, vrc_id));
CREATE TABLE IF NOT EXISTS feed (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ts INTEGER NOT NULL, type TEXT NOT NULL, vrc_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '', old TEXT NOT NULL DEFAULT '', new TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS idx_feed ON feed(user_id, ts);
CREATE INDEX IF NOT EXISTS idx_feed_friend ON feed(user_id, vrc_id, ts);
CREATE TABLE IF NOT EXISTS notes (user_id INTEGER NOT NULL, vrc_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '', watch INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, vrc_id));
CREATE TABLE IF NOT EXISTS worlds (world_id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '', capacity INTEGER NOT NULL DEFAULT 0, fetched INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stats (user_id INTEGER NOT NULL, ts INTEGER NOT NULL, online INTEGER NOT NULL, active INTEGER NOT NULL, total INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_stats ON stats(user_id, ts);
CREATE TABLE IF NOT EXISTS vrc_events (user_id INTEGER NOT NULL, id TEXT NOT NULL, group_id TEXT NOT NULL DEFAULT '', group_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '', starts INTEGER NOT NULL, ends INTEGER NOT NULL, category TEXT NOT NULL DEFAULT '', access TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    interested INTEGER NOT NULL DEFAULT 0, following INTEGER NOT NULL DEFAULT 0, platforms TEXT NOT NULL DEFAULT '', languages TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '',
    updated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, id));
CREATE TABLE IF NOT EXISTS local_fav_groups (user_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, kind, name));
CREATE TABLE IF NOT EXISTS local_favs (user_id INTEGER NOT NULL, kind TEXT NOT NULL, grp TEXT NOT NULL, vrc_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    sub TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, kind, grp, vrc_id));
CREATE TABLE IF NOT EXISTS vrc_history (user_id INTEGER NOT NULL, kind TEXT NOT NULL, vrc_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    sub TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL, PRIMARY KEY (user_id, kind, vrc_id));
CREATE TABLE IF NOT EXISTS game_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ts INTEGER NOT NULL, kind TEXT NOT NULL, world_id TEXT NOT NULL DEFAULT '',
    instance TEXT NOT NULL DEFAULT '', world_name TEXT NOT NULL DEFAULT '', player_id TEXT NOT NULL DEFAULT '', player_name TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '',
    hash TEXT NOT NULL, client_id INTEGER NOT NULL DEFAULT 0, UNIQUE (user_id, hash));
CREATE INDEX IF NOT EXISTS idx_gl_user_ts ON game_log(user_id, ts);
CREATE INDEX IF NOT EXISTS idx_gl_kind ON game_log(user_id, kind, ts);
CREATE TABLE IF NOT EXISTS client_state (user_id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, state TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS osc_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, created INTEGER NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', client_id INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS osc_presets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, label TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS notif_log (user_id INTEGER NOT NULL, id TEXT NOT NULL, src TEXT NOT NULL DEFAULT 'v1', type TEXT NOT NULL, created INTEGER NOT NULL,
    sender_id TEXT NOT NULL DEFAULT '', sender_name TEXT NOT NULL DEFAULT '', group_id TEXT NOT NULL DEFAULT '', group_name TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', responses TEXT NOT NULL DEFAULT '[]', seen INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1, can_delete INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (user_id, id));
CREATE INDEX IF NOT EXISTS idx_notif_created ON notif_log(user_id, created);
CREATE TABLE IF NOT EXISTS global_stats (ts INTEGER PRIMARY KEY, online INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS world_stats (world_id TEXT NOT NULL, ts INTEGER NOT NULL, visits INTEGER NOT NULL DEFAULT 0, favorites INTEGER NOT NULL DEFAULT 0, occupants INTEGER NOT NULL DEFAULT 0,
    popularity INTEGER NOT NULL DEFAULT 0, heat INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (world_id, ts));
CREATE INDEX IF NOT EXISTS idx_world_stats_ts ON world_stats(ts);
CREATE TABLE IF NOT EXISTS world_stats_meta (world_id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', capacity INTEGER NOT NULL DEFAULT 0,
    published TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS world_plans (id INTEGER PRIMARY KEY AUTOINCREMENT, world_id TEXT NOT NULL, world_name TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
    starts INTEGER NOT NULL, minutes INTEGER NOT NULL DEFAULT 60, access TEXT NOT NULL DEFAULT 'friends+', region TEXT NOT NULL DEFAULT 'eu', note TEXT NOT NULL DEFAULT '', invites TEXT NOT NULL DEFAULT '[]',
    remind INTEGER NOT NULL DEFAULT 15, reminded INTEGER NOT NULL DEFAULT 0, location TEXT NOT NULL DEFAULT '', invited INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_world_plans ON world_plans(starts);
CREATE TABLE IF NOT EXISTS avatar_notes (user_id INTEGER NOT NULL, vrc_id TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', adult INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, vrc_id));
CREATE TABLE IF NOT EXISTS offline_cache (vrc_id TEXT NOT NULL, key TEXT NOT NULL, act TEXT NOT NULL, input TEXT NOT NULL DEFAULT '{}', body TEXT NOT NULL, at INTEGER NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (vrc_id, key));
`;

class Statement {
    constructor(db, sql) { this.db = db; this.sql = sql; }
    _bind(params) { return params.length === 1 && params[0] && typeof params[0] === 'object' && !Array.isArray(params[0]) ? params[0] : params.map(p => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p)); }
    /** Alle Zeilen als Objekte */
    all(...params) {
        const st = this.db.raw.prepare(this.sql);
        try {
            st.bind(this._bind(params));
            const rows = [];
            while (st.step()) rows.push(st.getAsObject());
            return rows;
        } finally { st.free(); }
    }
    get(...params) { return this.all(...params)[0]; }
    /** Erster Wert der ersten Zeile */
    value(...params) { const r = this.get(...params); return r ? Object.values(r)[0] : undefined; }
    column(...params) { return this.all(...params).map(r => Object.values(r)[0]); }
    run(...params) {
        const st = this.db.raw.prepare(this.sql);
        try { st.run(this._bind(params)); } finally { st.free(); }
        const changes = this.db.raw.getRowsModified();
        if (/\bsettings\b/i.test(this.sql)) this.db.cache.clear();
        this.db.dirty();
        return { changes, lastId: this.db.lastId() };
    }
}

/** was keep() sichert; LATER = nur mit all (Verlauf u. Ä. – groß und zum Weiterverschlüsseln nicht nötig) */
const CHAT = /^(?:chat_|rc_state|al_state)/, LATER = /^chat_(?:msgs|unread|meta|favs|prefs|held|gpend)/;

/** Eingespielte Sicherung: Chat-Sitzungen gelten nur für den Moment, in dem sie gespeichert wurden. Sie werden stillgelegt („…_old“, nur noch
 *  für die Liste der Gegenstellen) und jedes Chat-Gerät bekommt eine Marke – backend/chat.js baut damit alles neu auf (afterRestore).
 *  Verlauf, Geräte-Identität und Vertrauensliste bleiben. */
function chatFresh(SQL, bytes) {
    const d = new SQL.Database(bytes);
    try {
        d.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
        for (const [from, to] of [['chat_sess:', 'chat_sess_old:'], ['chat_sigsess:', 'chat_sigsess_old:']])
            d.run('INSERT OR REPLACE INTO settings (key, value) SELECT ? || substr(key, ?), value FROM settings WHERE substr(key, 1, ?) = ?', [to, from.length + 1, from.length, from]);
        for (const x of ['chat_sess:', 'chat_sess_x:', 'chat_sigsess:']) d.run('DELETE FROM settings WHERE substr(key, 1, ?) = ?', [x.length, x]);
        d.run("INSERT OR REPLACE INTO settings (key, value) SELECT 'chat_restored:' || substr(key, 10), '1' FROM settings WHERE substr(key, 1, 9) = 'chat_dev:'");
        return Buffer.from(d.export());
    } finally { d.close(); }
}

class Database {
    constructor(SQL, file) {
        this.file = file;
        // Cloud-Sicherung einspielen (wurde von „Wiederherstellen“ vorbereitet): alte Datei bleibt als Reserve liegen
        this.restored = false;
        if (file && fs.existsSync(file + '.restore')) {
            try {
                let r = fs.readFileSync(file + '.restore');
                if (Buffer.from(r).subarray(0, 15).toString('latin1') === 'SQLite format 3') {
                    r = chatFresh(SQL, r);   // laufende Chat-Sitzungen nie aus einer Sicherung weiterbenutzen (vor dem Schreiben – auch nach einem Absturz sauber)
                    if (fs.existsSync(file)) fs.writeFileSync(file + '.vor-wiederherstellung', fs.readFileSync(file));
                    try { fs.unlinkSync(file + '.chat'); } catch (e) { /* keine da */ }
                    fs.writeFileSync(file, r);
                    this.restored = true;
                }
            } catch (e) { /* Original bleibt */ }
            try { fs.unlinkSync(file + '.restore'); } catch (e) { /* egal */ }
            // 9.9: Plugin-Daten aus derselben Sicherung (NXC1) nur zusammen mit einer erfolgreich eingespielten DB freigeben –
            // eingespielt werden sie von den Plugins beim Start (backend/cloudpack.js, alte Datenordner bleiben als Ersatzkopie)
            try {
                if (fs.existsSync(file + '.restore-plugins')) {
                    if (this.restored) fs.renameSync(file + '.restore-plugins', file + '.restore-plugins.ok');
                    else fs.unlinkSync(file + '.restore-plugins');
                }
            } catch (e) { /* ohne Plugin-Daten */ }
        } else if (file && fs.existsSync(file + '.restore-plugins')) {
            try { fs.unlinkSync(file + '.restore-plugins'); } catch (e) { /* egal */ }   // nie Plugin-Daten ohne die passende DB
        }
        const data = file && fs.existsSync(file) ? fs.readFileSync(file) : null;
        this.raw = data ? new SQL.Database(data) : new SQL.Database();
        this.timer = null;
        this.depth = 0;
        this.cache = new Map();     // 5.1.1: Einstellungen im Speicher – Schleifen (Spielzeug 4×/s) fragen sonst ständig sql.js ab
        this.savedAt = 0;
        this.raw.exec(SCHEMA);
        try { this.raw.exec("ALTER TABLE vrc_events ADD COLUMN extra TEXT NOT NULL DEFAULT ''"); } catch (e) { /* 9.9.4: Spalte gibt es schon */ }
        this.raw.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
        this.fresh = new Set();     // geänderte Chat-Einstellungen, die noch nicht auf der Platte liegen
        this.kept = !!file && fs.existsSync(file + '.chat');
        if (this.kept && data) { this.replay(); try { this.save(); } catch (e) { /* später (dirty) */ } }
        this.dirty();
    }
    /** nach einem Absturz: Chat-Stände nachtragen, die jünger sind als die Datenbank-Datei */
    replay() {
        for (const line of fs.readFileSync(this.file + '.chat', 'utf8').split('\n')) {
            let x; try { x = JSON.parse(line); } catch (e) { continue; }   // Leerzeile oder halb geschrieben (dazu ging noch nichts raus)
            if (!x || !(x.n > Number(this.setting('keep_n', '0')))) continue;
            for (const [k, v] of Object.entries(x.kv)) this.setSetting(k, v);
            this.setSetting('keep_n', x.n);
        }
    }
    /** geänderte Chat-Stände sofort und dauerhaft sichern (kleine Datei statt der ganzen Datenbank). Wirft, wenn das nicht geht. */
    async keep(all) {
        const ks = this.file ? [...this.fresh].filter(k => all || !LATER.test(k)) : [];
        if (!ks.length) return;
        const n = Number(this.setting('keep_n', '0')) + 1, line = Buffer.from('\n' + JSON.stringify({ n, kv: Object.fromEntries(ks.map(k => [k, this.setting(k)])) }) + '\n'), j = this.file + '.chat';
        this.setSetting('keep_n', n);
        if (fs.__flush) {   // Android: Dateien liegen im Speicher, gesichert wird in IndexedDB
            fs.writeFileSync(j, Buffer.concat([fs.existsSync(j) ? fs.readFileSync(j) : Buffer.alloc(0), line]));
            this.kept = true;
            for (const k of ks) this.fresh.delete(k);
            try { return await fs.__flush(); } catch (e) { for (const k of ks) this.fresh.add(k); throw e; }   // nicht gesichert → beim nächsten Versuch wieder dabei
        }
        try {
            const fd = fs.openSync(j, 'a', 0o600);
            this.kept = true;
            try { fs.writeFileSync(fd, line); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            for (const k of ks) this.fresh.delete(k);
        } catch (e) { this.save(); }   // z. B. Datei kurz gesperrt → dann eben die ganze Datenbank
    }
    prepare(sql) { return new Statement(this, sql); }
    exec(sql) { this.raw.exec(sql); if (/\bsettings\b/i.test(sql)) this.cache.clear(); this.dirty(); }
    lastId() { const r = this.raw.exec('SELECT last_insert_rowid()'); return r.length ? r[0].values[0][0] : 0; }
    /** Transaktion (verschachtelt erlaubt) */
    tx(fn) {
        if (this.depth++ === 0) this.raw.exec('BEGIN');
        try { const r = fn(); if (--this.depth === 0) this.raw.exec('COMMIT'); return r; }
        catch (e) { if (--this.depth === 0) this.raw.exec('ROLLBACK'); throw e; }
    }
    dirty() {
        if (!this.file || this.timer) return;
        // 5.1.1: höchstens alle 5 s auf die Platte (export() kopiert die ganze Datenbank im sql.js-Speicher)
        const wait = Math.max(1500, 5000 - (Date.now() - this.savedAt));
        this.timer = setTimeout(() => { this.timer = null; try { this.save(); } catch (e) { console.error('Speichern fehlgeschlagen:', e && e.message); } }, wait);
        if (this.timer.unref) this.timer.unref();
    }
    save() {
        if (!this.file) return;
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, Buffer.from(this.raw.export()));
        fs.renameSync(tmp, this.file);
        this.savedAt = Date.now();
        this.fresh.clear();
        if (this.kept) { this.kept = false; try { fs.unlinkSync(this.file + '.chat'); } catch (e) { /* bleibt liegen: gilt wegen keep_n nicht mehr */ } }
    }
    close() { this.save(); this.raw.close(); }
    // ---- Einstellungen ----
    setting(key, def = '') {
        if (this.cache.has(key)) { const c = this.cache.get(key); return c === undefined ? def : c; }
        const v = this.prepare('SELECT value FROM settings WHERE key = ?').value(key);
        if (this.cache.size > 2000) this.cache.clear();
        this.cache.set(key, v);
        return v === undefined ? def : v;
    }
    // Eigene Zeichen (Schrift der Oberfläche) werden nie gespeichert: nur-Zeichen-Werte als Emoji, sonst ohne Zeichen
    setSetting(key, value) { value = Z.eingabe(String(value)); this.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, String(value)); this.cache.set(key, String(value)); if (this.file && CHAT.test(key)) this.fresh.add(key); }
}

async function openDatabase(file) {
    const initSqlJs = require('sql.js');
    const SQL = await initSqlJs({ locateFile: f => path.join(path.dirname(require.resolve('sql.js')), f) });
    return new Database(SQL, file);
}

module.exports = { openDatabase, Database };
