'use strict';
/* 9.3 – 🎬 Clip-Rückblick und 🎵 Musik-Visualisierung: reine Logik (renderer/js/nexus-capcore.js) mit Attrappen für Aufnahme, Audio und Uhr,
 * dazu die Gegenstellen im Hauptprogramm (backend/clips.js, backend/musicviz.js) einschließlich Panik/Privat-Modus, 18+-Sperre und Senderate.
 * Echte Aufnahme/Ton läuft nur in der Windows-App – hier ist alles gemockt. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../renderer/js/nexus-capcore');
const { openDatabase } = require('../backend/db');
const { clipFileName, cleanDir, isWebm } = require('../backend/clips');

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 7)]);

/** Attrappen: Uhr, Timer, MediaRecorder, Strom */
function rig({ blocked = false } = {}) {
    const f = { t: 1e6, timers: [], recs: [], saved: [], changes: [], armed: 0, blocked, tracks: [] };
    class MR {
        constructor(stream, o) { this.o = o; this.state = 'inactive'; f.recs.push(this); this.requested = 0; this.data = 0; }
        start() { this.state = 'recording'; this.startedAt = f.t; }
        stop() { this.state = 'inactive'; }
        requestData() { this.requested++; this.emit(1000); }
        emit(n) { if (this.ondataavailable) this.ondataavailable({ data: { size: n, n } }); }
    }
    class FakeBlob { constructor(parts, o) { this.parts = parts; this.type = o && o.type; this.size = parts.reduce((a, p) => a + p.size, 0); } }
    const track = { stopped: false, stop() { this.stopped = true; f.tracks.push(this); }, onended: null };
    const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
    const deps = { now: () => f.t, setInterval: fn => { f.timers.push(fn); return f.timers.length; }, clearInterval: id => { f.timers[id - 1] = null; }, setTimeout: fn => { fn(); return 1; },
        MediaRecorder: MR, Blob: FakeBlob, mime: 'video/webm', blocked: () => f.blocked, arm: async () => { f.armed++; }, getStream: async () => stream,
        save: async (blob, meta) => { f.saved.push({ blob, meta }); return { msg: 'ok' }; }, onChange: (s, why) => f.changes.push([s.running, why]) };
    const tick = () => f.timers.filter(Boolean).forEach(fn => fn());
    const advance = (ms, step = 5000) => { for (let i = 0; i < ms / step; i++) { f.t += step; f.recs.filter(r => r.state === 'recording').forEach(r => r.emit(10000)); tick(); } };
    return { f, deps, track, advance };
}

module.exports = test => {
    test('9.3 Clips: Einstellungen werden begrenzt (1–5 Min., 30/60/120/300 s, Speichergrenze, Bitrate)', () => {
        assert.deepStrictEqual([C.clampMinutes(0), C.clampMinutes(9), C.clampMinutes('abc'), C.clampMinutes(3.4)], [1, 5, 2, 3]);
        assert.deepStrictEqual([C.clampMem(5), C.clampMem(99999), C.clampMem(undefined)], [100, 1000, 300]);
        assert.deepStrictEqual([C.clampBitrate(1), C.clampBitrate(99999)], [500, 8000]);
        assert.strictEqual(C.saveSecs(120, 5), 120); assert.strictEqual(C.saveSecs(300, 2), 120, 'nie länger als das Fenster');
        assert.strictEqual(C.saveSecs(45, 5), 60, 'unbekannte Länge → 60'); assert.strictEqual(C.saveSecs(300, 1), 60); assert.strictEqual(C.saveSecs(30, 1), 30);
    });

    test('9.3 Clips: Puffer-Plan – drei Rekorder, Speichergrenze begrenzt die Bitrate, zu kleine Grenze wird abgelehnt', () => {
        const p = C.planBuffer({ minutes: 2, bitrate: 2500, memMb: 300 });
        assert.ok(p.ok); assert.strictEqual(p.windowMs, 120000); assert.strictEqual(p.rotateMs, 60000); assert.strictEqual(p.lifeMs, 180000);
        assert.ok(p.worstBytes * 1.25 <= p.capBytes + 1, 'Höchstbedarf mit 25 % Reserve passt in die Grenze');
        const big = C.planBuffer({ minutes: 5, bitrate: 8000, memMb: 100 });
        assert.ok(big.ok && big.limited && big.bps < 800000 && big.bps >= 250000, '5 Min. in 100 MB: Bitrate wird verringert (' + big.bps + ')');
        assert.strictEqual(C.planBuffer({ minutes: 5, bitrate: 8000, memMb: 1 }).ok, true, 'Grenze wird auf 100 MB angehoben');
        const lim = C.planBuffer({ minutes: 5, bitrate: 8000, memMb: 600 });
        assert.ok(lim.ok && lim.limited && lim.bps < 8000000 && lim.worstBytes * 1.25 <= 600 * 1024 * 1024 + 1);
        assert.ok(C.planBuffer({ minutes: 1, bitrate: 500, memMb: 100 }).ok);
    });

    test('9.3 Clips: Rollender Puffer – Rotation, Ablauf, Auswahl des Stücks, harte Speichergrenze, Verwerfen', () => {
        const plan = C.planBuffer({ minutes: 2, bitrate: 1500, memMb: 300 });
        const b = new C.RollingBuffer(plan);
        assert.deepStrictEqual(b.tick(0), { drop: [], needNew: true }, 'leer → neuer Rekorder');
        b.open(1, 0); b.add(1, 'a', 100);
        assert.strictEqual(b.tick(30000).needNew, false); assert.strictEqual(b.tick(60000).needNew, true, 'nach einer halben Fensterlänge startet der nächste');
        b.open(2, 60000); b.open(3, 120000);
        let r = b.tick(180000); assert.deepStrictEqual(r.drop, [1], 'nach 1,5 Fensterlängen fällt das älteste weg'); assert.strictEqual(b.segs.length, 2);
        b.open(4, 180000);
        assert.strictEqual(b.pick(200000, 30).seg.id, 3, '#4 hat erst 20 s, #3 hat 80 s');
    });

    test('9.3 Clips: pick wählt das jüngste ausreichend lange Stück, sonst das älteste (kürzer)', () => {
        const b = new C.RollingBuffer(C.planBuffer({ minutes: 2, bitrate: 1500, memMb: 300 }));
        b.open(1, 0); b.open(2, 60000); b.open(3, 120000);
        let pk = b.pick(150000, 30); assert.strictEqual(pk.seg.id, 3); assert.strictEqual(pk.short, false);
        pk = b.pick(150000, 60); assert.strictEqual(pk.seg.id, 2, '#3 hat erst 30 s, #2 hat 90 s'); assert.strictEqual(b.pick(150000, 120).seg.id, 1);
        pk = b.pick(150000, 300); assert.strictEqual(pk.seg.id, 1); assert.strictEqual(pk.short, true); assert.strictEqual(pk.secs, 150, 'ehrlich: nur 150 s da');
        assert.strictEqual(b.seconds(150000), 150);
        b.add(1, 'x', 500); b.add(2, 'y', 400); b.add(3, 'z', 300);
        assert.strictEqual(b.total(), 1200);
        assert.deepStrictEqual(b.enforceCap(700), [1], 'harte Grenze: älteste fallen weg'); assert.strictEqual(b.total(), 700);
        assert.deepStrictEqual(b.enforceCap(1), [2], 'das jüngste bleibt immer'); assert.strictEqual(b.segs.length, 1);
        assert.strictEqual(b.clear(), 1); assert.strictEqual(b.total(), 0); assert.strictEqual(b.pick(0, 30), null);
        assert.strictEqual(b.add(99, 'x', 1), false);
    });

    test('9.3 Clips: Engine – Start, Rotation (nie mehr als 3 Rekorder), Speichern liefert ein vollständiges Stück, Speichern in Abschnitten', async () => {
        const { f, deps, advance } = rig();
        const e = new C.ClipEngine(deps);
        await e.start({ minutes: 2, bitrate: 2500, memMb: 300 });
        assert.strictEqual(f.armed, 1); assert.strictEqual(f.recs.length, 1); assert.strictEqual(f.recs[0].o.mimeType, 'video/webm');
        assert.ok(f.recs[0].o.videoBitsPerSecond <= 2500000 && f.recs[0].o.audioBitsPerSecond === undefined, 'ohne Ton keine Audio-Bitrate');
        advance(60000); assert.strictEqual(f.recs.length, 2, 'nach 60 s zweiter Rekorder');
        advance(60000); assert.strictEqual(f.recs.length, 3);
        advance(60000); assert.strictEqual(f.recs.length, 4, 'ein vierter startet, der erste wird gestoppt');
        assert.strictEqual(f.recs.filter(r => r.state === 'recording').length, 3, 'höchstens drei laufen');
        assert.strictEqual(f.recs[0].state, 'inactive');
        // Speichern: 60 s → jüngster Rekorder mit ≥ 60 s
        const r = await e.saveNow(60);
        assert.strictEqual(r.msg, 'ok'); assert.strictEqual(f.saved.length, 1);
        assert.strictEqual(f.saved[0].blob.type, 'video/webm'); assert.ok(f.saved[0].blob.parts.length > 0);
        assert.deepStrictEqual(f.saved[0].meta, { secs: 60, short: false });
        const st = e.status(); assert.ok(st.running && st.secs >= 120 && st.secs <= 180 && st.bytes > 0);
    });

    test('9.3 Clips: Audio nur auf Wunsch; Quelle beendet → Puffer weg; zu wenig im Puffer wird ehrlich als kürzer gemeldet', async () => {
        let x = rig(); let e = new C.ClipEngine(x.deps);
        await e.start({ minutes: 1, bitrate: 2500, memMb: 300, audio: true });
        assert.strictEqual(x.f.recs[0].o.audioBitsPerSecond, 96000);
        x.advance(20000); const r = await e.saveNow(60);
        assert.strictEqual(x.f.saved[0].meta.short, true); assert.ok(x.f.saved[0].meta.secs >= 19 && x.f.saved[0].meta.secs <= 21, 'nur ~20 s da: ' + x.f.saved[0].meta.secs);
        x.track.onended(); assert.strictEqual(e.running, false); assert.strictEqual(e.buf.total(), 0, 'Puffer geleert');
        await assert.rejects(() => e.saveNow(30), /läuft nicht/);
        x = rig(); e = new C.ClipEngine(x.deps); await e.start({ minutes: 1 });
        x.f.recs[0].requestData = function () { this.requested++; };   // Attrappe liefert nichts → Zeitgrenze, aber nichts im Puffer
        await assert.rejects(() => e.saveNow(30), /noch nichts/);
    });

    test('9.3 Clips: Panik / Privat-Modus verwirft den Puffer sofort (Tick, Speichern, Start) – nichts wird gespeichert', async () => {
        const { f, deps, advance, track } = rig(); const e = new C.ClipEngine(deps);
        await e.start({ minutes: 2 }); advance(70000);
        assert.ok(e.buf.total() > 0);
        f.blocked = true;
        await assert.rejects(() => e.saveNow(30), /Gesperrt/); assert.strictEqual(f.saved.length, 0, 'nichts gespeichert');
        assert.strictEqual(e.running, false); assert.strictEqual(e.buf.total(), 0); assert.ok(track.stopped, 'Aufnahme-Strom beendet');
        assert.ok(f.recs.every(r => r.state === 'inactive' && r.ondataavailable === null), 'alle Rekorder aus, keine Daten mehr');
        await assert.rejects(() => e.start({ minutes: 2 }), /Gesperrt/);
        // über den Tick (Privat-Modus schaltet sich während der Aufnahme ein)
        const y = rig(); const e2 = new C.ClipEngine(y.deps); await e2.start({ minutes: 2 }); y.advance(10000); assert.ok(e2.running);
        y.f.blocked = true; y.advance(5000); assert.strictEqual(e2.running, false); assert.strictEqual(e2.buf.total(), 0);
        // Sperre während des Speicherns (nach dem Abholen der Daten) → trotzdem nichts gespeichert
        const z = rig(); const e3 = new C.ClipEngine(z.deps); await e3.start({ minutes: 1 }); z.advance(40000);
        z.f.recs[0].requestData = function () { z.f.blocked = true; this.emit(10); };
        await assert.rejects(() => e3.saveNow(30), /Gesperrt/); assert.strictEqual(z.f.saved.length, 0);
        assert.deepStrictEqual([C.guard({ on: true, blocked: false, running: false }), C.guard({ on: true, blocked: true, running: true }), C.guard({ on: false, blocked: false, running: true }), C.guard({ on: true, blocked: true, running: false })], ['run', 'discard', 'discard', 'idle']);
    });

    test('9.3 Clips: Speichergrenze begrenzt die Aufnahme-Bitrate; der Puffer hält die Grenze auch bei Ausreißern', async () => {
        const { f, deps, advance } = rig(); const e = new C.ClipEngine(deps);
        await e.start({ minutes: 5, bitrate: 8000, memMb: 100 }); assert.ok(f.recs[0].o.videoBitsPerSecond < 800000, 'Bitrate begrenzt: ' + f.recs[0].o.videoBitsPerSecond);
        const chunk = Math.round(3 * e.plan.bps * 30 / 8);   // dreifacher Ausreißer gegenüber der Soll-Bitrate
        for (let i = 0; i < 40; i++) { f.t += 30000; f.recs.filter(r => r.state === 'recording').forEach(r => r.emit(chunk)); e._tick(); }
        assert.ok(e.buf.total() <= e.plan.capBytes || e.buf.segs.length === 1, 'harte Grenze wirkt: ' + e.buf.total()); assert.ok(e.buf.segs.length >= 1 && e.recs.size >= 1, 'das jüngste läuft weiter');
    });

    test('9.3 Musik: Bänder aus Frequenzdaten (Bins, Pegel), Empfindlichkeit, Glättung, Senderate, Takt', () => {
        const SR = 48000, FFT = 1024, bins = FFT / 2, hz = SR / FFT;
        const [a, b] = C.binRange(SR, FFT, 20, 250); assert.ok(a >= 1 && b >= a && a * hz >= 20 - hz && b * hz <= 250);
        const only = (lo, hi, v) => { const x = new Uint8Array(bins); for (let i = Math.ceil(lo / hz); i <= Math.floor(hi / hz); i++) x[i] = v; return x; };
        let l = C.bandLevels(only(20, 250, 255), SR, FFT);
        assert.ok(l.bass > 0.9 && l.mid === 0 && l.treble === 0 && l.level > 0 && l.level < l.bass, JSON.stringify(l));
        l = C.bandLevels(only(250, 2000, 128), SR, FFT); assert.ok(l.mid > 0.45 && l.mid < 0.55 && l.bass < 0.2);
        l = C.bandLevels(only(2000, 12000, 255), SR, FFT); assert.ok(l.treble > 0.9 && l.bass < 0.2);
        assert.deepStrictEqual(C.bandLevels(new Uint8Array(bins), SR, FFT), { bass: 0, mid: 0, treble: 0, level: 0 }, 'Stille = 0');
        assert.strictEqual(C.applySens(0.4, 100), 0.4); assert.strictEqual(C.applySens(0.4, 200), 0.8); assert.strictEqual(C.applySens(0.8, 300), 1, 'begrenzt auf 1'); assert.ok(Math.abs(C.applySens(0.5, 1) - 0.05) < 1e-9, 'Empfindlichkeit mind. 10 %');
        // Glättung: 0 % = sofort, hoch = träge; Anstieg schneller als Abklingen
        assert.strictEqual(C.smoothStep(0, 1, 0, 50), 1); assert.strictEqual(C.smoothStep(1, 0, 0, 50), 0);
        const up = C.smoothStep(0, 1, 80, 50), down = 1 - C.smoothStep(1, 0, 80, 50); assert.ok(up > down && up < 1 && down > 0, up + ' ' + down);
        assert.ok(C.smoothStep(0, 1, 80, 100) > up, 'längerer Schritt → näher am Ziel');
        assert.deepStrictEqual([C.clampSens(1), C.clampSens(999), C.clampSmooth(-3), C.clampSmooth(200), C.clampRate(0), C.clampRate(500)], [10, 300, 0, 95, 1, 20]);
        // Senderate
        const g = new C.RateGate(100); let n = 0; for (let t = 0; t < 1000; t += 10) if (g.ok(t)) n++; assert.ok(n <= 21 && n >= 19, 'höchstens 20 Hz auch bei Wunsch 100: ' + n);
        const g5 = new C.RateGate(5); n = 0; for (let t = 0; t < 1000; t += 10) if (g5.ok(t)) n++; assert.ok(n >= 4 && n <= 6, '' + n);
        const g15 = new C.RateGate(15); n = 0; for (let t = 0; t < 10000; t += 50) if (g15.ok(t)) n++; assert.ok(n >= 148 && n <= 152, '15 Hz im Mittel trotz 50-ms-Takt: ' + n / 10);
        // Takt: gleichmäßiges Pumpen → Impulse mit Mindestabstand, klingt ab
        const bd = new C.BeatDetector(); const beats = []; let t = 0;
        for (let i = 0; i < 200; i++, t += 50) { const v = i % 10 === 5 ? 0.9 : 0.2; if (bd.update(v, t) > 0.95) beats.push(t); }
        assert.ok(beats.length >= 15 && beats.length <= 20, 'etwa ein Takt alle 500 ms: ' + beats.length);
        assert.ok(beats.every((x, i) => !i || x - beats[i - 1] >= 200), 'Mindestabstand');
        assert.ok(bd.update(0.2, t + 100) < 0.7 && bd.update(0.2, t + 600) === 0, 'Impuls klingt ab');
        const quiet = new C.BeatDetector(); let q = 0; for (let i = 0; i < 100; i++) q += quiet.update(0.02, i * 50); assert.strictEqual(q, 0, 'Rauschen löst keinen Takt aus');
    });

    test('9.3 Musik: Analyzer + VizEngine – höchstens 20 Hz, Ton wird nie abgespielt, Panik/Quelle weg beendet sofort', async () => {
        const SR = 48000, FFT = 1024, bins = FFT / 2;
        const f = { t: 0, timers: [], sent: [], frames: [], connects: [], stopped: [], closed: 0, blocked: false, tracks: 0 };
        class AC { constructor() { this.sampleRate = SR; } createMediaStreamSource() { return { connect: n => f.connects.push(n) }; }
            createAnalyser() { return { fftSize: 0, frequencyBinCount: bins, getByteFrequencyData: a => { a.fill(0); for (let i = 2; i < 6; i++) a[i] = 200; } }; } close() { f.closed++; } }
        const stream = { getTracks: () => [{ stop() { f.tracks++; } }] };
        const eng = new C.VizEngine({ now: () => f.t, setInterval: fn => { f.timers.push(fn); return f.timers.length; }, clearInterval: id => { f.timers[id - 1] = null; }, AudioContext: AC,
            getStream: async () => stream, send: async v => { f.sent.push(v); return { ok: true, blocked: f.blocked }; }, onFrame: v => f.frames.push(v), onStop: w => f.stopped.push(w) });
        await eng.start({ rate: 15, sens: 100, smooth: 0, source: 'system' });
        assert.strictEqual(f.connects.length, 1); assert.strictEqual(eng.an.fftSize, 1024); assert.ok(f.connects[0] === eng.an, 'nur zum Analysator, nie zum Lautsprecher');
        const step = () => { f.t += 50; f.timers.filter(Boolean).forEach(fn => fn()); return Promise.resolve().then(() => Promise.resolve()).then(() => new Promise(r => setImmediate(r))); };
        for (let i = 0; i < 40; i++) await step();   // 2 s
        assert.strictEqual(f.frames.length, 40); assert.ok(f.sent.length >= 29 && f.sent.length <= 31, 'etwa 15 Hz: ' + f.sent.length);
        const v = f.frames[39]; assert.ok(v.bass > 0.2 && v.treble === 0 && Object.keys(v).join() === 'bass,mid,treble,level,beat');
        eng.update({ rate: 100, sens: 100, smooth: 0 }); const before = f.sent.length; for (let i = 0; i < 20; i++) await step();
        assert.ok(f.sent.length - before <= 21, 'nie über 20 Hz: ' + (f.sent.length - before));
        f.blocked = true; await step(); await step(); assert.strictEqual(eng.running, false); assert.strictEqual(f.stopped.length, 1); assert.strictEqual(f.tracks, 1); assert.strictEqual(f.closed, 1);
        const n = f.frames.length; await step(); assert.strictEqual(f.frames.length, n, 'danach keine Frames mehr');
    });

    test('9.3 Clips: Dateiname, Ordner-Prüfung, WebM-Kopf', () => {
        assert.strictEqual(clipFileName(new Date(2026, 10, 29, 21, 4, 5), 60), 'VRChat-Clip_2026-11-29_21-04-05_60s.webm');
        assert.strictEqual(clipFileName(new Date(2026, 0, 2, 3, 4, 5), 99999), 'VRChat-Clip_2026-01-02_03-04-05_3600s.webm');
        assert.strictEqual(clipFileName(new Date(2026, 0, 2, 3, 4, 5), 'x'), 'VRChat-Clip_2026-01-02_03-04-05_1s.webm');
        assert.ok(/^VRChat-Clip_[\w-]+\.webm$/.test(clipFileName(new Date(), 30)), 'nur sichere Zeichen');
        assert.strictEqual(cleanDir(''), ''); assert.strictEqual(cleanDir(path.resolve('/tmp/x')), path.resolve('/tmp/x'));
        for (const bad of ['relativ/ordner', 'C:\\a"b', '/tmp/a\0b', '/tmp/a|b']) assert.throws(() => cleanDir(bad), /Ordnerpfad/);
        assert.ok(isWebm(WEBM)); assert.ok(!isWebm(Buffer.alloc(200))); assert.ok(!isWebm('x')); assert.ok(!isWebm(WEBM.subarray(0, 10)));
    });

    test('9.3 Clips: Gegenstelle – aus per Standard, Einstellungen, Quelle freigeben, Speichern atomar, Panik und Privat-Modus', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-clip-'));
        const calls = [];
        const host = { userData: dir, captureSources: async () => [{ id: 'screen:0:0', name: 'Bildschirm 1', kind: 'screen' }, { id: 'window:5:0', name: 'VRChat', kind: 'window' }], captureArm: s => calls.push(['arm', s]),
            clipCmd: async (op, secs) => { calls.push([op, secs]); return op === 'save' ? { ok: true, msg: '🎬 Clip gespeichert (Attrappe)' } : { ok: true }; }, openPath: p => calls.push(['open', p]) };
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host });
        app.game.osc.stopListen(); const alerts = []; app.tools.alert = (t, b) => alerts.push(t + '|' + b);
        const post = (act, o, files) => app.post(Object.assign({ act }, o || {}), files || {});
        const out = path.join(dir, 'clips');
        let s = await post('clip_get'); assert.strictEqual(s.cfg.on, false, 'aus per Standard'); assert.strictEqual(s.cfg.audio, false, 'Ton aus per Standard'); assert.strictEqual(s.blocked, false);
        await assert.rejects(post('clip_arm'), /ausgeschaltet/); await assert.rejects(post('clip_now'), /ausgeschaltet/);
        await assert.rejects(post('clip_save', {}, { file: { buffer: WEBM } }), /ausgeschaltet/, 'ohne Einwilligung wird nichts angenommen');
        await assert.rejects(post('clip_set', { dir: 'relativ' }), /Ordnerpfad/); await assert.rejects(post('clip_set', { secs: 45 }), /30, 60/); await assert.rejects(post('clip_set', { screen: '../etc' }), /Quelle/);
        s = await post('clip_set', { dir: out, minutes: 9, secs: 300, mem_mb: 5, on: '1' });
        assert.strictEqual(s.cfg.minutes, 5); assert.strictEqual(s.cfg.mem_mb, 100); assert.strictEqual(s.cfg.on, true);
        s = await post('clip_set', { minutes: 1 }); assert.strictEqual(s.cfg.secs, 60, 'Länge passt sich dem Fenster an');
        assert.deepStrictEqual((await post('clip_sources')).list.map(x => x.id), ['screen:0:0', 'window:5:0']);
        await post('clip_arm'); assert.deepStrictEqual(calls.pop(), ['arm', { purpose: 'clips', kind: 'window', id: '', audio: '' }]);
        await post('clip_set', { audio: '1', source: 'screen', screen: 'screen:0:0' }); await post('clip_arm'); assert.deepStrictEqual(calls.pop()[1], { purpose: 'clips', kind: 'screen', id: 'screen:0:0', audio: 'loopback' });
        await post('clip_set', { audio: '0', source: 'window', screen: '' });
        // Speichern
        await assert.rejects(post('clip_save', { secs: '60' }, { file: { buffer: Buffer.alloc(300) } }), /gültige Videodatei/); await assert.rejects(post('clip_save', { secs: '60' }, {}), /gültige Videodatei/);
        const r = await post('clip_save', { secs: '60', short: '' }, { file: { buffer: WEBM, type: 'video/webm' } });
        assert.ok(/^VRChat-Clip_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_60s\.webm$/.test(r.file)); assert.strictEqual(fs.readFileSync(path.join(out, r.file)).length, WEBM.length);
        assert.deepStrictEqual(fs.readdirSync(out).filter(x => x.endsWith('.part')), [], 'keine halben Dateien'); assert.ok(alerts.some(a => /Clip gespeichert/.test(a)));
        assert.strictEqual((await post('clip_get')).files.length, 1);
        const t = await post('clip_now', { secs: '120' }); assert.deepStrictEqual(calls.pop(), ['save', 120]); assert.ok(/Clip/.test(t.msg));
        await post('clip_now'); assert.deepStrictEqual(calls.pop(), ['save', 60], 'Standardlänge');
        assert.strictEqual((await post('clip_report', { recording: '1', secs: '42', bytes: '1000' })).blocked, false);
        // Stream Deck / Tastenkürzel gehen denselben Weg; Tastenkürzel sind einstellbar
        const sd = await app.tools.apiAction('clip', { secs: '30' }); assert.ok(sd.ok); assert.deepStrictEqual(calls.pop(), ['save', 30]);
        assert.ok(require('../backend/clienttools').HOTKEYS.some(h => h[0] === 'keys.clip' && h[2] === 'clip') && require('../backend/clienttools').HOTKEYS.some(h => h[0] === 'keys.musicviz'));
        // Privat-Modus → verwerfen, Speichern/Start abgelehnt
        calls.length = 0; app.nsfwsafe.setPrivate(true);
        assert.ok(calls.some(c => c[0] === 'discard'), 'Puffer im Fenster verworfen'); assert.strictEqual((await post('clip_get')).blocked, true);
        await assert.rejects(post('clip_save', { secs: '60' }, { file: { buffer: WEBM } }), /Gesperrt/); assert.strictEqual(fs.readdirSync(out).length, 1, 'nichts Neues gespeichert');
        await assert.rejects(post('clip_now'), /Gesperrt/); await assert.rejects(post('clip_arm'), /Gesperrt/); await assert.rejects(post('clip_set', { on: '1' }), /Gesperrt/);
        assert.strictEqual((await post('clip_report', { recording: '1', secs: '5', bytes: '1' })).blocked, true, 'das Fenster erfährt die Sperre');
        app.nsfwsafe.setPrivate(false); assert.strictEqual((await post('clip_get')).blocked, false); assert.strictEqual(app.clips.cfg().on, true, 'Privat-Modus ändert die Einwilligung nicht');
        // Panik → verwerfen UND aus (kein stilles Wiederanlaufen)
        calls.length = 0; await app.nsfw.panic();
        assert.ok(calls.some(c => c[0] === 'discard')); assert.strictEqual(app.clips.cfg().on, false, 'Panik schaltet den Rückblick aus'); assert.strictEqual(app.clips.report.recording, false);
        await assert.rejects(post('clip_set', { on: '1' }), /Gesperrt/, 'bis zur Entwarnung gesperrt');
        await app.nsfw.allClear(); assert.strictEqual((await post('clip_set', { on: '1' })).cfg.on, true);
        // ausschalten verwirft ebenfalls
        calls.length = 0; await post('clip_set', { on: '0' }); assert.ok(calls.some(c => c[0] === 'discard'));
        app.tools.stop();
    });

    test('9.3 Musik: Gegenstelle – Zuordnung prüfen, Senderate hart begrenzt, Typen, 18+ ohne Freischaltung gesperrt, Panik beendet', async () => {
        const { NexusApp } = require('../backend/app');
        const { MusicViz } = require('../backend/musicviz');
        const db = await openDatabase(null), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-viz-')), cmds = [];
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: dir, captureArm: s => cmds.push(['arm', s]), vizCmd: op => cmds.push(['viz', op]) } });
        app.game.osc.stopListen(); const sent = [];
        app.game.osc.sendParam = (n, v, t) => { sent.push([n, v, t]); return Promise.resolve(); };
        app.game.osc.known = { 'Music/Bool': 'bool', 'Music/Int': 'int' };
        let clock = 1e6; const mv = new MusicViz(app, { now: () => clock }); app.musicviz = mv;
        app.params.list = () => ({ params: [{ name: 'Music/Float', type: 'float', input: true }, { name: 'Music/Int', type: 'int', input: true }, { name: 'Music/Bool', type: 'bool', input: true }, { name: 'IsLocal', type: 'bool', input: true, builtin: true }, { name: 'NX/Lust', type: 'float', input: true }] });
        const post = (act, o) => app.post(Object.assign({ act }, o || {}), {});
        let s = await post('mv_get'); assert.strictEqual(s.cfg.on, false, 'aus per Standard'); assert.deepStrictEqual(s.params.map(p => p.name).sort(), ['Music/Bool', 'Music/Float', 'Music/Int'], 'Eingebautes und 18+ nicht angeboten');
        await assert.rejects(post('mv_set', { on: '1' }), /Zuordnung/, 'ohne Zuordnung kein Start');
        await assert.rejects(post('mv_arm'), /ausgeschaltet/);
        for (const bad of [[{ band: 'x', param: 'A' }], [{ band: 'bass', param: 'a;b' }], [{ band: 'bass', param: 'a'.repeat(65) }], [{ band: 'bass', param: 'A' }, { band: 'mid', param: 'A' }], 'kein json'])
            await assert.rejects(post('mv_set', { maps: typeof bad === 'string' ? bad : JSON.stringify(bad) }), /Zuordnung|Band|Parameter|einmal/);
        await assert.rejects(post('mv_set', { maps: JSON.stringify([{ band: 'bass', param: 'NX/Lust' }]) }), /18\+/, '18+-Parameter ohne Freischaltung gesperrt');
        s = await post('mv_set', { sens: 999, smooth: 999, rate: 999, source: 'mic', maps: JSON.stringify([{ band: 'bass', param: 'Music/Float' }, { band: 'beat', param: 'Music/Bool' }, { band: 'level', param: 'Music/Int' }]) });
        assert.deepStrictEqual([s.cfg.sens, s.cfg.smooth, s.cfg.rate, s.cfg.source, s.cfg.maps.length], [300, 95, 20, 'mic', 3]);
        s = await post('mv_set', { on: '1', source: 'system' }); assert.strictEqual(s.cfg.on, true);
        await post('mv_arm'); assert.deepStrictEqual(cmds.pop(), ['arm', { purpose: 'audio', audio: 'loopback' }]);
        // Senden: typrichtig, Senderate hart begrenzt (≤ 20 Hz, auch bei Rate 20), unveränderte Werte nicht doppelt
        let r = mv.push({ bass: 0.5, mid: 0.9, treble: 0.1, level: 0.5, beat: 1 }); assert.strictEqual(r.sent, 3);
        assert.deepStrictEqual(sent.map(x => x.slice(0, 1).concat(typeof x[1], x[2])), [['Music/Float', 'number', 'float'], ['Music/Bool', 'boolean', 'bool'], ['Music/Int', 'number', 'int']]);
        assert.strictEqual(sent[0][1], 0.5); assert.strictEqual(sent[1][1], true); assert.strictEqual(sent[2][1], 128);
        assert.strictEqual(mv.push({ bass: 0.9, level: 1, beat: 0 }).limited, true, 'zu früh → verworfen'); clock += 20; assert.strictEqual(mv.push({ bass: 0.9, level: 1, beat: 0 }).limited, true, 'unter 50 ms');
        await post('mv_set', { rate: 15 }); mv.win = []; let n = 0; for (let i = 0; i < 100; i++) { clock += 10; const q = mv.push({ bass: (i % 7) / 7, level: (i % 5) / 5, beat: i % 2 }); if (!q.limited) n++; } assert.ok(n <= 16, 'bei Rate 15 höchstens 16 Sendungen in einer Sekunde: ' + n);
        await post('mv_set', { rate: 20 }); mv.win = []; n = 0; for (let i = 0; i < 100; i++) { clock += 10; const q = mv.push({ bass: (i % 7) / 7, level: (i % 5) / 5, beat: i % 2 }); if (!q.limited) n++; } assert.ok(n <= 21, 'nie über 20 Hz: ' + n);
        const before = sent.length; clock += 100; mv.lastSent = {}; mv.push({ bass: 0.3, level: 0.3, beat: 0 }); clock += 100; const mid = sent.length; mv.push({ bass: 0.3, level: 0.3, beat: 0 }); assert.strictEqual(sent.length, mid, 'gleiche Werte werden nicht erneut gesendet');
        assert.ok(mv.push({ bass: 7, level: -3 }).ok, 'Werte werden auf 0–1 begrenzt'); assert.ok(mv.values.bass <= 1 && mv.values.level >= 0);
        // 18+: früher gespeicherte Zuordnung wird ohne Freischaltung nie gesendet
        const c = mv.cfg(); c.maps.push({ band: 'bass', param: 'NX/Lust' }); mv.save(c); sent.length = 0; clock += 100; mv.lastSent = {}; mv.push({ bass: 0.8, level: 0.8, beat: 1 });
        assert.ok(!sent.some(x => x[0] === 'NX/Lust'), '18+-Parameter ohne Freischaltung nie angesprochen'); assert.ok(sent.length >= 1);
        // Nutzer beendet → alles zurück auf 0
        sent.length = 0; cmds.length = 0; await post('mv_set', { on: '0' }); assert.ok(cmds.some(x => x[1] === 'stop')); assert.ok(sent.some(x => x[0] === 'Music/Float' && x[1] === 0), 'Parameter zurückgesetzt'); assert.ok(!sent.some(x => x[0] === 'NX/Lust'));
        assert.strictEqual(mv.push({ bass: 1 }).ok, false, 'aus → nichts wird gesendet');
        // Panik: sofort aus, keine weitere OSC-Nachricht, Fenster wird angehalten, Start bis Entwarnung gesperrt
        await post('mv_set', { on: '1' }); clock += 100; sent.length = 0; cmds.length = 0;
        await app.nsfw.panic(); assert.strictEqual(mv.cfg().on, false); assert.ok(cmds.some(x => x[1] === 'stop')); assert.strictEqual(sent.length, 0, 'bei Panik wird nichts mehr gesendet');
        clock += 100; assert.strictEqual(mv.push({ bass: 1, level: 1, beat: 1 }).blocked, true); assert.strictEqual(sent.length, 0);
        await assert.rejects(post('mv_set', { on: '1' }), /Gesperrt/); await assert.rejects(post('mv_arm'), /Gesperrt|ausgeschaltet/);
        await app.nsfw.allClear(); await post('mv_set', { on: '1' });
        // Privat-Modus beendet ebenfalls
        cmds.length = 0; app.nsfwsafe.setPrivate(true); assert.strictEqual(mv.cfg().on, false); assert.ok(cmds.some(x => x[1] === 'stop')); app.nsfwsafe.setPrivate(false);
        // 18+ freigeschaltet → Zuordnung erlaubt
        app.nsfwVisible = () => true; s = await post('mv_set', { maps: JSON.stringify([{ band: 'bass', param: 'NX/Lust' }]) }); assert.strictEqual(s.cfg.maps[0].param, 'NX/Lust');
        assert.ok((await post('mv_get')).params.some(p => p.name === 'NX/Lust'), 'mit Freischaltung angeboten');
        assert.ok(require('../backend/musicviz').MAX_HZ <= 20);
        app.tools.stop();
    });

    test('9.3: Mobil ohne Clips/Visualisierung, Aktionen melden das freundlich', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, mobile: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-capm-')) } });
        app.game.osc.stopListen(); assert.strictEqual(app.clips, null); assert.strictEqual(app.musicviz, null);
        await assert.rejects(app.post({ act: 'clip_get' }, {}), /Windows-App/); await assert.rejects(app.post({ act: 'mv_get' }, {}), /Windows-App/);
        assert.doesNotThrow(() => app.captureBlock(true)); app.tools.stop();
    });
};
