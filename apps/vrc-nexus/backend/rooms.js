'use strict';
/*
 * 9.5 Chaträume (Community → „Chaträume“, früher „Feed“): Server → Kategorien → Kanäle, Rollen und Rechte – geprüft wird alles auf der
 * Webseite (nexuscomm.php / inc/modules/rooms.php), die App blendet nur aus.
 *   🌐 öffentliche Kanäle: Community-Chat über TLS, Moderation auf der Webseite – NICHT Ende-zu-Ende (so steht es auch in der Oberfläche).
 *   🔒 verschlüsselte Kanäle (nur Community-Server): Ende-zu-Ende über roomcrypt.js, die Webseite sieht nur Chiffretext.
 * Hier: Zwischenspeicher der Liste, „zuletzt gesehen“ je Kanal (Ungelesen-Zähler), Benachrichtigung je Kanal (alle / nur Erwähnungen / aus),
 * Echtzeit über GhostNode Live (eigene Empfangs-Verbindung {"scope":"rooms"}, nur Kanal-ID + Art) mit Abfrage als Ersatz, Privat-Modus/Panik
 * (keine Vorschauen, keine Meldungen, keine Anwesenheit). Nie 18+: Kanäle sind SFW; der 🔞-Feed bleibt getrennt in community.js.
 */
const { str, int, clip, UserError } = require('./util');
const { RoomCrypt, memberHints } = require('./roomcrypt');

const RELAY = () => (process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const NOTIFY = ['all', 'mentions', 'none'];
const SRV_OPS = { info: 'srv_info', category: 'srv_category', channel: 'srv_channel', role: 'srv_role', role_assign: 'srv_role_assign', overwrite: 'srv_overwrite', invite: 'srv_invite', join: 'srv_join', audit: 'room_audit' };
const MIN_BACKOFF = 5000, MAX_BACKOFF = 10 * 60000;

class Rooms {
    constructor(app, opts = {}) {
        this.app = app; this.list = null; this.dirty = new Set(); this.ws = null; this.live = false; this.liveTok = ''; this.retryAt = 0; this.backoff = MIN_BACKOFF; this.activeAt = 0;
        this.crypt = new RoomCrypt({ me: () => app.chat.me(), key: k => app.chat.key(k), get: (k, d) => app.chat.get(k, d), put: (k, v) => app.chat.put(k, v), keep: () => app.chat.keep(), device: () => app.chat.device(), sendPayload: (u, p, o) => app.chat.sendPayload(u, p, o), learn: u => app.chat.learn(u), get trust() { return app.chat.trust; } }, (a, b) => this.call(a, b));
        if (opts.timers !== false) { this.timer = setInterval(() => this.liveTick(), 15000); if (this.timer.unref) this.timer.unref(); }
    }
    call(a, body) { return this.app.comm.call(a, body || {}); }
    // ---------- lokaler Zustand (je Nexus-Konto) ----------
    acct() { const o = this.app.account && this.app.account.current(); return o ? o.account.vrc_id : ''; }
    st() { try { return JSON.parse(this.app.db.setting('rooms_state:' + this.acct(), '') || '{}'); } catch (e) { return {}; } }
    save(s) { this.app.db.setSetting('rooms_state:' + this.acct(), JSON.stringify(s)); }
    quiet() { const n = this.app.nsfw; return !!(n && (n.private || (typeof n.panicActive === 'function' && n.panicActive()))); }
    /** Liste mit Ungelesen/Erwähnung, Benachrichtigungs-Einstellung, Live-Zustand; im Privat-Modus ohne Themen-Vorschau */
    async rooms() {
        const s = this.st(); s.seen = s.seen || {}; s.notify = s.notify || {};
        const d = await this.call('rooms', { seen: s.seen });
        const quiet = this.quiet();
        let unread = 0, mention = false;
        for (const srv of d.servers) for (const c of srv.channels) {
            c.notify = NOTIFY.includes(s.notify[c.id]) ? s.notify[c.id] : 'all';
            if (!s.seen[c.id] && c.last_id) { s.seen[c.id] = c.last_id; c.unread = 0; }   // neu sichtbarer Kanal: nicht alles als ungelesen zählen
            if (c.notify === 'none') { c.unread = 0; c.mention = false; }
            if (c.notify === 'mentions' && !c.mention) c.unread = 0;
            if (quiet) c.topic = '';
            unread += c.unread; mention = mention || c.mention;
        }
        this.save(s);
        this.list = d; this.activeAt = Date.now();
        return Object.assign(d, { quiet, unread, mention, live: this.live, me: this.acct() });
    }
    seen(room, id) { const s = this.st(); s.seen = s.seen || {}; room = int(room); id = int(id); if (room > 0 && id > int(s.seen[room])) { s.seen[room] = id; this.save(s); } this.dirty.delete(room); return { ok: true }; }
    notify(room, mode) { if (!NOTIFY.includes(mode)) throw new UserError('Unbekannte Einstellung.'); const s = this.st(); s.notify = s.notify || {}; s.notify[int(room)] = mode; this.save(s); return { ok: true, notify: mode }; }
    /** Renderer fragt alle paar Sekunden lokal: hat Live etwas gemeldet? (ohne Live: der Renderer lädt selbst nach) */
    tick(room) { this.activeAt = Date.now(); this.liveTick(); const d = [...this.dirty]; const hit = this.dirty.has(int(room)); this.dirty.delete(int(room)); return { live: this.live, dirty: d, room: hit }; }
    // ---------- GhostNode Live (nur Kanal-IDs, nie Inhalte) ----------
    liveWanted() {
        if (process.env.NEXUS_NO_LIVE || typeof WebSocket !== 'function' || Date.now() - this.activeAt > 5 * 60000) return '';   // nur solange die Chaträume offen sind
        const o = this.app.account && this.app.account.current();
        return o && /^[0-9a-f]{64}$/.test(str(o.token)) ? o.token : '';
    }
    liveTick() {
        const tok = this.liveWanted();
        if (!tok || (this.ws && this.liveTok !== tok)) { this.liveClose(); if (!tok) return; }
        if (this.ws) { this.liveSubs(); return; }
        if (Date.now() < this.retryAt) return;
        let ws;
        try { ws = new WebSocket(RELAY().replace(/^http/, 'ws') + '/live/ws'); } catch (e) { this.retryAt = Date.now() + this.backoff; return; }
        this.ws = ws; this.liveTok = tok; this.subs = new Set();
        ws.onopen = () => { try { ws.send(JSON.stringify({ t: 'hello', token: tok, scope: 'rooms' })); } catch (e) { /* zu */ } };
        ws.onmessage = ev => { let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; } this.onLive(m); };
        const gone = () => { if (this.ws !== ws) return; this.ws = null; this.live = false; this.retryAt = Date.now() + this.backoff; this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF); };
        ws.onclose = gone; ws.onerror = gone;
    }
    onLive(m) {
        if (m.t === 'ready') { this.live = true; this.backoff = MIN_BACKOFF; this.liveSubs(); return; }
        if (m.t === 'room' && int(m.room) > 0) { this.dirty.add(int(m.room)); if (m.ev === 'revoked' && this.subs) this.subs.delete(int(m.room)); }
    }
    liveSubs() {
        if (!this.live || !this.ws || !this.list) return;
        for (const c of this.list.rooms || []) if (!this.subs.has(c.id) && this.subs.size < 50) { this.subs.add(c.id); try { this.ws.send(JSON.stringify({ t: 'sub', room: c.id })); } catch (e) { /* zu */ } }
    }
    liveClose() { const ws = this.ws; this.ws = null; this.live = false; if (ws) { try { ws.close(); } catch (e) { /* egal */ } } }
    stop() { clearInterval(this.timer); this.liveClose(); }
    // ---------- Aktionen für die Oberfläche ----------
    async action(act, input) {
        const i = input || {}, room = int(i.room);
        switch (act) {
            case 'rooms_list': return this.rooms();
            case 'rooms_seen': return this.seen(room, i.id);
            case 'rooms_notify': return this.notify(room, str(i.mode));
            case 'rooms_tick': return this.tick(room);
            case 'rooms_members': return this.call('room_members', { room });
            case 'rooms_pins': return this.call('room_pins', { room });
            case 'rooms_mod': return this.call('room_mod', { room, do: str(i.do), id: int(i.id), vrc_id: str(i.vrc_id), minutes: int(i.minutes), secs: int(i.secs), note: clip(i.note, 300), report: int(i.report), unverified: str(i.do) === 'queue' ? 1 : undefined });   // unverified: diese App kennzeichnet nicht bestätigte Meldungen
            case 'rooms_srv': {
                const a = SRV_OPS[str(i.op)];
                if (!a) throw new UserError('Unbekannte Aktion.');
                let data = {}; try { data = JSON.parse(str(i.data) || '{}'); } catch (e) { data = {}; }
                if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
                delete data.token; delete data.key;
                return this.call(a, data);
            }
            // 🔒
            case 'rooms_enc_history': return this.crypt.history(room, { before: int(i.before), quiet: this.quiet() });
            case 'rooms_enc_send': {
                const t = str(i.t) || 'msg';
                if (t === 'msg' && !str(i.text).trim()) throw new UserError('Leere Nachricht.');
                const r = await this.crypt.send(room, { t, text: str(i.text), ref: str(i.ref), reply: str(i.reply), emoji: str(i.emoji) });
                const hints = memberHints(r, 'können noch nicht mitlesen');
                return Object.assign(r, { hints, msg: hints.join(' ') });
            }
            case 'rooms_enc_delete': return this.call('enc_delete', { room, id: int(i.id) });
            case 'rooms_enc_report': return this.crypt.report(room, int(i.id), str(i.reason), str(i.category));
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Rooms, NOTIFY };
