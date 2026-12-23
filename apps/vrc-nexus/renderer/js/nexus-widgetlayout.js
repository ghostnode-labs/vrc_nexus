/* VRC Nexus 9.4 – gemeinsames Widget-Layout mit der GhostNode-Webseite (Format „ghostnode-widget-layout“, Version 1).
 * Beschreibung: docs/widget-layout-format.md (gleiche Datei im Webseiten-Repo, dort inc/core/widgetlayout.php mit denselben Regeln).
 * Nur die Anordnung: Widget-Kennung, Größe S/M/L/XL, ausgeblendet – nie Inhalte (Notizen, Links, Countdown …) oder Konto-Daten.
 * Strenge Prüfung: ein Fehler → die ganze Datei wird abgelehnt. Läuft im Fenster (window.NexusWidgetLayout + Knöpfe auf der Startseite)
 * und in Node (module.exports) – die Tests nutzen dieselbe Datei. */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m; else root.NexusWidgetLayout = m;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const FORMAT = 'ghostnode-widget-layout', MAX_ITEMS = 60, MAX_BYTES = 16384, SIZES = ['s', 'm', 'l', 'xl'];
    /** gemeinsame Kennung → Startseiten-Widget der App */
    const SHARED_APP = { clock: 'clock', notes: 'notes', market: 'market', links: 'links', friends: 'friends', events: 'events', notifs: 'notifs', today: 'today', news: 'pulse' };
    const ID_RX = /^(?:(?:web|app):)?[a-z][a-z0-9_-]{0,31}$/, PAGE_RX = /^[a-z0-9][a-z0-9:_-]{0,39}$/;
    const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const fail = m => { throw new Error('Layout-Datei abgelehnt: ' + m); };

    function validate(j) {
        if (!isObj(j)) fail('kein Objekt');
        for (const k of Object.keys(j)) if (!['format', 'version', 'columns', 'page', 'items'].includes(k)) fail('unbekanntes Feld „' + String(k).slice(0, 30) + '“');
        if (j.format !== FORMAT) fail('falsches Format');
        if (j.version !== 1) fail('nur Version 1 wird unterstützt');
        if (j.columns !== 4) fail('columns muss 4 sein');
        const out = { format: FORMAT, version: 1, columns: 4 };
        if ('page' in j) { if (typeof j.page !== 'string' || !PAGE_RX.test(j.page)) fail('page ungültig'); out.page = j.page; }
        if (!Array.isArray(j.items)) fail('items fehlt');
        if (j.items.length > MAX_ITEMS) fail('höchstens ' + MAX_ITEMS + ' Einträge');
        const seen = new Set();
        out.items = j.items.map((it, i) => {
            const n = 'Eintrag ' + (i + 1) + ': ';
            if (!isObj(it)) fail(n + 'kein Objekt');
            for (const k of Object.keys(it)) if (!['id', 'size', 'hidden'].includes(k)) fail(n + 'unbekanntes Feld');
            const hidden = 'hidden' in it ? it.hidden : false;
            if (typeof it.id !== 'string' || !ID_RX.test(it.id)) fail(n + 'id ungültig');
            if (seen.has(it.id)) fail(n + 'id doppelt');
            if (typeof it.size !== 'string' || !SIZES.includes(it.size)) fail(n + 'size muss s, m, l oder xl sein');
            if (typeof hidden !== 'boolean') fail(n + 'hidden muss true/false sein');
            seen.add(it.id);
            return { id: it.id, size: it.size, hidden };
        });
        return out;
    }
    function parse(text) {
        text = String(text == null ? '' : text);
        if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('Layout-Datei zu groß (höchstens 16 KB).');
        let j; try { j = JSON.parse(text); } catch (e) { throw new Error('Keine gültige Layout-Datei (JSON).'); }
        return validate(j);
    }
    /** App-Schlüssel → gemeinsame Kennung (oder „app:<schlüssel>“) */
    const appId = k => { const s = Object.keys(SHARED_APP).find(x => SHARED_APP[x] === k); return s || 'app:' + k; };
    /** gemeinsame Kennung → App-Schlüssel (null = gehört der Webseite / unbekannt) */
    const appKey = id => SHARED_APP[id] || (id.indexOf('app:') === 0 ? id.slice(4) : null);
    const toSize = s => (s === 'x' ? 'xl' : SIZES.includes(s) ? s : 'm');   // App speichert „x“ für XL
    const fromSize = s => (s === 'xl' ? 'x' : s);

    /** Startseiten-Anordnung der App ([{ k, s, min }]) → Layout-Datei. Nur Kennung, Größe – „ausgeblendet“ gibt es in der App nicht (nicht auf der Seite = nicht in der Datei). */
    function fromApp(layout, page) {
        const seen = new Set(), items = [];
        for (const l of Array.isArray(layout) ? layout : []) {
            if (!l || typeof l.k !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(l.k)) continue;
            const id = appId(l.k); if (seen.has(id)) continue; seen.add(id);
            items.push({ id, size: toSize(l.s), hidden: false });
            if (items.length >= MAX_ITEMS) break;
        }
        const doc = { format: FORMAT, version: 1, columns: 4, items };
        if (page && PAGE_RX.test(page)) doc.page = page;
        return validate(doc);
    }
    /** Layout-Datei → Startseiten-Anordnung. meta(k) liefert die erlaubten Größen des Widgets („smlx“) oder null (gibt es hier nicht).
     *  Ausgeblendete und unbekannte Widgets werden übersprungen; Größen auf das Erlaubte gekürzt. → { layout, skipped } */
    function toApp(doc, meta) {
        doc = validate(doc);
        const layout = [], used = new Set(); let skipped = 0;
        for (const it of doc.items) {
            const k = appKey(it.id), allowed = k && meta(k);
            if (!k || !allowed || used.has(k) || it.hidden) { skipped++; continue; }
            used.add(k);
            let z = fromSize(it.size);
            if (!allowed.includes(z)) z = ['x', 'l', 'm', 's'].slice(['x', 'l', 'm', 's'].indexOf(z)).find(y => allowed.includes(y)) || allowed[0];
            layout.push({ k, s: z, min: false });
        }
        return { layout, skipped };
    }
    const api = { FORMAT, SHARED_APP, validate, parse, fromApp, toApp, appId, appKey };

    // ---------- Fenster: Knöpfe „⇄ Layout“ in der Startseiten-Bearbeitung (nexus-home.js stellt NexusHome.layoutGet/layoutSet bereit) ----------
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
        const UI = () => window.NexusUI, H = () => window.NexusHome;
        const toast = (m, bad) => { const u = UI(); if (u && u.toast) u.toast(m, bad); };
        const T = s => (window.t ? window.t(s) : s);
        document.addEventListener('click', e => {
            const b = e.target.closest && e.target.closest('[data-wlx]');
            if (!b || !H() || !H().layoutGet) return;
            const cur = H().layoutGet();
            if (b.dataset.wlx === 'export') {
                const text = JSON.stringify(fromApp(cur.layout, 'home:' + cur.tab), null, 2);
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
                a.download = 'ghostnode-widget-layout_' + cur.tab + '.json';
                document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                toast(T('Layout exportiert – nur Anordnung, keine Inhalte.'));
            } else if (b.dataset.wlx === 'import') {
                const inp = document.getElementById('wlxFile'); if (inp) inp.click();
            }
        });
        document.addEventListener('change', e => {
            const inp = e.target; if (!inp || inp.id !== 'wlxFile' || !inp.files || !inp.files[0] || !H() || !H().layoutSet) return;
            const f = inp.files[0]; inp.value = '';
            if (f.size > MAX_BYTES) return toast(T('Layout-Datei zu groß (höchstens 16 KB).'), true);
            f.text().then(async txt => {
                const r = toApp(parse(txt), H().layoutMeta);
                if (!r.layout.length) throw new Error(T('Kein Widget der Datei gibt es in der App.'));
                if (!(await window.UI.confirmAsk(T('Anordnung dieses Tabs durch die Datei ersetzen?') + ' (' + r.layout.length + ' Widgets' + (r.skipped ? ', ' + r.skipped + ' übersprungen' : '') + ')'))) return;
                H().layoutSet(r.layout);
                toast(T('Layout übernommen.') + (r.skipped ? ' ' + r.skipped + ' ' + T('Widgets gibt es nur auf der Webseite oder sie waren ausgeblendet.') : ''));
            }).catch(er => toast('\uE01E ' + er.message, true));
        });
    }
    return api;
});
