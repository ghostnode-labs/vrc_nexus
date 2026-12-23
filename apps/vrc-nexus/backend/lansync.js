'use strict';
/*
 * 8.0.4: 🏠 Cloud-freier Abgleich PC ↔ Laptop im Heimnetz.
 *   • Ein PC ist die „Zentrale“ (läuft mit eingeschalteter Uhr/Handy-Verbindung, Werkzeuge → Nexus Watch, Port 17874).
 *   • Der Laptop koppelt sich mit dem 6-stelligen Code wie Uhr und Handy – als Gerät „PC“, das NUR den Abgleich darf (keine Aktionen).
 *   • Inhalt und Zusammenführen wie beim Einstellungs-Abgleich über das Dashboard (settingsync.js): Ende-zu-Ende-verschlüsselt mit dem
 *     Sicherungs-Passwort – auch im WLAN sieht niemand die Einstellungen, und die Zentrale speichert nur den verschlüsselten Block.
 *   • Die Zentrale gleicht sich selbst mit ab (direkt, ohne Netz).
 */
const os = require('os');
const { str, int, cut, UserError } = require('./util');
const { SettingSync } = require('./settingsync');
const LL = require('./lanlink');   // 9.4: Kopplung per ECDH, Anfragen signiert + verschlüsselt

const DEF_PORT = 17874;
const MAX = 700000;
const PANIC_EVERY = 10000;   // 8.2: Panik der anderen PCs spätestens nach 10 s übernehmen

class LanSync {
    constructor(app, crypt) {
        this.app = app; this.crypt = crypt;
        this.sync = new SettingSync(app, crypt, { key: 'lansync_state', name: 'lansync', link: () => this.transport(), noLink: 'Erst mit einem PC koppeln – oder diesen PC als Zentrale nutzen (Uhr/Handy-Verbindung an).' });
    }
    cfg() { try { return JSON.parse(this.app.db.setting('lansync', '{}')) || {}; } catch (e) { return {}; } }
    key() { const c = this.cfg(); try { const b = c.key ? Buffer.from(this.crypt.decrypt(c.key), 'base64') : null; return b && b.length === 32 ? b : null; } catch (e) { return null; } }
    token() { return this.key() && this.cfg().id ? 'nxl1' : ''; }
    /** Rolle: 'peer' (mit einer Zentrale gekoppelt) oder 'hub' (dieser PC ist die Zentrale) */
    role() { return this.cfg().host && this.token() ? 'peer' : this.app.watch && this.app.watch.server ? 'hub' : 'off'; }

    // ---------- Zentrale: verschlüsselten Block halten (wie client.php sync_get/sync_put) ----------
    blob() { try { return Object.assign({ rev: 0, device: '', updated: 0, data: '' }, JSON.parse(this.app.db.setting('lansync_blob', '{}'))); } catch (e) { return { rev: 0, device: '', updated: 0, data: '' }; } }
    serve(b) {
        const m = this.blob();
        if (str(b.op) === 'get') return Object.assign({ ok: true }, m);
        if (str(b.op) !== 'put') throw new UserError('Unbekannt.');
        const data = str(b.data);
        if (data.length < 20 || data.length > MAX || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new UserError('Ungültige Daten.');
        if (int(b.base) !== m.rev) { const e = new UserError('Konflikt – erst holen.'); e.status = 409; e.rev = m.rev; throw e; }
        const n = { rev: m.rev + 1, device: cut(str(b.device).replace(/[^\p{L}\p{N} ._-]/gu, ''), 40), updated: Math.floor(Date.now() / 1000), data };
        this.app.db.setSetting('lansync_blob', JSON.stringify(n));
        return { ok: true, rev: n.rev };
    }

    // ---------- Transport für SettingSync ----------
    transport() {
        const c = this.cfg(), role = this.role();
        if (role === 'off') return null;
        const local = role === 'hub';
        return {
            base: () => local ? 'local' : c.host,
            token: () => local ? 'local' : this.token(),
            req: async (method, act, body) => {
                const b = Object.assign({ op: act === 'sync_get' ? 'get' : 'put' }, body || {});
                if (local) { try { return this.serve(b); } catch (e) { if (e.status === 409) throw new Error('HTTP 409'); throw e; } }
                return this.http('/watch/sync', b);
            },
        };
    }
    async http(path, body) {
        const c = this.cfg(), key = this.key();
        if (!c.host || !c.id || !key) throw new UserError(c.token ? 'Sicherheits-Update: bitte die PCs neu koppeln.' : 'Nicht gekoppelt.');
        try { return await LL.request('http://' + c.host + ':' + (c.port || DEF_PORT), key, c.id, 'POST', path, body || {}, 10000); }
        catch (e) {
            if (e.net) throw new UserError('PC „' + (c.pc || c.host) + '“ nicht erreichbar – gleiches Netz? Läuft dort VRC Nexus mit eingeschalteter Geräte-Verbindung?');
            if (e.status === 409) throw new Error('HTTP 409');
            if (e.status === 401 || e.status === 426) throw new UserError('Nicht mehr gekoppelt – bitte neu koppeln.');
            throw new UserError(e.message);
        }
    }
    async pair(addr, pin) {
        const m = /^\s*(?:https?:\/\/)?([\w.-]{1,100})(?::(\d{2,5}))?\s*$/.exec(str(addr));
        if (!m) throw new UserError('Bitte die Adresse des anderen PCs eingeben (z. B. 192.168.2.10 – steht dort unter Werkzeuge → Geräte).');
        const c = { host: m[1], port: Math.max(1, Math.min(65535, int(m[2]) || DEF_PORT)) };
        pin = str(pin).replace(/\s/g, '');
        if (!/^\d{6}$/.test(pin)) throw new UserError('Bitte den 6-stelligen Code vom anderen PC eingeben.');
        const base = 'http://' + c.host + ':' + c.port;
        let hello;
        try { const r = await fetch(base + '/watch/hello', { signal: AbortSignal.timeout(8000) }); hello = await r.json(); } catch (e) { throw new UserError('Unter dieser Adresse antwortet kein VRC Nexus.'); }
        if (!hello || hello.nexus !== 'watch') throw new UserError('Unter dieser Adresse läuft kein VRC Nexus.');
        if (int(hello.v) < 2) throw new UserError('Auf dem anderen PC erst VRC Nexus aktualisieren (sichere Kopplung ab 9.4).');
        const p = LL.pairStart(pin, { name: cut(os.hostname(), 40) || 'Laptop', kind: 'pc' });
        let r, j = {};
        try { r = await fetch(base + '/watch/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p.body), signal: AbortSignal.timeout(10000) }); j = await r.json().catch(() => ({})); }
        catch (e) { throw new UserError('PC nicht erreichbar.'); }
        if (!r.ok) throw new UserError(str(j.error) || 'Fehler ' + r.status);
        let done;
        try { done = p.finish(j); } catch (e) { throw new UserError(e.message); }
        this.app.db.setSetting('lansync', JSON.stringify(Object.assign(c, { id: done.id, pc: cut(str(done.info.name || hello.name), 40), key: this.crypt.encrypt(done.key.toString('base64')) })));
        this.app.db.setSetting('lansync_state', '{}');   // neuer Partner → frisch zusammenführen
        return Object.assign(this.status(), { msg: '\uE03E Mit „' + (done.info.name || c.host) + '“ gekoppelt.' });
    }
    status() {
        const c = this.cfg(), b = this.blob(), w = this.app.watch;
        return Object.assign(this.sync.status(), { role: this.role(), legacy: !!(c.token && !c.key), pc: c.pc || '', host: c.host || '', hub: { on: !!(w && w.server), rev: b.rev, device: b.device, updated: b.updated, peers: w ? w.cfg().devices.filter(d => d.kind === 'pc').map(d => ({ id: d.id, name: d.name })) : [] } });
    }
    // ---------- 8.2: Notfall-Stopp auf allen gekoppelten PCs ----------
    /** Zentrale merkt sich den letzten Panik-Zeitpunkt; gekoppelte PCs fragen alle 10 s nach (nur im Heimnetz, winzige Anfrage). */
    panicAt() { return int(this.app.db.setting('lansync_panic', '0')); }
    panicServe(b) {
        if (str(b.op) === 'fire') { this.markPanic(); if (this.app.nsfw) Promise.resolve(this.app.nsfw.panic({ remote: true })).catch(() => {}); return { ok: true, panic_at: this.panicAt(), private_at: this.privAt() }; }
        if (str(b.op) === 'private') { this.markPriv(); if (this.app.nsfwhub) Promise.resolve(this.app.nsfwhub.privateAll(true, { remote: 'lan' })).catch(() => {}); return { ok: true, panic_at: this.panicAt(), private_at: this.privAt() }; }   // 9.4: Ein-Klick-Privat (nur einschalten)
        return { ok: true, panic_at: this.panicAt(), private_at: this.privAt() };
    }
    // ---------- 9.4: Ein-Klick-Privat auf allen gekoppelten PCs (wie die Panik: nur einschalten, nie ausschalten) ----------
    privAt() { return int(this.app.db.setting('lansync_private', '0')); }
    markPriv() { const t = Date.now(); this.app.db.setSetting('lansync_private', String(t)); this.seenPriv = t; return t; }
    async privateOut() {
        const role = this.role();
        if (role === 'hub') { this.markPriv(); return 'hub'; }
        if (role === 'peer') { const r = await this.http('/watch/panic', { op: 'private' }); this.seenPriv = int(r.private_at) || Date.now(); return 'peer'; }
        return '';
    }
    markPanic() { const t = Date.now(); this.app.db.setSetting('lansync_panic', String(t)); this.seenPanic = t; return t; }
    /** Nach einer Panik hier: Zentrale bzw. Kopplungs-Partner sofort informieren. */
    async panicOut() {
        const role = this.role();
        if (role === 'hub') { this.markPanic(); return 'hub'; }
        if (role === 'peer') { const r = await this.http('/watch/panic', { op: 'fire' }); this.seenPanic = int(r.panic_at) || Date.now(); return 'peer'; }
        return '';
    }
    async panicCheck() {
        if (this.role() !== 'peer') return false;
        const r = await this.http('/watch/panic', { op: 'check' });
        const at = int(r.panic_at), pa = int(r.private_at);
        if (this.seenPriv === undefined) this.seenPriv = pa;
        else if (pa > this.seenPriv) { this.seenPriv = pa; if (this.app.nsfwhub) await this.app.nsfwhub.privateAll(true, { remote: 'lan' }).catch(() => {}); }   // 9.4
        if (this.seenPanic === undefined) { this.seenPanic = at; return false; }   // erster Blick: alte Paniken nicht nachholen
        if (at > this.seenPanic) { this.seenPanic = at; if (this.app.nsfw) await this.app.nsfw.panic({ remote: true }); return true; }
        return false;
    }
    start() {
        this.sync.start();
        if (!this.panicTimer) { this.panicTimer = setInterval(() => { this.panicCheck().catch(() => {}); }, PANIC_EVERY); if (this.panicTimer.unref) this.panicTimer.unref(); }
    }
    stop() { this.sync.stop(); if (this.panicTimer) { clearInterval(this.panicTimer); this.panicTimer = null; } }
    async action(act, input) {
        switch (act) {
            case 'lsync_status': return this.status();
            case 'lsync_pair': return await this.pair(input.addr, input.pin);
            case 'lsync_unpair': this.app.db.setSetting('lansync', '{}'); this.app.db.setSetting('lansync_state', '{}'); return Object.assign(this.status(), { msg: 'Kopplung gelöst.' });
            case 'lsync_on': { const r = await this.sync.action('sync_on', input); return Object.assign(this.status(), { msg: r.msg }); }
            case 'lsync_now': { const r = await this.sync.sync(); return Object.assign(this.status(), { msg: r.msg }); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}
module.exports = { LanSync };
