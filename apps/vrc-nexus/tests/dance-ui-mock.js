'use strict';
/* Attrappe für nexus.dance (nur Test-Server, NEXUS_DANCE_MOCK=1): dieselben Aktionen und Antwortformen wie backend/dance.js (Schnittstelle 2 des Plans 9.5.1),
 * aber ohne VMD-Datei, ohne OSC und ohne Uhr-Thread. Die Bewegung der Strichfigur wird aus der Zeit berechnet. Keine echten Konten, keine Netzwerkzugriffe. */
const J = (x, y, z) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, Math.round(z * 1000) / 1000];

class DanceUiMock {
    constructor(opts = {}) {
        this.cfg = { height_cm: 170, mirror: false, yaw_deg: 0, offset_x: 0, offset_z: 0, floor_y: 0, trackers: ['hips', 'chest', 'l_foot', 'r_foot', 'l_knee', 'r_knee', 'l_elbow', 'r_elbow'], rate_hz: 60, tempo: 100, loop: false, a: '', b: '', mode: 'trackers', avatar_index: 1, avatar_offset_ms: 0 };
        this.loaded = opts.empty ? null : { name: 'beispiel-tanz.vmd', kind: 'motion', duration: 62.4, bones: 38, morphs: 4 };
        this.vr = opts.vr !== false; this.osc = opts.osc !== false;
        this.playing = false; this.t = 0; this.at = 0; this.last_stop = ''; this.calls = [];
    }
    now() { return this.playing ? this.t + (Date.now() - this.at) / 1000 * (this.cfg.tempo / 100) : this.t; }
    state() {
        const t = Math.min(this.now(), this.loaded ? this.loaded.duration : 0);
        return { available: true, loaded: this.loaded, playing: this.playing, t, rate: this.cfg.tempo / 100, cfg: this.cfg, vr: { running: this.vr }, osc: this.osc,
            sending: this.playing && this.vr && this.osc ? this.cfg.trackers.length : 0, hints: [], last_stop: this.last_stop,
            avatar: { on: this.cfg.mode === 'avatar', index: this.cfg.avatar_index, offset_ms: this.cfg.avatar_offset_ms, sent: this.playing && this.cfg.mode === 'avatar' ? this.cfg.avatar_index : 0, music_delay_ms: this.cfg.mode === 'avatar' && this.cfg.avatar_offset_ms < 0 ? -this.cfg.avatar_offset_ms : 0 } };
    }
    stop(why) { this.t = 0; if (this.playing) this.last_stop = why || 'Stopp'; this.playing = false; }
    preview(t) {
        const h = this.cfg.height_cm / 100, s = Math.sin(t * 2.2), c = Math.cos(t * 2.2), sw = 0.12 * s;
        return { joints: {
            hips: J(0.03 * s, 0.53 * h, 0), chest: J(0.02 * s, 0.72 * h, 0), head: J(0, 0.9 * h, 0.02 * c),
            l_shoulder: J(0.18, 0.78 * h, 0), l_elbow: J(0.3, 0.64 * h + 0.1 * c, 0.05), l_wrist: J(0.38, 0.8 * h + 0.1 * s, 0.12),
            r_shoulder: J(-0.18, 0.78 * h, 0), r_elbow: J(-0.3, 0.64 * h - 0.1 * c, 0.05), r_wrist: J(-0.38, 0.8 * h - 0.1 * s, 0.12),
            l_hip: J(0.09, 0.5 * h, 0), l_knee: J(0.1 + sw, 0.28 * h, 0.08 * s), l_ankle: J(0.1 + sw * 1.5, 0.04 * h + Math.max(0, s) * 0.08, 0.1 * s), l_toe: J(0.1 + sw * 1.5, 0.02 * h + Math.max(0, s) * 0.08, 0.2 * s + 0.1),
            r_hip: J(-0.09, 0.5 * h, 0), r_knee: J(-0.1 - sw, 0.28 * h, -0.08 * s), r_ankle: J(-0.1 - sw * 1.5, 0.04 * h + Math.max(0, -s) * 0.08, -0.1 * s), r_toe: J(-0.1 - sw * 1.5, 0.02 * h + Math.max(0, -s) * 0.08, -0.2 * s + 0.1) } };
    }
    async handle(act, input = {}) {
        this.calls.push(act);
        const yes = v => v === true || ['1', 'true', 'on'].includes(String(v));
        switch (act) {
            case 'dance_state': return this.state();
            case 'dance_load': {
                const raw = Buffer.from(String(input.base64 || ''), 'base64');
                if (!raw.length) throw new Error('Die Datei ist leer oder keine VMD-Datei.');
                this.stop(); this.loaded = { name: String(input.name || 'tanz.vmd'), kind: 'motion', duration: 62.4, bones: 38, morphs: 4 };
                return this.state();
            }
            case 'dance_cfg': {
                for (const k of Object.keys(input)) {
                    if (!(k in this.cfg) && k !== 'trackers[]') continue;
                    if (k === 'mirror' || k === 'loop') this.cfg[k] = yes(input[k]);
                    else if (k === 'trackers' || k === 'trackers[]') this.cfg.trackers = [].concat(input[k]).filter(Boolean);
                    else if (k === 'mode') this.cfg.mode = input[k] === 'avatar' ? 'avatar' : 'trackers';
                    else if (k === 'a' || k === 'b') this.cfg[k] = input[k] === '' ? '' : Number(input[k]);
                    else this.cfg[k] = Number(input[k]);
                }
                return { cfg: this.cfg };
            }
            case 'dance_calibrate': return { ok: true, cfg: this.cfg };
            case 'dance_play': if (!this.loaded && this.cfg.mode !== 'avatar') throw new Error('Zuerst eine Tanzdatei laden.'); this.t = this.now(); this.at = Date.now(); this.playing = true; return this.state();
            case 'dance_pause': this.t = this.now(); this.playing = false; return this.state();
            case 'dance_seek': this.t = Math.max(0, Number(input.t) || 0); this.at = Date.now(); return this.state();
            case 'dance_stop': this.stop('Stopp'); return this.state();
            case 'dance_clock': return { ok: true };
            case 'dance_preview': return this.preview(Number(input.t) || 0);
            default: throw new Error('Unbekannte Aktion ' + act);
        }
    }
}
module.exports = { DanceUiMock };
