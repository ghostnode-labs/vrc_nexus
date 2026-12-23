'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
/*
 * 🔞 Ghost18 E6 – Fernsteuerung von der Webseite in die App (eigene Umsetzung). Gegenstück im Browser: Webseite assets/js/g18-remote-core.js
 * (gleiches Protokoll „g18r1“, gleiches Projekt); Live-Weg: apps/nexus-live, Verbindungsart „toyapp“ (nur Empfang, getrennt von App-Verbindungen).
 * Nur Bordmittel (node:crypto: ECDSA P-256 mit SHA-256, Signatur 64 Byte r‖s). Details nur in CHANGELOG-NSFW.md.
 *
 * Befehl: { v:'g18r1', g:<Freigabe-ID 20 hex>, ts:<ms>, n:<Zähler>, c:'set'|'pattern'|'ping'|'stop', a:{…}, s:<Base64url> }
 *   signiert: 'g18r1|' + g + '|' + ts + '|' + n + '|' + c + '|' + JSON(a, Schlüssel sortiert); „from“ (Kennung des Absenders) setzt der Live-Dienst.
 * Annahme nur, wenn ALLES stimmt (fail closed): Empfang eingeschaltet (Opt-in, aus ab Werk), Freischaltung (NSFW + Spielzeug), Verified 18+,
 *   Einwilligung „Partner-Fernsteuerung“ der 18+-Zentrale, kein Safeword/Rot, Freigabe bekannt + aktiv + nicht abgelaufen, Absender = Kennung der
 *   Freigabe, Zeitstempel ±10 s, Zähler größer als jeder angenommene dieser Freigabe und als der Start der App (keine Wiederholung), Werte in den
 *   Grenzen, Signatur mit dem öffentlichen Schlüssel der Freigabe.
 * Grenzen der Nutzerin: Stärke ≤ min(Obergrenze der Freigabe, eigene Fern-Höchststärke, Fern-Grenze der 18+-Zentrale, Fern-Höchststärke der Webseite);
 *   Muster höchstens „max_sec“ Sekunden; Empfang endet nach „limit_min“ Minuten; ohne Lebenszeichen ≤ 5 s → aus.
 * Vorrang: „stop“ geht immer (auch unsigniert) · Stopp/Safeword/Panik der Nutzerin beenden sofort alles (Spielzeug aus, Fernsteuerung beendet) ·
 *   Safeword sperrt zusätzlich, bis bewusst „Grün“ · Panik schaltet den Empfang aus und vergisst die Freigaben.
 * Verworfene Befehle werden mit Grund protokolliert – nie mit Inhalt (keine Stärke, kein Muster, keine Signatur).
 */
const crypto = require('crypto');
const { str, int, cut, UserError } = require('./util');

const PROTO = 'g18r1', FRESH_MS = 10000, IDLE_MS = 5000, CMDS = ['set', 'pattern', 'ping', 'stop'];
const SPKI = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');   // DER-Kopf: öffentlicher P-256-Schlüssel (unkomprimiert)
const DEF = { recv_on: false, rmax: 30, max_sec: 120, limit_min: 0 };
const RELAY = () => (process.env.NEXUS_RELAY_BASE || require('./servers').nexus()).replace(/\/+$/, '');
const clamp01 = x => { x = Number(x); return isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; };
const round = (x, d) => { const p = Math.pow(10, d); return Math.round(x * p) / p; };

function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64u(s) {
    s = String(s || '');
    if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('Kodierung ungültig.');
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
/** JSON mit sortierten Schlüsseln (gleiche Bytes wie im Browser) */
function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}
const base = m => [PROTO, m.g, m.ts, m.n, m.c, stable(m.a || {})].join('|');
/** Argumente je Befehl auf erlaubte Werte bringen (wie der Browser) – weicht der Befehl ab, wird er verworfen */
function args(c, a) {
    a = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
    if (c === 'set') return { lv: round(clamp01(a.lv), 3) };
    if (c === 'pattern') {
        const id = String(a.id || '');
        if (!/^[a-z]{2,12}$/.test(id)) throw new Error('Unbekanntes Muster.');
        return { id, speed: round(Math.max(0.25, Math.min(4, Number(a.speed) || 1)), 2), strength: round(clamp01(a.strength === undefined ? 0.6 : a.strength), 3),
            seconds: Math.max(0, Math.min(600, parseInt(a.seconds, 10) || 0)) };
    }
    return {};
}
/** öffentlicher Schlüssel (Base64url, 65 Byte 0x04‖x‖y) → KeyObject auf P-256; sonst Fehler */
function importPub(b64) {
    const raw = unb64u(b64);
    if (raw.length !== 65 || raw[0] !== 4) throw new Error('Öffentlicher Schlüssel ungültig.');
    const k = crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: 'der', type: 'spki' });
    if (k.asymmetricKeyType !== 'ec' || (k.asymmetricKeyDetails || {}).namedCurve !== 'prime256v1') throw new Error('Öffentlicher Schlüssel ungültig.');
    return k;
}
/** Fingerabdruck wie die Webseite (erste 16 Hex-Zeichen von SHA-256 über die 65 Byte) */
const kidOf = b64 => crypto.createHash('sha256').update(unb64u(b64)).digest('hex').slice(0, 16);

/** Prüfung signierter Befehle (ohne Ausführung) */
class Verifier {
    constructor(opt = {}) { this.now = opt.now || (() => Date.now()); this.start = this.now(); this.grants = new Map(); this.last = {}; }
    /** Liste von der Webseite (wie r_state.mine): nur aktive mit Schlüssel. → [entfernte/geänderte/gesenkte IDs] */
    setGrants(list) {
        const next = new Map(), removed = [];
        for (const g of Array.isArray(list) ? list : []) {
            if (!g || g.status !== 'aktiv' || !g.pub || !g.ready || !/^[0-9a-f]{20}$/.test(String(g.id)) || !/^[0-9a-f]{64}$/.test(String(g.from || ''))) continue;
            const old = this.grants.get(g.id);
            const rec = { id: g.id, pub: String(g.pub), cap: clamp01(int(g.cap) / 100), expires: g.expires ? Number(g.expires) * 1000 : 0, from: String(g.from), name: cut(str(g.name), 60), key: old && old.pub === g.pub ? old.key : null, kid: '' };
            try { if (!rec.key) rec.key = importPub(rec.pub); rec.kid = kidOf(rec.pub); } catch (e) { continue; }
            next.set(g.id, rec);
        }
        for (const [id, g] of this.grants) { const n = next.get(id); if (!n || n.pub !== g.pub || n.cap < g.cap || n.from !== g.from) removed.push(id); }
        this.grants = next;   // Prüfung E6: Zähler („last“) bleiben – sonst ließe sich nach einer kurz leeren Liste (Netzfehler) ein ≤ 10 s alter Befehl wiederholen
        return removed;
    }
    /** alles vergessen (Panik, Safeword, Empfang aus): ab jetzt gelten nur Befehle, die NACH diesem Zeitpunkt signiert wurden */
    clear() { this.grants = new Map(); this.start = Math.max(this.start, this.now()); }
    /** → { ok, why, grant, c, a } – zählt den Befehl nur, wenn alles stimmt */
    verify(m, from) {
        const no = why => ({ ok: false, why });
        if (!m || typeof m !== 'object' || Array.isArray(m) || m.v !== PROTO) return no('Format unbekannt.');
        const g = this.grants.get(String(m.g || ''));
        if (!g || !g.key) return no('Keine gültige Freigabe.');
        if (g.expires && this.now() > g.expires) return no('Freigabe abgelaufen.');
        if (typeof from !== 'string' || from !== g.from) return no('Falscher Absender.');
        if (!CMDS.includes(m.c)) return no('Unbekannter Befehl.');
        const ts = Number(m.ts), n = Number(m.n), t = this.now();
        if (!isFinite(ts) || Math.abs(t - ts) > FRESH_MS) return no('Befehl zu alt oder Uhrzeit falsch.');
        if (!Number.isSafeInteger(n) || n <= Math.max(this.last[g.id] || 0, this.start)) return no('Befehl doppelt oder zu alt.');
        let a; try { a = args(m.c, m.a); } catch (e) { return no('Werte außerhalb der Grenzen.'); }
        if (stable(a) !== stable(m.a || {})) return no('Werte außerhalb der Grenzen.');
        let sig; try { sig = unb64u(m.s); } catch (e) { return no('Signatur fehlt.'); }
        if (sig.length !== 64) return no('Signatur fehlt.');
        let ok = false;
        try { ok = crypto.verify('sha256', Buffer.from(base(m), 'utf8'), { key: g.key, dsaEncoding: 'ieee-p1363' }, sig); } catch (e) { ok = false; }
        if (!ok) return no('Signatur falsch.');
        this.last[g.id] = n;
        return { ok: true, grant: g, c: m.c, a };
    }
}

class G18Remote {
    /** opts: { timers (bool), fetchGrants: async () => ({ mine, rmax }), WebSocket, now } */
    constructor(app, opts = {}) {
        this.app = app; this.o = opts; this.now = opts.now || (() => Date.now());
        this.v = new Verifier({ now: this.now });
        this.active = null; this.red = false; this.log = []; this.rejected = 0; this.patRef = null; this.lastLv = 0;
        this.webMax = 100; this.recvSince = 0; this.grantsAt = 0; this.grantErr = '';
        this.ws = null; this.liveState = 'aus'; this.retryAt = 0; this.backoff = 5000;
        if (opts.timers) { this.timer = setInterval(() => this.tick(), 500); if (this.timer.unref) this.timer.unref(); }
    }
    cfg() {
        let c; try { c = JSON.parse(this.app.db.setting('g18remote_cfg', '{}')); } catch (e) { c = {}; }
        c = Object.assign({}, DEF, c && typeof c === 'object' ? c : {});
        return { recv_on: c.recv_on === true, rmax: Math.max(0, Math.min(100, int(c.rmax))), max_sec: Math.max(10, Math.min(600, int(c.max_sec) || DEF.max_sec)), limit_min: Math.max(0, Math.min(480, int(c.limit_min))) };
    }
    saveCfg(input) {
        const c = this.cfg(), b = v => v === true || v === '1' || v === 'true' || v === 1;
        const before = c.rmax, wasOn = c.recv_on;
        if (input.recv_on !== undefined) {
            const on = b(input.recv_on);
            if (on && !c.recv_on) { const why = this.reason(true); if (why) throw new UserError(why); if (this.red) throw new UserError('Safeword ist aktiv – erst bewusst „Grün“.'); this.recvSince = this.now(); }
            c.recv_on = on;
        }
        if (input.rmax !== undefined) c.rmax = Math.max(0, Math.min(100, int(input.rmax)));
        if (input.max_sec !== undefined) c.max_sec = Math.max(10, Math.min(600, int(input.max_sec)));
        if (input.limit_min !== undefined) c.limit_min = Math.max(0, Math.min(480, int(input.limit_min)));
        this.app.db.setSetting('g18remote_cfg', JSON.stringify(c));
        if (wasOn && !c.recv_on) { this.halt('Empfang aus', true); this.liveClose(); this.v.clear(); this.recvSince = 0; }
        else if (c.rmax < before && this.active) this.halt('Fern-Höchststärke gesenkt');
        return c;
    }
    note(t) {
        this.log.unshift({ at: this.now(), t: cut(str(t), 120) });
        this.log.length = Math.min(this.log.length, 40);
    }
    /** verworfen: nur Grund + kurze Freigabe-Kennung, nie Inhalte */
    reject(why, m) {
        this.rejected++;
        const g = m && typeof m === 'object' && /^[0-9a-f]{20}$/.test(String(m.g || '')) ? ' (' + String(m.g).slice(0, 6) + '…)' : '';
        this.note('\uE024 verworfen: ' + why + g);
        return { ok: false, why };
    }
    /** Grund, warum gerade nicht empfangen werden darf ('' = ok). forEnable: Empfangs-Schalter selbst nicht prüfen */
    reason(forEnable = false) {
        try {
            const a = this.app.nsfw && this.app.nsfw.access();
            if (!a || !a.unlocked) return 'Nicht freigeschaltet (Verified 18+ und NSFW an).';
            if (!a.verified18) return 'Kein gültiger „Verified 18+“-Status.';
            if (!(a.features || []).includes('toys')) return 'Spielzeug ist nicht freigeschaltet.';
            const hub = this.app.nsfwhub;
            if (!hub) return 'Nicht verfügbar.';
            const g = hub.gate('remote');
            if (!g.ok) return g.text;
            if (this.red) return 'Safeword aktiv – gesperrt bis „Grün“.';
            if (!forEnable && !this.cfg().recv_on) return 'Empfang ist aus.';
            return '';
        } catch (e) { return 'Prüfung fehlgeschlagen.'; }
    }
    /** gültige Höchststärke für eine Freigabe (0–1) */
    capFor(g) {
        const c = this.cfg(), hub = this.app.nsfwhub;
        return Math.min(g ? g.cap : 0, c.rmax / 100, hub ? hub.cap('remote') : 0, this.webMax / 100);
    }
    /** sofort anhalten. hard: Spielzeug komplett aus (toys.stopAll); sonst nur die Fernsteuer-Stärke auf 0 */
    halt(why, hard = false) {
        const had = !!this.active || this.lastLv > 0 || !!this.patRef;
        this.active = null; this.lastLv = 0;
        const t = this.app.toys;
        if (why && (had || hard)) this.note('\uE036 ' + why);
        if (!t) { this.patRef = null; return Promise.resolve(had); }
        if (hard) { this.patRef = null; return Promise.resolve(t.stopAll()).then(() => had, () => had); }
        if (this.patRef && t.pat === this.patRef) t.pat = null;
        this.patRef = null;
        return had ? Promise.resolve(t.set('all', 0)).then(() => had, () => had) : Promise.resolve(false);
    }
    /** Stopp der Nutzerin über das Spielzeug (toys.stopAll): laufende Fernsteuerung endet – ohne erneut zu stoppen */
    onToysStop() { if (this.active || this.patRef) { this.note('\uE036 Stopp – Fernsteuerung beendet'); } this.active = null; this.lastLv = 0; this.patRef = null; }
    /** Panik: Empfang aus, alles anhalten, Freigaben vergessen, Live-Verbindung zu */
    panic() {
        const c = this.cfg();
        if (c.recv_on) { c.recv_on = false; this.app.db.setSetting('g18remote_cfg', JSON.stringify(c)); }
        this.v.clear(); this.liveClose();
        this.note('\uE01E Panik – Empfang aus');
        return this.halt('Panik', true);
    }
    /** Safeword: sofort alles aus, Empfang aus, gesperrt bis „Grün“ */
    safeword() {
        this.red = true;
        const c = this.cfg(); c.recv_on = false; this.app.db.setSetting('g18remote_cfg', JSON.stringify(c));
        this.liveClose(); this.v.clear();
        return this.halt('\uE024 Safeword – gesperrt bis Grün', true);
    }
    /** globaler Stopp der Nutzerin (Assistent, Stopp-Knopf): Spielzeug aus, Empfang aus */
    userStop() { const c = this.cfg(); if (c.recv_on) this.saveCfg({ recv_on: false }); else this.halt('Stopp', true); this.note('\uE036 Stopp – Empfang aus'); }
    green() { this.red = false; this.note('\uE100 Grün'); }
    /** neue Freigaben (von der Webseite) – entfernte, geänderte oder gesenkte → sofort anhalten */
    setGrants(list, rmax) {
        if (rmax !== undefined && rmax !== null) this.webMax = Math.max(0, Math.min(100, int(rmax)));
        const removed = this.v.setGrants(list);
        if (this.active && (removed.includes(this.active.id) || !this.v.grants.has(this.active.id))) this.halt('Freigabe beendet oder geändert');
        else if (this.active && this.lastLv > this.capFor(this.v.grants.get(this.active.id))) this.halt('Grenze gesenkt');
        return removed;
    }
    async refreshGrants() {
        try {
            const d = this.o.fetchGrants ? await this.o.fetchGrants() : await this.fetchGrants();
            this.grantsAt = this.now(); this.grantErr = '';
            this.setGrants(d && d.mine, d && d.rmax);
        } catch (e) {
            this.grantErr = cut(str(e && e.message), 120);
            this.setGrants([]);   // fail closed: ohne aktuelle Liste keine Freigaben
        }
    }
    async fetchGrants() {
        const acc = this.app.account && this.app.account.current();
        if (!acc) throw new UserError('Nexus-Konto nicht verbunden.');
        return this.app.account.call('g18_remote', {}, acc.token);   // Webseite: nexusacct.php?a=g18_remote (eigene Freigaben, wie r_state.mine)
    }
    /** Nachricht vom Live-Dienst (from = Kennung, vom Dienst gesetzt) → { ok, why } */
    async handle(m, from) {
        if (m && typeof m === 'object' && m.c === 'stop') { await this.halt('Stopp der steuernden Person', true); return { ok: true }; }   // Stopp geht immer
        const why = this.reason();
        if (why) return this.reject(why, m);
        const r = this.v.verify(m, from);
        if (!r.ok) return this.reject(r.why, m);
        if (this.reason()) return this.reject(this.reason(), m);   // während der Prüfung geändert (Panik, Safeword)
        const g = r.grant, t = this.app.toys;
        if (this.active && this.active.id !== g.id && this.now() - this.active.at <= IDLE_MS) return this.reject('Gerade steuert jemand anderes.', m);
        if (!this.active || this.active.id !== g.id) this.note('\uE013 ' + (g.name || 'Freigabe') + ' steuert');
        this.active = { id: g.id, name: g.name, at: this.now() };
        if (r.c === 'ping') return { ok: true };
        if (!t || !t.ws || !t.devices || !t.devices.size) return { ok: false, why: 'Kein Spielzeug verbunden.' };
        const cap = this.capFor(g);
        if (r.c === 'set') {
            if (this.patRef && t.pat === this.patRef) t.pat = null;
            this.patRef = null;
            const lv = Math.min(r.a.lv, cap);
            this.lastLv = lv;
            await t.set('all', lv);
            return { ok: true, lv: Math.round(lv * 100) };
        }
        if (r.c === 'pattern') {
            if (!t.patternFn || !t.patternFn(r.a.id)) return { ok: false, why: 'Unbekanntes Muster.' };
            if (cap < 0.05) return { ok: false, why: 'Fern-Höchststärke zu niedrig für Muster.' };
            // Prüfung E6: ganze Prozent immer ABgerundet (nie über der Grenze) und nie 0 – toys.startPattern macht aus 0 sonst 60 %
            const pct = Math.floor(Math.min(r.a.strength, cap) * 100 + 1e-9);
            if (pct < 5) { await this.halt('Muster mit Stärke unter 5 %'); return { ok: true, seconds: 0 }; }
            const max = this.cfg().max_sec, sec = Math.min(r.a.seconds || max, max);
            this.patRef = t.startPattern({ id: r.a.id, speed: Math.min(3, r.a.speed), strength: pct, seconds: sec });
            this.lastLv = pct / 100;
            return { ok: true, seconds: sec };
        }
        return this.reject('Unbekannter Befehl.', m);
    }
    tick() {
        const c = this.cfg();
        if (c.recv_on && !this.recvSince) this.recvSince = this.now();
        if (c.recv_on && c.limit_min > 0 && this.recvSince && this.now() - this.recvSince > c.limit_min * 60000) {
            this.saveCfg({ recv_on: false }); this.note('\uE02B Zeitlimit ' + c.limit_min + ' min – Empfang aus');
        }
        if (c.recv_on && this.reason()) { this.saveCfg({ recv_on: false }); this.note('\uE024 ' + this.reason(true) + ' – Empfang aus'); }   // Freischaltung/Einwilligung weg
        if (this.active && this.now() - this.active.at > IDLE_MS) this.halt('Keine Lebenszeichen der steuernden Person');
        if (this.cfg().recv_on && this.now() - this.grantsAt > 60000) { this.grantsAt = this.now(); this.refreshGrants().catch(() => {}); }
        this.liveTick();
    }

    // ---------- Live-Dienst (Verbindungsart „toyapp“: nur Empfang) ----------
    liveTick() {
        if (process.env.NEXUS_NO_LIVE === '1' && !this.o.WebSocket) return;
        const want = this.cfg().recv_on && !this.reason();
        if (!want) { if (this.ws) this.liveClose(); return; }
        if (this.ws || this.now() < this.retryAt) return;
        const acc = this.app.account && this.app.account.current();
        const W = this.o.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
        if (!acc || !W) return;
        let ws; try { ws = new W((this.o.liveUrl || RELAY().replace(/^http/, 'ws') + '/live/ws')); } catch (e) { this.retryAt = this.now() + this.backoff; return; }
        this.ws = ws; this.liveState = 'verbinde';
        ws.onopen = () => { try { ws.send(JSON.stringify({ t: 'hello', scope: 'toyapp', token: acc.token })); } catch (e) { /* zu */ } };
        ws.onmessage = ev => {
            if (this.ws !== ws) return;
            let m; try { m = JSON.parse(String(ev.data)); } catch (e) { return; }
            if (m.t === 'ready') { this.liveState = 'bereit'; this.backoff = 5000; this.refreshGrants().catch(() => {}); return; }
            if (m.t === 'toyweb') { if (m.ev === 'stop') this.halt('Webseite: Stopp', true); else if (m.ev === 'refresh') this.refreshGrants().catch(() => {}); return; }
            if (m.t === 'msg') { let o; try { o = JSON.parse(String(m.msg)); } catch (e) { this.reject('Format unbekannt.'); return; } this.handle(o, String(m.from || '')).catch(() => {}); }
        };
        const gone = () => {
            if (this.ws !== ws) return;
            this.ws = null; this.liveState = 'getrennt';
            this.halt('Verbindung zum Live-Dienst getrennt');
            this.retryAt = this.now() + this.backoff; this.backoff = Math.min(this.backoff * 2, 60000);
        };
        ws.onclose = gone; ws.onerror = () => { try { ws.close(); } catch (e) { /* zu */ } gone(); };
    }
    liveClose() { const ws = this.ws; this.ws = null; this.liveState = 'aus'; if (ws) { try { ws.close(); } catch (e) { /* zu */ } } }

    status() {
        const c = this.cfg();
        return { cfg: c, why: this.reason(true), red: this.red, live: this.liveState, web_max: this.webMax, grant_err: this.grantErr, rejected: this.rejected,
            grants: [...this.v.grants.values()].map(g => ({ id: g.id.slice(0, 6), name: g.name, cap: Math.round(g.cap * 100), expires: g.expires, kid: g.kid })),
            active: this.active ? { name: this.active.name, at: this.active.at, lv: Math.round(this.lastLv * 100) } : null, log: this.log.slice(0, 20) };
    }
    async action(act, input = {}) {
        switch (act) {
            case 'g18r_state': return this.status();
            case 'g18r_stop': await this.halt('Stopp', true); return Object.assign(this.status(), { msg: '\uE036 Gestoppt.' });   // geht immer
            case 'g18r_safeword': await this.safeword(); return Object.assign(this.status(), { msg: '\uE024 Safeword – alles gestoppt, Empfang aus.' });   // geht immer
            case 'g18r_green': this.green(); return Object.assign(this.status(), { msg: '\uE100 Grün.' });
        }
        if (this.app.nsfw) this.app.nsfw.need('toys');
        switch (act) {
            case 'g18r_cfg': this.saveCfg(input); if (this.cfg().recv_on) await this.refreshGrants(); return Object.assign(this.status(), { msg: 'Gespeichert.' });
            case 'g18r_refresh': await this.refreshGrants(); return Object.assign(this.status(), { msg: this.grantErr ? '\uE01E ' + this.grantErr : 'Freigaben aktualisiert.' });
        }
        throw new UserError('Unbekannte Aktion.');
    }
    stop() { if (this.timer) clearInterval(this.timer); this.liveClose(); }
}

module.exports = { G18Remote, Verifier, PROTO, FRESH_MS, IDLE_MS, args, stable, base, b64u, unb64u, importPub, kidOf };
