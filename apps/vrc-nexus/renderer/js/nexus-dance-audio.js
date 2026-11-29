'use strict';
/* VRC Nexus – 9.5.1 Tanz-Studio: Musik-Uhr und zwei Ausgänge (Renderer, Web Audio, kein Netzwerk).
 *
 * Eine lokale Musik-Datei wird mit decodeAudioData entschlüsselt und läuft durch EINEN Graphen mit zwei Ausgängen:
 *   (a) Mithören: auf dem Gerät aus den Audio-Einstellungen (oder eigenes Gerät), eigene Lautstärke;
 *   (b) zweiter Ausgang: MediaStreamDestination → <audio>.setSinkId(Gerät, z. B. virtuelles Audiokabel), eigene Lautstärke,
 *       optional mit eigener Stimme (Mikrofon) – die Stimme geht NUR auf (b).
 * Versatz −500…+500 ms: plus = (b) später (DelayNode), minus = stattdessen (a) später.
 * Die Musik-Uhr (AudioContext-Zeit) ist der Taktgeber: `time` wird daraus berechnet, onTick feuert ~10 Hz (die Seite leitet das als dance_clock weiter).
 * stop() ist synchron: beide Ausgänge sofort stumm, Graph abgebaut, Mikrofon freigegeben (auch Panik/Stopp-Knopf).
 *
 * Lautstärken: 0–100 (Prozent, wie in den Einstellungen). Tempo über playbackRate – dabei ändert sich auch die Tonhöhe (Hinweis TEMPO_HINT).
 * Einstellungen werden unter dance.audio.* über die vorhandene Einstellungs-Schnittstelle (tools_settings_save) gespeichert.
 * Läuft im Renderer (window.NexusDanceAudio) und in Node (require → create(deps) mit Attrappen für Tests). Eigener Code. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NexusDanceAudio = factory().auto(root);
}(typeof self !== 'undefined' ? self : this, function () {
    const TICK_MS = 100, MAX_OFFSET = 500, MAX_BYTES = 400 * 1024 * 1024;
    const HINTS = {
        cable: 'Damit andere die Musik hören: virtuelles Audiokabel (z. B. VB-CABLE) installieren, hier als zweiten Ausgang wählen und in VRChat als Mikrofon einstellen.',
        speech: 'Das VRChat-Mikrofon ist auf Sprache optimiert – Musik klingt dort dünner und leiser als im Mithören.',
        rights: 'Die Rechte an der Musik liegen bei dir: Spiele nur Musik ab, die du abspielen und anderen vorspielen darfst.',
        tempo: 'Das Tempo ändert auch die Tonhöhe (Schneller = höher, langsamer = tiefer).'
    };
    const TEMPO_HINT = HINTS.tempo;
    const clamp = (v, lo, hi, d) => { v = Number(v); if (!isFinite(v)) v = d; return Math.max(lo, Math.min(hi, v)); };
    const pct = (v, d) => clamp(v, 0, 100, d);
    const gainOf = p => pct(p, 0) / 100;
    /** Versatz → Verzögerung in Sekunden je Ausgang: plus = zweiter Ausgang später, minus = Mithören später */
    function splitOffset(ms) { const o = clamp(Math.round(Number(ms)), -MAX_OFFSET, MAX_OFFSET, 0); return { out: o > 0 ? o / 1000 : 0, mon: o < 0 ? -o / 1000 : 0, ms: o }; }
    const flag = v => v === true || v === 1 || v === 'on' || v === '1' || v === 'true';

    function create(D) {
        D = D || {};
        const AC = D.AudioContext;
        const md = D.mediaDevices || null;
        const setI = D.setInterval || setInterval, clrI = D.clearInterval || clearInterval;
        const st = { monVol: 70, outVol: 100, offsetMs: 0, voiceOn: false, micVol: 100, micId: '', micLabel: '', echo: true, noise: true, monId: '', monLabel: '', outId: '', outLabel: '', rate: 1 };
        let ctx = null, buffer = null, fileName = '';
        let g = null;                 // Graph: { bus, monDelay, monGain, outDelay, outGain, micGain, outDest, outEl, monDest?, monEl?, mic? }
        let src = null, playing = false, pos = 0, anchorCtx = 0, anchorPos = 0, gen = 0, timer = null, synced = false, saveTimer = null, pending = {};
        const tickCbs = [], errCbs = [];

        const duration = () => buffer ? buffer.duration : 0;
        function time() {
            if (!playing || !ctx) return pos;
            return Math.max(0, Math.min(duration(), anchorPos + (ctx.currentTime - anchorCtx) * st.rate));
        }
        function snap() { return { t: time(), playing, rate: st.rate, duration: duration(), ended: false }; }
        function emit(extra) { const s = Object.assign(snap(), extra || {}); tickCbs.slice().forEach(cb => { try { cb(s); } catch (e) { /* egal */ } }); }
        function fail(msg) { errCbs.slice().forEach(cb => { try { cb(msg); } catch (e) { /* egal */ } }); }

        // ---- Einstellungen (dance.audio.*) ----
        function syncFromSettings() {
            if (synced) return; synced = true;
            const s = (D.settings && D.settings()) || {};
            const k = n => s['dance.audio.' + n];
            if (k('mon_volume') !== undefined) st.monVol = pct(k('mon_volume'), 70);
            if (k('out_volume') !== undefined) st.outVol = pct(k('out_volume'), 100);
            if (k('offset_ms') !== undefined) st.offsetMs = splitOffset(k('offset_ms')).ms;
            if (k('voice_on') !== undefined) st.voiceOn = flag(k('voice_on'));
            if (k('voice_volume') !== undefined) st.micVol = pct(k('voice_volume'), 100);
            if (k('echo') !== undefined) st.echo = k('echo') !== 'off';
            if (k('noise') !== undefined) st.noise = k('noise') !== 'off';
            for (const [a, b] of [['mon_id', 'monId'], ['mon_label', 'monLabel'], ['out_id', 'outId'], ['out_label', 'outLabel'], ['mic_id', 'micId'], ['mic_label', 'micLabel']]) if (typeof k(a) === 'string') st[b] = k(a);
        }
        function persist(part) {
            Object.assign(pending, part);
            if (!D.save) return;
            if (saveTimer) (D.clearTimeout || clearTimeout)(saveTimer);
            saveTimer = (D.setTimeout || setTimeout)(() => {
                const o = {}; for (const [k, v] of Object.entries(pending)) o['dance.audio.' + k] = v; pending = {}; saveTimer = null;
                try { const r = D.save(o); if (r && r.catch) r.catch(() => {}); } catch (e) { /* egal */ }
            }, 400);
        }

        // ---- Geräte ----
        async function devices(ask) {
            if (!md || !md.enumerateDevices) return { inputs: [], outputs: [], hints: HINTS };
            let list = await md.enumerateDevices().catch(() => []);
            if (ask && list.length && !list.some(d => d.label) && md.getUserMedia) {   // Namen gibt es erst nach einer Mikrofon-Freigabe
                try { const s = await md.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); list = await md.enumerateDevices(); } catch (e) { /* ohne Freigabe: ohne Namen */ }
            }
            const map = kind => list.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications').map(d => ({ id: d.deviceId, label: d.label || '' }));
            return { inputs: map('audioinput'), outputs: map('audiooutput'), hints: HINTS };
        }
        /** Gerät in der aktuellen Liste wiederfinden (ID, sonst Name) → deviceId oder '' (Systemstandard) */
        async function resolveSink(id, label) {
            if (!id) return '';
            const l = (await devices(false)).outputs;
            if (!l.length || l.some(d => d.id === id)) return id;
            const same = label && l.find(d => d.label === label);
            return same ? same.id : '';
        }
        function globalOut() { const s = (D.settings && D.settings()) || {}; return { id: String(s['audio.out_id'] || ''), label: String(s['audio.out_label'] || '') }; }
        async function applySinks() {
            if (!g) return;
            const mon = st.monId ? { id: st.monId, label: st.monLabel } : globalOut();
            const outId = await resolveSink(st.outId, st.outLabel), monId = await resolveSink(mon.id, mon.label);
            if (!g) return;
            try { if (g.monEl) await g.monEl.setSinkId(monId); else if (ctx && ctx.setSinkId) await ctx.setSinkId(monId); } catch (e) { fail('Mithör-Gerät nicht erreichbar – Systemstandard wird genutzt.'); }
            try { if (g.outEl && g.outEl.setSinkId) await g.outEl.setSinkId(outId); else if (st.outId) fail('Dieser Ausgang kann kein Gerät wählen – der zweite Ausgang läuft auf dem Standardgerät.'); } catch (e) { fail('Zweiter Ausgang (Gerät) nicht erreichbar – Systemstandard wird genutzt.'); }
        }

        // ---- Graph ----
        function setGain(param, v) {
            if (!param) return;
            if (ctx && param.setTargetAtTime) { try { param.cancelScheduledValues(ctx.currentTime); } catch (e) { /* egal */ } param.setTargetAtTime(v, ctx.currentTime, 0.015); } else param.value = v;
        }
        function applyGains() {
            if (!g) return;
            setGain(g.monGain.gain, gainOf(st.monVol)); setGain(g.outGain.gain, gainOf(st.outVol));
            setGain(g.micGain.gain, st.voiceOn ? gainOf(st.micVol) : 0);
        }
        function applyDelays() { if (!g) return; const d = splitOffset(st.offsetMs); g.outDelay.delayTime.value = d.out; g.monDelay.delayTime.value = d.mon; }
        function buildGraph() {
            if (g) return;
            const bus = ctx.createGain(), monDelay = ctx.createDelay(1), monGain = ctx.createGain(), outDelay = ctx.createDelay(1), outGain = ctx.createGain(), micGain = ctx.createGain();
            const outDest = ctx.createMediaStreamDestination();
            monGain.gain.value = 0; outGain.gain.value = 0; micGain.gain.value = 0;
            bus.connect(monDelay); monDelay.connect(monGain);
            bus.connect(outDelay); outDelay.connect(outGain); outGain.connect(outDest); micGain.connect(outDest);
            g = { bus, monDelay, monGain, outDelay, outGain, micGain, outDest, outEl: null, monDest: null, monEl: null, mic: null };
            if (ctx.setSinkId) monGain.connect(ctx.destination);                  // Mithören: ganzer Kontext auf dem gewählten Gerät
            else if (D.createAudio) {                                             // Ersatzweg: eigener Strom + <audio>
                g.monDest = ctx.createMediaStreamDestination(); monGain.connect(g.monDest);
                g.monEl = D.createAudio(); g.monEl.srcObject = g.monDest.stream; const p = g.monEl.play(); if (p && p.catch) p.catch(() => {});
            } else monGain.connect(ctx.destination);
            if (D.createAudio) { g.outEl = D.createAudio(); g.outEl.srcObject = outDest.stream; const p = g.outEl.play(); if (p && p.catch) p.catch(() => {}); }
            applyDelays(); applyGains();
        }
        function releaseMic() {
            if (!g || !g.mic) return;
            const m = g.mic; g.mic = null;
            try { m.node.disconnect(); } catch (e) { /* egal */ }
            try { m.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* egal */ }
        }
        async function openMic() {
            if (!g || g.mic || !st.voiceOn) return;
            const my = gen, gg = g;
            const opts = { echoCancellation: st.echo, noiseSuppression: st.noise };
            let stream;
            try {
                if (D.openMic) stream = await D.openMic(st.micId, st.micLabel, opts);
                else if (md && md.getUserMedia) stream = await md.getUserMedia({ audio: Object.assign(st.micId ? { deviceId: { exact: st.micId } } : {}, opts) });
                else throw new Error('kein Mikrofon');
            } catch (e) { fail('Mikrofon konnte nicht geöffnet werden – Stimme bleibt aus.'); return; }
            if (my !== gen || g !== gg || !st.voiceOn || g.mic) { try { stream.getTracks().forEach(t => t.stop()); } catch (e) { /* egal */ } return; }   // inzwischen gestoppt/abgeschaltet
            const node = ctx.createMediaStreamSource(stream); node.connect(g.micGain);
            g.mic = { stream, node };
        }
        function killSource() {
            if (!src) return;
            const s = src; src = null; s.onended = null;
            try { s.stop(); } catch (e) { /* egal */ } try { s.disconnect(); } catch (e) { /* egal */ }
        }
        function startTimer() { if (!timer) timer = setI(onTimer, TICK_MS); }
        function stopTimer() { if (timer) { clrI(timer); timer = null; } }
        function onTimer() {
            if (playing && buffer && time() >= duration() - 0.001) return finish();
            emit();
        }
        function finish() {   // Ende der Datei erreicht
            playing = false; pos = duration(); killSource(); releaseMic(); stopTimer();
            emit({ ended: true });
        }
        function startSource(at) {
            killSource();
            const s = ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = st.rate; s.connect(g.bus);
            s.onended = () => { if (src === s && playing) finish(); };
            src = s; anchorCtx = ctx.currentTime; anchorPos = at; s.start(0, at);
        }

        // ---- öffentliche Funktionen ----
        async function load(file) {
            syncFromSettings();
            if (!AC) throw new Error('Audio wird hier nicht unterstützt.');
            let ab, name = '';
            if (file && typeof file.arrayBuffer === 'function') { if (file.size > MAX_BYTES) throw new Error('Die Musik-Datei ist zu groß (max. 400 MB).'); ab = await file.arrayBuffer(); name = String(file.name || ''); }
            else if (file instanceof ArrayBuffer || (file && file.buffer instanceof ArrayBuffer && file.byteLength !== undefined)) ab = file.buffer && file.byteOffset !== undefined ? file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) : file;
            else throw new Error('Keine Musik-Datei übergeben.');
            if (!ab.byteLength) throw new Error('Die Musik-Datei ist leer.');
            if (ab.byteLength > MAX_BYTES) throw new Error('Die Musik-Datei ist zu groß (max. 400 MB).');
            stop();
            if (!ctx) ctx = new AC({ latencyHint: 'interactive' });
            let b;
            try { b = await ctx.decodeAudioData(ab); } catch (e) { throw new Error('Diese Musik-Datei kann nicht gelesen werden (mp3, ogg, wav oder m4a nutzen).'); }
            buffer = b; fileName = name; pos = 0;
            emit();
            return { duration: b.duration, name, channels: b.numberOfChannels, sampleRate: b.sampleRate };
        }
        async function play() {
            syncFromSettings();
            if (!buffer) throw new Error('Zuerst eine Musik-Datei laden.');
            if (playing) return;
            const my = ++gen;
            if (ctx.state === 'suspended' && ctx.resume) await ctx.resume();
            if (my !== gen) return;
            buildGraph();
            if (pos >= duration() - 0.05) pos = 0;
            startSource(pos); playing = true; applyGains(); startTimer(); emit();
            await applySinks();
            if (my === gen && st.voiceOn) await openMic();
        }
        function pause() {
            if (!playing) return;
            gen++; pos = time(); playing = false; killSource(); releaseMic(); stopTimer(); emit();
        }
        function seek(t) {
            const to = clamp(t, 0, duration(), 0);
            if (playing && ctx && g) { startSource(to); }
            pos = to; if (playing) anchorPos = to;
            emit();
        }
        /** Sofort still: beide Ausgänge aus, Graph abgebaut, Mikrofon frei. Synchron. */
        function stop() {
            gen++; playing = false; pos = 0; stopTimer(); killSource();
            if (g) {
                const x = g; g = null;
                for (const n of [x.monGain, x.outGain, x.micGain]) { try { n.gain.cancelScheduledValues && n.gain.cancelScheduledValues(0); } catch (e) { /* egal */ } n.gain.value = 0; }
                if (x.mic) { try { x.mic.node.disconnect(); } catch (e) { /* egal */ } try { x.mic.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* egal */ } }
                for (const n of [x.bus, x.monDelay, x.monGain, x.outDelay, x.outGain, x.micGain, x.monDest, x.outDest]) { if (n) { try { n.disconnect(); } catch (e) { /* egal */ } } }
                for (const el of [x.outEl, x.monEl]) { if (el) { try { el.pause(); el.srcObject = null; } catch (e) { /* egal */ } } }
            }
            emit();
        }
        function setRate(r) {
            const v = clamp(r, 0.5, 1.5, 1);
            if (playing) { pos = time(); anchorPos = pos; anchorCtx = ctx.currentTime; }
            st.rate = v; if (src) src.playbackRate.value = v;
            emit();
        }
        function setMonitorVolume(v) { syncFromSettings(); st.monVol = pct(v, 70); applyGains(); persist({ mon_volume: st.monVol }); }
        function setOutVolume(v) { syncFromSettings(); st.outVol = pct(v, 100); applyGains(); persist({ out_volume: st.outVol }); }
        function setMicVolume(v) { syncFromSettings(); st.micVol = pct(v, 100); applyGains(); persist({ voice_volume: st.micVol }); }
        function setOffsetMs(ms) { syncFromSettings(); st.offsetMs = splitOffset(ms).ms; applyDelays(); persist({ offset_ms: st.offsetMs }); return st.offsetMs; }
        function setVoiceMix(on, volume) {
            syncFromSettings(); st.voiceOn = !!on; const p = { voice_on: st.voiceOn };
            if (volume !== undefined) { st.micVol = pct(volume, 100); p.voice_volume = st.micVol; }
            applyGains(); persist(p);
            if (!st.voiceOn) { releaseMic(); return Promise.resolve(); }
            return playing ? openMic() : Promise.resolve();
        }
        function setMicDevice(id, label) {
            syncFromSettings(); st.micId = String(id || ''); st.micLabel = st.micId ? String(label || '').slice(0, 200) : ''; persist({ mic_id: st.micId, mic_label: st.micLabel });
            if (g && g.mic) { releaseMic(); return openMic(); }
            return Promise.resolve();
        }
        function setMicOptions(o) {
            syncFromSettings(); o = o || {};
            if (o.echo !== undefined) st.echo = !!o.echo; if (o.noise !== undefined) st.noise = !!o.noise;
            persist({ echo: st.echo ? 'on' : 'off', noise: st.noise ? 'on' : 'off' });
            if (g && g.mic) { releaseMic(); return openMic(); }
            return Promise.resolve();
        }
        function setOutputDevice(id, label) { syncFromSettings(); st.outId = String(id || ''); st.outLabel = st.outId ? String(label || '').slice(0, 200) : ''; persist({ out_id: st.outId, out_label: st.outLabel }); return applySinks(); }
        function setMonitorDevice(id, label) { syncFromSettings(); st.monId = String(id || ''); st.monLabel = st.monId ? String(label || '').slice(0, 200) : ''; persist({ mon_id: st.monId, mon_label: st.monLabel }); return applySinks(); }
        function onTick(cb) { if (typeof cb !== 'function') return () => {}; tickCbs.push(cb); return () => { const i = tickCbs.indexOf(cb); if (i >= 0) tickCbs.splice(i, 1); }; }
        function onError(cb) { if (typeof cb !== 'function') return () => {}; errCbs.push(cb); return () => { const i = errCbs.indexOf(cb); if (i >= 0) errCbs.splice(i, 1); }; }
        function settings() { syncFromSettings(); return Object.assign({}, st); }

        return {
            load, play, pause, seek, stop, setRate, setMonitorVolume, setOutVolume, setMicVolume, setOffsetMs, setVoiceMix, setMicDevice, setMicOptions,
            setOutputDevice, setMonitorDevice, onTick, onError, devices, settings,
            get time() { return time(); }, get duration() { return duration(); }, get playing() { return playing; }, get rate() { return st.rate; }, get fileName() { return fileName; },
            get loaded() { return !!buffer; }, get micActive() { return !!(g && g.mic); }, hints: HINTS, tempoHint: TEMPO_HINT
        };
    }

    /** Im Renderer: Standard-Abhängigkeiten aus dem Fenster */
    function auto(w) {
        return create({
            AudioContext: w.AudioContext || w.webkitAudioContext, mediaDevices: w.navigator && w.navigator.mediaDevices,
            createAudio: () => new w.Audio(),
            settings: () => (w.VRCX && w.VRCX.ui) || {},
            save: o => { if (w.VRCX && w.VRCX.ui) Object.assign(w.VRCX.ui, o); return w.NexusUI && w.NexusUI.api ? w.NexusUI.api('tools_settings_save', { data: JSON.stringify(o) }) : null; },
            openMic: (id, label, o) => { const NA = w.NexusAudio; return NA && NA.openMic ? NA.openMic(id, label, {}, o) : w.navigator.mediaDevices.getUserMedia({ audio: Object.assign(id ? { deviceId: { exact: id } } : {}, o) }); }
        });
    }
    return { create, auto: w => { try { return auto(w); } catch (e) { return create({}); } }, splitOffset, HINTS, TEMPO_HINT };
}));
