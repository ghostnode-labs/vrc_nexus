'use strict';
/* 9.0 – Layout bearbeiten: Kachel-Größe (S/M/L/XL) auf jeder Seite selbst festlegen und merken.
 * Im Bearbeiten-Modus zeigt jede Mauerwerk-Kachel oben rechts vier Knöpfe; die Wahl liegt in den App-Einstellungen
 * (ui.card_sizes = { seite: { kachel: 's|m|l|xl' } }) und überschreibt die Standard-Klasse sz-*. Das Mauerwerk selbst
 * (nexus-masonry.js) kürzt zu große Wahl bei schmalem Fenster (2 Spalten) bzw. auf dem Handy (1 Spalte) automatisch. */
(function () {
    var M = window.nxMasonry, UI = window.NexusUI;
    if (!M || !UI) return;
    var LET = ['s', 'm', 'l', 'xl'], NAMES = { s: 'klein', m: 'mittel', l: 'groß', xl: 'ganze Breite' };
    var t = function (s) { return window.t ? window.t(s) : s; };
    var sizes = clean((window.VRCX && window.VRCX.ui || {})['ui.card_sizes']), edit = false, saveT = 0, bar = null;
    function clean(o) { var r = {}; if (!o || typeof o !== 'object') return r; Object.keys(o).forEach(function (p) { if (o[p] && typeof o[p] === 'object') r[p] = Object.assign({}, o[p]); }); return r; }
    function slug(s) { return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
    /** Navigationsleisten mit Unterseiten innerhalb eines Reiters (aktiver Eintrag = Teil des Seiten-Schlüssels) */
    var NAVS = ['#ncSub', '#nfView', '#galKinds', '#hmTabs', '.pl-tabs', '#worldKinds', '#avatarKinds', '#searchKinds', '#favKinds', '.tg-sub', '#cmtSub', '.ns-sub', '.rc-bar > .chips:first-child'];
    function viewOf(pane) {
        var r = [], i, n, on, k;
        for (i = 0; i < NAVS.length; i++) {
            n = pane.querySelector(NAVS[i]); if (!n) continue;
            on = n.querySelector('.on, .active, [aria-pressed="true"]'); if (!on) continue;
            var d = on.dataset; k = d.sub || d.view || d.gk || d.htab || d.pltab || d.kind || d.csub || d.fk || d.nsub || d.k || slug(on.textContent);
            if (k) r.push(slug(k));
        }
        var tb = pane.querySelector('#toolsBox'); if (tb && tb.dataset.view) r.push(slug(tb.dataset.view));
        return r.join('~');
    }
    /** Seiten-Schlüssel: Reiter (+ Unterseite, + Einstellungs-Reiter, + gewählte Ansicht) – leer = kein fester Reiter (z. B. Pop-up) */
    function pageOf(c) {
        var pane = c.closest && c.closest('.vx-tab');
        if (!pane || !pane.dataset.pane) return '';
        var sub = UI.store.get('tabSub', ''), v = viewOf(pane);
        return slug(pane.dataset.pane) + (sub ? ':' + slug(sub) : '') + (pane.dataset.pane === 'settings' ? ':' + slug(UI.store.get('setTab', '')) : '') + (v ? '#' + v : '');
    }
    function orig(el) { return window.NexusI18n && window.NexusI18n.orig ? window.NexusI18n.orig(el) : el.textContent; }
    /** stabiler Kachel-Schlüssel: data-card, id, Überschrift (deutscher Originaltext, sprachunabhängig), sonst Position */
    function keyOf(card, i, used) {
        var k = slug(card.dataset.card) || slug(card.id);
        if (!k) { var h = card.querySelector('h1,h2,h3,h4,h5,legend,summary'); k = h ? slug(String(orig(h)).replace(/\([^)]*\)/g, '').replace(/\d+/g, '')) : ''; }   // Zahlen/Klammern (Zähler) weglassen → Schlüssel bleibt stabil
        if (!k) k = 'n' + i;
        var base = k, n = 2; while (used[k]) k = base + '-' + n++;
        used[k] = 1;
        return k;
    }
    function cards(c) { var l = [], used = {}; for (var i = 0; i < c.children.length; i++) { var k = c.children[i]; if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName)) continue; l.push([k, keyOf(k, i, used)]); } return l; }
    function switcher() {
        var s = document.createElement('span');
        s.className = 'nxm-sz'; s.setAttribute('role', 'group'); s.setAttribute('aria-label', t('Kachel-Größe'));
        s.innerHTML = LET.map(function (l) { return '<button type="button" data-nxsz="' + l + '" aria-label="' + t('Größe') + ' ' + l.toUpperCase() + ' (' + t(NAMES[l]) + ')" title="' + t(NAMES[l]) + '">' + l.toUpperCase() + '</button>'; }).join('');
        return s;
    }
    function mark(card) {
        var cur = card.dataset.usz || LET[Math.min(4, Math.max(1, M.size(card))) - 1];
        var bs = card.querySelectorAll(':scope > .nxm-sz [data-nxsz]');
        for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].dataset.nxsz === cur ? 'true' : 'false');
    }
    /** vom Mauerwerk aufgerufen, bevor es die Größen liest */
    M.decorate = function (c) {
        var page = pageOf(c), mine = (page && sizes[page]) || {}, l = cards(c);
        for (var i = 0; i < l.length; i++) {
            var card = l[i][0], v = mine[l[i][1]];
            if (M.isCard && !M.isCard(card)) { var ps = card.querySelector(':scope > .nxm-sz'); if (ps) { ps.remove(); card.classList.remove('nxm-card'); } continue; }   // 9.1: Kopfzeilen/Werkzeugleisten in automatischen Stapeln sind keine Kacheln
            if (v && LET.indexOf(v) >= 0) { if (card.dataset.usz !== v) card.dataset.usz = v; } else if (card.dataset.usz) delete card.dataset.usz;
            if (card.dataset.nxk !== l[i][1]) card.dataset.nxk = l[i][1];
            var sw = card.querySelector(':scope > .nxm-sz');
            if (edit && page) {
                if (!sw) { card.classList.add('nxm-card'); card.appendChild(switcher()); }
                mark(card);
            } else if (sw) { sw.remove(); card.classList.remove('nxm-card'); }
        }
    };
    function persist() {
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            UI.api('tools_settings_save', { data: JSON.stringify({ 'ui.card_sizes': sizes }) }).then(function (r) {
                if (r && r.settings && window.VRCX && window.VRCX.ui) window.VRCX.ui['ui.card_sizes'] = r.settings['ui.card_sizes'];
            }).catch(function (e) { UI.toast(e.message, true); });
        }, 250);
    }
    function activePage() { var p = document.querySelector('.vx-tab:not([hidden])'); return p ? pageOf(p) : ''; }
    function set(card, v) {
        var c = card.parentElement, page = c && pageOf(c); if (!page || !card.dataset.nxk) return;
        (sizes[page] = sizes[page] || {})[card.dataset.nxk] = v;
        card.dataset.usz = v; mark(card); M.refresh(); persist();
    }
    function reset() {
        var p = activePage(); if (!p) return;
        delete sizes[p];
        document.querySelectorAll('.vx-tab:not([hidden]) [data-usz]').forEach(function (k) { delete k.dataset.usz; });
        M.refresh(); persist(); UI.toast(t('Kachel-Größen dieser Seite zurückgesetzt.'));
        setTimeout(function () { document.querySelectorAll('.vx-tab:not([hidden]) .nxm-card').forEach(mark); }, 60);
    }
    function showBar(on) {
        if (!on) { if (bar) { bar.remove(); bar = null; } return; }
        bar = document.createElement('div');
        bar.className = 'nxm-editbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', t('Layout bearbeiten'));
        bar.innerHTML = '<span>' + t('Layout bearbeiten: Größe jeder Kachel mit S · M · L · XL wählen – wird gemerkt.') + '</span>'
            + '<button type="button" class="btn btn-sm" data-nxl="reset">' + t('Zurücksetzen') + '</button><button type="button" class="btn btn-sm" data-nxl="done">' + t('Fertig') + '</button>';
        document.body.appendChild(bar);
    }
    function toggle(on) {
        edit = on === undefined ? !edit : !!on;
        document.body.classList.toggle('nxm-editing', edit);
        var b = document.getElementById('hdLayout'); if (b) { b.classList.toggle('active', edit); b.setAttribute('aria-pressed', edit ? 'true' : 'false'); }
        showBar(edit);
        if (window.NexusHome && window.NexusHome.edit) window.NexusHome.edit(edit);   // Startseite: eigene Widget-Größen (S/M/L/XL) im selben Modus
        M.refresh();
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-nxsz]');
        if (b) { e.preventDefault(); e.stopPropagation(); var card = b.closest('.nxm-card'); if (card) set(card, b.dataset.nxsz); return; }
        b = e.target.closest && e.target.closest('#hdLayout'); if (b) return toggle();
        b = e.target.closest && e.target.closest('[data-nxl]');
        if (b) { if (b.dataset.nxl === 'reset') reset(); else toggle(false); }
    }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && edit && !e.target.closest('input, textarea, select')) toggle(false); });
    // 9.1: Sprache gewechselt → Schalter und Leiste neu aufbauen (Beschriftungen kommen aus t())
    new MutationObserver(function () {
        document.querySelectorAll('.nxm-sz').forEach(function (n) { n.remove(); });
        if (edit) { showBar(false); showBar(true); }
        M.refresh();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    window.nxLayout = { toggle: toggle, get editing() { return edit; }, sizes: function () { return sizes; } };
    M.refresh();
})();
