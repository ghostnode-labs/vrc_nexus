/* VRC Nexus – 🔊 gemeinsame Audio-Einstellungen (Einstellungen → Audio): Mikrofon, Ausgabegerät, Lautstärke, Mikrofon-Optionen.
 * Jede Funktion mit Ton fragt hier nach. Eine eigene Geräte-Wahl der Funktion hat Vorrang; leer = „wie in den Audio-Einstellungen“,
 * und ist dort nichts gewählt, gilt das Standardgerät des Systems. Geräte-IDs sind je Gerät verschieden – deshalb wird der Name mitgespeichert. */
(function () {
    'use strict';
    const md = () => navigator.mediaDevices || null;
    const S = () => (window.VRCX && window.VRCX.ui) || {};
    const subs = [];
    const flag = v => v === 'on' ? true : v === 'off' ? false : undefined;   // '' = nichts vorgegeben
    const dev = kind => (md() && md().enumerateDevices ? md().enumerateDevices() : Promise.resolve([])).then(l => l.filter(d => d.kind === kind && d.deviceId));
    async function devices(kind, ask) {
        let list = await dev(kind).catch(() => []);
        if (ask && list.length && !list.some(d => d.label) && md() && md().getUserMedia) {   // Namen gibt es erst nach einer Mikrofon-Freigabe
            try { const s = await md().getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); list = await dev(kind); } catch (e) { /* ohne Freigabe: ohne Namen */ }
        }
        return list.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications').map(d => ({ id: d.deviceId, label: d.label || '' }));
    }
    /** Gerät wählen: eigene Wahl der Funktion, sonst globale. → { id, label, global } (id '' = Systemstandard) */
    function pick(own, ownLabel, idKey, labelKey) {
        if (own) return { id: own, label: ownLabel || '', global: false };
        const s = S();
        return { id: String(s[idKey] || ''), label: String(s[labelKey] || ''), global: true };
    }
    const mic = (own, ownLabel) => pick(own, ownLabel, 'audio.mic_id', 'audio.mic_label');
    const speaker = (own, ownLabel) => pick(own, ownLabel, 'audio.out_id', 'audio.out_label');
    /** Gerät in der aktuellen Liste wiederfinden (ID, sonst Name) → deviceId oder '' */
    async function resolve(sel, kind) {
        if (!sel.id) return '';
        const list = await dev(kind).catch(() => []);
        if (!list.length || list.some(d => d.deviceId === sel.id)) return sel.id;
        const same = sel.label && list.find(d => d.label === sel.label);
        return same ? same.deviceId : '';
    }
    /** Mikrofon-Optionen: ohne globale Vorgabe bleibt base unverändert; `own` (true/false) einer Funktion hat Vorrang */
    function constraints(base, own) {
        const s = S(), out = Object.assign({}, base || {}), m = { echoCancellation: flag(s['audio.echo']), noiseSuppression: flag(s['audio.noise']), autoGainControl: flag(s['audio.agc']) };
        for (const k of Object.keys(m)) if (m[k] !== undefined && !(own && own[k] !== undefined)) out[k] = m[k];
        if (own) for (const k of Object.keys(own)) if (own[k] !== undefined) out[k] = own[k];
        return out;
    }
    /** Mikrofon öffnen: eigenes/globales Gerät, bei geänderter ID per Name, sonst Standard (mit Hinweis) */
    async function openMic(own, ownLabel, base, ownOpts) {
        const sel = mic(own, ownLabel), c = constraints(base, ownOpts);
        if (sel.id) {
            const id = await resolve(sel, 'audioinput');
            if (id) { try { return await md().getUserMedia({ audio: Object.assign({ deviceId: { exact: id } }, c) }); } catch (e) { /* weiter mit Standard */ } }
            if (window.NexusUI && NexusUI.toast) NexusUI.toast('\uE01E Mikrofon „' + (sel.label || '?') + '“ nicht gefunden – nehme das Standard-Mikrofon.', true);
        }
        return md().getUserMedia({ audio: c });
    }
    /** Globale Lautstärke 0…1 */
    function volume() { const v = Number(S()['audio.volume']); return isFinite(v) ? Math.max(0, Math.min(1, v / 100)) : 1; }
    /** Ausgabegerät eines <audio>/Audio-Elements setzen (eigene Wahl, sonst globale); ohne Wahl bleibt der Systemstandard */
    async function applySink(el, own, ownLabel) {
        const sel = speaker(own, ownLabel);
        if (!el || !el.setSinkId) return false;
        try {
            const id = sel.id ? await resolve(sel, 'audiooutput') : '';
            await el.setSinkId(id);   // Gerät gerade nicht da → Systemstandard
            return true;
        } catch (e) { return false; }
    }
    function onChange(cb) { if (typeof cb === 'function') subs.push(cb); }
    function changed() { subs.slice().forEach(cb => { try { cb(); } catch (e) { /* egal */ } }); }
    /** Testton (kurzer Dreiklang) auf dem gewählten Ausgabegerät mit der globalen Lautstärke */
    async function testTone() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        const ctx = new AC(), dest = ctx.createMediaStreamDestination ? ctx.createMediaStreamDestination() : null;
        const gain = ctx.createGain(); gain.gain.value = 0.25 * volume();
        const a = new Audio();
        if (dest && a.setSinkId) { gain.connect(dest); a.srcObject = dest.stream; await applySink(a); } else gain.connect(ctx.destination);
        const t0 = ctx.currentTime + 0.05;
        [523.25, 659.25, 783.99].forEach((f, i) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(gain);
            const t = t0 + i * 0.22; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.03); g.gain.linearRampToValueAtTime(0, t + 0.2);
            o.start(t); o.stop(t + 0.22);
        });
        if (dest && a.setSinkId) a.play().catch(() => {});
        setTimeout(() => { try { a.pause(); a.srcObject = null; ctx.close(); } catch (e) { /* egal */ } }, 1100);
        return true;
    }
    window.NexusAudio = { devices, mic, speaker, resolve, constraints, openMic, volume, applySink, onChange, changed, testTone, supported: !!(md() && md().enumerateDevices) };
})();
