'use strict';
// Mauerwerk-Raster für alle Karten-Raster der Oberfläche (Desktop, Web-Nexus und Android bündeln dieselbe Datei).
(function () {
    if (!('ResizeObserver' in window) || !('MutationObserver' in window)) return;
    /** Raster, die immer als Mauerwerk laufen (Karten unterschiedlicher Höhe) */
    var CONTAINERS = '.nc-grid, .rc-grid, .vx-cols, .sh-grid, .sb-evgrid, .sb-cfg, .sp, .pl-list, .pl-mkgrid, .vx-inst, .nw-grid, .cl-grid';
    /** Karten: ist ihr Elternelement ein mehrspaltiges Grid, wird es automatisch zum Mauerwerk */
    var CARDS = '.nc-card, .nw-card, .nx-panel, .panel, .vx-sec, .set-sec, .nx-sec, .loc-inst, [data-card]';
    /** nie anfassen: Start-Seite (eigenes Mauerwerk), Kalender/Tabellen-artige Raster, gleich hohe Kacheln, Formulare */
    var SKIP = '.hm-grid, .dy-grid, .vx-kpis, .nc-kpis, .sh-kpis, .cl-kpis, .rc-kpis, .perf-grid, .nx-form, .cl-form, .tg-games, .tg-badges, .vx-grid, .nx-tiles, .vx-menu';
    /*
     * 9.1 – Listen gleichartiger Einträge (News, Feeds, Orte, Werkzeug-Abschnitte, Alerts …): keine Größe je Eintrag, sondern EINE
     * Spaltenzahl (1–4) für die ganze Liste. [Selektor, Standard-Spalten]; Renderer können auch data-nxcols="n" setzen.
     * Einträge mit Klasse nxm-full (z. B. „Private Welt“) gehen immer über die ganze Breite.
     */
    var LISTS = [['#locBox', 1], ['.pl-list', 2], ['#toolsBox', 2], ['.sb-evgrid', 2], ['.cl-grid', 2], ['.pl-mkgrid', 2]];
    /*
     * Mauerwerk-Raster (Masonry) – eigene kleine Umsetzung ohne Abhängigkeit.
     * 9.1: Jede Karte wird ausdrücklich platziert (grid-column: x / span s; grid-row: y / span h) statt per CSS-„dense“:
     * Spalten der Reihe nach füllen, jede Karte kommt an die Stelle, an der ihre Spalten am weitesten oben frei sind
     * („kürzeste Spalte“). So bleibt neben einer L-Karte keine Spalte leer, und Karten können sich nie überlappen – die
     * Höhen werden vor dem Platzieren bei der endgültigen Breite gemessen. Zeilen sind 1 px hoch (sehr lange Seiten: gröber),
     * zwischen allen Karten liegt immer genau der Abstand --nxm-gap (12 px).
     * Jede Karte hat einen ResizeObserver: ändert sich ihre Höhe (Inhalt nachgeladen, Bilder, Schriften, Aufklappen,
     * Layout-Modus …), wird ihr Raster sofort neu gepackt.
     */
    var ROW = 1, ON = 'nxm-on', MAXROWS = 9000;
    /*
     * 8.6 GRUNDREGEL – 4er-Raster: jedes Mauerwerk hat 4 gleich breite Spalten (schmal: 2, Handy: 1), jede Kachel hat
     * eine von vier Größen: S = 1 Spalte, M = 2 (Standard), L = 3, XL = 4 (ganze Inhaltsbreite).
     * Größe setzen: Klasse sz-s / sz-m / sz-l / sz-xl (oder data-sz="s|m|l|xl"); Kacheln mit grid-column: 1 / -1
     * (z. B. .ns-wide) gelten als XL.
     */
    var SIZES = { s: 1, m: 2, l: 3, xl: 4 }, sizeOf = new WeakMap();
    /** 9.1: automatisch erkannte Stapel (Klasse nxm-auto): Kopfzeilen/Werkzeugleisten (keine Karten) gehen über die ganze Breite */
    var AUTO = 'nxm-auto';
    var isAuto = function (c) { return !!c && c.classList.contains(AUTO); };
    function listDef(c) {
        if (!c || c.nodeType !== 1) return 0;
        if (c.dataset.nxcols) return Math.max(1, Math.min(4, parseInt(c.dataset.nxcols, 10) || 0)) || 0;
        for (var i = 0; i < LISTS.length; i++) if (c.matches(LISTS[i][0])) return LISTS[i][1];
        return 0;
    }
    function isList(c) { return listDef(c) > 0; }
    function isCard(k) { var c = k.parentElement; if (isList(c)) return false; return !isAuto(c) || k.matches(CARDS); }   // Listen-Einträge sind keine Bereichskarten
    function isItem(k) { var c = k.parentElement; return isList(c) && !k.classList.contains('nxm-full') && (!isAuto(c) || k.matches(CARDS) || c.matches(CONTAINERS)); }
    /** breiter Inhalt (Tabellen, Zeitleisten, Karten-Raster …) → Standardgröße XL statt M, damit nichts gequetscht wird */
    var WIDE = 'table, .vx-tl, .dy-grid, .vx-heat, .vx-grid, .vx-cards, .nx-list, .perf-charts, .perf-grid, .cm-post, .nc-pane, svg[viewBox]';
    function sizeFor(k) {
        var z = 0, u = k.dataset && SIZES[k.dataset.usz];
        if (u) return u;                                              // 9.0: eigene Wahl des Nutzers (Layout bearbeiten) schlägt die Standardgröße
        var m = /(?:^|\s)sz-(s|m|l|xl)(?:\s|$)/.exec(typeof k.className === 'string' ? k.className : '');
        if (m) return SIZES[m[1]];                                    // Klasse/Attribut immer frisch lesen (kann später gesetzt werden)
        if (k.dataset && SIZES[k.dataset.sz]) return SIZES[k.dataset.sz];
        if (isAuto(k.parentElement)) return !k.matches(CARDS) ? 4 : (k.querySelector(WIDE) ? 4 : 2);
        if (sizeOf.has(k)) return sizeOf.get(k);
        { var kc = getComputedStyle(k); z = (kc.gridColumnEnd === '-1' || /^span (?:[4-9]|\d\d)/.test(kc.gridColumnEnd)) ? 4 : 2; }
        sizeOf.set(k, z);
        return z;
    }
    function colsFor(c) { var w = c.getBoundingClientRect().width; return w >= 980 ? 4 : w >= 520 ? 2 : 1; }
    /** Spaltenzahl einer Liste: eigene Wahl (data-ucols, Layout-Modus) oder Standard, begrenzt durch die Breite (schmal 2, Handy 1) */
    function listCols(c) { var want = parseInt(c.dataset.ucols, 10) || listDef(c) || 2; return Math.max(1, Math.min(colsFor(c), want)); }
    var BOXES = [CONTAINERS, '.nx-masonry'].filter(Boolean).join(',');
    var known = new Set(), touched = new WeakSet(), seen = new WeakSet(), placed = new WeakMap();
    var dirty = new Set(), full = false, raf = 0;
    var tracks = function (cs) { return cs.gridTemplateColumns.replace(/\[[^\]]*\]/g, ' ').trim().split(/\s+/).filter(function (t) { return parseFloat(t) > 0; }).length; };
    var skip = function (el) { return SKIP && el.matches(SKIP); };
    var inCard = function (c) {   // liegt der Stapel in einer Karte eines Mauerwerks? (dann bleibt er normaler Karteninhalt)
        for (var a = c.parentElement && c.parentElement.closest(CARDS); a; a = a.parentElement && a.parentElement.closest(CARDS)) {
            var pa = a.parentElement; if (pa && (pa.classList.contains(ON) || isAuto(pa))) return true;
        }
        return false;
    };
    /** 9.1: Stapel aus ≥ 2 Karten in einer Seite (Block-Container) werden automatisch zum Mauerwerk; mit data-nxm="off" ausnehmen */
    function autoOK(c) {
        if (!c.isConnected || !c.closest('.vx-tab') || c.closest('[data-nxm="off"]') || skip(c)) return false;
        if (!isAuto(c)) {
            var cs = getComputedStyle(c);
            if (!(cs.display === 'block' || cs.display === 'flow-root' || (cs.display === 'flex' && /column/.test(cs.flexDirection)))) return false;
        }
        var n = 0; for (var i = 0; i < c.children.length && n < 2; i++) if (c.children[i].matches(CARDS)) n++;
        return n >= 2 && !inCard(c);
    }
    function clear(k) { k.style.gridRow = ''; k.style.gridColumn = ''; k.style.gridRowEnd = ''; placed.delete(k); }
    function off(c) {
        if (!c.classList.contains(ON)) return;
        c.classList.remove(ON, 'nxm-dense', 'nxm-c1', 'nxm-c2', 'nxm-c3', 'nxm-c4', 'nxm-list');
        c.style.gridAutoRows = ''; c.style.gridTemplateRows = '';
        for (var i = 0; i < c.children.length; i++) { var k = c.children[i]; if (touched.has(k)) { clear(k); touched.delete(k); } }
    }
    /** 9.1: Sicherheitsnetz – ragt der Inhalt einer Kachel seitlich über sie hinaus (z. B. Tabelle in einer kleinen Kachel), scrollt nur diese Kachel waagerecht
     *  (Klasse nxm-xs); passt wieder alles, verschwindet die Klasse. So wird nie etwas abgeschnitten oder ragt in die Nachbarkachel. */
    function xscroll(c) {
        for (var i = 0; i < c.children.length; i++) {
            var k = c.children[i]; if (!touched.has(k) || !k.getClientRects().length) continue;
            var over = k.scrollWidth > k.clientWidth + 1;
            if (over !== k.classList.contains('nxm-xs')) k.classList.toggle('nxm-xs', over);
        }
    }
    function gapOf(c) { var v = parseFloat(getComputedStyle(c).getPropertyValue('--nxm-gap')); return isNaN(v) ? 12 : v; }
    /** Außenhöhe einer Karte (Rahmen + Außenabstand), unabhängig von transform-Animationen */
    function outer(k, kc) { return Math.max(k.offsetHeight, k.getBoundingClientRect().height) + (parseFloat(kc.marginTop) || 0) + (parseFloat(kc.marginBottom) || 0); }
    function layout(c) {
        var i, k, kc;
        if (!c.isConnected) { known.delete(c); return; }
        if (!c.getClientRects().length) return;                       // versteckt – später, wenn sichtbar (ResizeObserver)
        var cs = getComputedStyle(c);
        if (!/grid/.test(cs.display) || /column/.test(cs.gridAutoFlow)) { off(c); return; }
        if ((!c.classList.contains(ON) && tracks(cs) < 2 && !isList(c)) || c.children.length < 2) { off(c); return; }
        // 9.9.4: Unterbehälter mit display: contents (z. B. .sp-main auf „VR-Bewegung“) – deren Karten sind Enkel, die Masonry nicht platziert;
        // sonst bekämen sie 1-px-Zeilen und lägen übereinander. Solche Raster bleiben normale Raster (Zeilen so hoch wie der Inhalt).
        for (i = 0; i < c.children.length; i++) if (getComputedStyle(c.children[i]).display === 'contents') { off(c); return; }
        if (window.nxMasonry && window.nxMasonry.decorate) window.nxMasonry.decorate(c);   // 9.0: gemerkte Größen/Reihenfolge + Schalter im Bearbeiten-Modus
        var list = isList(c);
        for (i = 0; i < c.children.length; i++) if (!list) sizeFor(c.children[i]);   // Größe merken, bevor eigene Spalten gesetzt werden
        if (!c.classList.contains(ON)) c.classList.add(ON);
        c.classList.toggle('nxm-list', list);
        var cols = list ? listCols(c) : colsFor(c), gap = gapOf(c);
        ['nxm-c1', 'nxm-c2', 'nxm-c3', 'nxm-c4'].forEach(function (x) { c.classList.toggle(x, x === 'nxm-c' + cols); });
        // 1) Breite setzen (nur Spaltenzahl), 2) Höhen messen, 3) platzieren – erst alles messen, dann schreiben
        var items = [];
        for (i = 0; i < c.children.length; i++) {
            k = c.children[i];
            if (!seen.has(k)) { seen.add(k); ro.observe(k); }
            if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(k.tagName)) continue;
            kc = getComputedStyle(k);
            if (kc.display === 'none' || kc.position === 'absolute' || kc.position === 'fixed') continue;
            if (!touched.has(k) && (k.style.gridRow || kc.gridRowStart !== 'auto' || kc.gridRowEnd !== 'auto')) continue;   // feste Zeile vom Layout – nicht anfassen
            var s = list ? (isItem(k) ? 1 : cols) : Math.min(cols, sizeFor(k));
            var w = 'span ' + s;
            if (k.style.gridColumn !== w && !(placed.get(k) && placed.get(k).s === s)) k.style.gridColumn = w;
            touched.add(k);
            items.push([k, s, kc]);
        }
        var hs = items.map(function (it) { return it[0].getClientRects().length ? outer(it[0], it[2]) : 0; });
        var total = 0; for (i = 0; i < hs.length; i++) total += hs[i] + gap;
        var row = Math.max(ROW, Math.ceil(total / cols / MAXROWS) || 1);   // sehr lange Seiten: gröbere Zeilen (Browser-Grenze für Rasterzeilen)
        if (c.style.gridAutoRows !== row + 'px') c.style.gridAutoRows = row + 'px';
        // dichtes Packen: jede Karte an die oberste freie Stelle, an der ihre Spalten für ihre ganze Höhe frei sind (füllt auch Lücken
        // neben breiten Karten, z. B. die freie Spalte neben einer L-Karte); bei gleicher Höhe die linkeste Stelle
        var rects = [], ys = [0], floor = 0;   // floor: Kopfzeilen/Werkzeugleisten (keine Karten, ganze Breite) sind Trenner – nichts rutscht über sie
        var free = function (x0, x1, y0, y1) { for (var r = 0; r < rects.length; r++) { var q = rects[r]; if (q[0] < x1 && x0 < q[1] && q[2] < y1 && y0 < q[3]) return false; } return true; };
        for (i = 0; i < items.length; i++) {
            k = items[i][0]; var sp = items[i][1], h = hs[i];
            if (!h) { if (k.style.gridRow) k.style.gridRow = ''; continue; }
            var span = Math.max(1, Math.ceil((h + gap) / row)), best = -1, bestY = Infinity;
            ys.sort(function (a, b2) { return a - b2; });
            for (var yi = 0; yi < ys.length && best < 0; yi++) {
                if (ys[yi] < floor) continue;
                for (var x = 0; x + sp <= cols; x++) if (free(x, x + sp, ys[yi], ys[yi] + span)) { best = x; bestY = ys[yi]; break; }
            }
            if (best < 0) { best = 0; bestY = Math.max(floor, ys[ys.length - 1]); }
            var gc = (best + 1) + ' / span ' + sp, gr = (bestY + 1) + ' / span ' + span;
            if (k.style.gridColumn !== gc) k.style.gridColumn = gc;
            if (k.style.gridRow !== gr) k.style.gridRow = gr;
            placed.set(k, { s: sp, h: h, row: row });
            rects.push([best, best + sp, bestY, bestY + span]);
            if (sp === cols && !isCard(k) && !isItem(k)) { floor = bestY + span; for (var r2 = 0; r2 < rects.length; r2++) floor = Math.max(floor, rects[r2][3]); if (ys.indexOf(floor) < 0) ys.push(floor); }
            if (ys.indexOf(bestY + span) < 0) ys.push(bestY + span);
        }
        xscroll(c);
    }
    function scan() {
        var found = new Set(), i, l;
        if (BOXES) { l = document.querySelectorAll(BOXES); for (i = 0; i < l.length; i++) found.add(l[i]); }
        if (CARDS) { l = document.querySelectorAll(CARDS); for (i = 0; i < l.length; i++) if (l[i].parentElement) found.add(l[i].parentElement); }
        found.forEach(function (c) {                                   // 9.1: Block-Stapel von Karten automatisch zum Mauerwerk machen (und wieder zurück, wenn sie keiner mehr sind)
            var a = isAuto(c);
            if (!a && !c.classList.contains('nx-masonry') && autoOK(c)) { c.classList.add('nx-masonry', AUTO); }
            else if (a && !autoOK(c)) { off(c); c.classList.remove('nx-masonry', AUTO); known.delete(c); }
        });
        known.forEach(function (c) {
            if (isAuto(c) && !autoOK(c)) { off(c); c.classList.remove('nx-masonry', AUTO); known.delete(c); }
            else if (!isAuto(c) && inCard(c)) { off(c); known.delete(c); }
        });
        found.forEach(function (c) {
            if (known.has(c) || skip(c) || inCard(c)) return;               // 9.1: Raster in der Kachel eines Mauerwerks bleiben normaler Karteninhalt (kein Mauerwerk im Mauerwerk)
            if (CARDS && !(BOXES && c.matches(BOXES)) && !/grid/.test(getComputedStyle(c).display)) return;
            known.add(c); ro.observe(c);
        });
        known.forEach(function (c) { dirty.add(c); });
    }
    /** Nachprüfung: stimmt eine gemessene Höhe nicht mehr (Inhalt nach dem Messen geändert, Bilder/Schriften später geladen …),
     *  wird das ganze Raster neu gepackt → keine Überlappungen und keine Lücken */
    function stale(c) {
        if (!c.isConnected || !c.classList.contains(ON)) return false;
        for (var i = 0; i < c.children.length; i++) {
            var k = c.children[i], pl = placed.get(k);
            if (!pl) { if (touched.has(k) && k.getClientRects().length && getComputedStyle(k).position !== 'fixed') return true; continue; }
            if (Math.abs(outer(k, getComputedStyle(k)) - pl.h) > 0.5) return true;
        }
        return false;
    }
    var checkT = 0;
    function run() {
        raf = 0;
        if (full) { full = false; scan(); }
        var l = Array.from(dirty); dirty.clear();
        for (var i = 0; i < l.length; i++) layout(l[i]);
        clearTimeout(checkT);
        checkT = setTimeout(function () { known.forEach(function (c) { if (stale(c)) queue(c); }); }, 250);
    }
    function queue(c) { if (c) dirty.add(c); else full = true; if (!raf) raf = requestAnimationFrame(run); }
    var ro = new ResizeObserver(function (es) {
        for (var i = 0; i < es.length; i++) {
            var t = es[i].target;
            if (known.has(t)) { queue(t); continue; }
            var pa = t.parentElement;
            if (pa && known.has(pa)) { var pl = placed.get(t); if (!pl || Math.abs(outer(t, getComputedStyle(t)) - pl.h) > 0.5) queue(pa); }   // nur echte Höhenänderung → kein Hochschaukeln
            else queue(null);
        }
    });
    new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) {
            var m = ms[i];
            if (m.type === 'attributes' && m.attributeName === 'class' && typeof m.target.className === 'string') {   // nur eigene Klassen (nxm-*) geändert → nichts zu tun
                var strip = function (v) { return String(v || '').split(/\s+/).filter(function (x) { return x && !/^nxm-/.test(x); }).sort().join(' '); };
                if (strip(m.oldValue) === strip(m.target.className)) continue;
            }
            queue(); return;
        }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'hidden', 'open'] });
    window.addEventListener('load', function () { queue(); });
    window.addEventListener('resize', function () { queue(); });
    // 8.6: Auf-/Zuklappen (<details>), nachgeladene Bilder und Schriften → neu berechnen
    document.addEventListener('toggle', function () { queue(); }, true);
    document.addEventListener('load', function (e) { if (e.target && e.target.tagName === 'IMG') queue(); }, true);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { queue(); });
    /** von außen: Raster sofort neu berechnen (z. B. nach eigenem Umsortieren); now=true rechnet sofort (synchron) */
    window.nxMasonry = { refresh: function (now) { queue(); if (now) { cancelAnimationFrame(raf); run(); } }, ROW: ROW, size: sizeFor, isCard: isCard, isList: isList, listDef: listDef, listCols: listCols, decorate: null };   // decorate: setzt nexus-layout.js
    queue();
})();
