'use strict';
/*
 * 9.3: 🎵 Musik-Visualisierung für Avatare über OSC (eigene Umsetzung, opt-in, standardmäßig aus).
 *
 * Das Fenster der App analysiert den Ton (WebAudio-AnalyserNode: Systemton per Loopback oder Mikrofon – der Ton wird nur
 * ausgewertet, nie abgespielt, gespeichert oder verschickt) und schickt höchstens 20 Mal pro Sekunde fünf geglättete Werte
 * (Tiefen, Mitten, Höhen, Gesamtpegel, Takt-Impuls). Dieses Modul ordnet sie den vom Nutzer gewählten Avatar-Parametern zu
 * und sendet sie über den vorhandenen OSC-Sender (typrichtig, gebündelt).
 * Schutz: Panik und Privat-Modus beenden sofort alles; 18+-Parameter werden ohne Freischaltung nie angesprochen;
 * Parameternamen werden geprüft; die Senderate ist hier noch einmal hart begrenzt.
 */
const { str, int, cut, UserError } = require('./util');
const { isNsfw } = require('./haptics');

const BANDS = ['bass', 'mid', 'treble', 'level', 'beat'];
const SOURCES = ['system', 'mic'];
const MAX_HZ = 20, MAX_MAPS = 12;
const DEF = { on: false, source: 'system', mic: '', sens: 100, smooth: 60, rate: 15, maps: [] };
const PARAM = /^[\w/\-. ]{1,64}$/u;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

class MusicViz {
    constructor(app, opts = {}) {
        this.app = app;
        this.clock = opts.now || (() => Date.now());
        this.lastPush = 0; this.win = []; this.lastSent = {}; this.stats = { sent: 0, dropped: 0 }; this.values = null;
    }
    get host() { return (this.app.tools && this.app.tools.host) || {}; }
    get osc() { return this.app.game && this.app.game.osc; }
    cfg() {
        let c = {};
        try { c = JSON.parse(this.app.db.setting('musicviz_cfg', '{}')) || {}; } catch (e) { c = {}; }
        const n = Object.assign({}, DEF, c);
        n.on = n.on === true;
        n.source = SOURCES.includes(n.source) ? n.source : 'system';
        n.mic = cut(str(n.mic), 200);
        n.sens = clamp(int(n.sens) || 100, 10, 300);
        n.smooth = clamp(Number.isFinite(parseInt(n.smooth, 10)) ? parseInt(n.smooth, 10) : 60, 0, 95);
        n.rate = clamp(int(n.rate) || 15, 1, MAX_HZ);
        n.maps = (Array.isArray(n.maps) ? n.maps : []).filter(m => m && BANDS.includes(m.band) && PARAM.test(str(m.param))).slice(0, MAX_MAPS)
            .map(m => ({ band: m.band, param: str(m.param) }));
        return n;
    }
    save(c) { this.app.db.setSetting('musicviz_cfg', JSON.stringify(c)); return c; }
    blocked() { try { return !!(this.app.nsfw && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    adultOk() { try { return typeof this.app.nsfwVisible === 'function' ? !!this.app.nsfwVisible() : false; } catch (e) { return false; } }
    /** Parameterliste des getragenen Avatars (für die Auswahl) – 18+-Parameter nur mit Freischaltung */
    params() {
        let l = [];
        try { l = (this.app.params && this.app.params.list().params) || []; } catch (e) { l = []; }
        const ok = this.adultOk();
        return l.filter(p => p.input !== false && !p.builtin && (ok || !isNsfw(p.name))).map(p => ({ name: p.name, type: p.type }));
    }
    typeOf(name) {
        const k = this.osc && this.osc.known && this.osc.known[name];
        if (k === 'bool' || k === 'int' || k === 'float') return k;
        try { const p = (this.app.params && this.app.params.list().params || []).find(x => x.name === name); if (p) return p.type; } catch (e) { /* egal */ }
        return 'float';
    }
    set(input) {
        const c = this.cfg(), n = Object.assign({}, c);
        if (input.source !== undefined) n.source = SOURCES.includes(str(input.source)) ? str(input.source) : 'system';
        if (input.mic !== undefined) n.mic = cut(str(input.mic), 200);
        if (input.sens !== undefined) n.sens = clamp(int(input.sens) || 100, 10, 300);
        if (input.smooth !== undefined) n.smooth = clamp(parseInt(input.smooth, 10) || 0, 0, 95);
        if (input.rate !== undefined) n.rate = clamp(int(input.rate) || 15, 1, MAX_HZ);
        if (input.maps !== undefined) {
            let m = input.maps;
            if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { throw new UserError('Zuordnung ungültig.'); } }
            if (!Array.isArray(m)) throw new UserError('Zuordnung ungültig.');
            const out = [], seen = new Set();
            for (const e of m.slice(0, MAX_MAPS)) {
                const band = str(e && e.band), param = str(e && e.param).replace(/^\/?avatar\/parameters\//, '').trim();
                if (!param) continue;
                if (!BANDS.includes(band)) throw new UserError('Unbekanntes Band.');
                if (!PARAM.test(param)) throw new UserError('Ungültiger Parametername.');
                if (isNsfw(param) && !this.adultOk()) throw new UserError('Dieser Parameter gehört zum 18+-Bereich und ist ohne Freischaltung gesperrt.');
                if (seen.has(param)) throw new UserError('Jeder Parameter darf nur einmal vorkommen.');
                seen.add(param); out.push({ band, param });
            }
            n.maps = out;
        }
        if (input.on !== undefined) {
            const on = input.on === true || input.on === '1' || input.on === 'true';
            if (on) {
                if (this.blocked()) throw new UserError('Gesperrt: Panik oder Privat-Modus – die Visualisierung startet erst nach der Entwarnung.');
                if (!n.maps.length) throw new UserError('Bitte zuerst mindestens eine Zuordnung (Band → Parameter) anlegen.');
            }
            n.on = on;
        }
        this.save(n);
        if (!n.on && c.on) this.stopped();
        return this.state();
    }
    state() {
        const c = this.cfg();
        return { cfg: c, blocked: this.blocked(), why: this.blocked() ? 'Gesperrt: Panik oder Privat-Modus.' : '', params: this.params(), values: this.values, stats: this.stats,
            osc: !!(this.osc && this.osc.active !== false), adult: this.adultOk(), avail: !!this.host.vizCmd, bands: BANDS };
    }
    /** vom Fenster: neue Werte (0–1). Antwort { blocked } lässt das Fenster sofort anhalten. */
    push(input) {
        const c = this.cfg();
        if (this.blocked()) { this.onBlock(false); return { ok: false, blocked: true, why: 'Panik oder Privat-Modus' }; }
        if (!c.on) return { ok: false, off: true, blocked: true, why: 'aus' };
        const t = this.clock();
        // harte Grenze: nie öfter als alle 48 ms (≈ 20 Hz) und in jeder Sekunde höchstens `rate` Sendungen (+1 Spielraum für Takt-Jitter des Fensters)
        this.win = this.win.filter(x => t - x < 1000);
        if (t - this.lastPush < 1000 / MAX_HZ - 2 || this.win.length > c.rate) { this.stats.dropped++; return { ok: true, sent: 0, limited: true }; }
        this.lastPush = t; this.win.push(t);
        const v = {}; for (const b of BANDS) v[b] = clamp(Number(input[b]) || 0, 0, 1);
        this.values = v;
        const ok = this.adultOk(); let sent = 0;
        for (const m of c.maps) {
            if (isNsfw(m.param) && !ok) continue;   // 18+ nur mit Freischaltung – auch wenn die Zuordnung früher gespeichert wurde
            const type = this.typeOf(m.param), x = v[m.band];
            const val = type === 'int' ? Math.round(x * 255) : type === 'bool' ? x >= 0.5 : Math.round(x * 1000) / 1000;
            const key = typeof val === 'boolean' ? (val ? 1 : 0) : val;
            if (this.lastSent[m.param] === key) continue;   // unveränderte Werte nicht noch einmal schicken
            this.lastSent[m.param] = key;
            try { Promise.resolve(this.osc.sendParam(m.param, val, type)).catch(() => {}); sent++; } catch (e) { /* kein OSC */ }
        }
        this.stats.sent += sent;
        return { ok: true, sent };
    }
    /** alle zugeordneten Parameter zurück auf 0 (beim Beenden durch den Nutzer) */
    resetParams() {
        const ok = this.adultOk();
        for (const m of this.cfg().maps) {
            if (isNsfw(m.param) && !ok) continue;
            try { Promise.resolve(this.osc.sendParam(m.param, 0, this.typeOf(m.param))).catch(() => {}); } catch (e) { /* kein OSC */ }
        }
    }
    stopped() { this.lastSent = {}; this.values = null; try { if (this.host.vizCmd) Promise.resolve(this.host.vizCmd('stop')).catch(() => {}); } catch (e) { /* Fenster zu */ } this.resetParams(); }
    /** Panik / Privat-Modus: sofort aus, ohne weitere OSC-Nachricht; kein stilles Wiederanlaufen */
    onBlock(panic) {
        const c = this.cfg(); this.lastSent = {}; this.values = null;
        if (c.on) { c.on = false; this.save(c); }
        try { if (this.host.vizCmd) Promise.resolve(this.host.vizCmd('stop')).catch(() => {}); } catch (e) { /* Fenster zu */ }
    }
    onPanic() { this.onBlock(true); }
    async action(act, input) {
        switch (act) {
            case 'mv_get': return this.state();
            case 'mv_set': return this.set(input);
            case 'mv_push': return this.push(input);
            case 'mv_arm': {   // Systemton (Loopback): das Fenster darf einmal den Systemton abgreifen; das Bild wird sofort verworfen
                if (!this.host.captureArm) throw new UserError('Die Musik-Visualisierung gibt es nur in der Windows-App.');
                if (this.blocked()) throw new UserError('Gesperrt: Panik oder Privat-Modus.');
                if (!this.cfg().on) throw new UserError('Die Visualisierung ist ausgeschaltet.');
                this.host.captureArm({ purpose: 'audio', audio: 'loopback' });
                return { ok: true };
            }
            case 'mv_toggle': return this.set({ on: this.cfg().on ? '0' : '1' });
            default: throw new UserError('Unbekannte Aktion.');
        }
    }
}

module.exports = { MusicViz, BANDS, SOURCES, MAX_HZ, DEF };
