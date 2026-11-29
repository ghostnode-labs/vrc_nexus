'use strict';
/* VRC Nexus 9.3 – Takt-Logik für den Toy-Editor (eigene Umsetzung, ohne Abhängigkeiten; getestet in tests/backend.test.js).
 *   • tapBpm: Tempo aus Tipp-Zeiten (Median der Abstände, neue Reihe nach > 2 s Pause)
 *   • onsetsFromEnergy: Einsätze aus einer Energie-Kurve (Tiefen) – nimmt den Takt-Detektor der Musik-Visualisierung
 *     (NexusCapCore.BeatDetector), wenn er da ist, sonst einen gleichartigen eigenen
 *   • estimateBpm / beatPhase: Tempo und Versatz aus den Einsätzen (Abstände in den Bereich 75–180 BPM falten, Häufigkeit zählen)
 *   • beatGrid / snapToBeat: Taktraster und Einrasten (Zeitleisten haben 0,1 s Auflösung)
 * Der Ton einer lokalen Datei wird nur im Fenster ausgewertet – nie gespeichert oder verschickt.
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m; else root.NexusKreaCore = m;
})(typeof self !== 'undefined' ? self : this, function () {
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const clampBpm = v => Math.max(30, Math.min(300, Math.round(num(v, 120) * 10) / 10));
    const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
    /** Tipp-Zeiten (ms, aufsteigend) → BPM oder null; nur die letzte zusammenhängende Reihe (Lücke > 2 s = neu), höchstens 8 Tipps */
    function tapBpm(times) {
        let t = (Array.isArray(times) ? times : []).map(Number).filter(Number.isFinite);
        let k = t.length - 1; while (k > 0 && t[k] - t[k - 1] <= 2000) k--;
        t = t.slice(k).slice(-8);
        if (t.length < 2) return null;
        const d = []; for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
        const m = median(d); if (m <= 0) return null;
        return clampBpm(60000 / m);
    }
    /** gleichartig zu NexusCapCore.BeatDetector (Fallback, falls die Musik-Visualisierung fehlt) */
    class Detector {
        constructor() { this.hist = []; this.len = 40; this.minGap = 200; this.decay = 250; this.factor = 1.35; this.floor = 0.08; this.last = -1e9; }
        update(v, now) {
            const avg = this.hist.length ? this.hist.reduce((a, b) => a + b, 0) / this.hist.length : 0;
            if (v > this.floor && v > avg * this.factor && now - this.last >= this.minGap && this.hist.length >= 5) this.last = now;
            this.hist.push(v); if (this.hist.length > this.len) this.hist.shift();
            return Math.max(0, 1 - (now - this.last) / this.decay);
        }
    }
    /** Energie je Rahmen (0–1) → Einsatz-Zeiten in s */
    function onsetsFromEnergy(energy, frameSec, Det) {
        const D = new (Det || Detector)(), out = [], f = num(frameSec, 0.023);
        let max = 0; for (const e of energy) if (e > max) max = e;
        const k = max > 0 ? 1 / max : 1;
        for (let i = 0; i < energy.length; i++) { const now = i * f * 1000; if (D.update(energy[i] * k, now) >= 0.999) out.push(Math.round(i * f * 1000) / 1000); }
        return out;
    }
    /** RMS je Rahmen aus Abtastwerten (z. B. tiefpass-gefiltert) */
    function frameEnergy(samples, frame) {
        const n = Math.max(64, frame | 0 || 1024), out = [];
        for (let i = 0; i + n <= samples.length; i += n) { let s = 0; for (let j = i; j < i + n; j++) s += samples[j] * samples[j]; out.push(Math.sqrt(s / n)); }
        return out;
    }
    /** Tempo aus Einsätzen (s) → { bpm, confidence 0–1 } oder null */
    function estimateBpm(onsets, lo = 75, hi = 180) {
        const o = (Array.isArray(onsets) ? onsets : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
        if (o.length < 4) return null;
        const bins = new Map(); let total = 0;
        for (let i = 0; i < o.length; i++) for (let j = i + 1; j < Math.min(o.length, i + 4); j++) {
            const d = o[j] - o[i]; if (d < 0.2 || d > 4) continue;
            let b = 60 * (j - i) / d; while (b < lo) b *= 2; while (b > hi) b /= 2;   // Abstand über (j−i) Einsätze, in den Bereich falten
            if (b < lo || b > hi) continue;
            const k = Math.round(b), w = 1 / (j - i);
            bins.set(k, (bins.get(k) || 0) + w); total += w;
        }
        if (!total) return null;
        let best = 0, bv = -1;
        for (const [k] of bins) { const v = (bins.get(k - 1) || 0) * 0.5 + bins.get(k) + (bins.get(k + 1) || 0) * 0.5; if (v > bv) { bv = v; best = k; } }
        // fein: lange Abstände (bis 8 Einsätze) messen genauer – alle, die zum besten Fach passen, gewichtet mitteln
        let s = 0, w = 0;
        for (let i = 0; i < o.length; i++) for (let j = i + 1; j < Math.min(o.length, i + 9); j++) {
            const d = o[j] - o[i]; if (d <= 0) continue;
            let b = 60 * (j - i) / d; while (b < lo) b *= 2; while (b > hi) b /= 2;
            if (Math.abs(b - best) / best > 0.04) continue;
            const q = (j - i) * (j - i); s += b * q; w += q;
        }
        const bpm = w ? s / w : best;
        return { bpm: clampBpm(Math.abs(bpm - Math.round(bpm)) < 0.35 ? Math.round(bpm) : bpm), confidence: Math.max(0, Math.min(1, bv / total)) };
    }
    /** Versatz des ersten Schlags (s, 0 … Periode) aus den Einsätzen (Kreismittel der Phasen) */
    function beatPhase(onsets, bpm) {
        const p = 60 / clampBpm(bpm); let x = 0, y = 0;
        for (const t of onsets || []) { const a = 2 * Math.PI * ((t % p) / p); x += Math.cos(a); y += Math.sin(a); }
        if (!x && !y) return 0;
        let a = Math.atan2(y, x); if (a < 0) a += 2 * Math.PI;
        return Math.round(a / (2 * Math.PI) * p * 1000) / 1000;
    }
    /** Taktraster: Zeiten (s) von 0 bis dur, div = Unterteilung (1 = Viertel, 2 = Achtel, 4 = Sechzehntel) */
    function beatGrid(bpm, offset, dur, div) {
        const step = 60 / clampBpm(bpm) / Math.max(1, Math.min(4, div | 0 || 1)), o = num(offset, 0) % step, out = [];
        for (let t = o, i = 0; t <= num(dur, 0) + 1e-9 && i < 2000; i++, t = o + i * step) out.push(Math.round(t * 1000) / 1000);
        return out;
    }
    /** Zeit auf den nächsten Schlag (Raster) ziehen – Ergebnis mit 0,1 s Auflösung wie die Zeitleisten */
    function snapToBeat(t, bpm, offset, div) {
        const step = 60 / clampBpm(bpm) / Math.max(1, Math.min(4, div | 0 || 1)), o = num(offset, 0) % step;
        const k = Math.round((num(t, 0) - o) / step);
        return Math.max(0, Math.round((o + k * step) * 10) / 10);
    }
    return { tapBpm, Detector, onsetsFromEnergy, frameEnergy, estimateBpm, beatPhase, beatGrid, snapToBeat, clampBpm };
});
