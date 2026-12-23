'use strict';
/*
 * Voice 2.0 – Etappe 4: App-Einbindung der Sprachräume (eigene Umsetzung, siehe docs/VOICE2-PLAN.md).
 *  • verbindet MumbleClient (backend/mumble.js) + VoiceTransport (backend/mumble-udp.js) mit der App (Aktionen v2_*).
 *  • Zugang: kurzlebiges Einmal-Token der Webseite (api.php?r=voice/token) über das GhostNode-Konto (gnaccount, gno_-Token).
 *    Ohne GhostNode-Konto gibt es keinen Zugang (Entscheidung 3). Das Sprach-Token wird nie gespeichert, geloggt oder ausgegeben.
 *  • Kanäle: angezeigt werden nur Kanäle aus voice/channels (die Webseite filtert nach Rechten, 5.1). 18+-Kanäle nur im
 *    NSFW-Modus (Verified 18+ + Freischaltung, nicht im Privat-Modus) und nicht nach einer Panik, bis sie aufgehoben ist.
 *  • Panik (6.1): IMMER zuerst und synchron Mikro aus (Backend verwirft jeden Sprachrahmen + Renderer muteNow + self_mute)
 *    und 18+-Kanal verlassen; Einstellung panic_voice = 'disconnect' trennt zusätzlich. Ungültiger Wert = 'mute'.
 *  • Audio-Brücke zum Renderer (renderer/js/nexus-voice2-audio.js): MessagePort aus main.js (attachPort), Nachrichten {t:…}.
 * Kein Code aus anderen Mumble-Clients/-Bibliotheken.
 */
const { str, int, UserError } = require('./util');
const M = require('./mumble');
const U = require('./mumble-udp');

const PANIC_MODES = ['mute', 'disconnect'];
const MODES = ['ptt', 'vad', 'open'];
const KINDS = ['public', 'club', 'vrcgroup', 'role', 'adult', 'manual'];
const DEF = { panic_voice: 'mute', mode: 'ptt', ptt_key: 'KeyV', vad_threshold: 0.02, udp: true };
const MAX_VOLUMES = 500;
const MAX_META = 5000;
const PW_RX = /^gnv1\.[A-Za-z0-9_-]{8,3000}\.[A-Za-z0-9_-]{16,200}$/;
const LIVE = ['connecting', 'authenticating', 'ready', 'reconnecting'];

const MSG = {
    guest: 'Sprachräume gibt es nur mit einem GhostNode-Konto. Bitte zuerst in den Einstellungen bei GhostNode anmelden.',
    noGn: 'Sprachräume gibt es vorerst nur in der Windows-App.',
    badToken: 'Ungültige Antwort der Webseite (Sprach-Zugang).',
    hostChanged: 'Der Sprachserver hat sich geändert – bitte neu verbinden.',
    channels: 'Die Kanalliste der Sprachräume ist nicht erhältlich',
    notConnected: 'Nicht mit den Sprachräumen verbunden.',
    noChannel: 'Diesen Kanal gibt es nicht.',
    adult: '18+ Dieser Kanal ist nur im NSFW-Modus (Verified 18+ und Freischaltung) zugänglich.',
    panicMute: 'Voice stumm',
    panicLeft: '18+-Sprachkanal verlassen',
    panicOff: 'Voice getrennt',
};

/** Panik-Einstellung: alles außer 'disconnect' gilt als 'mute' (Mindestwirkung A, nie weniger) */
const panicMode = v => (v === 'disconnect' ? 'disconnect' : 'mute');
/** Zugangsdaten aus Texten entfernen (Verteidigung in der Tiefe – Token sollen nie in Status/Fehlern landen) */
const scrub = s => str(s).replace(/gnv1\.[A-Za-z0-9._-]+/g, '***').replace(/gno_[0-9a-zA-Z]+/g, '***').slice(0, 300);
const clampVol = v => { v = Number(v); return Number.isFinite(v) ? Math.min(200, Math.max(0, Math.round(v))) : 100; };
const yes = v => v === true || v === 1 || ['1', 'true', 'on'].includes(str(v));

class Voice2 {
    /**
     * @param {object} app  NexusApp (db, nsfw)
     * @param {object} [o]
     * @param {() => object} [o.gn]           GhostNode-Konto (GnAccount); Standard: app.plugins.gn()
     * @param {Function} [o.Client]           Ersatz für MumbleClient (Tests)
     * @param {Function} [o.Transport]        Ersatz für VoiceTransport (Tests)
     * @param {object} [o.clientOpts]         zusätzliche Optionen für den Client (Tests: ca, servername, Backoff)
     * @param {object} [o.transportOpts]      zusätzliche Optionen für den Transport (Tests: udp:false, dgram)
     * @param {number} [o.watchMs=1000]       Prüfabstand NSFW-Modus/18+-Kanal
     * @param {number} [o.leaveMs=3000]       so lange darf das Verlassen eines 18+-Kanals dauern, sonst wird getrennt
     */
    constructor(app, o = {}) {
        this.app = app;
        this.o = { gn: () => (app.plugins ? app.plugins.gn() : null), Client: M.MumbleClient, Transport: U.VoiceTransport, clientOpts: {}, transportOpts: {}, watchMs: 1000, leaveMs: 3000, ...o };
        this.client = null; this.transport = null; this.port = null; this.meta = new Map();
        this.stageLock = ''; this.stageMuted = false;   // 9.9: Zuhörer auf einer Club-Bühne
        this.micBlocked = false;       // true → das Backend verwirft jeden Sprachrahmen aus dem Renderer
        this.deaf = false; this.lastError = ''; this.panicLock = false; this.lockSawOff = false; this.panicClosed = false;
        this.timers = { watch: null, leave: null, meta: null }; this.lastAllowed = null; this.leavingAt = 0;
    }

    // ---------------------------------------------------------------- Einstellungen (lokal, SQLite)
    rawCfg() { try { const c = JSON.parse(this.app.db.setting('voice2_cfg', '') || '{}'); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; } catch (e) { return {}; } }
    cfg() {
        const c = this.rawCfg();
        const th = Number(c.vad_threshold);
        const vols = {};
        if (c.volumes && typeof c.volumes === 'object') {
            for (const [k, v] of Object.entries(c.volumes).slice(-MAX_VOLUMES)) if (/^\d{1,12}$/.test(k) && v && typeof v === 'object') vols[k] = { volume: clampVol(v.volume), muted: !!v.muted };
        }
        return {
            panic_voice: panicMode(c.panic_voice),
            mode: MODES.includes(c.mode) ? c.mode : DEF.mode,
            ptt_key: typeof c.ptt_key === 'string' && /^[A-Za-z0-9]{1,32}$/.test(c.ptt_key) ? c.ptt_key : DEF.ptt_key,
            vad_threshold: Number.isFinite(th) ? Math.min(1, Math.max(0, th)) : DEF.vad_threshold,
            udp: c.udp === undefined ? DEF.udp : c.udp !== false,
            volumes: vols,
        };
    }
    storeCfg(c) { this.app.db.setSetting('voice2_cfg', JSON.stringify(c)); }
    saveCfg(input = {}) {
        const c = this.cfg();
        if (input.panic_voice !== undefined) c.panic_voice = panicMode(str(input.panic_voice));
        if (input.mode !== undefined) { if (!MODES.includes(str(input.mode))) throw new UserError('Unbekannter Sprechmodus.'); c.mode = str(input.mode); }
        if (input.ptt_key !== undefined) { if (!/^[A-Za-z0-9]{1,32}$/.test(str(input.ptt_key))) throw new UserError('Ungültige Push-to-talk-Taste.'); c.ptt_key = str(input.ptt_key); }
        if (input.vad_threshold !== undefined) { const t = Number(input.vad_threshold); if (!Number.isFinite(t)) throw new UserError('Ungültige Schwelle.'); c.vad_threshold = Math.min(1, Math.max(0, t)); }
        if (input.udp !== undefined) c.udp = yes(input.udp);
        this.storeCfg(c);
        this.post({ t: 'cfg', mode: c.mode, ptt_key: c.ptt_key, vad_threshold: c.vad_threshold });
        return c;
    }

    // ---------------------------------------------------------------- GhostNode-Konto & Webseite
    gn() { const g = this.o.gn && this.o.gn(); if (!g) throw new UserError(MSG.noGn); return g; }
    hasAccount() { try { return !!this.gn().token(); } catch (e) { return false; } }
    async loadMeta() {
        const j = await this.gn().api('GET', 'voice/channels', {}, { internal: true });
        const list = Array.isArray(j) ? j : j && Array.isArray(j.channels) ? j.channels : null;
        if (!list) throw new Error('unerwartete Antwort');
        const m = new Map();
        for (const c of list.slice(0, MAX_META)) {
            const id = Number(c && c.mumble_id);
            if (!Number.isInteger(id) || id < 0) continue;
            const kind = KINDS.includes(c.kind) ? c.kind : 'public';
            m.set(id, { name: str(c.name).slice(0, 100), kind, adult: kind === 'adult' || yes(c.adult), position: int(c.position) });
        }
        this.meta = m;
        return m;
    }
    /** frisches Einmal-Token; wirft nur Fehler OHNE Zugangsdaten */
    async fetchToken(expect) {
        const g = this.gn();
        if (!g.token()) throw new UserError(MSG.guest);
        let j;
        try { j = await g.api('POST', 'voice/token', {}, { internal: true }); }
        catch (e) { throw new UserError('Sprach-Zugang nicht erhältlich: ' + scrub(e && e.message)); }
        const host = str(j && j.host), port = j && j.port !== undefined ? Number(j.port) : 64738;
        const username = str(j && j.username).slice(0, 128), password = j && typeof j.password === 'string' ? j.password : '';
        if (!/^[a-z0-9.\-[\]:]{1,253}$/i.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !username || !PW_RX.test(password)) throw new UserError(MSG.badToken);
        if (expect && (expect.host !== host || expect.port !== port)) throw new UserError(MSG.hostChanged);
        const pd = j.panic_default;
        return { host, port, username, password, panic_default: PANIC_MODES.includes(pd) ? pd : '' };
    }

    // ---------------------------------------------------------------- NSFW / 18+
    /** 18+-Kanäle erlaubt? NSFW-Modus (Verified 18+ + Freischaltung), nicht privat, keine noch nicht aufgehobene Panik. Fehler → nein. */
    adultAllowed() {
        let ok = false;
        const n = this.app.nsfw;
        try { const a = n && n.access(); ok = !!(a && a.unlocked) && !n.private && (!this.app.nsfwhub || this.app.nsfwhub.allowed('voice')); } catch (e) { ok = false; }   // 9.4: Einverständnis + gemeinsame Grenzen
        if (this.panicLock) {
            // aufgehoben durch Entwarnung (nsfw.allClear setzt panicAt = 0) oder bewusstes Wieder-Einschalten von NSFW nach der Panik
            if (!ok) this.lockSawOff = true;
            if ((ok && this.lockSawOff) || (n && n.panicAt === 0)) { this.panicLock = false; this.lockSawOff = false; }
        }
        return ok && !this.panicLock;
    }
    channelInfo(id) { return this.client ? this.client.channels.get(id) || null : null; }
    /** 18+ (auch als Unterkanal eines 18+-Kanals) */
    isAdult(id) {
        let cur = id;
        for (let i = 0; i < 64 && cur !== null && cur !== undefined; i++) {
            const m = this.meta.get(cur);
            if (m && m.adult) return true;
            const c = this.channelInfo(cur);
            cur = c ? c.parent : null;
        }
        return false;
    }
    /** bekannt = Wurzel oder von der Webseite gelistet. Unbekannte Kanäle gelten beim Sperren als verdächtig (fail-closed). */
    known(id) { return id === 0 || this.meta.has(id); }
    suspect(id) { return this.isAdult(id) || !this.known(id); }
    visible(id, allowed = this.adultAllowed()) { return this.known(id) && !!this.channelInfo(id) && (allowed || !this.isAdult(id)); }
    myChannel() { const me = this.client && this.client.me(); return me ? me.channel_id : null; }
    inLockedChannel(allowed = this.adultAllowed()) { const ch = this.myChannel(); return ch !== null && !allowed && this.suspect(ch); }
    /** allgemeiner Kanal: „GhostNode“, sonst der erste öffentliche, nicht-18+-Kanal */
    lobbyId() {
        const cand = [...this.meta.entries()].filter(([id, m]) => !m.adult && !this.isAdult(id) && this.channelInfo(id));
        const named = cand.find(([, m]) => m.name.toLowerCase() === 'ghostnode');
        if (named) return named[0];
        const pub = cand.filter(([, m]) => m.kind === 'public').sort((a, b) => a[1].position - b[1].position || a[0] - b[0]);
        return pub.length ? pub[0][0] : null;
    }
    /** 18+-Kanal verlassen (Wechsel in den allgemeinen Kanal; geht das nicht oder dauert es zu lange: trennen) */
    leaveAdult() {
        const c = this.client;
        if (!c || c.state !== 'ready' || !this.inLockedChannel(false)) return '';
        const lobby = this.lobbyId();
        if (lobby === null) { this.disconnect(); return 'disconnected'; }
        if (Date.now() - this.leavingAt < this.o.leaveMs) return 'leaving';
        try { c.join(lobby); } catch (e) { this.disconnect(); return 'disconnected'; }
        this.leavingAt = Date.now();
        clearTimeout(this.timers.leave);
        this.timers.leave = setTimeout(() => { this.timers.leave = null; if (this.client === c && this.inLockedChannel()) this.disconnect(); }, this.o.leaveMs);
        if (this.timers.leave.unref) this.timers.leave.unref();
        return 'left';
    }
    /** Prüfung bei jeder Zustandsänderung und im Takt: NSFW aus / Panik → 18+-Kanal sofort verlassen, Liste ändert sich */
    check() {
        const allowed = this.adultAllowed();
        if (!allowed) this.leaveAdult();
        if (allowed !== this.lastAllowed) { this.lastAllowed = allowed; this.pushState(); }
    }
    /** Haken aus account.notifyAccess (NSFW aus/Freigabe weg) */
    onNsfwChange() { try { this.check(); } catch (e) { /* Haken darf nie stören */ } }

    /** Haken aus nsfw.panic() – SYNCHRON, vor allen anderen Panik-Schritten. Gibt einen kurzen Text für die Panik-Meldung zurück. */
    onPanic() {
        const active = !!(this.client && LIVE.includes(this.client.state));
        this.panicLock = true; this.lockSawOff = false;
        this.muteNow();                                 // A: immer zuerst, wirkt lokal sofort (auch ohne Server-Antwort)
        let mode = 'mute';
        try { mode = panicMode(this.cfg().panic_voice); } catch (e) { mode = 'mute'; }
        let left = '';
        try { left = this.leaveAdult(); } catch (e) { left = ''; }
        if (mode === 'disconnect' && this.client) { this.disconnect(); this.panicClosed = true; }
        else if (left === 'disconnected') this.panicClosed = true;
        this.pushState();
        if (!active) return '';
        return [MSG.panicMute, left === 'left' || left === 'leaving' ? MSG.panicLeft : '', mode === 'disconnect' || left === 'disconnected' ? MSG.panicOff : ''].filter(Boolean).join(' · ');
    }

    // ---------------------------------------------------------------- Verbindung
    attachClient(c) {
        c.on('user', u => {
            if (this.client !== c) return;
            if (u.session === c.session) { if (!this.inLockedChannel()) { this.leavingAt = 0; clearTimeout(this.timers.leave); this.timers.leave = null; } this.check(); }
            this.applyVolume(u);
            this.pushState();
        });
        c.on('userRemove', info => { if (this.client === c) { this.post({ t: 'remove', session: info.session }); this.pushState(); } });
        c.on('channel', ch => { if (this.client !== c) return; if (!this.known(ch.id)) this.scheduleMeta(); this.pushState(); });
        c.on('channelRemove', () => { if (this.client === c) this.pushState(); });
        c.on('ready', () => {
            if (this.client !== c) return;
            this.lastError = '';
            try { if (this.micBlocked || this.deaf) c.setSelf(this.deaf ? { deaf: true } : { mute: true }); } catch (e) { /* egal */ }
            for (const u of c.users.values()) this.applyVolume(u);
            this.check(); this.pushState();
        });
        c.on('disconnect', d => { if (this.client === c) { this.lastError = scrub(d && d.error); this.pushState(); } });
        c.on('state', s => {
            if (this.client !== c) return;
            if (s === 'closed') { this.stopTimers(); this.post({ t: 'stop' }); }
            this.pushState();
        });
    }
    scheduleMeta() {
        if (this.timers.meta) return;
        this.timers.meta = setTimeout(() => { this.timers.meta = null; this.loadMeta().then(() => { this.check(); this.pushState(); }).catch(() => {}); }, 2000);
        if (this.timers.meta.unref) this.timers.meta.unref();
    }
    async connect() {
        if (this.client && LIVE.includes(this.client.state)) return this.status();
        const g = this.gn();
        if (!g.token()) throw new UserError(MSG.guest);
        this.cleanup();
        this.lastError = ''; this.panicClosed = false;
        try { await this.loadMeta(); } catch (e) { throw new UserError(MSG.channels + ': ' + scrub(e && e.message)); }
        let first = await this.fetchToken();
        const { host, port } = first;
        if (first.panic_default && this.rawCfg().panic_voice === undefined) { const c = this.cfg(); c.panic_voice = first.panic_default; this.storeCfg(c); }
        const cfg = this.cfg();
        const c = new this.o.Client({
            ...this.o.clientOpts, host, port,
            // vor JEDER Verbindung frisches Token (erste Verbindung: das gerade geholte); nie in this.* gemerkt
            getCredentials: async () => {
                let t = first; first = null;
                if (!t) { t = await this.fetchToken({ host, port }); this.loadMeta().catch(() => {}); }
                return { username: t.username, password: t.password };
            },
        });
        this.client = c;
        this.attachClient(c);
        this.transport = new this.o.Transport(c, { udp: cfg.udp, ...this.o.transportOpts });
        const tr = this.transport;
        tr.on('audio', p => { if (this.transport === tr) this.onAudio(p); });
        tr.on('warn', () => {});
        if (this.app.nsfw && typeof this.app.nsfw.panicActive === 'function' && this.app.nsfw.panicActive()) { this.panicLock = true; this.micBlocked = true; }
        this.post({ t: 'start', mode: cfg.mode, ptt_key: cfg.ptt_key, vad_threshold: cfg.vad_threshold, muted: this.micBlocked, deaf: this.deaf });
        try { await c.connect(); }
        catch (e) {
            const msg = scrub(e && e.message) || 'Verbindung fehlgeschlagen.';
            if (this.client === c) this.cleanup();
            this.lastError = msg;
            throw new UserError(msg);
        }
        if (this.client !== c) throw new UserError(this.lastError || MSG.notConnected);
        this.startWatch();
        return this.status();
    }
    startWatch() {
        if (this.timers.watch) return;
        this.timers.watch = setInterval(() => { try { this.check(); } catch (e) { /* egal */ } }, this.o.watchMs);
        if (this.timers.watch.unref) this.timers.watch.unref();
    }
    stopTimers() { for (const k of Object.keys(this.timers)) { if (this.timers[k]) { clearTimeout(this.timers[k]); clearInterval(this.timers[k]); } this.timers[k] = null; } }
    cleanup() {
        this.stopTimers();
        const tr = this.transport, c = this.client;
        this.transport = null; this.client = null; this.leavingAt = 0;
        if (tr) { try { tr.stop(); } catch (e) { /* egal */ } }
        if (c) { try { c.close(); } catch (e) { /* egal */ } }
    }
    /** trennen; kein automatisches Neuverbinden bis zum nächsten v2_connect */
    disconnect() {
        const had = !!this.client;
        this.cleanup();
        this.post({ t: 'stop' });
        if (had) this.pushState();
        return this.status();
    }
    requireReady() { if (!this.client || this.client.state !== 'ready') throw new UserError(MSG.notConnected); return this.client; }

    // ---------------------------------------------------------------- Steuerung
    join(id) {
        const c = this.requireReady();
        id = Number(id);
        if (!Number.isInteger(id) || !this.known(id) || !this.channelInfo(id)) throw new UserError(MSG.noChannel);
        if (this.isAdult(id) && !this.adultAllowed()) throw new UserError(MSG.adult);
        c.join(id);
        return this.status();
    }
    /** Mikro SOFORT aus: Backend verwirft ab jetzt jeden Rahmen, Renderer bekommt muteNow, Server self_mute. Synchron, wirft nie. */
    muteNow() {
        this.micBlocked = true;
        this.post({ t: 'mute' });
        try { if (this.client && this.client.state === 'ready') this.client.setSelf({ mute: true }); } catch (e) { /* egal */ }
    }
    /** 9.9 Bühne (Club-Event): Zuhörer bleiben stumm, bis die Leitung Sprechrecht gibt. Absprache-Ebene – der Mumble-Server erzwingt das nicht. */
    setStage(title) {
        const was = !!this.stageLock;
        this.stageLock = title ? String(title).slice(0, 60) : '';
        if (this.stageLock && !was) { this.stageMuted = !this.micBlocked; this.muteNow(); }
        else if (!this.stageLock && was) {
            const undo = this.stageMuted; this.stageMuted = false;
            if (undo && !this.panicLock && !this.deaf) this.setMute(false);   // nur zurück, wenn WIR stumm gestellt haben – nie gegen Panik/Taubschaltung
        }
    }
    setMute(on) {
        if (!on && this.stageLock) throw new UserError('Du bist Zuhörer auf der Bühne „' + this.stageLock + '“ – hebe die Hand, dann gibt dir die Leitung das Wort.');
        if (on) { this.muteNow(); return this.status(); }
        if (this.deaf) this.setDeaf(false);
        this.micBlocked = false;
        try { if (this.client && this.client.state === 'ready') this.client.setSelf({ mute: false }); } catch (e) { /* egal */ }
        this.post({ t: 'unmute' });
        return this.status();
    }
    setDeaf(on) {
        this.deaf = !!on;
        if (this.deaf) this.muteNow();
        try { if (this.client && this.client.state === 'ready') this.client.setSelf({ deaf: this.deaf }); } catch (e) { /* egal */ }
        this.post({ t: 'deaf', on: this.deaf });
        return this.status();
    }
    setPtt(down) { this.post({ t: 'ptt', down: !!down }); return { ok: true }; }
    /** Lautstärke/Stummschalten je Person – gespeichert nach Mumble-user_id (nicht Session), ohne user_id nur für diese Sitzung */
    setVolume(input) {
        const c = this.client;
        let uid = input.user_id !== undefined && input.user_id !== '' ? Number(input.user_id) : null;
        const session = input.session !== undefined && input.session !== '' ? Number(input.session) : null;
        if (uid === null && session !== null && c) { const u = c.users.get(session); if (u && Number.isInteger(u.user_id) && u.user_id >= 0) uid = u.user_id; }
        if (uid !== null && (!Number.isInteger(uid) || uid < 0)) throw new UserError('Ungültige Person.');
        if (uid === null && (session === null || !Number.isInteger(session))) throw new UserError('Ungültige Person.');
        const volume = clampVol(input.volume === undefined ? 100 : input.volume), muted = yes(input.muted);
        if (uid !== null) {
            const cfg = this.cfg();
            delete cfg.volumes[uid];
            if (volume !== 100 || muted) cfg.volumes[uid] = { volume, muted };
            const keys = Object.keys(cfg.volumes);
            while (keys.length > MAX_VOLUMES) delete cfg.volumes[keys.shift()];
            this.storeCfg(cfg);
        }
        if (c) for (const u of c.users.values()) if ((uid !== null && u.user_id === uid) || u.session === session) this.post({ t: 'volume', session: u.session, volume, muted });
        return { ok: true, user_id: uid, volume, muted };
    }
    applyVolume(u) {
        if (!u || !Number.isInteger(u.user_id) || u.user_id < 0) return;
        const v = this.cfg().volumes[u.user_id];
        if (v) this.post({ t: 'volume', session: u.session, volume: v.volume, muted: v.muted });
    }

    // ---------------------------------------------------------------- Audio-Brücke (MessagePort)
    /** Port aus main.js (MessageChannelMain) bzw. Test-Attrappe: postMessage(obj), on('message', e => e.data), start(), close() */
    attachPort(port) {
        if (this.port && this.port !== port) { try { this.port.close(); } catch (e) { /* egal */ } }
        this.port = port;
        port.on('message', e => { if (this.port === port) this.fromRenderer(e && e.data); });
        if (typeof port.on === 'function') port.on('close', () => { if (this.port === port) this.port = null; });
        if (typeof port.start === 'function') port.start();
        this.hello();
    }
    post(m) { if (!this.port) return; try { this.port.postMessage(m); } catch (e) { /* Renderer weg */ } }
    hello() {
        const cfg = this.cfg();
        this.post({ t: 'cfg', mode: cfg.mode, ptt_key: cfg.ptt_key, vad_threshold: cfg.vad_threshold });
        this.post({ t: this.micBlocked ? 'mute' : 'unmute' });
        this.post({ t: 'deaf', on: this.deaf });
        if (this.client) for (const u of this.client.users.values()) this.applyVolume(u);
        this.pushState();
    }
    pushState() { if (this.port) this.post({ t: 'state', status: this.status() }); }
    /** Sprachpaket vom Server → Renderer (nicht, solange man in einem gesperrten 18+-Kanal steckt) */
    onAudio(p) {
        if (!this.port || this.deaf || !p || p.session === undefined) return;
        if (this.inLockedChannel()) return;
        const opus = p.opus ? new Uint8Array(p.opus) : new Uint8Array(0);
        this.post({ t: 'audio', session: Number(p.session), frame: Number(p.frame) || 0, opus, terminator: !!p.terminator });
    }
    /** Nachricht vom Renderer: 'audio' (eigener Opus-Rahmen) oder 'hello' */
    fromRenderer(m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'hello') return this.hello();
        if (m.t !== 'audio') return;
        if (this.micBlocked || this.deaf || !this.transport || !this.client || this.client.state !== 'ready') return;   // Panik/Stumm: nichts geht raus
        if (this.inLockedChannel()) return;
        let opus;
        if (m.opus instanceof Uint8Array) opus = Buffer.from(m.opus.buffer, m.opus.byteOffset, m.opus.byteLength);
        else if (m.opus instanceof ArrayBuffer) opus = Buffer.from(m.opus);
        else return;
        if (opus.length > 1000) return;
        try { this.transport.sendAudio({ opus: Buffer.from(opus), frame: Math.max(0, int(m.frame)), terminator: !!m.terminator }); } catch (e) { /* ungültig → verwerfen */ }
    }

    // ---------------------------------------------------------------- Zustand
    status() {
        const allowed = this.adultAllowed(), cfg = this.cfg(), c = this.client;
        const out = {
            available: true, account: this.hasAccount(), state: c ? c.state : 'idle', connected: !!(c && c.state === 'ready'),
            error: scrub(this.lastError), adult_allowed: allowed, panic_voice: cfg.panic_voice, panic_closed: this.panicClosed,
            mode: cfg.mode, ptt_key: cfg.ptt_key, vad_threshold: cfg.vad_threshold, udp: cfg.udp,
            mic_blocked: this.micBlocked, stage: this.stageLock || '', deaf: this.deaf, e2e: false, host: '', port: 0, session: null, channel: null,
            self_mute: false, self_deaf: false, welcome: '', channels: [], users: [], transport: null,
        };
        if (!c) return out;
        const s = c.status();
        Object.assign(out, { host: s.host, port: s.port, session: s.session, self_mute: s.self_mute, self_deaf: s.self_deaf, welcome: s.welcome, server: s.server, opus: s.opus, rtt: s.rtt });
        if (!out.error && s.error) out.error = scrub(s.error);
        out.channel = s.channel !== null && this.visible(s.channel, allowed) ? s.channel : null;
        out.channels = s.channels.filter(ch => this.visible(ch.id, allowed)).map(ch => {
            const m = this.meta.get(ch.id) || {};
            return { id: ch.id, parent: ch.parent, name: m.name || ch.name, server_name: ch.name, kind: m.kind || 'public', adult: this.isAdult(ch.id), position: m.position || ch.position, can_enter: ch.can_enter !== false, max_users: ch.max_users };
        });
        const vis = new Set(out.channels.map(ch => ch.id));
        const vols = cfg.volumes;
        out.users = s.users.filter(u => vis.has(u.channel_id) || u.session === s.session).map(u => {
            const v = Number.isInteger(u.user_id) ? vols[u.user_id] : null;
            return { session: u.session, name: u.name, user_id: u.user_id, channel_id: vis.has(u.channel_id) ? u.channel_id : null, self: u.session === s.session,
                mute: u.mute, deaf: u.deaf, suppress: u.suppress, self_mute: u.self_mute, self_deaf: u.self_deaf, volume: v ? v.volume : 100, muted_local: v ? v.muted : false };
        });
        if (this.transport) { const t = this.transport.status(); out.transport = { mode: t.mode, fmt: t.fmt, udp_rtt: t.udp_rtt, good: t.good, late: t.late, lost: t.lost }; }
        return out;
    }

    async action(act, input = {}) {
        switch (act) {
            case 'v2_status': return this.status();
            case 'v2_connect': return await this.connect();
            case 'v2_disconnect': return this.disconnect();
            case 'v2_join': return this.join(input.channel);
            case 'v2_mute': return this.setMute(input.on === undefined ? !this.micBlocked : yes(input.on));
            case 'v2_deaf': return this.setDeaf(input.on === undefined ? !this.deaf : yes(input.on));
            case 'v2_ptt': return this.setPtt(yes(input.down));
            case 'v2_volume': return this.setVolume(input);
            case 'v2_cfg': { const c = this.cfg(); delete c.volumes; return c; }
            case 'v2_settings': { const c = this.saveCfg(input); delete c.volumes; return Object.assign(c, { ok: true }); }
            default: throw new UserError('Unbekannte Aktion.');
        }
    }
}

module.exports = { Voice2, panicMode, scrub, MSG, PANIC_MODES };
