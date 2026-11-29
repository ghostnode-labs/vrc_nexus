'use strict';
/* VRC Nexus – Voice 2.0 Etappe 3: Audio im Renderer (Aufnahme, Opus über WebCodecs, Jitterpuffer, Wiedergabe).
 *
 * Reines Modul ohne Netzwerk: Gesendet wird ausschließlich über die eingespritzte Funktion `send`, Empfang über `receive()`.
 * Etappe 4 verdrahtet das mit backend/mumble-udp.js (Ereignis 'audio' ↔ receive, send ↔ sendAudio).
 * Datenschutz: nichts wird aufgezeichnet oder gespeichert; das Mikrofon läuft nur zwischen start() und stop().
 * Läuft im Renderer (window.NexusVoice2Audio) und in Node (require) – die reine Logik ist dort testbar.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NexusVoice2Audio = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    const FRAME_MS = [10, 20, 40, 60];
    const SAMPLE_RATE = 48000;

    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    /** Lautstärke in Prozent (0–200), begrenzt; ungültig → 100. */
    function clampVolume(v) { v = Number(v); if (!Number.isFinite(v)) return 100; return Math.min(200, Math.max(0, Math.round(v))); }
    function volumeGain(v, muted) { return muted ? 0 : clampVolume(v) / 100; }
    function normFrameMs(v) { v = Number(v); return FRAME_MS.includes(v) ? v : 20; }
    function rmsOf(buf) { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return buf.length ? Math.sqrt(s / buf.length) : 0; }

    /** Sprachaktivierung: öffnet bei RMS ≥ Schwelle, schließt erst nach `holdMs` unter der Schließ-Schwelle (Hysterese). */
    class Vad {
        constructor(o = {}) { this.configure(o); this.active = false; this.lastLoud = -Infinity; }
        configure(o = {}) {
            this.threshold = Math.min(1, Math.max(0, num(o.threshold, this.threshold === undefined ? 0.02 : this.threshold)));
            this.holdMs = Math.min(5000, Math.max(0, num(o.holdMs, this.holdMs === undefined ? 300 : this.holdMs)));
            this.hysteresis = Math.min(1, Math.max(0.1, num(o.hysteresis, this.hysteresis === undefined ? 0.7 : this.hysteresis)));
        }
        process(rms, now) {
            if (rms >= this.threshold) { this.active = true; this.lastLoud = now; }
            else if (this.active) {
                if (rms >= this.threshold * this.hysteresis) this.lastLoud = now;   // zwischen den Schwellen: offen halten
                else if (now - this.lastLoud >= this.holdMs) this.active = false;
            }
            return this.active;
        }
        reset() { this.active = false; this.lastLoud = -Infinity; }
    }

    /** Push-to-talk: Taste gedrückt (oder extern, z. B. Uhr) + kurzer Nachlauf. */
    class PttGate {
        constructor(o = {}) { this.releaseMs = Math.max(0, num(o.releaseMs, 200)); this.down = false; this.upAt = -Infinity; }
        press() { this.down = true; }
        release(now) { if (this.down) { this.down = false; this.upAt = now; } }
        isOpen(now) { return this.down || now - this.upAt < this.releaseMs; }
        reset() { this.down = false; this.upAt = -Infinity; }
    }

    /** Entscheidung „darf gesendet werden“. Stummschaltung gewinnt immer; unbekannter Modus → fail-closed (wie PTT). */
    function shouldSend(s) {
        if (s.muted) return false;
        if (s.mode === 'open') return true;
        if (s.mode === 'vad') return !!s.vadActive;
        return !!s.pttOpen;
    }

    /** Teilt beliebig große Float32-Blöcke in Rahmen fester Länge. */
    class FrameAssembler {
        constructor(n) { this.n = n; this.buf = new Float32Array(n); this.fill = 0; }
        push(chunk, onFrame) {
            let o = 0;
            while (o < chunk.length) {
                const take = Math.min(this.n - this.fill, chunk.length - o);
                this.buf.set(chunk.subarray(o, o + take), this.fill);
                this.fill += take; o += take;
                if (this.fill === this.n) { const f = this.buf; this.buf = new Float32Array(this.n); this.fill = 0; onFrame(f); }
            }
        }
        reset() { this.fill = 0; }
    }

    /** Jitterpuffer je Sprecher: ordnet nach Rahmennummer, verwirft zu späte/doppelte, begrenzt die Länge. */
    class JitterBuffer {
        constructor(o = {}) {
            this.depth = Math.max(1, num(o.depth, 3)); this.maxDelayMs = num(o.maxDelayMs, 120);
            this.maxFrames = Math.max(this.depth + 1, num(o.maxFrames, 16)); this.items = []; this.last = null; this.dropped = 0;
        }
        get size() { return this.items.length; }
        push(seq, data, now, terminator) {
            if (this.last !== null && seq <= this.last) { this.dropped++; return false; }   // zu spät oder doppelt
            if (this.items.some(x => x.seq === seq)) { this.dropped++; return false; }
            let i = this.items.length; while (i > 0 && this.items[i - 1].seq > seq) i--;
            this.items.splice(i, 0, { seq, data, at: now, terminator: !!terminator });
            while (this.items.length > this.maxFrames) { this.items.shift(); this.dropped++; }
            return true;
        }
        /** Gibt freigegebene Rahmen in Reihenfolge zurück: Füllstand > depth, Terminator (alles bis dahin), oder ältester wartet ≥ maxDelayMs. */
        drain(now) {
            const out = [], take = () => { const x = this.items.shift(); this.last = x.seq; out.push(x); };
            while (this.items.length > this.depth) take();
            while (this.items.length && now - this.items[0].at >= this.maxDelayMs) take();
            const ti = this.items.findIndex(x => x.terminator);
            if (ti >= 0) for (let i = 0; i <= ti; i++) take();
            return out;
        }
        reset() { this.items = []; this.last = null; }
    }

    /** Sprech-Anzeige: Person gilt als sprechend, bis Terminator oder `timeoutMs` ohne Rahmen. */
    class TalkTracker {
        constructor(timeoutMs = 300) { this.timeoutMs = timeoutMs; this.m = new Map(); }
        /** true, wenn die Person gerade neu zu sprechen beginnt */
        touch(id, now) { const was = this.m.has(id); this.m.set(id, now); return !was; }
        end(id) { return this.m.delete(id); }
        expire(now) { const gone = []; for (const [id, t] of this.m) if (now - t >= this.timeoutMs) { this.m.delete(id); gone.push(id); } return gone; }
        has(id) { return this.m.has(id); }
    }

    const WORKLET_SRC = "class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('nexus-v2-capture',P);";

    const MESSAGES = {
        unsupportedEnc: 'Dieses Gerät kann Opus nicht aufnehmen (WebCodecs-AudioEncoder fehlt). Zuhören ist möglich, Sprechen nicht.',
        unsupportedDec: 'Dieses Gerät kann Opus nicht abspielen (WebCodecs-AudioDecoder fehlt).',
        unsupportedBoth: 'Opus-Sprache (WebCodecs) wird hier nicht unterstützt. Sprachräume sind nicht nutzbar.',
        mic: 'Das Mikrofon ist nicht verfügbar oder wurde nicht freigegeben.',
        start: 'Audio konnte nicht gestartet werden.',
    };

    class Voice2Audio {
        /** deps (alle optional, Standard = Browser-Globals): send, mediaDevices, AudioEncoder, AudioDecoder, AudioData, EncodedAudioChunk, AudioContext, now, setInterval, clearInterval, keyTarget */
        constructor(opts = {}, deps = {}) {
            const g = typeof self !== 'undefined' ? self : {};
            this.d = {
                send: deps.send || (() => { }), mediaDevices: deps.mediaDevices || (g.navigator && g.navigator.mediaDevices),
                AudioEncoder: deps.AudioEncoder || g.AudioEncoder, AudioDecoder: deps.AudioDecoder || g.AudioDecoder,
                AudioData: deps.AudioData || g.AudioData, EncodedAudioChunk: deps.EncodedAudioChunk || g.EncodedAudioChunk,
                AudioContext: deps.AudioContext || g.AudioContext, AudioWorkletNode: deps.AudioWorkletNode || g.AudioWorkletNode, now: deps.now || (() => Date.now()),
                setInterval: deps.setInterval || ((f, ms) => g.setInterval(f, ms)), clearInterval: deps.clearInterval || (h => g.clearInterval(h)),
                keyTarget: deps.keyTarget || null,
            };
            this.frameMs = normFrameMs(opts.frameMs);
            this.bitrate = Math.min(128000, Math.max(8000, num(opts.bitrate, 40000)));
            this.constraints = { echoCancellation: opts.echoCancellation !== false, noiseSuppression: opts.noiseSuppression !== false, autoGainControl: opts.autoGainControl !== false };
            this.micId = typeof opts.micId === 'string' ? opts.micId : '';      // Mikrofon / Ausgabegerät / Lautstärke aus Einstellungen → Audio ('' = Systemstandard)
            this.sinkId = typeof opts.sinkId === 'string' ? opts.sinkId : '';
            this.outVol = opts.outputVolume === undefined ? 1 : Math.max(0, Math.min(1, num(opts.outputVolume, 1)));
            this.mode = ['ptt', 'vad', 'open'].includes(opts.mode) ? opts.mode : 'ptt';
            this.pttKey = typeof opts.pttKey === 'string' && opts.pttKey ? opts.pttKey : 'KeyV';
            this.vad = new Vad({ threshold: opts.vadThreshold, holdMs: opts.vadHoldMs });
            this.ptt = new PttGate({ releaseMs: opts.pttReleaseMs });
            this.muted = !!opts.muted; this.deafened = false;
            this.jitterDepth = Math.max(1, Math.round(num(opts.jitterMs, 60) / 10 / (this.frameMs / 10)));
            this.jitterMax = Math.max(60, num(opts.jitterMaxMs, 120));
            this.state = 'idle'; this.error = '';
            this.ls = {}; this.talk = new TalkTracker(300); this.speakers = new Map();
            this.sending = false; this.seq = 0; this.selfTalking = false; this.level = 0;
            this._enc = null; this._ctx = null; this._stream = null; this._node = null; this._src = null; this._master = null; this._tick = null; this._asm = null; this._kt = null;
            this._keydown = e => this._onKey(e, true); this._keyup = e => this._onKey(e, false); this._blur = () => this.ptt.release(this.d.now());
            if (this.d.keyTarget) this._bindKeys(this.d.keyTarget);
        }
        on(ev, fn) { (this.ls[ev] = this.ls[ev] || []).push(fn); return () => { this.ls[ev] = (this.ls[ev] || []).filter(f => f !== fn); }; }
        _emit(ev, a) { for (const f of (this.ls[ev] || []).slice()) { try { f(a); } catch { } } }
        _setState(s, err) { this.state = s; this.error = err || ''; this._emit('state', { state: s, error: this.error }); }

        /** Prüft WebCodecs-Opus. Wirft nie. → { ok, encoder, decoder, reason (Deutsch) } */
        async support() {
            const d = this.d, r = { ok: false, encoder: false, decoder: false, reason: '' };
            try { if (d.AudioEncoder && d.AudioData) { const s = await d.AudioEncoder.isConfigSupported(this._encConfig()); r.encoder = !!(s && s.supported); } } catch { }
            try { if (d.AudioDecoder && d.EncodedAudioChunk) { const s = await d.AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 1 }); r.decoder = !!(s && s.supported); } } catch { }
            r.ok = r.encoder && r.decoder;
            if (!r.ok) r.reason = !r.encoder && !r.decoder ? MESSAGES.unsupportedBoth : !r.encoder ? MESSAGES.unsupportedEnc : MESSAGES.unsupportedDec;
            return r;
        }
        _encConfig() {
            return { codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate: this.bitrate,
                opus: { format: 'opus', frameDuration: this.frameMs * 1000, application: 'voip', signal: 'voice', usedtx: false, useinbandfec: true, packetlossperc: 5 } };
        }

        /** Startet Wiedergabe und (außer bei `mic:false`) das Mikrofon. Wirft nicht; Fehler → Zustand 'error'/'unsupported' + Ereignis 'error'. */
        async start(o = {}) {
            if (this.state === 'running') return true;
            this._setState('starting');
            const sup = await this.support();
            if (!sup.decoder) { this._setState('unsupported', sup.reason); this._emit('error', { code: 'unsupported', message: sup.reason }); return false; }
            const wantMic = o.mic !== false && sup.encoder;
            try {
                this._ctx = new this.d.AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
                this._master = this._ctx.createGain(); this._master.gain.value = this.deafened ? 0 : this.outVol; this._master.connect(this._ctx.destination);
                if (this.sinkId && typeof this._ctx.setSinkId === 'function') { try { await this._ctx.setSinkId(this.sinkId); } catch (e) { /* Gerät weg → Standard */ } }
                if (wantMic) await this._startMic();
                this._tick = this.d.setInterval(() => this._tickAll(), 10);
                const note = o.mic !== false && !sup.encoder ? MESSAGES.unsupportedEnc : '';
                this._setState('running', note);
                if (note) this._emit('error', { code: 'unsupported-encoder', message: note });
                return true;
            } catch (e) {
                const msg = /NotAllowed|NotFound|Permission|Security|Overconstrained|NotReadable/i.test(String(e && (e.name || e.message || e))) ? MESSAGES.mic : MESSAGES.start;
                this.stop(); this._setState('error', msg); this._emit('error', { code: 'start', message: msg });
                return false;
            }
        }
        async _startMic() {
            const d = this.d;
            const mc = Object.assign({ channelCount: 1, sampleRate: SAMPLE_RATE }, this.constraints);
            if (this.micId) { try { this._stream = await d.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: this.micId } }, mc), video: false }); } catch (e) { this._stream = null; } }   // Gerät weg → Standard-Mikrofon
            if (!this._stream) this._stream = await d.mediaDevices.getUserMedia({ audio: mc, video: false });
            this._enc = new d.AudioEncoder({ output: chunk => this._onEncoded(chunk), error: e => this._emit('error', { code: 'encoder', message: 'Opus-Encoder: ' + (e && e.message || e) }) });
            const sup = await d.AudioEncoder.isConfigSupported(this._encConfig());
            this._enc.configure((sup && sup.config) || this._encConfig());
            this._asm = new FrameAssembler(SAMPLE_RATE / 1000 * this.frameMs);
            this._src = this._ctx.createMediaStreamSource(this._stream);
            const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'text/javascript' }));
            try { await this._ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
            this._node = new d.AudioWorkletNode(this._ctx, 'nexus-v2-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
            this._node.port.onmessage = e => this.feedMic(e.data);
            this._src.connect(this._node);
        }
        /** Eingang für Mikrofon-Samples (Float32, 48 kHz mono) – vom Worklet, aber auch für Tests/Testseite nutzbar. */
        feedMic(samples) { this._asm = this._asm || new FrameAssembler(SAMPLE_RATE / 1000 * this.frameMs); this._asm.push(samples, f => this._onFrame(f)); }
        _canSend(now) { return shouldSend({ muted: this.muted, mode: this.mode, vadActive: this.vad.active, pttOpen: this.ptt.isOpen(now) }); }
        _onFrame(f) {
            const now = this.d.now(), rms = rmsOf(f);
            this.level = rms; this.vad.process(rms, now);
            this._emit('level', { rms });
            if (this._canSend(now)) {
                if (!this.sending) { this.sending = true; this._setSelfTalking(true); }
                if (this._enc && this.d.AudioData) {
                    try { this._enc.encode(new this.d.AudioData({ format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: f.length, numberOfChannels: 1, timestamp: Math.round(this.seq * 10000), data: f })); }
                    catch { this._emit('error', { code: 'encode', message: 'Aufnahme-Fehler.' }); }
                }
            } else if (this.sending) this._endSending();
        }
        _onEncoded(chunk) {
            if (!this._canSend(this.d.now())) return;   // Stummschaltung/Gate gilt auch für schon kodierte Rahmen
            const buf = new Uint8Array(chunk.byteLength); chunk.copyTo(buf);
            const frame = this.seq; this.seq += this.frameMs / 10;
            this.d.send({ frame, opus: buf, terminator: false });
        }
        _endSending() {
            this.sending = false; this._setSelfTalking(false);
            try { if (this._enc && this._enc.state === 'configured') this._enc.flush().catch(() => { }); } catch { }
            const frame = this.seq; this.seq += this.frameMs / 10;
            this.d.send({ frame, opus: new Uint8Array(0), terminator: true });   // reines Ende-Signal ohne Ton
        }
        _setSelfTalking(v) { if (this.selfTalking !== v) { this.selfTalking = v; this._emit('talking', { self: true, session: null, talking: v }); } }

        /** Stoppt SOFORT und synchron jedes Senden (Panik-Haken). Gewinnt gegen PTT/VAD/Offen, bis setMuted(false). */
        muteNow() {
            this.muted = true; this.ptt.reset(); this.vad.reset();
            if (this.sending) this._endSending();
            if (this._enc) { try { this._enc.reset(); this._enc.configure(this._encConfig()); } catch { } }   // schon eingereihte Rahmen verwerfen
            this._emit('muted', { muted: true });
        }
        setMuted(m) { if (m) return this.muteNow(); this.muted = false; this._emit('muted', { muted: false }); }
        setMode(m) { if (['ptt', 'vad', 'open'].includes(m)) this.mode = m; }
        setPttKey(code) { if (typeof code === 'string' && code) this.pttKey = code; }
        setPtt(down) { if (down) this.ptt.press(); else this.ptt.release(this.d.now()); }   // auch für Uhr/Stream Deck
        setVad(o) { this.vad.configure(o); }
        _bindKeys(t) { t.addEventListener('keydown', this._keydown); t.addEventListener('keyup', this._keyup); t.addEventListener('blur', this._blur); this._kt = t; }
        _onKey(e, down) {
            if (!e || e.code !== this.pttKey || e.repeat) return;
            const tg = e.target, tag = tg && tg.tagName;
            if (down && (tag === 'INPUT' || tag === 'TEXTAREA' || (tg && tg.isContentEditable))) return;
            this.setPtt(down);
        }

        // ---- Empfang ----
        _speaker(id) {
            let s = this.speakers.get(id);
            if (s) return s;
            s = { id, vol: 100, muted: false, jb: new JitterBuffer({ depth: this.jitterDepth, maxDelayMs: this.jitterMax }), dec: null, gain: null, next: 0 };
            this.speakers.set(id, s); return s;
        }
        /** Ein empfangener Opus-Rahmen: { session, frame, opus, terminator } (Form des 'audio'-Ereignisses von mumble-udp.js). */
        receive(p) {
            if (this.deafened || !p) return;   // Deafen: nicht einmal dekodieren
            const s = this._speaker(p.session);
            if (s.muted) return;
            const now = this.d.now();
            s.jb.push(p.frame, p.opus, now, p.terminator);
            if (!p.terminator) { const fresh = this.talk.touch(p.session, now); if (fresh) this._emit('talking', { self: false, session: p.session, talking: true }); }
            this._release(s, now);
        }
        _release(s, now) {
            for (const x of s.jb.drain(now)) {
                if (x.data && x.data.length) this._decode(s, x);
                if (x.terminator && this.talk.end(s.id)) this._emit('talking', { self: false, session: s.id, talking: false });
            }
        }
        _decode(s, x) {
            const d = this.d;
            if (!this._ctx) return;
            if (!s.dec) {
                try {
                    s.dec = new d.AudioDecoder({ output: ad => this._play(s, ad), error: () => { try { s.dec.close(); } catch { } s.dec = null; } });
                    s.dec.configure({ codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 1 });
                } catch { s.dec = null; return; }
            }
            try { s.dec.decode(new d.EncodedAudioChunk({ type: 'key', timestamp: Math.round(x.seq * 10000), data: x.data })); } catch { }
        }
        _play(s, ad) {
            try {
                const n = ad.numberOfFrames, pcm = new Float32Array(n);
                ad.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' }); ad.close();
                const ctx = this._ctx; if (!ctx || this.deafened) return;
                if (!s.gain) { s.gain = ctx.createGain(); s.gain.gain.value = volumeGain(s.vol, s.muted); s.gain.connect(this._master); }
                const b = ctx.createBuffer(1, n, SAMPLE_RATE); b.copyToChannel(pcm, 0);
                const src = ctx.createBufferSource(); src.buffer = b; src.connect(s.gain);
                const t = ctx.currentTime;
                if (s.next < t + 0.005 || s.next > t + 0.35) s.next = t + 0.02;   // Unterlauf / zu große Verzögerung → neu ansetzen
                src.start(s.next); s.next += n / SAMPLE_RATE;
            } catch { }
        }
        _tickAll() {
            const now = this.d.now();
            for (const s of this.speakers.values()) this._release(s, now);
            for (const id of this.talk.expire(now)) this._emit('talking', { self: false, session: id, talking: false });
        }
        setSpeakerVolume(id, pct) { const s = this._speaker(id); s.vol = clampVolume(pct); if (s.gain) s.gain.gain.value = volumeGain(s.vol, s.muted); return s.vol; }
        setSpeakerMuted(id, m) {
            const s = this._speaker(id); s.muted = !!m;
            if (s.muted) { s.jb.reset(); if (this.talk.end(id)) this._emit('talking', { self: false, session: id, talking: false }); }
            if (s.gain) s.gain.gain.value = volumeGain(s.vol, s.muted);
        }
        getSpeaker(id) { const s = this.speakers.get(id); return s ? { session: id, volume: s.vol, muted: s.muted, talking: this.talk.has(id) } : null; }
        removeSpeaker(id) {
            const s = this.speakers.get(id); if (!s) return;
            try { s.dec && s.dec.close(); } catch { } try { s.gain && s.gain.disconnect(); } catch { }
            this.speakers.delete(id); if (this.talk.end(id)) this._emit('talking', { self: false, session: id, talking: false });
        }
        /** Deafen: Ausgabe 0, Rahmen werden nicht mehr dekodiert. */
        setDeafened(v) {
            this.deafened = !!v; if (this._master) this._master.gain.value = this.deafened ? 0 : 1;
            if (this.deafened) for (const s of this.speakers.values()) s.jb.reset();
            this._emit('deafened', { deafened: this.deafened });
        }

        /** Beendet alles: Mikrofon aus, Encoder/Decoder geschlossen, Audio-Kontext zu. */
        stop() {
            if (this._tick) this.d.clearInterval(this._tick); this._tick = null;
            if (this.sending) this._endSending();
            try { if (this._node) { this._node.port.onmessage = null; this._node.disconnect(); } } catch { }
            try { this._src && this._src.disconnect(); } catch { }
            try { this._stream && this._stream.getTracks().forEach(t => t.stop()); } catch { }
            try { this._enc && this._enc.close(); } catch { }
            for (const id of [...this.speakers.keys()]) this.removeSpeaker(id);
            try { this._ctx && this._ctx.close(); } catch { }
            this._node = this._src = this._stream = this._enc = this._ctx = this._master = this._asm = null;
            this.vad.reset(); this.ptt.reset(); this.level = 0;
            if (this.state !== 'idle') this._setState('idle');
        }
        dispose() {
            this.stop();
            if (this._kt) { this._kt.removeEventListener('keydown', this._keydown); this._kt.removeEventListener('keyup', this._keyup); this._kt.removeEventListener('blur', this._blur); this._kt = null; }
        }
    }

    return { Voice2Audio, Vad, PttGate, JitterBuffer, FrameAssembler, TalkTracker, shouldSend, clampVolume, volumeGain, normFrameMs, rmsOf, FRAME_MS, SAMPLE_RATE, MESSAGES };
}));
