'use strict';
/* VRC Nexus 9.4 – Arbeitsbereiche (Spielen · Streamen · Bauen · Moderieren · Alle) und geteilte Layouts. Eigene Umsetzung (GhostNode Labs).
 *
 * Arbeitsbereich = welche Hauptmenü-Einträge in welcher Reihenfolge zu sehen sind, welche Seite beim Wechsel öffnet und welche
 * Widgets auf der Startseite angeheftet sind (erster Tab „📌 …“). Wahl oben in der linken Leiste (bzw. im Handy-Menü), Tastatur:
 * Strg+Umschalt+W wechselt der Reihe nach. Welcher Bereich aktiv ist, merkt sich jedes Gerät (localStorage); die Definitionen
 * (eigene + bearbeitete eingebaute) liegen in den App-Einstellungen (ui.workspaces, geprüft in backend/layouts.js).
 * Die Einträge werden nur umsortiert und mit Klasse nxw-off ausgeblendet – nie eingeblendet: 🔞- und Admin-Einträge folgen immer
 * ihren eigenen Sperren (Verified 18+ + Freischaltung, Panik), stehen in keinem Bereich und bleiben, wie sie sind.
 *
 * Layouts (Kachel-Größen/Reihenfolge/Spalten/ausgeblendet aller Seiten): unter Namen speichern, als Datei teilen (ohne Kennungen,
 * ohne 18+), Import nur nach strenger Prüfung im Backend, mit Vorschau vor dem Übernehmen, alles zurücksetzen.
 * CSP: kein Inline-Code, alle Klicks per Delegation. */
(function () {
    const UI = window.NexusUI, menu = document.getElementById('tabs');
    if (!UI || !menu) return;
    const MOBILE = document.body.classList.contains('mobile');
    const T = s => (window.t ? window.t(s) : s);
    const esc = UI.esc, $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const toast = (m, bad) => UI.toast(m, bad);
    const GATED = /nsfw|admin|links18|adult/;
    const ui = () => (window.VRCX && window.VRCX.ui) || {};

    // ---------- Daten ----------
    let builtin = UI.store.get('wsBuiltin', null);   // zuletzt vom Backend gelieferte eingebaute Bereiche (sofort beim Start nutzbar)
    if (!Array.isArray(builtin)) builtin = [];
    let custom = ((ui()['ui.workspaces'] || {}).list || []).slice();
    let active = UI.store.get('workspace', 'all');
    const list = () => {
        const out = builtin.map(b => Object.assign({ builtin: true }, b, custom.find(c => c.id === b.id) || {}, { edited: custom.some(c => c.id === b.id) }));
        return out.concat(custom.filter(c => !builtin.some(b => b.id === c.id)));
    };
    const ALL = { id: 'all', icon: '🗂', name: 'Alle', menu: [], start: '', home: [] };
    const find = id => (id === 'all' ? ALL : list().find(w => w.id === id)) || null;
    const label = w => (w.builtin || w.id === 'all' ? T(w.name) : w.name);

    // ---------- Menü ----------
    const isMov = x => x.nodeType === 1 && (x.matches('.vx-tabbtn, .vx-mgroup, .vx-msec, .vx-tools-sub'));
    const isEntry = x => x.matches('.vx-tabbtn, .vx-mgroup');
    const keyOf = x => x.dataset.ws || ((x.dataset.tab || '') + (x.dataset.msub ? ':' + x.dataset.msub : ''));
    const gated = x => x.classList.contains('ns-tab') || x.classList.contains('ad-tab') || GATED.test(keyOf(x));
    const avail = x => !gated(x) && !x.hidden && !(MOBILE && x.classList.contains('nc-pc-only'));
    let order = 0;
    const mov = () => Array.from(menu.children).filter(isMov);
    mov().forEach(x => { x.dataset.nxwo = String(order++); });
    const end = document.createComment('nxw-end');
    { const l = mov(); const last = l[l.length - 1]; if (last) menu.insertBefore(end, last.nextSibling); else menu.appendChild(end); }
    const entries = () => mov().filter(isEntry);

    function applyMenu(ws) {
        const l = mov(), orig = l.slice().sort((a, b) => (+a.dataset.nxwo || 0) - (+b.dataset.nxwo || 0));
        let want;
        if (ws.id === 'all') { want = orig; orig.forEach(x => x.classList.remove('nxw-off')); }
        else {
            const used = new Set(), pick = [];
            for (const k of ws.menu) { const x = orig.find(e => isEntry(e) && !used.has(e) && keyOf(e) === k && !gated(e)); if (x) { used.add(x); pick.push(x); } }
            const keep = orig.filter(x => isEntry(x) && gated(x));   // 🔞/Admin: ihre Sperre entscheidet – Arbeitsbereich ändert daran nichts
            keep.forEach(x => used.add(x));
            const rest = orig.filter(x => !used.has(x));
            pick.concat(keep).forEach(x => x.classList.remove('nxw-off'));
            rest.forEach(x => x.classList.add('nxw-off'));
            want = pick.concat(keep, rest);
        }
        if (want.some((x, i) => x !== l[i])) { const fa = document.activeElement; want.forEach(x => menu.insertBefore(x, end)); if (fa && fa.isConnected && fa !== document.activeElement) fa.focus({ preventScroll: true }); }
        document.body.classList.toggle('nxw-on', ws.id !== 'all');
        document.body.dataset.nxw = ws.id;
    }
    /** ist die Seite (Reiter) über einen sichtbaren Menü-Eintrag erreichbar? */
    function reachable(tab) {
        return $$('[data-tab="' + tab + '"]', menu).some(b => {
            const top = b.parentElement === menu ? b : b.closest('.vx-tools-sub') ? menu.querySelector(':scope > [data-tab="tools"]') : b.closest('.vx-mgroup');
            return top && top.parentElement === menu && !top.classList.contains('nxw-off') && !top.hidden;
        });
    }
    function goStart(ws) {
        const m = /^([a-z0-9]+)(?::([a-z0-9-]+))?$/.exec(ws.start || '');
        if (m && !GATED.test(m[1]) && $$('[data-tab="' + m[1] + '"]', menu).some(b => !b.hidden && !(MOBILE && b.classList.contains('nc-pc-only')))) return UI.tab(m[1], m[2] || '');
        const first = entries().find(x => !x.classList.contains('nxw-off') && !x.hidden && avail(x));
        if (first) { const b = first.matches('[data-tab]') ? first : first.querySelector('.vx-mdrop [data-tab]:not([hidden])'); if (b) UI.tab(b.dataset.tab, b.dataset.msub || ''); }
    }

    // ---------- Umschalten ----------
    const bars = new Set();
    function apply(id, how) {
        const ws = find(id) || ALL;
        active = ws.id;
        if (how !== 'boot') UI.store.set('workspace', active);   // boot: gemerkter Bereich noch unbekannt (eingebaute Bereiche kommen gleich) – Wahl nicht überschreiben
        applyMenu(ws);
        if (window.NexusHome && window.NexusHome.pin) window.NexusHome.pin(ws.id === 'all' ? null : ws, how === 'switch');
        if (how === 'switch') { if (ws.id !== 'all') goStart(ws); toast(T('Arbeitsbereich:') + ' ' + ws.icon + ' ' + label(ws)); }
        else if (how === 'init' && ws.id !== 'all' && ws.start) {
            const cur = UI.store.get('tab', 'home');
            if (!(ui()['ui.start_tab'] === 'last' || !ui()['ui.start_tab']) || !reachable(cur)) goStart(ws);
        }
        bars.forEach(b => { if (!b.isConnected) bars.delete(b); else fill(b); });
        if (UI.subnav) UI.subnav();
    }
    function cycle() { const l = [ALL].concat(list()), i = l.findIndex(w => w.id === active); apply(l[(i + 1) % l.length].id, 'switch'); }
    let uid = 0;
    function fill(el) {
        if (!el.dataset.nxwid) el.dataset.nxwid = String(++uid);
        const id = 'nxwSel' + el.dataset.nxwid, l = [ALL].concat(list());
        const opts = l.map(w => '<option value="' + esc(w.id) + '"' + (w.id === active ? ' selected' : '') + '>' + esc(w.icon + ' ' + label(w)) + '</option>').join('');
        const sel = el.querySelector('select');
        if (sel && sel.dataset.sig === opts) { sel.value = active; return; }
        el.innerHTML = '<label class="nxw-lab" for="' + id + '">' + esc(T('Arbeitsbereich')) + '</label>'
            + '<div class="nxw-row"><select id="' + id + '" class="nxw-sel" data-nxwsel="1" aria-keyshortcuts="Control+Shift+W" title="' + esc(T('Arbeitsbereich wechseln (Strg+Umschalt+W)')) + '">' + opts + '</select>'
            + '<button type="button" class="nxw-edit" data-nxw="edit" aria-label="' + esc(T('Arbeitsbereiche bearbeiten')) + '" title="' + esc(T('Arbeitsbereiche bearbeiten')) + '">✎</button></div>';
        el.querySelector('select').dataset.sig = opts;
    }
    function mount(el) { bars.add(el); fill(el); }
    const bar = document.createElement('div');
    bar.className = 'nxw-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', T('Arbeitsbereich'));
    { const brand = menu.querySelector('.vx-sidebrand'); menu.insertBefore(bar, brand ? brand.nextSibling : menu.firstChild); }
    mount(bar);

    document.addEventListener('change', e => {
        const s = e.target.closest && e.target.closest('[data-nxwsel]'); if (!s) return;
        if (s.closest('.m-sheet')) document.body.classList.remove('m-menu');   // Handy: Menü schließen, die neue Seite zeigen
        apply(s.value, 'switch');
    });
    document.addEventListener('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== 'KeyW') return;
        const um = document.getElementById('userModal'); if (um && !um.hidden) return;
        e.preventDefault(); cycle();
    });

    // ---------- Editor ----------
    let draft = null;   // Arbeitsbereich in Bearbeitung
    const rid = () => { const a = new Uint8Array(6); crypto.getRandomValues(a); return 'c-' + Array.from(a, x => (x % 36).toString(36)).join(''); };
    const entryLabel = x => { const em = x.matches('.vx-mgroup') ? x.querySelector('.vx-mtop em') : x.querySelector('em'); const ic = (x.matches('.vx-mgroup') ? x.querySelector('.vx-mtop > span') : x.querySelector('span')) || {}; return ((ic.textContent || '') + ' ' + (em ? em.textContent : x.textContent)).trim(); };
    const candidates = () => entries().filter(avail).map(x => ({ k: keyOf(x), l: entryLabel(x) })).filter((e, i, a) => e.k && a.findIndex(y => y.k === e.k) === i);
    const startOpts = () => {
        const seen = new Set(), out = [];
        $$('[data-tab]', menu).forEach(b => {
            const k = b.dataset.tab + (b.dataset.msub ? ':' + b.dataset.msub : '');
            if (seen.has(k) || b.hidden || GATED.test(k) || b.classList.contains('ns-tab') || b.classList.contains('ad-tab') || (MOBILE && b.classList.contains('nc-pc-only'))) return;
            seen.add(k); out.push({ k, l: entryLabel(b) });
        });
        return out;
    };
    function saveCustom(next, msg) {
        return UI.api('layout_ws_save', { data: JSON.stringify({ v: 1, list: next }) }).then(r => {
            custom = (r.workspaces && r.workspaces.list) || [];
            if (window.VRCX && window.VRCX.ui) window.VRCX.ui['ui.workspaces'] = r.workspaces;
            if (!find(active)) active = 'all';
            apply(active, 'refresh');
            if (msg) toast(msg);
        });
    }
    function editorHtml() {
        const rows = list().map(w => '<div class="nxw-li' + (w.id === active ? ' on' : '') + '"><span class="nxw-ic" aria-hidden="true">' + esc(w.icon) + '</span><b>' + esc(label(w)) + '</b>'
            + '<small>' + (w.builtin ? esc(w.edited ? T('eingebaut, angepasst') : T('eingebaut')) : esc(T('eigener'))) + ' · ' + w.menu.length + ' ' + esc(T('Einträge')) + '</small>'
            + '<span class="nxw-acts"><button type="button" class="btn btn-sm" data-nxw="open" data-id="' + esc(w.id) + '">' + esc(T('Bearbeiten')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-nxw="dup" data-id="' + esc(w.id) + '">' + esc(T('Duplizieren')) + '</button>'
            + (w.builtin ? (w.edited ? '<button type="button" class="btn btn-sm" data-nxw="restore" data-id="' + esc(w.id) + '">' + esc(T('Standard')) + '</button>' : '')
                : '<button type="button" class="btn btn-sm btn-danger" data-nxw="del" data-id="' + esc(w.id) + '">' + esc(T('Löschen')) + '</button>') + '</span></div>').join('');
        return '<div class="nxw-dlg"><h2>🗂 ' + esc(T('Arbeitsbereiche')) + '</h2>'
            + '<p class="vx-small">' + esc(T('Ein Arbeitsbereich zeigt nur die Menü-Einträge, die du dafür brauchst, öffnet seine Startseite und heftet passende Widgets an. „Alle“ zeigt alles. Welcher Bereich aktiv ist, merkt sich jedes Gerät. Wechseln: Strg+Umschalt+W.')) + '</p>'
            + '<div class="nxw-list">' + rows + '</div>'
            + '<div class="nxw-foot"><button type="button" class="btn btn-sm" data-close="1">' + esc(T('Schließen')) + '</button></div></div>';
    }
    function formHtml(w) {
        const cand = candidates(), chosen = w.menu.filter(k => cand.some(c => c.k === k));
        const rows = chosen.map(k => cand.find(c => c.k === k)).concat(cand.filter(c => !chosen.includes(c.k)));
        const widgets = window.NexusHome && window.NexusHome.widgets ? window.NexusHome.widgets() : [];
        const so = startOpts();
        return '<div class="nxw-dlg"><h2>✎ ' + esc(T('Arbeitsbereich bearbeiten')) + '</h2>'
            + '<div class="nxw-f"><label for="nxwName">' + esc(T('Name')) + '</label><input type="text" id="nxwName" maxlength="40" value="' + esc(w.builtin && !w.edited ? T(w.name) : w.name) + '">'
            + '<label for="nxwIcon">' + esc(T('Symbol')) + '</label><input type="text" id="nxwIcon" maxlength="8" value="' + esc(w.icon) + '" class="nxw-icin">'
            + '<label for="nxwStart">' + esc(T('Startseite beim Wechsel')) + '</label><select id="nxwStart"><option value="">' + esc(T('– Seite nicht wechseln –')) + '</option>'
            + so.map(o => '<option value="' + esc(o.k) + '"' + (o.k === w.start ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('') + '</select></div>'
            + '<fieldset class="nxw-fs"><legend>' + esc(T('Menü-Einträge (Reihenfolge mit ↑ ↓)')) + '</legend><div class="nxw-menu" id="nxwMenu">'
            + rows.map(c => '<div class="nxw-mi" data-k="' + esc(c.k) + '"><label><input type="checkbox"' + (chosen.includes(c.k) ? ' checked' : '') + '> ' + esc(c.l) + '</label>'
                + '<button type="button" data-nxw="up" aria-label="' + esc(T('nach oben') + ': ' + c.l) + '">↑</button><button type="button" data-nxw="down" aria-label="' + esc(T('nach unten') + ': ' + c.l) + '">↓</button></div>').join('')
            + '</div><p class="vx-small">' + esc(T('🔞- und Admin-Einträge gehören zu keinem Arbeitsbereich – sie erscheinen nur nach ihrer eigenen Freigabe.')) + '</p></fieldset>'
            + '<fieldset class="nxw-fs"><legend>' + esc(T('Auf der Startseite angeheftet')) + '</legend><div class="nxw-wid">'
            + widgets.map(([k, l]) => '<label><input type="checkbox" data-wk="' + esc(k) + '"' + (w.home.includes(k) ? ' checked' : '') + '> ' + esc(T(l)) + '</label>').join('') + '</div></fieldset>'
            + '<div class="nxw-foot"><button type="button" class="btn btn-sm" data-nxw="back">' + esc(T('Zurück')) + '</button><button type="button" class="btn btn-sm btn-gold" data-nxw="save">' + esc(T('Speichern')) + '</button></div></div>';
    }
    const body = () => document.getElementById('userBody');
    function openEditor() { draft = null; UI.openModal(editorHtml()); }
    function openForm(w) { draft = JSON.parse(JSON.stringify(w)); UI.openModal(formHtml(draft)); const n = document.getElementById('nxwName'); if (n) n.focus(); }
    function readForm() {
        const name = (document.getElementById('nxwName').value || '').trim(), icon = (document.getElementById('nxwIcon').value || '').trim() || '🗂';
        if (!name) throw new Error(T('Bitte einen Namen eingeben.'));
        const menuKeys = $$('#nxwMenu .nxw-mi', body()).filter(r => r.querySelector('input').checked).map(r => r.dataset.k);
        if (!menuKeys.length) throw new Error(T('Mindestens einen Menü-Eintrag wählen.'));
        const home = $$('.nxw-wid [data-wk]', body()).filter(i => i.checked).map(i => i.dataset.wk);
        return { id: draft.id, name, icon, menu: menuKeys, start: document.getElementById('nxwStart').value, home };
    }
    document.addEventListener('click', async e => {
        const b = e.target.closest && e.target.closest('[data-nxw]'); if (!b) return;
        const op = b.dataset.nxw, w = b.dataset.id ? find(b.dataset.id) : null;
        const plain = x => ({ id: x.id, name: x.name, icon: x.icon, menu: x.menu.slice(), start: x.start || '', home: (x.home || []).slice() });
        try {
            if (op === 'edit') return openEditor();
            if (op === 'open' && w) return openForm(w);
            if (op === 'dup' && w) { const c = plain(w); c.id = rid(); c.name = (label(w) + ' ' + T('(Kopie)')).slice(0, 40); return saveCustom(custom.concat([c]), T('Dupliziert.')).then(() => openForm(find(c.id))).catch(x => toast(x.message, true)); }
            if (op === 'del' && w) { if (!(await UI.confirmAsk(T('Arbeitsbereich löschen?') + ' ' + w.name))) return; return saveCustom(custom.filter(c => c.id !== w.id), T('Gelöscht.')).then(() => UI.openModal(editorHtml())).catch(x => toast(x.message, true)); }
            if (op === 'restore' && w) return saveCustom(custom.filter(c => c.id !== w.id), T('Standard wiederhergestellt.')).then(() => UI.openModal(editorHtml())).catch(x => toast(x.message, true));
            if (op === 'back') return openEditor();
            if (op === 'up' || op === 'down') {
                const row = b.closest('.nxw-mi'), sib = op === 'up' ? row.previousElementSibling : row.nextElementSibling;
                if (sib) { row.parentElement.insertBefore(row, op === 'up' ? sib : sib.nextSibling); b.focus(); }
                return;
            }
            if (op === 'save' && draft) {
                const c = readForm(), next = custom.filter(x => x.id !== c.id).concat([c]);
                return saveCustom(next, T('Gespeichert.')).then(() => { if (active !== c.id) apply(c.id, 'switch'); UI.openModal(editorHtml()); }).catch(x => toast(x.message, true));
            }
        } catch (x) { toast(x.message, true); }
    });

    // ---------- Layouts: speichern, teilen, Vorschau ----------
    const L = () => window.nxLayout;
    let pending = null;   // geprüfter Import { text, name, pages, summary }
    let pbar = null;
    const pageLabel = p => {
        const m = /^([a-z0-9-]+)(.*)$/.exec(p) || [p, p, ''];
        const b = menu.querySelector('[data-tab="' + m[1] + '"]');
        return (b ? entryLabel(b) : m[1]) + (m[2] ? ' · ' + m[2].replace(/^[:#]/, '').replace(/[:#~]/g, ' · ') : '');
    };
    const sumText = s => s.pages + ' ' + T(s.pages === 1 ? 'Seite' : 'Seiten') + ' · ' + s.sizes + ' ' + T('Größen') + ' · ' + s.orders + ' ' + T('Reihenfolgen') + ' · ' + s.hidden + ' ' + T('ausgeblendet');
    function layoutsHtml(d) {
        const rows = d.layouts.map(l => '<div class="nxw-li"><span class="nxw-ic" aria-hidden="true">🧩</span><b>' + esc(l.name) + '</b><small>' + esc(sumText(l.summary)) + (l.ts ? ' · ' + esc(new Date(l.ts * 1000).toLocaleDateString(window.nxLoc ? window.nxLoc() : undefined)) : '') + '</small>'
            + '<span class="nxw-acts"><button type="button" class="btn btn-sm" data-nxl2="preview" data-n="' + esc(l.name) + '">' + esc(T('Vorschau')) + '</button><button type="button" class="btn btn-sm" data-nxl2="apply" data-n="' + esc(l.name) + '">' + esc(T('Übernehmen')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-nxl2="export" data-n="' + esc(l.name) + '">' + esc(T('Teilen …')) + '</button><button type="button" class="btn btn-sm btn-danger" data-nxl2="del" data-n="' + esc(l.name) + '">' + esc(T('Löschen')) + '</button></span></div>').join('');
        return '<div class="nxw-dlg"><h2>🧩 ' + esc(T('Layouts')) + '</h2>'
            + '<p class="vx-small">' + esc(T('Ein Layout umfasst Größe, Reihenfolge, Spalten und ausgeblendete Karten aller Seiten. Geteilte Dateien enthalten keine persönlichen Daten, keine Kennungen und nichts aus dem 🔞-Bereich.')) + '</p>'
            + '<div class="nxw-list">' + (rows || '<p class="vx-small">' + esc(T('Noch keine gespeicherten Layouts.')) + '</p>') + '</div>'
            + '<form class="nxw-save" data-nxlform="save"><label for="nxlName">' + esc(T('Aktuelles Layout speichern als')) + '</label><div class="nxw-row"><input type="text" id="nxlName" maxlength="40" required placeholder="' + esc(T('z. B. Stream-Abend')) + '"><button type="submit" class="btn btn-sm btn-gold">' + esc(T('Speichern')) + '</button></div></form>'
            + '<div class="nxw-foot"><button type="button" class="btn btn-sm" data-nxl2="export">' + esc(T('Aktuelles teilen …')) + '</button>'
            + '<label class="btn btn-sm nxw-file">' + esc(T('Datei importieren …')) + '<input type="file" accept=".json,.nxlayout,application/json" data-nxlfile="1" hidden></label>'
            + '<button type="button" class="btn btn-sm btn-danger" data-nxl2="resetall">' + esc(T('Alle Seiten zurücksetzen')) + '</button><button type="button" class="btn btn-sm" data-close="1">' + esc(T('Schließen')) + '</button></div></div>';
    }
    function openLayouts() { pending = null; return UI.api('layout_list').then(d => { if (Array.isArray(d.builtin)) setBuiltin(d.builtin); UI.openModal(layoutsHtml(d)); }).catch(x => toast(x.message, true)); }
    function checkHtml(c) {
        return '<div class="nxw-dlg"><h2>🧩 ' + esc(T('Layout prüfen')) + ': „' + esc(c.name) + '“</h2><p class="vx-small">✔ ' + esc(T('Datei geprüft – gültiges Layout ohne Kennungen und ohne 🔞-Inhalte.')) + ' ' + esc(sumText(c.summary)) + '</p>'
            + '<ul class="nxw-pages">' + c.summary.list.map(e => '<li><b>' + esc(pageLabel(e.page)) + '</b> <small>' + e.sizes + ' ' + esc(T('Größen')) + (e.orders ? ' · ' + esc(T('Reihenfolge')) : '') + (e.cols ? ' · ' + esc(T('Spalten')) : '') + (e.hidden ? ' · ' + e.hidden + ' ' + esc(T('ausgeblendet')) : '') + '</small></li>').join('') + '</ul>'
            + '<fieldset class="nxw-fs"><legend>' + esc(T('Beim Übernehmen')) + '</legend><label><input type="radio" name="nxlMode" value="merge" checked> ' + esc(T('nur diese Seiten ändern')) + '</label><label><input type="radio" name="nxlMode" value="replace"> ' + esc(T('alle Seiten ersetzen (übrige auf Standard)')) + '</label></fieldset>'
            + '<div class="nxw-foot"><button type="button" class="btn btn-sm" data-nxl2="back">' + esc(T('Zurück')) + '</button><button type="button" class="btn btn-sm" data-nxl2="keep">' + esc(T('Nur speichern')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-nxl2="pview">' + esc(T('Vorschau ansehen')) + '</button><button type="button" class="btn btn-sm btn-gold" data-nxl2="papply">' + esc(T('Übernehmen')) + '</button></div></div>';
    }
    function exportHtml(r) {
        return '<div class="nxw-dlg"><h2>🧩 ' + esc(T('Layout teilen')) + '</h2><p class="vx-small">' + esc(T('So sieht die Datei aus – nur Seiten und Kachel-Einstellungen, nichts Persönliches.')) + ' ' + esc(sumText(r.summary)) + '</p>'
            + '<textarea class="nxw-json" readonly rows="10" aria-label="' + esc(T('Inhalt der Layout-Datei')) + '">' + esc(r.text) + '</textarea>'
            + '<div class="nxw-foot"><button type="button" class="btn btn-sm" data-nxl2="back">' + esc(T('Zurück')) + '</button><button type="button" class="btn btn-sm" data-nxl2="copy">' + esc(T('Kopieren')) + '</button><button type="button" class="btn btn-sm btn-gold" data-nxl2="file" data-file="' + esc(r.file) + '">' + esc(T('Datei speichern')) + '</button></div></div>';
    }
    const mode = () => { const r = document.querySelector('input[name="nxlMode"]:checked'); return r ? r.value : 'merge'; };
    function showPreviewBar(name, src) {
        if (pbar) pbar.remove();
        pbar = document.createElement('div');
        pbar.className = 'nxm-editbar nxw-pbar'; pbar.setAttribute('role', 'region'); pbar.setAttribute('aria-label', T('Layout-Vorschau'));
        pbar.innerHTML = '<span>' + esc(T('Vorschau') + ': „' + name + '“ – ' + T('auf allen Seiten ansehen, dann übernehmen oder verwerfen. Noch nichts gespeichert.')) + '</span>'
            + '<button type="button" class="btn btn-sm" data-nxl2="pdiscard">' + esc(T('Verwerfen')) + '</button><button type="button" class="btn btn-sm btn-gold" data-nxl2="pkeep">' + esc(T('Übernehmen')) + '</button>';
        pbar._src = src;
        document.body.appendChild(pbar);
        const k = pbar.querySelector('[data-nxl2="pkeep"]'); if (k) k.focus();
    }
    function startPreview(name, pages, src) {
        if (!L() || !L().preview) return;
        if (L().editing) L().toggle(false);
        UI.closeModal();
        L().preview(pages, src.mode);
        showPreviewBar(name, src);
    }
    function applySrc(src) {
        return UI.api('layout_apply', src).then(r => {
            if (L()) { if (L().previewing) L().endPreview(true, r.card_sizes); else L().replaceAll(r.card_sizes, false); }
            if (window.VRCX && window.VRCX.ui) window.VRCX.ui['ui.card_sizes'] = r.card_sizes;
            toast(r.msg);
        });
    }
    function readFile(f) {
        if (!f) return;
        if (f.size > 64 * 1024) return toast(T('Die Layout-Datei ist zu groß (höchstens 64 KB).'), true);
        f.text().then(text => UI.api('layout_check', { text }).then(c => { pending = Object.assign({ text }, c); UI.openModal(checkHtml(c)); })).catch(x => toast(x.message, true));
    }
    document.addEventListener('change', e => { const f = e.target.closest && e.target.closest('[data-nxlfile]'); if (f) { readFile(f.files && f.files[0]); f.value = ''; } });
    document.addEventListener('submit', e => {
        const f = e.target.closest && e.target.closest('[data-nxlform="save"]'); if (!f) return;
        e.preventDefault();
        const n = f.querySelector('input').value.trim();
        UI.api('layout_save', { name: n }).then(r => { toast(r.msg); openLayouts(); }).catch(x => toast(x.message, true));
    });
    document.addEventListener('click', async e => {
        const b = e.target.closest && e.target.closest('[data-nxl2]'); if (!b) return;
        const op = b.dataset.nxl2, n = b.dataset.n || '';
        const fail = x => toast(x.message, true);
        if (op === 'back') return openLayouts();
        if (op === 'del') { if (!(await UI.confirmAsk(T('Layout löschen?') + ' ' + n))) return; return UI.api('layout_delete', { name: n }).then(r => { toast(r.msg); openLayouts(); }).catch(fail); }
        if (op === 'apply') { if (!(await UI.confirmAsk(T('Layout übernehmen? Alle Seiten bekommen dieses Layout (🔞-Seiten bleiben, wie sie sind).')))) return; return applySrc({ name: n, mode: 'replace' }).then(() => UI.closeModal()).catch(fail); }
        if (op === 'preview') return UI.api('layout_export', { name: n }).then(r => startPreview(n, JSON.parse(r.text).pages, { name: n, mode: 'replace' })).catch(fail);
        if (op === 'export') return UI.api('layout_export', n ? { name: n } : { title: T('Mein Layout') }).then(r => UI.openModal(exportHtml(r))).catch(fail);
        if (op === 'copy') { const ta = document.querySelector('.nxw-json'); if (ta && UI.copy) UI.copy(ta.value); return; }
        if (op === 'file') { const ta = document.querySelector('.nxw-json'); if (!ta) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ta.value + '\n'], { type: 'application/json' })); a.download = b.dataset.file || 'layout.nxlayout.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(T('Datei erstellt.')); return; }
        if (op === 'resetall') { if (!(await UI.confirmAsk(T('Alle Seiten auf das Standard-Layout zurücksetzen? Gespeicherte Layouts bleiben erhalten.')))) return; return UI.api('layout_reset_all').then(r => { if (L()) L().replaceAll(r.card_sizes, false); toast(r.msg); UI.closeModal(); }).catch(fail); }
        if (op === 'keep' && pending) return UI.api('layout_import', { text: pending.text }).then(r => { toast(r.msg); openLayouts(); }).catch(fail);
        if (op === 'papply' && pending) { const src = { text: pending.text, mode: mode() }; return applySrc(src).then(() => UI.closeModal()).catch(fail); }
        if (op === 'pview' && pending) return startPreview(pending.name, pending.pages, { text: pending.text, mode: mode() });
        if (op === 'pkeep' && pbar) { const src = pbar._src; pbar.remove(); pbar = null; return applySrc(src).catch(x => { if (L()) L().endPreview(false); fail(x); }); }
        if (op === 'pdiscard' && pbar) { pbar.remove(); pbar = null; if (L()) L().endPreview(false); toast(T('Vorschau verworfen.')); }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && pbar && !e.target.closest('input, textarea, select')) { pbar.remove(); pbar = null; if (L()) L().endPreview(false); } });

    // ---------- Start ----------
    function setBuiltin(b) {
        const clean = b.filter(w => w && /^[a-z]+$/.test(w.id)).map(w => ({ id: w.id, name: String(w.name), icon: String(w.icon), menu: (w.menu || []).filter(k => !GATED.test(k)), start: GATED.test(w.start || '') ? '' : String(w.start || ''), home: (w.home || []).slice() }));
        const changed = JSON.stringify(clean) !== JSON.stringify(builtin);
        builtin = clean; UI.store.set('wsBuiltin', builtin);
        return changed;
    }
    window.NexusWorkspace = { mount, apply: id => apply(id, 'switch'), cycle, edit: openEditor, layouts: openLayouts, get active() { return active; }, list: () => [ALL].concat(list()) };
    if (find(active)) apply(active, 'init'); else apply('all', 'boot');
    UI.api('layout_list').then(d => {
        const ch = Array.isArray(d.builtin) && setBuiltin(d.builtin);
        if (d.workspaces && Array.isArray(d.workspaces.list)) custom = d.workspaces.list;
        const want = UI.store.get('workspace', 'all');
        if (ch || active !== want) apply(find(want) ? want : 'all', active !== want && find(want) ? 'init' : 'refresh');
        else bars.forEach(fill);
    }).catch(() => {});
    // Gesperrte Einträge (🔞/Admin) können später freigegeben/gesperrt werden – ihre Sichtbarkeit bleibt bei ihnen; nur neu sortieren, wenn Menü-Einträge dazukommen
    new MutationObserver(ms => { if (ms.some(m => Array.from(m.addedNodes).some(n => n.nodeType === 1 && isMov(n) && !n.dataset.nxwo))) { mov().forEach(x => { if (!x.dataset.nxwo) x.dataset.nxwo = String(order++); }); applyMenu(find(active) || ALL); } }).observe(menu, { childList: true });
})();
