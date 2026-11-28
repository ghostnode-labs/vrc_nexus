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
     * Mauerwerk-Raster (Masonry) – eigene kleine Umsetzung ohne Abhängigkeit.
     * Karten-Raster mit mehreren Spalten strecken bei CSS-Grid jede Zeile auf die höchste Karte → große Lücken
     * unter kürzeren Karten. Hier bekommt das Raster feine Zeilen (4 px, Klasse „nxm-on“), und jede Karte
     * belegt per grid-row-end: span N genau so viele Zeilen, wie sie hoch ist. Karten rutschen dadurch in jeder
     * Spalte nach oben; die Reihenfolge bleibt – nur wenn eine Karte über mehrere Spalten geht, dürfen
     * spätere Karten die Lücke darüber füllen („dense“), sonst bliebe dort Leerraum.
     * Einspaltig (Handy) wird nichts verändert. Elemente mit grid-column: 1 / -1 bleiben volle Breite.
     */
    var ROW = 4, ON = 'nxm-on';
    /*
     * 8.6 GRUNDREGEL – 4er-Raster: jedes Mauerwerk hat 4 gleich breite Spalten (schmal: 2, Handy: 1), jede Kachel hat
     * eine von vier Größen: S = 1 Spalte, M = 2 (Standard), L = 3, XL = 4 (ganze Inhaltsbreite).
     * Größe setzen: Klasse sz-s / sz-m / sz-l / sz-xl (oder data-sz="s|m|l|xl"); Kacheln mit grid-column: 1 / -1
     * (z. B. .ns-wide) gelten als XL. Freie Plätze rechts werden immer aufgefüllt („dense“).
     */
    var SIZES = { s: 1, m: 2, l: 3, xl: 4 }, sizeOf = new WeakMap();
    /** 9.1: automatisch erkannte Stapel (Klasse nxm-auto): Kopfzeilen/Werkzeugleisten (keine Karten) gehen über die ganze Breite */
    var AUTO = 'nxm-auto';
    var isAuto = function (c) { return !!c && c.classList.contains(AUTO); };
    function isCard(k) { var c = k.parentElement; return !isAuto(c) || k.matches(CARDS); }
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
    var BOXES = [CONTAINERS, '.nx-masonry'].filter(Boolean).join(',');
    var known = new Set(), gaps = new WeakMap(), touched = new WeakSet(), seen = new WeakSet();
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
    function off(c) {
        if (!c.classList.contains(ON)) return;
        c.classList.remove(ON, 'nxm-dense', 'nxm-c1', 'nxm-c2', 'nxm-c4');
        for (var i = 0; i < c.children.length; i++) { var k = c.children[i]; if (touched.has(k)) { k.style.gridRowEnd = ''; k.style.gridColumn = ''; touched.delete(k); } }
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
    function layout(c) {
        var i;
        if (!c.isConnected) { known.delete(c); return; }
        if (!c.getClientRects().length) return;                       // versteckt – später, wenn sichtbar (ResizeObserver)
        var cs = getComputedStyle(c);
        if (!/grid/.test(cs.display) || /column/.test(cs.gridAutoFlow)) { off(c); return; }
        if ((!c.classList.contains(ON) && tracks(cs) < 2) || c.children.length < 2) { off(c); return; }
        if (window.nxMasonry && window.nxMasonry.decorate) window.nxMasonry.decorate(c);   // 9.0: gemerkte Größen + Größenwahl im Bearbeiten-Modus
        for (i = 0; i < c.children.length; i++) sizeFor(c.children[i]);   // Größe merken, bevor eigene Spalten gesetzt werden
        if (!c.classList.contains(ON)) { gaps.set(c, parseFloat(cs.rowGap) || 0); c.classList.add(ON); }
        var cols = colsFor(c);
        ['nxm-c1', 'nxm-c2', 'nxm-c4'].forEach(function (x) { c.classList.toggle(x, x === 'nxm-c' + cols); });
        for (i = 0; i < c.children.length; i++) { var ch = c.children[i], sp = 'span ' + Math.min(cols, sizeFor(ch)); if (ch.style.gridColumn !== sp) ch.style.gridColumn = sp; touched.add(ch); }
        cs = getComputedStyle(c);
        var gap = gaps.get(c) || 0, list = [], wide = true, k, kc, tw = parseFloat(cs.gridTemplateColumns.replace(/\[[^\]]*\]/g, ' ').trim()) || 1e9;
        for (i = 0; i < c.children.length; i++) {
            k = c.children[i];
            if (!seen.has(k)) { seen.add(k); ro.observe(k); }
            if (!k.getClientRects().length) continue;                 // ausgeblendet
            kc = getComputedStyle(k);
            if (kc.position === 'absolute' || kc.position === 'fixed') continue;
            if (!touched.has(k) && (k.style.gridRow || kc.gridRowStart !== 'auto' || kc.gridRowEnd !== 'auto')) continue;   // feste Zeile vom Layout – nicht anfassen
            var kr = k.getBoundingClientRect();
            void tw;                                                    // 8.6: immer „dense“ – freie Plätze werden aufgefüllt
            list.push([k, kr.height + (parseFloat(kc.marginTop) || 0) + (parseFloat(kc.marginBottom) || 0)]);
        }
        // Karten über mehrere Spalten (z. B. grid-column: 1 / -1) würden über sich Lücken lassen → spätere Karten dürfen sie füllen
        if (c.classList.contains('nxm-dense') !== wide) c.classList.toggle('nxm-dense', wide);
        for (i = 0; i < list.length; i++) {                           // erst alles messen, dann schreiben (kein Layout-Flattern)
            var cur = parseInt(String(list[i][0].style.gridRowEnd).replace('span ', ''), 10) || 0;
            if (cur && Math.abs(list[i][1] - cur * ROW) < 0.5) continue;  // füllt genau ihre Fläche (height: 100 %) → nicht hochschaukeln
            var v = 'span ' + Math.max(1, Math.ceil((list[i][1] + gap) / ROW));
            if (list[i][0].style.gridRowEnd !== v) list[i][0].style.gridRowEnd = v;
            touched.add(list[i][0]);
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
    /** 8.6: Nachprüfung – liegt eine Karte über ihre Fläche hinaus (z. B. Inhalt nach dem Messen geändert, Aufklappen,
     *  Schriften/Bilder später geladen), wird das Raster sofort neu berechnet → keine Überlappungen und keine Lücken */
    function verify(c) {
        if (!c.isConnected || !c.classList.contains(ON)) return;
        for (var i = 0; i < c.children.length; i++) {
            var k = c.children[i];
            if (!touched.has(k) || !k.getClientRects().length) continue;
            var span = parseInt(String(k.style.gridRowEnd).replace('span ', ''), 10) || 0, kc = getComputedStyle(k);
            var h = k.getBoundingClientRect().height + (parseFloat(kc.marginTop) || 0) + (parseFloat(kc.marginBottom) || 0);
            if (span && Math.abs(h - span * ROW) < 0.5) continue;      // füllt genau ihre Fläche (height: 100 %) → nicht hochschaukeln
            var need = Math.ceil((h + (gaps.get(c) || 0)) / ROW);
            if (need !== span) { k.style.gridRowEnd = 'span ' + Math.max(1, need); }
        }
        xscroll(c);
    }
    var checkT = 0;
    function run() {
        raf = 0;
        if (full) { full = false; scan(); }
        var l = Array.from(dirty); dirty.clear();
        for (var i = 0; i < l.length; i++) layout(l[i]);
        clearTimeout(checkT);
        checkT = setTimeout(function () { known.forEach(verify); }, 250);
    }
    function queue(c) { if (c) dirty.add(c); else full = true; if (!raf) raf = requestAnimationFrame(run); }
    var ro = new ResizeObserver(function (es) {
        for (var i = 0; i < es.length; i++) { var t = es[i].target; queue(known.has(t) ? t : (t.parentElement && known.has(t.parentElement) ? t.parentElement : null)); }
    });
    new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (m.type === 'childList' || !(m.target.classList && m.target.classList.contains(ON) && m.attributeName === 'class')) { queue(); return; } }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
    window.addEventListener('load', function () { queue(); });
    // 8.6: Auf-/Zuklappen (<details>), nachgeladene Bilder und Schriften → neu berechnen
    document.addEventListener('toggle', function () { queue(); }, true);
    document.addEventListener('load', function (e) { if (e.target && e.target.tagName === 'IMG') queue(); }, true);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { queue(); });
    /** von außen: Raster sofort neu berechnen (z. B. nach eigenem Umsortieren) */
    window.nxMasonry = { refresh: function () { queue(); }, ROW: ROW, size: sizeFor, isCard: isCard, decorate: null };   // decorate: setzt nexus-layout.js
    queue();
})();
