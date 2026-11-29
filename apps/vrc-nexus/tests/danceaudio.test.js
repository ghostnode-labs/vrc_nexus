'use strict';
/* 9.5.1 Tanz-Studio – Musik-Modul (renderer/js/nexus-dance-audio.js) mit Attrappen für AudioContext/Mikrofon/Geräte + Einstellungen dance.audio.*. Nur Mocks. */
const assert = require('assert');
const { openDatabase } = require('../backend/db');
const A = require('../renderer/js/nexus-dance-audio');

function fakes({ micFail = false, sinkOnCtx = true } = {}) {
    const f = { nodes: [], ctxs: [], sources: [], tracks: [], audios: [], saved: [], errors: [], sinks: [] };
    const param = v => ({ value: v, cancelScheduledValues() { }, setTargetAtTime(x) { this.value = x; } });
    class Node {
        constructor(kind) { this.kind = kind; this.out = new Set(); this.disconnected = false; f.nodes.push(this); }
        connect(n) { this.out.add(n); return n; } disconnect() { this.out.clear(); this.disconnected = true; }
    }
    class AudioContext {
        constructor() { this.currentTime = 0; this.state = 'running'; this.destination = new Node('destination'); f.ctxs.push(this); if (sinkOnCtx) this.setSinkId = async id => { f.sinks.push(['ctx', id]); }; }
        async decodeAudioData(ab) { if (ab.byteLength < 4) throw new Error('bad'); return { duration: 10, numberOfChannels: 2, sampleRate: 44100 }; }
        createGain() { const n = new Node('gain'); n.gain = param(1); return n; }
        createDelay() { const n = new Node('delay'); n.delayTime = param(0); return n; }
        createMediaStreamDestination() { const n = new Node('streamdest'); n.stream = { id: 's' + f.nodes.length }; return n; }
        createMediaStreamSource(stream) { const n = new Node('micsrc'); n.stream = stream; return n; }
        createBufferSource() { const n = new Node('src'); n.playbackRate = param(1); n.start = (w, off) => { n.startedAt = off; }; n.stop = () => { n.stopped = true; }; f.sources.push(n); return n; }
    }
    const mediaDevices = {
        getUserMedia: async o => { if (micFail) throw new Error('x'); const tr = { stop() { this.stopped = true; } }; f.tracks.push(tr); f.lastMicOpts = o; return { getTracks: () => [tr] }; },
        enumerateDevices: async () => [{ kind: 'audiooutput', deviceId: 'cable', label: 'CABLE Input' }, { kind: 'audiooutput', deviceId: 'default', label: 'Standard' }, { kind: 'audioinput', deviceId: 'mic1', label: 'USB-Mikrofon' }]
    };
    const deps = {
        AudioContext, mediaDevices, settings: () => f.settings || {}, save: o => { f.saved.push(o); }, setTimeout: fn => { f.saveFn = fn; return 1; }, clearTimeout: () => { },
        createAudio: () => { const a = { pause() { this.paused = true; }, play: async () => { }, setSinkId: async id => { f.sinks.push(['el', id]); } }; f.audios.push(a); return a; },
        setInterval: fn => { f.tick = fn; return 7; }, clearInterval: () => { f.tick = null; }
    };
    return { f, deps };
}
const buf = () => new ArrayBuffer(64);
const find = (f, kind) => f.nodes.filter(n => n.kind === kind);

module.exports = function (test) {
    test('Tanz-Musik: Versatz rechnet −500…+500 ms auf den richtigen Ausgang um', () => {
        assert.deepStrictEqual(A.splitOffset(0), { out: 0, mon: 0, ms: 0 });
        assert.deepStrictEqual(A.splitOffset(120), { out: 0.12, mon: 0, ms: 120 });
        assert.deepStrictEqual(A.splitOffset(-250), { out: 0, mon: 0.25, ms: -250 });
        assert.strictEqual(A.splitOffset(9999).ms, 500); assert.strictEqual(A.splitOffset(-9999).ms, -500); assert.strictEqual(A.splitOffset('x').ms, 0);
    });

    test('Tanz-Musik: Graph – ein Quellknoten, zwei Ausgänge, Stimme nur auf Ausgang (b), Versatz und Lautstärken', async () => {
        const { f, deps } = fakes(); const a = A.create(deps);
        const info = await a.load(buf()); assert.strictEqual(info.duration, 10);
        a.setOutputDevice('cable', 'CABLE Input'); a.setOffsetMs(200); a.setMonitorVolume(40); a.setOutVolume(80);
        await a.play();
        const gains = find(f, 'gain'), [bus, monGain, outGain, micGain] = [gains[0], gains[1], gains[2], gains[3]];
        const [monDelay, outDelay] = find(f, 'delay'), [outDest] = find(f, 'streamdest');
        const ctxDest = f.ctxs[0].destination;
        assert.ok(f.sources[0].out.has(bus), 'Quelle → Bus');
        assert.ok(bus.out.has(monDelay) && bus.out.has(outDelay));
        assert.ok(monDelay.out.has(monGain) && monGain.out.has(ctxDest), 'Mithören → Kontext-Ausgang (Gerät per setSinkId)');
        assert.ok(outDelay.out.has(outGain) && outGain.out.has(outDest), 'Ausgang (b) → Stream');
        assert.ok(micGain.out.has(outDest) && !micGain.out.has(ctxDest) && !micGain.out.has(monGain), 'Stimme nur auf (b)');
        assert.strictEqual(outDelay.delayTime.value, 0.2); assert.strictEqual(monDelay.delayTime.value, 0);
        assert.strictEqual(monGain.gain.value, 0.4); assert.strictEqual(outGain.gain.value, 0.8); assert.strictEqual(micGain.gain.value, 0, 'Stimme aus');
        assert.strictEqual(f.audios[0].srcObject, outDest.stream, 'zweiter Ausgang über <audio>');
        assert.ok(f.sinks.some(s => s[0] === 'el' && s[1] === 'cable'), 'Gerät des zweiten Ausgangs gesetzt');
        a.setOffsetMs(-300);
        assert.strictEqual(outDelay.delayTime.value, 0); assert.strictEqual(monDelay.delayTime.value, 0.3, 'negativ: Mithören später');
        a.stop();
    });

    test('Tanz-Musik: Ersatzweg ohne AudioContext.setSinkId – Mithören über eigenes <audio>', async () => {
        const { f, deps } = fakes({ sinkOnCtx: false }); const a = A.create(deps);
        await a.load(buf()); await a.setMonitorDevice('cable', 'x'); await a.play();
        assert.strictEqual(f.audios.length, 2); assert.ok(find(f, 'streamdest').length === 2);
        assert.ok(!find(f, 'gain')[1].out.has(f.ctxs[0].destination), 'nicht direkt auf den Kontext-Ausgang');
        a.stop();
    });

    test('Tanz-Musik: Musik-Uhr – Zeit aus der AudioContext-Zeit, Tempo, Springen, Ende, 10-Hz-Takt', async () => {
        const { f, deps } = fakes(); const a = A.create(deps); const ticks = [];
        a.onTick(t => ticks.push(t));
        await a.load(buf()); await a.play();
        const ctx = f.ctxs[0];
        ctx.currentTime = 2; assert.ok(Math.abs(a.time - 2) < 1e-9);
        a.setRate(1.5); assert.strictEqual(f.sources[0].playbackRate.value, 1.5);
        ctx.currentTime = 4; assert.ok(Math.abs(a.time - 5) < 1e-9, 'ab Tempowechsel zählt 1,5×');
        a.setRate(9); assert.strictEqual(a.rate, 1.5, 'Tempo begrenzt'); a.setRate(0.1); assert.strictEqual(a.rate, 0.5);
        a.seek(3); assert.ok(Math.abs(a.time - 3) < 1e-9); assert.strictEqual(f.sources.length, 2, 'neue Quelle ab 3 s'); assert.strictEqual(f.sources[1].startedAt, 3); assert.ok(f.sources[0].stopped);
        a.pause(); const p = a.time; ctx.currentTime = 9; assert.strictEqual(a.time, p, 'Pause hält die Zeit');
        assert.strictEqual(f.tick, null, 'Takt aus bei Pause');
        await a.play(); assert.ok(typeof f.tick === 'function'); const n = ticks.length; f.tick(); assert.strictEqual(ticks.length, n + 1);
        const last = ticks[ticks.length - 1]; assert.ok(last.playing && last.duration === 10 && last.rate === 0.5 && typeof last.t === 'number');
        ctx.currentTime = 100; f.tick(); assert.ok(ticks[ticks.length - 1].ended && !a.playing, 'Ende erkannt');
        a.stop();
    });

    test('Tanz-Musik: stop() schaltet sofort stumm, trennt den Graphen und gibt das Mikrofon frei', async () => {
        const { f, deps } = fakes(); const a = A.create(deps);
        await a.load(buf()); a.setVoiceMix(true, 60); await a.play();
        assert.ok(a.micActive && f.tracks.length === 1); assert.strictEqual(find(f, 'gain')[3].gain.value, 0.6);
        assert.strictEqual(f.lastMicOpts.audio.echoCancellation, true);
        a.stop();
        assert.ok(f.tracks[0].stopped, 'Mikrofon freigegeben'); assert.ok(!a.micActive && !a.playing && a.time === 0);
        assert.ok(find(f, 'gain').every(n => n.gain.value === 0 || n.kind === 'gain' && n === find(f, 'gain')[0]), 'Ausgangs-Gains 0');
        assert.ok(find(f, 'gain').slice(1).every(n => n.gain.value === 0)); assert.ok(find(f, 'src').every(n => n.stopped));
        assert.ok(find(f, 'delay').concat(find(f, 'streamdest')).every(n => n.disconnected));
        assert.ok(f.audios.every(x => x.paused && x.srcObject === null));
        await a.play(); assert.strictEqual(f.tracks.length, 2, 'nach Stop neu startbar'); a.stop(); assert.ok(f.tracks[1].stopped);
    });

    test('Tanz-Musik: stop() während das Mikrofon noch öffnet – Mikrofon wird sofort wieder freigegeben', async () => {
        const { f, deps } = fakes(); let release;
        deps.mediaDevices.getUserMedia = () => new Promise(r => { release = () => { const tr = { stop() { this.stopped = true; } }; f.tracks.push(tr); r({ getTracks: () => [tr] }); }; });
        const a = A.create(deps); await a.load(buf()); a.setVoiceMix(true);
        const p = a.play(); await new Promise(r => setImmediate(r)); a.stop(); release(); await p;
        assert.ok(f.tracks[0].stopped && !a.micActive);
    });

    test('Tanz-Musik: Mikrofon ohne Freigabe → Hinweis, Musik läuft weiter; pause gibt das Mikrofon frei', async () => {
        const bad = fakes({ micFail: true }), a = A.create(bad.deps), errs = []; a.onError(e => errs.push(e));
        await a.load(buf()); a.setVoiceMix(true); await a.play();
        assert.ok(errs.length === 1 && /Mikrofon/.test(errs[0])); assert.ok(a.playing); a.stop();
        const ok = fakes(), b = A.create(ok.deps); await b.load(buf()); b.setVoiceMix(true); await b.play(); b.pause(); assert.ok(ok.f.tracks[0].stopped); b.stop();
    });

    test('Tanz-Musik: Geräteliste mit Namen, Fehler beim Laden, Einstellungen laden und speichern', async () => {
        const { f, deps } = fakes();
        f.settings = { 'dance.audio.mon_volume': 25, 'dance.audio.offset_ms': -80, 'dance.audio.voice_on': true, 'dance.audio.out_id': 'cable', 'dance.audio.out_label': 'CABLE Input', 'dance.audio.echo': 'off' };
        const a = A.create(deps);
        const d = await a.devices(false);
        assert.deepStrictEqual(d.outputs, [{ id: 'cable', label: 'CABLE Input' }]); assert.deepStrictEqual(d.inputs, [{ id: 'mic1', label: 'USB-Mikrofon' }]);
        assert.ok(/VB-CABLE/.test(d.hints.cable) && /Sprache/.test(d.hints.speech) && /Rechte/.test(d.hints.rights));
        const s = a.settings(); assert.strictEqual(s.monVol, 25); assert.strictEqual(s.offsetMs, -80); assert.strictEqual(s.voiceOn, true); assert.strictEqual(s.outId, 'cable'); assert.strictEqual(s.echo, false);
        await assert.rejects(() => a.load(new ArrayBuffer(1)), /nicht gelesen/); await assert.rejects(() => a.load(null), /Keine Musik/); await assert.rejects(() => a.play(), /Zuerst/);
        a.setMonitorVolume(150); a.setOffsetMs(30); f.saveFn();
        assert.deepStrictEqual(f.saved[0], { 'dance.audio.mon_volume': 100, 'dance.audio.offset_ms': 30 });
    });

    test('Tanz-Einstellungen dance.audio.*: Standard, Grenzen, Speichern/Laden, Sicherung ohne Geräte-IDs, in der Oberfläche', async () => {
        const { Settings } = require('../backend/settings');
        const { ClientTools } = require('../backend/clienttools');
        const db = await openDatabase(null), s = new Settings(db);
        assert.strictEqual(s.get('dance.audio.mon_volume'), 70); assert.strictEqual(s.get('dance.audio.out_volume'), 100); assert.strictEqual(s.get('dance.audio.offset_ms'), 0);
        assert.strictEqual(s.get('dance.audio.voice_on'), false); assert.strictEqual(s.get('dance.audio.echo'), 'on');
        s.save({ 'dance.audio.offset_ms': 9000, 'dance.audio.mon_volume': -4, 'dance.audio.out_volume': 'abc', 'dance.audio.noise': 'quatsch', 'dance.audio.voice_on': 'on', 'dance.audio.out_id': 'dev9', 'dance.audio.out_label': 'x'.repeat(900), 'dance.audio.echo': 'off' });
        assert.strictEqual(s.get('dance.audio.offset_ms'), 500); s.save({ 'dance.audio.offset_ms': -9000 }); assert.strictEqual(s.get('dance.audio.offset_ms'), -500);
        assert.strictEqual(s.get('dance.audio.mon_volume'), 0); assert.strictEqual(s.get('dance.audio.out_volume'), 100, 'Unsinn → Standard');
        assert.strictEqual(s.get('dance.audio.noise'), 'on'); assert.strictEqual(s.get('dance.audio.voice_on'), true); assert.ok(s.get('dance.audio.out_label').length <= 400);
        const s2 = new Settings(db); assert.strictEqual(s2.get('dance.audio.out_id'), 'dev9'); assert.strictEqual(s2.get('dance.audio.echo'), 'off');
        assert.strictEqual(s2.ui()['dance.audio.out_id'], 'dev9', 'Oberfläche bekommt die Werte');
        const sch = s2.schema().fields.filter(f => f.key.startsWith('dance.audio.'));
        assert.ok(sch.length >= 12 && sch.filter(f => /_(id|label)$/.test(f.key)).every(f => f.type === 'hidden'));
        const ct = new ClientTools({ settings: s2 }), ex = ct.exportSettings();
        assert.ok(!Object.keys(ex.settings).some(k => /^dance\.audio\.(mic|out|mon)_id$/.test(k)), 'keine Geräte-IDs in der Sicherung');
        assert.strictEqual(ex.settings['dance.audio.out_volume'], 100);
        const im = new ClientTools({ settings: new Settings(await openDatabase(null)) }).importSettings(JSON.stringify({ settings: { 'dance.audio.mon_id': 'fremd', 'dance.audio.mon_volume': 33 } }));
        assert.strictEqual(im.imported, 1); assert.strictEqual(im.skipped, 1);
    });
};
