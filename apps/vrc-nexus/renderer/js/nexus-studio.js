/* VRC Nexus 9.3 – 🎬 Stream-Studio (eigene Umsetzung): OBS-Szenen, Nexus-Szenen (OBS + Chatbox + Timer + Overlays in einem Klick),
 * Overlays (Adresse, Vorschau, Sichtbarkeit) und Alerts (Test, Verlauf) auf einer Seite. Nur Windows-App.
 * Alle Kacheln sitzen im 4er-Raster (Klassen sz-s|m|l|xl, .rc-grid wird vom Mauerwerk gepackt).
 */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('ssBox');
    if (!UI || !box) return;
    const esc = UI.esc, api = UI.api;
    const T = s => (window.t ? window.t(s) : s);
    const loc = () => (window.nxLoc ? window.nxLoc() : undefined);
    const card = (cls, title, inner, key) => '<section class="panel ' + cls + '" data-card="' + esc(key) + '"><h3>' + title + '</h3>' + inner + '</section>';
    const fail = e => UI.toast('\uE01E ' + (e.message || e), true);
    const hm = ts => new Date(ts).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
    let d = null, editing = null, prev = UI.store.get('ssPrev', 'bar'), timer = null;
    const ovName = id => ((d.overlays.find(o => o.id === id) || {}).name) || id;

    function hero() {
        const on = d.overlays.filter(o => !o.hidden).length, cur = d.presets.find(p => p.id === d.cur);
        const k = [['\uE047', d.obs.connected ? T('verbunden') : T('getrennt'), 'OBS'], ['\uE034', cur ? cur.name : '–', 'Nexus-Szene'], ['\uE047', on + ' / ' + d.overlays.length, 'Overlays sichtbar'], ['\uE047', d.obs.last || '–', 'Letzte Szene']];
        return '<div class="rc-hero"><h2>\uE047 ' + esc(T('Stream-Studio')) + '</h2><div class="rc-kpis">' + k.map(x => '<div><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b><small>' + esc(T(x[2])) + '</small></div>').join('') + '</div>'
            + (d.panic ? '<p class="ss-panic" role="alert">\uE01E ' + esc(T('Panik oder Privat-Modus: alle Overlays sind leer, Nexus-Szenen sind gesperrt – bis zur Entwarnung.')) + '</p>' : '') + '</div>';
    }
    function scenes() {
        const o = d.obs;
        let h = '';
        if (!o.on) h += '<p class="small muted">' + esc(T('OBS ist noch nicht eingerichtet.')) + '</p><button type="button" class="btn btn-sm" data-ss="setup">\uE047 ' + esc(T('OBS einrichten')) + '</button>';
        else {
            h += '<p class="small">' + (o.connected ? '\uE100 ' + esc(T('verbunden')) + ' · ' + o.scenes.length + ' ' + esc(T('Szenen')) : '\uE105 ' + esc(T('nicht verbunden')) + (o.error ? ' – <span class="bad">' + esc(T(o.error)) + '</span>' : '')) + '</p>';
            h += o.scenes.length ? '<div class="chips ss-scenes" role="group" aria-label="' + esc(T('OBS-Szenen')) + '">' + o.scenes.map(s => '<button type="button" class="chip' + (s === o.last ? ' on' : '') + '" aria-pressed="' + (s === o.last) + '" data-ssscene="' + esc(s) + '">' + esc(s) + '</button>').join('') + '</div>'
                : '<p class="small muted">' + esc(T('Keine Szenen gefunden – OBS verbinden.')) + '</p>';
            h += '<div class="nx-row"><button type="button" class="btn btn-sm" data-ss="connect">↻ ' + esc(T('Verbinden')) + '</button></div>';
        }
        h += '<label class="small ss-lbl">' + esc(T('Sichere Szene bei Panik')) + '<select data-ss="safe"><option value="">' + esc(T('– keine –')) + '</option>' + o.scenes.map(s => '<option' + (s === o.safe ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + (o.safe && !o.scenes.includes(o.safe) ? '<option selected>' + esc(o.safe) + '</option>' : '') + '</select></label>';
        h += '<p class="small muted">' + esc(T('Bei Panik wechselt OBS sofort auf diese Szene und alle Overlays werden leer.')) + '</p>';
        return h;
    }
    const sum = p => [p.obs_scene ? '\uE047 ' + p.obs_scene : '', p.chatbox ? '\uE03F ' + (p.chatbox.length > 28 ? p.chatbox.slice(0, 28) + '…' : p.chatbox) : '', p.timers !== 'keep' ? '\uE02A ' + (p.timers === 'on' ? T('an') : T('aus')) : '',
        Object.keys(p.overlays || {}).length ? '\uE047 ' + Object.keys(p.overlays).map(i => ovName(i) + (p.overlays[i] ? ' \uE00C' : ' ✕')).join(', ') : ''].filter(Boolean).join(' · ') || T('nichts gesetzt');
    function presets() {
        let h = d.presets.length ? '<div class="ss-presets">' + d.presets.map(p => '<div class="ss-pr' + (p.id === d.cur ? ' on' : '') + '"><div class="ss-prn"><b>' + esc(p.name) + '</b>' + (p.id === d.cur ? ' <span class="small muted">· ' + esc(T('aktiv')) + '</span>' : '') + '<div class="small muted">' + esc(sum(p)) + '</div></div>'
            + '<span class="ss-prb"><button type="button" class="btn btn-sm" data-ssrun="' + esc(p.id) + '"' + (d.panic ? ' disabled' : '') + '>▶ ' + esc(T('Ausführen')) + '</button><button type="button" class="btn btn-sm" data-ssedit="' + esc(p.id) + '" aria-label="' + esc(T('Bearbeiten')) + '">✎</button>'
            + '<button type="button" class="btn btn-sm" data-ssdel="' + esc(p.id) + '" aria-label="' + esc(T('Löschen')) + '">✕</button></span></div>').join('') + '</div>'
            : '<p class="small muted">' + esc(T('Noch keine Nexus-Szenen. Lege unten eine an: ein Klick setzt dann OBS-Szene, Chatbox, Timer und Overlays zusammen.')) + '</p>';
        const e = editing || { id: '', name: '', obs_scene: '', chatbox: '', timers: 'keep', overlays: {} };
        const sel = (n, v, opts) => '<select name="' + n + '">' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(T(o[1])) + '</option>').join('') + '</select>';
        h += '<form id="ssForm" class="ss-form"><h4>' + esc(e.id ? T('Nexus-Szene bearbeiten') : T('Neue Nexus-Szene')) + '</h4><input type="hidden" name="id" value="' + esc(e.id) + '">'
            + '<div class="ss-fg"><label class="small">' + esc(T('Name')) + '<input type="text" name="name" maxlength="40" required value="' + esc(e.name) + '" placeholder="' + esc(T('z. B. Nur Quatschen')) + '"></label>'
            + '<label class="small">' + esc(T('OBS-Szene')) + '<select name="obs_scene"><option value="">' + esc(T('– unverändert –')) + '</option>' + d.obs.scenes.map(s => '<option' + (s === e.obs_scene ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + (e.obs_scene && !d.obs.scenes.includes(e.obs_scene) ? '<option selected>' + esc(e.obs_scene) + '</option>' : '') + '</select></label>'
            + '<label class="small ss-wide">' + esc(T('VRChat-Chatbox (leer = nichts senden)')) + '<input type="text" name="chatbox" maxlength="140" value="' + esc(e.chatbox) + '" placeholder="' + esc(T('z. B. 🎬 Stream läuft – {welt}')) + '"></label>'
            + '<label class="small">' + esc(T('Timer-Nachrichten des Stream-Bots')) + sel('timers', e.timers, [['keep', '– unverändert –'], ['on', 'alle an'], ['off', 'alle aus']]) + '</label>'
            + d.overlays.map(o => '<label class="small">' + esc(T(o.name)) + sel('ov_' + o.id, e.overlays && e.overlays[o.id] !== undefined ? String(e.overlays[o.id]) : '', [['', '– unverändert –'], ['true', 'sichtbar'], ['false', 'ausgeblendet']]) + '</label>').join('') + '</div>'
            + '<div class="nx-row"><button class="btn btn-sm btn-gold">' + esc(T('Speichern')) + '</button>' + (e.id ? '<button type="button" class="btn btn-sm" data-ss="cancel">' + esc(T('Abbrechen')) + '</button>' : '') + '</div>'
            + '<p class="small muted">' + esc(T('Auch per Stream-Deck-Taste „Nexus-Szene“ und Tastenkürzel „Nächste Nexus-Szene“ (Einstellungen → Tastenkürzel). Bei Panik passiert nichts.')) + '</p></form>';
        return h;
    }
    function overlays() {
        return '<div class="ss-ovs">' + d.overlays.map(o => '<div class="ss-ov"><div class="ss-ovh"><label class="check"><input type="checkbox" data-ssov="' + esc(o.id) + '"' + (o.on ? ' checked' : '') + '> <b>' + esc(T(o.name)) + '</b></label>'
            + (o.hidden ? ' <span class="small ' + (d.panic ? 'bad' : 'muted') + '">' + esc(d.panic ? T('leer (Panik)') : T('ausgeblendet')) + '</span>' : ' <span class="small muted">' + esc(T('sichtbar')) + '</span>') + '</div>'
            + '<div class="small muted">' + esc(T(o.hint)) + '</div>'
            + '<div class="nx-row"><input type="text" readonly value="' + esc(o.url) + '" aria-label="' + esc(T('Adresse')) + ' ' + esc(T(o.name)) + '"><button type="button" class="btn btn-sm" data-sscopy="' + esc(o.id) + '">⧉ ' + esc(T('Kopieren')) + '</button></div></div>').join('') + '</div>'
            + (d.int_obs ? '' : '<p class="small bad">\uE01E ' + esc(T('Erst in den Einstellungen die „Browser-Quelle für OBS/Streamlabs“ einschalten, sonst bleiben die Adressen gesperrt.')) + '</p>')
            + '<p class="small muted">' + esc(T('In OBS als „Browser“-Quelle einfügen. Ausblenden wirkt sofort in OBS, ohne die Quelle anzufassen.')) + '</p>';
    }
    function preview() {
        const o = d.overlays.find(x => x.id === prev) || d.overlays[0];
        return '<div class="chips" role="group" aria-label="' + esc(T('Overlay für die Vorschau')) + '">' + d.overlays.map(x => '<button type="button" class="chip' + (x.id === o.id ? ' on' : '') + '" aria-pressed="' + (x.id === o.id) + '" data-ssprev="' + esc(x.id) + '">' + esc(T(x.name)) + '</button>').join('') + '</div>'
            + '<div class="ss-frame ss-' + esc(o.id) + '"><iframe title="' + esc(T('Vorschau')) + ' ' + esc(T(o.name)) + '" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" src="' + esc(o.url) + '"></iframe></div>'
            + '<p class="small muted">' + esc(T('So sieht OBS die Quelle (Karomuster = transparent). Die Vorschau läuft in einem abgeschotteten Rahmen.')) + '</p>';
    }
    function alerts() {
        return '<div class="chips ss-alerts" role="group" aria-label="' + esc(T('Test-Alerts')) + '">' + d.alerts.map(a => '<button type="button" class="chip" data-ssalert="' + esc(a.kind) + '" title="' + esc(a.on ? T('Aktion eingeschaltet') : T('Aktion aus (nur Anzeige)')) + '">' + a.icon + ' ' + esc(T(a.name)) + '</button>').join('') + '</div>'
            + '<p class="small muted">' + esc(T('Löst das Ereignis aus, als käme es von Twitch/YouTube: Anzeige im Overlay, Chat-Antwort und VRChat-Aktion wie im Stream-Bot eingestellt.')) + '</p>';
    }
    function history() {
        return d.history.length ? '<div class="ss-hist">' + d.history.map(h => '<div class="ss-hr"><span class="muted small">' + esc(hm(h.t)) + '</span> ' + (h.platform === 'youtube' ? '\uE103' : '\uE106') + ' <b>' + esc(h.user) + '</b> ' + esc(h.text) + '</div>').join('') + '</div>'
            : '<p class="small muted">' + esc(T('Noch keine Alerts.')) + '</p>';
    }
    function render() {
        if (!d) return;
        box.innerHTML = '<div id="ssHero">' + hero() + '</div><div class="rc-grid">'
            + card('sz-m', '\uE047 ' + esc(T('OBS-Szenen')), '<div id="ssScenes">' + scenes() + '</div>', 'ss-szenen')
            + card('sz-m', '\uE02E ' + esc(T('Alerts testen')), alerts() + '<h4>' + esc(T('Verlauf')) + '</h4><div id="ssHist">' + history() + '</div>', 'ss-alerts')
            + card('sz-xl', '\uE034 ' + esc(T('Nexus-Szenen')), presets(), 'ss-nexus')
            + card('sz-m', '\uE047 ' + esc(T('Overlays')), overlays(), 'ss-overlays')
            + card('sz-l', '\uE032 ' + esc(T('Vorschau')), preview(), 'ss-preview') + '</div>';
    }
    function live() {   // alle paar Sekunden nur die lebenden Teile auffrischen (keine Formulare, keine Vorschau)
        api('studio_get').then(r => {
            d = r;
            const set = (id, h) => { const e = box.querySelector(id); if (e && !e.contains(document.activeElement)) e.innerHTML = h; };
            set('#ssHero', hero()); set('#ssScenes', scenes()); set('#ssHist', history());
        }).catch(() => {});
    }
    function load() {
        api('studio_get').then(r => { d = r; render(); }).catch(e => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message || e) + '</div>'; });
        clearInterval(timer); timer = setInterval(() => { const p = document.querySelector('[data-pane=studio]'); if (!p || p.hidden) { clearInterval(timer); timer = null; return; } if (!box.querySelector('form :focus')) live(); }, 4000);
    }
    const act = (a, data, ok) => api(a, data).then(r => { if (r.presets) d = r; if (r.msg) UI.toast(T(r.msg)); if (ok) ok(r); render(); }).catch(e => { fail(e); load(); });
    box.addEventListener('click', async e => {
        const c = e.target.closest('button'); if (!c) return;
        const D = c.dataset;
        if (D.ssscene) act('studio_scene', { scene: D.ssscene });
        else if (D.ssrun) act('studio_preset_apply', { id: D.ssrun });
        else if (D.ssedit) { editing = d.presets.find(p => p.id === D.ssedit) || null; render(); const f = box.querySelector('#ssForm'); if (f) f.scrollIntoView({ block: 'nearest' }); }
        else if (D.ssdel) { if ((await UI.confirmAsk(T('Nexus-Szene löschen?')))) act('studio_preset_delete', { id: D.ssdel }, () => { if (editing && editing.id === D.ssdel) editing = null; }); }
        else if (D.ssalert) act('studio_alert_test', { kind: D.ssalert });
        else if (D.ssprev) { prev = D.ssprev; UI.store.set('ssPrev', prev); render(); }
        else if (D.sscopy) { const o = d.overlays.find(x => x.id === D.sscopy); if (o && navigator.clipboard) navigator.clipboard.writeText(o.url).then(() => UI.toast(T('Kopiert.'))).catch(() => UI.toast('\uE01E ' + T('Kopieren nicht möglich'), true)); }
        else if (D.ss === 'cancel') { editing = null; render(); }
        else if (D.ss === 'setup') UI.tab('client', 'obs');
        else if (D.ss === 'connect') act('obs_connect', {}, r => { d.obs.connected = !!r.connected; d.obs.error = r.error || ''; d.obs.scenes = r.scenes || []; load(); });
    });
    box.addEventListener('change', e => {
        const el = e.target;
        if (el.dataset.ssov) return act('studio_overlay', { id: el.dataset.ssov, on: el.checked ? '1' : '0' });
        if (el.dataset.ss === 'safe') return api('obs_cfg', { panic_scene: el.value }).then(() => { UI.toast(T('Gespeichert.')); load(); }).catch(fail);
    });
    box.addEventListener('submit', e => {
        if (e.target.id !== 'ssForm') return;
        e.preventDefault();
        const f = e.target.elements, ov = {};
        for (const o of d.overlays) { const v = f['ov_' + o.id].value; if (v) ov[o.id] = v === 'true'; }
        act('studio_preset_save', { id: f.id.value, name: f.name.value, obs_scene: f.obs_scene.value, chatbox: f.chatbox.value, timers: f.timers.value, overlays: JSON.stringify(ov) }, () => { editing = null; });
    });
    window.NexusStudio = { open: load };
    const pane = document.querySelector('[data-pane=studio]');
    if (pane && !pane.hidden) load();
})();
