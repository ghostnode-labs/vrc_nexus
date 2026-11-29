/* VRC Nexus 9.5.1 – 💃 Tanz-Studio (eigene Umsetzung, Werkzeuge → VR & Extras, nur Windows-App).
 *   Eine MMD-Tanzdatei (.vmd) laden, als Strichfigur ansehen und live als OSC-Tracker an VRChat schicken (nur in VR). Die Musik ist die Uhr:
 *   die Oberfläche meldet ihre Zeit ~10 Mal pro Sekunde als „dance_clock“ ans Hauptprogramm (backend/dance.js), das dazwischen weiterrechnet.
 *   Die Musik (und das virtuelle Mikro) kommen aus nexus-dance-audio.js (window.NexusDanceAudio).
 *   Sicherheit: Stopp ist immer erreichbar (großer Knopf, Esc, Hinweisleiste oben, Panik); Stopp und Panik schalten Bewegung UND Musik sofort aus.
 *   Vorschau (Strichfigur) und Zeitleiste gehen auch ohne VR – Tracker werden nur mit laufendem SteamVR gesendet.
 * Erwartete Antworten des Hauptprogramms (Schnittstelle 2 des Plans, alles optional gelesen):
 *   dance_state → { available, loaded:{name,kind,duration,bones,morphs}|null, playing, t, rate, cfg:{height_cm,mirror,yaw_deg,offset_x,offset_z,floor_y,trackers[],rate_hz,tempo,loop,a,b},
 *                   vr:bool|{running}, osc:bool, sending:n, hints:[text], last_stop }
 *   dance_preview({t}) → { joints:{ hips:[x,y,z], chest, head, l_shoulder, l_elbow, l_wrist, l_hip, l_knee, l_ankle, l_toe, r_… } } (Meter, Unity-Achsen)
 * Modus „Avatar-Tanz (ganzer Körper)“ (cfg.mode = 'avatar'): Start setzt im Hauptprogramm den Avatar-Parameter NexusDance auf die
 *   Tanz-Nummer (der Avatar braucht die Nexus-Tanz-Ebene aus dem Unity-Werkzeug), Stopp/Panik setzen 0. Geht ohne SteamVR; Pause = Stopp.
 *   Negativer Versatz: die Musik startet hier entsprechend später (state.avatar.music_delay_ms).
 * Gesehen (nur zum Verstehen, nichts übernommen): Aufbau der Foto-Studio-Seite dieser App (nexus-photostudio.js).
 */
(function () {
    'use strict';
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const card = (title, inner, sz, key) => '<div class="nc-card sz-' + (sz || 'm') + '" data-card="dn-' + key + '"><h4>' + title + '</h4>' + inner + '</div>';
    const store = { get: (k, d) => { try { return UI.store.get(k, d); } catch (e) { return d; } }, set: (k, v) => { try { UI.store.set(k, v); } catch (e) { /* egal */ } } };
    const A = () => window.NexusDanceAudio || null;
    const yes = v => (v ? '1' : '');
    const num = (v, d) => { v = Number(v); return Number.isFinite(v) ? v : d; };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const reduced = () => document.body.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const fmtT = s => { s = Math.max(0, num(s, 0)); const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); };

    // die acht Tracker: Schlüssel → [Name, Gelenk der Strichfigur]
    const TRACKERS = [['hips', 'Hüfte', 'hips'], ['chest', 'Brust', 'chest'], ['l_foot', 'Fuß links', 'l_ankle'], ['r_foot', 'Fuß rechts', 'r_ankle'],
        ['l_knee', 'Knie links', 'l_knee'], ['r_knee', 'Knie rechts', 'r_knee'], ['l_elbow', 'Ellbogen links', 'l_elbow'], ['r_elbow', 'Ellbogen rechts', 'r_elbow']];
    const BONES = [['hips', 'chest'], ['chest', 'head'], ['chest', 'l_shoulder'], ['l_shoulder', 'l_elbow'], ['l_elbow', 'l_wrist'], ['chest', 'r_shoulder'], ['r_shoulder', 'r_elbow'], ['r_elbow', 'r_wrist'],
        ['hips', 'l_hip'], ['l_hip', 'l_knee'], ['l_knee', 'l_ankle'], ['l_ankle', 'l_toe'], ['hips', 'r_hip'], ['r_hip', 'r_knee'], ['r_knee', 'r_ankle'], ['r_ankle', 'r_toe']];
    const DEF_CFG = { height_cm: 170, mirror: false, yaw_deg: 0, offset_x: 0, offset_z: 0, floor_y: 0, trackers: TRACKERS.map(t => t[0]), rate_hz: 60, tempo: 100, loop: false, a: '', b: '', mode: 'trackers', avatar_index: 1, avatar_offset_ms: 0 };
    const DEF_AUDIO = { monitor: 80, mic: '', micVol: 100, offset: 0, voice: false, voiceVol: 80 };

    let box = null, st = null, cfg = Object.assign({}, DEF_CFG), aud = Object.assign({}, DEF_AUDIO);
    let busy = false, pollT = null, prevT = null, prevBusy = false, lastPrev = null, prevDirty = true, prevView = store.get('danceView', 'front');
    let t0 = 0, tAt = 0, rate = 1, playing = false, dragging = false, expectUntil = 0, music = null, cal = null, calT = null, cfgT = null, cfgPatch = {}, ro = null;
    let kbBound = false, tickBound = false, outputs = [], figure = null;

    // ---------- Uhr ----------
    function now() {
        const a = A();
        if (playing && music && a && Number.isFinite(a.time)) return a.time;   // Musik ist der Taktgeber
        return playing ? t0 + (performance.now() - tAt) / 1000 * rate : t0;
    }
    function duration() { const a = A(); return Math.max(num(st && st.loaded && st.loaded.duration, 0), music && a ? num(a.duration, 0) : 0); }
    function applyState(s) {
        st = s; if (!s) return;
        if (s.cfg && !cfgT) cfg = Object.assign({}, DEF_CFG, s.cfg, { tempo: tempoPct(s.cfg.tempo) });
        const was = playing, hold = Date.now() < expectUntil;   // kurz nach Start/Pause/Stopp gilt unsere Sicht (die Antwort kann älter sein)
        if (!hold) playing = !!s.playing;
        if (!dragging) { t0 = num(s.t, t0); tAt = performance.now(); }
        rate = num(s.rate, 1) || 1;
        if (was && !playing && Date.now() > expectUntil) { const a = A(); if (a) { try { a.stop(); } catch (e) { /* egal */ } } }   // Tanz wurde von außen beendet (Panik, Handmenü, Ende) → auch die Musik aus
        ind();
    }
    const tempoPct = v => { v = num(v, 100); return v <= 3 ? Math.round(v * 100) : Math.round(v); };
    function ind() {
        if (!window.NexusCapInd) return;
        window.NexusCapInd.set('dance', playing ? { tool: 'dn:studio', text: '💃 ' + T('Tanz läuft'), stop: () => stopAll('Stopp') } : null);
    }

    // ---------- Anfragen ----------
    function load() { return api('dance_state').then(s => { applyState(s); return s; }); }
    function poll() {
        clearTimeout(pollT);
        pollT = setTimeout(() => {
            const open = box && box.isConnected;
            if (!open && !playing) { pollT = null; return; }
            (busy ? Promise.resolve() : (busy = true, load().catch(() => {}).finally(() => { busy = false; }))).then(() => { if (open) refresh(); poll(); });
        }, playing ? 250 : 700);
    }
    function postCfg(patch) {
        Object.assign(cfgPatch, patch); Object.assign(cfg, patch); prevDirty = true;
        clearTimeout(cfgT);
        cfgT = setTimeout(() => {
            const p = cfgPatch; cfgPatch = {}; cfgT = null;
            const body = {};
            for (const k of Object.keys(p)) body[k] = typeof p[k] === 'boolean' ? yes(p[k]) : p[k];
            api('dance_cfg', body).then(r => { if (r && r.cfg) cfg = Object.assign({}, cfg, r.cfg, { tempo: tempoPct(r.cfg.tempo) }); }).catch(e => toast(e.message, true));
        }, 200);
    }

    // ---------- Wiedergabe ----------
    function ready() { return !!(st && st.loaded); }
    const avatar = () => cfg.mode === 'avatar';
    let musicDelayT = null;
    async function start() {
        if (!ready() && !avatar()) { toast(T('Zuerst eine Tanzdatei (.vmd) laden.'), true); return; }
        const a = A();
        expectUntil = Date.now() + 1500;
        playing = true; tAt = performance.now(); ind(); refresh();
        // Avatar-Tanz mit negativem Versatz: der Parameter geht sofort raus, die Musik startet entsprechend später
        const delay = avatar() ? Math.max(0, -num(cfg.avatar_offset_ms, 0)) : 0;
        const playMusic = () => Promise.resolve(a.play()).catch(() => { toast(T('Die Musik konnte nicht starten.'), true); });
        try {
            await Promise.all([api('dance_play'), a && music ? (delay ? new Promise(ok => { musicDelayT = setTimeout(() => { musicDelayT = null; if (playing) playMusic().then(ok); else ok(); }, delay); }) : playMusic()) : null]);
        } catch (e) { playing = false; if (a) { try { a.stop(); } catch (x) { /* egal */ } } ind(); refresh(); toast(e.message, true); return; }
        sendClock(); load().then(refresh).catch(() => {}); poll();
    }
    function pause() {
        if (avatar()) { stopAll('Gestoppt'); return; }   // eine Avatar-Animation kann nicht pausieren
        const a = A(); t0 = now(); playing = false; expectUntil = Date.now() + 1500;
        if (a && music) { try { a.pause(); } catch (e) { /* egal */ } }
        api('dance_pause').catch(e => toast(e.message, true));
        sendClock(); ind(); refresh();
    }
    // Stopp: erst lokal und ohne Warten alles anhalten, dann dem Hauptprogramm melden (Tracker loslassen)
    function stopAll(why) {
        const a = A();
        if (musicDelayT) { clearTimeout(musicDelayT); musicDelayT = null; }
        if (a) { try { a.stop(); } catch (e) { /* egal */ } }
        const was = playing || t0 > 0 || cal;
        cancelCal(true);
        playing = false; t0 = 0; tAt = performance.now(); expectUntil = Date.now() + 1500; prevDirty = true; ind();
        api('dance_stop').then(s => { if (s && typeof s === 'object') applyState(s); refresh(); }).catch(() => {});
        refresh();
        if (why && was) toast('⏹ ' + T(why));
    }
    function seek(t) {
        const d = duration(); t = clamp(num(t, 0), 0, d || 0);
        t0 = t; tAt = performance.now(); prevDirty = true;
        const a = A(); if (a && music) { try { a.seek(t); } catch (e) { /* egal */ } }
        api('dance_seek', { t }).catch(e => toast(e.message, true));
        sendClock(); refresh();
    }
    function sendClock() { api('dance_clock', { t: now(), playing: yes(playing), rate }).catch(() => {}); }
    function bindTicks() {
        const a = A(); if (tickBound || !a || !a.onTick) return;
        tickBound = true;
        a.onTick(arg => {   // ~10 Hz und bei Play/Pause/Seek/Stopp/Ende von der Musik → dance_clock
            if (!a.loaded) return;
            const t = arg && Number.isFinite(arg.t) ? arg.t : a.time;
            api('dance_clock', { t, playing: yes(arg ? arg.playing : playing), rate: arg && arg.rate ? arg.rate : rate }).catch(() => {});
            if (arg && arg.ended && playing) musicEnded();
        });
        if (a.onError) a.onError(m => toast(String(m), true));
    }
    // Musik zu Ende: das Hauptprogramm entscheidet (Schleife/Abschnitt) – läuft der Tanz weiter, Musik an die Tanz-Zeit setzen und neu starten
    function musicEnded() {
        expectUntil = 0;
        load().then(() => {
            const a = A();
            if (avatar() && !ready()) { stopAll('Tanz zu Ende.'); return; }   // Avatar-Tanz ohne Datei: Musik-Ende = Tanz-Ende
            if (st && st.playing && a) { a.seek(num(st.t, 0)); Promise.resolve(a.play()).catch(() => {}); }
            else { playing = false; if (a) { try { a.stop(); } catch (e) { /* egal */ } } ind(); }
            refresh();
        }).catch(() => {});
    }

    // ---------- Kalibrieren ----------
    function startCal() {
        if (cal) return;
        cal = 5; refresh();
        calT = setInterval(() => {
            cal--;
            if (cal > 0) { refresh(); return; }
            clearInterval(calT); calT = null; cal = null; refresh();
            api('dance_calibrate').then(r => { toast('✔ ' + T('Kalibriert.')); if (r && r.cfg) cfg = Object.assign({}, cfg, r.cfg, { tempo: tempoPct(r.cfg.tempo) }); view(); }).catch(e => toast(e.message, true));
        }, 1000);
    }
    function cancelCal(silent) { if (!cal) return; clearInterval(calT); calT = null; cal = null; refresh(); if (!silent) toast(T('Kalibrierung abgebrochen.')); }

    // ---------- Dateien ----------
    function readB64(file) {
        return new Promise((ok, no) => {
            const r = new FileReader();
            r.onload = () => { const s = String(r.result || ''); ok(s.slice(s.indexOf(',') + 1)); };
            r.onerror = () => no(new Error(T('Die Datei konnte nicht gelesen werden.')));
            r.readAsDataURL(file);
        });
    }
    async function loadVmd(file) {
        if (!file) return;
        if (file.size > 64 * 1024 * 1024) { toast(T('Die Datei ist zu groß (höchstens 64 MB).'), true); return; }
        try {
            stopAll();
            const b64 = await readB64(file);
            const s = await api('dance_load', { base64: b64, name: file.name });
            await load();
            if (s && s.error) throw new Error(s.error);
            toast('✔ ' + file.name); prevDirty = true; view();
        } catch (e) { toast(e.message, true); }
    }
    async function loadMusic(file) {
        const a = A(); if (!file || !a) return;
        try { stopAll(); await a.load(file); music = { name: file.name }; toast('🎵 ' + file.name); applyAudio(); readAudio(); view(); } catch (e) { music = null; toast(e.message || T('Die Musik konnte nicht geladen werden.'), true); view(); }
    }
    // Einstellungen speichert das Musik-Modul selbst (dance.audio.*); hier nur lesen und Änderungen weiterreichen
    function readAudio() {
        const a = A(); if (!a || !a.settings) return;
        const x = a.settings();
        aud = { monitor: num(x.monVol, 70), outVol: num(x.outVol, 100), mic: String(x.outId || ''), micLabel: String(x.outLabel || ''), offset: num(x.offsetMs, 0), voice: !!x.voiceOn, voiceVol: num(x.micVol, 100) };
    }
    function applyAudio() { const a = A(); if (a && a.setRate) { try { a.setRate(cfg.tempo / 100); } catch (e) { /* egal */ } } }
    function pushAudio(k) {
        const a = A(); if (!a) return;
        const run = r => { if (r && r.catch) r.catch(e => toast((e && e.message) || T('Die Musik konnte nicht geladen werden.'), true)); };
        if (k === 'monitor') a.setMonitorVolume(aud.monitor);
        else if (k === 'outVol') a.setOutVolume(aud.outVol);
        else if (k === 'offset') a.setOffsetMs(aud.offset);
        else if (k === 'mic') { const o = outputs.find(d => d.id === aud.mic); run(a.setOutputDevice(aud.mic, o ? o.label : '')); }
        else run(a.setVoiceMix(!!aud.voice, aud.voiceVol));
    }

    // ---------- Oberfläche ----------
    const opt = (list, cur) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
    const field = (label, inner) => '<label class="dn-f"><span>' + esc(T(label)) + '</span>' + inner + '</label>';
    const numIn = (key, v, min, max, step, label) => '<input type="number" inputmode="decimal" data-dn-cfg="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + esc(v) + '" aria-label="' + esc(T(label)) + '">';
    const rangeIn = (attr, v, min, max, step, label) => '<input type="range" ' + attr + ' min="' + min + '" max="' + max + '" step="' + step + '" value="' + esc(v) + '" aria-label="' + esc(T(label)) + '">';

    function cardFiles() {
        const l = st && st.loaded, a = A();
        return card('📂 ' + esc(T('Dateien')),
            '<p class="small muted">' + esc(T('Tanz-Bewegung (.vmd) und Musik bleiben auf diesem Gerät. Die Musikrechte liegen bei dir.')) + '</p>'
            + '<div class="dn-file"><button type="button" class="btn" data-dn="pick-vmd">💃 ' + esc(T('Tanzdatei laden')) + '</button>'
            + '<span class="dn-name" data-dn-vmdname>' + (l ? esc(l.name || '') + ' · ' + esc(fmtT(l.duration)) + (l.kind && l.kind !== 'motion' ? ' · ' + esc(T('keine Körper-Bewegung')) : '') : esc(T('Noch keine Datei geladen.'))) + '</span>'
            + '<input type="file" class="dn-hide" accept=".vmd" data-dn-in="vmd" aria-label="' + esc(T('Tanzdatei laden')) + '" tabindex="-1"></div>'
            + '<div class="dn-file"><button type="button" class="btn" data-dn="pick-music"' + (a ? '' : ' disabled') + '>🎵 ' + esc(T('Musik laden')) + '</button>'
            + '<span class="dn-name">' + (music ? esc(music.name) + (a && a.duration ? ' · ' + esc(fmtT(a.duration)) : '') : esc(a ? T('Ohne Musik läuft die Bewegung mit eigener Uhr.') : T('Die Musik ist nicht verfügbar.'))) + '</span>'
            + '<input type="file" class="dn-hide" accept="audio/*,.mp3,.ogg,.wav,.m4a" data-dn-in="music" aria-label="' + esc(T('Musik laden')) + '" tabindex="-1"></div>', 'm', 'files');
    }
    function cardPreview() {
        return card('🕺 ' + esc(T('Vorschau')),
            '<div class="dn-view" role="group" aria-label="' + esc(T('Ansicht')) + '">'
            + ['front', 'side'].map(v => '<button type="button" class="chip' + (prevView === v ? ' on' : '') + '" data-dn-view="' + v + '" aria-pressed="' + (prevView === v) + '">' + esc(T(v === 'front' ? 'Von vorne' : 'Von der Seite')) + '</button>').join('') + '</div>'
            + '<div class="dn-stage"><canvas id="dnCanvas" class="dn-canvas" role="img" aria-label="' + esc(T('Vorschau der Strichfigur')) + '"></canvas></div>'
            + '<p class="small muted" data-dn-prevnote></p>', 'm', 'preview');
    }
    function cardTimeline() {
        const d = duration();
        return card('⏱ ' + esc(T('Zeitleiste')),
            '<div class="dn-main"><span data-dn-btns></span><span class="dn-time" data-dn-time aria-live="off">0:00.0 / ' + esc(fmtT(d)) + '</span></div>'
            + '<div class="dn-seek">' + rangeIn('data-dn-seek', 0, 0, Math.max(1, Math.round(d * 10) / 10), 0.1, 'Position') + '</div>'
            + '<div class="dn-row">'
            + field('Tempo (%)', numIn('tempo', cfg.tempo, 50, 150, 5, 'Tempo in Prozent')) + (A() && A().tempoHint ? '<p class="small muted">' + esc(T(A().tempoHint)) + '</p>' : '')
            + '<label class="dn-chk"><input type="checkbox" data-dn-cfg="loop"' + (cfg.loop ? ' checked' : '') + '> 🔁 ' + esc(T('Schleife')) + '</label>'
            + field('Abschnitt von (s)', '<input type="number" inputmode="decimal" data-dn-cfg="a" min="0" step="0.1" value="' + esc(cfg.a === null || cfg.a === undefined ? '' : cfg.a) + '" aria-label="' + esc(T('Abschnitt von (s)')) + '">')
            + field('bis (s)', '<input type="number" inputmode="decimal" data-dn-cfg="b" min="0" step="0.1" value="' + esc(cfg.b === null || cfg.b === undefined ? '' : cfg.b) + '" aria-label="' + esc(T('bis (s)')) + '">')
            + '<button type="button" class="btn btn-sm" data-dn="set-a">A ◂ ' + esc(T('jetzt')) + '</button><button type="button" class="btn btn-sm" data-dn="set-b">B ◂ ' + esc(T('jetzt')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-dn="clr-ab">' + esc(T('Abschnitt löschen')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Leertaste: Start/Pause · Esc: Stopp')) + '</p>', 'xl', 'timeline');
    }
    function cardBody() {
        return card('🧍 ' + esc(T('Körper & Ausrichtung')),
            '<div class="dn-grid">'
            + field('Körpergröße (cm)', numIn('height_cm', cfg.height_cm, 100, 230, 1, 'Körpergröße in Zentimetern'))
            + field('Drehung (°)', numIn('yaw_deg', cfg.yaw_deg, -180, 180, 1, 'Drehung in Grad'))
            + field('Versatz rechts (m)', numIn('offset_x', cfg.offset_x, -3, 3, 0.05, 'Versatz nach rechts in Metern'))
            + field('Versatz vor (m)', numIn('offset_z', cfg.offset_z, -3, 3, 0.05, 'Versatz nach vorne in Metern'))
            + field('Bodenhöhe (m)', numIn('floor_y', cfg.floor_y, -1, 1, 0.01, 'Bodenhöhe in Metern')) + '</div>'
            + '<label class="dn-chk"><input type="checkbox" data-dn-cfg="mirror"' + (cfg.mirror ? ' checked' : '') + '> 🪞 ' + esc(T('Spiegeln')) + '</label>'
            + '<div class="dn-cal"><button type="button" class="btn" data-dn="cal" data-dn-cal>🎯 ' + esc(T('Kalibrieren')) + '</button>'
            + '<span class="small muted" role="status" aria-live="polite" data-dn-calnote>' + esc(T('Stell dich aufrecht hin, Blick nach vorne, dann drück Kalibrieren.')) + '</span></div>', 'm', 'body');
    }
    function cardTrackers() {
        return card('📍 ' + esc(T('Tracker')),
            '<p class="small muted">' + esc(T('Kopf und Hände bleiben bei dir – nur diese Körperteile werden gesendet.')) + '</p>'
            + '<div class="dn-trk">' + TRACKERS.map(([k, n]) => '<label class="dn-chk"><input type="checkbox" data-dn-trk="' + k + '"' + (cfg.trackers.includes(k) ? ' checked' : '') + '> ' + esc(T(n)) + '</label>').join('') + '</div>'
            + '<div class="dn-row">' + field('Senderate (Hz)', numIn('rate_hz', cfg.rate_hz, 30, 90, 5, 'Senderate in Hertz')) + '</div>', 's', 'trackers');
    }
    function cardMusic() {
        const a = A();
        if (!a) return card('🎧 ' + esc(T('Musik & virtuelles Mikro')), '<p class="small muted">' + esc(T('Die Musik-Ausgabe ist nicht verfügbar.')) + '</p>', 'l', 'music');
        return card('🎧 ' + esc(T('Musik & virtuelles Mikro')),
            '<p class="small muted">' + esc(T(a.hints && a.hints.cable || 'Damit andere die Musik hören: ein virtuelles Audiokabel (z. B. VB-CABLE) wählen und in VRChat als Mikrofon einstellen. VRChat-Mikrofone sind auf Sprache getrimmt.')) + ' ' + esc(T(a.hints && a.hints.speech || '')) + '</p>'
            + '<div class="dn-grid">'
            + field('Mithören (%)', rangeIn('data-dn-aud="monitor"', aud.monitor, 0, 100, 1, 'Mithör-Lautstärke'))
            + field('Zweiter Ausgang (Gerät)', '<select data-dn-aud="mic" aria-label="' + esc(T('Zweiter Ausgang (Gerät)')) + '">' + opt([['', T('Aus (kein zweiter Ausgang)')]].concat(outputs.map(o => [o.id, o.label || T('Gerät')])), aud.mic) + '</select>')
            + field('Lautstärke zweiter Ausgang (%)', rangeIn('data-dn-aud="outVol"', aud.micVol, 0, 100, 1, 'Lautstärke des zweiten Ausgangs'))
            + field('Versatz (ms)', rangeIn('data-dn-aud="offset"', aud.offset, -500, 500, 10, 'Versatz in Millisekunden') + '<output data-dn-off>' + esc((aud.offset > 0 ? '+' : '') + aud.offset) + ' ms</output>') + '</div>'
            + '<div class="dn-row"><label class="dn-chk"><input type="checkbox" data-dn-aud="voice"' + (aud.voice ? ' checked' : '') + '> 🎙 ' + esc(T('Meine Stimme dazumischen')) + '</label>'
            + field('Stimme (%)', rangeIn('data-dn-aud="voiceVol"', aud.voiceVol, 0, 100, 1, 'Lautstärke der Stimme')) + '</div>', 'l', 'music');
    }
    function cardMode() {
        const r = (v, label) => '<label class="dn-chk"><input type="radio" name="dn-mode" data-dn-cfg="mode" value="' + v + '"' + (cfg.mode === v ? ' checked' : '') + '> ' + esc(T(label)) + '</label>';
        return card('🎭 ' + esc(T('Modus')),
            '<div role="radiogroup" aria-label="' + esc(T('Modus')) + '">' + r('trackers', 'Tracker (nur VR)') + r('avatar', 'Avatar-Tanz (ganzer Körper)') + '</div>'
            + (avatar() ? '<div class="dn-grid">'
                + field('Tanz-Nummer', numIn('avatar_index', cfg.avatar_index, 1, 255, 1, 'Tanz-Nummer'))
                + field('Versatz Avatar-Start (ms)', numIn('avatar_offset_ms', cfg.avatar_offset_ms, -1000, 1000, 10, 'Versatz Avatar-Start in Millisekunden')) + '</div>'
                + '<p class="small muted">' + esc(T('Dein Avatar braucht die Nexus-Tanz-Ebene aus dem Unity-Werkzeug (derselbe Tanz exportiert). Kopf und Hände tanzen mit, SteamVR ist nicht nötig. Pause beendet den Avatar-Tanz.')) + '</p>'
                : '<p class="small muted">' + esc(T('Hüfte, Beine und Ellbogen als OSC-Tracker – Kopf und Hände bleiben bei dir.')) + '</p>'), 's', 'mode');
    }
    function cardStatus() { return card('📡 ' + esc(T('Status')), '<div data-dn-status></div>', 'm', 'status'); }

    function view() {
        if (!box) return;
        if (st && st.available === false) { box.innerHTML = '<div class="nc-grid">' + card('💃 ' + esc(T('Tanz-Studio')), '<p>' + esc(T('Das Tanz-Studio gibt es nur in der Windows-App.')) + '</p>', 'xl', 'na') + '</div>'; return; }
        box.innerHTML = '<div class="dn-bar" data-dn-bar></div><div class="nc-grid dn">' + cardTimeline() + cardFiles() + cardPreview() + cardBody() + cardTrackers() + cardMode() + cardMusic() + cardStatus() + '</div>';
        figure = box.querySelector('#dnCanvas'); sizeCanvas(); prevDirty = true;
        if (ro) ro.disconnect();
        if ('ResizeObserver' in window && figure) { ro = new ResizeObserver(() => { sizeCanvas(); prevDirty = true; }); ro.observe(figure.parentNode); }
        refresh(true);
    }

    // laufende Teile aktualisieren, ohne Eingabefelder neu zu bauen (Fokus bleibt)
    function refresh(force) {
        if (!box || !box.isConnected) return;
        const d = duration(), t = clamp(now(), 0, d || Infinity), l = st && st.loaded;
        const pausedMid = !playing && t > 0.05;
        const bar = box.querySelector('[data-dn-bar]');
        const barH = playing || cal ? '<span class="cv-state on"><span class="cv-dot" aria-hidden="true"></span> <b>' + esc(cal ? T('Kalibrierung …') : T('Tanz läuft')) + '</b></span><button type="button" class="btn btn-danger" data-dn="stop">⏹ ' + esc(T('Stopp')) + '</button>' : '';
        if (bar && bar.dataset.h !== barH) { bar.dataset.h = barH; bar.innerHTML = barH; }
        const btns = box.querySelector('[data-dn-btns]');
        if (btns) {
            const av = avatar(), key = (playing ? 'p' : pausedMid ? 'm' : 'i') + (l ? 1 : 0) + (av ? 'a' : '');
            if (btns.dataset.k !== key || force) {
                btns.dataset.k = key;
                btns.innerHTML = playing ? '<button type="button" class="btn btn-danger dn-big" data-dn="stop">⏹ ' + esc(T('Stopp')) + '</button>' + (av ? '' : ' <button type="button" class="btn" data-dn="pause">⏸ ' + esc(T('Pause')) + '</button>')
                    : '<button type="button" class="btn btn-gold dn-big" data-dn="play"' + (l || av ? '' : ' disabled') + '>▶ ' + esc(pausedMid ? T('Weiter') : T('Start')) + '</button>' + (pausedMid ? ' <button type="button" class="btn" data-dn="stop">⏹ ' + esc(T('Stopp')) + '</button>' : '');
            }
        }
        const tm = box.querySelector('[data-dn-time]'); if (tm) tm.textContent = fmtT(t) + ' / ' + fmtT(d);
        const sk = box.querySelector('[data-dn-seek]');
        if (sk) { sk.max = Math.max(1, Math.round(d * 10) / 10); sk.disabled = !d; if (!dragging) sk.value = String(t); }
        const vn = box.querySelector('[data-dn-vmdname]');
        if (vn && !force) vn.textContent = l ? (l.name || '') + ' · ' + fmtT(l.duration) + (l.kind && l.kind !== 'motion' ? ' · ' + T('keine Körper-Bewegung') : '') : T('Noch keine Datei geladen.');
        const cb = box.querySelector('[data-dn-cal]'); if (cb) { cb.textContent = cal ? '✕ ' + T('Abbrechen') + ' (' + cal + ')' : '🎯 ' + T('Kalibrieren'); cb.dataset.dn = cal ? 'cal-stop' : 'cal'; }
        const cn = box.querySelector('[data-dn-calnote]'); if (cn) cn.textContent = cal ? T('Bleib stehen – Kalibrierung in') + ' ' + cal + ' s' : T('Stell dich aufrecht hin, Blick nach vorne, dann drück Kalibrieren.');
        const s = box.querySelector('[data-dn-status]'); if (s) { const h = statusHtml(); if (s.dataset.h !== h) { s.dataset.h = h; s.innerHTML = h; } }
    }
    function statusHtml() {
        const vr = !!(st && (st.vr && typeof st.vr === 'object' ? st.vr.running : st.vr)), osc = !!(st && st.osc), n = num(st && st.sending, 0);
        const row = (ok, label, why) => '<li class="dn-st ' + (ok ? 'ok' : 'off') + '"><span aria-hidden="true">' + (ok ? '✔' : '✕') + '</span> <b>' + esc(T(label)) + '</b> <span class="small muted">' + esc(ok ? T('ja') : T(why)) + '</span></li>';
        const hints = [];
        if (avatar()) {
            const sent = num(st && st.avatar && st.avatar.sent, 0);
            if (!osc) hints.push(T('In VRChat OSC einschalten (Aktionsmenü → Optionen → OSC).'));   // Hinweis zur Tanz-Ebene steht in der Modus-Kachel
            return '<ul class="dn-stl">' + row(osc, 'OSC an', 'nein') + row(playing && sent > 0, 'Avatar-Tanz läuft', playing ? 'noch nicht' : 'nein') + '</ul>'
                + (playing && sent ? '<p class="small">' + esc('NexusDance = ' + sent) + '</p>' : '')
                + (hints.length ? '<ul class="dn-hints">' + hints.map(h => '<li>💡 ' + esc(h) + '</li>').join('') + '</ul>' : '')
                + (st && st.last_stop && !playing ? '<p class="small muted">' + esc(T('Zuletzt gestoppt')) + ': ' + esc(T(String(st.last_stop))) + '</p>' : '');
        }
        if (!vr) hints.push(T('SteamVR läuft nicht – du siehst nur die Vorschau, es werden keine Tracker gesendet.'));
        if (vr && !osc) hints.push(T('In VRChat OSC einschalten (Aktionsmenü → Optionen → OSC).'));
        if (!ready()) hints.push(T('Zuerst eine Tanzdatei (.vmd) laden.'));
        if (st && Array.isArray(st.hints)) st.hints.forEach(h => hints.push(String(h)));
        return '<ul class="dn-stl">' + row(vr, 'VR aktiv', 'nein') + row(osc, 'OSC an', 'nein') + row(playing && n > 0, 'Tracker senden', playing ? 'noch nicht' : 'nein') + '</ul>'
            + (playing && n ? '<p class="small">' + esc(n + ' ' + T('Tracker werden gesendet.')) + '</p>' : '')
            + (hints.length ? '<ul class="dn-hints">' + hints.map(h => '<li>💡 ' + esc(h) + '</li>').join('') + '</ul>' : '')
            + (st && st.last_stop && !playing ? '<p class="small muted">' + esc(T('Zuletzt gestoppt')) + ': ' + esc(T(String(st.last_stop))) + '</p>' : '');
    }

    // ---------- Vorschau (Strichfigur) ----------
    function sizeCanvas() {
        if (!figure) return;
        const w = Math.max(160, Math.floor(figure.parentNode.clientWidth || 300)), h = Math.round(w * 0.9), r = Math.min(2, window.devicePixelRatio || 1);
        if (figure.width !== Math.round(w * r)) { figure.width = Math.round(w * r); figure.height = Math.round(h * r); figure.style.height = h + 'px'; }
        figure.dataset.r = String(r);
    }
    function colors() { const cs = getComputedStyle(document.body); const g = (n, d) => (cs.getPropertyValue(n) || '').trim() || d; return { line: g('--text-main', '#ddd'), acc: g('--accent-cyan', '#4cd'), gold: g('--accent-gold', '#fc4'), grid: g('--border-color', '#555') }; }
    function drawFigure(j) {
        if (!figure) return;
        const c = figure.getContext('2d'), W = figure.width, H = figure.height, C = colors(), r = num(figure.dataset.r, 1);
        c.clearRect(0, 0, W, H);
        const hm = clamp(num(cfg.height_cm, 170), 100, 230) / 100, top = hm * 1.12, bot = -0.05, sc = H / (top - bot);
        const px = p => [W / 2 + (prevView === 'front' ? -p[0] : p[2]) * sc, H - (p[1] - bot) * sc];
        c.lineWidth = 1 * r; c.strokeStyle = C.grid; c.beginPath(); const gy = H - (0 - bot) * sc; c.moveTo(0, gy); c.lineTo(W, gy); c.stroke();
        if (!j) { c.fillStyle = C.line; c.font = Math.round(14 * r) + 'px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(T(ready() ? 'Lade …' : 'Tanzdatei laden, um die Vorschau zu sehen'), W / 2, H / 2); return; }
        c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 3 * r; c.strokeStyle = C.line;
        for (const [a, b] of BONES) { if (!j[a] || !j[b]) continue; const p = px(j[a]), q = px(j[b]); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); }
        if (j.head) { const p = px(j.head); c.beginPath(); c.arc(p[0], p[1] - 0.07 * sc, 0.075 * sc, 0, Math.PI * 2); c.stroke(); }
        const on = new Set(cfg.trackers);
        for (const [k, , jn] of TRACKERS) { if (!j[jn]) continue; const p = px(j[jn]); c.beginPath(); c.fillStyle = on.has(k) ? C.gold : C.acc; c.arc(p[0], p[1], (on.has(k) ? 6 : 3) * r, 0, Math.PI * 2); c.fill(); }
    }
    function previewLoop() {
        clearTimeout(prevT);
        const fps = reduced() ? 5 : 20;
        prevT = setTimeout(() => {
            if (!box || !box.isConnected) { prevT = null; return; }
            const t = now();
            if (ready() && !prevBusy && (playing || prevDirty || Math.abs(t - (lastPrev ? lastPrev.t : -9)) > 0.001)) {
                prevBusy = true; prevDirty = false;
                api('dance_preview', { t }).then(r => { lastPrev = { t, j: r && r.joints }; drawFigure(lastPrev.j); }).catch(() => { drawFigure(null); }).finally(() => { prevBusy = false; });
            } else if (!ready()) drawFigure(null);
            const nt = box.querySelector('[data-dn-prevnote]'); if (nt) nt.textContent = reduced() ? T('Bewegungen reduziert: die Vorschau aktualisiert seltener.') : '';
            previewLoop();
        }, 1000 / fps);
    }

    // ---------- Eingaben ----------
    function bind() {
        box.addEventListener('click', e => {
            const b = e.target.closest('[data-dn]'), v = e.target.closest('[data-dn-view]');
            if (v) { prevView = v.dataset.dnView; store.set('danceView', prevView); box.querySelectorAll('[data-dn-view]').forEach(x => { const on = x.dataset.dnView === prevView; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); prevDirty = true; if (lastPrev) drawFigure(lastPrev.j); return; }
            if (!b) return;
            const k = b.dataset.dn;
            if (k === 'pick-vmd') box.querySelector('[data-dn-in="vmd"]').click();
            else if (k === 'pick-music') box.querySelector('[data-dn-in="music"]').click();
            else if (k === 'play') start();
            else if (k === 'pause') pause();
            else if (k === 'stop') stopAll('Gestoppt');
            else if (k === 'cal') startCal();
            else if (k === 'cal-stop') cancelCal();
            else if (k === 'set-a' || k === 'set-b') { const key = k === 'set-a' ? 'a' : 'b', v2 = Math.round(now() * 10) / 10; postCfg({ [key]: v2 }); const i = box.querySelector('[data-dn-cfg="' + key + '"]'); if (i) i.value = String(v2); }
            else if (k === 'clr-ab') { postCfg({ a: '', b: '' }); box.querySelectorAll('[data-dn-cfg="a"],[data-dn-cfg="b"]').forEach(i => { i.value = ''; }); }
        });
        box.addEventListener('input', e => {
            const x = e.target;
            if (x.dataset.dnSeek !== undefined) { dragging = true; t0 = num(x.value, 0); tAt = performance.now(); const tm = box.querySelector('[data-dn-time]'); if (tm) tm.textContent = fmtT(t0) + ' / ' + fmtT(duration()); }
            if (x.dataset.dnAud && x.type === 'range') { aud[x.dataset.dnAud] = num(x.value, 0); pushAudio(x.dataset.dnAud); const o = box.querySelector('[data-dn-off]'); if (o && x.dataset.dnAud === 'offset') o.textContent = (aud.offset > 0 ? '+' : '') + aud.offset + ' ms'; }
        });
        box.addEventListener('change', e => {
            const x = e.target;
            if (x.dataset.dnIn) { const f = x.files && x.files[0]; x.value = ''; if (x.dataset.dnIn === 'vmd') loadVmd(f); else loadMusic(f); return; }
            if (x.dataset.dnSeek !== undefined) { dragging = false; seek(num(x.value, 0)); return; }
            if (x.dataset.dnTrk) { const s = new Set(cfg.trackers); if (x.checked) s.add(x.dataset.dnTrk); else s.delete(x.dataset.dnTrk); postCfg({ trackers: TRACKERS.map(t => t[0]).filter(k => s.has(k)) }); return; }
            if (x.dataset.dnCfg) {
                const k = x.dataset.dnCfg;
                if (x.type === 'checkbox') return postCfg({ [k]: x.checked });
                if (k === 'mode') { if (playing) stopAll('Gestoppt'); postCfg({ mode: x.value === 'avatar' ? 'avatar' : 'trackers' }); view(); return; }
                if (k === 'a' || k === 'b') return postCfg({ [k]: x.value === '' ? '' : Math.max(0, num(x.value, 0)) });
                const lim = { avatar_index: [1, 255], avatar_offset_ms: [-1000, 1000], height_cm: [100, 230], yaw_deg: [-180, 180], offset_x: [-3, 3], offset_z: [-3, 3], floor_y: [-1, 1], rate_hz: [30, 90], tempo: [50, 150] }[k];
                let v = lim ? clamp(num(x.value, DEF_CFG[k]), lim[0], lim[1]) : num(x.value, 0);
                if (k === 'avatar_index' || k === 'avatar_offset_ms') v = Math.round(v);
                x.value = String(v); postCfg({ [k]: v });
                if (k === 'tempo') applyAudio();
                return;
            }
            if (x.dataset.dnAud) { const k = x.dataset.dnAud; aud[k] = x.type === 'checkbox' ? x.checked : x.type === 'range' ? num(x.value, 0) : x.value; pushAudio(x.dataset.dnAud); }
        });
        box.addEventListener('pointerup', () => { if (dragging) { const sk = box.querySelector('[data-dn-seek]'); if (sk) { dragging = false; seek(num(sk.value, 0)); } } });
    }
    function keys() {
        if (kbBound) return; kbBound = true;
        document.addEventListener('keydown', e => {
            if (!box || !box.isConnected || !box.offsetParent) return;
            if (e.key === 'Escape') { if (playing || cal || t0 > 0) { e.preventDefault(); stopAll('Gestoppt'); } return; }
            if ((e.key === ' ' || e.code === 'Space') && !e.ctrlKey && !e.metaKey && !e.altKey) {
                const el = e.target; if (el && el.closest && el.closest('input, select, textarea, button, a, [contenteditable]')) return;
                e.preventDefault(); if (playing) pause(); else start();
            }
        });
    }

    function render(which, el) {
        box = el; busy = false; cfg = Object.assign({}, DEF_CFG);
        box.classList.add('dn-root');
        box.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        bindTicks(); keys(); { const a = A(); music = a && a.loaded ? { name: a.fileName || '' } : null; readAudio(); }
        if (!box.__dn) { box.__dn = true; bind(); }
        const outs = A() && A().devices ? A().devices(false).then(d => d.outputs).catch(() => []) : Promise.resolve([]);
        Promise.all([load().catch(e => { st = { available: !/nur in der Windows/i.test(e.message), loaded: null, playing: false, t: 0, cfg: DEF_CFG }; if (st.available) toast(e.message, true); }), outs]).then(([, o]) => {
            outputs = Array.isArray(o) ? o : [];
            applyAudio(); view(); poll(); previewLoop();
        });
    }
    window.NexusDance = { render, stop: why => { stopAll(why || 'Panik'); }, status: () => ({ playing }) };
})();
