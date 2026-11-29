'use strict';
/* VRC Nexus 9.3 – Kern für 🎬 Clip-Rückblick und 🎵 Musik-Visualisierung (eigene Umsetzung, ohne Abhängigkeiten).
 *
 * Reine Logik, damit sie ohne Gerät getestet werden kann (tests/capture.test.js). Alle Zugriffe auf Aufnahme, Audio und
 * Zeit werden hineingereicht („deps“) – der Renderer (nexus-clips.js, nexus-musicviz.js) setzt dort MediaRecorder,
 * getDisplayMedia/getUserMedia und AudioContext ein.
 *
 * Clip-Rückblick – warum mehrere Rekorder? Ein MediaRecorder-Strom ist nur ab seinem Anfang abspielbar (Kopfdaten +
 * Schlüsselbild). Alte Stücke einfach vorne abzuschneiden ergäbe kaputte WebM-Dateien. Darum laufen drei Rekorder
 * zeitversetzt (alle halbe Fensterlänge startet ein neuer, nach 1,5 Fensterlängen endet der älteste). Beim Speichern
 * wird der jüngste Rekorder genommen, der mindestens die gewünschte Länge hat – das ergibt immer eine vollständige,
 * abspielbare Datei (Länge: gewünscht bis gewünscht + ½ Fenster). Alles liegt nur im Arbeitsspeicher.
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m; else root.NexusCapCore = m;
})(typeof self !== 'undefined' ? self : this, function () {
    const SAVE_SECS = [30, 60, 120, 300];
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    // ---------------------------------------------------------------- Clip-Rückblick: Einstellungen und Rechnung
    const clampMinutes = v => clamp(Math.round(num(v, 2)), 1, 5);
    const clampMem = v => clamp(Math.round(num(v, 300)), 100, 1000);
    const clampBitrate = v => clamp(Math.round(num(v, 2500)), 500, 8000);
    /** gewünschte Länge: nur 30/60/120/300 s und nie länger als das Fenster */
    function saveSecs(v, minutes) {
        const cap = clampMinutes(minutes) * 60, want = SAVE_SECS.includes(Math.round(num(v, 60))) ? Math.round(num(v, 60)) : 60;
        return Math.max(SAVE_SECS[0], Math.min(want, SAVE_SECS.filter(s => s <= cap).pop() || 30));
    }
    /** Drei Rekorder, höchstens 3 Fensterlängen gleichzeitig im Speicher; Bitrate wird so begrenzt, dass die Speichergrenze (mit 25 % Reserve) hält. */
    function planBuffer({ minutes, bitrate, memMb } = {}) {
        const win = clampMinutes(minutes) * 60, want = clampBitrate(bitrate) * 1000, mem = clampMem(memMb) * 1024 * 1024;
        const maxBps = Math.floor(mem * 8 / (3 * win * 1.25)), bps = Math.min(want, maxBps);
        if (bps < 250000) return { ok: false, reason: 'Die Speichergrenze ist für dieses Zeitfenster zu klein – bitte Grenze erhöhen oder Zeitfenster verkürzen.' };
        return { ok: true, windowMs: win * 1000, rotateMs: win * 500, lifeMs: win * 1500, bps, worstBytes: Math.round(3 * win * bps / 8), capBytes: mem, limited: bps < want };
    }

    /** Ring aus zeitversetzten Aufnahme-Stücken (nur Speicher) */
    class RollingBuffer {
        constructor(plan) { this.plan = plan; this.segs = []; }
        open(id, t) { const s = { id, startedAt: t, bytes: 0, chunks: [] }; this.segs.push(s); return s; }
        get(id) { return this.segs.find(s => s.id === id) || null; }
        add(id, chunk, size) { const s = this.get(id); if (!s) return false; s.chunks.push(chunk); s.bytes += size || 0; return true; }
        total() { return this.segs.reduce((n, s) => n + s.bytes, 0); }
        /** zu alte Stücke entfernen; needNew = es braucht einen frischen Rekorder */
        tick(t) {
            const drop = this.segs.filter(s => t - s.startedAt >= this.plan.lifeMs).map(s => s.id);
            this.segs = this.segs.filter(s => !drop.includes(s.id));
            const young = this.segs.reduce((m, s) => Math.max(m, s.startedAt), -Infinity);
            return { drop, needNew: !this.segs.length || t - young >= this.plan.rotateMs };
        }
        /** harte Speichergrenze: älteste Stücke fallen weg (das jüngste bleibt immer) */
        enforceCap(maxBytes) {
            const out = [];
            while (this.total() > maxBytes && this.segs.length > 1) { const s = this.segs.reduce((a, b) => (a.startedAt <= b.startedAt ? a : b)); this.segs = this.segs.filter(x => x !== s); out.push(s.id); }
            return out;
        }
        /** welches Stück wird gespeichert? jüngstes mit mindestens `secs`; sonst das älteste (short = kürzer als gewünscht) */
        pick(t, secs) {
            const ok = this.segs.filter(s => t - s.startedAt >= secs * 1000);
            if (ok.length) return { seg: ok.reduce((a, b) => (a.startedAt >= b.startedAt ? a : b)), short: false, secs: 0 };
            if (!this.segs.length) return null;
            const o = this.segs.reduce((a, b) => (a.startedAt <= b.startedAt ? a : b));
            return { seg: o, short: true, secs: Math.max(1, Math.round((t - o.startedAt) / 1000)) };
        }
        /** wie viele Sekunden stehen höchstens zur Verfügung */
        seconds(t) { return this.segs.length ? Math.max(0, Math.round((t - Math.min(...this.segs.map(s => s.startedAt))) / 1000)) : 0; }
        clear() { const n = this.segs.length; this.segs = []; return n; }
    }

    /** Was tun? Panik / Privat-Modus / aus → Puffer sofort verwerfen */
    const guard = ({ on, blocked, running }) => (blocked ? (running ? 'discard' : 'idle') : on ? 'run' : running ? 'discard' : 'idle');

    /**
     * Steuerung des Rückblicks. deps: getStream(cfg), arm(cfg), MediaRecorder, Blob, now(), setInterval/clearInterval/setTimeout,
     * blocked() (Panik/Privat), save(blob, {secs, short}) → Ergebnis, onChange(status, why).
     */
    class ClipEngine {
        constructor(d) { this.d = d; this.running = false; this.recs = new Map(); this.n = 0; this.buf = null; this.stream = null; this.timer = null; }
        get now() { return this.d.now(); }
        status() { return { running: this.running, secs: this.buf ? this.buf.seconds(this.now) : 0, bytes: this.buf ? this.buf.total() : 0, bps: this.plan ? this.plan.bps : 0, limited: !!(this.plan && this.plan.limited) }; }
        async start(cfg) {
            if (this.running) return this.status();
            if (this.d.blocked()) throw new Error('Gesperrt (Panik oder Privat-Modus) – der Rückblick startet nicht.');
            const plan = planBuffer(cfg);
            if (!plan.ok) throw new Error(plan.reason);
            await this.d.arm(cfg);
            const stream = await this.d.getStream(cfg);
            this.stream = stream; this.plan = plan; this.cfg = cfg; this.buf = new RollingBuffer(plan); this.running = true;
            const vt = stream.getVideoTracks && stream.getVideoTracks()[0];
            if (vt) vt.onended = () => this.stop('Die Quelle wurde beendet (Fenster geschlossen?).');
            this._spawn();
            this.timer = this.d.setInterval(() => this._tick(), 5000);
            this.d.onChange(this.status(), 'start');
            return this.status();
        }
        _spawn() {
            const id = ++this.n, seg = this.buf.open(id, this.now);
            const rec = new this.d.MediaRecorder(this.stream, Object.assign({ mimeType: this.d.mime || 'video/webm;codecs=vp8', videoBitsPerSecond: this.plan.bps }, this.cfg.audio ? { audioBitsPerSecond: 96000 } : {}));
            rec.ondataavailable = e => {
                if (e.data && e.data.size) { this.buf.add(id, e.data, e.data.size); for (const x of this.buf.enforceCap(this.plan.capBytes)) this._kill(x); }
                if (seg.flush) { const f = seg.flush; seg.flush = null; f(); }
            };
            rec.start(2000);
            this.recs.set(id, rec);
        }
        _kill(id) { const r = this.recs.get(id); this.recs.delete(id); if (!r) return; try { r.ondataavailable = null; if (r.state !== 'inactive') r.stop(); } catch (e) { /* schon beendet */ } }
        _tick() {
            if (this.d.blocked()) return this.stop('Panik oder Privat-Modus – der Puffer wurde verworfen.');
            const r = this.buf.tick(this.now);
            for (const id of r.drop) this._kill(id);
            if (r.needNew) this._spawn();
            this.d.onChange(this.status(), 'tick');
        }
        /** letzte `secs` Sekunden als WebM speichern (mindestens so lang, höchstens + ½ Fenster; ist weniger da, wird es gesagt) */
        async saveNow(secs) {
            if (!this.running) throw new Error('Der Rückblick läuft nicht.');
            if (this.d.blocked()) { this.stop('Panik oder Privat-Modus – der Puffer wurde verworfen.'); throw new Error('Gesperrt (Panik oder Privat-Modus).'); }
            const pk = this.buf.pick(this.now, secs);
            if (!pk) throw new Error('Es ist noch nichts aufgenommen.');
            const rec = this.recs.get(pk.seg.id);
            if (rec && rec.state === 'recording') {
                const wait = new Promise(res => { pk.seg.flush = res; });
                try { rec.requestData(); } catch (e) { pk.seg.flush = null; }
                await Promise.race([wait, new Promise(res => this.d.setTimeout(res, 1500))]);
            }
            if (this.d.blocked()) { this.stop('Panik oder Privat-Modus – der Puffer wurde verworfen.'); throw new Error('Gesperrt (Panik oder Privat-Modus).'); }
            if (!pk.seg.chunks.length) throw new Error('Es ist noch nichts aufgenommen.');
            const blob = new (this.d.Blob || Blob)(pk.seg.chunks.slice(), { type: 'video/webm' });
            return await this.d.save(blob, { secs: pk.short ? pk.secs : secs, short: pk.short });
        }
        /** Puffer sofort verwerfen und alles anhalten */
        stop(why) {
            if (this.timer) this.d.clearInterval(this.timer);
            this.timer = null;
            for (const id of [...this.recs.keys()]) this._kill(id);
            try { if (this.stream) this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); } catch (e) { /* egal */ }
            const had = this.buf ? this.buf.clear() : 0;
            this.stream = null; this.running = false;
            this.d.onChange(this.status(), why || 'stop');
            return had;
        }
    }

    // ---------------------------------------------------------------- Musik-Visualisierung
    const BANDS = { bass: [20, 250], mid: [250, 2000], treble: [2000, 12000] };
    const BAND_KEYS = ['bass', 'mid', 'treble', 'level', 'beat'];
    const MAX_HZ = 20;
    const clampSens = v => clamp(Math.round(num(v, 100)), 10, 300);
    const clampSmooth = v => clamp(Math.round(num(v, 60)), 0, 95);
    const clampRate = v => clamp(Math.round(num(v, 15)), 1, MAX_HZ);
    /** FFT-Bins eines Frequenzbandes (Grenzen inklusive) */
    function binRange(sampleRate, fftSize, lo, hi) {
        const hz = sampleRate / fftSize, max = fftSize / 2 - 1;
        const a = clamp(Math.ceil(lo / hz), 1, max), b = clamp(Math.floor(hi / hz), a, max);
        return [a, b];
    }
    const mean = (bytes, a, b) => { let s = 0; for (let i = a; i <= b; i++) s += bytes[i] || 0; return s / ((b - a + 1) * 255); };
    /** Tiefen, Mitten, Höhen und Gesamtpegel (0–1) aus getByteFrequencyData */
    function bandLevels(bytes, sampleRate, fftSize) {
        const o = {};
        for (const k of Object.keys(BANDS)) { const [a, b] = binRange(sampleRate, fftSize, BANDS[k][0], BANDS[k][1]); o[k] = mean(bytes, a, b); }
        const [a, b] = binRange(sampleRate, fftSize, 20, 12000);
        o.level = mean(bytes, a, b);
        return o;
    }
    /** Empfindlichkeit 10–300 % (100 = unverändert), Ergebnis 0–1 */
    const applySens = (v, sens) => clamp(num(v, 0) * clampSens(sens) / 100, 0, 1);
    /** Glättung 0–95 %: schneller Anstieg, langsames Abklingen; dt in ms (50 ms = ein Schritt) */
    function smoothStep(prev, next, smooth, dt) {
        const s = clampSmooth(smooth) / 100, k = Math.max(0.1, num(dt, 50) / 50);
        const keep = Math.pow(next > prev ? s * 0.5 : s, k);
        return prev * keep + next * (1 - keep);
    }
    /** Taktimpuls: Tiefen deutlich über dem Mittel der letzten ~2 s → Impuls 1, klingt in decayMs ab */
    class BeatDetector {
        constructor(o = {}) { this.hist = []; this.len = o.len || 40; this.minGap = o.minGap || 200; this.decay = o.decay || 250; this.factor = o.factor || 1.35; this.floor = o.floor || 0.08; this.last = -1e9; }
        update(bass, now) {
            const avg = this.hist.length ? this.hist.reduce((a, b) => a + b, 0) / this.hist.length : 0;
            if (bass > this.floor && bass > avg * this.factor && now - this.last >= this.minGap && this.hist.length >= 5) this.last = now;
            this.hist.push(bass); if (this.hist.length > this.len) this.hist.shift();
            return Math.max(0, 1 - (now - this.last) / this.decay);
        }
    }
    /** höchstens `hz` (≤ 20) Aufrufe pro Sekunde */
    class RateGate {
        constructor(hz) { this.set(hz); this.next = -1e9; }
        set(hz) { this.gap = 1000 / clampRate(hz); }
        /** feste Takte (nicht „seit dem letzten Mal“): im Mittel genau `hz`, auch wenn die Bilder nur alle 50 ms kommen; nie schneller als `hz` */
        ok(now) {
            if (now < this.next - 0.5) return false;
            this.next = now - this.next > this.gap ? now + this.gap : this.next + this.gap;
            return true;
        }
    }
    /** Frequenzdaten → geglättete Werte { bass, mid, treble, level, beat } (0–1) */
    class Analyzer {
        constructor() { this.v = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0 }; this.beats = new BeatDetector(); this.t = null; }
        process(bytes, sampleRate, fftSize, now, o = {}) {
            const raw = bandLevels(bytes, sampleRate, fftSize), dt = this.t === null ? 50 : now - this.t;
            this.t = now;
            for (const k of ['bass', 'mid', 'treble', 'level']) this.v[k] = smoothStep(this.v[k], applySens(raw[k], o.sens), o.smooth, dt);
            this.v.beat = this.beats.update(applySens(raw.bass, o.sens), now);
            return Object.assign({}, this.v);
        }
        reset() { this.v = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0 }; this.beats = new BeatDetector(); this.t = null; }
    }

    /**
     * Steuerung der Visualisierung. deps: getStream(cfg), AudioContext, now(), setInterval/clearInterval,
     * send(values) → { blocked } (Backend, höchstens cfg.rate Mal pro Sekunde), onFrame(values), onStop(why).
     * Der Ton wird nur analysiert, nie abgespielt, gespeichert oder verschickt.
     */
    class VizEngine {
        constructor(d) { this.d = d; this.running = false; this.sending = false; }
        async start(cfg) {
            if (this.running) return;
            const stream = await this.d.getStream(cfg);
            this.stream = stream; this.cfg = cfg;
            this.ctx = new this.d.AudioContext();
            const src = this.ctx.createMediaStreamSource(stream);
            this.an = this.ctx.createAnalyser(); this.an.fftSize = 1024; this.an.smoothingTimeConstant = 0.3;
            src.connect(this.an);   // bewusst NICHT mit dem Lautsprecher verbunden
            this.bytes = new Uint8Array(this.an.frequencyBinCount);
            this.analyzer = new Analyzer(); this.gate = new RateGate(cfg.rate);
            this.running = true;
            this.timer = this.d.setInterval(() => this.frame(), 50);
        }
        frame() {
            if (!this.running) return;
            this.an.getByteFrequencyData(this.bytes);
            const now = this.d.now(), v = this.analyzer.process(this.bytes, this.ctx.sampleRate, this.an.fftSize, now, this.cfg);
            this.d.onFrame(v);
            if (this.gate.ok(now) && !this.sending) {
                this.sending = true;
                Promise.resolve(this.d.send(v)).then(r => { if (r && r.blocked) this.stop(r.why || 'Panik oder Privat-Modus'); }).catch(() => {}).then(() => { this.sending = false; });
            }
        }
        update(cfg) { this.cfg = cfg; if (this.gate) this.gate.set(cfg.rate); }
        stop(why) {
            if (this.timer) this.d.clearInterval(this.timer);
            this.timer = null;
            try { if (this.stream) this.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* egal */ }
            try { if (this.ctx) this.ctx.close(); } catch (e) { /* egal */ }
            const was = this.running;
            this.running = false; this.stream = null; this.ctx = null;
            if (was && this.d.onStop) this.d.onStop(why || '');
        }
    }

    return { SAVE_SECS, BANDS, BAND_KEYS, MAX_HZ, clampMinutes, clampMem, clampBitrate, saveSecs, planBuffer, RollingBuffer, guard, ClipEngine,
        clampSens, clampSmooth, clampRate, binRange, bandLevels, applySens, smoothStep, BeatDetector, RateGate, Analyzer, VizEngine };
});
