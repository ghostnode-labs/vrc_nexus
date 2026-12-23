/* VRC Nexus 9.0 – ⏳ Instanz-Warteschlange (eigene Umsetzung):
 *   Eine volle Instanz „vormerken“: Nexus prüft in großen Abständen, ob ein Platz frei ist, und schickt dir dann die Selbst-Einladung.
 *   Karte unter Werkzeuge → Alltag; der Knopf „In Warteschlange“ steht im Instanz-Fenster, wenn die Instanz voll ist.
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const card = (title, inner, sz) => '<div class="nc-card' + (sz ? ' sz-' + sz : '') + '"><h4>' + title + '</h4>' + inner + '</div>';
    const prefs = () => Object.assign({ interval: 45, max_min: 60, sound: true }, (UI.store && UI.store.get('iqPrefs', {})) || {});
    const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
    let box = null, timer = null, wasActive = false, st = null;

    /** Rohtext → Ort (wrld_…:Instanz); versteht den Ort selbst, vrchat://launch-Links und vrchat.com/home/launch-Links */
    function parseLoc(text) {
        text = String(text || '').trim();
        if (!text) return '';
        let m = /^wrld_[0-9a-f-]{36}:[^\s&?#]+$/i.exec(text);
        if (m) return text;
        try {
            const u = new URL(text.replace(/^vrchat:\/\/launch\?/i, 'https://x.invalid/?'));
            const id = u.searchParams.get('id');
            if (id && /^wrld_[0-9a-f-]{36}:/i.test(id)) return id;
            const w = u.searchParams.get('worldId'), i = u.searchParams.get('instanceId');
            if (w && i) return w + ':' + i;
        } catch (e) { /* kein Link */ }
        return '';
    }
    function beep() {
        try {
            const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
            const c = new C(), o = c.createOscillator(), g = c.createGain();
            o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(c.destination); o.start();
            setTimeout(() => { o.frequency.value = 1175; }, 180); setTimeout(() => { o.stop(); c.close(); }, 420);
        } catch (e) { /* kein Ton */ }
    }
    function view() {
        if (!box) return;
        const d = st || { active: false, status: 'idle' }, p = prefs(), df = d.defaults || {};
        let h = '';
        if (d.active) {
            h += card('\uE02B ' + esc(T('Warteschlange')),
                '<div class="vx-u-loc">' + (d.thumb ? UI.img(d.thumb, 'vx-u-world', '') : '') + '<div><b>' + esc(d.world || T('Unbekannte Welt')) + '</b><small data-no-i18n>' + esc(d.location) + '</small></div></div>'
                + '<div class="vx-kpis sm"><div><b>' + (d.users === null || d.capacity === null ? '–' : d.users + ' / ' + d.capacity) + '</b><span>' + esc(T('Spieler in der Instanz')) + '</span></div>'
                + '<div><b data-iq-f="next">' + clock(d.next_in) + '</b><span>' + esc(T('nächste Prüfung')) + '</span></div>'
                + '<div><b data-iq-f="el">' + clock(d.elapsed) + '</b><span>' + esc(T('Wartezeit')) + '</span></div>'
                + '<div><b data-iq-f="left">' + clock(d.left) + '</b><span>' + esc(T('Zeitlimit in')) + '</span></div></div>'
                + (d.errors ? '<p class="small warn">\uE01E ' + esc(T('Probleme bei VRChat – ich warte länger zwischen den Prüfungen.')) + (d.note ? ' (' + esc(d.note) + ')' : '') + '</p>' : '')
                + '<p class="small muted">' + esc(T('Sobald ein Platz frei ist, schicke ich dir die Selbst-Einladung und melde mich.')) + ' · ' + esc(T('Prüfungen')) + ': ' + d.checks + '</p>'
                + '<div class="nc-row"><button type="button" class="btn btn-gold" data-iqa="stop">\uE036 ' + esc(T('Warteschlange abbrechen')) + '</button></div>', 'm');
        } else {
            if (d.status === 'done') h += card('\uE00C ' + esc(T('Platz frei!')), '<p class="ok">' + esc(T('Die Einladung an dich ist unterwegs – im Spiel annehmen.')) + '</p>' + (d.world ? '<p class="small muted">' + esc(d.world) + '</p>' : ''), 's');
            else if (d.status === 'stopped' || d.status === 'ended') h += card('\uE036 ' + esc(T('Warteschlange beendet')), '<p class="small">' + esc(T(d.msg || '')) + '</p>' + (d.world ? '<p class="small muted">' + esc(d.world) + '</p>' : ''), 's');
            h += card('\uE02B ' + esc(T('In Warteschlange')),
                '<p class="small muted">' + esc(T('Für volle Instanzen: Nexus prüft nur alle paar Sekunden (nie schneller als alle 30 s) und schickt dir die Selbst-Einladung, sobald ein Platz frei ist. Es läuft immer nur eine Warteschlange.')) + '</p>'
                + '<div class="nc-row"><input type="text" id="iqLoc" placeholder="' + esc(T('Instanz einfügen (wrld_…:… oder Beitritts-Link)')) + '" style="flex:1;min-width:200px"></div>'
                + '<div class="nc-row"><label class="small">' + esc(T('Prüfen alle')) + ' <input type="number" id="iqInt" min="' + (df.min_interval || 30) + '" max="' + (df.max_interval || 300) + '" value="' + p.interval + '" style="width:80px"> s</label>'
                + '<label class="small">' + esc(T('Höchstdauer')) + ' <input type="number" id="iqMax" min="' + (df.min_max_min || 5) + '" max="' + (df.max_max_min || 240) + '" value="' + p.max_min + '" style="width:80px"> min</label>'
                + '<label class="small"><input type="checkbox" id="iqSnd"' + (p.sound ? ' checked' : '') + '> \uE030 ' + esc(T('Ton')) + '</label></div>'
                + '<div class="nc-row"><button type="button" class="btn btn-gold" data-iqa="start">\uE02B ' + esc(T('In Warteschlange')) + '</button></div>', 'm');
        }
        box.innerHTML = '<div class="nc-grid">' + h + '</div>';
    }
    function localTick() {
        if (!box || !st || !st.active) return;
        st.next_in = Math.max(0, st.next_in - 1); st.elapsed++; st.left = Math.max(0, st.left - 1);
        [['next', st.next_in], ['el', st.elapsed], ['left', st.left]].forEach(([k, v]) => { const e = box.querySelector('[data-iq-f="' + k + '"]'); if (e) e.textContent = clock(v); });
    }
    async function refresh() {
        try { st = await api('iq_state'); } catch (e) { return; }
        if (wasActive && !st.active && st.status === 'done' && st.sound) beep();
        const rerender = !box || !box.isConnected ? false : (wasActive !== st.active || (st.active && (box.dataset.iqs !== st.users + '/' + st.capacity + '/' + st.errors + '/' + st.checks)) || (!st.active && box.dataset.iqe !== String(st.ended)));
        wasActive = st.active;
        if (rerender) { if (box) { box.dataset.iqs = st.users + '/' + st.capacity + '/' + st.errors + '/' + st.checks; box.dataset.iqe = String(st.ended); } view(); }
    }
    function readForm() {
        const g = id => box.querySelector(id);
        const o = { interval: Number((g('#iqInt') || {}).value) || 45, max_min: Number((g('#iqMax') || {}).value) || 60, sound: !!(g('#iqSnd') || {}).checked };
        try { UI.store.set('iqPrefs', o); } catch (e) { /* egal */ }
        return o;
    }
    function render(v, el) {
        box = el; clearInterval(timer); wasActive = false; st = null; delete box.dataset.iqs; delete box.dataset.iqe;
        if (!box.dataset.iq) {
            box.dataset.iq = '1';
            box.addEventListener('click', e => {
                const b = e.target.closest('[data-iqa]'); if (!b) return;
                if (b.dataset.iqa === 'start') {
                    const loc = parseLoc((box.querySelector('#iqLoc') || {}).value);
                    if (!loc) { toast(T('Bitte eine gültige Instanz einfügen (wrld_…:…).'), true); return; }
                    api('iq_start', Object.assign({ location: loc }, readForm())).then(r => { toast(r.msg); st = r; refresh(); }).catch(x => toast(x.message, true));
                }
                if (b.dataset.iqa === 'stop') api('iq_stop').then(r => { toast(r.msg); refresh(); }).catch(x => toast(x.message, true));
            });
        }
        view();
        refresh();
        let n = 0;
        timer = setInterval(() => { if (!box || !box.isConnected || box.closest('[hidden]')) { clearInterval(timer); return; } localTick(); if (++n % 3 === 0) refresh(); }, 1000);
    }
    /** Aus dem Instanz-Fenster: sofort einreihen mit den zuletzt benutzten Einstellungen */
    function start(location) {
        const p = prefs();
        return api('iq_start', { location, interval: p.interval, max_min: p.max_min, sound: p.sound });
    }
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-iq]'); if (!b) return;
        e.preventDefault();
        start(b.dataset.iq).then(r => { toast(r.msg); if (UI.closeModal) UI.closeModal(); if (window.NexusOpenTool) window.NexusOpenTool('iq:queue'); }).catch(x => toast(x.message, true));
    });
    window.NexusQueue = { render, parseLoc, start };
})();
