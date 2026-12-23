'use strict';
/* 9.0 – Layout bearbeiten: Kachel-Größe (S/M/L/XL) auf jeder Seite selbst festlegen und merken.
 * Im Bearbeiten-Modus zeigt jede Bereichskarte oben eine Leiste (Griff ⠿ zum Verschieben + vier Größen-Knöpfe); die Wahl liegt in den
 * App-Einstellungen (ui.card_sizes = { seite: { kachel: 's|m|l|xl', '@order:<raster>': [kacheln …], '@cols:<liste>': '1'…'4' } })
 * und überschreibt die Standard-Klasse sz-*. Das Mauerwerk (nexus-masonry.js) kürzt zu große Wahl bei schmalem Fenster (2 Spalten)
 * bzw. auf dem Handy (1 Spalte) automatisch.
 * 9.1: – Größen-Wahl nur an echten Bereichskarten. Listen gleichartiger Einträge (News, Orte, Werkzeug-Abschnitte, Alerts …) bekommen
 *        stattdessen EINE Wahl „Spalten: 1 · 2 · 3 · 4“ für die ganze Liste.
 *      – Bereichskarten per Ziehen umsortieren (Maus/Stift sofort, Touch: lange drücken), Platzhalter zeigt den Zielplatz, das Raster
 *        packt sofort neu. Tastatur: Griff fokussieren → Pfeiltasten (vor/zurück), Ansage für Screenreader. Reihenfolge je Seite gemerkt.
 *      – Kopfzeile bekommt erst beim Scrollen eine dezente Unschärfe (Klasse vx-head-stuck).
 * 9.4: – Bereichskarten ausblenden (👁, '@hide:<raster>': [kacheln …]); im Bearbeiten-Modus bleiben sie gestrichelt sichtbar, sonst fehlen sie
 *        ganz (das Raster packt ohne Lücke). Nie auf 🔞-Seiten und nie Karten mit Panik/Stopp – Sicherheits-Schalter bleiben immer erreichbar.
 *      – Benannte Layouts, Teilen als Datei und Vorschau (nexus-workspace.js) über nxLayout.replaceAll / preview. */
(function () {
    var M = window.nxMasonry, UI = window.NexusUI;
    if (!M || !UI) return;
    var LET = ['s', 'm', 'l', 'xl'], NAMES = { s: 'klein', m: 'mittel', l: 'groß', xl: 'ganze Breite' };
    var t = function (s) { return window.t ? window.t(s) : s; };
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var sizes = clean((window.VRCX && window.VRCX.ui || {})['ui.card_sizes']), edit = false, saveT = 0, bar = null, live = null, drag = null, previewing = null;
    /** 9.4: 🔞-Seiten (Schlüssel) und Sicherheits-Schalter – dort lässt sich nichts ausblenden */
    var ADULT = /nsfw|links18|adult|lust|toy/, SAFETY = '[class*="panic"], [id*="anic"], [class*="ns-stop"], [data-safe], [data-stop]';
    function canHide(card, page) { return !!page && !ADULT.test(page) && !card.closest('[data-pane="nsfw"]') && !(card.matches(SAFETY) || card.querySelector(SAFETY)); }
    function clean(o) { var r = {}; if (!o || typeof o !== 'object') return r; Object.keys(o).forEach(function (p) { if (o[p] && typeof o[p] === 'object' && !Array.isArray(o[p])) r[p] = Object.assign({}, o[p]); }); return r; }
    function slug(s) { return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
    /** Navigationsleisten mit Unterseiten innerhalb eines Reiters (aktiver Eintrag = Teil des Seiten-Schlüssels) */
    var NAVS = ['#ncSub', '#nfView', '#galKinds', '#hmTabs', '.pl-tabs', '#worldKinds', '#avatarKinds', '#searchKinds', '#favKinds', '.tg-sub', '#cmtSub', '.ns-sub', '.rc-bar > .chips:first-child'];
    function viewOf(pane) {
        var r = [], i, n, on, k, sb = pane.hidden ? null : document.getElementById('subNav');
        for (i = 0; i < NAVS.length; i++) {
            if (NAVS[i] === '#cmtSub') continue;   // 9.2: Community-Unterseite kommt aus cmtSub (siehe pageOf) – die Leiste selbst wandert je nach Menü (links/oben)
            n = pane.querySelector(NAVS[i]) || (sb && sb.querySelector(NAVS[i])); if (!n) continue;   // 9.2: Menü links holt Unterreiter in die Leiste oben – gleicher Schlüssel wie bei Menü oben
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
        if (pane.dataset.pane === 'community') sub = UI.store.get('cmtSub', '') || sub;   // 9.2: Menü oben ändert nur cmtSub (Reiter-Knöpfe), Menü links auch tabSub → eine Quelle
        return slug(pane.dataset.pane) + (sub ? ':' + slug(sub) : '') + (pane.dataset.pane === 'settings' ? ':' + slug(UI.store.get('setTab', '')) : '') + (v ? '#' + v : '');
    }
    /** 9.2: ältere Schlüssel auf den einheitlichen abbilden (nichts geht verloren, vorhandene Wahl der neuen Seite gewinnt):
     *  Community mit Menü oben hieß „community:<Menü-Unterseite>#<Reiter>“ → „community:<Reiter>“. */
    function migrate() {
        var ch = false;
        Object.keys(sizes).forEach(function (k) {
            var m = /^community:[^#]*#([a-z0-9-]+)$/.exec(k); if (!m) return;
            var nk = 'community:' + m[1], tgt = sizes[nk] = sizes[nk] || {};
            Object.keys(sizes[k]).forEach(function (x) { if (!(x in tgt)) { tgt[x] = sizes[k][x]; ch = true; } });
        });
        return ch;
    }
    /** Menü links: Spiel/Benachrichtigungen hatten keinen Ansichts-Teil im Schlüssel („client“ statt „client#sub“) → beim ersten Besuch der Ansicht übernehmen */
    function legacy(page) {
        var i = page.indexOf('#'); if (sizes[page] || i < 0) return;
        var base = page.slice(0, i); if (!/^(client|notifs)(:|$)/.test(base) || !sizes[base]) return;
        sizes[page] = Object.assign({}, sizes[base]); persist();
    }
    function orig(el) { return window.NexusI18n && window.NexusI18n.orig ? window.NexusI18n.orig(el) : el.textContent; }
    function heading(card) { return card.querySelector('h1,h2,h3,h4,h5,legend,summary'); }
    /** stabiler Kachel-Schlüssel: data-card, id, Überschrift (deutscher Originaltext, sprachunabhängig), sonst ursprüngliche Position */
    function keyOf(card, i, used) {
        var k = slug(card.dataset.card) || slug(card.id);
        if (!k) { var h = heading(card); k = h ? slug(String(orig(h)).replace(/\([^)]*\)/g, '').replace(/\d+/g, '')) : ''; }   // Zahlen/Klammern (Zähler) weglassen → Schlüssel bleibt stabil
        if (!k) k = 'n' + i;
        var base = k, n = 2; while (used[k]) k = base + '-' + n++;
        used[k] = 1;
        return k;
    }
    var aux = function (k) { return /^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName) || k.classList.contains('nxm-ph') || k.classList.contains('nxm-cols'); };
    /** Kinder eines Rasters mit Schlüssel; Schlüssel und ursprüngliche Position (data-nxo) hängen nicht von der aktuellen Reihenfolge ab */
    function cards(c) {
        var arr = [], i, max = -1;
        for (i = 0; i < c.children.length; i++) { var k = c.children[i]; if (aux(k)) continue; arr.push(k); if (k.dataset.nxo) max = Math.max(max, +k.dataset.nxo); }
        arr.forEach(function (k, j) { if (!k.dataset.nxo) k.dataset.nxo = String(max < 0 ? j : ++max); });
        var used = {}, key = new Map();
        arr.slice().sort(function (a, b) { return a.dataset.nxo - b.dataset.nxo; }).forEach(function (k) { key.set(k, keyOf(k, +k.dataset.nxo, used)); });
        return arr.map(function (k) { return [k, key.get(k)]; });
    }
    function contKey(c) { var cl = typeof c.className === 'string' ? c.className.split(/\s+/).filter(function (x) { return x && !/^(nxm-|nx-masonry$)/.test(x); })[0] : ''; return slug(c.id || c.dataset.card || cl) || 'raster'; }
    var isCardEl = function (k) { return !M.isCard || M.isCard(k); };
    function switcher(card) {
        var s = document.createElement('span'), h = heading(card), name = h ? h.textContent.trim().slice(0, 60) : '';
        s.className = 'nxm-sz'; s.setAttribute('role', 'group'); s.setAttribute('aria-label', t('Kachel-Größe'));
        s.innerHTML = '<button type="button" class="nxm-drag" aria-label="' + esc(t('Verschieben') + (name ? ': ' + name : '')) + '" title="' + esc(t('Ziehen zum Verschieben – oder Pfeiltasten')) + '" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown">⠿</button>'
            + LET.map(function (l) { return '<button type="button" data-nxsz="' + l + '" aria-label="' + t('Größe') + ' ' + l.toUpperCase() + ' (' + t(NAMES[l]) + ')" title="' + t(NAMES[l]) + '">' + l.toUpperCase() + '</button>'; }).join('')
            + (canHide(card, pageOf(card.parentElement)) ? '<button type="button" class="nxm-hide" data-nxhide="1" aria-pressed="false" aria-label="' + esc(t('Ausblenden') + (name ? ': ' + name : '')) + '" title="' + esc(t('Ausblenden / einblenden')) + '">\uE032</button>' : '');
        return s;
    }
    function mark(card) {
        var cur = card.dataset.usz || LET[Math.min(4, Math.max(1, M.size(card))) - 1];
        var bs = card.querySelectorAll(':scope > .nxm-sz [data-nxsz]');
        for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].dataset.nxsz === cur ? 'true' : 'false');
        var hb = card.querySelector(':scope > .nxm-sz [data-nxhide]');
        if (hb) { var on = card.classList.contains('nxm-hid'); hb.setAttribute('aria-pressed', on ? 'true' : 'false'); hb.textContent = on ? '\uE033' : '\uE032'; }
    }
    /** gemerkte Reihenfolge anwenden (nur Bereichskarten; Kopfzeilen/Werkzeugleisten bleiben an ihrem Platz) */
    function applyOrder(c, l, order) {
        if (!Array.isArray(order) || !order.length || drag) return false;
        var cs = l.filter(function (x) { return isCardEl(x[0]); });
        var rank = function (x) { var i = order.indexOf(x[1]); return i < 0 ? 1e6 + (+x[0].dataset.nxo || 0) : i; };
        var want = cs.slice().sort(function (a, b) { return rank(a) - rank(b); });
        if (want.every(function (x, i) { return x === cs[i]; })) return false;
        restack(c, cs.map(function (x) { return x[0]; }), want.map(function (x) { return x[0]; }));
        return true;
    }
    /** Karten in den Plätzen „slots“ (aktuelle Reihenfolge) durch „want“ ersetzen, alles andere bleibt, wo es ist */
    function restack(c, slots, want) {
        var j = 0, seq = Array.from(c.children).map(function (k) { return slots.indexOf(k) >= 0 ? want[j++] : k; });
        var fa = document.activeElement;
        seq.forEach(function (k) { c.appendChild(k); });
        if (fa && fa !== document.activeElement && fa.isConnected) fa.focus({ preventScroll: true });
    }
    function colsBar(c) {
        var d = document.createElement('div');
        d.className = 'nxm-cols nxm-full'; d.setAttribute('role', 'group'); d.setAttribute('aria-label', t('Spalten dieser Liste'));
        d.innerHTML = '<b>' + esc(t('Spalten:')) + '</b><span>' + [1, 2, 3, 4].map(function (n) { return '<button type="button" data-nxcol="' + n + '" aria-label="' + esc(n + ' ' + t(n === 1 ? 'Spalte' : 'Spalten')) + '">' + n + '</button>'; }).join('') + '</span><small></small>';
        void c;
        return d;
    }
    function markCols(c, b) {
        var want = String(c.dataset.ucols || M.listDef(c)), cap = M.listCols(c), bs = b.querySelectorAll('[data-nxcol]');
        for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].dataset.nxcol === want ? 'true' : 'false');
        var note = +want > cap ? t('Fenster zu schmal – gerade höchstens') + ' ' + cap : t('Gilt für die ganze Liste, wird je Seite gemerkt.');
        var sm = b.querySelector('small'); if (sm && sm.textContent !== note) sm.textContent = note;
    }
    /** vom Mauerwerk aufgerufen, bevor es die Größen liest */
    M.decorate = function (c) {
        var page = pageOf(c), l = cards(c), i; if (page) legacy(page);
        var mine = (page && sizes[page]) || {};
        if (M.isList && M.isList(c)) {   // 9.1: Liste → eine Spaltenwahl, keine Schalter an den Einträgen
            var v = mine['@cols:' + contKey(c)];
            if (v && /^[1-4]$/.test(v)) { if (c.dataset.ucols !== v) c.dataset.ucols = v; } else if (c.dataset.ucols) delete c.dataset.ucols;
            for (i = 0; i < l.length; i++) { var ps0 = l[i][0].querySelector(':scope > .nxm-sz'); if (ps0) { ps0.remove(); l[i][0].classList.remove('nxm-card', 'nxm-swabs'); } }
            var cb = c.querySelector(':scope > .nxm-cols');
            if (edit && page) { if (!cb) { cb = colsBar(c); c.insertBefore(cb, c.firstChild); } markCols(c, cb); }
            else if (cb) cb.remove();
            return;
        }
        var cb2 = c.querySelector(':scope > .nxm-cols'); if (cb2) cb2.remove();
        if (applyOrder(c, l, mine['@order:' + contKey(c)])) l = cards(c);
        var hid = mine['@hide:' + contKey(c)] || [];
        for (i = 0; i < l.length; i++) {
            var card = l[i][0], sv = mine[l[i][1]];
            var h0 = isCardEl(card) && hid.indexOf(l[i][1]) >= 0 && canHide(card, page);
            if (h0 !== card.classList.contains('nxm-hid')) card.classList.toggle('nxm-hid', h0);
            if (!isCardEl(card)) { var ps = card.querySelector(':scope > .nxm-sz'); if (ps) { ps.remove(); card.classList.remove('nxm-card', 'nxm-swabs'); } continue; }   // Kopfzeilen/Werkzeugleisten in automatischen Stapeln sind keine Kacheln
            if (sv && LET.indexOf(sv) >= 0) { if (card.dataset.usz !== sv) card.dataset.usz = sv; } else if (card.dataset.usz) delete card.dataset.usz;
            if (card.dataset.nxk !== l[i][1]) card.dataset.nxk = l[i][1];
            var sw = card.querySelector(':scope > .nxm-sz');
            if (edit && page) {
                if (!sw) {
                    var cs = getComputedStyle(card), row = (cs.display === 'flex' || cs.display === 'inline-flex') && !/column/.test(cs.flexDirection) || /grid/.test(cs.display);
                    card.classList.add('nxm-card'); card.classList.toggle('nxm-swabs', row);
                    card.insertBefore(switcher(card), card.firstChild);
                }
                mark(card);
            } else if (sw) { sw.remove(); card.classList.remove('nxm-card', 'nxm-swabs'); }
        }
    };
    function persist() {
        if (previewing) return;   // 9.4: Vorschau eines Layouts wird nie gespeichert
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            UI.api('tools_settings_save', { data: JSON.stringify({ 'ui.card_sizes': sizes }) }).then(function (r) {
                if (r && r.settings && window.VRCX && window.VRCX.ui) window.VRCX.ui['ui.card_sizes'] = r.settings['ui.card_sizes'];
            }).catch(function (e) { UI.toast(e.message, true); });
        }, 250);
    }
    if (migrate()) persist();
    function activePane() { return document.querySelector('.vx-tab:not([hidden])'); }
    function activePage() { var p = activePane(); return p ? pageOf(p) : ''; }
    function set(card, v) {
        var c = card.parentElement, page = c && pageOf(c); if (!page || !card.dataset.nxk) return;
        (sizes[page] = sizes[page] || {})[card.dataset.nxk] = v;
        card.dataset.usz = v; mark(card); M.refresh(true); persist();
    }
    function setCols(c, n) {
        var page = pageOf(c); if (!page) return;
        (sizes[page] = sizes[page] || {})['@cols:' + contKey(c)] = String(n);
        c.dataset.ucols = String(n); M.refresh(true); persist();
        say(t('Spalten:') + ' ' + M.listCols(c));
    }
    /** 9.4: Bereichskarte aus-/einblenden (gemerkt je Seite und Raster) */
    function toggleHide(card) {
        var c = card.parentElement, page = c && pageOf(c); if (!page || !card.dataset.nxk || !canHide(card, page)) return;
        var m = sizes[page] = sizes[page] || {}, k = '@hide:' + contKey(c), l = (m[k] || []).filter(function (x) { return x !== card.dataset.nxk; });
        var on = !card.classList.contains('nxm-hid');
        if (on) l.push(card.dataset.nxk);
        if (l.length) m[k] = l; else delete m[k];
        card.classList.toggle('nxm-hid', on); mark(card); M.refresh(true); persist();
        say((on ? t('Ausgeblendet:') : t('Eingeblendet:')) + ' „' + nameOf(card) + '“');
    }
    function saveOrder(c) {
        var page = pageOf(c); if (!page) return;
        (sizes[page] = sizes[page] || {})['@order:' + contKey(c)] = cards(c).filter(function (x) { return isCardEl(x[0]) && x[0].classList.contains('nxm-card'); }).map(function (x) { return x[1]; });
        persist();
    }
    function reset() {
        var p = activePage(), pane = activePane(); if (!p || !pane) return;
        delete sizes[p];
        pane.querySelectorAll('[data-usz]').forEach(function (k) { delete k.dataset.usz; });
        pane.querySelectorAll('[data-ucols]').forEach(function (k) { delete k.dataset.ucols; });
        pane.querySelectorAll('.nxm-hid').forEach(function (k) { k.classList.remove('nxm-hid'); });
        pane.querySelectorAll('.nxm-on').forEach(function (c) {   // ursprüngliche Reihenfolge wiederherstellen
            var l = cards(c).filter(function (x) { return isCardEl(x[0]); }).map(function (x) { return x[0]; });
            var want = l.slice().sort(function (a, b) { return a.dataset.nxo - b.dataset.nxo; });
            if (want.some(function (k, i) { return k !== l[i]; })) restack(c, l, want);
        });
        M.refresh(true); persist(); UI.toast(t('Layout dieser Seite zurückgesetzt (Größen, Reihenfolge, Spalten).'));
        setTimeout(function () { document.querySelectorAll('.vx-tab:not([hidden]) .nxm-card').forEach(mark); }, 60);
    }
    // ---------- Ansage für Screenreader ----------
    function say(msg) {
        if (!live) { live = document.createElement('div'); live.className = 'nxm-live'; live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status'); document.body.appendChild(live); }
        live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30);
    }
    function nameOf(card) { var h = heading(card); return h ? h.textContent.trim().slice(0, 60) : (card.dataset.nxk || ''); }
    function siblings(c) { return cards(c).map(function (x) { return x[0]; }).filter(function (k) { return isCardEl(k) && k.classList.contains('nxm-card'); }); }
    function announcePos(card) { var l = siblings(card.parentElement); say(t('Verschoben:') + ' „' + nameOf(card) + '“ – ' + t('Position') + ' ' + (l.indexOf(card) + 1) + ' / ' + l.length); }
    // ---------- Tastatur: Griff fokussieren → Pfeiltasten ----------
    function moveBy(card, dir) {
        var c = card.parentElement, l = siblings(c), i = l.indexOf(card), tg = l[i + dir];
        if (!tg) { say(dir < 0 ? t('Schon ganz vorn.') : t('Schon ganz hinten.')); return; }
        var h = card.querySelector(':scope > .nxm-sz .nxm-drag');
        c.insertBefore(card, dir < 0 ? tg : tg.nextSibling);
        if (h) h.focus({ preventScroll: false });
        saveOrder(c); M.refresh(true); announcePos(card);   // erst merken, dann packen (sonst stellt die gemerkte alte Reihenfolge zurück)
        if (h) h.scrollIntoView({ block: 'nearest' });
    }
    // ---------- Ziehen (Maus/Stift sofort, Touch nach langem Drücken) ----------
    function startDrag(card, x, y) {
        var c = card.parentElement, r = card.getBoundingClientRect();
        var ph = document.createElement('div');
        ph.className = 'nxm-ph'; ph.setAttribute('aria-hidden', 'true');
        ph.dataset.usz = card.dataset.usz || LET[Math.min(4, Math.max(1, M.size(card))) - 1];
        ph.style.height = r.height + 'px';
        drag = { card: card, c: c, ph: ph, dx: x - r.left, dy: y - r.top, next: card.nextElementSibling, last: null };
        c.insertBefore(ph, card);
        card.classList.add('nxm-dragging');
        card.style.left = r.left + 'px'; card.style.top = r.top + 'px'; card.style.width = r.width + 'px';
        document.body.classList.add('nxm-dragmode');
        M.refresh(true);
        say(t('Ziehen:') + ' „' + nameOf(card) + '“');
    }
    function moveDrag(x, y) {
        var d = drag; if (!d) return;
        d.card.style.left = (x - d.dx) + 'px'; d.card.style.top = (y - d.dy) + 'px';
        if (y < 70) window.scrollBy(0, -16); else if (y > window.innerHeight - 90) window.scrollBy(0, 16);
        var el = document.elementFromPoint(x, y), tg = el && el.closest ? el.closest('.nxm-on > *') : null;
        while (tg && tg.parentElement !== d.c) tg = tg.parentElement && tg.parentElement.closest('.nxm-on > *');
        if (!tg || tg === d.ph || tg === d.card || !isCardEl(tg) || aux(tg)) { if (tg === d.ph) d.last = null; return; }
        if (tg === d.last) return;                                    // erst ein neues Ziel verschiebt wieder (kein Hin-und-her-Springen)
        d.last = tg;
        if (d.ph.compareDocumentPosition(tg) & Node.DOCUMENT_POSITION_FOLLOWING) d.c.insertBefore(d.ph, tg.nextSibling);
        else d.c.insertBefore(d.ph, tg);
        M.refresh(true);
    }
    function endDrag(commit) {
        var d = drag; if (!d) return;
        drag = null;
        d.card.classList.remove('nxm-dragging');
        d.card.style.left = ''; d.card.style.top = ''; d.card.style.width = '';
        document.body.classList.remove('nxm-dragmode');
        if (commit && d.ph.parentElement === d.c) d.c.insertBefore(d.card, d.ph);
        else if (d.next && d.next.parentElement === d.c) d.c.insertBefore(d.card, d.next === d.ph ? d.ph.nextSibling : d.next);
        d.ph.remove();
        if (commit) saveOrder(d.c);
        M.refresh(true);
        if (commit) announcePos(d.card); else say(t('Verschieben abgebrochen.'));
        var h = d.card.querySelector(':scope > .nxm-sz .nxm-drag'); if (h) h.focus({ preventScroll: true });
    }
    document.addEventListener('pointerdown', function (e) {
        var h = e.target.closest && e.target.closest('.nxm-drag'); if (!h || !edit || e.button > 0) return;
        var card = h.closest('.nxm-card'); if (!card || !card.parentElement) return;
        e.preventDefault();
        var sx = e.clientX, sy = e.clientY, started = false, pid = e.pointerId, touch = e.pointerType === 'touch', timer = 0;
        try { h.setPointerCapture(pid); } catch (er) { /* egal */ }
        if (touch) timer = setTimeout(function () { started = true; startDrag(card, sx, sy); if (navigator.vibrate) navigator.vibrate(10); }, 350);
        function mv(ev) {
            if (ev.pointerId !== pid) return;
            if (!started) {
                if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < (touch ? 10 : 4)) return;
                if (touch) { clearTimeout(timer); done(); return; }
                started = true; startDrag(card, sx, sy);
            }
            moveDrag(ev.clientX, ev.clientY);
        }
        function up(ev) { if (ev.pointerId !== pid) return; clearTimeout(timer); done(); if (started) endDrag(ev.type === 'pointerup'); }
        function done() { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); }
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    }, true);
    function barH() { if (bar) document.documentElement.style.setProperty('--nxm-bar-h', Math.ceil(bar.getBoundingClientRect().height) + 'px'); }
    var barRO = 'ResizeObserver' in window ? new ResizeObserver(barH) : null;
    function showBar(on) {
        if (!on) { if (bar) { if (barRO) barRO.unobserve(bar); bar.remove(); bar = null; } return; }
        bar = document.createElement('div');
        bar.className = 'nxm-editbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', t('Layout bearbeiten'));
        bar.innerHTML = '<span>' + esc(t('Layout bearbeiten: Bereichskarten mit S · M · L · XL in der Größe ändern und am Griff ⠿ verschieben (Touch: lange drücken, Tastatur: Pfeiltasten); bei Listen die Spaltenzahl wählen. Wird je Seite gemerkt.')) + '</span>'
            + (window.NexusWorkspace ? '<button type="button" class="btn btn-sm" data-nxl="layouts">' + esc(t('Layouts …')) + '</button>' : '')
            + '<button type="button" class="btn btn-sm" data-nxl="reset">' + esc(t('Zurücksetzen')) + '</button><button type="button" class="btn btn-sm" data-nxl="done">' + esc(t('Fertig')) + '</button>';
        document.body.appendChild(bar);
        barH(); if (barRO) barRO.observe(bar);
    }
    function toggle(on) {
        edit = on === undefined ? !edit : !!on;
        if (!edit && drag) endDrag(false);
        document.body.classList.toggle('nxm-editing', edit);
        var b = document.getElementById('hdLayout'); if (b) { b.classList.toggle('active', edit); b.setAttribute('aria-pressed', edit ? 'true' : 'false'); }
        showBar(edit);
        if (window.NexusHome && window.NexusHome.edit) window.NexusHome.edit(edit);   // Startseite: eigene Widget-Größen (S/M/L/XL) im selben Modus
        M.refresh(true);
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-nxsz]');
        if (b) { e.preventDefault(); e.stopPropagation(); var card = b.closest('.nxm-card'); if (card) set(card, b.dataset.nxsz); return; }
        b = e.target.closest && e.target.closest('.nxm-cols [data-nxcol]');
        if (b) { e.preventDefault(); e.stopPropagation(); var lc = b.closest('.nxm-cols').parentElement; if (lc) setCols(lc, +b.dataset.nxcol); return; }
        b = e.target.closest && e.target.closest('.nxm-drag'); if (b) { e.preventDefault(); e.stopPropagation(); return; }
        b = e.target.closest && e.target.closest('#hdLayout'); if (b) return toggle();
        b = e.target.closest && e.target.closest('[data-nxl]');
        if (b) { if (b.dataset.nxl === 'reset') reset(); else if (b.dataset.nxl === 'layouts') { if (window.NexusWorkspace) window.NexusWorkspace.layouts(); } else toggle(false); return; }
        b = e.target.closest && e.target.closest('.nxm-sz [data-nxhide]');
        if (b) { e.preventDefault(); e.stopPropagation(); var hc = b.closest('.nxm-card'); if (hc) toggleHide(hc); }
    }, true);
    document.addEventListener('keydown', function (e) {
        if (drag && e.key === 'Escape') { e.preventDefault(); endDrag(false); return; }
        var h = e.target.closest && e.target.closest('.nxm-drag');
        if (h && edit) {
            var dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
            if (dir) { e.preventDefault(); var card = h.closest('.nxm-card'); if (card) moveBy(card, dir); return; }
        }
        if (e.key === 'Escape' && edit && !e.target.closest('input, textarea, select')) toggle(false);
    });
    // 9.1: Sprache gewechselt → Schalter und Leiste neu aufbauen (Beschriftungen kommen aus t())
    new MutationObserver(function () {
        document.querySelectorAll('.nxm-sz, .nxm-cols').forEach(function (n) { if (n.parentElement) n.parentElement.classList.remove('nxm-card', 'nxm-swabs'); n.remove(); });
        if (edit) { showBar(false); showBar(true); }
        M.refresh();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    // 9.1: Kopfzeile – erst wenn Inhalt darunter durchläuft, dezente Unschärfe (sonst frei auf dem Seitenhintergrund)
    var head = document.querySelector('.vx-head');
    function stuck() { if (head) head.classList.toggle('vx-head-stuck', (window.scrollY || document.documentElement.scrollTop) > 2); }
    window.addEventListener('scroll', stuck, { passive: true }); stuck();
    /** 9.4: ursprüngliche Reihenfolge überall dort wiederherstellen, wo keine eigene gemerkt ist (nach Vorschau/Übernehmen eines Layouts) */
    function natural() {
        document.querySelectorAll('.nxm-on').forEach(function (c) {
            var page = pageOf(c); if (!page || (sizes[page] && sizes[page]['@order:' + contKey(c)])) return;
            var l = cards(c).filter(function (x) { return isCardEl(x[0]); }).map(function (x) { return x[0]; });
            var want = l.slice().sort(function (a, b) { return a.dataset.nxo - b.dataset.nxo; });
            if (want.some(function (k, i) { return k !== l[i]; })) restack(c, l, want);
        });
    }
    /** 9.4: alle Seiten-Layouts auf einmal ersetzen (benanntes Layout, Import, „alles zurücksetzen“) – save=false: schon im Backend gespeichert */
    function replaceAll(next, save) {
        sizes = clean(next);
        document.querySelectorAll('[data-usz]').forEach(function (k) { delete k.dataset.usz; });
        document.querySelectorAll('[data-ucols]').forEach(function (k) { delete k.dataset.ucols; });
        natural(); M.refresh(true); natural(); M.refresh(true);
        if (window.VRCX && window.VRCX.ui && !previewing) window.VRCX.ui['ui.card_sizes'] = JSON.parse(JSON.stringify(sizes));
        if (save) persist();
    }
    /** 9.4: Vorschau – Layout nur anzeigen (nichts speichern); end(true) behält den Stand für das Übernehmen, end(false) stellt zurück */
    function preview(pages, mode) {
        if (!previewing) previewing = JSON.parse(JSON.stringify(sizes));
        var base = {}, old = previewing;
        Object.keys(old).forEach(function (p) { if (mode === 'merge' || ADULT.test(p)) base[p] = old[p]; });
        Object.keys(pages || {}).forEach(function (p) { if (!ADULT.test(p)) base[p] = pages[p]; });
        replaceAll(base, false);
    }
    function endPreview(keep, saved) { var old = previewing; if (!old) return; previewing = null; replaceAll(keep && saved ? saved : old, false); }
    window.nxLayout = { toggle: toggle, get editing() { return edit; }, sizes: function () { return sizes; }, move: moveBy, replaceAll: replaceAll, preview: preview, endPreview: endPreview, get previewing() { return !!previewing; }, page: activePage };
    M.refresh();
})();
