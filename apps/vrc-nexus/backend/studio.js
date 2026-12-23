'use strict';
/*
 * 9.3 – Stream-Studio: eine Seite für Szenen, Overlays und Alerts. Eigene Umsetzung, aber nur Bündelung des Vorhandenen:
 *   • OBS (backend/obs.js): Szenen-Liste, Szene wechseln, Panik-Szene (= „sichere Szene“)
 *   • Nexus-Szenen: gespeicherte Voreinstellungen – OBS-Szene + VRChat-Chatbox + Timer des Stream-Bots + Overlay-Sichtbarkeit mit einem Klick
 *   • Overlays (backend/localapi.js): /obs, /chat, /bar als Browser-Quellen – hier nur Adressen, Vorschau und Sichtbarkeit
 *   • Alerts (backend/streambot.js): Test je Ereignis-Art und Verlauf
 * Panik/Privat-Modus: alle Overlays sind sofort leer (die Browser-Quellen zeigen nichts), Nexus-Szenen und Szenenwechsel sind gesperrt,
 * bis die Entwarnung kommt; OBS wechselt dabei auf die Panik-Szene (Einstellung der OBS-Seite).
 */
const { str, cut, int, UserError } = require('./util');

const OVERLAYS = [
    ['obs', 'Info-Leiste', '/obs', 'Welt, Spieler, Zeit, Musik, Chatbox (z. B. 900 × 220)'],
    ['chat', 'Stream-Chat', '/chat', 'Twitch/YouTube-Chat, Einlösungen, Alerts, Umfrage (z. B. 420 × 600)'],
    ['bar', 'Stream-Leiste oben', '/bar', 'Welt, Laufband, Puls, Song, Ziel (1920 × 260)'],
    ['subs', 'Live-Untertitel', '/subs', 'Untertitel (und lokale Übersetzung) der Spracherkennung (z. B. 1280 × 200)'],
];
const IDS = OVERLAYS.map(o => o[0]);
const ALERTS = [['sub', 'Abo', '\uE02E'], ['resub', 'Abo-Verlängerung', '\uE00D'], ['subgift', 'Geschenk-Abo', '\uE062'], ['raid', 'Raid', '\uE065'], ['bits', 'Bits', '\uE064'], ['superchat', 'Super Chat', '\uE061'], ['member', 'Mitglied', '\uE063'], ['first', 'Erster im Chat', '\uE063']];
const MAX_PRESETS = 30;

class Studio {
    constructor(app) { this.app = app; this.cur = ''; this.seen = 0; }
    cfg() {
        let c = {};
        try { c = JSON.parse(this.app.db.setting('studio_cfg', '{}')) || {}; } catch (e) { c = {}; }
        const ov = c.overlays && typeof c.overlays === 'object' ? c.overlays : {};
        return { presets: (Array.isArray(c.presets) ? c.presets : []).slice(0, MAX_PRESETS), overlays: Object.fromEntries(IDS.map(i => [i, ov[i] !== false])), cur: str(c.cur) };
    }
    write(c) { this.app.db.setSetting('studio_cfg', JSON.stringify(c)); return c; }
    blocked() { try { return !!(this.app.nsfw && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    /** Overlay gerade leer? (von Hand ausgeblendet oder Panik/Privat-Modus) */
    hidden(id) { return this.blocked() || this.cfg().overlays[id] === false; }
    base() { const s = this.app.settings; return 'http://127.0.0.1:' + (s.get('int.api_port') || 17865); }
    urls() {
        const tok = encodeURIComponent(str(this.app.settings.get('int.api_token')));
        return Object.fromEntries(OVERLAYS.map(o => [o[0], this.base() + o[2] + '?token=' + tok]));
    }
    obsStatus() { return this.app.obs ? this.app.obs.status() : { cfg: {}, connected: false, error: '', scenes: [], last_scene: '' }; }
    alertHistory() {
        const s = this.app.stream; if (!s) return [];
        return s.buf.filter(e => e.kind === 'alert').slice(-30).reverse().map(e => ({ t: e.t, platform: e.platform, user: e.user, text: e.text }));
    }
    status() {
        const c = this.cfg(), o = this.obsStatus(), s = this.app.stream, sc = s ? s.cfg() : null, u = this.urls();
        return {
            presets: c.presets, cur: c.cur, panic: this.blocked(), int_obs: !!this.app.settings.get('int.obs'),
            obs: { connected: !!o.connected, error: o.error || '', scenes: o.scenes || [], last: o.last_scene || '', safe: (o.cfg || {}).panic_scene || '', on: !!(o.cfg || {}).on },
            overlays: OVERLAYS.map(x => ({ id: x[0], name: x[1], hint: x[3], url: u[x[0]], on: c.overlays[x[0]], hidden: this.hidden(x[0]) })),
            stream: sc ? { timers: sc.timers.map(t => ({ id: t.id, text: cut(t.text, 60), on: !!t.on })), twitch: sc.twitch.on, youtube: sc.youtube.on } : null,
            alerts: ALERTS.map(a => ({ kind: a[0], name: a[1], icon: a[2], on: sc ? !!(sc.events[a[0]] || {}).on : false })), history: this.alertHistory(),
        };
    }
    clean(p) {
        const id = str(p.id).replace(/[^\w-]/g, '').slice(0, 20) || 'p' + Date.now().toString(36) + require('crypto').randomBytes(2).toString('hex');
        const name = cut(str(p.name).replace(/\s+/g, ' ').trim(), 40);
        if (!name) throw new UserError('Name fehlt.');
        let ov = p.overlays; if (typeof ov === 'string') { try { ov = JSON.parse(ov); } catch (e) { ov = null; } }
        const overlays = ov && typeof ov === 'object' ? Object.fromEntries(IDS.filter(i => ov[i] === true || ov[i] === false).map(i => [i, ov[i]])) : {};
        const timers = ['on', 'off'].includes(str(p.timers)) ? str(p.timers) : 'keep';
        return { id, name, obs_scene: cut(str(p.obs_scene).trim(), 100), chatbox: cut(str(p.chatbox).replace(/\r/g, '').trim(), 140), timers, overlays };
    }
    setOverlay(id, on) {
        if (!IDS.includes(id)) throw new UserError('Unbekanntes Overlay.');
        const c = this.cfg(); c.overlays[id] = !!on; this.write(c);
    }
    /** Nexus-Szene ausführen: OBS-Szene, Chatbox, Timer, Overlays – ein Schritt fehlt (z. B. OBS aus) → die anderen laufen trotzdem */
    async apply(id) {
        if (this.blocked()) throw new UserError('Gesperrt: Panik oder Privat-Modus – Nexus-Szenen laufen erst nach der Entwarnung.');
        const c = this.cfg(), p = c.presets.find(x => x.id === str(id));
        if (!p) throw new UserError('Szene nicht gefunden.');
        const done = [];
        if (p.obs_scene) {
            try { if (!this.app.obs) throw new UserError('OBS gibt es nur in der Windows-App.'); await this.app.obs.scene(p.obs_scene, true); done.push('\uE047 ' + p.obs_scene); }
            catch (e) { done.push('\uE01E OBS: ' + e.message); }
        }
        if (p.chatbox) {
            try { await this.app.game.oscSend('chatbox', { text: p.chatbox, sound: '' }); done.push('\uE03F Chatbox'); }
            catch (e) { done.push('\uE01E Chatbox: ' + e.message); }
        }
        if (p.timers !== 'keep' && this.app.stream) { this.app.stream.setTimers(p.timers === 'on'); done.push('\uE02A Timer ' + (p.timers === 'on' ? 'an' : 'aus')); }
        const ov = Object.keys(p.overlays || {});
        if (ov.length) { const n = this.cfg(); for (const i of ov) n.overlays[i] = p.overlays[i]; n.cur = p.id; this.write(n); done.push('\uE047 Overlays'); }
        else { const n = this.cfg(); n.cur = p.id; this.write(n); }
        return { ok: true, msg: '\uE034 ' + p.name + ': ' + (done.join(' · ') || 'gespeichert'), cur: p.id };
    }
    async next() {
        const l = this.cfg().presets; if (!l.length) throw new UserError('Noch keine Nexus-Szenen gespeichert.');
        const k = l.findIndex(x => x.id === this.cfg().cur);
        return await this.apply(l[(k + 1) % l.length].id);
    }
    /** Haken aus nsfw.panic(): Overlays sind über blocked() schon leer; hier nur der Hinweis für die Panik-Meldung */
    onPanic() { return 'Stream-Overlays leer'; }
    async scene(name) {
        name = str(name);
        const o = this.obsStatus();
        if (this.blocked() && name !== (o.cfg || {}).panic_scene) throw new UserError('Gesperrt: Panik oder Privat-Modus – nur die Panik-Szene ist erlaubt.');
        if (!this.app.obs) throw new UserError('OBS gibt es nur in der Windows-App.');
        await this.app.obs.scene(name, true);
    }
    async action(act, input) {
        switch (act) {
            case 'studio_get': return this.status();
            case 'studio_scene': { if (input.id) return await this.apply(input.id); await this.scene(input.scene); return Object.assign(this.status(), { msg: '\uE047 ' + str(input.scene) }); }
            case 'studio_next': return await this.next();
            case 'studio_overlay': this.setOverlay(str(input.id), input.on === true || input.on === '1'); return Object.assign(this.status(), { msg: 'Gespeichert.' });
            case 'studio_preset_save': {
                const c = this.cfg(), p = this.clean(input), k = c.presets.findIndex(x => x.id === p.id);
                if (k >= 0) c.presets[k] = p; else if (c.presets.length >= MAX_PRESETS) throw new UserError('Höchstens ' + MAX_PRESETS + ' Nexus-Szenen.'); else c.presets.push(p);
                this.write(c); return Object.assign(this.status(), { msg: 'Gespeichert.' });
            }
            case 'studio_preset_delete': { const c = this.cfg(); c.presets = c.presets.filter(x => x.id !== str(input.id)); if (c.cur === str(input.id)) c.cur = ''; this.write(c); return this.status(); }
            case 'studio_preset_apply': return Object.assign(this.status(), await this.apply(input.id));
            case 'studio_alert_test': {
                if (!this.app.stream) throw new UserError('Der Stream-Bot läuft nur in der Windows-App.');
                const kind = str(input.kind);
                if (!ALERTS.some(a => a[0] === kind)) throw new UserError('Unbekannte Alert-Art.');
                await this.app.stream.action('stream_event_test', { kind, menge: str(input.menge || (kind === 'bits' ? '100' : '5')) });
                return Object.assign(this.status(), { msg: 'Test-Alert ausgelöst.' });
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Studio, OVERLAYS, ALERTS };
