'use strict';
/*
 * 🌐 Spielzeug-Fernsteuerung über die VRChat-User-ID (Nexus ↔ Nexus).
 *
 * Empfangen (Host): Andere dürfen meine Spielzeuge steuern, wenn ihre User-ID auf meiner Freigabeliste steht UND sie
 * einen gültigen Freischalt-Schlüssel mit „toys“ für genau diese ID mitschicken (Besitzer: kurzlebiger, selbst signierter Schlüssel).
 * Steuern (Partner): Befehle an eine User-ID schicken.
 *
 * Nichts einzutragen außer der User-ID – der Weg wird automatisch gewählt:
 *   lan  – Heimnetz: HTTP direkt an den PC des Partners (Suche per UDP-Rundruf nach der User-ID)
 *   web  – sonst über die GhostNode-Webseite (RELAY/toyrelay.php) als Briefkasten; lesen nur mit dem Briefkasten-Schlüssel des Empfängers
 *          8.0.20: läuft dort der Live-Dienst (Root-Server, /live/ws), dauerhaft per WebSocket in Echtzeit statt jede Sekunde
 *          abzufragen; ohne Live-Dienst (z. B. Plesk) oder bei Abbruch automatisch zurück zum Briefkasten
 * (Ein öffentlicher Dienst mit Kopplungscode ist noch eingebaut, aber in der Oberfläche aus.)
 *
 * Sicherheit: Höchststärke für Fernsteuerung, Befehle nur 60 s gültig + nur einmal (Nonce), Regler-Stärke fällt nach 15 s ohne
 * Lebenszeichen auf 0, Panik schaltet den Empfang aus.
 * 9.4: Jeder Befehl trägt eine Signatur mit einem Schlüssel je Partner-Paar: HMAC-SHA256(Schlüssel, ts|nonce|from|to|Befehl).
 *   Den Schlüssel erzeugt, wer empfängt, sobald jemand auf der Freigabeliste steht, und schickt ihn über den Ende-zu-Ende-
 *   verschlüsselten Nexus-Chat (chat.js, Steuer-Nachricht „toykey“) an genau diese Person. Im Heimnetz geht es alternativ mit
 *   einem einmaligen Kopplungscode, der am empfangenden PC angezeigt wird (ECDH wie lanlink.js). Ohne gültige Signatur wird
 *   nichts ausgeführt (nur „Stopp“ geht immer). Über GhostNode trägt der Server den Absender selbst ein (aus dem Konto-Token).
 *   Antworten sind ebenfalls signiert; eine Antwort von einem falschen „PC“ im WLAN wird verworfen.
 */
const crypto = require('crypto');
const http = require('http');
const dgram = require('dgram');
const { str, int, cut, arr, now, UserError } = require('./util');

const UIDRE = /^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/i;
const DEF = { recv_on: false, allow: [], max: 60, limit_min: 0, lan: true, web: true, pub: false, web_url: '', code: '', lan_port: 17872, t_uid: '', t_via: 'auto', t_addr: '', t_url: '', t_code: '' };
const VIAS = ['auto', 'lan', 'web', 'pub'];
const CMDS = ['ping', 'set', 'pattern', 'surprise', 'stop'];
const UDP_PORT = () => int(process.env.NEXUS_TOY_UDP) || 17873;
const RELAY = () => (process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const PUB = () => (process.env.NEXUS_NTFY_BASE || 'https://ntfy.sh').replace(/\/+$/, '');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const LL = require('./lanlink');
const OLDCLIENT = 'Partner muss VRC Nexus aktualisieren (ab 9.4 sind Fernsteuer-Befehle signiert).';
const NOKEY = 'Noch kein gemeinsamer Schlüssel – die empfangende Person muss dich auf ihre Freigabeliste setzen (der Schlüssel kommt dann automatisch über den Nexus-Chat, beide ab VRC Nexus 9.4) oder ihr koppelt im Heimnetz mit dem Code.';
const MAXAGE = 60000, FUTURE = 30000;
const lc = u => str(u).toLowerCase();
const cmdBase = m => 'nxt1|' + str(m.ts) + '|' + str(m.n) + '|' + lc(m.from) + '|' + lc(m.to) + '|' + str(m.p);
const ackBase = m => 'nxa1|' + str(m.ts) + '|' + str(m.n) + '|' + lc(m.from) + '|' + lc(m.to) + '|' + str(m.ap);
const mac = (k, base) => crypto.createHmac('sha256', k).update(base).digest('hex');
const macOk = (k, base, h) => /^[0-9a-f]{64}$/.test(str(h)) && crypto.timingSafeEqual(Buffer.from(mac(k, base), 'hex'), Buffer.from(str(h), 'hex'));
const code8 = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.randomBytes(8); let s = ''; for (let i = 0; i < 8; i++) s += a[b[i] % a.length] + (i === 3 ? '-' : ''); return s; };
const uidHash = u => sha('vrcnx-toy|' + str(u).toLowerCase());
/** 3.1.1: GhostNode prüft Verified 18+ serverseitig – das Konto-Token geht NUR an die GhostNode-Webseite, nie an eine fremde Relay-Adresse */
function relayBody(app, url, body) {
    const own = str(url).replace(/\/+$/, '') === RELAY();
    const acc = own && app.account ? app.account.current() : null;
    return JSON.stringify(acc ? Object.assign({ token: acc.token }, body) : body);
}
const topic = (u, code) => 'vrcnx_' + sha('topic|' + str(u).toLowerCase() + '|' + code).slice(0, 40);
const keyOf = code => crypto.createHash('sha256').update('key|vrcnx-toy|' + code).digest();
function enc(o, code) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(code), iv);
    const ct = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]);
    return 'NXE1.' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function dec(s, code) {
    if (!/^NXE1\./.test(str(s))) return null;
    try {
        const b = Buffer.from(str(s).slice(5), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', keyOf(code), b.subarray(0, 12));
        d.setAuthTag(b.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    } catch (e) { return null; }
}
const normUrl = u => { u = str(u).trim().replace(/\/+$/, ''); if (!u) return ''; if (!/^https?:\/\/[\w.\-]+(:\d+)?(\/[\w.\-~/]*)?$/.test(u)) throw new UserError('Webseiten-Adresse ungültig (z. B. https://deine-seite.de).'); return u.replace(/\/toyrelay\.php$/, ''); };
const newCode = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.randomBytes(12); let s = ''; for (let i = 0; i < 12; i++) s += a[b[i] % a.length] + (i % 4 === 3 && i < 11 ? '-' : ''); return s; };

class ToyRemote {
    constructor(app) {
        this.app = app; this.seen = new Map(); this.log = []; this.active = null;
        this.st = { lan: { ok: false, err: '' }, web: { ok: false, err: '', at: 0 }, pub: { ok: false, err: '' } };
        this.remoteLv = 0; this.remoteAt = 0;
        this.epoch = 0;   // steigt mit jedem Not-Stopp: ein Befehl, der davor begann, startet danach nichts mehr
        this.ctrl = { lv: 0, sentAt: 0, at: 0, ack: null, err: '', addr: '' };
        this.streams = new Map();
        this.live = null; this.liveOk = false; this.liveRetryAt = 0; this.liveBackoff = 5000; this.lastPollAt = 0;
        this.timer = setInterval(() => this.tick(), 1000); if (this.timer.unref) this.timer.unref();
        setTimeout(() => this.apply(), 1500).unref?.();
    }
    cfg() { try { return Object.assign({}, DEF, JSON.parse(this.app.db.setting('toyremote_cfg', '{}'))); } catch (e) { return Object.assign({}, DEF); } }
    myId() { return this.app.nsfw ? this.app.nsfw.myId() : ''; }
    allowed() { const a = this.app.nsfw && this.app.nsfw.access(); return !!(a && a.unlocked && a.features.includes('toys')); }
    saveCfg(c) {
        const n = this.cfg();
        const b = v => v === true || v === '1' || v === 'true';
        if (c.recv_on !== undefined && b(c.recv_on) && !n.recv_on) this.recvSince = Date.now();   // NSFW 3.0: Zeitlimit zählt ab Einschalten
        for (const k of ['recv_on', 'lan', 'web', 'pub']) if (c[k] !== undefined) n[k] = b(c[k]);
        if (c.limit_min !== undefined) n.limit_min = Math.max(0, Math.min(480, int(c.limit_min)));
        if (c.max !== undefined) n.max = Math.max(5, Math.min(100, int(c.max)));
        if (c.lan_port !== undefined) { const p = int(c.lan_port); if (p < 1024 || p > 65535) throw new UserError('Port 1024–65535.'); n.lan_port = p; }
        if (c.web_url !== undefined) n.web_url = normUrl(c.web_url);
        if (c.t_url !== undefined) n.t_url = normUrl(c.t_url);
        if (c.code !== undefined) n.code = cut(str(c.code).trim(), 60);
        if (c.t_code !== undefined) n.t_code = cut(str(c.t_code).trim(), 60);
        if (c.t_via !== undefined) n.t_via = VIAS.includes(str(c.t_via)) ? str(c.t_via) : 'auto';
        if (c.t_addr !== undefined) { const a = str(c.t_addr).trim(); if (a && !/^[\w.\-]+(:\d+)?$/.test(a)) throw new UserError('Adresse ungültig (z. B. 192.168.2.50 oder 192.168.2.50:17872).'); n.t_addr = a; }
        if (c.t_uid !== undefined) { const u = str(c.t_uid).trim().replace(/^.*\/(usr_[0-9a-f-]{36}).*$/i, '$1'); if (u && !UIDRE.test(u)) throw new UserError('Bitte eine VRChat-User-ID (usr_…) oder einen Profil-Link.'); n.t_uid = u; }
        if (c.allow !== undefined) {
            let l = c.allow;
            if (typeof l === 'string') l = l.trim().startsWith('[') ? JSON.parse(l) : l.split('\n').map(x => { const p = x.split('|').map(y => y.trim()); return { uid: p[0], name: p[1] }; });
            n.allow = arr(l).map(x => ({ uid: str(x.uid).trim().replace(/^.*\/(usr_[0-9a-f-]{36}).*$/i, '$1'), name: cut(str(x.name), 40) })).filter(x => UIDRE.test(x.uid)).slice(0, 30);
        }
        if (n.pub && n.recv_on && n.code.length < 8) n.code = newCode();
        if (!n.recv_on || !n.lan) this.lanCode = null;
        this.app.db.setSetting('toyremote_cfg', JSON.stringify(n));
        this.apply();
        if (c.allow !== undefined) setTimeout(() => this.syncKeys(true).catch(() => {}), 0);   // 9.4: Schlüssel für neue Partner gleich verschicken
        return n;
    }
    inboxKey() {
        const c = this.app.vrc && this.app.vrc.crypt;
        try { const k = c ? c.decrypt(this.app.db.setting('toyremote_inbox', '')) : this.app.db.setting('toyremote_inbox', ''); if (k && k.length >= 32) return k; } catch (e) { /* neu */ }
        const k = crypto.randomBytes(24).toString('hex');
        this.app.db.setSetting('toyremote_inbox', c ? c.encrypt(k) : k);
        return k;
    }
    // ---------- 9.4: Schlüssel je Partner-Paar ----------
    keys() {
        const c = this.app.vrc && this.app.vrc.crypt;
        let o = null;
        try { const raw = this.app.db.setting('toyremote_keys', ''); if (raw) o = JSON.parse(c ? c.decrypt(raw) : raw); } catch (e) { o = null; }
        o = o && typeof o === 'object' ? o : {};
        o.host = o.host || {}; o.ctl = o.ctl || {};
        return o;
    }
    saveKeys(o) { const c = this.app.vrc && this.app.vrc.crypt; const j = JSON.stringify(o); this.app.db.setSetting('toyremote_keys', c ? c.encrypt(j) : j); }
    keyBuf(e) { try { const b = e && Buffer.from(str(e.k), 'base64'); return b && b.length === 32 ? b : null; } catch (x) { return null; } }
    selfKey() { const o = this.keys(); if (!this.keyBuf({ k: o.self })) { o.self = crypto.randomBytes(32).toString('base64'); this.saveKeys(o); } return Buffer.from(o.self, 'base64'); }
    hostKey(uid) { return this.keyBuf(this.keys().host[lc(uid)]); }
    ctlKey(uid) { return lc(uid) === lc(this.myId()) ? this.selfKey() : this.keyBuf(this.keys().ctl[lc(uid)]); }
    /** Freigabeliste ↔ Schlüssel: neue Partner bekommen einen Schlüssel (über den E2E-Chat), entfernte verlieren ihn */
    async syncKeys(force) {
        if (this.keyBusy) { if (force) this.keyAgain = true; return; }
        if (!this.app.chat || !this.app.account || !this.app.account.current()) return;
        if (!force && Date.now() - (this.keySyncAt || 0) < 60000) return;
        this.keySyncAt = Date.now(); this.keyBusy = true;
        try {
            const o = this.keys(), allow = new Set(this.cfg().allow.map(a => lc(a.uid))), me = lc(this.myId());
            for (const uid of Object.keys(o.host)) if (!allow.has(uid)) {
                const e = o.host[uid]; delete o.host[uid]; this.saveKeys(o);
                if (e && e.sent && e.src === 'chat') this.app.chat.sendPayload(uid, { t: 'toykey', op: 'revoke', id: crypto.randomBytes(8).toString('hex'), at: Date.now(), conv: uid, kid: str(e.kid) }).catch(() => {});
            }
            if (!this.allowed()) return;
            for (const uid of allow) {
                if (uid === me) continue;
                let e = o.host[uid];
                if (!this.keyBuf(e)) { e = o.host[uid] = { k: crypto.randomBytes(32).toString('base64'), kid: crypto.randomBytes(6).toString('hex'), at: Date.now(), src: 'chat', sent: 0 }; this.saveKeys(o); }
                if (e.sent || (e.src === 'lan' && e.k)) continue;
                if (!force && Date.now() - (e.tried || 0) < 5 * 60000) continue;
                e.tried = Date.now();
                try {
                    await this.app.chat.sendPayload(uid, { t: 'toykey', op: 'grant', id: crypto.randomBytes(8).toString('hex'), at: Date.now(), conv: uid, k: e.k, kid: e.kid });
                    e.sent = Date.now(); e.err = '';
                } catch (x) { e.err = cut(str(x.message), 160); }
                const cur = this.keys(); if (cur.host[uid] && cur.host[uid].k === e.k) { cur.host[uid] = e; this.saveKeys(cur); }
            }
        } finally {
            this.keyBusy = false;
            if (this.keyAgain) { this.keyAgain = false; setTimeout(() => this.syncKeys(true).catch(() => {}), 0); }
        }
    }
    /** chat.js: entschlüsselte Steuer-Nachricht „toykey“ (Absender vom Chat geprüft) */
    onChatKey(from, p, mine) {
        from = lc(from); mine = lc(mine);
        const o = this.keys(), op = str(p.op);
        if (from === mine) {   // Abgleich von meinem anderen Gerät: dort wurde einem Partner ein Schlüssel gegeben/entzogen
            const peer = lc(p.conv);
            if (!UIDRE.test(peer) || peer === mine) return false;
            if (op === 'grant' && this.keyBuf({ k: p.k })) o.host[peer] = { k: str(p.k), kid: cut(str(p.kid), 20), at: Date.now(), src: 'chat', sent: Date.now() };
            else if (op === 'revoke' && o.host[peer] && (!p.kid || o.host[peer].kid === str(p.kid))) delete o.host[peer];
            else return false;
        } else {
            if (!UIDRE.test(from)) return false;
            if (op === 'grant' && this.keyBuf({ k: p.k })) { o.ctl[from] = { k: str(p.k), kid: cut(str(p.kid), 20), at: Date.now(), src: 'chat' }; this.note(from, '\uE028 Schlüssel erhalten – du darfst steuern'); }
            else if (op === 'revoke' && o.ctl[from] && (!p.kid || o.ctl[from].kid === str(p.kid))) delete o.ctl[from];
            else return false;
        }
        this.saveKeys(o);
        return true;
    }
    signCmd(m, key) { m.p = JSON.stringify({ c: m.c, a: m.a || {} }); m.h = mac(key, cmdBase(m)); return m; }
    signAck(to, n, r) {
        const me = this.myId(), key = lc(to) === lc(me) ? this.selfKey() : this.hostKey(to);
        const o = { from: me, to, n, ts: Date.now(), ap: JSON.stringify({ ok: !!r.ok, msg: str(r.msg), lv: int(r.lv) }) };
        if (key) o.h = mac(key, ackBase(o));
        return o;
    }
    /** Antwort des Empfängers echt? (alte Empfänger ohne Signatur nur, solange es keinen Schlüssel gibt) */
    ackOk(o, host) {
        const key = this.ctlKey(host);
        if (!o.h) return !key;
        if (!key || lc(o.from) !== lc(host)) return false;
        return macOk(key, ackBase(o), o.h);
    }
    note(who, txt) { this.log.unshift({ t: now(), who: cut(who, 40), txt: cut(txt, 120) }); this.log.length = Math.min(this.log.length, 25); }

    // ---------- Empfangen ----------
    apply() {
        const c = this.cfg(), on = c.recv_on && this.allowed() && !!this.myId();
        this.lan(on && c.lan ? c.lan_port : 0);
        const codes = new Set();
        if (on && c.pub && c.code) codes.add(c.code);
        if (this.ctrlActive() && this.cfg().t_via === 'pub' && c.t_code) codes.add(c.t_code);
        for (const [code, s] of this.streams) if (!codes.has(code) || s.uid !== this.myId()) { s.abort.abort(); this.streams.delete(code); }
        for (const code of codes) if (!this.streams.has(code)) this.listenPub(code);
        if (!(on && c.pub)) this.st.pub = { ok: false, err: '' };
        if (!(on && c.web)) this.st.web = { ok: false, err: '', at: 0 };
    }
    lan(port) {
        if (this.srv && this.srvPort === port) return;
        if (this.srv) { this.srv.close(); this.srv = null; }
        if (this.udp) { try { this.udp.close(); } catch (e) { /* zu */ } this.udp = null; }
        this.srvPort = port; this.st.lan = { ok: false, err: '' };
        if (!port) return;
        const host = process.env.NEXUS_REMOTE_HOST || '0.0.0.0';
        this.srv = http.createServer(async (req, res) => {
            const out = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
            if (req.method !== 'POST' || (req.url !== '/toy' && req.url !== '/toy/pair')) return out(404, { error: 'nicht hier' });
            let raw = '';
            for await (const ch of req) { raw += ch; if (raw.length > 8000) return out(413, { error: 'zu groß' }); }
            let m;
            try { m = JSON.parse(raw); } catch (e) { return out(400, { error: 'JSON erwartet' }); }
            if (req.url === '/toy/pair') { try { return out(200, this.lanPairAccept(m)); } catch (e) { return out(e instanceof UserError ? 403 : 400, { error: e.message }); } }
            try { const r = await this.receive(m, 'lan'); out(200, Object.assign(r, this.signAck(m.from, m.n, r))); } catch (e) { out(e instanceof UserError ? 403 : 400, { error: e.message }); }
        });
        this.srv.on('error', e => { this.st.lan = { ok: false, err: e.code === 'EADDRINUSE' ? 'Port ' + port + ' belegt' : e.message }; });
        this.srv.listen(port, host, () => { this.st.lan = { ok: true, err: '' }; });
        // Suche im Heimnetz: „wer hat User-ID X?“ → Antwort mit Port
        try {
            const u = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            u.on('message', (m, ri) => { try { const q = JSON.parse(m.toString()); if (q.q === 'vrcnx-toy' && q.h === uidHash(this.myId())) u.send(JSON.stringify({ a: 'vrcnx-toy', h: q.h, port }), ri.port, ri.address); } catch (e) { /* Müll */ } });
            u.on('error', () => {});
            u.bind(UDP_PORT(), host);
            this.udp = u;
        } catch (e) { /* ohne Suche */ }
    }
    // ---------- 8.0.20 Live-Dienst (WebSocket) ----------
    /** Live nur zum eigenen GhostNode-Server (dorthin geht auch das Konto-Token) und nur, wenn Empfang oder Steuern übers Internet läuft */
    liveWanted() {
        if (process.env.NEXUS_NO_LIVE || typeof WebSocket !== 'function') return '';
        const c = this.cfg(), host = c.recv_on && c.web && this.allowed(), ctl = (this.ctrlActive() && this.ctrl.via === 'web') || (c.t_via === 'web' && UIDRE.test(c.t_uid) && this.allowed());
        const url = ((host ? c.web_url : c.t_url) || RELAY()).replace(/\/+$/, '');
        const acc = this.app.account ? this.app.account.current() : null;
        return (host || ctl) && url === RELAY() && acc && acc.token ? acc.token : '';
    }
    liveTick() {
        const tok = this.liveWanted();
        if (!tok || (this.live && this.live.tok !== tok)) { if (this.live) this.liveClose(); if (!tok) return; }
        if (this.live || Date.now() < this.liveRetryAt) return;
        let ws;
        try { ws = new WebSocket(RELAY().replace(/^http/, 'ws') + '/live/ws'); } catch (e) { this.liveRetryAt = Date.now() + this.liveBackoff; return; }
        const L = this.live = { ws, tok };
        ws.onopen = () => { try { ws.send(JSON.stringify({ t: 'hello', token: tok })); } catch (e) { /* zu */ } };
        ws.onmessage = ev => {
            if (this.live !== L) return;   // alte Verbindung: nichts mehr ausführen
            let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; }
            if (m.t === 'ready') { this.liveOk = true; this.liveSendOk = m.send !== false; this.liveBackoff = 5000; if (this.cfg().recv_on) this.st.web = { ok: true, err: '', at: Date.now(), live: true }; return; }
            if (m.t === 'msg') { let o; try { o = JSON.parse(str(m.msg)); } catch (e) { return; } if (o && typeof o === 'object' && UIDRE.test(str(m.from))) o.from = str(m.from); this.dispatch(o, 'web').catch(() => {}); return; }   // 9.4: Absender vom Live-Dienst
            if (m.t === 'error' && !this.liveOk) this.st.web = Object.assign({}, this.st.web, { live: false });
        };
        const gone = () => {
            if (this.live !== L) return;
            this.live = null; this.liveOk = false;
            this.liveRetryAt = Date.now() + this.liveBackoff; this.liveBackoff = Math.min(this.liveBackoff * 2, 60000);
            if (this.st.web.live) this.st.web = Object.assign({}, this.st.web, { live: false });
        };
        // 4003 nach „ready“ = die Webseite hat die Freigabe entzogen: wie beim Briefkasten sofort anhalten. Vor „ready“ heißt 4003 auch
        // „Webseite nicht erreichbar“ oder „zu viele Verbindungen“ – eine echte Verweigerung sieht dann die Briefkasten-Abfrage
        ws.onclose = ev => { const denied = this.live === L && this.liveOk && ev && ev.code === 4003 && this.cfg().recv_on; gone(); if (denied) this.webDeny().catch(() => {}); };
        ws.onerror = gone;
    }
    liveClose() { const L = this.live; this.live = null; this.liveOk = false; if (L) { try { L.ws.close(); } catch (e) { /* egal */ } } }
    /** über den Live-Dienst schicken (true) – sonst false, dann geht es über den Briefkasten */
    liveSend(url, to, msg) {
        if (!this.liveOk || !this.liveSendOk || !this.live || str(url).replace(/\/+$/, '') !== RELAY()) return false;
        try { this.live.ws.send(JSON.stringify({ t: 'send', to: uidHash(to), msg })); return true; } catch (e) { return false; }
    }

    async pollWeb() {
        // Live verbunden: Nachrichten kommen sofort – den Briefkasten nur noch alle 20 s zur Sicherheit leeren
        if (this.liveOk && Date.now() - this.lastPollAt < 20000) return;
        this.lastPollAt = Date.now();
        const c = this.cfg(), host = c.recv_on && c.web && this.allowed(), ctl = this.ctrlActive() && this.ctrl.via === 'web';
        if (!host && !ctl) return;
        const url = (host ? c.web_url : c.t_url) || RELAY();
        if (!url || !this.myId()) { if (host) this.st.web = { ok: false, err: 'Webseiten-Adresse fehlt', at: 0 }; return; }
        if (this.webBusy) return; this.webBusy = true;
        try {
            const r = await fetch(url + '/toyrelay.php?a=poll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: relayBody(this.app, url, { to: uidHash(this.myId()), key: this.inboxKey() }), signal: AbortSignal.timeout(8000) });
            const lesen = require('./servers').readJson(r, 'toyrelay.php');
            if (host && (r.status === 401 || r.status === 403)) {
                // Kein Entzug: der Briefkasten gehört einer anderen Installation (zweiter PC). Antwort höchstens 1 s abwarten, sonst anhalten.
                const x = await Promise.race([lesen.catch(() => null), new Promise(f => { const t = setTimeout(f, 1000, null); if (t.unref) t.unref(); })]);
                if (!x || !/anderen App-Installation/.test(str(x.error))) await this.webDeny(); else this.webDenied = false;   // Konto und Freigabe gelten
            }
            const d = await lesen;
            if (d.error) throw new Error(d.error);
            if (r.ok !== false) this.webDenied = false;
            if (host) this.st.web = { ok: true, err: '', at: Date.now() };
            // 9.4: der Server trägt den Absender ein (im Text oder als {from, msg})
            for (const m of arr(d.msgs)) { try { const o = m && typeof m === 'object' ? Object.assign(JSON.parse(str(m.msg)), UIDRE.test(str(m.from)) ? { from: str(m.from) } : {}) : JSON.parse(m); await this.dispatch(o, 'web'); } catch (e) { /* ungültig */ } }
        } catch (e) { if (host) this.st.web = { ok: false, err: e.message === 'fetch failed' ? 'Webseite nicht erreichbar' : e.message, at: 0 }; } finally { this.webBusy = false; }
    }
    /**
     * Die Webseite verweigert den Zugang (Freigabe weg, gesperrt, Not-Aus, Sitzung ungültig): ein „Stopp“ käme nicht mehr an –
     * deshalb einmal alles anhalten. Erst nach einer erfolgreichen Abfrage zählt die nächste Verweigerung wieder;
     * wirft das Anhalten selbst einen Fehler, versucht es die nächste Abfrage erneut.
     */
    async webDeny() {
        if (this.webDenied) return;
        this.webDenied = true; this.epoch++; this.remoteLv = 0; this.active = null;
        // Live-Verbindung schließen (der Neuaufbau fragt die Webseite frisch) und den Kontostand sofort neu holen:
        // ist die Freigabe wirklich weg, sperrt allowed() danach auch Heimnetz und ntfy
        this.liveClose(); this.liveRetryAt = Date.now() + 5000;
        const a = this.app.account; if (a && a.refresh) Promise.resolve().then(() => a.refresh(true)).catch(() => {});
        const t = this.app.toys;
        if (t) {
            t.pat = null;
            try { if (t.scenes) t.scenes.stop(); } catch (e) { /* Stopp nie aufhalten */ }
            try { await t.stopAll(); } catch (e) { this.webDenied = false; }
        }
        this.note('Webseite', '\uE02B Zugang verweigert – alles gestoppt');
    }
    async listenPub(code) {
        const ab = new AbortController(), uid = this.myId(), t = topic(uid, code);
        this.streams.set(code, { abort: ab, uid });
        const run = async () => {
            while (!ab.signal.aborted) {
                try {
                    const r = await fetch(PUB() + '/' + t + '/json', { signal: ab.signal });
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    if (code === this.cfg().code) this.st.pub = { ok: true, err: '' };
                    let buf = '';
                    for await (const ch of r.body) {
                        buf += Buffer.from(ch).toString('utf8');
                        let i;
                        while ((i = buf.indexOf('\n')) >= 0) {
                            const line = buf.slice(0, i); buf = buf.slice(i + 1);
                            try { const ev = JSON.parse(line); if (ev.event === 'message') { const o = dec(ev.message, code); if (o) await this.dispatch(o, 'pub').catch(() => {}); } } catch (e) { /* Zeile kaputt */ }
                        }
                    }
                } catch (e) { if (ab.signal.aborted) return; if (code === this.cfg().code) this.st.pub = { ok: false, err: e.message }; }
                await new Promise(r => setTimeout(r, 3000));
            }
        };
        run();
    }
    async dispatch(o, via) {
        if (o && o.ack) {
            if (lc(o.to) !== lc(this.myId())) return;
            if (!this.ackOk(o, this.cfg().t_uid)) return;   // 9.4: nur echte Antworten des Partners
            let a = o; if (o.ap) { try { a = JSON.parse(str(o.ap)); } catch (e) { return; } }
            this.ctrl.ack = { at: Date.now(), ok: !!a.ok, msg: cut(str(a.msg), 160), lv: int(a.lv), via };
            return;
        }
        const r = await this.receive(o, via).catch(e => ({ ok: false, msg: e.message }));
        if (o && UIDRE.test(str(o.from)) && lc(o.to) === lc(this.myId())) this.reply(o.from, via, Object.assign({ ack: 1, ok: !!r.ok, msg: str(r.msg), lv: int(r.lv) }, this.signAck(o.from, o.n, r))).catch(() => {});
    }
    async reply(to, via, o) {
        const c = this.cfg();
        if (via === 'web' && this.liveSend(c.web_url || RELAY(), to, JSON.stringify(o))) return;
        if (via === 'web') await fetch((c.web_url || RELAY()) + '/toyrelay.php?a=send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: relayBody(this.app, c.web_url || RELAY(), { to: uidHash(to), msg: JSON.stringify(o) }), signal: AbortSignal.timeout(8000) });
        if (via === 'pub' && c.code) await fetch(PUB() + '/' + topic(to, c.code), { method: 'POST', body: enc(o, c.code), signal: AbortSignal.timeout(8000) });
    }
    /** Befehl prüfen und ausführen */
    async receive(m, via) {
        const c = this.cfg(), me = this.myId(), epoch = this.epoch;
        if (!c.recv_on || !c[via]) throw new UserError('Fernsteuerung ist hier aus.');
        if (!this.allowed()) throw new UserError('Spielzeug ist hier nicht freigeschaltet.');
        if (!m || m.v !== 1 || !me || str(m.to).toLowerCase() !== me.toLowerCase()) throw new UserError('Falsche Empfänger-ID.');
        const from = str(m.from), self = from.toLowerCase() === me.toLowerCase();
        if (!self && this.app.safety && this.app.safety.isBlocked(from)) { this.note(from, '\uE024 auf deiner Sperrliste'); throw new UserError('Du stehst nicht auf der Freigabeliste.'); }   // 8.2: Sperrliste geht immer vor
        const who = self ? { uid: me, name: 'Du (Selbsttest)' } : c.allow.find(a => a.uid.toLowerCase() === from.toLowerCase());
        if (!who) { this.note(from, '\uE024 nicht auf der Freigabeliste'); throw new UserError('Du stehst nicht auf der Freigabeliste.'); }
        // 9.4: Signatur mit dem Schlüssel dieses Partner-Paares – ohne Signatur nur „Stopp“
        let cmd = str(m.c), a = m.a || {};
        const key = m.h ? (self ? this.selfKey() : this.hostKey(from)) : null;
        if (!m.h || (!key && cmd === 'stop')) {   // signiertes „Stopp“ ohne Schlüssel zählt wie ein unsigniertes
            if (cmd !== 'stop') { this.note(who.name || from, '\uE024 ohne Signatur (alte Version)'); throw new UserError(OLDCLIENT); }
            a = {};
        } else {
            if (!key) { this.note(who.name || from, '\uE024 noch kein Schlüssel'); this.syncKeys(true).catch(() => {}); throw new UserError(NOKEY); }
            if (!macOk(key, cmdBase(m), m.h)) { this.note(who.name || from, '\uE024 Signatur falsch'); throw new UserError('Befehl nicht echt (Signatur falsch).'); }
            let pl; try { pl = JSON.parse(str(m.p)); } catch (e) { pl = null; }
            if (!pl || typeof pl !== 'object') throw new UserError('Befehl unlesbar.');
            cmd = str(pl.c); a = pl.a && typeof pl.a === 'object' ? pl.a : {};
        }
        const age = Date.now() - Number(m.ts);
        if (!(age > -FUTURE && age < MAXAGE)) throw new UserError('Befehl zu alt (Uhrzeit prüfen).');
        const nonce = str(m.n);
        if (!/^[0-9a-f]{16,40}$/.test(nonce) || this.seen.has(nonce)) throw new UserError('Befehl doppelt.');
        // seit 3.0: Absender muss „Verified 18+“ mit NSFW an sein – geprüft über GhostNode (nicht mehr per NXK1)
        let peerOk = self;
        if (!self && cmd !== 'stop') { try { peerOk = await this.app.account.peer(from); } catch (e) { this.note(who.name || from, '\uE024 ' + e.message); throw new UserError('Freigabe nicht prüfbar: ' + e.message); } }
        if (!peerOk && cmd !== 'stop') {   // „Stopp“ von der Freigabeliste wartet nie auf die Webseite
            this.note(who.name || from, '\uE024 ohne Verified 18+ / NSFW'); throw new UserError('Absender hat keine NSFW-Freigabe (Verified 18+).'); }
        // Während der Freigabe-Prüfung kann Panik/Safeword/Verweigerung gekommen sein: dann startet hier nichts mehr („Stopp“ geht immer)
        const jetzt = this.cfg();
        if (cmd !== 'stop' && (epoch !== this.epoch || !jetzt.recv_on || !jetzt[via] || !this.allowed())) throw new UserError('Inzwischen gestoppt.');
        if (cmd !== 'stop' && this.seen.has(nonce)) throw new UserError('Befehl doppelt.');
        this.seen.set(nonce, Date.now());
        if (this.seen.size > 2000) for (const [k, t] of this.seen) if (Date.now() - t > 120000) this.seen.delete(k);
        // 9.4: gemeinsame 18+-Grenzen (18+-Zentrale): Fernsteuerung an + Einverständnis, Stärke nie über der Fernsteuer-Grenze – „Stopp“ geht immer
        const hub = this.app.nsfwhub, hg = hub && cmd !== 'stop' ? hub.gate('remote') : { ok: true };
        if (!hg.ok) { this.note(who.name || from, '\uE024 ' + hg.text); throw new UserError(hg.text); }
        const max = Math.min(c.max, hub ? Math.round(hub.cap('remote') * 100) : 100);
        const name = who.name || from, t = this.app.toys, cap = max / 100;
        if (!CMDS.includes(cmd)) throw new UserError('Unbekannter Befehl.');
        if (!this.active || this.active.uid !== from || Date.now() - this.active.at > 120000) this.note(name, '\uE013 verbunden über ' + via);
        this.active = { uid: from, name, at: Date.now(), via };
        const lvNow = () => Math.round(Math.max(0, ...[...t.level.values(), 0]) * 100);
        if (cmd === 'ping') return { ok: true, msg: '✔ verbunden mit ' + (this.app.vrc.account() || {}).display_name + ' · ' + t.devices.size + ' Gerät(e) · max. ' + max + ' %', lv: lvNow() };
        if (!t.ws || !t.devices.size) throw new UserError('Beim Empfänger ist kein Spielzeug verbunden.');
        if (cmd === 'stop') { this.epoch++; t.pat = null; this.remoteLv = 0; await t.set('all', 0); this.note(name, '⏹ gestoppt'); return { ok: true, msg: '⏹ gestoppt', lv: 0 }; }
        if (cmd === 'set') {
            const lv = Math.max(0, Math.min(1, Number(a.lv) || 0)) * cap;
            this.remoteLv = lv; this.remoteAt = Date.now();
            await t.set('all', lv);
            return { ok: true, msg: 'Stärke ' + Math.round(lv * 100) + ' %', lv: Math.round(lv * 100) };
        }
        if (cmd === 'pattern') {
            const p = t.startPattern({ id: a.id, speed: a.speed, strength: Math.min(max, int(a.strength) || 60), seconds: Math.max(10, Math.min(600, int(a.seconds) || 300)) });
            this.note(name, '🌊 Muster ' + p.id); return { ok: true, msg: 'Muster läuft (max. ' + max + ' %)', lv: lvNow() };
        }
        if (cmd === 'surprise') { const s = t.surprise(); t.pat.strength = Math.min(t.pat.strength, cap); this.note(name, '🎁 Überraschung'); return { ok: true, msg: '🎁 Überraschung (' + s + ' s)', lv: lvNow() }; }
        throw new UserError('Unbekannter Befehl.');
    }
    tick() {
        // NSFW 3.0: Zeitlimit für den Empfang
        const lc = this.cfg();
        if (lc.recv_on && !this.recvSince) this.recvSince = Date.now();
        if (lc.recv_on && lc.limit_min > 0 && this.recvSince && Date.now() - this.recvSince > lc.limit_min * 60000) {
            this.epoch++; this.saveCfg({ recv_on: '0' }); this.remoteLv = 0; if (this.app.toys) this.app.toys.stopAll().catch(() => {});
            this.note('Zeitlimit', '\uE02B ' + lc.limit_min + ' min vorbei – Empfang aus');
        }
        // Regler vom Partner ohne Lebenszeichen → aus
        if (this.remoteLv > 0 && Date.now() - this.remoteAt > 15000 && this.app.toys) { this.remoteLv = 0; this.app.toys.set('all', 0).catch(() => {}); this.note(this.active ? this.active.name : '?', '\uE02B kein Signal mehr → aus'); }
        // eigener Regler: Lebenszeichen alle 5 s
        if (this.ctrl.lv > 0 && this.ctrlActive() && Date.now() - this.ctrl.sentAt > 5000) this.send('set', { lv: this.ctrl.lv }).catch(e => { this.ctrl.err = e.message; });
        this.liveTick();
        this.pollWeb();
        if (this.cfg().recv_on || this.ctrlActive()) this.syncKeys().catch(() => {});   // 9.4
        if (this.pubCheckAt === undefined || Date.now() - this.pubCheckAt > 10000) { this.pubCheckAt = Date.now(); this.apply(); }
    }
    panic() { this.epoch++; const c = this.cfg(); this.ctrl.lv = 0; this.remoteLv = 0; this.lanCode = null; if (c.recv_on) { this.saveCfg({ recv_on: false }); this.note('Panik', '\uE01E Empfang ausgeschaltet'); } }

    // ---------- 9.4: Heimnetz-Kopplung mit einmaligem Code (am empfangenden PC angezeigt) ----------
    lanCodeNew() { this.lanCode = { code: code8(), exp: Date.now() + 10 * 60000, fails: [] }; return this.lanCode.code; }
    /** Empfänger: Kopplungsanfrage prüfen (Code, Freigabeliste), Schlüssel aushandeln */
    lanPairAccept(b) {
        const me = this.myId(), from = lc(b && b.from), L = this.lanCode;
        if (!b || b.v !== 2 || !UIDRE.test(from) || lc(b.to) !== lc(me)) throw new UserError('Falsche Empfänger-ID.');
        if (!L || Date.now() > L.exp) throw new UserError('Kein Kopplungscode aktiv – am empfangenden PC „Heimnetz-Kopplung“ öffnen.');
        L.fails = L.fails.filter(t => Date.now() - t < 600000);
        if (L.fails.length >= 5) { this.lanCode = null; throw new UserError('Zu viele falsche Codes – neuen Code erzeugen.'); }
        if (!this.cfg().allow.some(a => lc(a.uid) === from)) { this.note(from, '\uE024 Kopplung: nicht auf der Freigabeliste'); throw new UserError('Du stehst nicht auf der Freigabeliste.'); }
        const label = 'nxt1-pair|' + from + '|' + lc(me) + '|';
        const want = LL.proofOf(L.code, label, str(b.epub));
        if (!/^[0-9a-f]{64}$/.test(str(b.proof)) || !crypto.timingSafeEqual(Buffer.from(want, 'hex'), Buffer.from(str(b.proof), 'hex'))) { L.fails.push(Date.now()); throw new UserError('Falscher Code.'); }
        const e = LL.ecdh();
        let key;
        try { key = LL.pairKey(e.secret(b.epub), L.code, 'nxt1', 'nxt1-key|' + from + '|' + lc(me) + '|' + str(b.epub) + '|' + e.pub); } catch (x) { throw new UserError('Kopplung fehlgeschlagen.'); }
        const o = this.keys(); o.host[from] = { k: key.toString('base64'), kid: crypto.randomBytes(6).toString('hex'), at: Date.now(), src: 'lan', sent: Date.now() }; this.saveKeys(o);
        this.lanCode = null;
        const name = cut(str((this.app.vrc.account() || {}).display_name), 40);
        this.note(from, '\uE028 im Heimnetz gekoppelt');
        return { v: 2, epub: e.pub, box: LL.seal(LL.subKeys(key).enc, 'tpair|' + from, JSON.stringify({ ok: true, name })) };
    }
    /** Steuernde Seite: mit dem Code vom Partner-PC koppeln */
    async lanPair(code) {
        const c = this.cfg(), me = this.myId();
        code = str(code).trim().toLowerCase();
        if (!me) throw new UserError('Erst bei VRChat anmelden.');
        if (!UIDRE.test(c.t_uid)) throw new UserError('Erst die User-ID des Partners eintragen.');
        if (!/^[a-z0-9]{4}-?[a-z0-9]{4}$/.test(code)) throw new UserError('Bitte den Code vom PC deines Partners eingeben (z. B. abcd-2345).');
        if (code.length === 8) code = code.slice(0, 4) + '-' + code.slice(4);
        let addr = c.t_addr || this.ctrl.addr || await this.discover(c.t_uid);
        if (!addr) throw new UserError('Im Heimnetz nicht gefunden – Adresse eintragen oder dort „Fernsteuerung empfangen“ + Heimnetz einschalten.');
        if (!/:\d+$/.test(addr)) addr += ':17872';
        const e = LL.ecdh(), label = 'nxt1-pair|' + lc(me) + '|' + lc(c.t_uid) + '|';
        let r, d;
        try { r = await fetch('http://' + addr + '/toy/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 2, from: me, to: c.t_uid, epub: e.pub, proof: LL.proofOf(code, label, e.pub) }), signal: AbortSignal.timeout(6000) }); d = await r.json().catch(() => ({})); }
        catch (x) { throw new UserError('Nicht erreichbar (' + addr + ').'); }
        if (!r.ok || d.error) throw new UserError(str(d.error) || 'Fehler ' + r.status);
        let key, info;
        try { key = LL.pairKey(e.secret(d.epub), code, 'nxt1', 'nxt1-key|' + lc(me) + '|' + lc(c.t_uid) + '|' + e.pub + '|' + str(d.epub)); info = JSON.parse(LL.open(LL.subKeys(key).enc, 'tpair|' + lc(me), d.box).toString('utf8')); }
        catch (x) { throw new UserError('Kopplung nicht bestätigt – Code prüfen.'); }
        const o = this.keys(); o.ctl[lc(c.t_uid)] = { k: key.toString('base64'), at: Date.now(), src: 'lan' }; this.saveKeys(o);
        this.ctrl.addr = addr;
        return { msg: '\uE028 Gekoppelt' + (info.name ? ' mit ' + info.name : '') + ' – du kannst jetzt steuern.' };
    }

    // ---------- Steuern ----------
    ctrlActive() { return Date.now() - this.ctrl.at < 180000; }
    async discover(uid) {
        const sock = dgram.createSocket('udp4');
        const h = uidHash(uid);
        return await new Promise(resolve => {
            const done = v => { clearTimeout(to); try { sock.close(); } catch (e) { /* zu */ } resolve(v); };
            const to = setTimeout(() => done(''), 1500);
            sock.on('message', (m, ri) => { try { const r = JSON.parse(m.toString()); if (r.a === 'vrcnx-toy' && r.h === h) done(ri.address + ':' + int(r.port)); } catch (e) { /* weiter */ } });
            sock.on('error', () => done(''));
            sock.bind(0, () => {
                try { sock.setBroadcast(true); } catch (e) { /* ohne */ }
                const q = Buffer.from(JSON.stringify({ q: 'vrcnx-toy', h }));
                for (const ip of ['255.255.255.255', '127.0.0.1']) sock.send(q, UDP_PORT(), ip, () => {});
            });
        });
    }
    async send(cmd, a) {
        if (!CMDS.includes(cmd)) throw new UserError('Unbekannter Befehl.');
        const c = this.cfg(), me = this.myId();
        if (!me) throw new UserError('Erst bei VRChat anmelden.');
        if (!UIDRE.test(c.t_uid)) throw new UserError('Erst die User-ID des Partners eintragen.');
        const self = c.t_uid.toLowerCase() === me.toLowerCase();   // Selbsttest: immer direkt auf diesem PC
        // 9.4: signiert mit dem Schlüssel, den die Gegenseite (über den E2E-Chat oder die Heimnetz-Kopplung) gegeben hat
        const key = this.ctlKey(c.t_uid);
        if (!key) {
            if (this.app.chat && this.app.account && this.app.account.current() && Date.now() - (this.chatKick || 0) > 30000) { this.chatKick = Date.now(); this.app.chat.poll().catch(() => {}); }
            throw new UserError(NOKEY);
        }
        const m = this.signCmd({ v: 1, s: 2, from: me, to: c.t_uid, ts: Date.now(), n: crypto.randomBytes(10).toString('hex'), c: cmd, a: a || {} }, key);
        this.ctrl.at = Date.now(); this.ctrl.sentAt = Date.now(); this.ctrl.err = '';
        if (cmd === 'set') this.ctrl.lv = Math.max(0, Math.min(1, Number(a && a.lv) || 0));
        if (cmd === 'stop') this.ctrl.lv = 0;
        let via = self ? 'lan' : c.t_via;
        if (self) { this.ctrl.via = 'lan'; if (!c.recv_on || !c.lan) throw new UserError('Selbsttest: erst oben „Fernsteuerung empfangen“ einschalten.'); this.ctrl.addr = '127.0.0.1:' + c.lan_port; }
        else if (via === 'auto') {
            if (this.ctrl.uid !== c.t_uid || !this.ctrl.via || Date.now() - (this.ctrl.foundAt || 0) > 120000) {
                this.ctrl.uid = c.t_uid; this.ctrl.foundAt = Date.now();
                this.ctrl.addr = c.t_addr || await this.discover(c.t_uid);
                this.ctrl.via = this.ctrl.addr ? 'lan' : 'web';
            }
            via = this.ctrl.via;
        } else this.ctrl.via = via;
        if (via === 'lan') {
            let addr = c.t_addr || this.ctrl.addr;
            if (!addr) { addr = await this.discover(c.t_uid); if (!addr) throw new UserError('Im Heimnetz nicht gefunden – läuft dort VRC Nexus mit „Fernsteuerung empfangen“?'); this.ctrl.addr = addr; }
            if (!/:\d+$/.test(addr)) addr += ':17872';
            let r;
            try { r = await fetch('http://' + addr + '/toy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m), signal: AbortSignal.timeout(5000) }); }
            catch (e) { this.ctrl.addr = ''; this.ctrl.via = ''; throw new UserError('Nicht erreichbar (' + addr + ') – nochmal versuchen, dann geht es über die Webseite.'); }
            const d = await r.json().catch(() => ({}));
            if (!d.error && !this.ackOk(d, c.t_uid)) { this.ctrl.addr = ''; this.ctrl.via = ''; throw new UserError('Antwort nicht echt – das war nicht der PC deines Partners. Nochmal versuchen.'); }   // 9.4: UDP-Suche ist nur ein Hinweis
            this.ctrl.ack = { at: Date.now(), ok: !d.error, msg: d.error || d.msg || '', lv: int(d.lv), via: 'lan' };
            if (d.error) throw new UserError(d.error);
            return Object.assign({ sent: true }, d);
        }
        if (via === 'web') {
            if (this.liveSend(c.t_url || RELAY(), c.t_uid, JSON.stringify(m))) return { sent: true, live: true, msg: 'gesendet (Internet, live)' };
            const r = await fetch((c.t_url || RELAY()) + '/toyrelay.php?a=send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: relayBody(this.app, c.t_url || RELAY(), { to: uidHash(c.t_uid), msg: JSON.stringify(m) }), signal: AbortSignal.timeout(8000) }).catch(e => { throw new UserError('Webseite nicht erreichbar' + (e.message === 'fetch failed' ? '' : ': ' + e.message) + '.'); });
            const d = await require('./servers').readJson(r, 'toyrelay.php');
            if (d.error) throw new UserError(d.error);
            this.pollWeb();
            return { sent: true, msg: 'gesendet (Internet) – Antwort kommt gleich' };
        }
        if (!c.t_code || c.t_code.length < 8) throw new UserError('Kopplungscode fehlt (bekommst du vom Partner).');
        this.apply();
        const r = await fetch(PUB() + '/' + topic(c.t_uid, c.t_code), { method: 'POST', body: enc(m, c.t_code), signal: AbortSignal.timeout(8000) }).catch(e => { throw new UserError('Dienst nicht erreichbar: ' + e.message); });
        if (!r.ok) throw new UserError('Dienst: HTTP ' + r.status + (r.status === 429 ? ' (zu viele Befehle – kurz warten)' : ''));
        return { sent: true, msg: 'gesendet – Antwort kommt verschlüsselt zurück' };
    }

    status() {
        const c = this.cfg();
        const k = this.keys(), now_ = Date.now();
        const keys = c.allow.map(a => { const e = k.host[lc(a.uid)]; return { uid: a.uid, name: a.name, state: !e ? 'none' : e.src === 'lan' ? 'lan' : e.sent ? 'sent' : 'pending', err: e && !e.sent ? str(e.err) : '' }; });
        return { cfg: c, my_uid: this.myId(), listen: this.st, keys, t_key: UIDRE.test(c.t_uid) ? (this.ctlKey(c.t_uid) ? (lc(c.t_uid) === lc(this.myId()) ? 'self' : (k.ctl[lc(c.t_uid)] || {}).src || 'chat') : 'none') : '',
            lan_code: this.lanCode && this.lanCode.exp > now_ ? { code: this.lanCode.code, left: Math.round((this.lanCode.exp - now_) / 1000) } : null, active: this.active && Date.now() - this.active.at < 120000 ? this.active : null, log: this.log.slice(0, 15),
            relay: RELAY(), live: this.liveOk, remote_lv: Math.round(this.remoteLv * 100), ctrl: { via: this.ctrl.via || '', lv: Math.round(this.ctrl.lv * 100), active: this.ctrlActive(), ack: this.ctrl.ack, err: this.ctrl.err, addr: this.ctrl.addr } };
    }
    async action(act, input) {
        this.app.nsfw.need('toys');
        switch (act) {
            case 'tremote_state': return this.status();
            case 'tremote_cfg': this.saveCfg(input); return Object.assign(this.status(), { msg: 'Gespeichert.' });
            case 'tremote_lan_code': { const c = this.cfg(); if (!c.recv_on || !c.lan) throw new UserError('Erst „Fernsteuerung empfangen“ und „Heimnetz“ einschalten.'); this.lanCodeNew(); return Object.assign(this.status(), { msg: 'Code dem Partner geben – gilt 10 Minuten, nur einmal.' }); }
            case 'tremote_lan_pair': { const r = await this.lanPair(input.code); return Object.assign(this.status(), r); }
            case 'tremote_keys_sync': await this.syncKeys(true); return Object.assign(this.status(), { msg: 'Schlüssel abgeglichen.' });
            case 'tremote_new_code': { const c = this.cfg(); c.code = newCode(); this.app.db.setSetting('toyremote_cfg', JSON.stringify(c)); this.apply(); return Object.assign(this.status(), { msg: 'Neuer Kopplungscode – dem Partner geben.' }); }
            case 'tremote_find': { const c = this.cfg(); if (!UIDRE.test(c.t_uid)) throw new UserError('Erst die User-ID eintragen.'); const a = await this.discover(c.t_uid); this.ctrl.addr = a; return Object.assign(this.status(), { msg: a ? '\uE00C gefunden: ' + a : 'Nicht gefunden.' }); }
            case 'tremote_send': { const r = await this.send(str(input.c), { lv: input.lv, id: input.id, speed: input.speed, strength: input.strength, seconds: input.seconds }).catch(e => { this.ctrl.err = e.message; this.ctrl.ack = null; throw e; }); return Object.assign(this.status(), { msg: r.msg || 'gesendet' }); }
            case 'tremote_safeword': {   // NSFW 3.0: Safeword – sofort alles aus, Empfang aus, Partner wird abgewiesen
                this.epoch++; this.saveCfg({ recv_on: '0' }); this.remoteLv = 0; this.ctrl.lv = 0;
                if (this.app.toys) await this.app.toys.stopAll().catch(() => {});
                this.note('Du', '\uE024 Safeword – alles gestoppt');
                if (this.app.tools && this.app.tools.alert) this.app.tools.alert('🛑 Safeword', 'Alles gestoppt, Fernsteuerung aus.');
                return Object.assign(this.status(), { msg: '\uE024 Safeword – alles gestoppt.' });
            }
            case 'tremote_kick': { this.epoch++; this.saveCfg({ recv_on: '0' }); this.remoteLv = 0; if (this.app.toys) await this.app.toys.stopAll().catch(() => {}); this.note('Du', '\uE025 Fernsteuerung beendet'); return Object.assign(this.status(), { msg: '\uE025 Fernsteuerung aus.' }); }
        }
        throw new UserError('Unbekannte Aktion.');
    }
    stop() { clearInterval(this.timer); this.liveClose(); this.lan(0); for (const s of this.streams.values()) s.abort.abort(); this.streams.clear(); }
}

module.exports = { ToyRemote, uidHash, topic, enc, dec };
