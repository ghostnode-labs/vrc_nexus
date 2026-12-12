'use strict';
/*
 * 9.2 Offline-Modus (Android): ohne Netz die zuletzt gespeicherten VRChat-Daten zeigen, beim nächsten Start bzw. sobald
 * das Netz zurück ist abgleichen. Freunde, Verlauf, Benachrichtigungen, Kalender liegen ohnehin in der Datenbank – hier
 * kommt der Zwischenspeicher für lesende Einzel-Abfragen (Profil, Welten, Avatare, Favoriten, Gruppen) dazu.
 * Regeln (docs/update-9.2-android.md): VRChat gewinnt (nur eine erfolgreiche Antwort ersetzt einen Eintrag), ein Fehler
 * löscht nie etwas, schreibende Aktionen werden nicht für später gesammelt, Einträge gehören zur VRChat-ID, keine 18+-Aktionen.
 */
const { str, int, now, VrcAuthError } = require('./util');

const CACHE = new Set(['user', 'world', 'worlds', 'avatar', 'avatars', 'favs', 'groups', 'group']);
const KEYS = ['id', 'user', 'kind', 'q', 'offset', 'view', 'type'];   // nur diese Eingaben unterscheiden Einträge
const MAX_ENTRIES = 60, MAX_BYTES = 200 * 1024, SYNC_MAX = 8, SYNC_DAYS = 7;

class Offline {
    constructor(app, opts = {}) {
        this.app = app;
        this.forced = !!opts.enabled;   // Handy / Test: immer an
        this.offline = false; this.since = 0; this.backAt = 0;
        this.syncing = null; this.lastSync = null;
    }
    /** 9.9: am PC über die Einstellung „Offline-Modus“ (Standard an), am Handy immer */
    get enabled() { if (this.forced) return true; try { return !!this.app.settings.get('sys.offline'); } catch (e) { return false; } }
    get db() { return this.app.db; }
    me() { const a = this.app.vrc.account(); return a ? str(a.vrc_id) : ''; }
    cacheable(act) { return CACHE.has(act); }
    key(act, input) {
        const o = {};
        for (const k of KEYS) if (input && input[k] !== undefined && input[k] !== '') o[k] = str(input[k]).slice(0, 200);
        return act + ':' + JSON.stringify(o);
    }
    /** von vrchat.js: true = VRChat hat geantwortet, false = keine Antwort (kein Netz) */
    net(ok) {
        if (!this.enabled) return;
        if (ok && this.offline) { this.offline = false; this.backAt = Date.now(); }
        else if (!ok && !this.offline) {
            this.offline = true; this.since = Date.now();
            try { this.db.setSetting('offline_pending', '1'); } catch (e) { /* egal */ }
        }
    }
    pending() { try { return this.db.setting('offline_pending', '') === '1'; } catch (e) { return false; } }
    store(act, input, res) {
        const me = this.me();
        if (!me || !res || typeof res !== 'object') return;
        let body;
        try { body = JSON.stringify(res); } catch (e) { return; }
        if (body.length > MAX_BYTES) return;
        const o = {};
        for (const k of KEYS) if (input && input[k] !== undefined && input[k] !== '') o[k] = str(input[k]).slice(0, 200);
        const t = now();
        this.db.prepare('INSERT OR REPLACE INTO offline_cache (vrc_id, key, act, input, body, at, used) VALUES (?, ?, ?, ?, ?, ?, ?)').run(me, this.key(act, input), act, JSON.stringify(o), body, t, t);
        const n = this.db.prepare('SELECT COUNT(*) FROM offline_cache WHERE vrc_id = ?').value(me);
        if (n > MAX_ENTRIES) {
            this.db.prepare('DELETE FROM offline_cache WHERE vrc_id = ? AND key IN (SELECT key FROM offline_cache WHERE vrc_id = ? ORDER BY used ASC LIMIT ?)').run(me, me, n - MAX_ENTRIES);
        }
    }
    cached(act, input) {
        const me = this.me();
        if (!me) return null;
        const k = this.key(act, input);
        const r = this.db.prepare('SELECT body, at FROM offline_cache WHERE vrc_id = ? AND key = ?').get(me, k);
        if (!r) return null;
        try {
            const o = JSON.parse(r.body);
            this.db.prepare('UPDATE offline_cache SET used = ? WHERE vrc_id = ? AND key = ?').run(now(), me, k);
            return Object.assign(o, { offline: true, cached_at: int(r.at) });
        } catch (e) { return null; }
    }
    /** Aktion ausführen; ohne Netz gespeicherte Antwort zurückgeben. fn(input) → Promise */
    async run(act, input, fn) {
        if (!this.enabled || (!CACHE.has(act) && act !== 'notifications')) return fn(input);
        try {
            const r = await fn(input);
            if (CACHE.has(act)) { try { this.store(act, input, r); } catch (e) { /* Speicher egal */ } }
            else if (this.offline && r && typeof r === 'object') r.offline = true;   // Benachrichtigungen: Abruf schlug still fehl → gespeicherte Liste
            return r;
        } catch (e) {
            if (!e || !e.offline) throw e;
            if (act === 'notifications') return Object.assign(await fn(Object.assign({}, input, { cached: '1' })), { offline: true });
            const c = this.cached(act, input);
            if (c) return c;
            throw e;
        }
    }
    status() {
        let cached = 0;
        try { cached = this.enabled ? int(this.db.prepare('SELECT COUNT(*) FROM offline_cache WHERE vrc_id = ?').value(this.me())) : 0; } catch (e) { cached = 0; }
        const acc = this.app.vrc.account();
        return { enabled: this.enabled, offline: this.offline, since: this.since, back_at: this.backAt, pending: this.pending(), cached,
            last_sync: acc ? int(acc.last_sync) : 0, syncing: !!this.syncing, result: this.lastSync };
    }
    /** Abgleich: Freundesliste + zuletzt benutzte Einträge neu laden. Bricht beim ersten „kein Netz“ ab, löscht nie etwas. */
    sync() {
        if (!this.enabled || !this.app.vrc.account()) return Promise.resolve({ ok: false, refreshed: 0, offline: this.offline });
        if (this.syncing) return this.syncing;
        this.syncing = (async () => {
            let refreshed = 0, failed = 0;
            try {
                try { await this.app.vrc.sync(true); }
                catch (e) { if (e && e.offline) return { ok: false, refreshed, offline: true }; if (e instanceof VrcAuthError) throw e; failed++; }
                const me = this.me();
                const rows = this.db.prepare('SELECT act, input FROM offline_cache WHERE vrc_id = ? AND used > ? ORDER BY used DESC LIMIT ?').all(me, now() - SYNC_DAYS * 86400, SYNC_MAX);
                for (const r of rows) {
                    let inp = {};
                    try { inp = JSON.parse(r.input) || {}; } catch (e) { inp = {}; }
                    try { await this.app.post(Object.assign({}, inp, { act: r.act }), {}); }
                    catch (e) { if (e && e.offline) return { ok: false, refreshed, offline: true }; if (e instanceof VrcAuthError) throw e; failed++; continue; }
                    if (this.offline) return { ok: false, refreshed, offline: true };   // Antwort kam aus dem Zwischenspeicher
                    refreshed++;
                }
                this.db.setSetting('offline_pending', '');
                return { ok: true, refreshed, failed, offline: false };
            } finally { this.syncing = null; }
        })().then(r => { this.lastSync = Object.assign({ at: Date.now() }, r); return r; });
        return this.syncing;
    }
    async action(act) {
        if (act === 'offline_status') return this.status();
        if (act === 'offline_sync') { const r = await this.sync(); return Object.assign(this.status(), { sync: r }); }
        return this.status();
    }
}

module.exports = { Offline, CACHE };
