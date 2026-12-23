'use strict';
/*
 * 5.2: VRC Nexus Watch – Gegenstelle für die Wear-OS-App (apps/vrc-nexus-watch).
 *  - eigener kleiner HTTP-Server im Heimnetz (Standard-Port 17874), nur wenn eingeschaltet
 *  - Suche per UDP (Port 17873): Uhr fragt „NXW?1“, die App antwortet mit Name + Port
 *  - Kopplung mit 6-stelligem Code (wechselt nach jeder Kopplung, höchstens 5 Fehlversuche je 10 min),
 *    danach eigener Schlüssel je Gerät (9.4: per ECDH ausgehandelt, nie übertragen; jede Anfrage signiert und verschlüsselt – lanlink.js „NXL1“).
 *    Ältere Geräte (Schlüssel im Klartext-Kopf) werden abgewiesen und müssen nach dem Update neu gekoppelt werden.
 *  - Puls vom Uhr-Sensor (Quelle „watch“), Status für die Uhr, Aktionen: Panik/Entwarnung, Consent-Ampel,
 *    Spielzeug stoppen, Schlafmodus, Privat-Modus – 18+-Aktionen nur mit NSFW-Freigabe (prüft das jeweilige Modul)
 */
const Z = require('./zeichen');   // eigene Zeichen (Schrift der Oberfläche) – alles, was die App verlässt, bleibt reiner Text
const http = require('http');
const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');
const { str, int, cut, UserError } = require('./util');

const DEF = { on: false, port: 17874, devices: [], theme: 'cyber', theme_at: 0, bg: 'none', bg_dim: 55, bg_rev: '', shake: 'off', quick: null };
const SHAKE = ['off', 'stop', 'safeword'];   // 8.2: Schüttel-Geste an der Uhr
/** 5.2.3: Themen der Uhr (Farben als #RRGGBB: Hintergrund, Akzent, Highlight, Gefahr, Text gedämpft) */
const THEMES = {
    cyber:  { name: 'Cyber',            bg: '#0B1016', accent: '#38D5E6', hi: '#F3C262', danger: '#FF5555', muted: '#8A93A6', grad: ['#0B1016', '#0E2A33'] },
    neon:   { name: 'Neon',             bg: '#16061F', accent: '#FF3DCB', hi: '#B57BFF', danger: '#FF4D6D', muted: '#A08AB0', grad: ['#16061F', '#3A0B4A'] },
    ocean:  { name: 'Ozean',            bg: '#061320', accent: '#3AA0FF', hi: '#5FF2E0', danger: '#FF6B6B', muted: '#86A0B8', grad: ['#061320', '#0B3B5C'] },
    forest: { name: 'Wald',             bg: '#08140C', accent: '#4ADE80', hi: '#E9D57A', danger: '#F87171', muted: '#8FA597', grad: ['#08140C', '#173A22'] },
    sunset: { name: 'Sonnenuntergang',  bg: '#1A0B0B', accent: '#FF8A4C', hi: '#FFD166', danger: '#FF4D4D', muted: '#B89A8F', grad: ['#1A0B0B', '#4A1A2C'] },
    amoled: { name: 'AMOLED',           bg: '#000000', accent: '#FFFFFF', hi: '#D0D0D0', danger: '#FF5555', muted: '#808080', grad: ['#000000', '#111111'] },
};
/** 8.0.8: harmlose VRChat-Eingaben fürs Handy (Taste kurz drücken) */
const PHONE_INPUTS = ['Jump', 'Voice', 'QuickMenuToggleLeft', 'Run'];
const BG_KINDS = ['none', 'gradient', 'image'], BG_MAX = 3 * 1024 * 1024;
/** 8.0.5: Uhr-App 2.0 – Zifferblätter für den Startbildschirm der Uhr */
const FACES = { classic: 'Klassisch (Puls + Kacheln)', big: 'Große Uhrzeit', analog: 'Analog mit Puls-Ring', minimal: 'Minimal (nur Zeit & Puls)', stats: 'Gesundheit (VR-Zeit, Pausen, Schritte)', friends: 'Freunde & Welt' };
/** 5.2.3: was ein gekoppeltes Handy am PC auslösen darf (feste Liste, 🔞-Aktionen prüfen ihre Freigabe selbst) */
const PHONE_ACTS = new Set(['nsfw_panic', 'nsfw_panic_full', 'nsfwx_safeword', 'nsfw_allclear', 'nsfw_private', 'nsfw_avatar', 'nsfw_boundaries', 'nsfw_consent', 'toys_set', 'toys_stop', 'toys_status', 'toys_surprise',
    'toys_pattern', 'toys_pattern_stop', 'toys_consent', 'toys_edge_release', 'toys_climax', 'toys_scene_stop', 'toys3_get', 'toys3_game', 'toys3_hold', 'toys3_game_stop',
    'comfort_get', 'comfort_sleep', 'preset_list', 'preset_apply', 'client_macros', 'client_macro_run', 'client_osc', 'hr_get',
    'toys_lab_fade_now', 'toys_lab_group_stop', 'n18_private_all']);   // 8.2 · 9.4: Ein-Klick-Privat vom Handy (an alle Geräte): sanft ausklingen, Gerätegruppe stoppen (Spielzeug-Labor)
/** 8.2: Sicherheits-Aktionen gehen immer – auch wenn 18+ auf dem Gerät ausgeblendet ist */
const SAFETY_ACTS = new Set(['nsfw_panic', 'nsfw_panic_full', 'nsfwx_safeword', 'toys_stop', 'toys_lab_group_stop']);
const NSFW_WATCH = new Set(['allclear', 'private', 'consent', 'toy_level', 'toy_pattern', 'toy_pattern_stop', 'toy_surprise', 'toy_fade']);   // Uhr-Aktionen, die 🔞 sind (Panik, Safeword, Stopp gehören nicht dazu)
/** 8.2: Chatbox-Schnelltexte für die Uhr (am PC änderbar, höchstens 8) */
const QUICK = ['👋 Hallo!', 'BRB – bin gleich zurück', 'AFK', '🔇 Mikro aus', 'Danke! 💙', '😴 Gute Nacht'];
const QUICK_MAX = 8, QUICK_LEN = 80;
const DISC_PORT = 17873, MAX_DEV = 5, MAX_BODY = 4096;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
/** 8.2: Schnelltexte prüfen – Liste oder Text (eine Zeile je Eintrag); leer → null (= Standardliste) */
function cleanQuick(v) {
    const list = (Array.isArray(v) ? v : str(v).split(/\r?\n/)).map(x => cut(str(x).replace(/[\r\n\t]/g, ' ').trim(), QUICK_LEN)).filter(Boolean);
    if (list.length > QUICK_MAX) throw new UserError('Höchstens ' + QUICK_MAX + ' Schnelltexte.');
    return list.length ? list : null;
}
const newPin = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const { makeBat } = require('./watchbat');
const LL = require('./lanlink');
const OLD = 'Sicherheits-Update: bitte die Uhr-/Handy-App bzw. VRC Nexus aktualisieren und neu koppeln.';

class Watch {
    constructor(app) {
        this.app = app;
        this.server = null; this.udp = null; this.port = 0; this.error = '';
        this.pin = newPin(); this.fails = []; this.seen = {}; this.ver = {}; this.buzz = {}; this.batt = {}; this.batOut = makeBat(Date.now);
        this.verify = LL.verifier(); this.keys = new Map();
        setTimeout(() => this.apply(), 0);
    }
    cfg() { try { return Object.assign({}, DEF, JSON.parse(this.app.db.setting('watch_cfg', '{}')) || {}); } catch (e) { return Object.assign({}, DEF); } }
    saveCfg(c) {
        const n = this.cfg();
        if (c.on !== undefined) n.on = c.on === true || c.on === '1';
        if (c.port !== undefined) n.port = Math.max(1024, Math.min(65535, int(c.port) || DEF.port));
        if (c.devices !== undefined) n.devices = c.devices;
        if (c.shake !== undefined) { if (!SHAKE.includes(str(c.shake))) throw new UserError('Geste: off, stop oder safeword.'); n.shake = str(c.shake); }
        if (c.theme !== undefined) { if (!THEMES[str(c.theme)]) throw new UserError('Unbekanntes Thema.'); n.theme = str(c.theme); n.theme_at = Date.now(); }
        if (c.bg !== undefined) { if (!BG_KINDS.includes(str(c.bg))) throw new UserError('Unbekannter Hintergrund.'); if (c.bg === 'image' && !this.bgFile()) throw new UserError('Erst ein Bild hochladen.'); n.bg = str(c.bg); n.theme_at = Date.now(); }
        if (c.bg_dim !== undefined) { n.bg_dim = Math.max(0, Math.min(85, int(c.bg_dim))); n.theme_at = Date.now(); }
        if (c.bg_rev !== undefined) n.bg_rev = str(c.bg_rev);
        if (c.face !== undefined) { if (!FACES[str(c.face)]) throw new UserError('Unbekanntes Zifferblatt.'); n.face = str(c.face); n.theme_at = Date.now(); }
        if (c.quick !== undefined) n.quick = cleanQuick(c.quick);   // 8.2: Schnelltexte (leer = Standard)
        this.app.db.setSetting('watch_cfg', JSON.stringify(n));
        this.apply();
        return n;
    }
    addresses() {
        const out = [];
        for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
        return out;
    }
    // ---------- 5.2.3: Design (Thema & Hintergrund) ----------
    bgPath() { return require('path').join((this.app.tools && this.app.tools.userData) || os.tmpdir(), 'watch-bg.bin'); }
    bgFile() { try { const b = require('fs').readFileSync(this.bgPath()); return b.length ? b : null; } catch (e) { return null; } }
    setBg(dataUrl) {
        const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(str(dataUrl));
        if (!m) throw new UserError('Bitte ein JPG-, PNG- oder WebP-Bild wählen.');
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > BG_MAX) throw new UserError('Bild zu groß (max. 3 MB).');
        const sig = buf.subarray(0, 12).toString('hex');
        if (!/^ffd8ff|^89504e47|^52494646.{8}57454250/.test(sig)) throw new UserError('Keine gültige Bilddatei.');
        require('fs').writeFileSync(this.bgPath(), buf);
        return this.saveCfg({ bg: 'image', bg_rev: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) });
    }
    clearBg() { try { require('fs').unlinkSync(this.bgPath()); } catch (e) { /* schon weg */ } return this.saveCfg({ bg: 'none', bg_rev: '' }); }
    look() { const c = this.cfg(); return { theme: c.theme, face: FACES[c.face] ? c.face : 'classic', colors: THEMES[c.theme] || THEMES.cyber, at: c.theme_at, bg: c.bg === 'image' && !c.bg_rev ? 'none' : c.bg, bg_dim: c.bg_dim, bg_rev: c.bg_rev }; }
    online(id) { return Date.now() - (this.seen[id] || 0) < 20000; }

    status() {
        const c = this.cfg();
        return { cfg: { on: c.on, port: c.port, shake: c.shake || 'off' }, look: this.look(), faces: FACES, themes: Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v])), has_bg: !!this.bgFile(),
            heart: this.app.heart ? { bpm: this.app.heart.active ? this.app.heart.bpm : 0, from: this.app.heart.from || '', source: this.app.heart.cfg().source } : null, running: !!this.server, error: this.error, pin: c.on ? this.pin : '', addresses: this.addresses(),
            devices: c.devices.map(d => ({ id: d.id, name: d.name, kind: d.kind || 'watch', added: d.added, legacy: !d.key, last: this.seen[d.id] || d.last || 0, online: this.online(d.id), ver: this.ver[d.id] || '', battery: this.batt[d.id] === undefined ? null : this.batt[d.id], nsfw: d.nsfw !== false,
                adult: (d.kind || 'watch') === 'watch' ? !!d.adult : null, adult_off: (d.kind || 'watch') === 'watch' && !d.adult ? str(d.adult_off) : '' })), quick: this.quick(), quick_default: QUICK };
    }

    // ---------- Server ----------
    apply() {
        this.hookPanic();
        const c = this.cfg();
        if (!c.on) return this.stop();
        if (this.server && this.port === c.port) return;
        this.stop();
        const srv = http.createServer((req, res) => this.handle(req, res).catch(e => this.send(res, e instanceof UserError ? 400 : 500, { error: e.message || 'Fehler' })));
        srv.on('error', e => { this.error = e.code === 'EADDRINUSE' ? 'Port ' + c.port + ' ist schon belegt.' : e.message; this.server = null; this.port = 0; });
        srv.listen(c.port, '0.0.0.0', () => { this.error = ''; });
        this.server = srv; this.port = c.port;
        try {
            const u = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            u.on('message', (m, r) => {
                if (String(m).trim() !== 'NXW?1' || !this.server) return;
                const name = cut(str((this.app.vrc.account() || {}).display_name) || os.hostname(), 40);
                u.send(JSON.stringify({ nexus: 'watch', v: 1, port: this.port, name }), r.port, r.address);
            });
            u.on('error', () => { try { u.close(); } catch (e) { /* egal */ } if (this.udp === u) this.udp = null; });
            u.bind(DISC_PORT);
            this.udp = u;
        } catch (e) { this.udp = null; }
    }
    stop() {
        if (this.server) { try { this.server.close(); } catch (e) { /* egal */ } }
        if (this.udp) { try { this.udp.close(); } catch (e) { /* egal */ } }
        this.server = null; this.udp = null; this.port = 0;
    }
    send(res, code, data) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(Z.klarAlles(data))); }
    body(req, max = MAX_BODY) {
        return new Promise((ok, bad) => {
            let n = 0; const chunks = [];
            req.on('data', c => { n += c.length; if (n > max) { bad(new UserError('Anfrage zu groß.')); req.destroy(); } else chunks.push(c); });
            req.on('end', () => { try { ok(JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}); } catch (e) { bad(new UserError('Ungültige Anfrage.')); } });
            req.on('error', bad);
        });
    }
    /** 9.4: Geräte-Schlüssel (verschlüsselt gespeichert, entschlüsselt zwischengespeichert) */
    crypt() { return this.app.vrc && this.app.vrc.crypt; }
    keyOf(id) {
        const d = this.cfg().devices.find(x => x.id === id);
        if (!d || !d.key) return null;
        if (this.keys.has(d.key)) return this.keys.get(d.key);
        let k = null;
        try { const c = this.crypt(); const raw = c ? c.decrypt(d.key) : d.key; const b = Buffer.from(str(raw), 'base64'); if (b.length === 32) k = b; } catch (e) { k = null; }
        if (k) this.keys.set(d.key, k);
        return k;
    }
    /** geprüfte Anfrage → { dev, v } (v: Prüfergebnis mit sealRes) oder null */
    device(req, raw, path) {
        let v;
        try { v = this.verify(req.headers, req.method, path, raw, id => this.keyOf(id)); } catch (e) { return null; }
        const d = this.cfg().devices.find(x => x.id === v.id);
        if (!d) return null;
        this.seen[d.id] = Date.now(); const ver = str(req.headers['x-nexus-watch-version']); if (/^\d+\.\d+\.\d+$/.test(ver)) this.ver[d.id] = ver; const b = str(req.headers['x-nexus-battery']); if (/^\d{1,3}$/.test(b) && +b <= 100) this.batt[d.id] = +b;   // 8.2: Akkustand für den Geräte-Hub
        return { dev: d, v };
    }
    raw(req, max) {
        return new Promise((ok, bad) => {
            let n = 0; const chunks = [];
            req.on('data', c => { n += c.length; if (n > max) { bad(new UserError('Anfrage zu groß.')); req.destroy(); } else chunks.push(c); });
            req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
            req.on('error', bad);
        });
    }
    async handle(req, res) {
        const url = new URL(req.url, 'http://localhost');
        if (req.method !== 'POST' && !(req.method === 'GET' && ['/watch/state', '/watch/bg', '/watch/hello'].includes(url.pathname))) return this.send(res, 405, { error: 'Nur POST.' });
        if (url.pathname === '/watch/hello') return this.send(res, 200, { nexus: 'watch', v: 2, port: this.port, name: cut(str((this.app.vrc.account() || {}).display_name) || os.hostname(), 40) });
        if (url.pathname === '/watch/pair') return this.send(res, 200, this.pair(await this.body(req), req.socket.remoteAddress));
        if (req.headers['x-nexus-watch']) return this.send(res, 426, { error: OLD });   // 9.4: altes Gerät (Schlüssel im Klartext)
        const max = url.pathname === '/watch/sync' ? 1200000 : url.pathname === '/watch/bg' ? Math.ceil(BG_MAX * 1.9) + 400 : MAX_BODY * 2 + 200;
        const raw = await this.raw(req, max);
        const auth = this.device(req, raw, url.pathname);
        if (!auth) return this.send(res, 401, { error: 'Nicht gekoppelt.' });
        const { dev, v } = auth, b = v.body || {};
        // 9.4: alles ab hier versiegelt zurück (auch Fehler)
        const out = (code, data) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Nexus-Sealed': '1' }); res.end(v.sealRes(Z.klarAlles(data))); };
        try { return await this.route(url.pathname, req.method, dev, b, out); }
        catch (e) { return out(e instanceof UserError ? 400 : 500, { error: e.message || 'Fehler' }); }
    }
    async route(path, method, dev, b, out) {
        if (path === '/watch/sync') {   // 8.0.4: Heimnetz-Abgleich – nur gekoppelte PCs
            if (dev.kind !== 'pc' || !this.app.lansync) return out(403, { error: 'Nur für gekoppelte PCs.' });
            try { return out(200, this.app.lansync.serve(b)); } catch (e) { if (e.status === 409) return out(409, { ok: false, conflict: true, rev: e.rev }); throw e; }
        }
        if (path === '/watch/panic' && method === 'POST') {   // 8.2: Notfall-Stopp über alle gekoppelten PCs (nur abschalten, nie einschalten)
            if (dev.kind !== 'pc' || !this.app.lansync) return out(403, { error: 'Nur für gekoppelte PCs.' });
            return out(200, this.app.lansync.panicServe(b));
        }
        if (dev.kind === 'pc') return out(403, { error: 'Ein gekoppelter PC darf nur abgleichen.' });
        if (path === '/watch/state') { const st = this.state(dev); const bz = this.buzz[dev.id]; if (bz && Date.now() < bz) { st.buzz = bz; delete this.buzz[dev.id]; } return out(200, st); }
        if (path === '/watch/bg' && method === 'POST') {   // 5.2.4: Bild aus der Galerie der Uhr
            this.setBg(b.data);
            return out(200, { ok: true, msg: '\uE045 Hintergrund gespeichert.', state: this.state() });
        }
        if (path === '/watch/bg') {
            const f = this.bgFile();
            if (!f) return out(404, { error: 'Kein Bild.' });
            return out(200, { data: f.toString('base64') });
        }
        if (path === '/watch/heart') return out(200, this.heart(b));
        if (path === '/watch/action') return out(200, await this.action(str(b.a), b, dev));
        if (path === '/watch/act') return out(200, await this.phoneAct(b, dev));
        return out(404, { error: 'Unbekannt.' });
    }

    // ---------- Kopplung ----------
    pair(b, ip) {
        const t = Date.now();
        if (b.v !== 2 || !b.epub) throw new UserError(OLD);   // 9.4: Kopplung nur noch mit Schlüssel-Aushandlung
        this.fails = this.fails.filter(x => t - x < 600000);
        if (this.fails.length >= 5) throw new UserError('Zu viele falsche Codes – in 10 Minuten wieder versuchen.');
        if (!LL.pairProofOk(this.pin, b)) { this.fails.push(t); throw new UserError('Falscher Code.'); }
        const c = this.cfg();
        if (c.devices.filter(d => d.key).length >= MAX_DEV) throw new UserError('Schon ' + MAX_DEV + ' Geräte gekoppelt – erst eines in VRC Nexus entfernen.');
        const id = 'w' + crypto.randomBytes(4).toString('hex');
        const kind = b.kind === 'phone' ? 'phone' : b.kind === 'pc' ? 'pc' : 'watch';   // 8.0.4: „pc“ = anderer PC/Laptop, darf nur den Heimnetz-Abgleich
        const name = cut(str(b.name).replace(/[\r\n]/g, ' ').trim(), 40) || (kind === 'phone' ? 'Handy' : kind === 'pc' ? 'Laptop' : 'Uhr');
        // 8.2: Uhren übernehmen beim Koppeln die 18+-Freigabe des PCs (nur wenn der PC selbst freigegeben ist) – an diese Kopplung gebunden
        let adult = 0;
        if (kind === 'watch') { try { adult = this.app.nsfw && this.app.nsfw.access().unlocked ? t : 0; } catch (e) { adult = 0; } }
        const pcName = cut(str((this.app.vrc.account() || {}).display_name) || os.hostname(), 40);
        let acc;
        try { acc = LL.pairAccept(this.pin, b, id, { id, name: pcName, adult: !!adult }); } catch (e) { this.fails.push(t); throw new UserError('Kopplung fehlgeschlagen – Gerät neu starten und noch einmal versuchen.'); }
        const cr = this.crypt(), key = acc.key.toString('base64');
        c.devices.push(Object.assign({ id, name, kind, key: cr ? cr.encrypt(key) : key, v: 2, added: t, ip: cut(str(ip), 60) }, kind === 'watch' ? { adult, adult_off: adult ? '' : 'pair' } : {}));
        this.pin = newPin();
        this.saveCfg({ devices: c.devices });
        const h = this.app.heart;
        if (kind === 'watch' && h && h.cfg().source !== 'watch' && !h.active) h.save({ source: 'watch' });   // Uhr übernimmt, wenn die bisherige Quelle gerade nichts liefert
        if (this.app.tools && this.app.tools.alert) this.app.tools.alert(kind === 'phone' ? '📱 Handy gekoppelt' : kind === 'pc' ? '🏠 PC gekoppelt (Abgleich)' : '⌚ Uhr gekoppelt', name);
        return Object.assign({ ok: true, name: pcName }, acc.resp);
    }
    remove(id) { const c = this.cfg(); this.saveCfg({ devices: c.devices.filter(d => d.id !== str(id)) }); return this.status(); }

    // ---------- 8.2: 18+-Freigabe der Uhren (beim Koppeln vom PC übernommen) ----------
    /** jede Panik am PC (Knopf, Uhr, Handy, anderer PC) entzieht allen Uhren die Freigabe – einmalig in nsfw.panic eingehängt */
    hookPanic() {
        const n = this.app.nsfw;
        if (!n || typeof n.panic !== 'function' || n.panic.nxWatch) return;
        const orig = n.panic, self = this;
        const wrapped = function (...args) { try { self.revokeAdult('panic'); } catch (e) { /* Panik nie aufhalten */ } return orig.apply(this, args); };
        wrapped.nxWatch = true;
        n.panic = wrapped;
    }
    /** Freigabe aller (oder einer) Uhr entziehen; why: panic | pc (PC nicht mehr freigegeben) | manual */
    revokeAdult(why, id) {
        const c = this.cfg();
        let n = 0;
        for (const d of c.devices) if ((d.kind || 'watch') === 'watch' && d.adult && (!id || d.id === id)) { d.adult = 0; d.adult_off = why; n++; }
        if (n) this.saveCfg({ devices: c.devices });
        return n;
    }
    /** 🔞-Sicht für ein Gerät: { unlocked, reason } – Uhren brauchen zusätzlich ihre Kopplungs-Freigabe */
    adultAccess(dev) {
        const n = this.app.nsfw;
        if (dev && dev.nsfw === false) return { unlocked: false, reason: '🔞 ist auf diesem Gerät ausgeblendet (PC: Werkzeuge → Geräte).' };
        let acc;
        try { acc = n ? n.access() : { unlocked: false, reason: '' }; } catch (e) { acc = { unlocked: false, reason: '' }; }
        if (!dev || (dev.kind || 'watch') !== 'watch') return acc;
        // PC ausdrücklich nicht (mehr) freigegeben (NSFW aus, Panik, Altersprüfung abgelaufen) → Freigabe der Uhr erlischt.
        // Nur „nicht bei VRChat angemeldet“ (z. B. kurz nach dem Start) zählt nicht.
        if (!acc.unlocked) { if (acc.connected !== undefined && dev.adult) this.revokeAdult('pc', dev.id); return acc; }
        if (dev.adult === undefined) {   // vor 8.2 gekoppelt: einmalig übernehmen, solange der PC freigegeben ist
            const c = this.cfg(), d = c.devices.find(x => x.id === dev.id);
            if (d) { d.adult = Date.now(); d.adult_off = ''; this.saveCfg({ devices: c.devices }); }
            dev.adult = Date.now();
        }
        if (!dev.adult) return { unlocked: false, reason: dev.adult_off === 'panic' ? '🔞-Freigabe nach Panik entzogen – am PC unter Werkzeuge → Geräte „🔞 Freigabe übertragen“.' : '🔞-Freigabe fehlt – am PC unter Werkzeuge → Geräte „🔞 Freigabe übertragen“ oder neu koppeln.' };
        return acc;
    }
    quick() { const q = this.cfg().quick; return Array.isArray(q) && q.length ? q.slice(0, QUICK_MAX) : QUICK.slice(); }
    /** Spielzeug-Daten für die Uhr (nur mit 18+): Stärke, laufendes Muster, Musterliste, Ampel */
    toyInfo() {
        const t = this.app.toys;
        if (!t) return null;
        const pct = m => { let x = 0; try { for (const v of m.values()) x = Math.max(x, typeof v === 'number' ? v : Number(v && v.lv) || 0); } catch (e) { x = 0; } return Math.round(Math.max(0, Math.min(1, x)) * 100); };
        let patterns = [];
        try { patterns = t.allPatterns().slice(0, 24).map(p => ({ id: p.id, name: cut(str(p.name), 30) })); } catch (e) { patterns = []; }
        const p = t.pat, pn = p ? (p.surprise ? '🎁 Überraschung' : (patterns.find(x => x.id === p.id) || { name: '?' }).name) : '';
        return { connected: t.state === 'verbunden' || !!t.ws, devices: t.devices ? t.devices.size : 0, consent: t.consent || 'green',
            level: t.manual ? pct(t.manual) : 0, out: t.cur ? pct(t.cur) : 0,
            pattern: p ? { id: p.surprise ? '' : p.id, name: pn, left: p.until ? Math.max(0, Math.round((p.until - Date.now()) / 1000)) : 0 } : null,
            paused: !!(t.paused && Date.now() < t.paused.until), patterns };
    }

    // ---------- Daten ----------
    state(dev) {
        this.hookPanic();
        const a = this.app, g = a.game, st = g.state || {}, h = a.heart, n = a.nsfw;
        const acc = this.adultAccess(dev);   // 8.2: Geräte-Schalter + Kopplungs-Freigabe der Uhr
        // 5.2.2: 🔞-Knöpfe auch im Privat-Modus (Panik muss immer erreichbar sein) – nur Inhalte (Welt) werden im Privat-Modus ausgeblendet
        const nsfw = !!acc.unlocked, t = a.toys;
        const ts = nsfw && t ? this.toyInfo() : null;
        return { ok: true, t: Date.now(), world: n && n.private ? '' : cut(str(st.worldName), 60), players: st.players ? st.players.size : 0, running: !!st.running,
            bpm: h && h.active ? h.bpm : 0, hr_src: h ? h.cfg().source : 'off', private: !!(n && n.private), nsfw, nsfw_reason: nsfw ? '' : cut(str(acc.reason), 160), toys: ts,
            sleeping: !!(a.comfort && a.comfort.sleep), look: this.look(), shake: SHAKE.includes(this.cfg().shake) ? this.cfg().shake : 'off',
            adult: dev && (dev.kind || 'watch') === 'watch' ? !!dev.adult : undefined, quick: this.quick(),   // 8.2
            health: a.health ? (() => { try { return a.health.today(); } catch (e) { return null; } })() : null,   // 8.0.5: für das Zifferblatt „Gesundheit“
            coach_next: a.coach && a.coach.next ? Math.max(0, Math.round((a.coach.next.brk - Date.now()) / 60000)) : null,
            // 6.5: Zifferblatt-Daten und Benachrichtigungen (im Privat-Modus keine)
            friends: (() => { try { return a.vrc.friendList().filter(f => f.state === 'online').length; } catch (e) { return 0; } })(),
            bat: this.batInfo(),   // 9.0: Akkus der SteamVR-Geräte
            notes: this.notesSafe() };
    }
    /** 9.0: Akkus (Headset, Controller, Tracker) für die „Akkus“-Seite der Uhr – nur mit eingeschalteten SteamVR-Werkzeugen, gedrosselt */
    batInfo() {
        let src = null;
        try {
            const h = this.app.tools && this.app.tools.host, s = this.app.settings;
            if (h && h.vrTools && s && s.get('vr.tools') !== false) { const v = h.vrTools('state', {}); src = { enabled: true, devices: v && v.devices, warn: s.get('vr.bat_warn') }; }
        } catch (e) { src = null; }
        return this.batOut(src);
    }
    /** 6.5: Benachrichtigung für die Uhr merken (höchstens 8, 10 Minuten lang abrufbar) */
    note(title, body, meta) {
        const c = this.cfg(); if (!c.on || !(c.devices || []).length) return;   // nur mit gekoppelter Uhr
        this.notes = (this.notes || []).filter(x => Date.now() - x.t < 600000).slice(-7);
        const m = meta || {}, uid = /^usr_[\w-]+$/.test(str(m.uid)) ? str(m.uid) : '', loc = str(m.loc);
        const joinable = /^wrld_[^:]+:[^~]+(~region\([a-z]+\))?$/.test(loc) || /~(friends|hidden)\(/.test(loc) && loc.startsWith('wrld_');
        const custom = Array.isArray(m.replies) && m.replies.length ? m.replies.slice(0, 3).map(r => [cut(str(r[0]), 12), cut(str(r[1]), 24)]) : null;
        const replies = custom || (uid ? [...(joinable ? [['join', '🚪 Hin']] : []), ['request', '🙋 Einladen lassen'], ['ok', '👍']] : [['ok', '👍']]);
        this.noteSeq = (this.noteSeq || 0) + 1;
        this.notes.push({ id: this.noteSeq, t: Date.now(), title: cut(str(title), 80), body: cut(str(body), 120), replies, uid, loc, done: '', cb: typeof m.onReply === 'function' ? m.onReply : null });
    }
    notesSafe() { return this.app.nsfw && this.app.nsfw.private ? [] : this.notesFor(); }
    notesFor() { return (this.notes || []).filter(x => Date.now() - x.t < 600000 && !x.done).map(x => ({ id: x.id, t: x.t, title: x.title, body: x.body, replies: x.replies })); }
    async noteReply(id, reply) {
        const x = (this.notes || []).find(n => n.id === int(id));
        if (!x) throw new UserError('Benachrichtigung nicht mehr da.');
        if (!x.replies.some(r => r[0] === reply)) throw new UserError('Unbekannte Antwort.');
        x.done = reply;
        if (x.cb) { const r = await x.cb(reply); return { msg: (r && r.tip) || '👍' }; }   // 7.3: eigene Antworten (Check-in, Aftercare)
        if (reply === 'join') return Object.assign({ msg: '🚪 Einladung an dich – im Spiel annehmen' }, await this.app.post({ act: 'invite_self', location: x.loc }, {}));
        if (reply === 'request') return Object.assign({ msg: '🙋 Anfrage gesendet' }, await this.app.post({ act: 'request_invite', id: x.uid }, {}));
        return { msg: '👍' };
    }
    heart(b) {
        const h = this.app.heart;
        if (!h) throw new UserError('Puls gibt es nur in der Windows-App.');
        const src = h.cfg().source;
        if (src !== 'watch') {
            // 5.2.1: liefert die eingestellte Quelle gerade nichts (z. B. HypeRate nicht erreichbar), übernimmt die Uhr automatisch
            if (h.active && h.from !== 'watch') return { ok: false, ignored: true, msg: 'In VRC Nexus liefert gerade eine andere Puls-Quelle (' + src + ').', notes: this.notesSafe() };
            h.save({ source: 'watch' });
            h.switchedFrom = src;
        }
        if (b.steps !== undefined && this.app.diary) this.app.diary.setSteps(b.steps);   // 8.0.5: Schritte des Tages
        return { ok: h.push(int(b.bpm), 'watch'), switched: src !== 'watch' ? src : undefined, notes: this.notesSafe() };   // 6.5: Meldungen auch beim Puls-Senden
    }
    async action(a, b, dev) {
        const post = (act, x) => this.app.post(Object.assign({ act }, x || {}), {});
        let r;
        if (dev && dev.nsfw === false && NSFW_WATCH.has(a) && !(a === 'consent' && str(b.light) === 'red')) throw new UserError('🔞 ist auf diesem Gerät ausgeblendet – nur Panik, Safeword und Stopp.');   // 8.2
        if (dev && (dev.kind || 'watch') === 'watch' && NSFW_WATCH.has(a) && !(a === 'consent' && str(b.light) === 'red')) {   // 8.2: 🔞 nur mit Freigabe dieser Uhr (Ampel Rot = Stopp geht immer)
            const acc = this.adultAccess(dev);
            if (!acc.unlocked) throw new UserError('Nicht freigeschaltet.' + (acc.reason ? ' ' + acc.reason : ''));
            const hg = this.app.nsfwhub && a !== 'private' && a !== 'allclear' ? this.app.nsfwhub.gate('watch') : { ok: true };   // 9.4: gemeinsame Grenzen + Einverständnis „Uhr“
            if (!hg.ok) throw new UserError(hg.text);
        }
        switch (a) {
            case 'unpair': this.remove(dev.id); return { ok: true, msg: 'Entkoppelt.' };   // 8.2: Uhr meldet sich selbst ab
            case 'panic': {
                this.revokeAdult('panic');   // 8.2: Freigabe aller Uhren weg (zusätzlich zum Haken in nsfw.panic)
                // 5.2.2: Panik nicht von langsamen Teilen (VRChat-Avatar, Wallpaper Engine, OBS) aufhalten lassen – nach 2,5 s antworten, der Rest läuft weiter
                const run = post('nsfw_panic_full');   // 5.3: wie der Panik-Knopf im Client – NSFW danach ganz aus
                run.catch(e => { this.lastError = e.message; });
                r = await Promise.race([run, new Promise(ok => setTimeout(() => ok({ msg: '🚨 Panik ausgelöst' }), 2500))]);
                break;
            }
            case 'allclear': r = await post('nsfw_allclear'); break;
            case 'private': r = b.on === false || b.on === '0' ? await post('nsfw_private', { on: '0' }) : await post('n18_private_all', { on: '1' }); break;   // 9.4: Privat an = Ein-Klick-Privat für alle Geräte, aus nur hier
            case 'consent': if (!['green', 'yellow', 'red'].includes(str(b.light))) throw new UserError('Ampel: green, yellow oder red.'); r = await post('toys_consent', { light: str(b.light) }); break;
            case 'toys_stop': r = await post('toys_stop', { device: 'all' }); break;
            // 8.2: Spielzeug von der Uhr (Drehkrone/Wischen, Muster, Überraschung) – prüft zusätzlich die Freigabe im Spielzeug-Modul
            case 'toy_level': { const lv = Math.max(0, Math.min(100, int(b.level))); await post('toys_set', { device: 'all', level: lv / 100 }); r = { msg: '〰 ' + lv + ' %' }; break; }
            case 'toy_pattern': { const x = await post('toys_pattern', { id: str(b.id), strength: Math.max(5, Math.min(100, int(b.strength) || 60)), seconds: 0 }); r = { msg: str(x && x.msg) || '〰 Muster läuft' }; break; }
            case 'toy_pattern_stop': await post('toys_pattern_stop'); r = { msg: 'Muster aus.' }; break;
            case 'toy_fade': { const x = await post('toys_lab_fade_now', { fade_s: Math.max(5, Math.min(120, int(b.fade_s) || 15)) }); r = { msg: str(x && x.msg) || '🌅 Klingt aus' }; break; }   // 8.2: Spielzeug-Labor (sanft ausklingen)
            case 'toy_surprise': { const x = await post('toys_surprise'); r = { msg: str(x && x.msg) || '🎁' }; break; }
            // 8.2: Chatbox-Schnelltexte, Makros & Avatar-Presets vom Handgelenk
            case 'chat': {
                const q = this.quick(), i = int(b.i);
                if (!(i >= 0 && i < q.length)) throw new UserError('Unbekannter Schnelltext.');
                await post('client_osc', { kind: 'chatbox', text: q[i] }); r = { msg: '💬 Gesendet' }; break;
            }
            case 'shortcuts': {
                let macros = [], presets = [], avatar = '';
                try { macros = (this.app.macros ? this.app.macros.list() : []).slice(0, 12).map(m => ({ id: str(m.id), name: cut(str(m.name), 30) })); } catch (e) { macros = []; }
                try { const pl = await post('preset_list'); avatar = cut(str(pl && pl.avatar && pl.avatar.name), 40); presets = ((pl && pl.presets) || []).slice(0, 12).map(p => ({ id: str(p.id), name: cut(str(p.name), 30) })); } catch (e) { presets = []; }
                return { ok: true, macros, presets, avatar, state: this.state(dev) };
            }
            case 'macro': {
                const m = (this.app.macros ? this.app.macros.list() : []).find(x => str(x.id) === str(b.id));
                if (!m) throw new UserError('Makro nicht gefunden.');
                const x = await post('client_macro_run', { id: m.id }); r = { msg: '⚡ ' + cut(str(m.name), 30) + (x && x.msg ? ' – ' + x.msg : '') }; break;
            }
            case 'preset': { const x = await post('preset_apply', { id: str(b.id) }); r = { msg: str(x && x.msg) || '🎭 Preset gesetzt' }; break; }
            case 'note_reply': r = await this.noteReply(b.id, str(b.reply)); break;   // 6.5
            case 'safeword': r = await post('nsfwx_safeword', { source: 'Uhr' }); break;   // 6.7
            case 'theme': this.saveCfg({ theme: str(b.theme) }); r = { msg: '🎨 ' + THEMES[str(b.theme)].name }; break;
            case 'face': this.saveCfg({ face: str(b.face) }); r = { msg: '⌚ ' + FACES[str(b.face)] }; break;   // 8.0.5
            case 'steps': if (this.app.diary) this.app.diary.setSteps(b.steps); r = { msg: '🚶 ' + int(b.steps) }; break;
            case 'sleep': r = await post('comfort_sleep', { on: b.on === false || b.on === '0' ? '0' : '1', wake: int(b.wake) || 0 }); break;
            default: throw new UserError('Unbekannte Aktion.');
        }
        return Object.assign({ ok: true, msg: str(r && r.msg) || 'Erledigt.' }, { state: this.state(dev), by: dev.name });
    }

    /** 5.2.3: Handy → PC: nur Aktionen aus PHONE_ACTS; Chatbox nur als Text/Tippen */
    async phoneAct(b, dev) {
        if (dev.kind !== 'phone') throw new UserError('Nur für gekoppelte Handys.');
        const act = str(b.act), input = b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {};
        if (!PHONE_ACTS.has(act)) throw new UserError('Diese Aktion ist vom Handy aus nicht erlaubt.');
        if (dev.nsfw === false && /^(nsfw|nsfwx|toys|toys3)_/.test(act) && !SAFETY_ACTS.has(act)) throw new UserError('🔞 ist auf diesem Gerät ausgeblendet – nur Panik, Safeword und Stopp.');   // 8.2
        if (this.app.nsfwhub && /^(nsfw|toys|toys3)_/.test(act) && !SAFETY_ACTS.has(act) && !['nsfw_private', 'nsfw_allclear', 'toys_consent', 'toys_status', 'toys_scene_stop', 'toys_pattern_stop', 'toys_lab_fade_now'].includes(act)) {
            const hg = this.app.nsfwhub.gate('phone');   // 9.4: gemeinsame Grenzen + Einverständnis „Handy“
            if (!hg.ok && hg.why !== 'locked') throw new UserError(hg.text);
        }
        if (act === 'client_osc' && !['chatbox', 'typing', 'input'].includes(str(input.kind))) throw new UserError('Vom Handy nur Chatbox-Text und einfache Eingaben.');
        if (act === 'client_osc' && str(input.kind) === 'input' && !PHONE_INPUTS.includes(str(input.name))) throw new UserError('Diese Eingabe ist vom Handy aus nicht erlaubt.');   // 8.0.8
        const clean = {};
        for (const [k, v] of Object.entries(input)) if (/^[a-z_]{1,32}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) clean[k] = typeof v === 'string' ? cut(v, 2000) : v;
        const r = await this.app.post(Object.assign(clean, { act }), {});
        return { ok: true, result: r, state: this.state(dev) };
    }

    async actionUi(act, input) {
        switch (act) {
            case 'watch_get': return this.status();
            case 'watch_cfg': this.saveCfg(input); return Object.assign(this.status(), { msg: 'Gespeichert.' });
            case 'watch_newpin': this.pin = newPin(); return this.status();
            case 'watch_dev_nsfw': {   // 8.2: 🔞 je Gerät ein/aus
                const c = this.cfg(), d = c.devices.find(x => x.id === str(input.id));
                if (!d) throw new UserError('Gerät nicht gefunden.');
                d.nsfw = !(input.on === false || input.on === '0' || input.on === 0);
                this.saveCfg({ devices: c.devices });
                return Object.assign(this.status(), { msg: d.nsfw ? '18+ auf „' + d.name + '“ sichtbar.' : '\uE033 18+ auf „' + d.name + '“ ausgeblendet (Panik & Safeword gehen weiter).' });
            }
            case 'watch_dev_adult': {   // 8.2: 18+-Freigabe an eine gekoppelte Uhr übertragen oder entziehen
                const c = this.cfg(), d = c.devices.find(x => x.id === str(input.id));
                if (!d) throw new UserError('Gerät nicht gefunden.');
                if ((d.kind || 'watch') !== 'watch') throw new UserError('Nur für Uhren.');
                const on = !(input.on === false || input.on === '0' || input.on === 0);
                if (on) {
                    let acc; try { acc = this.app.nsfw ? this.app.nsfw.access() : { unlocked: false }; } catch (e) { acc = { unlocked: false }; }
                    if (!acc.unlocked) throw new UserError('Erst am PC 18+ freischalten – die Uhr übernimmt nur eine gültige Freigabe.' + (acc.reason ? ' (' + acc.reason + ')' : ''));
                    d.adult = Date.now(); d.adult_off = '';
                } else { d.adult = 0; d.adult_off = 'manual'; }
                this.saveCfg({ devices: c.devices });
                return Object.assign(this.status(), { msg: on ? '18+ Freigabe auf „' + d.name + '“ übertragen.' : '\uE026 Freigabe auf „' + d.name + '“ entzogen.' });
            }
            case 'watch_remove': return Object.assign(this.remove(input.id), { msg: 'Uhr entfernt.' });
            case 'watch_bg': this.setBg(input.data); return Object.assign(this.status(), { msg: '\uE045 Hintergrund gespeichert – die Uhr holt ihn gleich.' });
            case 'watch_bg_get': { const b = this.bgFile(); return { data: b ? 'data:image/jpeg;base64,' + b.toString('base64') : '' }; }
            case 'watch_bg_clear': this.clearBg(); return Object.assign(this.status(), { msg: 'Hintergrund entfernt.' });
            case 'watch_find': {
                const c = this.cfg(), ids = input.id ? [str(input.id)] : c.devices.map(d => d.id);
                for (const id of ids) this.buzz[id] = Date.now() + 30000;
                return Object.assign(this.status(), { msg: '\uE030 Die Uhr vibriert beim nächsten Abruf (bis zu 5 s).' });
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Watch, DISC_PORT, THEMES, FACES, PHONE_ACTS, QUICK, cleanQuick };
