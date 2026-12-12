/* VRC Nexus 9.9 – Zeitleiste für den Szenen-Baukasten (🔞, wird nur im freigeschalteten Bereich gezeichnet).
 * Reine Rechnung + SVG-Text ohne Inhalte von außen: Schritte über alle Runden, Stärke je Stufe nach derselben Formel wie
 * backend/scenes.js (Scenes.level: Stärke × (1 + Steigerung × Runde / 100), höchstens 100 %), Pausen als Lücke, Runden-Trenner
 * und optional die Laufmarke der gerade laufenden Szene. Eigene Umsetzung; läuft im Browser (window.NexusSceneTL) und im Test (require). */
(function (root) {
    'use strict';
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const level = (step, ramp, r) => Math.min(100, Math.round(num(step.strength, 50) * (1 + num(ramp, 0) * r / 100)));

    /** Abschnitte: { t0, dur, level, pause, round, step } – Dauer je Schritt 5 … 600 s, höchstens 10 Runden und 30 Schritte */
    function segments(scene) {
        const steps = (Array.isArray(scene && scene.steps) ? scene.steps : []).slice(0, 30);
        const rounds = Math.max(1, Math.min(10, Math.round(num(scene && scene.rounds, 1))));
        const ramp = Math.max(0, Math.min(30, num(scene && scene.ramp, 0)));
        const out = []; let t = 0;
        for (let r = 0; r < rounds; r++) {
            steps.forEach((s, i) => {
                const dur = Math.max(5, Math.min(600, Math.round(num(s.seconds, 30))));
                const pause = !!(s.pause || s.pattern === 'pause');
                out.push({ t0: t, dur, level: pause ? 0 : level(s, ramp, r), pause, round: r, step: i });
                t += dur;
            });
        }
        return { segs: out, total: t, rounds, peak: out.reduce((m, x) => Math.max(m, x.level), 0) };
    }

    /** Position der Laufmarke (Sekunden ab Szenen-Beginn) aus dem Zustand von Scenes.state() */
    function playhead(tl, run, steps) {
        if (!run || !tl.segs.length) return null;
        const per = steps.length || 1, idx = (Math.max(1, run.round) - 1) * per + (Math.max(1, run.step) - 1);
        const seg = tl.segs[Math.min(idx, tl.segs.length - 1)];
        return Math.max(0, Math.min(tl.total, seg.t0 + Math.max(0, seg.dur - num(run.left, 0))));
    }

    /** SVG-Text (ohne Nutzertexte – nur Zahlen); label = übersetzte Beschriftung für Bildschirmleser */
    function svg(scene, opt) {
        const o = opt || {}, W = 600, H = 72, top = 6, base = 58;
        const tl = segments(scene);
        if (!tl.total) return '';
        const x = s => Math.round(s / tl.total * W * 10) / 10;
        let h = '<svg class="stl" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + String(o.label || '').replace(/[<>&"]/g, '') + '">';
        h += '<line class="stl-base" x1="0" y1="' + base + '" x2="' + W + '" y2="' + base + '"/>';
        for (const s of tl.segs) {
            const x0 = x(s.t0), w = Math.max(1, x(s.t0 + s.dur) - x0 - 1);
            if (s.pause) { h += '<rect class="stl-pause" x="' + x0 + '" y="' + (base - 4) + '" width="' + w + '" height="4"/>'; continue; }
            const bh = Math.max(2, Math.round((base - top) * s.level / 100));
            h += '<rect class="stl-bar' + (s.round % 2 ? ' alt' : '') + '" x="' + x0 + '" y="' + (base - bh) + '" width="' + w + '" height="' + bh + '"><title>' + (s.step + 1) + ' · ' + s.level + ' %</title></rect>';
        }
        for (let r = 1; r < tl.rounds; r++) { const xr = x(tl.segs[r * (tl.segs.length / tl.rounds)].t0); h += '<line class="stl-round" x1="' + xr + '" y1="0" x2="' + xr + '" y2="' + H + '"/>'; }
        const ph = playhead(tl, o.run, (scene && scene.steps) || []);
        if (ph !== null) h += '<line class="stl-head" x1="' + x(ph) + '" y1="0" x2="' + x(ph) + '" y2="' + H + '"/>';
        return h + '</svg>';
    }

    const api = { segments, playhead, svg, level };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.NexusSceneTL = api;
})(typeof window !== 'undefined' ? window : this);
