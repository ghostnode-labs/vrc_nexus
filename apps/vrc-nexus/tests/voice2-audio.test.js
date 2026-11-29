'use strict';
/* Voice 2.0 Etappe 3 – Tests für renderer/js/nexus-voice2-audio.js (nur Logik und Attrappen, kein Gerät, kein WebCodecs).
 * Eingebunden von tests/backend.test.js: require('./voice2-audio.test')(test) */
const assert = require('assert');
const A = require('../renderer/js/nexus-voice2-audio');

/** Attrappen für WebCodecs/WebAudio */
function fakes({ encOk = true, decOk = true, micFail = false } = {}) {
    const f = { sent: [], encoded: [], encs: [], decs: [], tracks: [], ctxs: [], timers: new Map(), t: 1000, played: [] };
    class AudioEncoder {
        constructor(i) { this.i = i; this.state = 'unconfigured'; f.encs.push(this); }
        static async isConfigSupported(c) { return { supported: encOk, config: c }; }
        configure() { this.state = 'configured'; } encode(d) { f.encoded.push(d); this.last = d; } async flush() { } reset() { this.state = 'unconfigured'; f.encResets = (f.encResets || 0) + 1; } close() { this.state = 'closed'; }
        out(bytes) { this.i.output({ byteLength: bytes.length, copyTo: b => b.set(bytes) }); }
    }
    class AudioDecoder {
        constructor(i) { this.i = i; f.decs.push(this); this.chunks = []; }
        static async isConfigSupported() { return { supported: decOk }; }
        configure() { } decode(c) { this.chunks.push(c); } close() { this.closed = true; }
    }
    class AudioData { constructor(o) { Object.assign(this, o); } }
    class EncodedAudioChunk { constructor(o) { Object.assign(this, o); } }
    const node = () => ({ connect() { }, disconnect() { }, gain: { value: 1 } });
    class AudioContext {
        constructor() { this.currentTime = 0; this.destination = {}; f.ctxs.push(this); this.audioWorklet = { addModule: async () => { } }; }
        createGain() { return node(); } createMediaStreamSource() { return node(); } close() { this.closed = true; }
        createBuffer(c, n) { return { n, copyToChannel() { } }; } createBufferSource() { const s = node(); s.start = t => f.played.push(t); return s; }
    }
    const mediaDevices = { getUserMedia: async () => { if (micFail) { const e = new Error('x'); e.name = 'NotAllowedError'; throw e; } const tr = { stop() { this.stopped = true; } }; f.tracks.push(tr); return { getTracks: () => [tr] }; } };
    const deps = { send: p => f.sent.push(p), mediaDevices, AudioEncoder, AudioDecoder, AudioData, EncodedAudioChunk, AudioContext, AudioWorkletNode: class { constructor() { this.port = {}; } connect() { } disconnect() { } }, now: () => f.t, setInterval: fn => { f.timers.set(1, fn); return 1; }, clearInterval: () => f.timers.delete(1) };
    return { f, deps };
}
const loud = n => new Float32Array(n).fill(0.3), quiet = n => new Float32Array(n).fill(0.001);

module.exports = test => {
    test('Voice 2.0 Audio: Lautstärke 0–200 % wird begrenzt, Rahmenlänge normiert', () => {
        assert.strictEqual(A.clampVolume(-5), 0); assert.strictEqual(A.clampVolume(250), 200); assert.strictEqual(A.clampVolume(99.6), 100);
        assert.strictEqual(A.clampVolume('abc'), 100); assert.strictEqual(A.clampVolume(NaN), 100); assert.strictEqual(A.clampVolume(undefined), 100);
        assert.strictEqual(A.volumeGain(150, false), 1.5); assert.strictEqual(A.volumeGain(150, true), 0); assert.strictEqual(A.volumeGain(500), 2);
        assert.strictEqual(A.normFrameMs(40), 40); assert.strictEqual(A.normFrameMs(25), 20); assert.strictEqual(A.normFrameMs('60'), 60); assert.strictEqual(A.normFrameMs(null), 20);
    });

    test('Voice 2.0 Audio: Sprachaktivierung – Schwelle, Haltezeit, Hysterese', () => {
        const v = new A.Vad({ threshold: 0.1, holdMs: 300, hysteresis: 0.5 });
        assert.strictEqual(v.process(0.05, 0), false);
        assert.strictEqual(v.process(0.1, 10), true);             // genau Schwelle öffnet
        assert.strictEqual(v.process(0.07, 100), true);           // zwischen 0,05 und 0,1: bleibt offen und verlängert
        assert.strictEqual(v.process(0.01, 350), true);           // 250 ms seit 100 → noch Haltezeit
        assert.strictEqual(v.process(0.01, 399), true);
        assert.strictEqual(v.process(0.01, 400), false);          // ≥ 300 ms leise → zu
        assert.strictEqual(v.process(0.01, 500), false);
        v.configure({ threshold: 5, holdMs: -3 }); assert.strictEqual(v.threshold, 1); assert.strictEqual(v.holdMs, 0);
        v.configure({ threshold: NaN }); assert.strictEqual(v.threshold, 1);
    });

    test('Voice 2.0 Audio: Push-to-talk-Zustandsautomat und Sendeentscheidung (Stumm gewinnt)', () => {
        const g = new A.PttGate({ releaseMs: 200 });
        assert.strictEqual(g.isOpen(0), false);
        g.press(); assert.strictEqual(g.isOpen(1000), true);
        g.release(1000); assert.strictEqual(g.isOpen(1100), true); assert.strictEqual(g.isOpen(1200), false);
        g.release(5000); assert.strictEqual(g.isOpen(5001), false);   // Loslassen ohne Drücken: kein Nachlauf
        const S = A.shouldSend;
        assert.strictEqual(S({ mode: 'ptt', pttOpen: true }), true); assert.strictEqual(S({ mode: 'ptt', vadActive: true }), false);
        assert.strictEqual(S({ mode: 'vad', vadActive: true }), true); assert.strictEqual(S({ mode: 'vad', pttOpen: true }), false);
        assert.strictEqual(S({ mode: 'open' }), true); assert.strictEqual(S({ mode: 'kaputt', vadActive: true }), false);
        for (const mode of ['ptt', 'vad', 'open']) assert.strictEqual(S({ muted: true, mode, pttOpen: true, vadActive: true }), false);
    });

    test('Voice 2.0 Audio: Rahmen-Zusammenbau (128er-Blöcke → feste Rahmen)', () => {
        const a = new A.FrameAssembler(960), got = [];
        for (let i = 0; i < 20; i++) a.push(new Float32Array(128).fill(i), f => got.push(f));
        assert.strictEqual(got.length, 2); assert.strictEqual(got[0].length, 960);
        assert.strictEqual(got[0][0], 0); assert.strictEqual(got[0][959], 7);   // Block 7 deckt 896..1023
        assert.strictEqual(a.fill, 20 * 128 - 1920);
        a.reset(); assert.strictEqual(a.fill, 0);
    });

    test('Voice 2.0 Audio: Jitterpuffer – Reihenfolge, zu späte/doppelte, Wartezeit, Terminator, Länge', () => {
        const j = new A.JitterBuffer({ depth: 2, maxDelayMs: 100, maxFrames: 5 });
        assert.ok(j.push(4, 'd', 0)); assert.ok(j.push(2, 'b', 1)); assert.ok(j.push(6, 'f', 2));
        assert.deepStrictEqual(j.drain(3).map(x => x.seq), [2]);          // 3 > depth 2 → ältester (kleinster) raus
        assert.strictEqual(j.push(2, 'b', 4), false);                     // zu spät/doppelt (bereits abgespielt)
        assert.strictEqual(j.push(1, 'a', 4), false);                     // älter als zuletzt gespielt
        assert.strictEqual(j.push(4, 'd', 4), false);                     // doppelt im Puffer
        assert.strictEqual(j.dropped, 3);
        assert.deepStrictEqual(j.drain(50).map(x => x.seq), []);          // noch nicht lange genug gewartet
        assert.deepStrictEqual(j.drain(101).map(x => x.seq), [4]);        // 4 wartet ≥ 100 ms
        assert.deepStrictEqual(j.drain(110).map(x => x.seq), [6]);
        assert.ok(j.push(8, 'x', 200)); assert.ok(j.push(9, 'y', 200)); assert.ok(j.push(10, '', 200, true)); assert.ok(j.push(11, 'z', 200));
        assert.deepStrictEqual(j.drain(201).map(x => x.seq), [8, 9, 10]);   // > depth, dann bis zum Terminator
        const j2 = new A.JitterBuffer({ depth: 5, maxDelayMs: 1000 });
        j2.push(1, 'a', 0); j2.push(2, '', 0, true); j2.push(3, 'c', 0);
        assert.deepStrictEqual(j2.drain(1).map(x => x.seq), [1, 2]);      // Terminator gibt alles bis dahin frei
        const j3 = new A.JitterBuffer({ depth: 2, maxFrames: 3 });
        for (let i = 1; i <= 6; i++) j3.push(i, 'x', 0);
        assert.strictEqual(j3.size, 3); assert.strictEqual(j3.dropped, 3);
    });

    test('Voice 2.0 Audio: Sprech-Anzeige läuft ab', () => {
        const t = new A.TalkTracker(300);
        assert.strictEqual(t.touch(7, 0), true); assert.strictEqual(t.touch(7, 100), false);
        assert.deepStrictEqual(t.expire(350), []); assert.deepStrictEqual(t.expire(401), [7]); assert.strictEqual(t.has(7), false);
        t.touch(8, 0); assert.strictEqual(t.end(8), true); assert.strictEqual(t.end(8), false);
    });

    test('Voice 2.0 Audio: ohne WebCodecs/Opus klare deutsche Fehlermeldung statt Ausnahme', async () => {
        const none = new A.Voice2Audio({}, { AudioContext: function () { }, mediaDevices: {} });
        let r = await none.support(); assert.strictEqual(r.ok, false); assert.ok(/Opus/.test(r.reason) && /nicht/.test(r.reason));
        const errs = []; none.on('error', e => errs.push(e));
        assert.strictEqual(await none.start(), false); assert.strictEqual(none.state, 'unsupported'); assert.strictEqual(errs[0].code, 'unsupported');
        const { deps } = fakes({ encOk: false });
        const v = new A.Voice2Audio({}, deps);
        r = await v.support(); assert.deepStrictEqual([r.ok, r.encoder, r.decoder], [false, false, true]); assert.strictEqual(r.reason, A.MESSAGES.unsupportedEnc);
        assert.strictEqual(await v.start(), true);   // Zuhören geht trotzdem; Mikrofon wird nicht geöffnet
        assert.strictEqual(v.state, 'running'); assert.strictEqual(v.error, A.MESSAGES.unsupportedEnc); v.stop();
        const bad = fakes({ micFail: true }); const b = new A.Voice2Audio({}, bad.deps);
        assert.strictEqual(await b.start(), false); assert.strictEqual(b.state, 'error'); assert.strictEqual(b.error, A.MESSAGES.mic);
        assert.ok(bad.f.ctxs[0].closed);
    });

    test('Voice 2.0 Audio: Senden nur bei offenem Gate, Mikro-Aus bei stop(), muteNow() gewinnt sofort', async () => {
        const { f, deps } = fakes();
        const v = new A.Voice2Audio({ mode: 'ptt', frameMs: 20 }, deps);
        const talk = []; v.on('talking', e => talk.push(e));
        assert.strictEqual(await v.start(), true); assert.strictEqual(f.tracks.length, 1); const enc = f.encs[0];
        v.feedMic(loud(960)); assert.strictEqual(f.encoded.length, 0);   // PTT zu → nichts kodiert
        v.setPtt(true); v.feedMic(loud(960)); assert.strictEqual(f.encoded.length, 1);
        assert.strictEqual(f.encoded[0].numberOfFrames, 960); assert.strictEqual(f.encoded[0].sampleRate, 48000);
        enc.out(Uint8Array.from([1, 2, 3])); enc.out(Uint8Array.from([4]));
        assert.deepStrictEqual(f.sent.map(p => [p.frame, p.terminator, p.opus.length]), [[0, false, 3], [2, false, 1]]);   // 20 ms = 2 Einheiten à 10 ms
        assert.deepStrictEqual(talk, [{ self: true, session: null, talking: true }]);
        const before = f.sent.length;
        v.muteNow();                                                      // synchron
        assert.strictEqual(v.muted, true);
        assert.strictEqual(f.sent.length, before + 1); assert.strictEqual(f.sent[before].terminator, true); assert.strictEqual(f.sent[before].opus.length, 0);
        enc.out(Uint8Array.from([9, 9]));                                 // nachlaufender Rahmen wird verworfen
        v.setPtt(true); v.feedMic(loud(960)); v.setMode('open'); v.feedMic(loud(960)); v.setMode('vad'); v.feedMic(loud(960));
        assert.strictEqual(f.encoded.length, 1); assert.strictEqual(f.sent.length, before + 1);
        assert.deepStrictEqual(talk.pop(), { self: true, session: null, talking: false });
        v.setMuted(false); v.setMode('open'); v.feedMic(loud(960)); assert.strictEqual(f.encoded.length, 2);
        v.stop(); assert.ok(f.tracks[0].stopped); assert.strictEqual(enc.state, 'closed'); assert.ok(f.ctxs[0].closed); assert.strictEqual(v.state, 'idle');
    });

    test('Voice 2.0 Audio: Sprachaktivierung im Modul, Rahmenlänge 40/60 ms, Bitrate/Optionen', async () => {
        const { f, deps } = fakes();
        const v = new A.Voice2Audio({ mode: 'vad', vadThreshold: 0.1, vadHoldMs: 200, frameMs: 60, bitrate: 1e9, noiseSuppression: false }, deps);
        assert.strictEqual(v.bitrate, 128000); assert.strictEqual(v.constraints.noiseSuppression, false); assert.strictEqual(v.constraints.echoCancellation, true);
        assert.strictEqual(v._encConfig().opus.frameDuration, 60000); assert.strictEqual(v._encConfig().codec, 'opus');
        await v.start();
        v.feedMic(quiet(2880)); assert.strictEqual(f.encoded.length, 0);
        v.feedMic(loud(2880)); assert.strictEqual(f.encoded.length, 1);
        f.t += 100; v.feedMic(quiet(2880)); assert.strictEqual(v.vad.active, true);   // Haltezeit
        f.t += 300; v.feedMic(quiet(2880)); assert.strictEqual(v.vad.active, false); assert.ok(f.sent.some(p => p.terminator));
        v.stop();
    });

    test('Voice 2.0 Audio: Taste halten = Push-to-talk (Eingabefelder ignoriert), Deafen, Lautstärke und Stummschaltung je Person', async () => {
        const { f, deps } = fakes();
        const lst = {}; const kt = { addEventListener: (n, h) => { lst[n] = h; }, removeEventListener: (n) => { delete lst[n]; } };
        const v = new A.Voice2Audio({ mode: 'ptt', pttKey: 'KeyB' }, Object.assign({ keyTarget: kt }, deps));
        lst.keydown({ code: 'KeyX' }); assert.strictEqual(v.ptt.down, false);
        lst.keydown({ code: 'KeyB', target: { tagName: 'INPUT' } }); assert.strictEqual(v.ptt.down, false);
        lst.keydown({ code: 'KeyB', target: { tagName: 'DIV' } }); assert.strictEqual(v.ptt.down, true);
        lst.keyup({ code: 'KeyB' }); assert.strictEqual(v.ptt.down, false);
        lst.keydown({ code: 'KeyB' }); lst.blur(); assert.strictEqual(v.ptt.down, false);   // Fokusverlust gibt frei
        await v.start({ mic: false }); assert.strictEqual(f.tracks.length, 0);                // ohne Mikro kein getUserMedia
        // Empfang
        const talk = []; v.on('talking', e => talk.push([e.session, e.talking]));
        v.receive({ session: 5, frame: 0, opus: Uint8Array.from([1]) });
        v.receive({ session: 5, frame: 4, opus: Uint8Array.from([3]) }); v.receive({ session: 5, frame: 2, opus: Uint8Array.from([2]) });
        v.receive({ session: 5, frame: 6, opus: Uint8Array.from([4]) });
        assert.deepStrictEqual(talk, [[5, true]]);
        const dec = f.decs[0]; assert.ok(dec, 'Decoder je Person'); assert.strictEqual(f.decs.length, 1);
        f.t += 400; f.timers.get(1)();   // Takt: restliche Rahmen freigeben, Sprecher läuft ab
        assert.deepStrictEqual(dec.chunks.map(c => c.data[0]), [1, 2, 3, 4]);   // in Reihenfolge
        assert.deepStrictEqual(talk, [[5, true], [5, false]]);
        // Wiedergabe: Decoder-Ausgabe → geplanter Puffer
        dec.i.output({ numberOfFrames: 960, copyTo() { }, close() { } }); assert.strictEqual(f.played.length, 1);
        dec.i.output({ numberOfFrames: 960, copyTo() { }, close() { } }); assert.ok(Math.abs(f.played[1] - f.played[0] - 0.02) < 1e-9);   // lückenlos hintereinander
        // Lautstärke
        assert.strictEqual(v.setSpeakerVolume(5, 999), 200); assert.strictEqual(v.setSpeakerVolume(5, -1), 0); assert.strictEqual(v.getSpeaker(5).volume, 0);
        v.setSpeakerVolume(5, 150); v.setSpeakerMuted(5, true);
        const n0 = dec.chunks.length; v.receive({ session: 5, frame: 100, opus: Uint8Array.from([7]) }); f.t += 500; f.timers.get(1)();
        assert.strictEqual(dec.chunks.length, n0); assert.strictEqual(v.getSpeaker(5).muted, true);   // lokal stumm: nicht dekodiert
        // Deafen: gar nicht dekodieren
        v.setSpeakerMuted(5, false); v.setDeafened(true);
        v.receive({ session: 6, frame: 0, opus: Uint8Array.from([1]) }); f.t += 500; f.timers.get(1)();
        assert.strictEqual(v.speakers.has(6), false);
        v.setDeafened(false); v.stop(); assert.strictEqual(dec.closed, true); assert.strictEqual(v.speakers.size, 0);
        v.dispose(); assert.strictEqual(lst.keydown, undefined);
    });
};
