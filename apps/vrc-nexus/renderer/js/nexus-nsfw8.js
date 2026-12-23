/* VRC Nexus 8.6 – 🔞 🎛 Editoren (nur mit Spielzeug-Freigabe):
 *   • 🎛 Toy-Editor: Muster grafisch bauen – Punkte ziehen, hinzufügen (Klick), löschen (Doppelklick / Entf), Übergang je Punkt,
 *     Raster, Rückgängig, Generatoren (Welle, Rampe, Treppe, Herzschlag, Steigerung, Zufall), Werkzeuge (spiegeln, umkehren,
 *     strecken, Stärke), Testen am Spielzeug mit Abspielkopf. Gespeichert wird als Zeitleisten-Muster „t:…“ (Spielzeug-Labor),
 *     läuft damit überall mit (Muster-Knöpfe, Szenen, Fernsteuerung, Uhr/Handy).
 *   • 💗 Lust-Editor: wie schnell die Lust steigt und abklingt, Neustart nach dem Höhepunkt, Pause, Mindest-Stärke,
 *     Stufen mit Name/Emoji, Chatbox-Text, Avatar-Parameter, Hinweis und Höchststärke – mit Vorschau-Kurve.
 * Sicherheit: alles hier kann die Stärke nur SENKEN; Not-Aus, Panik, Safeword und Ampel Rot haben immer Vorrang.
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const fail = e => toast(e.message, true);
    const SHAPES = [['lin', 'linear'], ['ease', 'weich'], ['step', 'Stufe']];
    const W = 760, H = 230, PAD = 26;
    // ---------------- Toy-Editor: Zustand bleibt beim Neuzeichnen der Seite erhalten ----------------
    let lab = null, labLoading = false, rerender = null;
    let ed = { id: '', name: '', loop: true, pts: [{ t: 0, v: 0, s: 'lin' }, { t: 4, v: 70, s: 'ease' }, { t: 8, v: 20, s: 'lin' }, { t: 12, v: 0, s: 'lin' }], sel: 1, snap: true, dirty: false };
    let undo = [], play = null;
    // 9.3: 🎵 Takt – BPM, Versatz, Unterteilung; „am Takt einrasten“ ersetzt das Raster (nur in diesem Fenster gemerkt)
    const KC = window.NexusKreaCore;
    let beat = { on: false, bpm: 120, off: 0, div: 1 }, taps = [], beatMsg = '';
    try { beat = Object.assign(beat, JSON.parse(localStorage.getItem('nx_x8_beat') || '{}')); } catch (e) { /* ohne Speicher */ }
    const beatSave = () => { try { localStorage.setItem('nx_x8_beat', JSON.stringify(beat)); } catch (e) { /* egal */ } };
    const loadLab = () => { if (labLoading) return; labLoading = true; api('toys_lab_state').then(d => { lab = d; }).catch(() => { lab = lab || { cfg: { timelines: [] } }; }).finally(() => { labLoading = false; if (rerender) rerender(); }); };
    const dur = () => Math.max(1, ...ed.pts.map(p => p.t));
    const push = () => { undo.push(JSON.stringify(ed.pts)); if (undo.length > 40) undo.shift(); ed.dirty = true; };
    const clampPts = () => {
        ed.pts = ed.pts.map(p => ({ t: Math.round(Math.max(0, Math.min(600, p.t)) * 10) / 10, v: Math.round(Math.max(0, Math.min(100, p.v))), s: p.s || 'lin' }))
            .sort((a, b) => a.t - b.t).filter((p, i, all) => !i || p.t > all[i - 1].t).slice(0, 60);
        if (ed.sel >= ed.pts.length) ed.sel = ed.pts.length - 1;
    };
    const valAt = (pts, x) => {
        for (let k = 0; k < pts.length - 1; k++) {
            const a = pts[k], b = pts[k + 1];
            if (x < a.t || x > b.t) continue;
            const f = (x - a.t) / Math.max(0.001, b.t - a.t), g = a.s === 'step' ? 0 : a.s === 'ease' ? 0.5 - 0.5 * Math.cos(Math.PI * f) : f;
            return a.v + (b.v - a.v) * g;
        }
        return pts.length ? pts[pts.length - 1].v : 0;
    };
    // Generatoren → Punkte (Länge L s, min/max %, n Wiederholungen)
    const GEN = {
        welle: (L, lo, hi, n) => Array.from({ length: n * 2 + 1 }, (_, i) => ({ t: L * i / (n * 2), v: i % 2 ? hi : lo, s: 'ease' })),
        rampe: (L, lo, hi) => [{ t: 0, v: lo, s: 'lin' }, { t: L * 0.85, v: hi, s: 'lin' }, { t: L, v: lo, s: 'lin' }],
        treppe: (L, lo, hi, n) => { const o = []; for (let i = 0; i <= n; i++) o.push({ t: L * i / (n + 1), v: lo + (hi - lo) * i / n, s: 'step' }); o.push({ t: L, v: lo, s: 'step' }); return o; },
        herz: (L, lo, hi, n) => { const o = [], b = L / n; for (let i = 0; i < n; i++) { const s = i * b; o.push({ t: s, v: lo, s: 'lin' }, { t: s + b * 0.12, v: hi, s: 'lin' }, { t: s + b * 0.24, v: lo, s: 'lin' }, { t: s + b * 0.36, v: hi * 0.7, s: 'lin' }, { t: s + b * 0.5, v: lo, s: 'lin' }); } o.push({ t: L, v: lo, s: 'lin' }); return o; },
        steigerung: (L, lo, hi, n) => { const o = []; for (let i = 0; i < n; i++) { const s = L * i / n, top = lo + (hi - lo) * (i + 1) / n; o.push({ t: s, v: lo, s: 'ease' }, { t: s + L / n * 0.6, v: top, s: 'ease' }); } o.push({ t: L, v: lo, s: 'lin' }); return o; },
        zufall: (L, lo, hi, n) => Array.from({ length: n + 2 }, (_, i) => ({ t: L * i / (n + 1), v: i === 0 || i === n + 1 ? lo : lo + Math.random() * (hi - lo), s: Math.random() < 0.5 ? 'ease' : 'lin' })),
    };
    const GEN_L = { welle: '\uE069 Welle', rampe: '\uE055 Rampe', treppe: '\uE054 Treppe', herz: '\uE02F Herzschlag', steigerung: '\uE055 Steigerung', zufall: '\uE06F Zufall' };
    function svgEd() {
        const D = dur(), X = t => PAD + t / D * (W - PAD * 2), Y = v => H - PAD - v / 100 * (H - PAD * 2);
        let g = '';
        for (let v = 0; v <= 100; v += 25) g += '<line x1="' + PAD + '" x2="' + (W - PAD) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="x8-grid"/><text x="4" y="' + (Y(v) + 4) + '" class="x8-lbl">' + v + '</text>';
        const step = D > 120 ? 30 : D > 40 ? 10 : D > 12 ? 2 : 1;
        for (let t = 0; t <= D + 0.001; t += step) g += '<line y1="' + PAD + '" y2="' + (H - PAD) + '" x1="' + X(t) + '" x2="' + X(t) + '" class="x8-grid"/><text y="' + (H - 6) + '" x="' + (X(t) - 6) + '" class="x8-lbl">' + Math.round(t) + 's</text>';
        if (beat.on && KC) for (const bt of KC.beatGrid(beat.bpm, beat.off, D, beat.div)) g += '<line y1="' + PAD + '" y2="' + (H - PAD) + '" x1="' + X(bt).toFixed(1) + '" x2="' + X(bt).toFixed(1) + '" class="x8-beat"/>';
        const line = []; for (let i = 0; i <= 240; i++) { const t = D * i / 240; line.push(X(t).toFixed(1) + ',' + Y(valAt(ed.pts, t)).toFixed(1)); }
        const area = 'M' + X(0) + ',' + Y(0) + ' L' + line.join(' L') + ' L' + X(D) + ',' + Y(0) + ' Z';
        return '<svg class="x8-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" data-x8svg="1" tabindex="0" role="img" aria-label="' + esc(T('Muster-Editor')) + '">' + g
            + '<path d="' + area + '" class="x8-area"/><polyline points="' + line.join(' ') + '" class="x8-line"/>'
            + ed.pts.map((p, i) => '<circle cx="' + X(p.t) + '" cy="' + Y(p.v) + '" r="' + (i === ed.sel ? 8 : 6) + '" class="x8-pt' + (i === ed.sel ? ' on' : '') + '" data-pi="' + i + '"><title>' + p.t + ' s · ' + p.v + ' %</title></circle>').join('')
            + '<line class="x8-head" x1="0" x2="0" y1="' + PAD + '" y2="' + (H - PAD) + '" style="display:none"/></svg>';
    }
    function toyHtml() {
        const tls = (lab && lab.cfg && lab.cfg.timelines) || [], p = ed.pts[ed.sel] || ed.pts[0];
        return '<div class="nc-card ns-wide x8-ed" id="x8Toy"><h4>\uE03B ' + esc(T('Toy-Editor')) + ' <small class="muted">' + esc(T('Muster zeichnen – Punkte ziehen, Klick = neuer Punkt, Doppelklick = löschen')) + '</small></h4>'
            + '<div class="nc-row"><select data-x8c="load"><option value="">＋ ' + esc(T('Neues Muster')) + '</option>' + tls.map(z => '<option value="' + esc(z.id) + '"' + (z.id === ed.id ? ' selected' : '') + '>' + esc(z.name) + '</option>').join('') + '</select>'
            + '<input type="text" data-x8c="name" maxlength="30" value="' + esc(ed.name) + '" placeholder="' + esc(T('Name des Musters')) + '" style="flex:1">'
            + '<label class="check small"><input type="checkbox" data-x8c="loop"' + (ed.loop ? ' checked' : '') + '> \uE00D ' + esc(T('wiederholen')) + '</label>'
            + '<label class="check small"><input type="checkbox" data-x8c="snap"' + (ed.snap ? ' checked' : '') + '> ' + esc(T('am Raster einrasten')) + '</label></div>'
            + '<div class="x8-canvas">' + svgEd() + '</div>' + beatHtml()
            + '<div class="nc-row x8-pt-row"><b class="small">' + esc(T('Punkt')) + ' ' + (ed.sel + 1) + '/' + ed.pts.length + '</b>'
            + '<label class="small">\uE02A ' + esc(T('Zeit')) + ' <input type="number" step="0.5" min="0" max="600" data-x8c="pt_t" value="' + p.t + '" style="width:72px"> s</label>'
            + '<label class="small">\uE065 ' + esc(T('Stärke')) + ' <input type="number" step="5" min="0" max="100" data-x8c="pt_v" value="' + p.v + '" style="width:64px"> %</label>'
            + '<select data-x8c="pt_s">' + SHAPES.map(([k, l]) => '<option value="' + k + '"' + (p.s === k ? ' selected' : '') + '>' + esc(T(l)) + '</option>').join('') + '</select>'
            + '<button type="button" class="btn btn-sm" data-x8="pt_del" title="' + esc(T('Punkt löschen')) + '">\uE001</button><span style="flex:1"></span>'
            + '<button type="button" class="btn btn-sm" data-x8="undo"' + (undo.length ? '' : ' disabled') + '>↶ ' + esc(T('Rückgängig')) + '</button></div>'
            + '<details class="x8-fold"><summary>\uE071 ' + esc(T('Generatoren & Werkzeuge')) + '</summary>'
            + '<div class="nc-row"><span class="small">' + esc(T('Länge')) + '</span><input type="number" id="x8GL" min="2" max="600" value="16" style="width:64px"><span class="small">s · ' + esc(T('von')) + '</span><input type="number" id="x8GLo" min="0" max="100" value="10" style="width:56px">'
            + '<span class="small">' + esc(T('bis')) + '</span><input type="number" id="x8GHi" min="0" max="100" value="90" style="width:56px"><span class="small">%  ×</span><input type="number" id="x8GN" min="1" max="12" value="4" style="width:52px"></div>'
            + '<div class="nc-row">' + Object.entries(GEN_L).map(([k, l]) => '<button type="button" class="chip" data-x8="gen" data-g="' + k + '">' + esc(T(l)) + '</button>').join('') + '</div>'
            + '<div class="nc-row"><button type="button" class="chip" data-x8="tool" data-k="mirror">⇄ ' + esc(T('spiegeln')) + '</button><button type="button" class="chip" data-x8="tool" data-k="invert">⇅ ' + esc(T('umkehren')) + '</button>'
            + '<button type="button" class="chip" data-x8="tool" data-k="slow">\uE06D ' + esc(T('langsamer')) + '</button><button type="button" class="chip" data-x8="tool" data-k="fast">\uE06D ' + esc(T('schneller')) + '</button>'
            + '<button type="button" class="chip" data-x8="tool" data-k="soft">− ' + esc(T('schwächer')) + '</button><button type="button" class="chip" data-x8="tool" data-k="hard">＋ ' + esc(T('stärker')) + '</button>'
            + '<button type="button" class="chip" data-x8="tool" data-k="double">⧉ ' + esc(T('verdoppeln')) + '</button><button type="button" class="chip" data-x8="tool" data-k="smooth">\uE055 ' + esc(T('alles weich')) + '</button></div></details>'
            + '<div class="nc-row"><span class="small muted">' + ed.pts.length + '/60 ' + esc(T('Punkte')) + ' · ' + Math.round(dur() * 10) / 10 + ' s' + (ed.dirty ? ' · ' + esc(T('nicht gespeichert')) : '') + '</span><span style="flex:1"></span>'
            + '<button type="button" class="btn btn-sm" data-x8="test">▶ ' + esc(T('Am Spielzeug testen')) + '</button>'
            + (window.NexusKreativ ? '<button type="button" class="btn btn-sm" data-x8="virt" title="' + esc(T('Im Test-Modus: nur das virtuelle Spielzeug, echte Geräte bekommen keine Befehle')) + '">\uE06B ' + esc(T('Virtuell testen')) + '</button>' : '')
            + '<button type="button" class="btn btn-sm" data-x8="stop">\uE036 ' + esc(T('Stopp')) + '</button>'
            + (ed.id ? '<button type="button" class="btn btn-sm" data-x8="del">\uE001 ' + esc(T('Löschen')) + '</button>' : '')
            + '<button type="button" class="btn btn-sm btn-gold" data-x8="save">\uE000 ' + esc(T('Speichern')) + '</button></div></div>';
    }
    function beatHtml() {
        if (!KC) return '';
        return '<details class="x8-fold"' + (beat.on ? ' open' : '') + '><summary>\uE048 ' + esc(T('Am Musik-Takt ausrichten')) + (beat.on ? ' · ' + beat.bpm + ' BPM' : '') + '</summary>'
            + '<div class="nc-row"><label class="check small"><input type="checkbox" data-x8b="on"' + (beat.on ? ' checked' : '') + '> ' + esc(T('am Takt einrasten')) + '</label>'
            + '<label class="small">BPM <input type="number" min="30" max="300" step="0.1" data-x8b="bpm" value="' + beat.bpm + '" style="width:76px"></label>'
            + '<button type="button" class="btn btn-sm" data-x8="tap" title="' + esc(T('Im Takt mehrmals tippen')) + '">\uE010 ' + esc(T('Tippen')) + '</button>'
            + '<label class="small">' + esc(T('Versatz')) + ' <input type="number" min="0" max="5" step="0.01" data-x8b="off" value="' + beat.off + '" style="width:72px"> s</label>'
            + '<select data-x8b="div" aria-label="' + esc(T('Unterteilung')) + '">' + [[1, '♩ ' + T('Schläge')], [2, '♪ ' + T('Halbe Schläge')], [4, '♬ ' + T('Viertel-Schläge')]].map(([k, l]) => '<option value="' + k + '"' + (+beat.div === k ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-x8="beat_all">⇥ ' + esc(T('Alle Punkte auf den Takt ziehen')) + '</button>'
            + '<label class="btn btn-sm">\uE04C ' + esc(T('Takt aus Audiodatei')) + '<input type="file" accept="audio/*" data-x8f="audio" hidden></label>'
            + '<span class="small muted" aria-live="polite">' + esc(beatMsg || T('Die Datei bleibt auf diesem PC – sie wird nur hier ausgewertet.')) + '</span></div></details>';
    }
    /** 🎧 Takt aus einer lokalen Datei: Tiefen (Tiefpass 150 Hz) → Energie → Einsätze (Takt-Detektor der Musik-Visualisierung) → Tempo */
    async function detectBeat(file) {
        if (!file || file.size > 80 * 1024 * 1024) throw new Error(T('Datei zu groß (höchstens 80 MB).'));
        const AC = window.AudioContext || window.webkitAudioContext, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!AC || !OAC) throw new Error(T('Audio wird hier nicht unterstützt.'));
        const ctx = new AC();
        let buf; try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } finally { try { ctx.close(); } catch (e) { /* egal */ } }
        const secs = Math.min(buf.duration, 90), sr = buf.sampleRate, off = new OAC(1, Math.ceil(secs * sr), sr);
        const src = off.createBufferSource(); src.buffer = buf;
        const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 150;
        src.connect(lp); lp.connect(off.destination); src.start(0);
        const out = await off.startRendering(), frame = 1024;
        const on = KC.onsetsFromEnergy(KC.frameEnergy(out.getChannelData(0), frame), frame / sr, window.NexusCapCore && window.NexusCapCore.BeatDetector);
        const r = KC.estimateBpm(on);
        if (!r) throw new Error(T('Kein klarer Takt gefunden – BPM von Hand eintragen oder tippen.'));
        return { bpm: r.bpm, off: KC.beatPhase(on, r.bpm), conf: r.confidence };
    }
    // ---------------- Lust-Editor ----------------
    let lx = null;   // Entwurf; null = aus der Einstellung
    const LX_DEF = { rise_s: 150, fall_s: 240, restart: 35, cool_s: 20, min_out: 8, stages: [] };
    const STAGE_TPL = [{ at: 30, name: 'warm', emoji: '🌡', chat: '', param: '', notify: false, cap: 100 }, { at: 60, name: 'heiß', emoji: '🔥', chat: '', param: '', notify: false, cap: 100 }, { at: 85, name: 'kurz davor', emoji: '💥', chat: '', param: '', notify: true, cap: 100 }];
    function lustSvg(c) {
        // Vorschau: 60 % der Zeit volle Stärke, danach Ruhe – mit Höhepunkt/Neustart
        const total = Math.max(60, Math.round(c.rise_s * 1.6 + c.fall_s * 0.6)), w = W, h = 150, P = 20, pts = []; let v = 0, at = -1e9;
        for (let s = 0; s <= total; s++) {
            const on = s < total * 0.62;
            v = on ? Math.min(1, v + 1 / c.rise_s) : Math.max(0, v - 1 / c.fall_s);
            if (v >= 1 && s - at > c.cool_s) { at = s; pts.push([s, 1]); v = c.restart / 100; }
            pts.push([s, v]);
        }
        const X = s => P + s / total * (w - P * 2), Y = x => h - P - x * (h - P * 2);
        return '<svg class="x8-svg x8-lsvg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">'
            + (c.stages || []).map(s => '<line class="x8-stage" x1="' + P + '" x2="' + (w - P) + '" y1="' + Y(s.at / 100) + '" y2="' + Y(s.at / 100) + '"/><text class="x8-lbl" x="' + (w - P - 120) + '" y="' + (Y(s.at / 100) - 3) + '">' + esc((s.emoji || '') + ' ' + s.name + ' · ' + s.at + ' %') + '</text>').join('')
            + '<line class="x8-grid" x1="' + X(total * 0.62) + '" x2="' + X(total * 0.62) + '" y1="' + P + '" y2="' + (h - P) + '"/><text class="x8-lbl" x="' + (X(total * 0.62) + 4) + '" y="' + (P + 10) + '">' + esc(T('Spielzeug aus')) + '</text>'
            + '<polyline class="x8-line pink" points="' + pts.map(([s, x]) => X(s).toFixed(1) + ',' + Y(x).toFixed(1)).join(' ') + '"/>'
            + '<text class="x8-lbl" x="' + P + '" y="' + (h - 4) + '">0</text><text class="x8-lbl" x="' + (w - P - 40) + '" y="' + (h - 4) + '">' + Math.round(total / 60 * 10) / 10 + ' min</text></svg>';
    }
    function lustHtml(t) {
        const cfgX = Object.assign({}, LX_DEF, (t && t.cfg && t.cfg.lustx) || {}), c = lx || JSON.parse(JSON.stringify(cfgX)), L = (t && t.lust) || {};
        lx = c;
        const num = (k, lo, hi, step, unit, label) => '<label class="x8-num"><span>' + esc(T(label)) + '</span><input type="number" min="' + lo + '" max="' + hi + '" step="' + step + '" value="' + c[k] + '" data-x8l="' + k + '"><small>' + unit + '</small></label>';
        return '<div class="nc-card ns-wide x8-ed" id="x8Lust"><h4>\uE02F ' + esc(T('Lust-Editor')) + ' <small class="muted">' + esc(T('Wie die Lust steigt, abklingt und was bei jeder Stufe passiert')) + '</small></h4>'
            + '<div class="x8-lnow"><b>' + (L.v || 0) + ' %</b>' + (L.stage ? '<span class="vx-pill">' + esc((L.stage.emoji || '') + ' ' + L.stage.name) + '</span>' : '') + (L.ext ? '<span class="small muted">' + esc(T('kommt gerade vom Avatar (PCS)')) + '</span>' : '') + '</div>'
            + '<div class="x8-nums">' + num('rise_s', 20, 1800, 10, 's', 'Bis zum Höhepunkt bei voller Stärke') + num('fall_s', 20, 3600, 10, 's', 'Abklingen von 100 auf 0') + num('restart', 0, 90, 5, '%', 'Neustart nach dem Höhepunkt')
            + num('cool_s', 5, 600, 5, 's', 'Pause zwischen Höhepunkten') + num('min_out', 0, 50, 1, '%', 'Zählt ab Spielzeug-Stärke') + '</div>'
            + lustSvg(c)
            + '<h5>' + esc(T('Stufen')) + ' <small class="muted">(' + c.stages.length + '/8)</small></h5>'
            + (c.stages.length ? '<div class="x8-stages">' + c.stages.map((s, i) => '<div class="x8-st">'
                + '<input type="number" min="5" max="99" value="' + s.at + '" data-x8s="at" data-i="' + i + '" title="' + esc(T('ab Lust in %')) + '" style="width:58px"><span class="small">%</span>'
                + '<input type="text" maxlength="8" value="' + esc(s.emoji) + '" data-x8s="emoji" data-i="' + i + '" style="width:44px" placeholder="🔥">'
                + '<input type="text" maxlength="24" value="' + esc(s.name) + '" data-x8s="name" data-i="' + i + '" style="width:120px" placeholder="' + esc(T('Name')) + '">'
                + '<input type="text" maxlength="144" value="' + esc(s.chat) + '" data-x8s="chat" data-i="' + i + '" style="flex:1;min-width:140px" placeholder="' + esc(T('Chatbox-Text (leer = nichts)')) + '">'
                + '<input type="text" maxlength="80" value="' + esc(s.param) + '" data-x8s="param" data-i="' + i + '" style="width:130px" placeholder="' + esc(T('Avatar-Parameter')) + '">'
                + '<label class="small" title="' + esc(T('Höchststärke in dieser Stufe')) + '">\uE065 max. <input type="number" min="5" max="100" step="5" value="' + s.cap + '" data-x8s="cap" data-i="' + i + '" style="width:58px">%</label>'
                + '<label class="check small"><input type="checkbox" data-x8s="notify" data-i="' + i + '"' + (s.notify ? ' checked' : '') + '> \uE030</label>'
                + '<button type="button" class="nc-x" data-x8="st_del" data-i="' + i + '" title="' + esc(T('Entfernen')) + '">✕</button></div>').join('') + '</div>'
                : '<p class="small muted">' + esc(T('Noch keine Stufen – z. B. „warm“ ab 30 %, „heiß“ ab 60 %, „kurz davor“ ab 85 %.')) + '</p>')
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-x8="st_add"' + (c.stages.length >= 8 ? ' disabled' : '') + '>＋ ' + esc(T('Stufe')) + '</button>'
            + (c.stages.length ? '' : '<button type="button" class="btn btn-sm" data-x8="st_tpl">\uE071 ' + esc(T('Vorschlag einsetzen')) + '</button>')
            + '<span style="flex:1"></span><span class="small muted">' + esc(T('Chatbox und Parameter nie im Privat-Modus. Höchststärke kann nur senken.')) + '</span>'
            + '<button type="button" class="btn btn-sm" data-x8="lx_reset">' + esc(T('Standard')) + '</button><button type="button" class="btn btn-sm btn-gold" data-x8="lx_save">\uE000 ' + esc(T('Speichern')) + '</button></div></div>';
    }
    function html(t, render) {
        rerender = render;
        if (!lab) loadLab();
        setTimeout(mount, 0);
        return '<div class="nc-grid">' + toyHtml() + lustHtml(t) + '</div>';
    }
    // ---------------- Ziehen der Punkte (eigene Handler, damit die Seite beim Ziehen nicht neu gezeichnet wird) ----------------
    function redrawSvg() { const c = document.querySelector('#x8Toy .x8-canvas'); if (c) { c.innerHTML = svgEd(); bindSvg(); } syncPtRow(); }
    function syncPtRow() {
        const p = ed.pts[ed.sel]; if (!p) return;
        const q = k => document.querySelector('#x8Toy [data-x8c="' + k + '"]');
        if (q('pt_t') && document.activeElement !== q('pt_t')) q('pt_t').value = p.t;
        if (q('pt_v') && document.activeElement !== q('pt_v')) q('pt_v').value = p.v;
        if (q('pt_s')) q('pt_s').value = p.s;
        const b = document.querySelector('#x8Toy .x8-pt-row b'); if (b) b.textContent = T('Punkt') + ' ' + (ed.sel + 1) + '/' + ed.pts.length;
    }
    function toData(svg, ev) {
        const r = svg.getBoundingClientRect(), D = dur();
        const fx = (ev.clientX - r.left) / r.width * W, fy = (ev.clientY - r.top) / r.height * H;
        let t = (fx - PAD) / (W - PAD * 2) * D, v = (H - PAD - fy) / (H - PAD * 2) * 100;
        if (beat.on && KC) t = KC.snapToBeat(t, beat.bpm, beat.off, beat.div); else if (ed.snap) t = Math.round(t * 2) / 2;
        if (ed.snap) v = Math.round(v / 5) * 5;
        return { t: Math.max(0, Math.min(600, t)), v: Math.max(0, Math.min(100, v)) };
    }
    function bindSvg() {
        const svg = document.querySelector('#x8Toy svg[data-x8svg]'); if (!svg || svg.dataset.b) return;
        svg.dataset.b = '1';
        let drag = -1, moved = false;
        svg.addEventListener('pointerdown', ev => {
            const c = ev.target.closest('[data-pi]');
            if (c) { drag = +c.dataset.pi; ed.sel = drag; moved = false; push(); svg.setPointerCapture(ev.pointerId); redrawSvg(); return; }
            const d = toData(svg, ev);
            if (ed.pts.length >= 60) return toast(T('Höchstens 60 Punkte.'), true);
            push(); ed.pts.push({ t: d.t, v: d.v, s: 'lin' }); clampPts(); ed.sel = ed.pts.findIndex(p => Math.abs(p.t - Math.round(d.t * 10) / 10) < 0.06); if (ed.sel < 0) ed.sel = 0; redrawSvg();
        });
        svg.addEventListener('pointermove', ev => {
            if (drag < 0) return;
            const d = toData(svg, ev), p = ed.pts[drag]; if (!p) return;
            const prev = ed.pts[drag - 1], next = ed.pts[drag + 1];
            // Zeit nur zwischen den Nachbarn (letzter Punkt darf die Länge verändern, erster bleibt bei 0)
            p.t = drag === 0 ? 0 : Math.max(prev ? prev.t + 0.1 : 0, next ? Math.min(next.t - 0.1, d.t) : d.t);
            p.v = Math.round(d.v); moved = true;
            const c = document.querySelector('#x8Toy .x8-canvas'); if (c) { c.innerHTML = svgEd(); } const s2 = document.querySelector('#x8Toy svg[data-x8svg]'); if (s2) { s2.dataset.b = '1'; s2.setPointerCapture && s2.setPointerCapture(ev.pointerId); rebindDrag(s2); }
            syncPtRow();
        });
        const end = () => { if (drag >= 0) { drag = -1; if (!moved) undo.pop(); clampPts(); redrawSvg(); } };
        svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
        svg.addEventListener('dblclick', ev => { const c = ev.target.closest('[data-pi]'); if (c) delPoint(+c.dataset.pi); });
        svg.addEventListener('keydown', ev => {
            const p = ed.pts[ed.sel]; if (!p) return;
            const k = ev.key, big = ev.shiftKey ? 10 : 1;
            if (k === 'Delete' || k === 'Backspace') { ev.preventDefault(); return delPoint(ed.sel); }
            if (k === 'ArrowUp' || k === 'ArrowDown') { ev.preventDefault(); push(); p.v = Math.max(0, Math.min(100, p.v + (k === 'ArrowUp' ? 5 : -5) * (ev.shiftKey ? 2 : 1))); redrawSvg(); }
            if (k === 'ArrowLeft' || k === 'ArrowRight') { ev.preventDefault(); if (ev.altKey) { push(); p.t = Math.max(0, p.t + (k === 'ArrowRight' ? 0.5 : -0.5) * big); clampPts(); } else ed.sel = Math.max(0, Math.min(ed.pts.length - 1, ed.sel + (k === 'ArrowRight' ? 1 : -1))); redrawSvg(); }
            if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === 'z') { ev.preventDefault(); doUndo(); }
        });
        // Ziehen geht beim Neuzeichnen auf das neue SVG über
        function rebindDrag(n) {
            n.addEventListener('pointermove', ev => svg.dispatchEvent(new PointerEvent('pointermove', ev)));
            n.addEventListener('pointerup', ev => svg.dispatchEvent(new PointerEvent('pointerup', ev)));
        }
    }
    function delPoint(i) { if (ed.pts.length <= 2) return toast(T('Mindestens 2 Punkte.'), true); push(); ed.pts.splice(i, 1); if (i === 0) ed.pts[0].t = 0; ed.sel = Math.max(0, i - 1); clampPts(); redrawSvg(); }
    function doUndo() { const u = undo.pop(); if (!u) return; ed.pts = JSON.parse(u); clampPts(); redrawSvg(); }
    function mount() { bindSvg(); }
    function startHead(seconds) {
        clearInterval(play && play.timer);
        const t0 = Date.now(), D = dur();
        play = { timer: setInterval(() => {
            const head = document.querySelector('#x8Toy .x8-head'); if (!head) return;
            const el = (Date.now() - t0) / 1000; if (el > seconds) { head.style.display = 'none'; clearInterval(play.timer); return; }
            const x = ed.loop ? el % D : Math.min(el, D), X = PAD + x / D * (W - PAD * 2);
            head.setAttribute('x1', X); head.setAttribute('x2', X); head.style.display = '';
        }, 80) };
    }
    const toTl = () => ({ id: ed.id || 'e' + Date.now().toString(36).slice(-6), name: ed.name || T('Eigenes Muster'), points: ed.pts.map(p => ({ t: p.t, v: p.v, s: p.s })), loop: ed.loop });
    function saveTl(then) {
        const tl = toTl(), list = ((lab && lab.cfg && lab.cfg.timelines) || []).filter(z => z.id !== tl.id).concat([tl]);
        return api('toys_lab_cfg', { timelines: JSON.stringify(list) }).then(d => { lab = d; ed.id = tl.id; ed.dirty = false; if (then) return then(tl); toast(T('Muster gespeichert – läuft jetzt überall als „') + tl.name + '“.'); if (rerender) rerender(); });
    }
    // ---------------- Klicks/Änderungen (von der 18+-Seite durchgereicht) ----------------
    function onClick(e, render) {
        const b = e.target.closest('[data-x8]'); if (!b) return !!e.target.closest('#x8Toy svg');
        rerender = render;
        const a = b.dataset.x8;
        if (a === 'undo') { doUndo(); return true; }
        if (a === 'pt_del') { delPoint(ed.sel); return true; }
        if (a === 'tap' && KC) { const n = Date.now(); if (taps.length && n - taps[taps.length - 1] > 2000) taps = []; taps.push(n); const b2 = KC.tapBpm(taps); if (b2) { beat.bpm = b2; beat.on = true; beatSave(); const i = document.querySelector('#x8Toy [data-x8b="bpm"]'); if (i) i.value = b2; redrawSvg(); } return true; }
        if (a === 'beat_all' && KC) { push(); ed.pts = ed.pts.map((p, i) => ({ t: i === 0 ? 0 : KC.snapToBeat(p.t, beat.bpm, beat.off, beat.div), v: p.v, s: p.s })); clampPts(); render(); return true; }
        if (a === 'virt') { api('nsfwk_virt_play', { kind: 'points', name: ed.name, loop: ed.loop ? '1' : '0', points: JSON.stringify(ed.pts.map(p => [p.t, p.v, p.s])) }).then(d => { toast(d.msg || T('Test läuft.')); startHead(Math.min(300, Math.max(10, Math.round(dur() * (ed.loop ? 3 : 1))))); }).catch(fail); return true; }
        if (a === 'gen') {
            const L = Math.max(2, Math.min(600, Number(document.getElementById('x8GL').value) || 16)), lo = Number(document.getElementById('x8GLo').value) || 0, hi = Number(document.getElementById('x8GHi').value) || 90, n = Math.max(1, Math.min(12, Number(document.getElementById('x8GN').value) || 4));
            push(); ed.pts = GEN[b.dataset.g](L, Math.min(lo, hi), Math.max(lo, hi), n); ed.sel = 0; clampPts(); render(); return true;
        }
        if (a === 'tool') {
            const k = b.dataset.k, D = dur(); push();
            if (k === 'mirror') ed.pts = ed.pts.map(p => ({ t: D - p.t, v: p.v, s: p.s })).reverse();
            if (k === 'invert') ed.pts = ed.pts.map(p => ({ t: p.t, v: 100 - p.v, s: p.s }));
            if (k === 'slow' || k === 'fast') { const f = k === 'slow' ? 1.25 : 0.8; ed.pts = ed.pts.map(p => ({ t: p.t * f, v: p.v, s: p.s })); }
            if (k === 'soft' || k === 'hard') { const f = k === 'soft' ? 0.85 : 1.15; ed.pts = ed.pts.map(p => ({ t: p.t, v: p.v * f, s: p.s })); }
            if (k === 'double') { if (ed.pts.length * 2 > 60) { undo.pop(); toast(T('Höchstens 60 Punkte.'), true); return true; } ed.pts = ed.pts.concat(ed.pts.slice(1).map(p => ({ t: p.t + D, v: p.v, s: p.s }))); }
            if (k === 'smooth') ed.pts = ed.pts.map(p => ({ t: p.t, v: p.v, s: 'ease' }));
            clampPts(); render(); return true;
        }
        if (a === 'save') { saveTl().catch(fail); return true; }
        if (a === 'test') {
            saveTl(tl => api('toys_pattern', { id: 't:' + tl.id, strength: 100, speed: 1, seconds: Math.min(300, Math.max(10, Math.round(dur() * (ed.loop ? 3 : 1)))) })
                .then(d => { toast(d.msg || T('Test läuft.')); if (rerender) rerender(); setTimeout(() => startHead(Math.min(300, Math.max(10, Math.round(dur() * (ed.loop ? 3 : 1))))), 120); })).catch(fail);
            return true;
        }
        if (a === 'stop') { clearInterval(play && play.timer); api('toys_pattern_stop', {}).then(d => toast(d.msg || T('Gestoppt.'))).catch(fail); return true; }
        if (a === 'del') { (async () => {
            if (!(await UI.confirmAsk(T('Muster löschen?')))) return true;
            const list = ((lab && lab.cfg && lab.cfg.timelines) || []).filter(z => z.id !== ed.id);
            api('toys_lab_cfg', { timelines: JSON.stringify(list) }).then(d => { lab = d; ed.id = ''; ed.name = ''; ed.dirty = false; render(); }).catch(fail); return true;
        })(); return true; }
        // Lust-Editor
        if (a === 'st_add') { lx.stages.push({ at: Math.min(99, ((lx.stages[lx.stages.length - 1] || {}).at || 20) + 15), name: T('Stufe'), emoji: '', chat: '', param: '', notify: false, cap: 100 }); render(); return true; }
        if (a === 'st_tpl') { lx.stages = STAGE_TPL.map(s => Object.assign({}, s, { name: T(s.name) })); render(); return true; }
        if (a === 'st_del') { lx.stages.splice(+b.dataset.i, 1); render(); return true; }
        if (a === 'lx_reset') { lx = JSON.parse(JSON.stringify(LX_DEF)); render(); return true; }
        if (a === 'lx_save') {
            const o = Object.assign({}, lx); o.stages = JSON.stringify(lx.stages);
            api('toys_cfg', { lustx: JSON.stringify(o) }).then(d => { lx = null; toast(T('Lust-Editor gespeichert.')); if (window.NexusUI && rerender) { rerender(); } }).catch(fail); return true;
        }
        return false;
    }
    function onChange(e, render) {
        const el = e.target; rerender = render;
        const c = el.dataset.x8c;
        if (el.dataset.x8b) { const k = el.dataset.x8b; if (k === 'on') beat.on = el.checked; else if (k === 'div') beat.div = +el.value || 1; else if (k === 'bpm') beat.bpm = KC ? KC.clampBpm(el.value) : 120; else beat.off = Math.max(0, Math.min(5, Number(el.value) || 0)); beatSave(); redrawSvg(); return true; }
        if (el.dataset.x8f === 'audio' && el.files && el.files[0]) { beatMsg = T('Werte aus …'); render(); detectBeat(el.files[0]).then(r => { beat = Object.assign(beat, { bpm: r.bpm, off: r.off, on: true }); beatSave(); beatMsg = '\uE048 ' + r.bpm + ' BPM (' + Math.round(r.conf * 100) + ' %)'; render(); }).catch(x => { beatMsg = ''; fail(x); render(); }); return true; }
        if (c) {
            const p = ed.pts[ed.sel];
            if (c === 'load') {
                const tl = ((lab && lab.cfg && lab.cfg.timelines) || []).find(z => z.id === el.value);
                if (tl) ed = Object.assign(ed, { id: tl.id, name: tl.name, loop: tl.loop !== false, pts: tl.points.map(q => ({ t: q.t, v: q.v, s: q.s || 'lin' })), sel: 0, dirty: false });
                else ed = Object.assign(ed, { id: '', name: '', loop: true, pts: [{ t: 0, v: 0, s: 'lin' }, { t: 5, v: 60, s: 'ease' }, { t: 10, v: 0, s: 'lin' }], sel: 0, dirty: false });
                undo = []; render(); return true;
            }
            if (c === 'name') { ed.name = el.value; ed.dirty = true; return true; }
            if (c === 'loop') { ed.loop = el.checked; ed.dirty = true; return true; }
            if (c === 'snap') { ed.snap = el.checked; return true; }
            if (p && (c === 'pt_t' || c === 'pt_v' || c === 'pt_s')) { push(); if (c === 'pt_t') p.t = ed.sel === 0 ? 0 : Number(el.value) || 0; if (c === 'pt_v') p.v = Number(el.value) || 0; if (c === 'pt_s') p.s = el.value; const keep = p; clampPts(); ed.sel = Math.max(0, ed.pts.indexOf(ed.pts.find(q => q.t === Math.round(keep.t * 10) / 10)) ); redrawSvg(); return true; }
            return true;
        }
        if (el.dataset.x8l) { lx[el.dataset.x8l] = Number(el.value) || 0; const s = document.querySelector('#x8Lust .x8-lsvg'); if (s) s.outerHTML = lustSvg(lx); return true; }
        if (el.dataset.x8s) { const s = lx.stages[+el.dataset.i]; if (!s) return true; const k = el.dataset.x8s; s[k] = el.type === 'checkbox' ? el.checked : (k === 'at' || k === 'cap') ? Number(el.value) || 0 : el.value; if (k === 'at') { const g = document.querySelector('#x8Lust .x8-lsvg'); if (g) g.outerHTML = lustSvg(lx); } return true; }
        return false;
    }
    /** 9.3: ein Zeitleisten-Muster (z. B. aus einer Aufnahme) zum Nachbearbeiten öffnen */
    function open(tl) {
        if (!tl || !Array.isArray(tl.points)) return;
        ed = Object.assign(ed, { id: tl.id || '', name: tl.name || '', loop: tl.loop !== false, pts: tl.points.map(q => ({ t: q.t, v: q.v, s: q.s || 'lin' })), sel: 0, dirty: false });
        undo = []; lab = null;
    }
    window.NexusNsfw8 = { html, onClick, onChange, onInput: () => false, open, reload: () => { lab = null; lx = null; } };
})();
