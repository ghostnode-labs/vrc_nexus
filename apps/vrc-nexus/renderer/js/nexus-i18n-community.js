/* VRC Nexus – 9.2 🌍 Community-Übersetzungen (Einstellungen → Aussehen).
 * Fehlende/veraltete Texte einer Sprache als Datei exportieren, übersetzte Datei prüfen (Vorschau mit Unterschieden und Fehlern)
 * und in die eigene Ersatz-Datei übernehmen (userData/i18n-override.json) – die Übersetzungen der App bleiben unverändert.
 * Logik: renderer/js/nexus-i18n-tools.js (gleich wie Backend und scripts/i18n-community.js). */
(function () {
    const T = s => (window.t ? window.t(s) : s);
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const api = (a, d) => window.NexusUI.api(a, d);
    const toast = (m, bad) => window.NexusUI && window.NexusUI.toast(m, bad);
    const tools = () => window.NexusI18nTools;
    const NAMES = { en: 'English', fr: 'Français', ja: '日本語' };
    let box = null, summary = [], over = null, preview = null;

    const src = () => tools().sourceFromDict(window.NexusI18n && window.NexusI18n.base ? window.NexusI18n.base() : window.NexusDict);
    function download(name, text, type) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type }));
        a.download = name; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    function langOpts(sel) {
        const own = summary.filter(s => !s.builtin);
        return Object.entries(NAMES).map(([k, n]) => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(n) + '</option>').join('')
            + own.map(s => '<option value="' + esc(s.lang) + '"' + (s.lang === sel ? ' selected' : '') + '>' + esc((s.name || s.lang) + ' (' + s.lang + ')') + '</option>').join('')
            + '<option value="_new"' + (sel === '_new' ? ' selected' : '') + '>\uE009 ' + esc(T('Neue Sprache …')) + '</option>';
    }
    function render() {
        if (!box) return;
        if (!tools()) { box.innerHTML = ''; return; }
        const sel = box.dataset.lang || 'en';
        const ownList = summary.length ? '<ul class="i18c-own">' + summary.map(s => '<li><b>' + esc(s.name || NAMES[s.lang] || s.lang) + '</b> <span class="vx-small">(' + esc(s.lang) + ') · ' + s.count + ' ' + esc(T('eigene Texte')) + '</span> '
            + '<button type="button" class="btn btn-sm" data-i18c="exportown" data-lang="' + esc(s.lang) + '">\uE006 ' + esc(T('Teilen')) + '</button> '
            + '<button type="button" class="btn btn-sm btn-danger" data-i18c="reset" data-lang="' + esc(s.lang) + '">✕ ' + esc(T('Entfernen')) + '</button></li>').join('') + '</ul>' : '';
        box.innerHTML = '<p class="nx-hint">' + esc(T('Hilf beim Übersetzen: exportiere die fehlenden Texte einer Sprache als Datei, übersetze sie und spiele die Datei wieder ein. Die Übersetzungen gelten nur auf diesem Gerät – zum Teilen die Datei an GhostNode schicken.')) + '</p>'
            + '<div class="nx-row"><label>' + esc(T('Sprache')) + ' <select id="i18cLang">' + langOpts(sel) + '</select></label>'
            + '<span id="i18cNew"' + (sel === '_new' ? '' : ' hidden') + '><input type="text" id="i18cCode" placeholder="' + esc(T('Kürzel, z. B. es oder pt-BR')) + '" maxlength="10" style="width:150px" aria-label="' + esc(T('Sprach-Kürzel')) + '"> '
            + '<input type="text" id="i18cName" placeholder="' + esc(T('Name, z. B. Español')) + '" maxlength="40" style="width:150px" aria-label="' + esc(T('Name der Sprache')) + '"></span></div>'
            + '<div class="nx-row"><label class="check"><input type="checkbox" id="i18cAll"> ' + esc(T('Alle Texte (nicht nur fehlende)')) + '</label>'
            + '<label>' + esc(T('Format')) + ' <select id="i18cFmt"><option value="json">JSON</option><option value="tsv">TSV (' + esc(T('Tabelle')) + ')</option></select></label></div>'
            + '<div class="nx-row"><button type="button" class="btn btn-sm" data-i18c="export">\uE006 ' + esc(T('Fehlende Texte exportieren')) + '</button>'
            + '<label class="btn btn-sm">\uE007 ' + esc(T('Übersetzung prüfen …')) + '<input type="file" accept=".json,.tsv,.txt" id="i18cFile" hidden></label></div>'
            + '<div id="i18cPrev" aria-live="polite"></div>' + ownList;
        renderPreview();
    }
    function code() {
        const v = box.querySelector('#i18cLang').value;
        if (v !== '_new') return { lang: v, name: (summary.find(s => s.lang === v) || {}).name || NAMES[v] || '' };
        return { lang: tools().normLang(box.querySelector('#i18cCode').value), name: box.querySelector('#i18cName').value.trim() };
    }
    function renderPreview() {
        const el = box && box.querySelector('#i18cPrev');
        if (!el) return;
        if (!preview) { el.innerHTML = ''; return; }
        const v = preview, nNew = v.changes.filter(c => c.kind === 'new').length, nCh = v.changes.length - nNew;
        const row = c => '<tr><td>' + (c.kind === 'new' ? '\uE071' : '\uE002') + '</td><td data-no-i18n>' + esc(c.de) + '</td><td class="vx-small" data-no-i18n>' + esc(c.old || '–') + '</td><td data-no-i18n><b>' + esc(c.value) + '</b></td></tr>';
        el.innerHTML = '<div class="i18c-prev"><p><b>' + esc(T('Vorschau')) + ' · ' + esc(v.name || NAMES[v.lang] || v.lang) + ' (' + esc(v.lang) + ')</b><br>'
            + esc(nNew + ' ' + T('neu') + ' · ' + nCh + ' ' + T('geändert') + ' · ' + v.same + ' ' + T('unverändert') + ' · ' + v.skipped + ' ' + T('leer') + ' · ' + v.errors.length + ' ' + T('Fehler')) + '</p>'
            + (v.errors.length ? '<details open><summary>\uE01E ' + esc(T('Fehler – diese Zeilen werden nicht übernommen')) + ' (' + v.errors.length + ')</summary><ul class="i18c-err">'
                + v.errors.slice(0, 100).map(e => '<li>' + esc(T('Zeile')) + ' ' + e.line + ': <b>' + esc(T(e.reason.replace(/ \(\d+ erwartet\)$/, ''))) + '</b> – <span data-no-i18n>„' + esc(e.de.slice(0, 80)) + '“</span></li>').join('') + '</ul></details>' : '')
            + (v.changes.length ? '<div class="i18c-scroll"><table class="i18c-tbl"><thead><tr><th></th><th>' + esc(T('Deutsch')) + '</th><th>' + esc(T('bisher')) + '</th><th>' + esc(T('neu')) + '</th></tr></thead><tbody>'
                + v.changes.slice(0, 300).map(row).join('') + '</tbody></table></div>' + (v.changes.length > 300 ? '<p class="vx-small">… +' + (v.changes.length - 300) + '</p>' : '') : '')
            + '<div class="nx-row">' + (v.changes.length ? '<button type="button" class="btn btn-sm btn-gold" data-i18c="apply">\uE00C ' + esc(T('Übernehmen')) + ' (' + v.changes.length + ')</button>' : '')
            + '<button type="button" class="btn btn-sm" data-i18c="cancel">' + esc(T('Abbrechen')) + '</button></div></div>';
    }
    function load() { return api('i18n_over_get').then(r => { over = r.over; summary = r.summary || []; render(); }).catch(() => { over = { version: 1, langs: {} }; summary = []; render(); }); }
    async function onClick(e) {
        const b = e.target.closest('[data-i18c]');
        if (!b) return;
        const act = b.dataset.i18c;
        if (act === 'export' || act === 'exportown') {
            const c = act === 'exportown' ? { lang: b.dataset.lang, name: (summary.find(s => s.lang === b.dataset.lang) || {}).name || '' } : code();
            if (!c.lang || c.lang === 'de') { toast(T('Bitte ein gültiges Sprach-Kürzel eingeben (z. B. es oder pt-BR).'), true); return; }
            let pack;
            try { pack = tools().exportPack({ src: src(), over, lang: c.lang, name: c.name, mode: act === 'exportown' || box.querySelector('#i18cAll').checked ? 'all' : 'missing', app: (window.VRCX && window.VRCX.version) || '' }); } catch (x) { toast(T(x.message), true); return; }
            const tsv = act !== 'exportown' && box.querySelector('#i18cFmt').value === 'tsv';
            if (act === 'exportown') pack.strings = pack.strings.map(s => Object.assign(s, { translation: s.current }));   // eigener Stand zum Weitergeben
            download('vrc-nexus-' + pack.lang + (act === 'exportown' ? '' : '-' + (box.querySelector('#i18cAll').checked ? 'alle' : 'fehlend')) + (tsv ? '.tsv' : '.json'), tsv ? tools().packToTsv(pack) : JSON.stringify(pack, null, 1), tsv ? 'text/tab-separated-values' : 'application/json');
            toast(pack.strings.length + ' ' + T('Texte exportiert.'));
            return;
        }
        if (act === 'cancel') { preview = null; renderPreview(); return; }
        if (act === 'apply' && preview) {
            const strings = {};
            for (const c of preview.changes) strings[c.de] = c.value;
            api('i18n_over_save', { lang: preview.lang, name: preview.name || '', strings: JSON.stringify(strings) }).then(r => {
                over = r.over; summary = r.summary || []; preview = null;
                if (window.NexusI18n && window.NexusI18n.addOverride) window.NexusI18n.addOverride(over);
                toast(r.msg); render();
            }).catch(x => toast(x.message, true));
            return;
        }
        if (act === 'reset') {
            if (!(await UI.confirmAsk(T('Eigene Übersetzungen für diese Sprache entfernen?')))) return;
            api('i18n_over_reset', { lang: b.dataset.lang }).then(r => { over = r.over; summary = r.summary || []; if (window.NexusI18n && window.NexusI18n.addOverride) window.NexusI18n.addOverride(over); toast(r.msg); render(); }).catch(x => toast(x.message, true));
        }
    }
    function onChange(e) {
        if (e.target.id === 'i18cLang') { box.dataset.lang = e.target.value; box.querySelector('#i18cNew').hidden = e.target.value !== '_new'; return; }
        if (e.target.id !== 'i18cFile') return;
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        if (f.size > 8 * 1048576) { toast(T('Datei zu groß (höchstens 8 MB).'), true); return; }
        f.text().then(text => {
            const c = code();
            const pack = tools().parsePack(text, c.lang);
            if (!pack.name && c.lang === pack.lang) pack.name = c.name;
            preview = tools().validate(pack, src(), over);
            renderPreview();
        }).catch(x => toast(T(x.message), true));
    }
    window.NexusI18nCommunity = {
        card(el) {
            if (!el) return;
            box = el; preview = null;
            el.addEventListener('click', onClick);
            el.addEventListener('change', onChange);
            load();
        },
    };
})();
