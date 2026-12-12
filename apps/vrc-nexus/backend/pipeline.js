'use strict';
/*
 * 9.9.4: ⚡ Live-Verbindung zu VRChat (Pipeline, wss://pipeline.vrchat.cloud/?authToken=…).
 *   • VRChat schickt Ereignisse sofort (Freunde online/offline/Ort/Profil, eigenes Konto, Benachrichtigungen, Gruppen, Warteschlange …).
 *     Jedes Ereignis läuft durch DIESELBEN Funktionen wie die Abfrage (vrchat.js friendRow/selfLocation/watchNotify, extra.js notifStore,
 *     tools.js notifsFresh) – keine zweite Wahrheit. Unbekannte Typen werden ignoriert, kaputte/zu große Nachrichten verworfen.
 *   • Solange verbunden: Freunde-Abgleich alle 5 min statt 45 s, Benachrichtigungs-Abfrage alle 10 min statt 2 min (Sicherheitsnetz).
 *     Getrennt: sofort wieder das alte Abfrage-Tempo (Rückfall), Neuversuch mit exponentiellem Zurückfahren + Zufall (höchstens 5 min).
 *   • Trennt sauber bei Abmelden/abgelaufener Sitzung, Kontowechsel, Panik (bis zur Entwarnung), Einstellung aus und App-Ende.
 *     Der Ein-Klick-Privat-Modus pausiert sie NICHT – die Pipeline liefert keine 18+-Inhalte.
 *   • Sicherheit: Das Sitzungs-Token (auth-Cookie) geht NUR an die Pipeline-Adresse von VRChat. Es wird nie geloggt, nie in Fehlertexte,
 *     den Status, die Diagnose, Plugins oder den Renderer gegeben – alle Texte laufen durch mask(). Mit eigener API-Adresse
 *     (Einstellungen → Erweitert) bleibt die Verbindung aus, damit das Token nicht an einen fremden Server geht.
 *   • Android: gleicher Code mit dem WebSocket des WebViews (ohne eigene Kopfzeilen); Token dort über GET /auth, weil die Cookies nativ liegen.
 * Ereignis-Behandlung und Reconnect angelehnt an:
 * Adapted from VRCX (src/services/websocket.js, f61760d), MIT, (c) 2019-2026 pypy and individual contributors
 *   SPDX-License-Identifier (übernommene Teile): MIT – MIT License, Copyright (c) 2019-2026 pypy and individual contributors
 *   (https://github.com/vrcx-team/VRCX, Datei LICENSE). Diese Datei als Ganzes: AGPL-3.0-only wie VRC Nexus.
 */
const { str, int, VrcAuthError } = require('./util');

const PIPELINE_DEFAULT = 'wss://pipeline.vrchat.cloud/';
const API_DEFAULT = 'https://api.vrchat.cloud/api/1';
const MAX_MSG = 256 * 1024;                  // größere Nachrichten werden verworfen
const BACKOFF_MIN = 2000, BACKOFF_MAX = 300000;
const OPEN_TIMEOUT = 20000;                  // Verbindungsaufbau
const IDLE_MS = 15 * 60000;                  // so lange ohne jede Nachricht → still neu verbinden (tote Verbindung)
const STABLE_MS = 60000;                     // erst nach 1 min stabiler Verbindung zählt das Zurückfahren wieder von vorn
const CHECK_MS = 10000;
const FLOOD_WIN = 10000, FLOOD_MAX = 300;    // mehr als 300 Nachrichten in 10 s → Rest verwerfen
const MAX_PENDING = 200;                     // mehr offene Ereignisse → verwerfen + einmal abgleichen
const TOKEN_RX = /^authcookie_[\w-]{8,200}$/;

/** Token und alles, was danach aussieht, aus Texten entfernen (Fehlermeldungen, Adressen) */
function mask(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/(authToken|auth)=[^&\s"']*/gi, '$1=***')
        .replace(/authcookie_[\w-]+/gi, 'authcookie_***')
        .slice(0, 200);
}
/** content ist meist ein JSON-Text in JSON („doppelt kodiert“); manchmal ein schlichter Text (z. B. die ID bei see-notification) */
function decode(raw) {
    let j;
    try { j = JSON.parse(raw); } catch (e) { return null; }
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    let c = j.content;
    if (typeof c === 'string') { try { c = JSON.parse(c); } catch (e) { /* schlichter Text bleibt */ } }
    return { type: str(j.type), content: c, err: j.err !== undefined ? str(j.err) : undefined };
}

class Pipeline {
    /** @param app NexusApp; o: { WebSocket, now(), random(), setTimer, clearTimer, setInt, clearInt } (Tests) */
    constructor(app, o = {}) {
        this.app = app;
        this.WS = o.WebSocket !== undefined ? o.WebSocket : (globalThis.WebSocket || null);
        this.now = o.now || Date.now;
        this.random = o.random || Math.random;
        this.setTimer = o.setTimer || ((f, ms) => { const t = setTimeout(f, ms); if (t && t.unref) t.unref(); return t; });
        this.clearTimer = o.clearTimer || clearTimeout;
        this.setInt = o.setInt || setInterval; this.clearInt = o.clearInt || clearInterval;
        this.ws = null; this.state = 'off'; this.since = this.now(); this.why = '';
        this.fails = 0; this.retryAt = 0; this.openAt = 0; this.lastAt = 0;
        this.total = 0; this.dropped = 0; this.reconnects = 0; this.error = '';
        this.times = []; this.flood = []; this.last = '';
        this.rev = 0; this.kinds = {};               // für den Renderer: welche Bereiche sich seit Version x geändert haben
        this.queueInfo = null;                       // VRChat-eigene Instanz-Warteschlange (instance-queue-*)
        this.running = false; this.timer = null; this.openT = null; this.connecting = false; this.chain = Promise.resolve();
        this.resyncT = null;
        this.pending = 0; this.overflow = false;
        this.#key = '';
    }
    #key;   // Konto + Token der offenen Verbindung (nur zum Vergleichen, nie nach außen)

    // ---------- Steuerung ----------
    get vrc() { return this.app.vrc; }
    get mobile() { return !!this.app.mobile; }
    available() { return typeof this.WS === 'function'; }
    enabled() { return !process.env.NEXUS_NO_PIPELINE && this.app.settings.get('sys.vrc_live') !== false; }
    /** Pipeline-Adresse; leer = nicht verbinden (eigene API-Adresse ohne eigene Pipeline-Adresse) */
    url() {
        const env = process.env.NEXUS_PIPELINE_URL;
        if (env) return /^wss:\/\/[\w.-]+(:\d+)?(\/[^\s?#]*)?(\?[^\s#]*)?$/i.test(env) || /^ws:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s#]*)?$/i.test(env) ? env : '';   // nur verschlüsselt oder lokal (Tests)
        const api = this.vrc.apiBase();
        return api === API_DEFAULT ? PIPELINE_DEFAULT : '';
    }
    connected() { return this.state === 'connected'; }
    start() {
        if (this.running) return;
        this.running = true;
        const tick = () => { this.check().catch(e => this.note('check', e)); };
        this.timer = this.setInt(tick, CHECK_MS);
        if (this.timer && this.timer.unref) this.timer.unref();
        this.vrc.isLive = () => this.connected();
        tick();
    }
    stop(reason = 'stop') {
        this.running = false;
        if (this.timer) { this.clearInt(this.timer); this.timer = null; }
        this.close(reason);
        this.setState('off', reason);
    }
    /** Panik: sofort trennen; check() verbindet erst nach der Entwarnung (nsfw.panicActive()) wieder */
    onPanic() { this.close('panic'); this.setState('paused', 'panic'); }
    /** Abmelden / Sitzung abgelaufen (aus vrchat.js) */
    onLogout(reason) { this.close(reason || 'logout'); this.fails = 0; this.retryAt = 0; this.setState('off', reason || 'logout'); }

    /** Was sollte gerade sein? → '' (verbinden) oder Grund, warum nicht */
    blocker(acc) {
        if (!this.running) return 'stop';
        if (!this.enabled()) return 'setting';
        if (!this.available()) return 'unavailable';
        if (!acc) return 'logout';
        if (!this.url()) return 'custom_api';
        // nur echte Panik (bis zur Entwarnung, höchstens 30 min) – der Privat-Modus allein pausiert nicht
        try { const n = this.app.nsfw; if (n && n.panicAt && this.now() - n.panicAt < 30 * 60000) return 'panic'; } catch (e) { /* egal */ }
        if (this.app.offline && this.app.offline.offline) return 'offline';   // kein Netz: der Offline-Modus prüft selbst, wann VRChat wieder da ist
        return '';
    }
    accKey(acc) { return acc ? acc.vrc_id + '|' + (this.mobile ? '' : str(acc.cookie_jar && acc.cookie_jar.auth)) : ''; }
    async check() {
        let acc = null;
        try { acc = this.vrc.account(); } catch (e) { acc = null; }
        const why = this.blocker(acc);
        if (why) {
            if (this.ws || this.connecting) this.close(why);
            this.setState(why === 'unavailable' ? 'unavailable' : why === 'panic' ? 'paused' : 'off', why);
            return;
        }
        if (this.ws && this.#key !== this.accKey(acc)) { this.close('switch'); this.retryAt = 0; }   // Kontowechsel / neues Token
        if (this.ws && this.state === 'connected' && this.now() - this.lastAt > IDLE_MS) { this.close('idle'); this.retryAt = 0; }   // tote Verbindung
        if (!this.ws && !this.connecting && this.now() >= this.retryAt) await this.connect(acc);
    }

    // ---------- Verbindung ----------
    async token(acc) {
        let t = !this.mobile ? str(acc.cookie_jar && acc.cookie_jar.auth) : '';
        if (!t) { const r = await this.vrc.call(acc, 'GET', '/auth'); t = str(r && r.token); }   // Android: Cookies liegen nativ → Token über /auth
        if (!TOKEN_RX.test(t)) throw new Error('kein gültiges Sitzungs-Token');
        return t;
    }
    async connect(acc) {
        this.connecting = true;
        this.setState('connecting', '');
        let tok;
        try { tok = await this.token(acc); }
        catch (e) {
            this.connecting = false;
            if (e instanceof VrcAuthError) { this.onLogout('expired'); return; }
            this.fail(e); return;
        }
        // in der Zwischenzeit abgemeldet/gestoppt?
        if (!this.running || this.blocker(this.vrc.account())) { this.connecting = false; return; }
        const base = this.url();
        const url = base + (base.includes('?') ? '&' : '?') + 'authToken=' + encodeURIComponent(tok);
        let ws;
        try {
            // Node/Electron (undici): eigener User-Agent wie bei allen VRChat-Aufrufen; der WebView am Handy kann keine Kopfzeilen setzen
            ws = this.mobile ? new this.WS(url) : new this.WS(url, { headers: { 'User-Agent': this.vrc.userAgent() } });
        } catch (e) { this.connecting = false; this.fail(e); return; }
        tok = null;
        this.connecting = false;
        this.ws = ws; this.#key = this.accKey(acc);
        const accId = acc.vrc_id;
        this.clearTimer(this.openT);
        this.openT = this.setTimer(() => { if (this.ws === ws && this.state !== 'connected') { this.error = 'Zeitüberschreitung beim Verbinden'; this.drop(ws, false); } }, OPEN_TIMEOUT);
        ws.onopen = () => {
            if (this.ws !== ws) return;
            this.clearTimer(this.openT);
            this.openAt = this.lastAt = this.now();
            this.error = '';
            this.setState('connected', '');
            this.bump('live');
            this.resync(0);   // verpasste Ereignisse: einmal abgleichen (wie VRCX nach dem Wiederverbinden)
        };
        ws.onmessage = ev => { if (this.ws === ws) this.onMessage(ev && ev.data, accId); };
        // undici meldet einen fehlgeschlagenen Aufbau nur mit „error“ (ohne „close“) → hier selbst als Trennung behandeln
        ws.onerror = () => { if (this.ws !== ws) return; if (!this.error) this.error = 'Verbindungsfehler'; this.drop(ws, false); };
        ws.onclose = ev => { if (this.ws === ws) this.drop(ws, false, ev && ev.code); };
    }
    /** Verbindung weg (ungeplant) → Rückfall aufs Abfragen + Neuversuch planen */
    drop(ws, quiet, code) {
        if (this.ws !== ws) return;
        this.detach(ws);
        const stable = this.openAt && this.now() - this.openAt >= STABLE_MS;
        if (stable) this.fails = 0;
        this.openAt = 0;
        if (code && code !== 1000 && code !== 1001 && !this.error) this.error = 'getrennt (Code ' + int(code) + ')';
        this.plan();
        this.setState('disconnected', quiet ? '' : 'lost');
    }
    fail(e) {
        this.error = mask(e && e.message || e) || 'Verbindungsfehler';
        this.note('connect', new Error(this.error));
        this.plan();
        this.setState('disconnected', 'error');
    }
    /** exponentielles Zurückfahren mit Zufall: 2 s, 4 s, 8 s … höchstens 5 min, davon 50–100 % */
    plan() {
        const base = Math.min(BACKOFF_MAX, BACKOFF_MIN * Math.pow(2, Math.min(this.fails, 20)));
        this.fails++;
        this.reconnects++;
        this.retryAt = this.now() + Math.round(base * (0.5 + this.random() * 0.5));
        return this.retryAt;
    }
    detach(ws) {
        this.clearTimer(this.openT);
        if (this.ws === ws) { this.ws = null; this.#key = ''; }
        try { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; } catch (e) { /* egal */ }
        try { ws.close(1000); } catch (e) { /* schon zu */ }
    }
    /** geplant trennen (Abmelden, Panik, Einstellung, Kontowechsel, App-Ende) – ohne Neuversuch-Zählung */
    close(reason) {
        const ws = this.ws;
        if (!ws) return false;
        this.detach(ws);
        this.openAt = 0;
        this.setState('disconnected', reason || 'stop');
        return true;
    }
    setState(st, why) {
        if (this.state !== st) { this.state = st; this.since = this.now(); if (st !== 'connected') this.bump('live'); }
        this.why = why || '';
    }
    note(where, e) { try { if (this.app.tools) this.app.tools.debug('pipeline-' + where, new Error(mask(e && e.message || e))); } catch (x) { /* egal */ } }
    bump(kind) { this.rev++; this.kinds[kind] = this.rev; }
    /** Abgleich anstoßen (gebündelt), z. B. nach dem Verbinden oder bei unbekannten Freunden */
    resync(ms = 3000) {
        if (this.resyncT) return;
        this.resyncT = this.setTimer(() => {
            this.resyncT = null;
            if (!this.vrc.account()) return;
            this.vrc.sync(true).then(r => { if (r && r.synced) this.bump('friends'); }).catch(e => { if (!(e instanceof VrcAuthError)) this.note('resync', e); });
        }, ms);
    }

    // ---------- Nachrichten ----------
    onMessage(data, accId) {
        if (typeof data !== 'string') { this.dropped++; return; }   // nur Text
        const t = this.now();
        this.lastAt = t;
        if (data.length > MAX_MSG) { this.dropped++; return; }
        this.flood = this.flood.filter(x => t - x < FLOOD_WIN);
        if (this.flood.length >= FLOOD_MAX) { this.dropped++; this.resync(); return; }   // verworfene Ereignisse per Abgleich nachholen
        this.flood.push(t);
        if (data === this.last) return;   // VRChat schickt manches doppelt
        this.last = data;
        const m = decode(data);
        if (!m) { this.dropped++; return; }
        this.total++;
        this.times.push(t);
        if (this.times.length > 2000) this.times = this.times.slice(-1000);
        if (m.err !== undefined) { this.onErr(m.err, accId); return; }
        if (m.content === undefined || m.content === null) return;
        if (this.pending >= MAX_PENDING) { this.dropped++; if (!this.overflow) { this.overflow = true; this.resync(); } return; }   // Rückstau begrenzen
        this.pending++;
        this.chain = this.chain.then(() => this.handle(m.type, m.content, accId)).catch(e => { if (e instanceof VrcAuthError) this.onLogout('expired'); else this.note('event', e); })
            .finally(() => { this.pending--; if (!this.pending) this.overflow = false; });
    }
    /** VRChat meldet einen Fehler (z. B. Token ungültig) → Sitzung prüfen; abgelaufen = abmelden (vrchat.js), sonst später neu */
    onErr(err, accId) {
        this.error = 'VRChat: ' + mask(err);
        const ws = this.ws;
        if (ws) this.drop(ws, false);
        if (/auth|token|session/i.test(err)) {
            const acc = this.vrc.account();
            if (!acc || acc.vrc_id !== accId) return;
            this.vrc.call(acc, 'GET', '/auth/user').then(() => { /* Sitzung gültig – normaler Neuversuch */ })
                .catch(e => { if (e instanceof VrcAuthError) this.onLogout('expired'); });
        }
    }
    async handle(type, c, accId) {
        const v = this.vrc, x = this.app.x, tools = this.app.tools;
        // Ereignis eines anderen (alten) Kontos? → nie ins aktuelle Konto schreiben
        const cur = v.account();
        if (!cur || (accId && cur.vrc_id !== accId)) return;
        const obj = c && typeof c === 'object' && !Array.isArray(c) ? c : null;
        const uid = obj ? str(obj.userId || obj.userid) : '';   // friend-active benutzt „userid“
        const friend = async (kind, ev) => {
            const r = await v.liveFriend(kind, uid, ev || {});
            if (r.unknown) this.resync();
            if (r.changed) this.bump('friends');
        };
        switch (type) {
            // ----- Freunde -----
            case 'friend-add': return obj && friend('add', { user: obj.user });
            case 'friend-delete': return obj && friend('delete');
            case 'friend-online': return obj && friend('online', { user: obj.user, location: str(obj.location), platform: obj.platform });
            case 'friend-active': return obj && friend('active', { user: obj.user, platform: obj.platform });
            case 'friend-offline': return obj && friend('offline', { platform: obj.platform });
            case 'friend-update': return obj && friend('update', { user: obj.user });
            case 'friend-location': return obj && friend('location', { user: obj.user, location: str(obj.location) });
            // ----- eigenes Konto -----
            case 'user-update': if (obj && obj.user && v.liveMe(obj.user, null)) this.bump('me'); return;
            case 'user-location': {
                if (!obj) return;
                const acc = v.account();
                if (!acc || (uid && uid !== acc.vrc_id)) return;
                if (v.liveMe(null, str(obj.location))) { this.bump('me'); this.bump('friends'); }
                return;
            }
            case 'user-badge-assigned': case 'user-badge-unassigned': this.bump('me'); return;   // Abzeichen speichert Nexus nicht – Profil neu laden genügt
            // ----- Benachrichtigungen -----
            case 'notification': {
                if (!obj || !obj.id) return;
                x.notifStore([x.normV1(obj)]);
                this.bump('notifs');
                if (tools) await tools.liveNotif(obj, false);
                return;
            }
            case 'notification-v2': {
                if (!obj || !obj.id) return;
                x.notifStore([x.normV2(obj)]);
                this.bump('notifs');
                if (tools) await tools.liveNotif(obj, true);
                return;
            }
            case 'notification-v2-update': if (obj && x.notifPatchV2(obj.id, obj.updates)) this.bump('notifs'); return;
            case 'notification-v2-delete': if (obj && x.notifMark(obj.ids, { active: 0, seen: 1 })) this.bump('notifs'); return;
            case 'see-notification': if (x.notifMark([typeof c === 'string' ? c : obj && obj.id], { seen: 1 })) this.bump('notifs'); return;
            case 'hide-notification': if (x.notifMark([typeof c === 'string' ? c : obj && obj.id], { active: 0, seen: 1 })) this.bump('notifs'); return;
            case 'response-notification': if (obj && x.notifMark([obj.notificationId], { active: 0, seen: 1 })) this.bump('notifs'); return;
            case 'clear-notification': if (x.notifMark(null, { active: 0, seen: 1 })) this.bump('notifs'); return;
            // ----- Gruppen (Nexus lädt Gruppen bei Bedarf frisch – Renderer neu laden genügt) -----
            case 'group-joined': case 'group-left': case 'group-member-updated': case 'group-role-updated': this.bump('groups'); return;
            // ----- VRChat-eigene Instanz-Warteschlange -----
            case 'instance-queue-joined': case 'instance-queue-position':
                if (obj) { this.queueInfo = { location: str(obj.instanceLocation).slice(0, 200), position: int(obj.position), size: int(obj.queueSize), ready: false, at: this.now() }; this.bump('queue'); }
                return;
            case 'instance-queue-ready': {
                if (!obj) return;
                const loc = str(obj.instanceLocation).slice(0, 200);
                this.queueInfo = { location: loc, position: 0, size: 0, ready: true, at: this.now() };
                this.bump('queue');
                if (tools) tools.alert('⏳ Platz frei!', 'Du kannst der Instanz jetzt beitreten (VRChat-Warteschlange).');
                const iq = this.app.iq;   // eigene Nexus-Warteschlange für dieselbe Instanz → sofort prüfen statt aufs nächste Intervall warten
                if (iq && iq.q && iq.q.location === loc) iq.tick().catch(() => {});
                return;
            }
            case 'instance-queue-left': if (obj) { this.queueInfo = null; this.bump('queue'); } return;
            // ----- Sonstiges -----
            case 'content-refresh': this.bump('content'); return;
            case 'economy-update': this.bump('shop'); return;
            default: return;   // unbekannte Typen ignorieren
        }
    }

    // ---------- Anzeige (ohne Token, ohne IDs) ----------
    status() {
        const t = this.now();
        this.times = this.times.filter(x => t - x < 3600000);
        return { on: this.enabled(), available: this.available(), state: this.state, why: this.why, since: this.since, connected: this.connected(),
            events_min: this.times.filter(x => t - x < 60000).length, events_hour: this.times.length, total: this.total, dropped: this.dropped, reconnects: this.reconnects,
            retry_in: !this.ws && this.retryAt > t ? Math.ceil((this.retryAt - t) / 1000) : 0, last_event: this.lastAt, error: mask(this.error),
            queue: this.queueInfo ? { position: this.queueInfo.position, size: this.queueInfo.size, ready: this.queueInfo.ready } : null, rev: this.rev };
    }
    /** Renderer: Version + welche Bereiche sich seit „since“ geändert haben */
    changes(since) {
        since = int(since);
        return { rev: this.rev, state: this.state, kinds: Object.keys(this.kinds).filter(k => this.kinds[k] > since) };
    }
    async action(act, input) {
        if (act === 'vrclive_state') return this.status();
        if (act === 'vrclive_changes') return this.changes(input && input.since);
        if (act === 'vrclive_retry') { this.retryAt = 0; await this.check(); return Object.assign(this.status(), { msg: 'Verbinde neu …' }); }
        const { UserError } = require('./util');
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Pipeline, mask, decode, MAX_PENDING, PIPELINE_DEFAULT, BACKOFF_MIN, BACKOFF_MAX, IDLE_MS, MAX_MSG };
