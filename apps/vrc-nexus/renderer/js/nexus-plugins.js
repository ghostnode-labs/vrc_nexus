/* VRC Nexus – 🧩 Plugins (3.6, nur PC): Lader für .nxp-Pakete. Prüfen → Rechte bestätigen → installieren, an/aus, neu starten,
 * Protokoll, entfernen. Die Oberfläche eines Plugins besteht nur aus Bausteinen, die hier gezeichnet werden (alles escaped).
 * 9.4 Plugins 2.0: Rechte vor der Installation einzeln wählbar, Einstellungs-Seite aus dem Schema (hier gezeichnet, im Backend
 * geprüft) und eigenes Panel in einem abgeschotteten Rahmen (sandbox="allow-scripts", eigene CSP) – das Panel spricht nur per
 * postMessage mit SEINEM Plugin; dieser Code reicht nur geprüfte Nachrichten weiter. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = (a, d) => UI.api(a, d), toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let box = null, main = null, phost = null, d = null, check = null, logs = {}, timer = null, busy = false, mk = null, mkQ = '', gn = null, mkTag = '', mkCat = '', mkSort = 'name', bak = null;   // 9.9: Kategorie, Sortierung, Sicherung
    const sets = {};          // 9.4: Einstellungs-Seite je Plugin { schema, values, errors, draft }
    let frame = null, frameKey = '', framePoll = null, frameIn = { sec: 0, n: 0 };   // 9.4: Panel-Rahmen (bleibt über render() hinweg bestehen)
    // 8.0.6: Tabs – ⚙ Einstellungen | 🛒 Marktplatz | je Plugin ein eigener Tab
    let ptab = (() => { try { return localStorage.getItem('nx_pltab') || 'settings'; } catch (e) { return 'settings'; } })();
    const setTab = t => { ptab = t; try { localStorage.setItem('nx_pltab', t); } catch (e) { /* egal */ } if (t === 'market' && !mk) loadMarket(false); render(); };
    const ST = { running: ['\uE100', 'läuft'], starting: ['\uE101', 'startet …'], error: ['\uE103', 'Fehler'], stopped: ['\uE105', 'aus'] };

    function widget(p, w) {
        const id = esc(w.id || ''), v = w.value === undefined ? '' : w.value;
        switch (w.type) {
            case 'heading': return '<h4 class="pl-h">' + esc(w.text || '') + '</h4>';
            case 'text': return '<p class="pl-t">' + esc(w.text || '').replace(/\n/g, '<br>') + '</p>';
            case 'divider': return '<hr class="pl-hr">';
            case 'stat': return '<div class="pl-stat"><span>' + esc(w.label || '') + '</span><b>' + esc(String(v)) + '</b></div>';
            case 'list': return '<ul class="pl-list">' + (w.items || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
            case 'button': return '<button type="button" class="btn btn-sm' + (w.style === 'gold' ? ' btn-gold' : w.style === 'danger' ? ' btn-danger' : '') + '" data-plbtn="' + id + '">' + esc(w.label || w.id || '') + '</button>';
            case 'toggle': return '<label class="check pl-tg"><input type="checkbox" data-plval="' + id + '" data-pltg="' + id + '"' + (v === true ? ' checked' : '') + '> ' + esc(w.label || '') + '</label>';
            case 'input': return '<label class="pl-in"><span>' + esc(w.label || '') + '</span>' + (w.multiline
                ? '<textarea rows="3" data-plval="' + id + '" placeholder="' + esc(w.placeholder || '') + '">' + esc(String(v)) + '</textarea>'
                : w.secret ? '<input type="password" autocomplete="new-password" data-plval="' + id + '" value="" placeholder="' + esc(w.placeholder || '') + '">'
                : '<input type="text" data-plval="' + id + '" value="' + esc(String(v)) + '" placeholder="' + esc(w.placeholder || '') + '">') + '</label>';
            case 'select': return '<label class="pl-in"><span>' + esc(w.label || '') + '</span><select data-plval="' + id + '" data-plsel="' + id + '">' + (w.options || []).map(o => '<option value="' + esc(o[0]) + '"' + (String(v) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>';
            default: return '';
        }
    }
    /** 9.4: Abzeichen „Plugins 2.0“, Einstellungs-Seite, eigenes Panel */
    function badges(x) {
        const n = typeof x.settings === 'number' ? x.settings : (x.settings || []).length;
        return (x.v2 || x.format === 2 ? '<span class="vx-pill pl-v2" title="' + esc(T('Neues Plugin-Format mit Einstellungs-Seite, eigenem Panel und einzeln wählbaren Rechten')) + '">✦ ' + esc(T('Plugins 2.0')) + '</span>' : '')
            + (n ? '<span class="vx-pill">\uE03B ' + esc(T('Einstellungs-Seite')) + '</span>' : '')
            + (x.panel ? '<span class="vx-pill">\uE05A ' + esc(T('Eigenes Panel')) + '</span>' : '');
    }
    function card(p, page) {
        const st = ST[p.status] || ST.stopped;
        const sz = page ? ((p.settings || []).length ? ' sz-m' : ' sz-xl') : '';
        return '<section class="panel pl-card' + sz + (p.enabled ? '' : ' off') + '" data-plid="' + esc(p.id) + '" data-card="p-' + esc(p.id) + '">'
            + '<div class="pl-top"><span class="pl-ic">' + esc(p.icon || '\uE05E') + '</span><div class="pl-meta"><b>' + esc(p.name) + '</b> <small class="muted">' + esc(p.version) + (p.author ? ' · ' + esc(p.author) : '') + '</small>'
            + (badges(p) ? '<div class="pl-perms">' + badges(p) + '</div>' : '')
            + (p.dev ? '<div class="small"><span class="pl-devbadge">\uE06B ' + esc(T('Entwickler-Test')) + '</span> <code>' + esc(p.dev) + '</code>' + (d.dev ? '' : ' <span class="bad">' + esc(T('Test-Modus ist aus – Plugin läuft nicht.')) + '</span>') + '</div>' : '')
            + '<div class="small">' + st[0] + ' ' + esc(T(st[1])) + (p.error ? ' – <span class="bad">' + esc(p.error) + '</span>' : '') + '</div>'
            + (p.description ? '<div class="small muted">' + esc(p.description) + '</div>' : '')
            + (p.adult && p.adult.granted && !p.adult.open ? '<div class="small muted">18+ ' + esc(T('Recht erteilt, aber gerade gesperrt:')) + ' ' + esc(T(p.adult.reason || '')) + '</div>' : '')
            + (p.adult && p.adult.held ? '<div class="small warn">\uE036 ' + esc(T('Nach „Stopp“ angehalten – Recht 18+ aus- und wieder einschalten, um es neu zu erlauben.')) + '</div>' : '')
            + '<div class="pl-perms">' + ((p.rights || []).length ? p.rights.map(x => '<label class="vx-pill pl-right' + (x.on ? '' : ' off') + '" title="' + esc(T(x.label)) + (x.n ? ' · ' + x.n + '× ' + esc(T('genutzt')) + (x.last ? ', ' + esc(UI.ago(x.last / 1000)) : '') : '') + '"><input type="checkbox" data-plperm="' + esc(x.id) + '"' + (x.on ? ' checked' : '') + '> ' + x.icon + ' ' + esc(T(x.label)) + (x.n ? ' <small>' + x.n + '×</small>' : '') + '</label>').join('') : '<span class="small muted">' + esc(T('keine besonderen Rechte')) + '</span>') + '</div></div>'
            + '<div class="pl-ctl"><label class="switch" title="' + esc(T('an/aus')) + '"><input type="checkbox" data-pltoggle="1"' + (p.enabled ? ' checked' : '') + '><i></i></label>'
            + '<button type="button" class="btn btn-sm" data-plact="restart" title="' + esc(T('Neu starten')) + '">⟳</button>'
            + '' + (p.dev && d.dev ? '<button type="button" class="btn btn-sm" data-pldevreload="' + esc(p.id) + '" title="' + esc(T('Ordner erneut einlesen und prüfen')) + '">\uE00D</button>' : '') + '<button type="button" class="btn btn-sm" data-plact="log">\uE044 ' + esc(T('Protokoll')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-plbakexp="' + esc(p.id) + '" title="' + esc(T('Einstellungen und Daten dieses Plugins in eine Datei sichern')) + '">\uE000</button>'
            + '<button title="Entfernen" aria-label="Entfernen" type="button" class="btn btn-sm btn-danger" data-plact="remove">\uE001</button></div></div>'
            + (page ? (p.enabled ? (p.ui && p.ui.length ? '<div class="pl-ui">' + p.ui.map(w => widget(p, w)).join('') + '</div>' : p.panel || (p.settings || []).length ? '' : '<p class="small muted">' + esc(T('Dieses Plugin hat keine eigene Oberfläche.')) + '</p>')
                : '<p class="small muted">' + esc(T('Plugin ist aus – oben einschalten, dann erscheint hier seine Oberfläche.')) + '</p>')
                : (p.ui && p.ui.length ? '<div class="nc-row"><button type="button" class="btn btn-sm" data-pltab="' + esc(p.id) + '">→ ' + esc(T('Zum Plugin')) + '</button></div>' : ''))
            + (logs[p.id] ? '<pre class="pl-log">' + (logs[p.id].length ? logs[p.id].map(l => '<span class="' + (l.level === 'error' ? 'bad' : l.level === 'warn' ? 'warn' : '') + '">' + esc(new Date(l.at).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE') + '  ' + l.text) + '</span>').join('\n') : esc(T('Noch keine Einträge.'))) + '</pre>' : '')
            + '</section>';
    }
    function render() {
        if (!box || !d) return;
        if (box.contains(document.activeElement) && document.activeElement.matches('input[type=text], input[type=password], input[type=number], textarea, select')) return;   // nicht beim Tippen neu zeichnen
        captureDraft();
        if (ptab !== 'settings' && ptab !== 'market' && !d.items.some(p => p.id === ptab)) ptab = 'settings';   // Plugin entfernt
        const tabs = '<div class="set-tabs pl-tabs" role="tablist">'
            + [['settings', '\uE03B ' + T('Einstellungen')], ['market', '\uE060 ' + T('Marktplatz') + (mk && mk.updates ? ' (' + mk.updates + ')' : '')]]
                .concat(d.items.map(p => [p.id, (ST[p.status] || ST.stopped)[0] + ' ' + (p.icon || '\uE05E') + ' ' + p.name]))
                .map(([k, l]) => '<button type="button" role="tab" aria-selected="' + (ptab === k) + '" data-pltab="' + esc(k) + '" class="' + (ptab === k ? 'on' : '') + '">' + esc(l) + '</button>').join('') + '</div>';
        main.innerHTML = '<div class="panel pl-head sz-xl" data-card="kopf"><h2>\uE05E ' + esc(T('Plugins')) + '</h2>' + tabs + (ptab === 'settings' ? (''
            + '<p class="small muted">' + esc(T('Erweiterungen für VRC Nexus im Format .nxp. Jedes Plugin läuft abgeschottet in einem eigenen Prozess und darf nur das, was du bei der Installation erlaubst. Installiere trotzdem nur Plugins aus Quellen, denen du vertraust.')) + '</p>'
            + '<div class="nc-row"><label class="btn btn-gold">\uE05F ' + esc(T('Plugin installieren (.nxp)')) + '<input type="file" accept=".nxp" data-plfile="1" hidden></label>'
            + (d.example ? '<button type="button" class="btn" data-plexample="1">\uE002 ' + esc(T('Beispiel: Text-Plugin')) + '</button>' : '')
            + '<button type="button" class="btn" data-plopen="1" title="' + esc(d.dir || '') + '">\uE043 ' + esc(T('Plugin-Ordner öffnen')) + '</button>'
            + '<label class="check small" title="' + esc(T('Stoppt alle Plugins sofort – bleibt auch nach einem Neustart so, bis du es wieder ausschaltest.')) + '"><input type="checkbox" data-plpause="1"' + (d.paused ? ' checked' : '') + '> \uE035 ' + esc(T('Alle Plugins pausieren')) + '</label>'
            + (d.dir ? '<p class="small muted">\uE043 <code>' + esc(d.dir) + '</code></p>' : '') + gnBox() + bakBox() + devBox()) : '') + '</div>'
            + (check ? '<div class="panel pl-check sz-xl" data-card="pruefung"><h3>' + esc(check.manifest.icon) + ' ' + esc(check.manifest.name) + ' <small class="muted">' + esc(check.manifest.version) + '</small></h3>'
                + '<p class="small">' + (check.manifest.author ? esc(T('von')) + ' <b>' + esc(check.manifest.author) + '</b> · ' : '') + check.files + ' ' + esc(T('Dateien')) + ' · ' + Math.ceil(check.size / 1024) + ' KB'
                + (check.update ? ' · ' + esc(T('ersetzt Version')) + ' ' + esc(check.update) : '') + '</p>'
                + (check.manifest.description ? '<p>' + esc(check.manifest.description) + '</p>' : '')
                + (badges(check) ? '<div class="pl-perms">' + badges(check) + '</div>' : '')
                + '<p><b>' + esc(T('Das Plugin möchte:')) + '</b></p><ul class="pl-plist">' + (check.perms.length ? check.perms.map(x => '<li><label class="check"><input type="checkbox" data-plchk="' + esc(x.id) + '"' + (x.suggest === false ? '' : ' checked') + '> ' + x.icon + ' ' + esc(T(x.label)) + '</label>'
                    + (x.gate ? ' <small class="muted">(' + esc(T('gerade gesperrt:')) + ' ' + esc(T(x.gate)) + ')</small>' : '') + '</li>').join('') : '<li class="muted">' + esc(T('keine besonderen Rechte (nur eigene Oberfläche und eigener Speicher)')) + '</li>') + '</ul>'
                + (check.perms.length ? '<p class="small muted">' + esc(T('Nimm Haken weg, um einzelne Rechte nicht zu erlauben. Du kannst sie später jederzeit an der Plugin-Karte ändern.')) + '</p>' : '')
                + (check.foreign && check.foreign.length ? '<p class="small muted">' + esc(T('Nur in D2 Nexus (hier nicht erteilt):')) + ' ' + esc(check.foreign.map(f => f.id).join(', ')) + '</p>' : '')
                + '<div class="nc-row"><button type="button" class="btn btn-gold" data-plinstall="1">\uE00C ' + esc(T('Erlauben & installieren')) + '</button><button type="button" class="btn" data-plcancel="1">' + esc(T('Abbrechen')) + '</button></div></div>' : '')
            + (ptab === 'market' ? market()
                : ptab === 'settings' ? (d.items.length ? d.items.map(p => card(p, false)).join('') : '<div class="vx-empty">' + esc(T('Noch keine Plugins installiert.')) + '</div>')
                    + '<p class="small muted">\uE051 ' + esc(T('Eigene Plugins schreiben: siehe docs/PLUGINS.md im Repository.')) + '</p>'
                : (() => { const p = d.items.find(x => x.id === ptab); return '<div class="nc-grid pl-page">' + card(p, true) + setCard(p) + '</div>'; })());
        renderPanel();
    }
    // ---------------- 9.4: Einstellungs-Seite (Schema → Formular; geprüft wird im Backend) ----------------
    const setsBusy = new Set();
    function loadSets(id) {
        if (setsBusy.has(id)) return;
        setsBusy.add(id);
        api('plug_settings', { id }).then(r => { sets[id] = { schema: r.schema || [], values: r.values || {}, errors: {}, draft: null, ver: r.version || '' }; render(); }).catch(x => toast(x.message, true)).finally(() => setsBusy.delete(id));
    }
    function field(id, f, v, err) {
        const fid = 'plset-' + id + '-' + f.id, help = f.help ? '<small class="muted pl-sethelp" id="' + esc(fid) + '-h">' + esc(f.help) + '</small>' : '';
        const aria = (f.help ? ' aria-describedby="' + esc(fid) + '-h"' : '') + (err ? ' aria-invalid="true"' : '');
        const lab = '<label for="' + esc(fid) + '">' + esc(f.label) + '</label>';
        let ctl = '';
        switch (f.type) {
            case 'toggle': return '<div class="pl-setf pl-setf-tg' + (err ? ' bad' : '') + '"><label class="check"><input type="checkbox" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '"' + (v === true ? ' checked' : '') + aria + '> ' + esc(f.label) + '</label>' + help + (err ? '<small class="bad" role="alert">' + esc(err) + '</small>' : '') + '</div>';
            case 'number': ctl = '<input type="number" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '" value="' + esc(String(v)) + '"' + (f.min !== undefined ? ' min="' + f.min + '"' : '') + (f.max !== undefined ? ' max="' + f.max + '"' : '') + (f.step !== undefined ? ' step="' + f.step + '"' : ' step="any"') + aria + '>'; break;
            case 'text': ctl = f.multiline ? '<textarea rows="3" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '" maxlength="' + f.maxLength + '" placeholder="' + esc(f.placeholder || '') + '"' + aria + '>' + esc(String(v)) + '</textarea>'
                : '<input type="text" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '" value="' + esc(String(v)) + '" maxlength="' + f.maxLength + '" placeholder="' + esc(f.placeholder || '') + '"' + aria + '>'; break;
            case 'select': ctl = '<select id="' + esc(fid) + '" data-plset="' + esc(f.id) + '"' + aria + '>' + (f.options || []).map(o => '<option value="' + esc(o[0]) + '"' + (String(v) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>'; break;
            case 'color': ctl = '<span class="pl-setcol"><input type="color" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '" value="' + esc(String(v)) + '"' + aria + '><code>' + esc(String(v)) + '</code></span>'; break;
            case 'list': ctl = '<textarea rows="4" id="' + esc(fid) + '" data-plset="' + esc(f.id) + '" data-pllist="1"' + aria + '>' + esc((Array.isArray(v) ? v : []).join('\n')) + '</textarea><small class="muted">' + esc(T('Ein Eintrag pro Zeile')) + ' · ' + esc(T('höchstens')) + ' ' + f.maxItems + '</small>'; break;
            default: return '';
        }
        return '<div class="pl-setf' + (err ? ' bad' : '') + '">' + lab + ctl + help + (err ? '<small class="bad" role="alert">' + esc(err) + '</small>' : '') + '</div>';
    }
    function setCard(p) {
        if (!p || !(p.settings || []).length) return '';
        const st = sets[p.id] && JSON.stringify(sets[p.id].schema) === JSON.stringify(p.settings) ? sets[p.id] : null;   // nach einem Update neu laden
        if (!st) { loadSets(p.id); return '<section class="panel pl-set sz-m" data-card="einstellungen"><h3>\uE03B ' + esc(T('Einstellungen')) + '</h3><div class="vx-loading">…</div></section>'; }
        const vals = Object.assign({}, st.values, st.draft || {});
        return '<section class="panel pl-set sz-m" data-card="einstellungen" data-plsetid="' + esc(p.id) + '"><h3>\uE03B ' + esc(T('Einstellungen')) + '</h3>'
            + '<p class="small muted">' + esc(T('Diese Seite beschreibt das Plugin, gezeichnet und geprüft wird sie von VRC Nexus. Werte gelten nur für dieses Plugin.')) + '</p>'
            + '<form class="pl-setform" data-plsetform="' + esc(p.id) + '" data-no-i18n novalidate>' + st.schema.map(f => field(p.id, f, vals[f.id], st.errors[f.id])).join('') + '</form>'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-plsetsave="' + esc(p.id) + '">\uE00C ' + esc(T('Speichern')) + '</button><button type="button" class="btn" data-plsetreset="' + esc(p.id) + '">↺ ' + esc(T('Standardwerte')) + '</button></div></section>';
    }
    function formValues(form) {
        const v = {};
        form.querySelectorAll('[data-plset]').forEach(el => { v[el.dataset.plset] = el.type === 'checkbox' ? el.checked : el.dataset.pllist ? el.value.split('\n') : el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value; });
        return v;
    }
    /** ungespeicherte Eingaben über ein Neuzeichnen retten */
    function captureDraft() { if (!main) return; main.querySelectorAll('[data-plsetform]').forEach(f => { const st = sets[f.dataset.plsetform]; if (st) st.draft = formValues(f); }); }
    // ---------------- 9.4: Panel (abgeschotteter Rahmen) ----------------
    function renderPanel() {
        const p = ptab !== 'settings' && ptab !== 'market' ? d.items.find(x => x.id === ptab) : null;
        const show = !!(p && p.panel && p.enabled), key = show ? p.id + '|' + p.version : '';
        if (key === frameKey) return;
        frameKey = key; stopFramePoll(); frame = null;
        if (!show) { phost.innerHTML = ''; phost.hidden = true; return; }
        phost.hidden = false;
        phost.innerHTML = '<section class="panel pl-pane sz-xl" data-card="panel"><h3>\uE05A ' + (p.panel.title ? '<span data-no-i18n>' + esc(p.panel.title) + '</span>' : esc(T('Panel'))) + '</h3>'
            + '<p class="small muted">' + esc(T('Eigene Oberfläche des Plugins – läuft abgeschottet: kein Zugriff auf die App, dein Konto oder das Internet. Es spricht nur mit seinem eigenen Plugin.')) + '</p></section>';
        const f = document.createElement('iframe');
        f.className = 'pl-frame';
        f.setAttribute('sandbox', 'allow-scripts');      // ohne allow-same-origin: undurchsichtige Herkunft, kein Zugriff auf die App-Seite
        f.setAttribute('referrerpolicy', 'no-referrer');
        f.setAttribute('allow', '');
        f.title = (p.panel.title || p.name) + ' – ' + T('Plugin-Panel');
        f.style.height = Math.max(120, Math.min(1200, p.panel.height || 360)) + 'px';
        f.dataset.plframe = p.id;
        f.src = 'plugin-panel/' + encodeURIComponent(p.id);
        f.addEventListener('load', () => hello(f, p));
        phost.querySelector('.pl-pane').appendChild(f);
        frame = f;
        framePoll = setInterval(() => {
            if (!frame || !frame.isConnected) return stopFramePoll();
            if (document.hidden || !frame.offsetParent) return;
            api('plug_panel_out', { id: frame.dataset.plframe }).then(r => { (r.items || []).forEach(x => post({ nexus: 'panel', type: 'message', data: x })); }).catch(() => {});
        }, 700);
    }
    function stopFramePoll() { clearInterval(framePoll); framePoll = null; }
    function post(msg) { try { if (frame && frame.contentWindow) frame.contentWindow.postMessage(msg, '*'); } catch (e) { /* Rahmen weg */ } }   // '*': der Rahmen hat absichtlich keine eigene Herkunft
    function hello(f, p) {
        if (f !== frame) return;
        const cs = getComputedStyle(document.body), v = n => cs.getPropertyValue(n).trim();
        const mq = q => !!(window.matchMedia && window.matchMedia(q).matches);
        post({ nexus: 'panel', type: 'hello', plugin: { id: p.id, name: p.name, version: p.version }, lang: document.documentElement.lang || 'de',
            theme: { bg: v('--panel-bg') || cs.backgroundColor, fg: v('--text-strong') || cs.color, text: v('--text-main') || cs.color, muted: v('--text-muted'), accent: v('--accent-cyan'), accent2: v('--accent-gold'), danger: v('--accent-red'), border: v('--border-color'), font: cs.fontFamily },
            reducedMotion: mq('(prefers-reduced-motion: reduce)'), contrast: mq('(prefers-contrast: more)') });
    }
    /** Nachrichten aus dem Panel: nur vom eigenen Rahmen, nur bekannte Formen, gedrosselt; weiter nur an SEIN Plugin */
    function onFrameMessage(e) {
        if (!frame || e.source !== frame.contentWindow || e.origin !== 'null') return;
        const m = e.data;
        if (!m || typeof m !== 'object' || m.nexus !== 'panel') return;
        const sec = Math.floor(Date.now() / 1000);
        if (frameIn.sec !== sec) frameIn = { sec, n: 0 };
        if (++frameIn.n > 20) return;
        const id = frame.dataset.plframe;
        if (m.type === 'ready') { const p = d && d.items.find(x => x.id === id); if (p) hello(frame, p); return; }
        if (m.type === 'resize') { const h = Number(m.height); if (Number.isFinite(h)) frame.style.height = Math.max(120, Math.min(1200, Math.round(h))) + 'px'; return; }
        if (m.type === 'send') {
            let data; try { data = JSON.stringify(m.data === undefined ? null : m.data); } catch (x) { return; }
            if (!data || data.length > 32768) return;
            api('plug_panel_in', { id, data }).catch(x => toast(x.message, true));
        }
    }
    /** 4.4: Marktplatz – geprüfte Plugins von der GhostNode-Website */
    const PL = { chatbox: '\uE03F', osc: '\uE03B', notify: '\uE030', game: '\uE05C', net: '\uE03D', vrchat: '\uE02C', ghostnode: '◈', destiny: '\uE064', adult: '18+' };
    /** 8.1: GhostNode-Konto (gemeinsam mit D2 Nexus) + mitgelieferte Plugins */
    /** 9.9: Sicherung der Plugin-Daten (Datei .nxpbak) – Vorschau vor dem Einspielen, nie Rechte oder Zugangsdaten */
    function download(name, b64) {
        const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    function bakBox() {
        const kb = n => Math.max(1, Math.round(n / 1024)) + ' KB';
        return '<div class="panel pl-bak"><h3>\uE000 ' + esc(T('Plugin-Daten sichern')) + '</h3>'
            + '<p class="small muted">' + esc(T('Sichert Einstellungen und Daten der Plugins in eine Datei (.nxpbak). Nicht enthalten: Rechte und gespeicherte Zugangsdaten – die Datei ist nicht verschlüsselt. Beim Einspielen siehst du vorher, was überschrieben wird; der alte Stand bleibt als Kopie.')) + '</p>'
            + '<div class="nc-row"><button type="button" class="btn" data-plbakexp=""' + (d.items.length ? '' : ' disabled') + '>\uE000 ' + esc(T('Alle Plugins sichern')) + '</button>'
            + '<label class="btn">\uE041 ' + esc(T('Sicherung einspielen …')) + '<input type="file" accept=".nxpbak" data-plbakfile="1" hidden></label></div>'
            + (bak ? '<div class="pl-bakcheck"><p><b>' + esc(T('Vorschau')) + '</b>' + (bak.created ? ' <small class="muted">' + esc(bak.created.slice(0, 10)) + '</small>' : '') + '</p><ul class="pl-plist">'
                + bak.plugins.map(x => '<li><label class="check"><input type="checkbox" data-plbakchk="' + esc(x.id) + '"' + (x.ok ? ' checked' : ' disabled') + '> <b>' + esc(x.name) + '</b> <small class="muted">' + x.files + ' ' + esc(T('Dateien')) + ' · ' + kb(x.size)
                    + (x.version && x.now && x.version !== x.now ? ' · ' + esc(T('Sicherung von Version')) + ' ' + esc(x.version) + ', ' + esc(T('installiert')) + ' ' + esc(x.now) : '') + (x.settings ? ' · \uE03B' : '') + '</small>'
                    + (x.why ? ' <small class="bad">' + esc(T(x.why)) + '</small>' : '') + '</label></li>').join('') + '</ul>'
                + '<p class="small muted">' + esc(T('Die Daten der angehakten Plugins werden ersetzt (Zugangsdaten und Rechte bleiben unverändert).')) + '</p>'
                + '<div class="nc-row"><button type="button" class="btn btn-gold" data-plbakapply="1">\uE00C ' + esc(T('Einspielen')) + '</button><button type="button" class="btn" data-plbakcancel="1">' + esc(T('Abbrechen')) + '</button></div></div>' : '')
            + '</div>';
    }
    /** 9.9 Entwickler-Test-Modus: Plugin aus einem lokalen Ordner (nur mit Schalter, gleiche Sandbox und Rechte, nie automatisch) */
    function devBox() {
        const on = !!d.dev;
        return '<div class="panel pl-dev"><h3>\uE06B ' + esc(T('Entwickler-Test-Modus')) + (on ? ' <span class="pl-devbadge">' + esc(T('AN')) + '</span>' : '') + '</h3>'
            + '<p class="small muted">' + esc(T('Für Plugin-Autor:innen: lädt ein Plugin direkt aus einem Ordner auf diesem Rechner. Es läuft in derselben Sandbox und mit denselben Rechten wie jedes installierte Plugin – du bestätigst die Rechte jedes Mal, und es startet nie von selbst. Nur für eigene Plugins einschalten.')) + '</p>'
            + '<label class="check"><input type="checkbox" data-pldevsw="1"' + (on ? ' checked' : '') + '> ' + esc(T('Entwickler-Test-Modus einschalten')) + '</label>'
            + (on ? '<div class="nc-row"><label class="grow">' + esc(T('Ordner des Plugins (vollständiger Pfad)')) + ' <input type="text" data-pldevdir="1" placeholder="C:\\Plugins\\mein-plugin" spellcheck="false"></label>'
                + '<button type="button" class="btn" data-pldevload="1">\uE06B ' + esc(T('Prüfen & laden')) + '</button></div>'
                + '<div class="nc-row"><label>' + esc(T('Neues Plugin aus Vorlage')) + ' <select data-pldevtpl="1">' + Object.keys(d.templates || {}).map(k => '<option value="' + esc(k) + '">' + esc(T(d.templates[k])) + '</option>').join('') + '</select></label>'
                + '<button type="button" class="btn" data-pldevnew="1">＋ ' + esc(T('In den Ordner oben anlegen')) + '</button></div>'
                + '<p class="small muted">' + esc(T('Zum Weitergeben packen: node scripts/plugin-pack.js <Ordner> – siehe docs/PLUGIN-SDK.md.')) + '</p>' : '')
            + '</div>';
    }
    function gnBox() {
        const g = gn || {};
        const bundled = (d.bundled || []).filter(b => !d.items.some(p => p.id === b));
        return '<div class="panel pl-gn"><h3>◈ ' + esc(T('GhostNode-Konto')) + '</h3>'
            + (g.connected ? '<p>\uE00C ' + esc(T('Verbunden als')) + ' <b>' + esc(g.user ? g.user.name : '?') + '</b>' + (g.admin ? ' <span class="vx-pill">' + esc(T('Admin')) + '</span>' : '') + '</p>'
                + '<div class="nc-row"><button type="button" class="btn btn-sm" data-plgn="refresh">⟳ ' + esc(T('Rechte neu prüfen')) + '</button><button type="button" class="btn btn-sm btn-danger" data-plgn="logout">' + esc(T('Abmelden')) + '</button></div>'
                : '<p class="small muted">' + esc(T('Melde dich mit deinem Konto von ghostnode-labs.dev an – im Browser, mit dem normalen Login (inkl. Zwei-Faktor). Die Anmeldung bleibt verschlüsselt gespeichert, bis du dich abmeldest.')) + '</p>'
                + '<button type="button" class="btn btn-gold" data-plgn="login"' + (g.busy ? ' disabled' : '') + '>◈ ' + esc(T('Mit GhostNode anmelden')) + '</button>')
            + '<p class="small muted">' + esc(T('Plugins mit dem Recht „GhostNode-Konto“ (z. B. das Admin-Panel) nutzen diese Anmeldung – in VRC Nexus und D2 Nexus gleich.')) + '</p>'
            + (bundled.length ? '<div class="nc-row">' + bundled.map(b => '<button type="button" class="btn" data-plbundled="' + esc(b) + '">' + (b === 'ghostnode-admin' ? '\uE029 ' + esc(T('GhostNode Admin-Panel installieren')) : '\uE05F ' + esc(b)) + '</button>').join('') + '</div>' : '')
            + '</div>';
    }
    function loadGn() { return api('plug_gn_status').then(r => { gn = r; render(); }).catch(() => {}); }
    /** 9.9: Kategorien (Schlüssel wie auf der Webseite), Sterne und Bilder aus dem signierten Katalog (nur lesen) */
    const CATL = { tools: '\uE03C Werkzeuge', chatbox: '\uE03F Chatbox', osc: '\uE03B OSC & Avatar', social: '\uE03A Freunde, Clan & Gruppen', stream: '\uE047 Stream', inventory: '\uE05F Inventar & Loadouts', stats: '\uE054 Statistik', admin: '\uE029 Admin & Moderation', fun: '\uE071 Spaß', other: '\uE05E Sonstiges' };
    const SORTS = { name: 'Name A–Z', rating: 'Beste Bewertung', dl: 'Beliebt (Downloads)', new: 'Neueste zuerst' };
    function stars(i) {
        if (!i.votes) return '<span class="small muted">' + esc(T('noch keine Bewertung')) + '</span>';
        const full = Math.round(i.rating);
        return '<span class="pl-stars" role="img" aria-label="' + esc(i.rating + ' / 5') + '">' + '★'.repeat(full) + '<span class="muted">' + '★'.repeat(5 - full) + '</span></span> <small>' + String(i.rating).replace('.', ',') + ' (' + i.votes + ')</small>';
    }
    function market() {
        if (!mk) return '<div class="panel"><div class="vx-loading">…</div></div>';
        if (mk.error) return '<div class="panel vx-error">\uE01E ' + esc(mk.error) + ' <button type="button" class="btn btn-sm" data-plmkre="1">↻</button></div>';
        const q = mkQ.trim().toLowerCase(), list = mk.items.filter(i => (!q || (i.name + ' ' + i.description + ' ' + i.author + ' ' + (i.tags || []).join(' ') + ' ' + T(CATL[i.cat] || '')).toLowerCase().includes(q)) && (!mkTag || (i.tags || []).includes(mkTag)) && (!mkCat || i.cat === mkCat))
            .sort((a, b) => mkSort === 'rating' ? (b.rating - a.rating) || (b.votes - a.votes) : mkSort === 'dl' ? b.downloads - a.downloads : mkSort === 'new' ? b.updated - a.updated : a.name.localeCompare(b.name));
        const tags = {}; mk.items.forEach(i => (i.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
        return '<div class="panel pl-mk sz-xl" data-card="marktplatz"><div class="nc-row"><h3 style="margin:0;flex:1">\uE060 ' + esc(T('Marktplatz')) + '</h3><input type="search" data-plmkq="1" value="' + esc(mkQ) + '" placeholder="' + esc(T('Plugins suchen …')) + '">'
            + '<button type="button" class="btn btn-sm" data-plmkre="1" title="' + esc(T('Neu laden')) + '">↻</button></div>'
            + '<p class="small muted">' + esc(T('Alle Plugins hier wurden vor der Veröffentlichung geprüft. Der Katalog ist signiert, jedes Paket wird vor der Installation auf Echtheit geprüft – die Rechte bestätigst du trotzdem selbst.')) + '</p>'
            + '<div class="pl-perms" role="group" aria-label="' + esc(T('Kategorien')) + '"><button type="button" class="vx-pill' + (mkCat ? '' : ' on') + '" data-plmkcat="">' + esc(T('Alle')) + ' (' + mk.items.length + ')</button>'
            + Object.keys(mk.cats || {}).sort().map(c => '<button type="button" class="vx-pill' + (mkCat === c ? ' on' : '') + '" data-plmkcat="' + esc(c) + '">' + esc(T(CATL[c] || CATL.other)) + ' (' + mk.cats[c] + ')</button>').join('')
            + '<label class="small">' + esc(T('Sortierung')) + ' <select data-plmksort="1">' + Object.keys(SORTS).map(k => '<option value="' + k + '"' + (mkSort === k ? ' selected' : '') + '>' + esc(T(SORTS[k])) + '</option>').join('') + '</select></label></div>'
            + (Object.keys(tags).length ? '<div class="pl-perms">' + Object.keys(tags).sort().map(t => '<button type="button" class="vx-pill' + (mkTag === t ? ' on' : '') + '" data-plmktag="' + esc(t) + '">#' + esc(t) + '</button>').join('') + '</div>' : '')
            + (list.length ? '<div class="pl-mkgrid">' + list.map(i => '<div class="pl-mkcard"><div class="pl-top"><span class="pl-ic">' + esc(i.icon) + '</span><div class="pl-meta"><b>' + esc(i.name) + '</b> <small class="muted">' + esc(i.version) + (i.author ? ' · ' + esc(i.author) : '') + '</small>'
                + '<div class="small muted">' + esc(i.description) + '</div><div class="pl-perms">' + badges(i) + (i.apps || ['vrc']).map(a => '<span class="vx-pill">' + (a === 'd2' ? '\uE064 Destiny 2' : '\uE05D VRChat') + '</span>').join('') + (i.tags || []).map(t => '<span class="vx-pill small">#' + esc(t) + '</span>').join('') + (i.permissions.length ? i.permissions.map(p => '<span class="vx-pill">' + (PL[p] || '?') + ' ' + esc(p) + '</span>').join('') : '<span class="small muted">' + esc(T('keine besonderen Rechte')) + '</span>') + '</div>'
                + '<div class="small">' + stars(i) + ' · <a href="' + esc(i.page) + '" target="_blank" rel="noopener">' + esc(T('Bewerten auf der Webseite')) + ' ↗</a></div>'
                + ((i.screenshots || []).length ? '<div class="pl-shots">' + i.screenshots.map(u => '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="' + esc(T('Screenshot')) + ' – ' + esc(i.name) + '" loading="lazy" referrerpolicy="no-referrer"></a>').join('') + '</div>' : '')
                + '<div class="small muted">\uE006 ' + i.downloads + ' · ' + Math.max(1, Math.round(i.size / 1024)) + ' KB' + (i.fits ? '' : ' · \uE01E ' + esc(T('braucht')) + ' Nexus ' + esc(i.nexus)) + '</div></div></div>'
                + '<div class="nc-row">' + (i.installed && !i.update ? '<span class="small">\uE00C ' + esc(T('installiert')) + '</span>'
                    : '<button type="button" class="btn btn-sm' + (i.update ? ' btn-gold' : '') + '" data-plmkget="' + esc(i.id) + '"' + (i.fits ? '' : ' disabled') + '>' + (i.update ? '\uE007 ' + esc(T('Update auf')) + ' ' + esc(i.version) : '\uE006 ' + esc(T('Installieren'))) + '</button>')
                + (i.homepage ? ' <a class="small" href="' + esc(i.homepage) + '" target="_blank" rel="noopener">' + esc(T('Website')) + ' ↗</a>' : '') + '</div></div>').join('') + '</div>'
                : '<div class="vx-empty">' + esc(T(mk.items.length ? 'Kein Treffer.' : 'Im Marktplatz sind noch keine Plugins.')) + '</div>')
            + '<p class="small muted">\uE028 ' + esc(T('Katalog-Schlüssel')) + ' ' + esc(mk.key || '–') + '… · <a href="#" data-plmkkey="1">' + esc(T('Schlüssel neu lernen')) + '</a></p></div>';
    }
    function loadMarket(force) { return api('plug_market', { refresh: force ? '1' : '' }).then(r => { mk = r; render(); }).catch(e => { mk = { error: e.message, items: [] }; render(); }); }
    function load() { if (!gn) loadGn(); return api('plug_list').then(r => { d = r; render(); }).catch(e => { main.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; }); }
    const upd = r => { if (r.items) d.items = r.items; if (r.msg) toast(T(r.msg)); render(); };
    function values(card) { const v = {}; card.querySelectorAll('[data-plval]').forEach(el => { v[el.dataset.plval] = el.type === 'checkbox' ? el.checked : el.value; }); return v; }
    function inspect(fd) {
        return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body: fd }).then(r => r.json()).then(r => { if (r.error) throw new Error(r.error); check = r; render(); }).catch(e => toast('\uE01E ' + e.message, true));
    }
    function bind() {
        window.addEventListener('message', onFrameMessage);   // 9.4: Panel-Brücke
        box.addEventListener('input', e => { const t = e.target; if (t.matches('input[type=color][data-plset]') && t.nextElementSibling) t.nextElementSibling.textContent = t.value; });
        box.addEventListener('change', async e => {
            const t = e.target, c = t.closest('[data-plid]');
            if (t.matches('[data-plfile]') && t.files && t.files[0]) { const fd = new FormData(); fd.append('act', 'plug_inspect'); fd.append('file', t.files[0]); t.value = ''; return inspect(fd); }
            if (t.matches('[data-plmkq]')) { mkQ = t.value; return render(); }
            if (t.matches('[data-pldevsw]')) {
                const on = t.checked;
                if (on && !(await UI.confirmAsk(T('Entwickler-Test-Modus einschalten? Plugins aus lokalen Ordnern werden nicht vom Marktplatz geprüft – nur eigene Plugins laden.')))) { t.checked = false; return; }
                return api('plug_dev_set', { on: on ? '1' : '0' }).then(r => { d.dev = r.dev; upd(r); }).catch(x => { t.checked = !on; toast(x.message, true); });
            }
            if (t.matches('[data-plmksort]')) { mkSort = t.value; t.blur(); return render(); }
            if (t.matches('[data-plbakfile]') && t.files && t.files[0]) { const fd = new FormData(); fd.append('act', 'plug_bak_inspect'); fd.append('file', t.files[0]); t.value = ''; return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body: fd }).then(r => r.json()).then(r => { if (r.error) throw new Error(r.error); bak = r; render(); }).catch(x => toast('\uE01E ' + x.message, true)); }
            if (t.matches('[data-plperm]') && c) return api('plug_perm', { id: c.dataset.plid, perm: t.dataset.plperm, on: t.checked ? '1' : '0' }).then(upd).catch(x => { t.checked = !t.checked; toast(x.message, true); });   // 8.0.2
            if (t.matches('[data-plpause]')) return api('plug_pause_all', { on: t.checked ? '1' : '0' }).then(r => { d.paused = r.paused; upd(r); }).catch(x => toast(x.message, true));
            if (t.matches('[data-pltoggle]') && c) return api('plug_toggle', { id: c.dataset.plid, on: t.checked ? '1' : '0' }).then(upd).catch(x => toast(x.message, true));
            if (t.matches('[data-plsel]') && c) return api('plug_ui', { id: c.dataset.plid, type: 'change', el: t.dataset.plsel, values: JSON.stringify(values(c)) }).then(upd).catch(x => toast(x.message, true));
            if (t.matches('[data-pltg]') && c) return api('plug_ui', { id: c.dataset.plid, type: 'change', el: t.dataset.pltg, values: JSON.stringify(values(c)) }).then(upd).catch(x => toast(x.message, true));
        });
        box.addEventListener('click', async e => {
            const t = e.target, c = t.closest('[data-plid]');
            if (t.closest('[data-plexample]')) { const fd = new FormData(); fd.append('act', 'plug_inspect'); fd.append('example', '1'); return inspect(fd); }
            if (t.closest('[data-plcancel]')) { check = null; return render(); }
            const bd = t.closest('[data-plbundled]'); if (bd) { const fd = new FormData(); fd.append('act', 'plug_inspect'); fd.append('bundled', bd.dataset.plbundled); return inspect(fd); }   // 8.1
            const dl = t.closest('[data-pldevload]'), dr = t.closest('[data-pldevreload]');
            if ((dl || dr) && !busy) {
                const dir = (box.querySelector('[data-pldevdir]') || {}).value || '';
                busy = true;
                return api('plug_dev_inspect', dr ? { id: dr.dataset.pldevreload } : { dir }).then(r => { check = r; render(); box.scrollIntoView({ behavior: 'smooth' }); }).catch(x => toast(x.message, true)).finally(() => { busy = false; });
            }
            if (t.closest('[data-pldevnew]') && !busy) {
                const dir = (box.querySelector('[data-pldevdir]') || {}).value || '', tpl = (box.querySelector('[data-pldevtpl]') || {}).value || '';
                busy = true;
                return api('plug_dev_new', { dir, template: tpl }).then(r => toast(T(r.msg))).catch(x => toast(x.message, true)).finally(() => { busy = false; });
            }
            const be = t.closest('[data-plbakexp]');
            if (be && !busy) { busy = true; return api('plug_bak_export', { id: be.dataset.plbakexp }).then(r => { download(r.file, r.b64); toast(T(r.msg) + (r.skipped && r.skipped.length ? ' (' + r.skipped.length + ' ' + T('Dateien übersprungen') + ')' : '')); }).catch(x => toast(x.message, true)).finally(() => { busy = false; }); }
            if (t.closest('[data-plbakcancel]')) { bak = null; return render(); }
            if (t.closest('[data-plbakapply]') && bak && !busy) {
                const ids = [...main.querySelectorAll('[data-plbakchk]')].filter(x => x.checked).map(x => x.dataset.plbakchk).join(',');
                if (!ids) return toast(T('Bitte mindestens ein Plugin auswählen.'), true);
                if (!(await UI.confirmAsk(T('Die Daten der ausgewählten Plugins jetzt durch die Sicherung ersetzen?')))) return;
                busy = true; const token = bak.token;
                return api('plug_bak_apply', { token, ids }).then(r => { bak = null; sets && Object.keys(sets).forEach(k => delete sets[k]); upd(r); }).catch(x => toast(x.message, true)).finally(() => { busy = false; });
            }
            const ct = t.closest('[data-plmkcat]'); if (ct) { mkCat = ct.dataset.plmkcat; return render(); }
            const tg = t.closest('[data-plmktag]'); if (tg) { mkTag = mkTag === tg.dataset.plmktag ? '' : tg.dataset.plmktag; return render(); }
            const gb = t.closest('[data-plgn]');
            if (gb && !busy) {
                const op = gb.dataset.plgn; busy = true; gb.disabled = true;
                if (op === 'login') toast(T('Browser geöffnet – dort anmelden …'));
                return api('plug_gn_' + op).then(r => { gn = r; if (op === 'login') toast('◈ ' + T('Angemeldet als') + ' ' + (r.user ? r.user.name : '')); render(); }).catch(x => toast(x.message, true)).finally(() => { busy = false; gb.disabled = false; });
            }
            if (t.closest('[data-plopen]')) return api('plug_open').catch(x => toast(x.message, true));
            const tb = t.closest('[data-pltab]'); if (tb) return setTab(tb.dataset.pltab);   // 8.0.6
            if (t.closest('[data-plmkre]')) { mk = null; render(); return loadMarket(true); }
            if (t.closest('[data-plmkkey]')) { e.preventDefault(); if (!(await UI.confirmAsk(T('Nur tun, wenn der Schlüsselwechsel angekündigt war. Neu lernen?')))) return; return api('plug_market_relearn').then(r => { toast(T(r.msg)); mk = null; loadMarket(true); }).catch(x => toast(x.message, true)); }
            const g = t.closest('[data-plmkget]');
            if (g && !busy) { busy = true; g.disabled = true; return api('plug_market_get', { id: g.dataset.plmkget }).then(r => { check = r; render(); box.scrollIntoView({ behavior: 'smooth' }); }).catch(x => toast(x.message, true)).finally(() => { busy = false; }); }
            const ss = t.closest('[data-plsetsave]');
            if (ss) {
                const id = ss.dataset.plsetsave, form = main.querySelector('[data-plsetform="' + id + '"]'), st = sets[id];
                if (!form || !st) return;
                st.draft = formValues(form);
                return api('plug_settings_save', { id, values: JSON.stringify(st.draft) }).then(r => {
                    if (r.ok) { st.values = r.values; st.errors = {}; st.draft = null; toast(T(r.msg || 'Gespeichert.')); }
                    else { st.errors = r.errors || {}; toast('\uE01E ' + T('Bitte die markierten Felder prüfen.'), true); }
                    render();
                    if (!r.ok) { const b = main.querySelector('.pl-setf.bad input, .pl-setf.bad select, .pl-setf.bad textarea'); if (b) b.focus(); }
                }).catch(x => toast(x.message, true));
            }
            const sr = t.closest('[data-plsetreset]');
            if (sr) { if (!(await UI.confirmAsk(T('Alle Einstellungen dieses Plugins auf die Standardwerte zurücksetzen?')))) return; const id = sr.dataset.plsetreset; return api('plug_settings_reset', { id }).then(r => { sets[id] = Object.assign(sets[id] || {}, { values: r.values || {}, errors: {}, draft: null }); toast(T(r.msg || '')); render(); }).catch(x => toast(x.message, true)); }
            if (t.closest('[data-plinstall]') && check && !busy) {
                busy = true; const fromMk = check.market; const newId = check.manifest && check.manifest.id;
                const perms = [...main.querySelectorAll('[data-plchk]')].filter(x => x.checked).map(x => x.dataset.plchk).join(',');   // 9.4: nur die angehakten Rechte
                return api('plug_install', { token: check.token, perms }).then(r => { check = null; if (newId) { ptab = newId; try { localStorage.setItem('nx_pltab', newId); } catch (e) { /* egal */ } } upd(r); if (fromMk) loadMarket(true); }).catch(x => toast(x.message, true)).finally(() => { busy = false; }); }
            const b = t.closest('[data-plbtn]');
            if (b && c) return api('plug_ui', { id: c.dataset.plid, type: 'click', el: b.dataset.plbtn, values: JSON.stringify(values(c)) }).then(r => { if (document.activeElement && c.contains(document.activeElement)) document.activeElement.blur(); upd(r); }).catch(x => toast(x.message, true));
            const a = t.closest('[data-plact]');
            if (!a || !c) return;
            const id = c.dataset.plid;
            if (a.dataset.plact === 'restart') return api('plug_restart', { id }).then(upd).catch(x => toast(x.message, true));
            if (a.dataset.plact === 'log') { if (logs[id]) { delete logs[id]; return render(); } return api('plug_log', { id }).then(r => { logs[id] = r.logs; render(); }).catch(x => toast(x.message, true)); }
            if (a.dataset.plact === 'remove') { if (!(await UI.confirmAsk(T('Plugin entfernen? Seine gespeicherten Daten werden mit gelöscht.')))) return; delete logs[id]; return api('plug_remove', { id }).then(upd).catch(x => toast(x.message, true)); }
        });
    }
    window.NexusPlugins = {
        open() {
            const el = document.getElementById('plugBox');
            if (!el) return;
            if (box !== el) {
                box = el;
                box.innerHTML = '<div data-plmain></div><div class="nc-grid pl-panehost" data-plpanel hidden></div>';   // 9.4: Panel-Rahmen bleibt beim Neuzeichnen stehen
                main = box.querySelector('[data-plmain]'); phost = box.querySelector('[data-plpanel]'); frameKey = '';
                bind();
            }
            if (!d) main.innerHTML = '<div class="vx-loading">…</div>';
            load();
            clearInterval(timer);
            timer = setInterval(() => {
                if (!box.offsetParent) { stopFramePoll(); frameKey = ''; frame = null; if (phost) { phost.innerHTML = ''; phost.hidden = true; } return clearInterval(timer); }
                if (document.hidden) return;
                api('plug_list').then(r => { const old = JSON.stringify(d && d.items); d = r; if (JSON.stringify(r.items) !== old) render(); }).catch(() => {});
                for (const id of Object.keys(logs)) api('plug_log', { id }).then(r => { if (JSON.stringify(r.logs) !== JSON.stringify(logs[id])) { logs[id] = r.logs; render(); } }).catch(() => {});
            }, 3000);
        },
    };
})();
