/* VRC Nexus 9.3 – 🎬 Clip-Rückblick (eigene Umsetzung, Werkzeuge → Bilder).
 *   Die letzten Minuten des VRChat-Fensters (oder eines gewählten Bildschirms) liegen in einem rollenden Puffer NUR im Arbeitsspeicher;
 *   auf Knopfdruck, Tastenkürzel oder Stream-Deck-Taste werden die letzten 30/60/120/300 s als WebM-Datei im gewählten Ordner gespeichert.
 *   Aus (nie beim Start von selbst), deutlich sichtbare Aufnahme-Anzeige, nichts wird hochgeladen, Panik/Privat-Modus verwerfen den Puffer sofort.
 *   Die Logik steckt in nexus-capcore.js (getestet); hier sind nur die Anschlüsse zu getDisplayMedia/MediaRecorder und die Oberfläche.
 */
(function () {
    const UI = window.NexusUI, Core = window.NexusCapCore;
    if (!UI || !Core) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const card = (title, inner, sz) => '<div class="nc-card' + (sz ? ' sz-' + sz : '') + '"><h4>' + title + '</h4>' + inner + '</div>';
    const fmtBytes = b => b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
    const clock = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

    // ---------------------------------------------------------------- Aufnahme-Anzeige für alle Seiten (auch für die Musik-Visualisierung)
    const ind = { items: {}, el: null };
    function drawInd() {
        if (!ind.el) {
            ind.el = document.createElement('div');
            ind.el.className = 'cv-ind'; ind.el.setAttribute('role', 'status'); ind.el.setAttribute('aria-live', 'polite');
            ind.el.addEventListener('click', e => { const b = e.target.closest('[data-cv-stop]'); if (b && ind.items[b.dataset.cvStop]) ind.items[b.dataset.cvStop].stop(); const o = e.target.closest('[data-cv-open]'); if (o && window.NexusOpenTool) window.NexusOpenTool(o.dataset.cvOpen); });
            document.body.appendChild(ind.el);
        }
        const keys = Object.keys(ind.items);
        ind.el.hidden = !keys.length;
        ind.el.innerHTML = keys.map(k => { const i = ind.items[k]; return '<div class="cv-pill"><span class="cv-dot" aria-hidden="true"></span><button type="button" class="cv-pl" data-cv-open="' + esc(i.tool) + '">' + esc(i.text) + '</button>'
            + '<button type="button" class="btn btn-sm" data-cv-stop="' + esc(k) + '">\uE036 ' + esc(T('Stopp')) + '</button></div>'; }).join('');
    }
    window.NexusCapInd = { set(key, item) { if (item) ind.items[key] = item; else delete ind.items[key]; drawInd(); } };

    // ---------------------------------------------------------------- Zustand
    let st = null, box = null, blocked = false, sources = [], statTimer = null, pollTimer = null, saving = false;
    const mime = () => ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const cfg = () => (st && st.cfg) || { on: false, minutes: 2, source: 'window', screen: '', secs: 60, dir: '', audio: false, bitrate: 2500, mem_mb: 300, notify: true };

    const engine = new Core.ClipEngine({
        now: () => Date.now(), setInterval: (f, ms) => setInterval(f, ms), clearInterval: id => clearInterval(id), setTimeout: (f, ms) => setTimeout(f, ms),
        MediaRecorder: window.MediaRecorder, Blob: window.Blob, mime: mime(),
        blocked: () => blocked,
        arm: () => api('clip_arm'),
        getStream: c => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: { max: 1920 }, height: { max: 1080 } }, audio: !!c.audio }),
        save: async (blob, meta) => {
            const body = new FormData(); body.append('act', 'clip_save'); body.append('secs', String(meta.secs)); body.append('short', meta.short ? '1' : ''); body.append('file', blob, 'clip.webm');
            const r = await fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body }), d = await r.json();
            if (!r.ok || d.error) throw new Error(d.error || 'Fehler ' + r.status);
            return d;
        },
        onChange: (s, why) => { report(s); drawState(s); if (why && why !== 'start' && why !== 'tick' && why !== 'stop') toast(T(why), true); },
    });
    function drawState(s) {
        s = s || engine.status();
        window.NexusCapInd.set('clips', s.running ? { tool: 'cv:clips', text: '\uE047 ' + T('Clip-Rückblick läuft') + ' · ' + clock(s.secs) + ' · ' + fmtBytes(s.bytes), stop: () => stop() } : null);
        if (box && box.isConnected) {
            const e = box.querySelector('[data-cv-live]'); if (e) e.textContent = s.running ? clock(s.secs) + ' · ' + fmtBytes(s.bytes) : '–';
        }
    }
    function report(s) { api('clip_report', { recording: s.running ? '1' : '', secs: s.secs, bytes: s.bytes }).then(r => { blocked = !!r.blocked; if (blocked && engine.running) engine.stop('Panik oder Privat-Modus – der Puffer wurde verworfen.'); }).catch(() => {}); }
    async function start() {
        try { st = await api('clip_set', { on: '1' }); await engine.start(cfg()); }
        catch (e) { engine.stop(); await api('clip_set', { on: '0' }).then(r => { st = r; }).catch(() => {}); throw new Error(/NotAllowed|NotFound|Abort/.test(String(e.name)) || !e.message ? T('Die Aufnahme konnte nicht gestartet werden – läuft VRChat? (Oder anderen Bildschirm wählen.)') : T(e.message)); }
        pollTimer = setInterval(() => { if (!engine.running) { clearInterval(pollTimer); return; } report(engine.status()); }, 2000);
    }
    async function stop() { engine.stop(); clearInterval(pollTimer); try { st = await api('clip_set', { on: '0' }); } catch (e) { /* egal */ } view(); }
    /** Zugriff für Tastenkürzel / Stream Deck / Panik (main.js ruft das über executeJavaScript) */
    async function saveNow(secs) {
        if (saving) return { ok: false, error: T('Es wird schon gespeichert.') };
        saving = true;
        try { const r = await engine.saveNow(secs || cfg().secs); refreshFiles(); return { ok: true, msg: r.msg }; }
        catch (e) { return { ok: false, error: T(e.message) }; }
        finally { saving = false; }
    }
    function discard() { if (engine.running) engine.stop('Panik oder Privat-Modus – der Puffer wurde verworfen.'); blocked = true; clearInterval(pollTimer); }
    window.NexusClips = { saveNow, discard, status: () => engine.status(), render };

    // ---------------------------------------------------------------- Oberfläche
    const optList = (list, cur) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
    function view() {
        if (!box) return;
        const c = cfg(), s = engine.status(), plan = Core.planBuffer(c), avail = st ? st.avail : true;
        const running = s.running;
        const status = (blocked || (st && st.blocked) ? '<p class="cv-warn" role="alert">\uE035 ' + esc(T('Gesperrt: Panik oder Privat-Modus – es wird nichts aufgenommen, bis du Entwarnung gibst.')) + '</p>' : '')
            + (!avail ? '<p class="small muted">' + esc(T('Die Aufnahme gibt es nur in der Windows-App.')) + '</p>' : '')
            + '<p class="cv-state ' + (running ? 'on' : '') + '"><span class="cv-dot" aria-hidden="true"></span> <b>' + esc(running ? T('Aufnahme läuft') : T('Aus')) + '</b> · <span data-cv-live>' + (running ? clock(s.secs) + ' · ' + fmtBytes(s.bytes) : '–') + '</span></p>'
            + '<p class="small muted">' + esc(T('Der Rückblick bleibt aus, bis du ihn startest – auch nach einem Neustart der App. Die Aufnahme liegt nur im Arbeitsspeicher und wird nie hochgeladen. Bei Panik und im Privat-Modus wird sie sofort verworfen.')) + '</p>'
            + '<div class="nc-row">' + (running ? '<button type="button" class="btn" data-cv="stop">\uE036 ' + esc(T('Rückblick stoppen')) + '</button>' : '<button type="button" class="btn btn-gold" data-cv="start"' + (avail && !blocked ? '' : ' disabled') + '>● ' + esc(T('Rückblick starten')) + '</button>') + '</div>'
            + '<div class="nc-row"><label class="small">' + esc(T('Letzte')) + ' <select data-cv-secs>' + optList(Core.SAVE_SECS.filter(x => x <= c.minutes * 60).map(x => [x, x >= 60 ? (x / 60) + ' ' + T('Min.') : x + ' ' + T('Sek.')]), c.secs) + '</select></label>'
            + '<button type="button" class="btn" data-cv="save"' + (running ? '' : ' disabled') + '>\uE047 ' + esc(T('Jetzt speichern')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Auch per Tastenkürzel (Einstellungen → System → Tastenkürzel) und Stream Deck.')) + ' ' + esc(T('Der Clip ist mindestens so lang wie gewünscht, ist weniger im Puffer, wird er kürzer.')) + '</p>';
        const setCard = '<div class="cv-form"><label class="small"><span>' + esc(T('Zeitfenster')) + '</span><select data-cv-set="minutes"' + (running ? ' disabled' : '') + '>' + optList([1, 2, 3, 4, 5].map(x => [x, x + ' ' + T('Min.')]), c.minutes) + '</select></label>'
            + '<label class="small"><span>' + esc(T('Quelle')) + '</span><select data-cv-set="source"' + (running ? ' disabled' : '') + '><option value="window"' + (c.source === 'window' && !c.screen ? ' selected' : '') + '>' + esc(T('VRChat-Fenster')) + '</option><option value="screen"' + (c.source === 'screen' && !c.screen ? ' selected' : '') + '>' + esc(T('Hauptbildschirm')) + '</option>'
            + sources.map(x => '<option value="id:' + esc(x.id) + '"' + (c.screen === x.id ? ' selected' : '') + '>' + esc((x.kind === 'screen' ? '\uE05A ' : '\uE05A ') + x.name) + '</option>').join('') + '</select></label>'
            + '<label class="small"><span>' + esc(T('Qualität')) + '</span><select data-cv-set="bitrate"' + (running ? ' disabled' : '') + '>' + optList([[1500, T('sparsam')], [2500, T('normal')], [4000, T('hoch')]], c.bitrate) + '</select></label>'
            + '<label class="small"><span>' + esc(T('Speichergrenze (MB)')) + '</span><input type="number" min="100" max="1000" step="50" data-cv-set="mem_mb" value="' + c.mem_mb + '"' + (running ? ' disabled' : '') + '></label>'
            + '<label class="small cv-wide"><span>' + esc(T('Zielordner')) + '</span><input type="text" data-cv-set="dir" value="' + esc(c.dir) + '" placeholder="' + esc(st ? st.dir : '') + '"></label></div>'
            + '<label class="check small"><input type="checkbox" data-cv-set="audio"' + (c.audio ? ' checked' : '') + (running ? ' disabled' : '') + '> ' + esc(T('Systemton mit aufnehmen (standardmäßig aus)')) + '</label>'
            + '<label class="check small"><input type="checkbox" data-cv-set="notify"' + (c.notify ? ' checked' : '') + '> ' + esc(T('Meldung nach dem Speichern')) + '</label>'
            + (plan.ok ? '<p class="small muted">' + esc(T('Höchstens etwa')) + ' ' + fmtBytes(plan.worstBytes) + ' ' + esc(T('im Arbeitsspeicher')) + (plan.limited ? ' · ' + esc(T('Qualität wird wegen der Speichergrenze verringert')) : '') + '.</p>' : '<p class="cv-warn">' + esc(T(plan.reason)) + '</p>')
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-cv="sources">⟳ ' + esc(T('Fenster und Bildschirme neu einlesen')) + '</button><button type="button" class="btn btn-sm" data-cv="folder">\uE043 ' + esc(T('Ordner öffnen')) + '</button></div>';
        const files = (st && st.files) || [];
        const list = files.length ? '<div class="cv-files">' + files.map(f => '<div class="nc-mrow"><b data-no-i18n>' + esc(f.name) + '</b><span class="small muted">' + fmtBytes(f.bytes) + '</span><span class="small muted">' + esc(new Date(f.at * 1000).toLocaleString()) + '</span></div>').join('') + '</div>'
            : '<div class="nc-empty">' + esc(T('Noch keine Clips gespeichert.')) + '</div>';
        box.innerHTML = '<div class="nc-grid">' + card('\uE047 ' + esc(T('Clip-Rückblick')), status, 'm') + card('\uE03B ' + esc(T('Einstellungen')), setCard, 'm') + card('\uE043 ' + esc(T('Letzte Clips')), list + '<p class="small muted">' + esc(T('Ordner')) + ': <span data-no-i18n>' + esc(st ? st.dir : '') + '</span></p>', 'xl') + '</div>';
    }
    const load = () => api('clip_get').then(r => { st = r; blocked = !!r.blocked; if (r.cfg.on && !engine.running) return api('clip_set', { on: '0' }).then(x => { st = x; }); }).catch(e => toast(e.message, true));
    const refreshFiles = () => api('clip_get').then(r => { st = r; if (box && box.isConnected && !box.contains(document.activeElement)) view(); }).catch(() => {});
    const readSources = () => api('clip_sources').then(r => { sources = r.list.filter(x => !/^VRC Nexus/i.test(x.name)); }).catch(() => { sources = []; });
    function save(k, v) {
        const o = {}; o[k] = v;
        if (k === 'source' && /^id:/.test(String(v))) { o.source = (sources.find(x => 'id:' + x.id === v) || {}).kind === 'screen' ? 'screen' : 'window'; o.screen = String(v).slice(3); }
        else if (k === 'source') o.screen = '';
        return api('clip_set', o).then(r => { st = r; view(); }).catch(e => { toast(e.message, true); load().then(view); });
    }
    function render(_v, el) {
        box = el; clearInterval(statTimer);
        if (!box.dataset.cv) {
            box.dataset.cv = '1';
            box.addEventListener('change', e => {
                const x = e.target;
                if (x.dataset.cvSecs !== undefined) return save('secs', x.value);
                if (x.dataset.cvSet) save(x.dataset.cvSet, x.type === 'checkbox' ? (x.checked ? '1' : '0') : x.value);
            });
            box.addEventListener('click', e => {
                const b = e.target.closest('[data-cv]'); if (!b) return;
                const k = b.dataset.cv;
                if (k === 'start') { b.disabled = true; start().then(() => { view(); toast('● ' + T('Rückblick läuft.')); }).catch(x => { toast(x.message, true); view(); }); }
                if (k === 'stop') stop();
                if (k === 'save') { b.disabled = true; saveNow(Number((box.querySelector('[data-cv-secs]') || {}).value) || cfg().secs).then(r => { toast(r.ok ? r.msg : '\uE01E ' + r.error, !r.ok); view(); }); }
                if (k === 'sources') readSources().then(view);
                if (k === 'folder') api('clip_open').catch(x => toast(x.message, true));
            });
        }
        box.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        Promise.all([load(), readSources()]).then(view);
        statTimer = setInterval(() => { if (!box.isConnected || box.closest('[hidden]')) { clearInterval(statTimer); return; } drawState(); }, 1000);
    }
    // nach dem Start nichts von selbst aufnehmen: ein „an“ aus der letzten Sitzung wird zurückgesetzt
    api('clip_get').then(r => { if (r.cfg && r.cfg.on && !engine.running) api('clip_set', { on: '0' }).catch(() => {}); }).catch(() => {});
})();
