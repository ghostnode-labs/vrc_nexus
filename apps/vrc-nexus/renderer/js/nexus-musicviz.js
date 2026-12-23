/* VRC Nexus 9.3 – 🎵 Musik-Visualisierung für Avatare über OSC (eigene Umsetzung, Werkzeuge → VR & Extras).
 *   Der Ton (Systemton per Loopback oder Mikrofon) wird mit einem WebAudio-AnalyserNode in Tiefen, Mitten, Höhen, Gesamtpegel und
 *   Takt-Impuls zerlegt, geglättet und – höchstens 20 Mal pro Sekunde – an die Avatar-Parameter geschickt, die du zugeordnet hast.
 *   Der Ton wird nur ausgewertet: nicht abgespielt, nicht gespeichert, nicht verschickt. Aus beim Start, Panik/Privat-Modus beenden sofort.
 *   Die Rechnung steckt in nexus-capcore.js (getestet); hier sind die Anschlüsse zum Ton und die Oberfläche.
 */
(function () {
    const UI = window.NexusUI, Core = window.NexusCapCore;
    if (!UI || !Core) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const card = (title, inner, sz) => '<div class="nc-card' + (sz ? ' sz-' + sz : '') + '"><h4>' + title + '</h4>' + inner + '</div>';
    const BAND_LABEL = { bass: 'Tiefen (Bass)', mid: 'Mitten', treble: 'Höhen', level: 'Gesamtpegel', beat: 'Takt-Impuls' };
    let st = null, box = null, mics = [], maps = [], lastV = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0 }, edit = false;
    const cfg = () => (st && st.cfg) || { on: false, source: 'system', mic: '', sens: 100, smooth: 60, rate: 15, maps: [] };

    const engine = new Core.VizEngine({
        now: () => Date.now(), setInterval: (f, ms) => setInterval(f, ms), clearInterval: id => clearInterval(id), AudioContext: window.AudioContext || window.webkitAudioContext,
        getStream: async c => {
            if (c.source === 'mic') return window.NexusAudio.openMic(c.mic, '', {}, { echoCancellation: false, noiseSuppression: false, autoGainControl: false });   // eigenes Mikrofon, sonst Einstellungen → Audio
            await api('mv_arm');
            const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
            s.getVideoTracks().forEach(t => { t.stop(); s.removeTrack(t); });   // das Bild wird sofort verworfen, nur der Systemton bleibt
            if (!s.getAudioTracks().length) throw new Error('Kein Systemton verfügbar.');
            return s;
        },
        send: v => api('mv_push', v),
        onFrame: v => { lastV = v; meter(v); },
        onStop: why => { window.NexusCapInd.set('viz', null); lastV = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0 }; meter(lastV); if (st && st.cfg.on) api('mv_set', { on: '0' }).then(r => { st = r; if (why) toast('\uE048 ' + T(why), true); view(); }).catch(() => {}); },
    });
    function meter(v) {
        if (!box || !box.isConnected) return;
        for (const k of Core.BAND_KEYS) {
            const m = box.querySelector('[data-mv-m="' + k + '"]'); if (!m) continue;
            const p = Math.round((v[k] || 0) * 100);
            m.firstElementChild.style.width = p + '%'; m.setAttribute('aria-valuenow', String(p)); m.nextElementSibling.textContent = p + ' %';
        }
    }
    function ind() { window.NexusCapInd.set('viz', engine.running ? { tool: 'cv:viz', text: '\uE048 ' + T('Musik-Visualisierung läuft'), stop: () => stop() } : null); }
    async function start() {
        st = await api('mv_set', { on: '1' });
        try { await engine.start(cfg()); } catch (e) { engine.stop(); st = await api('mv_set', { on: '0' }).catch(() => st); throw new Error(/NotAllowed|NotFound|Abort|Security/.test(String(e.name)) || !e.message ? T('Der Ton konnte nicht abgegriffen werden – Mikrofon erlaubt? Läuft Musik?') : T(e.message)); }
        ind();
    }
    async function stop() { engine.stop(); window.NexusCapInd.set('viz', null); try { st = await api('mv_set', { on: '0' }); } catch (e) { /* egal */ } view(); }
    window.NexusMusicViz = { stop: why => { if (engine.running) engine.stop(why); else window.NexusCapInd.set('viz', null); }, status: () => ({ running: engine.running }), render };

    const optList = (list, cur) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
    function mapRows() {
        const params = (st && st.params) || [];
        return maps.length ? maps.map((m, i) => '<div class="nc-mrow"><select data-mv-band="' + i + '" aria-label="' + esc(T('Band')) + '">' + optList(Core.BAND_KEYS.map(k => [k, T(BAND_LABEL[k])]), m.band) + '</select><span aria-hidden="true">→</span>'
            + '<input type="text" list="mvParams" data-mv-param="' + i + '" value="' + esc(m.param) + '" placeholder="' + esc(T('Parameter-Name')) + '" aria-label="' + esc(T('Parameter-Name')) + '">'
            + '<button type="button" class="btn btn-sm" data-mv="del" data-i="' + i + '" title="' + esc(T('Entfernen')) + '" aria-label="' + esc(T('Entfernen')) + '">✕</button></div>').join('') + '<datalist id="mvParams">' + params.map(p => '<option value="' + esc(p.name) + '">' + esc(p.type) + '</option>').join('') + '</datalist>'
            : '<div class="nc-empty">' + esc(T('Noch keine Zuordnung. Mit „＋ Zuordnung“ ein Band einem Avatar-Parameter zuweisen.')) + '</div>';
    }
    function view() {
        if (!box) return;
        const c = cfg(), running = engine.running, avail = st ? st.avail : true, blocked = st && st.blocked;
        const ctl = (blocked ? '<p class="cv-warn" role="alert">\uE035 ' + esc(T('Gesperrt: Panik oder Privat-Modus – die Visualisierung startet erst nach der Entwarnung.')) + '</p>' : '')
            + (!avail ? '<p class="small muted">' + esc(T('Die Musik-Visualisierung gibt es nur in der Windows-App.')) + '</p>' : '')
            + '<p class="cv-state ' + (running ? 'on' : '') + '"><span class="cv-dot" aria-hidden="true"></span> <b>' + esc(running ? T('Visualisierung läuft') : T('Aus')) + '</b></p>'
            + '<div class="nc-row">' + (running ? '<button type="button" class="btn" data-mv="stop">\uE036 ' + esc(T('Visualisierung stoppen')) + '</button>' : '<button type="button" class="btn btn-gold" data-mv="start"' + (avail && !blocked ? '' : ' disabled') + '>▶ ' + esc(T('Visualisierung starten')) + '</button>') + '</div>'
            + '<div class="cv-form"><label class="small"><span>' + esc(T('Tonquelle')) + '</span><select data-mv-set="source"' + (running ? ' disabled' : '') + '>' + optList([['system', T('Systemton (was der PC abspielt)')], ['mic', T('Mikrofon')]], c.source) + '</select></label>'
            + (c.source === 'mic' ? '<label class="small"><span>' + esc(T('Mikrofon')) + '</span><select data-mv-set="mic"' + (running ? ' disabled' : '') + '><option value="">' + esc(T('wie in den Audio-Einstellungen')) + '</option>' + mics.map(d => '<option value="' + esc(d.deviceId) + '"' + (c.mic === d.deviceId ? ' selected' : '') + '>' + esc(d.label || T('Mikrofon')) + '</option>').join('') + '</select></label>' : '') + '</div>'
            + '<p class="small muted">' + esc(T('Der Ton wird nur ausgewertet – nicht abgespielt, gespeichert oder verschickt. Die Visualisierung bleibt aus, bis du sie startest. Bei Panik und im Privat-Modus endet sie sofort.')) + '</p>';
        const live = '<div class="cv-meters">' + Core.BAND_KEYS.map(k => '<div class="cv-meter"><span class="small">' + esc(T(BAND_LABEL[k])) + '</span><div class="cv-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round((lastV[k] || 0) * 100) + '" aria-label="' + esc(T(BAND_LABEL[k])) + '" data-mv-m="' + k + '"><i style="width:' + Math.round((lastV[k] || 0) * 100) + '%"></i></div><span class="small cv-pct">' + Math.round((lastV[k] || 0) * 100) + ' %</span></div>').join('') + '</div>'
            + '<p class="small muted">' + esc(T('Gesendet')) + ': ' + (st ? st.stats.sent : 0) + ' · ' + esc(T('höchstens')) + ' ' + c.rate + ' Hz</p>';
        const tune = '<div class="cv-form">'
            + '<label class="small cv-wide"><span>' + esc(T('Empfindlichkeit')) + ': <b data-mv-o="sens">' + c.sens + ' %</b></span><input type="range" min="10" max="300" step="5" value="' + c.sens + '" data-mv-set="sens"></label>'
            + '<label class="small cv-wide"><span>' + esc(T('Glättung')) + ': <b data-mv-o="smooth">' + c.smooth + ' %</b></span><input type="range" min="0" max="95" step="5" value="' + c.smooth + '" data-mv-set="smooth"></label>'
            + '<label class="small cv-wide"><span>' + esc(T('Senderate')) + ': <b data-mv-o="rate">' + c.rate + ' Hz</b></span><input type="range" min="1" max="' + Core.MAX_HZ + '" step="1" value="' + c.rate + '" data-mv-set="rate"></label></div>'
            + '<p class="small muted">' + esc(T('Mehr Glättung = ruhigere Bewegung. Die Senderate ist auf 20 Hz begrenzt, damit VRChat nicht überlastet wird.')) + '</p>';
        const map = '<p class="small muted">' + esc(T('Die Werte gehen von 0 bis 1. Zahl-Parameter (int) bekommen 0–255, Schalter (bool) schalten ab 50 %. Die Liste kommt vom aktuell getragenen Avatar; 18+-Parameter bleiben ohne Freischaltung gesperrt.')) + '</p>' + mapRows()
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-mv="add">＋ ' + esc(T('Zuordnung')) + '</button><button type="button" class="btn btn-sm" data-mv="savemap">\uE000 ' + esc(T('Zuordnung speichern')) + '</button><button type="button" class="btn btn-sm" data-mv="reload">⟳ ' + esc(T('Parameter neu einlesen')) + '</button></div>'
            + ((st && st.params && st.params.length) ? '' : '<p class="small muted">' + esc(T('Keine Parameter erkannt – du kannst Namen auch von Hand eintragen (OSC muss in VRChat an sein).')) + '</p>');
        box.innerHTML = '<div class="nc-grid">' + card('\uE048 ' + esc(T('Musik-Visualisierung')), ctl, 'm') + card('\uE054 ' + esc(T('Live-Anzeige')), live, 'm') + card('\uE03B ' + esc(T('Regler')), tune, 'm') + card('\uE05E ' + esc(T('Zuordnung')), map, 'xl') + '</div>';
        edit = false;
    }
    const load = () => api('mv_get').then(r => { st = r; if (!maps.length || !edit) maps = (r.cfg.maps || []).map(m => Object.assign({}, m)); if (r.cfg.on && !engine.running) return api('mv_set', { on: '0' }).then(x => { st = x; }); }).catch(e => toast(e.message, true));
    const readMics = () => (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices ? navigator.mediaDevices.enumerateDevices().then(l => { mics = l.filter(d => d.kind === 'audioinput'); }).catch(() => {}) : Promise.resolve());
    function setCfg(k, v, again) {
        const o = {}; o[k] = v;
        return api('mv_set', o).then(r => { st = r; if (engine.running) engine.update(r.cfg); if (again) view(); }).catch(e => { toast(e.message, true); load().then(view); });
    }
    function saveMaps() {
        return api('mv_set', { maps: JSON.stringify(maps.filter(m => m.param.trim())) }).then(r => { st = r; maps = r.cfg.maps.map(m => Object.assign({}, m)); toast('\uE00C ' + T('Zuordnung gespeichert.')); view(); }).catch(e => toast(e.message, true));
    }
    function render(_v, el) {
        box = el;
        if (!box.dataset.mv) {
            box.dataset.mv = '1';
            box.addEventListener('input', e => {
                const x = e.target;
                if (x.dataset.mvSet && x.type === 'range') { const o = box.querySelector('[data-mv-o="' + x.dataset.mvSet + '"]'); if (o) o.textContent = x.value + (x.dataset.mvSet === 'rate' ? ' Hz' : ' %'); }
                if (x.dataset.mvParam !== undefined) { edit = true; maps[Number(x.dataset.mvParam)].param = x.value.trim().slice(0, 64); }
            });
            box.addEventListener('change', e => {
                const x = e.target;
                if (x.dataset.mvSet) return setCfg(x.dataset.mvSet, x.value, x.dataset.mvSet === 'source');
                if (x.dataset.mvBand !== undefined) { edit = true; maps[Number(x.dataset.mvBand)].band = x.value; }
            });
            box.addEventListener('click', e => {
                const b = e.target.closest('[data-mv]'); if (!b) return;
                const k = b.dataset.mv;
                if (k === 'start') { b.disabled = true; start().then(() => { view(); toast('▶ ' + T('Visualisierung läuft.')); }).catch(x => { toast(x.message, true); view(); }); }
                if (k === 'stop') stop();
                if (k === 'add') { if (maps.length >= 12) return toast(T('Höchstens 12 Zuordnungen.'), true); edit = true; maps.push({ band: 'bass', param: '' }); view(); edit = true; const i = box.querySelectorAll('[data-mv-param]'); if (i.length) i[i.length - 1].focus(); }
                if (k === 'del') { maps.splice(Number(b.dataset.i), 1); edit = true; saveMaps(); }
                if (k === 'savemap') saveMaps();
                if (k === 'reload') load().then(view);
            });
        }
        box.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        Promise.all([load(), readMics()]).then(view);
    }
    // nach dem Start nichts von selbst abgreifen: ein „an“ aus der letzten Sitzung wird zurückgesetzt
    api('mv_get').then(r => { if (r.cfg && r.cfg.on && !engine.running) api('mv_set', { on: '0' }).catch(() => {}); }).catch(() => {});
})();
