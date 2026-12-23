'use strict';
/*
 * 9.3: 🎬 Clip-Rückblick – „die letzten Minuten“ als Video auf Knopfdruck (eigene Umsetzung, opt-in, standardmäßig aus).
 *
 * Aufgeteilt: Die Aufnahme selbst läuft im Fenster der App (MediaRecorder, renderer/js/nexus-capcore.js) in einem rollenden
 * Puffer NUR IM ARBEITSSPEICHER. Dieses Modul ist die Gegenseite im Hauptprogramm:
 *   - Einstellungen (an/aus, Zeitfenster 1–5 Min., Quelle, Länge 30/60/120/300 s, Zielordner, Speichergrenze) in der eigenen Datenbank,
 *   - Freigabe der Aufnahmequelle (host.captureArm; die Bildschirm-Auswahl-Weiche in main.js gibt nur diese eine Quelle frei),
 *   - Speichern: nimmt das fertige WebM vom Fenster entgegen, prüft Kopfbytes/Größe und legt es atomar im Zielordner ab,
 *   - Auslöser von außen (Tastenkürzel, Stream Deck, Knopf): bittet das Fenster zu speichern,
 *   - Panik / Privat-Modus: Puffer sofort verwerfen, Rückblick aus (Panik gewinnt immer).
 * Es wird nichts hochgeladen und nichts an andere Geräte gesendet.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { str, int, cut, UserError } = require('./util');

const SAVE_SECS = [30, 60, 120, 300];
const MAX_BYTES = 600 * 1024 * 1024;   // eine Datei nie größer (5 Min. bei Höchst-Bitrate ≈ 300 MB)
const DEF = { on: false, minutes: 2, source: 'window', screen: '', secs: 60, dir: '', audio: false, bitrate: 2500, mem_mb: 300, notify: true };
const EBML = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);   // Kopf jeder WebM/Matroska-Datei
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Dateiname: VRChat-Clip_2026-11-29_21-04-05_60s.webm (Ortszeit, nur sichere Zeichen) */
function clipFileName(d, secs) {
    const p = n => String(n).padStart(2, '0');
    const s = clamp(int(secs) || 0, 1, 3600);
    return 'VRChat-Clip_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + '-' + p(d.getMinutes()) + '-' + p(d.getSeconds()) + '_' + s + 's.webm';
}
/** nur ein absoluter, „normaler“ Ordnerpfad (kein NUL, keine Anführungszeichen) */
function cleanDir(v) {
    const d = cut(str(v).trim(), 400);
    if (!d) return '';
    if (/[\0"<>|*?\r\n]/.test(d) || !path.isAbsolute(d)) throw new UserError('Bitte einen vollständigen Ordnerpfad angeben (z. B. C:\\Users\\…\\Videos\\VRChat-Clips).');
    return d;
}
const isWebm = buf => Buffer.isBuffer(buf) && buf.length > 64 && buf.subarray(0, 4).equals(EBML);

class Clips {
    constructor(app) { this.app = app; this.report = { recording: false, secs: 0, bytes: 0 }; this.last = null; }
    get host() { return (this.app.tools && this.app.tools.host) || {}; }
    cfg() {
        let c = {};
        try { c = JSON.parse(this.app.db.setting('clips_cfg', '{}')) || {}; } catch (e) { c = {}; }
        const n = Object.assign({}, DEF, c);
        n.on = n.on === true; n.audio = n.audio === true; n.notify = n.notify !== false;
        n.minutes = clamp(int(n.minutes) || 2, 1, 5);
        n.secs = SAVE_SECS.includes(int(n.secs)) ? int(n.secs) : 60;
        n.source = n.source === 'screen' ? 'screen' : 'window';
        n.bitrate = clamp(int(n.bitrate) || 2500, 500, 8000);
        n.mem_mb = clamp(int(n.mem_mb) || 300, 100, 1000);
        n.screen = /^(screen|window):[\w:.\-]{1,80}$/.test(str(n.screen)) ? str(n.screen) : '';
        n.dir = str(n.dir);
        return n;
    }
    save(c) { this.app.db.setSetting('clips_cfg', JSON.stringify(c)); return c; }
    dir() { const c = this.cfg(); return c.dir || process.env.NEXUS_CLIP_DIR || path.join(os.homedir(), 'Videos', 'VRChat Nexus Clips'); }
    /** Panik oder Privat-Modus (die Panik gewinnt immer) */
    blocked() { try { return !!(this.app.nsfw && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    why() { return 'Gesperrt: Panik oder Privat-Modus – es wird nichts aufgenommen, bis du Entwarnung gibst.'; }

    set(input) {
        const c = this.cfg(), n = Object.assign({}, c);
        if (input.minutes !== undefined) n.minutes = clamp(int(input.minutes) || 2, 1, 5);
        if (input.secs !== undefined) { if (!SAVE_SECS.includes(int(input.secs))) throw new UserError('Länge: 30, 60, 120 oder 300 Sekunden.'); n.secs = int(input.secs); }
        if (input.source !== undefined) n.source = input.source === 'screen' ? 'screen' : 'window';
        if (input.screen !== undefined) { const s = str(input.screen); if (s && !/^(screen|window):[\w:.\-]{1,80}$/.test(s)) throw new UserError('Unbekannte Quelle.'); n.screen = s; }
        if (input.dir !== undefined) n.dir = cleanDir(input.dir);
        for (const k of ['audio', 'notify']) if (input[k] !== undefined) n[k] = input[k] === true || input[k] === '1' || input[k] === 'true';
        if (input.bitrate !== undefined) n.bitrate = clamp(int(input.bitrate) || 2500, 500, 8000);
        if (input.mem_mb !== undefined) n.mem_mb = clamp(int(input.mem_mb) || 300, 100, 1000);
        if (input.on !== undefined) {
            const on = input.on === true || input.on === '1' || input.on === 'true';
            if (on && this.blocked()) throw new UserError(this.why());
            n.on = on;
        }
        if (n.secs > n.minutes * 60) n.secs = SAVE_SECS.filter(s => s <= n.minutes * 60).pop() || 30;
        this.save(n);
        if (!n.on && c.on) this.discard();
        return this.state();
    }
    /** Auflistung der letzten Clips im Zielordner */
    files() {
        const d = this.dir();
        try {
            return fs.readdirSync(d).filter(f => /^VRChat-Clip_.*\.webm$/.test(f)).map(f => { const s = fs.statSync(path.join(d, f)); return { name: f, bytes: s.size, at: Math.floor(s.mtimeMs / 1000) }; })
                .sort((a, b) => b.at - a.at).slice(0, 8);
        } catch (e) { return []; }
    }
    state() {
        const c = this.cfg();
        return { cfg: c, dir: this.dir(), blocked: this.blocked(), why: this.blocked() ? this.why() : '', report: this.report, files: this.files(), last: this.last,
            avail: !!this.host.captureSources, secs_list: SAVE_SECS };
    }
    async sources() {
        if (!this.host.captureSources) throw new UserError('Die Aufnahme gibt es nur in der Windows-App.');
        return { list: (await this.host.captureSources()).map(s => ({ id: str(s.id), name: cut(str(s.name), 80), kind: s.kind === 'screen' ? 'screen' : 'window' })) };
    }
    /** Das Fenster darf EINE Quelle aufnehmen (gilt 20 s): VRChat-Fenster oder gewählter Bildschirm/Fenster; mit Ton nur auf Wunsch */
    arm() {
        const c = this.cfg();
        if (!this.host.captureArm) throw new UserError('Die Aufnahme gibt es nur in der Windows-App.');
        if (!c.on) throw new UserError('Der Rückblick ist ausgeschaltet.');
        if (this.blocked()) throw new UserError(this.why());
        this.host.captureArm({ purpose: 'clips', kind: c.source, id: c.screen, audio: c.audio ? 'loopback' : '' });
        return { ok: true };
    }
    /** vom Fenster: fertiges WebM entgegennehmen und ablegen */
    saveFile(input, files) {
        if (this.blocked()) { this.discard(); throw new UserError(this.why()); }
        if (!this.cfg().on) throw new UserError('Der Rückblick ist ausgeschaltet.');
        const f = files && files.file;
        if (!f || !isWebm(f.buffer)) throw new UserError('Keine gültige Videodatei.');
        if (f.buffer.length > MAX_BYTES) throw new UserError('Der Clip ist zu groß.');
        const dir = this.dir(), secs = clamp(int(input.secs) || 0, 1, 3600), name = clipFileName(new Date(), secs), file = path.join(dir, name);
        try { fs.mkdirSync(dir, { recursive: true }); const tmp = file + '.part'; fs.writeFileSync(tmp, f.buffer); fs.renameSync(tmp, file); }
        catch (e) { throw new UserError('Der Clip konnte nicht gespeichert werden: ' + e.message); }
        this.last = { name, bytes: f.buffer.length, secs, at: Math.floor(Date.now() / 1000), short: input.short === '1' || input.short === true };
        const msg = '\uE047 Clip gespeichert: ' + name + (this.last.short ? ' (kürzer als gewünscht – mehr war noch nicht im Puffer)' : '');
        if (this.cfg().notify && this.app.tools && this.app.tools.alert) { try { this.app.tools.alert('🎬 Clip gespeichert', name); } catch (e) { /* egal */ } }
        return { ok: true, msg, file: name, dir, bytes: f.buffer.length, last: this.last };
    }
    /** Auslöser von außen (Tastenkürzel, Stream Deck, Knopf in der Oberfläche) */
    async trigger(input = {}) {
        const c = this.cfg();
        if (!this.host.clipCmd) throw new UserError('Der Clip-Rückblick gibt es nur in der Windows-App.');
        if (!c.on) throw new UserError('Der Rückblick ist ausgeschaltet (Werkzeuge → Clip-Rückblick).');
        if (this.blocked()) throw new UserError(this.why());
        const secs = SAVE_SECS.includes(int(input.secs)) ? int(input.secs) : c.secs;
        const r = await this.host.clipCmd('save', secs);
        if (!r || r.ok === false) throw new UserError((r && r.error) || 'Der Rückblick läuft nicht – bitte im Fenster „Starten“.');
        return { ok: true, msg: r.msg || '\uE047 Clip gespeichert' };
    }
    /** vom Fenster: Zustand der Aufnahme (für Anzeige, Stream Deck und Prüfung) */
    setReport(input) {
        const rec = input.recording === true || input.recording === '1' || input.recording === 'true';
        this.report = { recording: rec, secs: rec ? clamp(int(input.secs), 0, 3600) : 0, bytes: rec ? Math.max(0, int(input.bytes)) : 0, at: Date.now() };
        return { ok: true, blocked: this.blocked(), on: this.cfg().on };
    }
    /** Puffer im Fenster sofort verwerfen */
    discard() { this.report = { recording: false, secs: 0, bytes: 0 }; try { if (this.host.clipCmd) Promise.resolve(this.host.clipCmd('discard')).catch(() => {}); } catch (e) { /* Fenster zu */ } }
    /** Panik / Privat-Modus an: sofort verwerfen; Panik schaltet den Rückblick zusätzlich aus (kein stilles Wiederanlaufen) */
    onBlock(panic) {
        this.discard();
        if (panic) { const c = this.cfg(); if (c.on) { c.on = false; this.save(c); } }
    }
    onPanic() { this.onBlock(true); }
    async action(act, input, files) {
        switch (act) {
            case 'clip_get': return this.state();
            case 'clip_set': return this.set(input);
            case 'clip_sources': return await this.sources();
            case 'clip_arm': return this.arm();
            case 'clip_save': return this.saveFile(input, files);
            case 'clip_now': return await this.trigger(input);
            case 'clip_report': return this.setReport(input);
            case 'clip_open': { if (!this.host.openPath) throw new UserError('Nur in der Windows-App.'); const d = this.dir(); fs.mkdirSync(d, { recursive: true }); await this.host.openPath(d); return { ok: true }; }
            default: throw new UserError('Unbekannte Aktion.');
        }
    }
}

module.exports = { Clips, clipFileName, cleanDir, isWebm, SAVE_SECS, DEF };
