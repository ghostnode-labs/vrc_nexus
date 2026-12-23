/* VRC Nexus – 9.3 📤 OSC-Szenen teilen (Spiel & OSC → OSC-Werkzeuge): Export als signierte Datei/Text, Import mit Prüfung,
 * Vorschau (Liste + Zeitleiste), Probelauf nur in der Oberfläche und „Auf Avatar anwenden“. Eigene Umsetzung.
 * Alles aus fremden Dateien (Namen, Notizen, Parameter) ist Text: immer über esc() und mit data-no-i18n. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = (a, d) => UI.api(a, d), toast = (m, bad) => UI.toast(m, bad);
    const $ = s => document.querySelector(s);
    const T = s => (window.t ? window.t(s) : s);
    const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let st = null, pv = null, dry = null, poll = null, mk = null, mq = '', pubMsg = null;

    function open() {
        const box = $('#osBox');
        if (!box) return;
        if (!box.dataset.wired) { box.dataset.wired = '1'; box.addEventListener('click', onClick); box.addEventListener('change', onChange); }
        load();
    }
    function load() { return api('oshare_status').then(d => { st = d; if (pv && pv.id && !d.library.some(e => e.id === pv.id)) pv = null; render(); }).catch(e => { const b = $('#osBox'); if (b) b.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; }); }

    const kindTxt = k => (k === 'scene' ? '\uE047 Szene' : '\uE037 Bewegung');
    function trustHtml(tr) {
        const fp = tr.fp ? ' <span class="mono small" data-no-i18n>' + esc(tr.fp) + '</span>' : '';
        const nm = tr.name ? '<b data-no-i18n>' + esc(tr.name) + '</b>' : '';
        switch (tr.state) {
            case 'own': return '<span class="os-tr ok">\uE00C <span>Von dir signiert</span>' + fp + '</span>';
            case 'known': return '<span class="os-tr ok">\uE00C <span>Signiert von</span> ' + nm + fp + ' <span class="muted">(bekannt)</span></span>';
            case 'new': return '<span class="os-tr">\uE026 <span>Signiert von</span> ' + nm + fp + ' <span class="muted">(neuer Absender)</span></span>';
            case 'renamed': return '<span class="os-tr warn">\uE01E <span>Bekannter Schlüssel, aber neuer Name:</span> ' + nm + ' <span class="muted">(vorher</span> <b data-no-i18n>' + esc(tr.was) + '</b>)' + fp + '</span>';
            case 'impostor': return '<span class="os-tr bad">\uE01E <span>Achtung: Name bekannt, Schlüssel fremd –</span> ' + nm + fp + '</span>';
            default: return '<span class="os-tr warn">\uE01E <span>Unsigniert – Herkunft unbekannt</span></span>';
        }
    }
    const fmtVal = (t, v) => (t === 'bool' ? (v ? 'an' : 'aus') : t === 'int' ? String(v) : Number(v).toFixed(2));
    const sec = ms => (ms / 1000).toFixed(ms < 10000 ? 2 : 1).replace('.', ',') + '\u00a0s';

    function render() {
        const box = $('#osBox');
        if (!box || !st) return;
        clearTimeout(poll);
        if (st.playing) poll = setTimeout(() => { if (!box.closest('[hidden]')) load(); }, 700);
        const src = st.sources, none = !src.scenes.length && !src.recs.length;
        const opts = (src.scenes.length ? '<optgroup label="' + esc(T('Szenen')) + '">' + src.scenes.map(s => '<option value="scene:' + esc(s.id) + '" data-no-i18n>' + esc(s.name) + ' (' + s.n + ')</option>').join('') + '</optgroup>' : '')
            + (src.recs.length ? '<optgroup label="' + esc(T('Aufnahmen')) + '">' + src.recs.map(r => '<option value="rec:' + esc(r.id) + '" data-no-i18n>' + esc(r.name) + ' (' + r.dur + ' s)</option>').join('') + '</optgroup>' : '');
        const lib = st.library.length ? '<div class="cbx-list os-lib">' + st.library.map(e => '<div class="cbx-row os-row"><div class="os-rt"><b class="cbx-t" data-no-i18n title="' + esc(e.name) + '">' + esc(e.name) + '</b>'
            + '<span class="muted small">' + (e.adult ? '<span class="os-18">18+</span> ' : '') + esc(T(kindTxt(e.kind))) + ' · ' + e.steps + ' ' + esc(T('Werte')) + '</span></div>'
            + '<span class="os-dot ' + (['own', 'known'].includes(e.trust.state) ? 'ok' : e.trust.state === 'new' ? '' : 'warn') + '" title="' + esc(T(e.trust.state === 'unsigned' ? 'Unsigniert' : 'Signiert')) + '"></span>'
            + (st.playing && st.playing.id === e.id ? '<button type="button" class="btn btn-sm btn-danger" data-os="stop">\uE036 ' + st.playing.done + '/' + st.playing.total + '</button>' : '<button type="button" class="btn btn-sm" data-os="view" data-id="' + esc(e.id) + '">\uE032 Vorschau</button>')
            + '<button type="button" class="cbx-x" data-os="del" data-id="' + esc(e.id) + '" title="' + esc(T('Löschen')) + '" aria-label="' + esc(T('Löschen')) + '">✕</button></div>').join('') + '</div>'
            : '<p class="muted small">Noch keine geteilten Szenen – Datei öffnen oder Text einfügen.</p>';
        box.innerHTML = '<div class="nc-grid"><div class="nc-card sz-xl os-card"><h4>\uE007 Szenen teilen</h4>'
            + '<p class="muted small">Teile Parameter-Szenen und Aufnahmen als Datei oder Text. Geteilt werden nur Parameternamen, Werte und Zeiten – keine Makros, Adressen oder Schlüssel. Vor dem Anwenden siehst du genau, was gesendet wird.</p>'
            + '<div class="os-cols">'
            + '<section class="os-col" aria-labelledby="osH1"><h5 id="osH1">Teilen</h5>'
            + (none ? '<p class="muted small">Erst oben eine Parameter-Szene speichern oder eine Aufnahme machen.</p>'
                : '<label class="os-f"><span>Was</span><select id="osSrc">' + opts + '</select></label>'
                + '<label class="os-f"><span>Name (optional)</span><input type="text" id="osName" maxlength="40" placeholder="' + esc(T('wie gespeichert')) + '"></label>'
                + '<label class="os-f"><span>Notiz (optional)</span><input type="text" id="osNote" maxlength="200" placeholder="' + esc(T('z. B. für welchen Avatar')) + '"></label>'
                + '<label class="check"><input type="checkbox" id="osSign" checked> Signieren (empfohlen)</label>'
                + (st.adult_ok ? '<label class="check"><input type="checkbox" id="osAdult"> 18+-Parameter mitnehmen (Datei wird als 18+ gekennzeichnet)</label>' : '')
                + '<div class="nc-row"><button type="button" class="btn btn-sm" data-os="file">\uE006 Als Datei</button><button type="button" class="btn btn-sm" data-os="copy">\uE005 Als Text kopieren</button></div>'
                + '<div class="os-pub"><label class="os-f"><span>Kategorie (Marktplatz)</span><select id="osCat">' + CATS.map(c => '<option value="' + c[0] + '">' + esc(T(c[1])) + '</option>').join('') + '</select></label>'
                + '<label class="os-f"><span>Stichwörter (optional, mit Komma)</span><input type="text" id="osTags" maxlength="120" placeholder="' + esc(T('z. B. Fuchs, Tanz')) + '"></label>'
                + '<div class="nc-row"><button type="button" class="btn btn-sm" data-os="publish">\uE060 Im Marktplatz veröffentlichen</button></div>'
                + '<p class="muted small">Nur mit deinem Schlüssel signierte Szenen, nie 18+. Sie werden zuerst geprüft, bevor sie sichtbar sind. Braucht die Dashboard-Verbindung.</p>'
                + (pubMsg ? '<p class="small ' + (pubMsg.bad ? 'os-warn' : 'os-tr ok') + '" role="status">' + esc(pubMsg.msg) + (pubMsg.url ? ' <a href="' + esc(pubMsg.url) + '" target="_blank" rel="noopener noreferrer">' + esc(T('Ansehen')) + '</a>' : '') + (pubMsg.id ? ' <span class="mono" data-no-i18n>' + esc(pubMsg.id) + '</span>' : '') + '</p>' : '') + '</div>')
            + '<p class="muted small">' + (st.me.fp ? 'Dein Schlüssel:' + ' <span class="mono" data-no-i18n>' + esc(st.me.fp) + '</span> · <span data-no-i18n>' + esc(st.me.name) + '</span>' : 'Beim ersten signierten Teilen wird dein eigener Schlüssel erzeugt (bleibt verschlüsselt auf diesem Gerät).') + '</p>'
            + '</section>'
            + '<section class="os-col" aria-labelledby="osH2"><h5 id="osH2">Öffnen</h5>'
            + '<div class="nc-row"><label class="btn btn-sm">\uE043 Datei öffnen …<input type="file" accept=".nxscene,.txt,text/plain" id="osFile" hidden></label></div>'
            + '<label class="os-f"><span>… oder Text einfügen</span><textarea id="osPaste" rows="2" spellcheck="false" placeholder="NXSCENE1.…"></textarea></label>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-os="check">\uE004 Prüfen</button></div>'
            + '<h5>Geteilte Szenen</h5>' + lib
            + '</section></div>'
            + marketHtml()
            + (pv ? previewHtml() : '')
            + '</div></div>';
        if (pv) paint(0);
    }

    // ---------- Marktplatz (signierter Katalog, Vorschau über denselben Import wie eine Datei) ----------
    const CATS = [['emote', '\uE06E Ausdruck & Emote'], ['motion', '\uE039 Bewegung & Tanz'], ['outfit', '\uE06A Outfit & Aussehen'], ['fx', '\uE071 Effekte'], ['tool', '\uE03C Werkzeug'], ['other', '\uE05E Sonstiges']];
    function marketHtml() {
        let body;
        if (!mk) body = '<p class="muted small">Der Katalog wird erst auf Knopfdruck geladen.</p>';
        else if (mk.error) body = '<p class="os-warn small" role="alert">\uE01E <span data-no-i18n>' + esc(mk.error) + '</span></p>';
        else if (!mk.items.length) body = '<p class="muted small">Keine Szenen gefunden.</p>';
        else body = '<div class="cbx-list os-lib">' + mk.items.map(e => '<div class="cbx-row os-row"><div class="os-rt"><b class="cbx-t" data-no-i18n title="' + esc(e.name) + '">' + esc(e.name) + '</b>'
            + '<span class="muted small"><span data-no-i18n>' + esc(e.author || '?') + '</span> · ' + esc(T(kindTxt(e.kind))) + ' · ' + sec(e.dur) + ' · ' + e.params + ' ' + esc(T('Parameter')) + '</span></div>'
            + '<button type="button" class="btn btn-sm" data-os="mview" data-id="' + esc(e.id) + '">\uE032 Vorschau</button></div>').join('') + '</div>'
            + '<p class="muted small">' + mk.items.length + ' / ' + mk.total + ' · ' + esc(T('Signierter Katalog')) + '</p>';
        return '<section class="os-prev os-mk" aria-labelledby="osMH"><div class="os-ph"><h5 id="osMH">\uE060 Szenen-Marktplatz</h5></div>'
            + '<div class="nc-row"><label class="os-f"><span>Suchen</span><input type="search" id="osMq" maxlength="60" value="' + esc(mq) + '" placeholder="' + esc(T('Name, Autor oder Stichwort')) + '"></label>'
            + '<button type="button" class="btn btn-sm" data-os="mload">' + (mk && !mk.error ? '\uE00D Suchen / Aktualisieren' : '\uE060 Katalog laden') + '</button></div>' + body
            + '<p class="muted small">„Vorschau“ lädt die Szene und prüft Signatur und Prüfsumme – angewendet wird erst nach deinem Klick auf „Auf Avatar anwenden“.</p></section>';
    }
    function mload(force) { mq = ($('#osMq') || {}).value || mq; return api('oshare_market', { q: mq, force: force ? true : undefined }).then(d => { mk = d; render(); }).catch(e => { mk = { error: e.message, items: [], total: 0 }; render(); }); }

    // ---------- Vorschau: Liste + Zeitleiste (genau der Plan, der gesendet würde) ----------
    function previewHtml() {
        const p = pv, dur = Math.max(p.dur, 1), names = [...new Set(p.plan.map(s => s.name))];
        const lanes = names.map((n, i) => {
            const ss = p.plan.filter(s => s.name === n), type = ss[0].type;
            const marks = p.dur > 0 ? ss.map(s => '<i style="left:' + (s.at / dur * 100).toFixed(2) + '%" title="' + esc(sec(s.at) + ' → ' + fmtVal(type, s.value)) + '"></i>').join('') : '';
            return '<div class="os-lane" role="row"><span class="os-n" role="cell" data-no-i18n title="' + esc(n) + '">' + esc(n) + '</span><span class="os-ty muted small" role="cell">' + esc(type) + '</span>'
                + '<span class="os-track" role="cell">' + marks + '</span><span class="os-v" role="cell" id="osV' + i + '" data-no-i18n>–</span></div>';
        }).join('');
        const skipped = p.missing.map(n => '<li data-no-i18n>' + esc(n) + '</li>').join('') + p.mismatch.map(m => '<li><span data-no-i18n>' + esc(m.name) + '</span> <span class="muted">(' + esc(m.want) + ' ≠ ' + esc(m.have) + ')</span></li>').join('');
        const playing = st.playing && (st.playing.id === p.id || st.playing.id === 'tok:' + p.token);
        return '<section class="os-prev" aria-labelledby="osPH"><div class="os-ph"><h5 id="osPH">\uE032 Vorschau: <span data-no-i18n>' + esc(p.name) + '</span></h5>'
            + (p.adult ? '<span class="os-18">18+</span>' : '') + '<span class="muted small">' + esc(T(kindTxt(p.kind))) + '</span>'
            + '<button type="button" class="cbx-x" data-os="close" title="' + esc(T('Schließen')) + '" aria-label="' + esc(T('Schließen')) + '">✕</button></div>'
            + '<p class="small">' + trustHtml(p.trust) + '</p>'
            + (p.note ? '<p class="small os-note" data-no-i18n>' + esc(p.note) + '</p>' : '')
            + '<p class="small"><b>' + p.plan.length + '</b> ' + esc(T('Werte für')) + ' <b>' + names.length + '</b> ' + esc(T('Parameter')) + ' · ' + esc(T('Dauer')) + ' <b>' + sec(p.dur) + '</b>'
            + (p.dropped ? ' · <span class="muted">' + p.dropped + ' ' + esc(T('Zwischenwerte gedrosselt')) + '</span>' : '') + '</p>'
            + (!p.avatar_known ? '<p class="os-warn small">Kein Avatar erkannt – VRChat mit OSC starten, dann sieht die Vorschau, welche Parameter passen.</p>' : '')
            + (skipped ? '<div class="os-skip small"><b>Übersprungen (fehlt am getragenen Avatar oder anderer Typ):</b><ul>' + skipped + '</ul></div>' : '')
            + (lanes ? '<div class="os-time" role="table" aria-label="' + esc(T('Zeitleiste')) + '"><div class="os-lanes" id="osLanes">' + lanes + '</div><div class="os-axis small muted"><span>0 s</span><span id="osNow" aria-live="off"></span><span>' + sec(p.dur) + '</span></div></div>' : '<p class="muted small">Nichts zu senden.</p>')
            + '<div class="nc-row os-acts">'
            + '<button type="button" class="btn btn-sm" data-os="dry"' + (lanes ? '' : ' disabled') + '>' + (dry ? '\uE036 Probelauf stoppen' : '▶ Vorschau abspielen') + '</button>'
            + (playing ? '<button type="button" class="btn btn-sm btn-danger" data-os="stop">\uE036 Stopp</button>' : '<button type="button" class="btn btn-sm btn-gold" data-os="apply"' + (p.plan.length ? '' : ' disabled') + '>Auf Avatar anwenden</button>')
            + (p.token ? '<button type="button" class="btn btn-sm" data-os="keep">＋ In Sammlung übernehmen</button>' : '')
            + (['new', 'renamed', 'impostor'].includes(p.trust.state) ? '<button type="button" class="btn btn-sm" data-os="trust">Absender vertrauen</button>' : '')
            + '</div><p class="muted small">„Vorschau abspielen“ sendet nichts – nur „Auf Avatar anwenden“ schickt die Werte an VRChat (gedrosselt). Panik stoppt sofort.</p></section>';
    }
    /** Probelauf: nur Anzeige – Abspielkopf über die Zeitleiste, aktuelle Werte je Parameter */
    function paint(ms) {
        if (!pv) return;
        const names = [...new Set(pv.plan.map(s => s.name))], cur = {};
        for (const s of pv.plan) { if (s.at > ms) break; cur[s.name] = s; }
        names.forEach((n, i) => { const el = document.getElementById('osV' + i); if (el) { const s = cur[n]; el.textContent = s ? fmtVal(s.type, s.value) : '–'; el.classList.toggle('on', !!s && dry !== null); } });
        const lanes = document.getElementById('osLanes'), now = document.getElementById('osNow');
        if (lanes) lanes.style.setProperty('--os-pos', (pv.dur > 0 ? Math.min(1, ms / pv.dur) * 100 : 0) + '%');
        if (lanes) lanes.classList.toggle('os-run', dry !== null);
        if (now) now.textContent = dry !== null ? sec(Math.min(ms, pv.dur)) : '';
    }
    function dryStop() { if (dry) { clearTimeout(dry.t); cancelAnimationFrame(dry.raf); } dry = null; }
    function dryStart() {
        dryStop();
        const t0 = performance.now(), d = { t: 0, raf: 0 };
        dry = d;
        const step = () => {
            if (dry !== d || !pv) return;
            const ms = performance.now() - t0;
            paint(ms);
            if (ms >= pv.dur) { setTimeout(() => { if (dry === d) { dry = null; render(); } }, 400); return; }
            if (reduced()) d.t = setTimeout(step, 250); else d.raf = requestAnimationFrame(step);   // weniger Bewegung: seltener aktualisieren
        };
        render();
        step();
    }

    function show(d) { dryStop(); pv = d; render(); const el = $('.os-prev'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
    function source() { const v = ($('#osSrc') || {}).value || ''; const i = v.indexOf(':'); return { src: v.slice(0, i), id: v.slice(i + 1) }; }
    function exp() {
        const s = source();
        return api('oshare_export', { src: s.src, id: s.id, name: $('#osName').value, note: $('#osNote').value, sign: $('#osSign').checked ? '1' : '0', adult: $('#osAdult') && $('#osAdult').checked ? '1' : '' });
    }
    function check(text) { return api('oshare_import', { data: text }).then(show); }
    function onChange(e) {
        if (e.target.id === 'osMq') { mq = e.target.value; if (mk) mload(false); return; }
        if (e.target.id !== 'osFile') return;
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        if (f.size > (st ? st.limits.text : 262144)) return toast(T('Die Datei ist zu groß.'), true);
        f.text().then(check).catch(x => toast(x.message, true));
    }
    async function onClick(e) {
        const b = e.target.closest('[data-os]');
        if (!b) return;
        const op = b.dataset.os, err = x => { b.disabled = false; toast(x.message, true); };
        const ref = pv ? (pv.token ? { token: pv.token } : { id: pv.id }) : {};
        if (op === 'close') { dryStop(); pv = null; return render(); }
        if (op === 'dry') return dry ? (dryStop(), render()) : dryStart();
        b.disabled = true;
        if (op === 'file') return exp().then(d => { b.disabled = false; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([d.text + '\n'], { type: 'text/plain' })); a.download = d.file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(T('Datei erstellt') + (d.signed ? ' (' + T('signiert') + ')' : ' (' + T('unsigniert') + ')') + '.'); load(); }).catch(err);
        if (op === 'copy') return exp().then(d => { b.disabled = false; UI.copy(d.text); load(); }).catch(err);
        if (op === 'check') { const t = $('#osPaste').value.trim(); if (!t) { b.disabled = false; return toast(T('Erst einen Szenen-Text einfügen.'), true); } return check(t).catch(err); }
        if (op === 'mload') return mload(true).then(() => { b.disabled = false; });
        if (op === 'mview') return api('oshare_market_preview', { id: b.dataset.id }).then(d => { b.disabled = false; show(d); }).catch(err);
        if (op === 'publish') { const s = source(); if (!s.src) { b.disabled = false; return toast(T('Erst eine Szene oder Aufnahme wählen.'), true); }
            return api('oshare_publish', { src: s.src, id: s.id, name: $('#osName').value, category: $('#osCat').value, tags: $('#osTags').value }).then(d => { pubMsg = { msg: d.msg, id: d.id, url: d.url }; toast(d.msg); render(); }).catch(x => { pubMsg = { msg: x.message, bad: true }; render(); toast(x.message, true); }); }
        if (op === 'view') return api('oshare_preview', { id: b.dataset.id }).then(show).catch(err);
        if (op === 'del') { if (!(await UI.confirmAsk(T('Geteilte Szene löschen?')))) { b.disabled = false; return; } return api('oshare_del', { id: b.dataset.id }).then(d => { st = d; if (pv && pv.id === b.dataset.id) pv = null; render(); }).catch(err); }
        if (op === 'apply') { dryStop(); return api('oshare_apply', ref).then(d => { st = d; toast(d.msg); render(); }).catch(err); }
        if (op === 'stop') return api('oshare_stop').then(d => { st = d; toast(d.msg); render(); }).catch(err);
        if (op === 'keep') return api('oshare_keep', ref).then(d => { st = d; toast(d.msg); return api('oshare_preview', { id: d.id }); }).then(show).catch(err);
        if (op === 'trust') { if (!(await UI.confirmAsk(T('Diesem Schlüssel künftig vertrauen? Prüfe den Fingerabdruck am besten direkt mit der Person.')))) { b.disabled = false; return; } return api('oshare_trust', ref).then(show).catch(err); }
        b.disabled = false;
    }
    // Panik / Privat-Modus: offene 18+-Vorschau sofort schließen
    document.addEventListener('nexus-nsfw-off', () => { if (pv && pv.adult) { dryStop(); pv = null; } if (st) load(); });
    window.NexusOscShare = { open };
})();
