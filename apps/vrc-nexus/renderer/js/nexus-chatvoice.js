/* VRC Nexus 9.9 – 🎙 Sprach-Nachrichten im Privat-Chat (Oberfläche). Eigene Umsetzung.
 * Aufnahme: MediaRecorder (WebM/Opus aus Chromium) über das Mikrofon der Audio-Einstellungen (NexusAudio.openMic), höchstens 2 Minuten.
 *   Push-to-Talk: Knopf gedrückt halten → loslassen sendet; kurz klicken (oder Enter/Leertaste) = Start/Stopp; Tastenkürzel Alt+V halten
 *   (im offenen Chat), Esc bricht ab. Die Wellenform (64 Werte) wird hier aus der eigenen Aufnahme berechnet – kein Server.
 * Senden/Verschlüsseln macht das Backend (chat_voice: AES-256-GCM, Schlüssel + Hash nur in der E2E-Nachricht).
 * Wiedergabe: nexus.php?chvoice=<conv>:<id> (Backend prüft Hash + GCM), Abspielen/Pause, Geschwindigkeit 1× / 1,5× / 2×.
 * Transkript: optional, die Aufnahme wird hier auf 16 kHz mono umgerechnet und lokal an whisper.cpp gegeben (chat_voice_tx) – nie Cloud.
 * Panik/Privat-Modus: Knöpfe gesperrt; das Ereignis „nexus-nsfw-off“ bricht eine laufende Aufnahme ab und stoppt die Wiedergabe.
 *   Panik von außen (Uhr, Handy, Stream Deck, Safeword, Privat-Modus) hat keinen Push-Weg in die Oberfläche – deshalb fragt dieses Modul,
 *   solange aufgenommen oder abgespielt wird, jede Sekunde lokal chat_voice_state ab (blocked / Panik-Zähler gen) und stoppt sofort:
 *   Aufnahme verworfen, Mikrofon-Spur beendet, Wiedergabe aus, Blob-URL widerrufen. Zusätzlich prüft der Chat-Abruf voice_blocked.
 * Alle Klicks über data-Attribute (keine Inline-Handler, CSP). API: NexusChatVoice.init(hooks) · recHtml(o) · msgHtml(m, conv, o) · stop() */
(function () {
    'use strict';
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const MAX_MS = 120000, BARS = 32;
    const SPEEDS = [1, 1.5, 2];
    let hooks = { uid: () => '', after: () => {}, host: () => null };
    const R = { rec: null, stream: null, chunks: [], t0: 0, timer: null, hold: false, downAt: 0, cancel: false, busy: false, key: false };
    const P = { audio: null, ref: '', url: '', speed: (() => { try { const v = Number(localStorage.getItem('nxc:vspeed')); return SPEEDS.includes(v) ? v : 1; } catch (e) { return 1; } })() };
    const fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const blockedOf = o => !!(o && o.voice && o.voice.blocked);

    // ---------- Anzeige ----------
    function recHtml(o) {
        const off = !o || !o.ready || blockedOf(o);
        const tt = blockedOf(o) ? T('Gesperrt: Panik oder Privat-Modus') : T('Sprach-Nachricht: gedrückt halten (oder Alt+V halten), loslassen sendet – kurz klicken startet und stoppt');
        if (R.rec) return '<button type="button" class="btn btn-sm btn-danger ch-vrec on" data-chvrec="1" aria-pressed="true" title="' + esc(T('Aufnahme beenden und senden')) + '">\uE037 <span class="ch-vrec-t">' + fmt(Date.now() - R.t0) + '</span></button>'
            + '<button type="button" class="btn btn-sm" data-chvcancel="1" title="' + esc(T('Aufnahme verwerfen')) + '" aria-label="' + esc(T('Aufnahme verwerfen')) + '">✕</button>';
        return '<button type="button" class="btn btn-sm ch-vrec" data-chvrec="1" aria-pressed="false" title="' + esc(tt) + '" aria-label="' + esc(T('Sprach-Nachricht aufnehmen')) + '"' + (off ? ' disabled' : '') + '>\uE04B</button>';
    }
    function bars(w64) {
        let raw = [];
        try { raw = Array.from(atob(String(w64 || '')), c => c.charCodeAt(0)); } catch (e) { raw = []; }
        if (!raw.length) raw = new Array(BARS).fill(40);
        const out = [];
        for (let i = 0; i < BARS; i++) { const a = Math.floor(i * raw.length / BARS), b = Math.max(a + 1, Math.floor((i + 1) * raw.length / BARS)); out.push(Math.max(...raw.slice(a, b))); }
        const max = Math.max(1, ...out);
        return out.map(v => '<i style="height:' + Math.max(12, Math.round(v / max * 100)) + '%"></i>').join('');
    }
    function msgHtml(m, conv, o) {
        const v = m.voice, ref = conv + ':' + m.id, playing = P.ref === ref && P.audio && !P.audio.paused, blocked = blockedOf(o);
        return '<div class="ch-voice" data-vref="' + esc(ref) + '" data-vdur="' + (v.d || 0) + '">'
            + '<button type="button" class="btn btn-sm ch-vplay" data-chvplay="1" aria-label="' + esc(T(playing ? 'Pause' : 'Abspielen')) + '"' + (blocked ? ' disabled title="' + esc(T('Gesperrt: Panik oder Privat-Modus')) + '"' : '') + '>' + (playing ? '\uE035' : '▶') + '</button>'
            + '<span class="ch-wave" aria-hidden="true">' + bars(v.w) + '</span>'
            + '<span class="ch-vtime">' + fmt(v.d) + '</span>'
            + '<button type="button" class="btn btn-sm ch-vspeed" data-chvspeed="1" title="' + esc(T('Wiedergabe-Geschwindigkeit')) + '">' + String(P.speed).replace('.', ',') + '×</button>'
            + (o && o.voice && o.voice.stt && !v.tx ? '<button type="button" class="btn btn-sm" data-chvtx="1" title="' + esc(T('Transkript erstellen (nur lokal mit whisper.cpp, nie in der Cloud)')) + '"' + (blocked ? ' disabled' : '') + '>\uE002</button>' : '')
            + '</div>' + (v.tx ? '<div class="ch-vtx small"><span class="muted">\uE002 ' + esc(T('Transkript (lokal)')) + ':</span> ' + esc(v.tx) + '</div>' : '');
    }
    function paint() {
        document.querySelectorAll('.ch-voice').forEach(el => {
            const on = P.audio && el.dataset.vref === P.ref, b = el.querySelector('[data-chvplay]');
            if (b) { b.textContent = on && !P.audio.paused ? '\uE035' : '▶'; b.setAttribute('aria-label', T(on && !P.audio.paused ? 'Pause' : 'Abspielen')); }
            const sp = el.querySelector('[data-chvspeed]'); if (sp) sp.textContent = String(P.speed).replace('.', ',') + '×';
            const dur = Number(el.dataset.vdur) || 0, cur = on ? P.audio.currentTime * 1000 : 0, frac = on && dur ? Math.min(1, cur / dur) : 0;
            const is = el.querySelectorAll('.ch-wave i'); is.forEach((x, i) => x.classList.toggle('on', on && i < Math.round(frac * is.length)));
            const t = el.querySelector('.ch-vtime'); if (t) t.textContent = on && cur > 0 ? fmt(cur) + ' / ' + fmt(dur) : fmt(dur);
        });
    }
    function recPaint() { const t = document.querySelector('.ch-vrec-t'); if (t && R.rec) t.textContent = fmt(Date.now() - R.t0); }

    // ---------- Aufnahme ----------
    function mime() {
        const MR = window.MediaRecorder;
        if (!MR || !MR.isTypeSupported) return '';
        return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'].find(x => MR.isTypeSupported(x)) || '';
    }
    async function start(hold) {
        if (R.rec || R.busy) return;
        const host = hooks.host(), o = hooks.open && hooks.open();
        if (!hooks.uid() || !o || !o.ready) return;
        if (blockedOf(o)) return toast(T('Gesperrt: Panik oder Privat-Modus'), true);
        if (!window.MediaRecorder || !mime()) return toast(T('Aufnahme wird hier nicht unterstützt.'), true);
        R.busy = true; R.abort = false;
        try {
            R.stream = window.NexusAudio && window.NexusAudio.openMic ? await window.NexusAudio.openMic('', '', { echoCancellation: true, noiseSuppression: true }) : await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (e) { R.busy = false; return toast(T('Kein Zugriff aufs Mikrofon.'), true); }
        // Panik, während das Mikrofon noch aufging → sofort wieder zu
        const vs = await UI.api('chat_voice_state').catch(() => null);
        R.busy = false;
        if (R.abort || (vs && vs.blocked)) { release(); return; }
        R.chunks = []; R.cancel = false; R.hold = !!hold; R.t0 = Date.now(); R.uid = hooks.uid();
        const rec = new MediaRecorder(R.stream, { mimeType: mime(), audioBitsPerSecond: 32000 });
        rec.ondataavailable = e => { if (e.data && e.data.size) R.chunks.push(e.data); };
        rec.onstop = () => finish();
        R.rec = rec; rec.start(1000); guard();
        R.timer = setInterval(() => { recPaint(); if (Date.now() - R.t0 >= MAX_MS) stop(false); }, 250);
        if (host) hooks.rerender();
    }
    function stop(cancel) {
        if (!R.rec) return;
        R.cancel = !!cancel;
        clearInterval(R.timer);
        try { if (R.rec.state !== 'inactive') R.rec.stop(); else finish(); } catch (e) { finish(); }
    }
    function release() { if (R.stream) R.stream.getTracks().forEach(t => t.stop()); R.stream = null; }
    async function finish() {
        const dur = Math.min(MAX_MS, Date.now() - R.t0), chunks = R.chunks, type = (R.rec && R.rec.mimeType) || 'audio/webm', uid = R.uid, cancel = R.cancel;
        R.rec = null; R.chunks = []; release();
        hooks.rerender();
        if (cancel) return;
        if (dur < 700) return toast(T('Zu kurz – zum Aufnehmen gedrückt halten.'), true);
        const blob = new Blob(chunks, { type });
        const wave = await waveOf(blob).catch(() => '');
        const fd = new FormData();
        fd.append('act', 'chat_voice'); fd.append('uid', uid); fd.append('dur', String(dur)); fd.append('wave', wave); fd.append('file', blob, 'voice.webm');
        toast('\uE04B ' + T('Sprach-Nachricht wird verschlüsselt und gesendet …'));
        return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body: fd }).then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); if (hooks.uid() === uid) hooks.after(d); })
            .catch(x => toast(x.message, true));
    }
    /** 64 Spitzenwerte (0…255) aus der eigenen Aufnahme → Base64 */
    async function waveOf(blob) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return '';
        const ctx = new AC();
        try {
            const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
            const d = buf.getChannelData(0), n = 64, step = Math.max(1, Math.floor(d.length / n)), out = [];
            for (let i = 0; i < n; i++) { let p = 0; for (let j = i * step; j < Math.min(d.length, (i + 1) * step); j += 8) p = Math.max(p, Math.abs(d[j])); out.push(Math.min(255, Math.round(Math.sqrt(p) * 255))); }
            return btoa(String.fromCharCode(...out));
        } finally { ctx.close && ctx.close(); }
    }

    // ---------- Wiedergabe ----------
    async function play(el) {
        const ref = el.dataset.vref;
        if (P.audio && P.ref === ref) { if (P.audio.paused) P.audio.play().catch(() => {}); else P.audio.pause(); return paint(); }
        drop();
        // über fetch statt <audio src>: so läuft es auch in der Android-App (dort gibt es nexus.php nur über den fetch-Weg)
        P.ref = ref; paint();
        let url = '';
        try {
            const r = await fetch('nexus.php?chvoice=' + encodeURIComponent(ref), { credentials: 'same-origin' });
            if (!r.ok) throw new Error(r.status === 423 ? T('Gesperrt: Panik oder Privat-Modus') : T('Sprach-Nachricht nicht verfügbar (abgelaufen, gelöscht, gesperrt oder verändert).'));
            url = URL.createObjectURL(await r.blob());
        } catch (e) { P.ref = ''; paint(); return toast(e.message, true); }
        if (P.ref !== ref) { URL.revokeObjectURL(url); return; }
        const a = new Audio();
        a.preload = 'auto'; a.playbackRate = P.speed; a.preservesPitch = true;
        a.volume = window.NexusAudio && window.NexusAudio.volume ? window.NexusAudio.volume() : 1;
        if (window.NexusAudio && window.NexusAudio.applySink) await window.NexusAudio.applySink(a);
        a.src = url; P.url = url;
        a.addEventListener('timeupdate', paint); a.addEventListener('pause', paint); a.addEventListener('play', paint);
        a.addEventListener('ended', () => { paint(); });
        a.addEventListener('error', () => { P.ref = ''; paint(); toast(T('Sprach-Nachricht nicht verfügbar (abgelaufen, gelöscht, gesperrt oder verändert).'), true); });
        P.audio = a;
        a.play().catch(() => {});
        a.addEventListener('play', guard); guard();
        paint();
    }
    function speed() {
        P.speed = SPEEDS[(SPEEDS.indexOf(P.speed) + 1) % SPEEDS.length];
        try { localStorage.setItem('nxc:vspeed', String(P.speed)); } catch (e) { /* egal */ }
        if (P.audio) P.audio.playbackRate = P.speed;
        paint();
    }
    /** Wiedergabe beenden und die entschlüsselte Aufnahme aus dem Speicher der Oberfläche werfen */
    function drop() { if (P.audio) { P.audio.pause(); P.audio.removeAttribute('src'); P.audio.load(); } if (P.url) URL.revokeObjectURL(P.url); P.audio = null; P.url = ''; }
    function stopAll() { if (R.busy) R.abort = true; stop(true); release(); drop(); P.ref = ''; paint(); }
    // ---------- Wächter: Panik/Privat-Modus von außen ----------
    const W = { t: null, gen: null };
    const active = () => !!(R.rec || R.busy || (P.audio && !P.audio.paused));
    function guard() {
        if (W.t) return;
        W.t = setInterval(() => {
            if (!active()) { clearInterval(W.t); W.t = null; W.gen = null; return; }
            UI.api('chat_voice_state').then(d => {
                const hit = d && (d.blocked || (W.gen !== null && d.gen !== W.gen));
                if (d) W.gen = d.gen;
                if (hit) { stopAll(); toast(T('Gesperrt: Panik oder Privat-Modus'), true); }
            }).catch(() => {});
        }, 1000);
    }

    // ---------- Transkript (lokal) ----------
    /** PCM 16 kHz mono → WAV (16 Bit) */
    function wavOf(f32) {
        const n = f32.length, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
        w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
        for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f32[i])) * 0x7fff, true);
        return new Blob([b], { type: 'audio/wav' });
    }
    async function transcribe(el, btn) {
        const ref = el.dataset.vref, cut = ref.lastIndexOf(':'), uid = ref.slice(0, cut), id = ref.slice(cut + 1);
        btn.disabled = true; toast('\uE002 ' + T('Transkript wird lokal erstellt …'));
        try {
            const r = await fetch('nexus.php?chvoice=' + encodeURIComponent(ref), { credentials: 'same-origin' });
            if (!r.ok) throw new Error(T('Sprach-Nachricht nicht verfügbar (abgelaufen, gelöscht, gesperrt oder verändert).'));
            const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
            let buf; try { buf = await ctx.decodeAudioData(await r.arrayBuffer()); } finally { ctx.close && ctx.close(); }
            const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * 16000)), 16000), src = off.createBufferSource();
            src.buffer = buf; src.connect(off.destination); src.start();
            const pcm = (await off.startRendering()).getChannelData(0);
            const fd = new FormData();
            fd.append('act', 'chat_voice_tx'); fd.append('uid', uid); fd.append('ref', id); fd.append('file', wavOf(pcm), 'voice.wav');
            const d = await fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body: fd }).then(x => x.json());
            if (d.error) throw new Error(d.error);
            if (!d.text) toast(T('Keine Sprache erkannt.'));
            hooks.refresh();
        } catch (e) { toast(e.message, true); btn.disabled = false; }
    }

    // ---------- Ereignisse ----------
    const inChat = () => { const h = hooks.host(); return !!(h && h.isConnected && h.getClientRects().length && hooks.uid()); };
    document.addEventListener('pointerdown', e => {
        const b = e.target.closest && e.target.closest('[data-chvrec]');
        if (!b || b.disabled || e.button !== 0) return;
        e.preventDefault();
        if (R.rec) return;   // läuft schon (Klick-Modus) → Klick beendet in „click“
        R.downAt = Date.now(); R.pointer = true; start(true);
    });
    document.addEventListener('pointerup', () => {
        if (!R.pointer) return;
        R.pointer = false;
        if (R.rec && R.hold && Date.now() - R.downAt > 400) stop(false);   // gehalten → loslassen sendet
        else if (R.rec) R.hold = false;                                     // kurz geklickt → läuft weiter bis zum nächsten Klick
    });
    document.addEventListener('click', e => {
        const t = e.target;
        if (!t.closest) return;
        const rb = t.closest('[data-chvrec]');
        if (rb) { e.preventDefault(); if (e.detail === 0) { if (R.rec) stop(false); else start(false); } else if (R.rec && !R.hold && Date.now() - R.downAt > 400) stop(false); return; }
        if (t.closest('[data-chvcancel]')) { e.preventDefault(); stop(true); return; }
        const el = t.closest('.ch-voice');
        if (!el) return;
        const pb = t.closest('[data-chvplay]'); if (pb && !pb.disabled) { e.preventDefault(); play(el); return; }
        if (t.closest('[data-chvspeed]')) { e.preventDefault(); speed(); return; }
        const tb = t.closest('[data-chvtx]'); if (tb && !tb.disabled) { e.preventDefault(); transcribe(el, tb); }
    });
    // Alt+V halten = Push-to-Talk (nur im offenen Chat), Esc bricht ab
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && R.rec) { e.preventDefault(); stop(true); return; }
        if (!(e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyV' || e.key === 'v' || e.key === 'V'))) return;
        if (e.repeat || !inChat()) return;
        e.preventDefault();
        if (R.rec) return;
        R.key = true; start(true);
    });
    document.addEventListener('keyup', e => {
        if (!R.key || !(e.code === 'KeyV' || e.key === 'Alt' || e.key === 'v' || e.key === 'V')) return;
        R.key = false;
        if (R.rec) stop(false);
    });
    document.addEventListener('nexus-nsfw-off', stopAll);   // Panik: Aufnahme verwerfen, Wiedergabe aus
    document.addEventListener('visibilitychange', () => { if (document.hidden && R.rec && R.hold) stop(true); });

    window.NexusChatVoice = {
        init(h) { hooks = Object.assign(hooks, h || {}); },
        recHtml, msgHtml, paint, stop: stopAll, recording: () => !!R.rec, active,
    };
})();
