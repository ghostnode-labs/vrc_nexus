'use strict';
/*
 * 🚀 VR-Bewegung (3.3) – Space Flight / Space Turn / Space Walk. Eigene Umsetzung.
 * Die eigentliche Bewegung macht der SteamVR-Helfer (overlay/Program.cs): er verschiebt/dreht den Nullpunkt des
 * Spielbereichs (Chaperone „Standing Zero Pose“) und liest die Controller (SteamVR-Eingabe oder Legacy-Tasten).
 * Hier: Einstellungen (vr.space*, vr.fly*, vr.turn*, vr.walk*), Befehl für den Helfer, Status für Oberfläche und Overlay.
 */
const path = require('path');
const { str, int, UserError } = require('./util');
const VrBind = require('./vrbind');

const PREFIX = /^vr\.(space|fly|turn|walk|height)_?/;
/** Tastenbelegung – gleiche Zuordnung wie overlay/input/bindings_*.json (Standard) bzw. Program.cs (Legacy) */
const SCHEMES = {
    standard: {
        knuckles: { fly: ['A', 'beide'], reset: ['A', 'links, doppelt'], gravity: ['A', 'rechts, doppelt'], turn: ['Stick-Klick', 'links'], walk: ['Stick-Klick', 'rechts'] },
        oculus_touch: { fly: ['X / A', 'beide'], reset: ['X', 'doppelt'], gravity: ['A', 'doppelt'], turn: ['Stick-Klick', 'links'], walk: ['Stick-Klick', 'rechts'] },
        vive_controller: { fly: ['Grip', 'beide'], reset: ['Grip', 'links, doppelt'], gravity: ['Grip', 'rechts, doppelt'], turn: ['Trackpad-Klick', 'links'], walk: ['Trackpad-Klick', 'rechts'] },
        holographic_controller: { fly: ['Grip', 'beide'], reset: ['Grip', 'links, doppelt'], gravity: ['Grip', 'rechts, doppelt'], turn: ['Stick-Klick', 'links'], walk: ['Stick-Klick', 'rechts'] },
    },
    legacy: { fly: ['Grip', 'gedrückt halten'], reset: ['Stick/Trackpad + Menü', 'links'], gravity: ['Stick/Trackpad + Menü', 'rechts'], turn: ['A / X', 'links'], walk: ['A', 'rechts'] },
};
/** Grafik: welche Taste am Controller leuchtet (fly/turn/walk/reset/gravity) */
const KEY = { standard: { fly: 'a', reset: 'a', gravity: 'a', turn: 'stick', walk: 'stick' }, legacy: { fly: 'grip', reset: 'stick', gravity: 'stick', turn: 'a', walk: 'a' } };

class VrSpace {
    constructor(app) { this.app = app; }
    get host() { return (this.app.tools && this.app.tools.host) || {}; }
    cfg() {
        const s = this.app.settings.all(), o = {};
        for (const k of Object.keys(s)) if (PREFIX.test(k) && k !== 'vr.space_orig') o[k] = s[k];
        return o;
    }
    /** Befehl für den Helfer (Zahlen für den einfachen Parser in Program.cs) */
    static command(s) {
        const b = k => (s[k] ? 1 : 0), n = (k, f, d) => Math.round((Number(s[k]) || d) * f * 1000) / 1000;
        return { cmd: 'space', on: s['vr.space'] ? 1 : 0, legacy: s['vr.space_input'] === 'legacy' ? 1 : 0,
            fly: b('vr.fly_on'), hand: ['left', 'right'].includes(s['vr.fly_hand']) ? s['vr.fly_hand'] : 'both', flymul: n('vr.fly_mul', 0.01, 100), grav: b('vr.fly_gravity'), g: n('vr.fly_g', 0.1, 98),
            lx: b('vr.fly_lock_x'), ly: b('vr.fly_lock_y'), lz: b('vr.fly_lock_z'),
            turn: b('vr.turn_on'), tmul: n('vr.turn_mul', 0.01, 100), tsmooth: n('vr.turn_smooth', 0.01, 0.0001), tstep: int(s['vr.turn_comfort']) || 0, tinv: b('vr.turn_invert'),
            walk: b('vr.walk_on'), wmul: n('vr.walk_mul', 0.01, 100), wsmooth: n('vr.walk_smooth', 0.01, 0.0001), wmom: b('vr.walk_momentum'), winv: b('vr.walk_invert'),
            tsnap: int(s['vr.turn_snap']) || 45, hspd: n('vr.height_speed', 0.01, 50), boost: n('vr.fly_boost', 0.01, 300),   // 9.8: Sofortdrehung (°), Boden heben/senken (m/s), Boost (×)
            lp: b('vr.walk_lock_pitch'), lr: b('vr.walk_lock_roll'), lyaw: b('vr.walk_lock_yaw'), orig: str(s['vr.space_orig']) };
    }
    state() {
        const ov = this.host.overlayState ? this.host.overlayState() : null;
        return ov && ov.space ? ov.space : { available: !!this.host.overlayState, running: false, status: this.host.overlayState ? 'aus' : 'nur in der Windows-App' };
    }
    /** mitgelieferte Standard-Belegung (aus den Binding-Dateien, einmal gelesen) */
    defaults() {
        if (!this._def) { let dir = ''; try { dir = this.host.overlayInputDir ? this.host.overlayInputDir() : ''; } catch (e) { /* egal */ } this._def = VrBind.defaults(dir || path.join(__dirname, '..', 'overlay', 'input')); }
        return this._def;
    }
    /** Belegung, die SteamVR gerade wirklich benutzt (vom Helfer gemeldet) – null, wenn der Helfer nicht läuft */
    live() {
        const ov = this.host.overlayState ? this.host.overlayState() : null, b = ov && ov.bindings;
        return b ? { ctrl: b.ctrl, l: b.l, r: b.r, bindings: b.list, at: b.at } : null;
    }
    get() {
        const c = this.cfg(), mode = c['vr.space_input'] === 'legacy' ? 'legacy' : 'standard', ov = this.host.overlayState ? this.host.overlayState() : null;
        return { cfg: c, state: this.state(), windows: !!this.host.overlayState, schemes: SCHEMES, keys: KEY[mode], mode,
            live: this.live(), bind: VrBind.describe(this.defaults(), this.app.settings.all()), bindMsg: ov ? String(ov.bindMsg || '') : '' };
    }
    /** Eigene Belegung als SteamVR-Dateien schreiben und dem Helfer geben (nur Windows-App); Rückgabe: Satz für die Meldung */
    applyBindings() {
        if (!this.host.inputManifest) return ' (die Windows-App gibt sie an SteamVR weiter)';
        try {
            const r = this.host.inputManifest(true);
            return r && this.state().running ? ' und an SteamVR übergeben. Falls dort eine eigene Belegung gewählt ist, gilt diese – in SteamVR „VRC Nexus“ auswählen.' : ' – gilt, sobald SteamVR läuft.';
        } catch (e) { return ' – aber die SteamVR-Dateien ließen sich nicht schreiben (' + String(e.message || e).slice(0, 120) + ').'; }
    }
    async action(act, input) {
        switch (act) {
            case 'space_get': return this.get();
            case 'space_save': {
                const upd = {};
                for (const [k, v] of Object.entries(input || {})) if (PREFIX.test(k) && k !== 'vr.space_orig') upd[k] = v;
                this.app.settings.save(upd);
                return Object.assign(this.get(), { msg: input.quiet ? '' : 'Gespeichert.' });
            }
            case 'space_bind_save': {
                const ctrl = str(input && input.ctrl);
                if (!VrBind.CTRLS.includes(ctrl)) throw new UserError('Unbekannter Controllertyp.');
                let map = input.map;
                if (typeof map === 'string' && map.trim() === '') map = '{}';
                const r = VrBind.clean(ctrl, map === undefined ? '{}' : map);   // wirft bei allem Unzulässigen – nichts wird gespeichert
                this.app.settings.save({ ['vr.bind_' + ctrl]: r.json });
                return Object.assign(this.get(), { msg: 'Belegung gespeichert' + this.applyBindings() });
            }
            case 'space_bind_reset': {
                const ctrl = str(input && input.ctrl);
                if (!VrBind.CTRLS.includes(ctrl)) throw new UserError('Unbekannter Controllertyp.');
                this.app.settings.save({ ['vr.bind_' + ctrl]: '' });
                return Object.assign(this.get(), { msg: 'Auf Standard zurückgesetzt' + this.applyBindings() });
            }
            case 'space_bind_ui': {
                if (!this.host.spaceCmd) throw new UserError('Die Belegung in SteamVR gibt es nur in der Windows-App.');
                if (!this.state().running) throw new UserError('Der SteamVR-Helfer läuft nicht (' + (this.state().status || 'aus') + ').');
                this.host.spaceCmd('binding_ui');
                return Object.assign(this.get(), { msg: 'Der Belegungs-Dialog wird in SteamVR geöffnet.' });
            }
            case 'space_mark_save': case 'space_mark_go': case 'space_pause': {
                if (!this.host.spaceCmd) throw new UserError('VR-Bewegung gibt es nur in der Windows-App mit SteamVR.');
                const st = this.state();
                if (!st.running) throw new UserError('Der SteamVR-Helfer läuft nicht (' + (st.status || 'aus') + ').');
                if (!st.on) throw new UserError('VR-Bewegung ist nicht verbunden.');
                if (act === 'space_mark_go' && !st.mark) throw new UserError('Es ist noch keine Position gemerkt.');
                this.host.spaceCmd(act === 'space_mark_save' ? 'mark_save' : act === 'space_mark_go' ? 'mark_go' : 'pause');
                return Object.assign(this.get(), { msg: act === 'space_mark_save' ? 'Position gemerkt.' : act === 'space_mark_go' ? 'Zurück zur gemerkten Position.' : 'Pause umgeschaltet.' });
            }
            case 'space_reset': {
                if (!this.host.spaceCmd) throw new UserError('VR-Bewegung gibt es nur in der Windows-App mit SteamVR.');
                const st = this.state();
                if (!st.running) throw new UserError('Der SteamVR-Helfer läuft nicht (' + (st.status || 'aus') + ').');
                this.host.spaceCmd('reset');
                return Object.assign(this.get(), { msg: 'Spielbereich zurückgesetzt.' });
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { VrSpace, SCHEMES, KEY };
