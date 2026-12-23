'use strict';
/*
 * 9.3: 📸 Foto-Studio – Kamera-Fahrten, Serienbilder mit Kamera-Bewegung und das Speichern bearbeiteter Bilder (eigene Umsetzung).
 *
 *   • Kamera-Fahrten: Punkte (Zeit, Pose, Zoom/Fokus/Blende/Belichtung) werden im Hauptprogramm abgetastet und als
 *     /usercamera/Pose (+ Zoom …) mit 5–30 Hz an VRChat geschickt (über backend/camera.js, gleiche Grenzen wie dort).
 *     Punkte mit „📸“ lösen beim Vorbeifahren ein Foto aus. Fahrten werden in der eigenen Datenbank gespeichert.
 *   • Serienbilder: Abstands-Muster und eine Bewegung je Foto (Umkreisen, Zoom-Fahrt, Heben, Heranfahren).
 *   • Bearbeitung: das Fenster rendert (Canvas, Worker für volle Größe) und schickt das fertige Bild; hier werden Kopfbytes
 *     und Größe geprüft, ALLE Metadaten entfernt (EXIF/GPS/XMP/Text) und das Bild als NEUE Datei im Unterordner
 *     „VRC Nexus Studio“ abgelegt – das Original wird nie überschrieben. Welt-/Spieler-Infos des Originals kommen nur
 *     hinein, wenn man das ausdrücklich ankreuzt (nur PNG).
 *   • Panik und Privat-Modus beenden Fahrt und Serie sofort (app.captureBlock → onBlock).
 * Die Rechnung steckt in renderer/js/nexus-photocore.js (getestet in tests/photostudio.test.js).
 */
const fs = require('fs');
const path = require('path');
const C = require('../renderer/js/nexus-photocore');
const { str, int, cut, UserError } = require('./util');

const MAX_PATHS = 30;
const MAX_BYTES = 120 * 1024 * 1024;
const STUDIO_DIR = 'VRC Nexus Studio';
const truthy = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';

class PhotoStudio {
    /** deps (für Tests): now(), sleep(ms) */
    constructor(app, deps = {}) {
        this.app = app;
        this.now = deps.now || (() => Date.now());
        this.sleep = deps.sleep || (ms => new Promise(r => { const t = setTimeout(r, ms); if (t.unref) t.unref(); }));
        this.run = null;
        this.lastStop = '';
    }
    get cam() { return this.app.cam; }

    // ---------------------------------------------------------------- gespeicherte Fahrten
    paths() { let l = []; try { l = JSON.parse(this.app.db.setting('ps_paths', '[]')) || []; } catch (e) { l = []; } return (Array.isArray(l) ? l : []).map(C.cleanPath).filter(p => p.name); }
    savePath(input) {
        const p = C.cleanPath(input);
        if (!p.name) throw new UserError('Bitte der Fahrt einen Namen geben.');
        if (p.keys.length < 2) throw new UserError('Eine Fahrt braucht mindestens zwei Punkte.');
        const l = this.paths().filter(x => x.name !== p.name);
        l.push(p);
        this.app.db.setSetting('ps_paths', JSON.stringify(l.slice(-MAX_PATHS)));
        return p;
    }
    deletePath(name) { this.app.db.setSetting('ps_paths', JSON.stringify(this.paths().filter(p => p.name !== str(name)))); }
    parsePath(v) {
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { throw new UserError('Die Fahrt ist unlesbar.'); } }
        return v;
    }

    // ---------------------------------------------------------------- Ablauf
    busy() { return !!(this.run || (this.cam && this.cam.burstRun)); }
    status() {
        const r = this.run;
        return r ? { kind: r.kind, name: r.name, t: Math.round(r.t * 100) / 100, duration: r.duration, done: r.done, count: r.count, shots: r.shots } : null;
    }
    stop(why) {
        if (this.run) { this.run.stop = true; this.lastStop = why || ''; }
        try { if (this.cam) this.cam.stopBurst(); } catch (e) { /* egal */ }
        return 'Gestoppt.';
    }
    /** Panik / Privat-Modus: sofort anhalten (darf nie etwas aufhalten) */
    onBlock(panic) { this.stop(panic ? 'Panik' : 'Privat-Modus'); }   // stoppt auch die einfache Serie aus Spiel & OSC → Kamera
    async sendState(s, prev) {
        await this.cam.cmd({ cmd: 'Pose', value: s.pose });
        for (const [f, name] of C.EXTRA) if (s[f] !== undefined && (!prev || prev[f] === undefined || Math.abs(prev[f] - s[f]) > 1e-3)) await this.cam.cmd({ cmd: name, value: s[f] });
    }
    /** Fahrt starten (läuft im Hintergrund) */
    play(input) {
        if (this.busy()) throw new UserError('Es läuft schon eine Fahrt oder Serie.');
        const raw = input.name && !input.path ? this.paths().find(p => p.name === str(input.name)) : this.parsePath(input.path);
        if (!raw) throw new UserError('Fahrt nicht gefunden.');
        const p = C.prepare(raw);
        if (p.keys.length < 2) throw new UserError('Eine Fahrt braucht mindestens zwei Punkte.');
        const run = this.run = { kind: 'path', name: p.name, t: 0, duration: p.duration, done: 0, count: p.keys.filter(k => k.shot).length, shots: 0, stop: false };
        this.lastStop = '';
        const step = Math.round(1000 / p.rate);
        const loop = async () => {
            let prev = null, shotIdx = 0, rounds = 0;
            const start = this.now();
            while (!run.stop) {
                let t = (this.now() - start) / 1000;
                if (p.loop && p.duration > 0) { const r = Math.floor(t / p.duration); if (r > rounds) { rounds = r; shotIdx = 0; } t -= r * p.duration; if (rounds >= 50) break; }
                else t = Math.min(t, p.duration);
                run.t = t;
                const s = C.sampleKeys(p.keys, p.ease, t);
                try { await this.sendState(s, prev); } catch (e) { this.lastStop = e.message || 'OSC-Fehler'; break; }
                prev = s;
                while (shotIdx < p.keys.length && p.keys[shotIdx].t <= t + 1e-6) {
                    if (p.keys[shotIdx].shot && !run.stop) { try { await this.cam.send('Capture', true); run.shots++; } catch (e) { /* weiter */ } }
                    shotIdx++;
                }
                if (!p.loop && t >= p.duration) break;
                if (run.stop) break;
                await this.sleep(step);
            }
        };
        run.promise = loop().catch(() => {}).finally(() => { if (this.run === run) this.run = null; });
        return 'Fahrt „' + (p.name || 'ohne Namen') + '“ gestartet (' + p.duration + ' s).';
    }
    /** Serie mit Muster und Bewegung je Foto */
    burst(input) {
        if (this.busy()) throw new UserError('Es läuft schon eine Fahrt oder Serie.');
        const c = (this.cam && this.app.game && this.app.game.osc && this.app.game.osc.cam) || {};
        const start = { pose: input.pose ? C.cleanPose(input.pose) : c.Pose, zoom: c.Zoom };
        const plan = C.burstPlan(input, start);
        if (plan.needs_pose) throw new UserError('Für diese Bewegung brauche ich die Kamera-Pose – Kamera in VRChat öffnen (OSC an) oder eine Pose eintragen.');
        const run = this.run = { kind: 'burst', name: '', t: 0, duration: plan.total, done: 0, count: plan.shots.length, shots: 0, stop: false };
        this.lastStop = '';
        const loop = async () => {
            const t0 = this.now();
            for (const s of plan.shots) {
                if (run.stop) break;
                const wait = t0 + s.at * 1000 - this.now();
                if (wait > 0) await this.sleep(wait);
                if (run.stop) break;
                try {
                    if (s.pose) await this.cam.cmd({ cmd: 'Pose', value: s.pose });
                    if (s.zoom !== undefined) await this.cam.cmd({ cmd: 'Zoom', value: s.zoom });
                    if ((s.pose || s.zoom !== undefined) && plan.opts.settle) { await this.sleep(plan.opts.settle); if (run.stop) break; }
                    await this.cam.send('Capture', true);
                } catch (e) { this.lastStop = e.message || 'OSC-Fehler'; break; }
                run.done++; run.shots++;
                run.t = (this.now() - t0) / 1000;
            }
        };
        run.promise = loop().catch(() => {}).finally(() => { if (this.run === run) this.run = null; });
        return 'Serie gestartet: ' + plan.shots.length + ' Fotos in ' + plan.total + ' s.';
    }

    // ---------------------------------------------------------------- Speichern (Bearbeitung)
    studioDir() { return path.join(this.app.tools.photoDir(), STUDIO_DIR); }
    /** Welt-/Spieler-Infos des Originals (nur, wenn ausdrücklich gewünscht) */
    originMeta(rel) {
        const t = this.app.tools;
        let f;
        try { f = t.shotPath(rel); } catch (e) { return null; }
        const m = t.shotMeta(f);
        if (!m || (!m.world && !m.players.length && !m.author)) return null;
        return { application: 'VRC Nexus Foto-Studio', world: { id: m.world_id, name: m.world, instanceId: m.instance }, author: { displayName: m.author }, players: m.players.map(p => ({ id: p.id, displayName: p.name })), created_at: m.created || '' };
    }
    exportFile(input, files) {
        const f = files && files.file;
        if (!f || !f.buffer) throw new UserError('Kein Bild empfangen.');
        if (f.buffer.length > MAX_BYTES) throw new UserError('Das Bild ist zu groß.');
        const kind = C.imageKind(f.buffer);
        if (!kind) throw new UserError('Nur PNG oder JPEG.');
        let out = C.stripMeta(f.buffer);
        if (!out) throw new UserError('Das Bild ist beschädigt.');
        let withMeta = false;
        if (truthy(input.meta) && kind === 'png') {
            const m = this.originMeta(str(input.src));
            if (m) { const x = C.pngAddText(out, 'Description', JSON.stringify(m)); if (x) { out = x; withMeta = true; } }
        }
        const dir = this.studioDir();
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw new UserError('Ordner konnte nicht angelegt werden: ' + e.message); }
        const d = new Date(this.now());
        for (let n = 0; n < 50; n++) {
            const name = C.exportName(str(input.src), d, kind, n), file = path.join(dir, name);
            try {
                fs.writeFileSync(file, Buffer.from(out.buffer, out.byteOffset, out.byteLength), { flag: 'wx' });   // „wx“: nie eine vorhandene Datei überschreiben
                return { ok: true, msg: '\uE000 Gespeichert als neue Datei: ' + name, file: name, rel: path.join(STUDIO_DIR, name), dir, bytes: out.length, meta: withMeta };
            } catch (e) { if (e.code !== 'EEXIST') throw new UserError('Speichern fehlgeschlagen: ' + e.message); }
        }
        throw new UserError('Kein freier Dateiname gefunden.');
    }

    state() {
        const c = (this.app.game && this.app.game.osc && this.app.game.osc.cam) || {};
        return { paths: this.paths(), run: this.status(), last_stop: this.lastStop, pose: Array.isArray(c.Pose) ? c.Pose : null, zoom: c.Zoom === undefined ? null : c.Zoom,
            osc_active: !!(this.app.game && this.app.game.osc && this.app.game.osc.active), burst_old: !!(this.cam && this.cam.burstRun) };
    }
    async action(act, input, files) {
        switch (act) {
            case 'ps_state': return this.state();
            case 'ps_path_save': this.savePath(this.parsePath(input.path)); return Object.assign({ msg: 'Fahrt gespeichert.' }, this.state());
            case 'ps_path_delete': this.deletePath(input.name); return this.state();
            case 'ps_play': return Object.assign({ msg: this.play(input) }, this.state());
            case 'ps_burst': return Object.assign({ msg: this.burst(input) }, this.state());
            case 'ps_stop': return Object.assign({ msg: this.stop('') }, this.state());
            case 'ps_export': return this.exportFile(input, files);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { PhotoStudio, STUDIO_DIR, MAX_PATHS };
