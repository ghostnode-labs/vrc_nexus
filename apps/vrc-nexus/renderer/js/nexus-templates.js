/* VRC Nexus 9.9 – 📚 Vorlagen-Sammlung (Werkzeuge → Alltag): Chatbox, Overlays/Szenen und Tasten.
 * Eingebaute und eigene Vorlagen, „Anwenden“ legt eine Kopie an, Export/Import als geprüfte JSON-Datei (Prüfung im Backend, backend/templates.js).
 * Alle Texte nur über textContent/esc, keine Inline-Skripte; Klicks über data-act. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const { api, esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const fail = e => UI.toast('\uE01E ' + (e.message || e), true);
    let box = null, d = null, src = null, open = '';

    const copy = text => api('clipboard_write', { text }).then(() => UI.toast('\uE005 ' + T('Kopiert.'))).catch(fail);
    function card(t) {
        const prev = t.kind === 'chatbox' ? esc(t.data.text) : t.kind === 'buttons' ? esc(t.data.buttons.map(b => (b.icon || '') + ' ' + (b.label || '')).join(' · '))
            : esc(Object.entries(t.data.overlays || {}).map(([k, v]) => (v ? '\uE00C ' : '\uE00B ') + k).join('  '));
        return '<div class="nx-row tp-row" data-id="' + esc(t.id) + '"><div style="flex:1;min-width:0"><b>' + esc(T(t.name)) + '</b>' + (t.builtin ? ' <span class="vx-small">· ' + esc(T('eingebaut')) + '</span>' : '')
            + (t.note ? '<div class="vx-small">' + esc(T(t.note)) + '</div>' : '') + '<div class="vx-small tp-prev">' + prev + '</div></div>'
            + '<button type="button" class="btn btn-sm btn-gold" data-act="apply">' + esc(T('Anwenden')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-act="export">' + esc(T('Exportieren')) + '</button>'
            + (t.builtin ? '' : '<button type="button" class="btn btn-sm btn-danger" data-act="del" aria-label="' + esc(T('Löschen')) + '">✕</button>') + '</div>';
    }
    function render() {
        if (!d) return;
        let h = '<p class="vx-small">' + esc(T('Fertige Bausteine für Chatbox, Overlays und Tasten. „Anwenden“ legt eine Kopie an – nichts wird überschrieben. Eigene Vorlagen entstehen aus deinen Schnellknöpfen, Nexus-Szenen und Knopf-Seiten; als JSON-Datei lassen sie sich weitergeben. Beim Export bleiben persönliche IDs (Freunde, Avatare) draußen.')) + '</p><div class="rc-grid">';
        for (const [k, kv] of Object.entries(d.kinds)) {
            if (!kv.ok) continue;
            const items = d.items.filter(t => t.kind === k), mine = src ? src[k] || [] : [];
            h += '<section class="panel sz-m" data-card="tpl-' + k + '"><h3>' + kv.icon + ' ' + esc(T(kv.name)) + '</h3>' + items.map(card).join('')
                + (mine.length ? '<div class="nx-row"><select data-src="' + k + '" aria-label="' + esc(T('Quelle')) + '">' + mine.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join('') + '</select>'
                    + '<button type="button" class="btn btn-sm" data-act="from" data-kind="' + k + '">\uE000 ' + esc(T('Als Vorlage speichern')) + '</button></div>' : '<p class="vx-small">' + esc(T('Noch nichts zum Speichern vorhanden.')) + '</p>') + '</section>';
        }
        h += '<section class="panel sz-xl" data-card="tpl-import"><h3>\uE041 ' + esc(T('Vorlage importieren')) + '</h3><textarea id="tpIn" rows="4" maxlength="32768" style="width:100%" aria-label="' + esc(T('Vorlage als JSON')) + '" placeholder="{ &quot;format&quot;: &quot;nexus-template&quot;, … }"></textarea>'
            + '<div class="nx-row"><button type="button" class="btn btn-sm btn-gold" data-act="import">' + esc(T('Importieren')) + '</button><span class="vx-small">' + esc(T('Wird streng geprüft und nur in deine Sammlung gelegt – es läuft nichts automatisch.')) + '</span></div>'
            + (open ? '<h4>' + esc(T('Export')) + '</h4><textarea id="tpOut" rows="6" readonly style="width:100%" aria-label="' + esc(T('Export')) + '">' + esc(open) + '</textarea><button type="button" class="btn btn-sm" data-act="copy">\uE005 ' + esc(T('Kopieren')) + '</button>' : '') + '</section></div>';
        box.innerHTML = h;
    }
    const load = () => Promise.all([api('tpl_list').then(r => { d = r; }), api('tpl_sources').then(r => { src = r; })]).then(render).catch(fail);
    const run = (act, data, after) => api(act, data).then(r => { if (r.items) d = r; if (r.msg) UI.toast(r.msg); if (after) after(r); return api('tpl_sources'); }).then(r => { src = r; render(); }).catch(fail);
    function mount(el) {
        box = el;
        box.addEventListener('click', async e => {
            const b = e.target.closest('[data-act]'); if (!b) return;
            const row = b.closest('[data-id]'), id = row ? row.dataset.id : '', a = b.dataset.act;
            if (a === 'apply') run('tpl_apply', { id });
            if (a === 'export') api('tpl_export', { id }).then(r => { open = r.json; render(); }).catch(fail);
            if (a === 'copy') copy(open);
            if (a === 'del' && (await UI.confirmAsk(T('Vorlage löschen?')))) run('tpl_del', { id });
            if (a === 'from') { const s = box.querySelector('[data-src="' + b.dataset.kind + '"]'); if (s) run('tpl_save_from', { kind: b.dataset.kind, source: s.value }); }
            if (a === 'import') run('tpl_import', { json: (box.querySelector('#tpIn') || {}).value || '' });
        });
        return load();
    }
    window.NexusTemplates = { render: mount };
})();
