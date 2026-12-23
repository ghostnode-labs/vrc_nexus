/* VRC Nexus 9.3 – 🛠 Creator-Studio (eigene Umsetzung, Werkzeuge → Creator).
 *   Avatar-Parameter planen (Name, Typ, synchron/lokal, Standard, gespeichert) mit Sync-Budget und Namensprüfung,
 *   das Expressions-Menü als Baum skizzieren (höchstens 8 Einträge je Menü), den Plan live am getragenen Avatar testen
 *   (Senden über die vorhandene OSC-Verbindung, Rücklesen über OSC/OSCQuery, Vergleich Plan ↔ Avatar) und als JSON oder
 *   Unity-Schnipsel austauschen. Prüfung, Budget, Senden und Austausch rechnet das Backend (backend/creator.js, getestet).
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const MOBILE = !!(window.VRCX && window.VRCX.mobile);
    const TYPES = [['bool', 'Bool'], ['int', 'Int'], ['float', 'Float']];
    const CTRL = [['toggle', 'Schalter'], ['button', 'Knopf'], ['submenu', 'Untermenü'], ['radial', 'Radial'], ['twoaxis', 'Zwei Achsen'], ['fouraxis', 'Vier Achsen']];
    const SUBS = { radial: 1, twoaxis: 2, fouraxis: 4 };
    const SUBLBL = { radial: ['Drehung'], twoaxis: ['Waagerecht', 'Senkrecht'], fouraxis: ['Oben', 'Rechts', 'Unten', 'Links'] };
    const ICON0 = { toggle: '◐', button: '◉', submenu: '▤', radial: '◔', twoaxis: '✛', fouraxis: '✣' };
    const MSG = {
        name_empty: 'Parameter ohne Namen', name_space: 'Leerzeichen am Anfang oder Ende', name_chars: 'Unerlaubte Zeichen (z. B. Leerzeichen, Stern, Komma, Fragezeichen, Klammern)',
        name_slash: 'Schrägstrich am Anfang, am Ende oder doppelt', name_builtin: 'Name ist schon von VRChat belegt', name_long: 'Sehr langer Name (über 64 Zeichen)',
        name_ascii: 'Umlaute oder Sonderzeichen – manche OSC-Werkzeuge kommen damit nicht klar', name_dup: 'Doppelter Name', name_case: 'Gleicher Name in anderer Schreibweise (groß/klein)',
        def_int: 'Standardwert muss zwischen 0 und 255 liegen', def_float: 'Standardwert muss zwischen -1 und 1 liegen',
        adult_locked: '18+-Parameter – Live-Test und Unity-Export nur mit Freischaltung', budget_over: 'Sync-Budget überschritten', budget_near: 'Sync-Budget fast voll',
        menu_full: 'Mehr als 8 Einträge in einem Menü', ctrl_noname: 'Menü-Eintrag ohne Namen', ctrl_unknown: 'Verweist auf einen Parameter, der nicht im Plan steht',
        ctrl_type_float: 'Radial und Achsen brauchen Float-Parameter', ctrl_noparam: 'Menü-Eintrag ohne Parameter', ctrl_value_int: 'Wert für Int muss eine ganze Zahl von 0 bis 255 sein',
        ctrl_value_float: 'Wert für Float muss zwischen -1 und 1 liegen', button_saved: 'Knopf auf gespeichertem Parameter – Knöpfe springen ohnehin zurück',
        menu_empty: 'Leeres Untermenü', menu_deep: 'Sehr tief verschachtelt', param_unused: 'Nicht im Menü (nur per OSC oder Animator gesteuert)',
    };
    let box = null, plans = [], P = null, chk = null, live = null, dirty = false, chkT = 0, lastSend = null, sendSel = '', sendVal = '1', busy = false;
    const blank = () => ({ id: '', name: T('Neuer Plan'), params: [], menu: [] });
    const card = (id, title, inner, sz) => '<div class="nc-card cs-card sz-' + sz + '" id="' + id + '"><h4>' + title + '</h4>' + inner + '</div>';
    const opt = (list, cur) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
    const fail = e => toast(e.message || String(e), true);
    const planJson = () => JSON.stringify(P);
    const fmtV = v => (v === null || v === undefined ? '–' : typeof v === 'boolean' ? (v ? T('an') : T('aus')) : typeof v === 'number' && !Number.isInteger(v) ? (Math.round(v * 100) / 100).toString().replace('.', ',') : String(v));

    // ---------- Pfade im Menübaum ----------
    const parsePath = s => String(s).split('/').filter(x => x !== '').map(Number);
    function ctrlAt(path) { let m = P.menu, c = null; for (const i of path) { c = m[i]; if (!c) return null; m = c.menu || []; } return c; }
    function listAt(path) { if (!path.length) return P.menu; const c = ctrlAt(path); return c ? (c.menu = c.menu || []) : null; }
    function pathLabel(s) {
        if (s === '' || s === undefined) return T('Hauptmenü');
        const out = [T('Hauptmenü')]; let m = P.menu;
        for (const i of parsePath(s)) { const c = m[i]; if (!c) break; out.push(c.name || '…'); m = c.menu || []; }
        return out.join(' › ');
    }
    function fixCtrl(c) {
        if (c.type === 'toggle' || c.type === 'button') { if (c.param === undefined) c.param = ''; if (c.value === undefined) c.value = 1; delete c.params; delete c.menu; }
        else if (SUBS[c.type]) { const l = Array.isArray(c.params) ? c.params : []; c.params = Array.from({ length: SUBS[c.type] }, (_, i) => l[i] || ''); delete c.param; delete c.value; delete c.menu; }
        else { c.menu = Array.isArray(c.menu) ? c.menu : []; delete c.param; delete c.value; delete c.params; }
        return c;
    }

    // ---------- Karten ----------
    function planCard() {
        const sel = '<label class="small cs-wide"><span>' + esc(T('Gespeicherte Pläne')) + '</span><select data-cs="pick">' + (P.id ? '' : '<option value="" selected>' + esc(T('– ungespeicherter Plan –')) + '</option>')
            + plans.map(p => '<option value="' + esc(p.id) + '"' + (p.id === P.id ? ' selected' : '') + '>' + esc(p.name) + ' (' + p.params + ' ' + esc(T('Parameter')) + ')</option>').join('') + '</select></label>';
        return '<div class="cs-form">' + sel + '<label class="small cs-wide"><span>' + esc(T('Name des Plans')) + '</span><input type="text" data-cs-f="name" maxlength="60" value="' + esc(P.name) + '"></label></div>'
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-gold" data-cs="save">\uE000 ' + esc(T('Plan speichern')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-cs="new">＋ ' + esc(T('Neuer Plan')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-cs="fromav"' + (MOBILE ? ' disabled' : '') + '>\uE06E ' + esc(T('Vom getragenen Avatar')) + '</button>'
            + (P.id ? '<button type="button" class="btn btn-sm" data-cs="del">✕ ' + esc(T('Löschen')) + '</button>' : '') + '</div>'
            + '<p class="small muted" id="csDirty">' + esc(dirty ? T('Ungespeicherte Änderungen.') : P.id ? T('Gespeichert.') : T('Noch nicht gespeichert.')) + '</p>'
            + '<p class="small muted">' + esc(T('Plane hier, was dein Avatar können soll: Parameter mit Budget und Namensprüfung, das Expressions-Menü als Baum, dann live am Avatar testen und nach Unity mitnehmen. Der Plan bleibt auf diesem Gerät.')) + '</p>';
    }
    function budgetCard() {
        if (!chk) return '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        const b = chk.budget, pct = Math.min(100, Math.round(b.used / b.limit * 100)), errs = chk.issues.filter(x => x.level === 'error'), warns = chk.issues.filter(x => x.level === 'warn'), infos = chk.issues.filter(x => x.level === 'info');
        const item = x => '<li class="cs-is ' + x.level + '"><span aria-hidden="true">' + (x.level === 'error' ? '✕' : x.level === 'warn' ? '\uE01E' : '\uE021') + '</span> <span>' + esc(T(MSG[x.code] || x.code))
            + (x.name ? ': <b>' + esc(x.name) + '</b>' : '') + (x.code === 'name_empty' ? ' (' + esc(T('Zeile')) + ' ' + x.n + ')' : '') + (x.code === 'menu_full' ? ' (' + x.n + ' / ' + chk.limits.menu + ')' : '')
            + (/^(budget_)/.test(x.code) ? ' (' + x.n + ' / ' + b.limit + ' ' + esc(T('Bit')) + ')' : '') + (x.path !== '' && /^(ctrl_|menu_|button_)/.test(x.code) ? ' <small class="muted">' + esc(pathLabel(x.path)) + '</small>' : '')
            + '</span></li>';
        return '<div class="cs-budget' + (b.over ? ' over' : pct > 90 ? ' near' : '') + '"><div class="cs-bnum"><b>' + b.used + '</b> / ' + b.limit + ' ' + esc(T('Bit')) + ' <span class="muted small">· ' + esc(T('frei')) + ': ' + Math.max(0, b.free) + '</span></div>'
            + '<div class="cv-bar cs-bar" role="meter" aria-valuemin="0" aria-valuemax="' + b.limit + '" aria-valuenow="' + b.used + '" aria-label="' + esc(T('Sync-Budget')) + '"><i style="width:' + pct + '%"></i></div>'
            + '<p class="small muted">' + esc(T('Bool')) + ' ' + b.bits.bool + ' · ' + esc(T('Int')) + ' ' + b.bits.int + ' · ' + esc(T('Float')) + ' ' + b.bits.float + ' ' + esc(T('Bit')) + ' · ' + b.synced + ' ' + esc(T('synchron')) + ', ' + b.local + ' ' + esc(T('lokal')) + ' · '
            + chk.stats.controls + ' ' + esc(T('Menü-Einträge')) + '</p></div>'
            + '<p class="small muted">' + esc(T('Synchrone Parameter kosten Budget: Bool 1 Bit, Int und Float je 8 Bit. Lokale sind kostenlos, andere sehen sie aber nicht.')) + '</p>'
            + (errs.length || warns.length ? '<ul class="cs-issues">' + errs.concat(warns).map(item).join('') + '</ul>' : '<p class="cs-ok small">✓ ' + esc(T('Keine Fehler gefunden.')) + '</p>')
            + (infos.length ? '<details class="cs-more"><summary class="small">' + infos.length + ' ' + esc(T('Hinweise')) + '</summary><ul class="cs-issues">' + infos.map(item).join('') + '</ul></details>' : '');
    }
    function paramsCard() {
        const rows = P.params.map((p, i) => '<div class="cs-prow" data-i="' + i + '">'
            + '<input type="text" class="cs-pname" data-pf="name" maxlength="128" value="' + esc(p.name) + '" placeholder="' + esc(T('Parameter-Name')) + '" aria-label="' + esc(T('Parameter-Name')) + '">'
            + '<select data-pf="type" aria-label="' + esc(T('Typ')) + '">' + opt(TYPES, p.type) + '</select>'
            + '<label class="check small"><input type="checkbox" data-pf="synced"' + (p.synced ? ' checked' : '') + '> ' + esc(T('synchron')) + '</label>'
            + '<label class="small cs-def"><span>' + esc(T('Standard')) + '</span>' + (p.type === 'bool' ? '<select data-pf="def">' + opt([[0, T('aus')], [1, T('an')]], p.def ? 1 : 0) + '</select>'
                : '<input type="number" data-pf="def" value="' + esc(p.def) + '"' + (p.type === 'int' ? ' min="0" max="255" step="1"' : ' min="-1" max="1" step="0.05"') + '>') + '</label>'
            + '<label class="check small"><input type="checkbox" data-pf="saved"' + (p.saved ? ' checked' : '') + '> ' + esc(T('gespeichert')) + '</label>'
            + '<span class="small muted cs-bits">' + (p.synced ? (p.type === 'bool' ? 1 : 8) + ' ' + esc(T('Bit')) : esc(T('lokal'))) + '</span>'
            + '<span class="cs-acts"><button type="button" class="btn btn-sm" data-cs="pup" title="' + esc(T('Nach oben')) + '" aria-label="' + esc(T('Nach oben')) + '"' + (i ? '' : ' disabled') + '>↑</button>'
            + '<button type="button" class="btn btn-sm" data-cs="pdel" title="' + esc(T('Entfernen')) + '" aria-label="' + esc(T('Entfernen')) + '">✕</button></span></div>').join('');
        return (rows ? '<div class="cs-plist">' + rows + '</div>' : '<div class="nc-empty">' + esc(T('Noch keine Parameter. Mit „＋ Parameter“ anlegen oder vom getragenen Avatar übernehmen.')) + '</div>')
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-sm" data-cs="padd">＋ ' + esc(T('Parameter')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Schrägstriche gruppieren (z. B. Kleidung/Hut). „Gespeichert“ behält den Wert beim Avatar-Wechsel. VRChat-eigene Namen wie Viseme oder GestureLeft sind belegt.')) + '</p>';
    }
    function paramOpts(cur, onlyFloat) {
        const l = P.params.filter(p => p.name && (!onlyFloat || p.type === 'float'));
        const has = l.some(p => p.name === cur);
        return '<option value="">' + esc(T('– Parameter –')) + '</option>' + (cur && !has ? '<option value="' + esc(cur) + '" selected>\uE01E ' + esc(cur) + '</option>' : '')
            + l.map(p => '<option value="' + esc(p.name) + '"' + (p.name === cur ? ' selected' : '') + '>' + esc(p.name) + ' (' + p.type + ')</option>').join('');
    }
    function ctrlRow(c, path, idx, n) {
        const ps = path.join('/'), canLive = !MOBILE && live && !live.blocked && (live.osc || live.oscquery);
        let h = '<li class="cs-ctl" data-path="' + esc(ps) + '"><div class="cs-crow">'
            + '<input type="text" class="cs-ico" data-cf="icon" maxlength="8" value="' + esc(c.icon) + '" placeholder="' + esc(ICON0[c.type]) + '" aria-label="' + esc(T('Symbol (Platzhalter)')) + '" title="' + esc(T('Symbol (Platzhalter)')) + '">'
            + '<input type="text" class="cs-cname" data-cf="name" maxlength="64" value="' + esc(c.name) + '" placeholder="' + esc(T('Name im Menü')) + '" aria-label="' + esc(T('Name im Menü')) + '">'
            + '<select data-cf="type" aria-label="' + esc(T('Art')) + '">' + opt(CTRL.map(([v, l]) => [v, T(l)]), c.type) + '</select>';
        if (c.type === 'toggle' || c.type === 'button') {
            const p = P.params.find(x => x.name === c.param);
            h += '<select data-cf="param" aria-label="' + esc(T('Parameter')) + '">' + paramOpts(c.param) + '</select>'
                + (p && p.type !== 'bool' ? '<label class="small cs-val"><span>' + esc(T('Wert')) + '</span><input type="number" data-cf="value" value="' + esc(c.value) + '"' + (p.type === 'int' ? ' min="0" max="255" step="1"' : ' min="-1" max="1" step="0.05"') + '></label>' : '');
        } else if (SUBS[c.type]) {
            h += c.params.map((pn, i) => '<label class="small cs-sub"><span>' + esc(T(SUBLBL[c.type][i])) + '</span><select data-cf="params" data-k="' + i + '">' + paramOpts(pn, true) + '</select></label>').join('');
            if (canLive) h += c.params.map((pn, i) => '<label class="small cs-tv"><span>' + esc(T('Testwert')) + ' ' + (i + 1) + '</span><input type="number" data-tv="' + i + '" value="' + (c.type === 'twoaxis' ? '0.5' : '0.5') + '" min="' + (c.type === 'twoaxis' ? '-1' : '0') + '" max="1" step="0.05"></label>').join('');
        } else h += '<span class="small muted cs-cnt' + (c.menu.length > 8 ? ' bad' : '') + '">' + c.menu.length + ' / 8</span>';
        h += '<span class="cs-acts">' + (canLive && c.type !== 'submenu' ? '<button type="button" class="btn btn-sm" data-cs="press" title="' + esc(T('Am Avatar testen')) + '" aria-label="' + esc(T('Am Avatar testen')) + '">▶</button>' : '')
            + '<button type="button" class="btn btn-sm" data-cs="cup" title="' + esc(T('Nach oben')) + '" aria-label="' + esc(T('Nach oben')) + '"' + (idx ? '' : ' disabled') + '>↑</button>'
            + '<button type="button" class="btn btn-sm" data-cs="cdown" title="' + esc(T('Nach unten')) + '" aria-label="' + esc(T('Nach unten')) + '"' + (idx < n - 1 ? '' : ' disabled') + '>↓</button>'
            + '<button type="button" class="btn btn-sm" data-cs="cdel" title="' + esc(T('Entfernen')) + '" aria-label="' + esc(T('Entfernen')) + '">✕</button></span></div>';
        if (c.type === 'submenu') h += menuList(c.menu, path);
        return h + '</li>';
    }
    function menuList(menu, path) {
        const ps = path.join('/'), full = menu.length >= 8;
        return '<ul class="cs-tree' + (path.length ? ' sub' : '') + '">' + menu.map((c, i) => ctrlRow(c, path.concat(i), i, menu.length)).join('')
            + '<li class="cs-addrow"><button type="button" class="btn btn-sm" data-cs="cadd" data-path="' + esc(ps) + '"' + (full ? ' disabled' : '') + '>＋ ' + esc(T('Eintrag')) + '</button>'
            + '<span class="small muted">' + menu.length + ' / 8' + (full ? ' · ' + esc(T('Menü voll')) + '' : '') + '</span></li></ul>';
    }
    function menuCard() {
        return '<p class="small muted">' + esc(T('Das Expressions-Menü als Baum: Schalter und Knöpfe setzen einen Parameter, Radial und Achsen steuern Float-Parameter, Untermenüs fassen bis zu 8 Einträge zusammen. Symbole sind Platzhalter (z. B. ein Emoji) für die spätere Grafik.')) + '</p>'
            + '<div class="cs-menu" role="group" aria-label="' + esc(T('Hauptmenü')) + '"><div class="small"><b>' + esc(T('Hauptmenü')) + '</b> <span class="muted">' + P.menu.length + ' / 8</span></div>' + menuList(P.menu, []) + '</div>';
    }
    function liveCard() {
        if (MOBILE) return '<p class="small muted">' + esc(T('Der Live-Test geht nur in der Windows-App mit VRChat. Planen, prüfen und exportieren klappt auch hier.')) + '</p>';
        if (!live) return '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        const d = live.diff, row = (cls, ic, x, extra) => '<li class="cs-d ' + cls + '"><span aria-hidden="true">' + ic + '</span> <b>' + esc(x.name) + '</b> <small class="muted">' + esc(extra || x.type) + (x.value !== undefined && x.value !== null ? ' · ' + esc(fmtV(x.value)) : '') + '</small></li>';
        const st = (ok, l) => '<span class="cs-pill' + (ok ? ' on' : '') + '">' + (ok ? '●' : '○') + ' ' + esc(l) + '</span>';
        const names = P.params.filter(p => p.name).map(p => p.name);
        if (!names.includes(sendSel)) sendSel = names[0] || '';
        const sp = P.params.find(p => p.name === sendSel);
        let h = (live.blocked ? '<p class="cv-warn" role="alert">\uE035 ' + esc(T('Gesperrt: Panik oder Privat-Modus – erst nach der Entwarnung wieder senden.')) + '</p>' : '')
            + '<p class="small"><b>' + esc(live.avatar ? live.avatar.name || live.avatar.id : T('Kein getragener Avatar erkannt.')) + '</b></p>'
            + '<div class="cs-pills">' + st(live.osc, T('OSC')) + st(live.oscquery, T('OSCQuery')) + st(live.file, T('OSC-Datei')) + '</div>'
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-sm" data-cs="live">⟳ ' + esc(T('Mit Avatar vergleichen')) + '</button></div>';
        if (live.avatar) {
            h += '<p class="small ' + (d.ok ? 'cs-ok' : '') + '">' + (d.ok ? '✓ ' + esc(T('Plan und Avatar passen zusammen.')) : esc(T('Plan und Avatar unterscheiden sich:'))) + ' ' + d.match.length + ' ' + esc(T('gleich')) + ', ' + d.missing.length + ' ' + esc(T('fehlen am Avatar')) + ', '
                + d.extra.length + ' ' + esc(T('nur am Avatar')) + ', ' + d.type.length + ' ' + esc(T('anderer Typ')) + '</p>';
            const l = d.type.map(x => row('type', '≠', x, x.plan + ' → ' + x.avatar)).concat(d.missing.map(x => row('miss', '＋', x, T('nur im Plan')))).concat(d.extra.map(x => row('extra', '−', x, x.type + ' · ' + T('nur am Avatar')))).concat(d.match.map(x => row('ok', '✓', x)));
            if (l.length) h += '<ul class="cs-diff">' + l.join('') + '</ul>';
            h += '<p class="small muted">' + esc(T('Synchron, Standardwert und Gespeichert kann OSC nicht auslesen – diese Spalten prüft nur Unity.')) + '</p>';
        }
        h += '<div class="cs-form cs-send"><label class="small"><span>' + esc(T('Parameter senden')) + '</span><select data-cs="ssel">' + (names.length ? names.map(n => '<option value="' + esc(n) + '"' + (n === sendSel ? ' selected' : '') + '>' + esc(n) + '</option>').join('') : '<option value="">' + esc(T('– Parameter –')) + '</option>') + '</select></label>'
            + '<label class="small"><span>' + esc(T('Wert')) + '</span>' + (sp && sp.type === 'bool' ? '<select data-cs="sval">' + opt([['1', T('an')], ['0', T('aus')]], sendVal === '0' ? '0' : '1') + '</select>'
                : '<input type="number" data-cs="sval" value="' + esc(sendVal) + '"' + (sp && sp.type === 'int' ? ' min="0" max="255" step="1"' : ' min="-1" max="1" step="0.05"') + '>') + '</label></div>'
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-sm" data-cs="send"' + (names.length && !live.blocked ? '' : ' disabled') + '>\uE057 ' + esc(T('Senden und zurücklesen')) + '</button></div>';
        if (lastSend) h += '<p class="small cs-res" role="status">' + lastSend + '</p>';
        return h + '<p class="small muted">' + esc(T('Gesendet wird über die OSC-Verbindung der App, zurückgelesen über OSC oder OSCQuery. VRChat-eigene Parameter bleiben unberührt, 18+-Parameter nur mit Freischaltung, Panik sperrt sofort.')) + '</p>';
    }
    function shareCard() {
        return '<p class="small muted">' + esc(T('Plan als JSON sichern oder weitergeben. Das Unity-Schnipsel (Format ghostnode-unity-plan, Version 1) nutzt die Feldnamen des VRChat-SDK und ist für die Nexus-Werkzeuge in Unity gedacht.')) + '</p>'
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-sm" data-cs="exp" data-k="json">\uE006 ' + esc(T('Plan-JSON')) + '</button><button type="button" class="btn btn-sm" data-cs="exp" data-k="unity">\uE006 ' + esc(T('Unity-Schnipsel')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-cs="copy" data-k="unity">⧉ ' + esc(T('Unity-Schnipsel kopieren')) + '</button></div>'
            + '<label class="small cs-imp"><span>' + esc(T('Importieren: JSON einfügen')) + '</span><textarea data-cs="impt" rows="3" spellcheck="false" placeholder="{ &quot;format&quot;: &quot;nexus-creator-plan&quot; … }"></textarea></label>'
            + '<div class="nc-row cs-row"><button type="button" class="btn btn-sm" data-cs="imp">\uE007 ' + esc(T('Importieren')) + '</button><label class="btn btn-sm cs-file">\uE043 ' + esc(T('Datei wählen')) + '<input type="file" accept=".json,application/json" data-cs="impf"></label></div>';
    }
    function view() {
        if (!box) return;
        box.innerHTML = '<div class="nc-grid cs-grid">' + card('csPlan', '\uE03C ' + esc(T('Plan')), planCard(), 'm') + card('csBudget', '\uE054 ' + esc(T('Sync-Budget und Prüfung')), budgetCard(), 'm')
            + card('csParams', '\uE03B ' + esc(T('Parameter')) + ' <span class="muted small">(' + P.params.length + ')</span>', paramsCard(), 'xl') + card('csMenu', '\uE043 ' + esc(T('Expressions-Menü')), menuCard(), 'xl')
            + card('csLive', '\uE065 ' + esc(T('Live-Test am Avatar')), liveCard(), 'm') + card('csShare', '\uE05F ' + esc(T('Austausch')), shareCard(), 'm') + '</div>';
    }
    function redraw(id) {
        const el = box && box.querySelector('#' + id); if (!el) return;
        const f = { csPlan: planCard, csBudget: budgetCard, csParams: paramsCard, csMenu: menuCard, csLive: liveCard, csShare: shareCard }[id];
        const h = el.querySelector('h4'), title = h ? h.outerHTML : '';
        el.innerHTML = title + f();
        if (id === 'csParams' && h) el.querySelector('h4').innerHTML = '\uE03B ' + esc(T('Parameter')) + ' <span class="muted small">(' + P.params.length + ')</span>';
    }
    function touch() {
        if (!dirty) { dirty = true; const d = box && box.querySelector('#csDirty'); if (d) d.textContent = T('Ungespeicherte Änderungen.'); }
        recheck();
    }
    function recheck() {
        clearTimeout(chkT);
        chkT = setTimeout(() => api('cs_check', { plan: planJson() }).then(r => { chk = r; redraw('csBudget'); }).catch(() => {}), 250);
    }
    const loadLive = () => (MOBILE ? Promise.resolve() : api('cs_live', { plan: planJson() }).then(r => { live = r; }).catch(e => { live = null; fail(e); }));
    function setPlan(p, c, isDirty) { P = p; chk = c || null; dirty = !!isDirty; lastSend = null; view(); if (!c) recheck(); loadLive().then(() => { redraw('csLive'); redraw('csMenu'); }); }
    const download = (text, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    const fileName = (k) => (P.name || 'plan').replace(/[^\w-]+/g, '_').slice(0, 40) + (k === 'unity' ? '.unity-plan.json' : '.nexus-plan.json');
    function resultLine(r) {
        const one = x => esc(x.name) + ' = ' + esc(fmtV(x.sent)) + ' → ' + (x.ok === null ? '<span class="muted">' + esc(T('nicht zurückgelesen')) + '</span>' : x.ok ? '<span class="cs-ok">✓ ' + esc(fmtV(x.back)) + '</span>' : '<span class="cs-bad">\uE01E ' + esc(fmtV(x.back)) + ' · ' + esc(T('keine Reaktion')) + '</span>');
        return r.results ? esc(r.name) + ': ' + r.results.map(one).join(' · ') : one(r) + (r.reset ? ' <span class="muted">(' + esc(T('zurückgesetzt')) + ')</span>' : '');
    }

    function onInput(e) {
        const x = e.target;
        if (x.dataset.csF === 'name') { P.name = x.value.slice(0, 60); touch(); return; }
        const pr = x.closest('.cs-prow');
        if (pr && x.dataset.pf) {
            const p = P.params[Number(pr.dataset.i)]; if (!p) return;
            const k = x.dataset.pf;
            if (k === 'name') p.name = x.value;
            else if (k === 'synced' || k === 'saved') p[k] = x.checked;
            else if (k === 'def') p.def = p.type === 'bool' ? Number(x.value) : Number(x.value) || 0;
            else if (k === 'type') { p.type = x.value; p.def = 0; }
            touch();
            if (e.type === 'change' && (k === 'type' || k === 'synced')) { redraw('csParams'); redraw('csMenu'); }
            return;
        }
        const cl = x.closest('.cs-ctl');
        if (cl && x.dataset.cf) {
            const c = ctrlAt(parsePath(cl.dataset.path)); if (!c) return;
            const k = x.dataset.cf;
            if (k === 'name' || k === 'icon') c[k] = x.value;
            else if (k === 'value') c.value = Number(x.value) || 0;
            else if (k === 'param') c.param = x.value;
            else if (k === 'params') c.params[Number(x.dataset.k)] = x.value;
            else if (k === 'type') { c.type = x.value; fixCtrl(c); }
            touch();
            if (e.type === 'change' && (k === 'type' || k === 'param')) redraw('csMenu');
            return;
        }
        if (x.dataset.cs === 'ssel') { sendSel = x.value; if (e.type === 'change') redraw('csLive'); }
        if (x.dataset.cs === 'sval') sendVal = x.value;
    }
    async function onChange(e) {
        const x = e.target;
        if (x.dataset.pf === 'name' && e.type === 'change') {   // Namen in den Auswahllisten nachziehen – nur die Optionen, damit ein gerade geklickter Knopf erhalten bleibt
            const pr = x.closest('.cs-prow'), p = pr && P.params[Number(pr.dataset.i)]; if (p) p.name = x.value;
            box.querySelectorAll('#csMenu select[data-cf="param"], #csMenu select[data-cf="params"]').forEach(sel => {
                const cl = sel.closest('.cs-ctl'), c = cl && ctrlAt(parsePath(cl.dataset.path)); if (!c) return;
                sel.innerHTML = sel.dataset.cf === 'param' ? paramOpts(c.param) : paramOpts(c.params[Number(sel.dataset.k)], true);
            });
        }
        if (x.dataset.cs === 'pick') {
            if (dirty && !(await UI.confirmAsk(T('Ungespeicherte Änderungen verwerfen?')))) { x.value = P.id; return; }
            if (!x.value) return;
            return api('cs_get', { id: x.value }).then(r => setPlan(r.plan, r.check)).catch(fail);
        }
        if (x.dataset.cs === 'impf' && x.files && x.files[0]) {
            const f = x.files[0];
            if (f.size > 512 * 1024) { x.value = ''; return toast(T('Die Datei ist zu groß.'), true); }
            f.text().then(t => api('cs_import', { json: t })).then(r => { setPlan(r.plan, r.check, true); toast(T(r.msg)); }).catch(fail).then(() => { x.value = ''; });
            return;
        }
        onInput(e);
    }
    async function onClick(e) {
        const b = e.target.closest('[data-cs]');
        if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT' || b.tagName === 'TEXTAREA' || b.disabled || busy) return;
        const k = b.dataset.cs, pr = b.closest('.cs-prow'), cl = b.closest('.cs-ctl');
        const run = (pr2) => { busy = true; return pr2.catch(fail).then(() => { busy = false; }); };
        if (k === 'save') return run(api('cs_save', { plan: planJson() }).then(r => { plans = r.plans; P = r.plan; chk = r.check; dirty = false; redraw('csPlan'); redraw('csBudget'); toast('\uE00C ' + T(r.msg)); }));
        if (k === 'new') { if (dirty && !(await UI.confirmAsk(T('Ungespeicherte Änderungen verwerfen?')))) return; return setPlan(blank(), null, false); }
        if (k === 'fromav') { if (dirty && !(await UI.confirmAsk(T('Ungespeicherte Änderungen verwerfen?')))) return; return run(api('cs_from_avatar').then(r => { setPlan(r.plan, r.check, true); toast(T(r.msg)); })); }
        if (k === 'del') { if (!(await UI.confirmAsk(T('Plan wirklich löschen?')))) return; return run(api('cs_delete', { id: P.id }).then(r => { plans = r.plans; toast(T(r.msg)); setPlan(blank(), null, false); })); }
        if (k === 'padd') {
            if (P.params.length >= 512) return toast(T('Höchstens 512 Parameter.'), true);
            P.params.push({ name: '', type: 'bool', synced: true, def: 0, saved: false }); touch(); redraw('csParams');
            const l = box.querySelectorAll('.cs-pname'); if (l.length) l[l.length - 1].focus(); return;
        }
        if (pr && k === 'pdel') { P.params.splice(Number(pr.dataset.i), 1); touch(); redraw('csParams'); redraw('csMenu'); return; }
        if (pr && k === 'pup') { const i = Number(pr.dataset.i); if (i > 0) { const t = P.params[i]; P.params[i] = P.params[i - 1]; P.params[i - 1] = t; touch(); redraw('csParams'); } return; }
        if (k === 'cadd') {
            const l = listAt(parsePath(b.dataset.path)); if (!l || l.length >= 8) return;
            l.push(fixCtrl({ name: '', type: 'toggle', icon: '', param: '', value: 1 })); touch(); redraw('csMenu');
            const ins = box.querySelectorAll('.cs-ctl[data-path="' + (b.dataset.path ? b.dataset.path + '/' : '') + (l.length - 1) + '"] .cs-cname'); if (ins.length) ins[0].focus(); return;
        }
        if (cl && /^c(up|down|del)$/.test(k)) {
            const path = parsePath(cl.dataset.path), i = path.pop(), l = listAt(path); if (!l) return;
            if (k === 'cdel') { if (l[i].type === 'submenu' && l[i].menu.length && !(await UI.confirmAsk(T('Untermenü mit allen Einträgen entfernen?')))) return; l.splice(i, 1); }
            else { const j = k === 'cup' ? i - 1 : i + 1; if (j < 0 || j >= l.length) return; const t = l[i]; l[i] = l[j]; l[j] = t; }
            touch(); redraw('csMenu'); return;
        }
        if (cl && k === 'press') {
            const vals = [...cl.querySelector('.cs-crow').querySelectorAll('[data-tv]')].map(i => i.value).join(',');
            return run(api('cs_press', { plan: planJson(), path: cl.dataset.path, values: vals }).then(r => { lastSend = resultLine(r); redraw('csLive'); toast('▶ ' + (r.name || '')); }));
        }
        if (k === 'live') return run(loadLive().then(() => { redraw('csLive'); redraw('csMenu'); }));
        if (k === 'send') {
            const v = (box.querySelector('[data-cs="sval"]') || {}).value;
            return run(api('cs_send', { plan: planJson(), name: sendSel, value: v }).then(r => { lastSend = resultLine(r); return loadLive(); }).then(() => redraw('csLive')));
        }
        if (k === 'exp' || k === 'copy') {
            return run(api('cs_export', { plan: planJson() }).then(r => {
                const text = b.dataset.k === 'unity' ? r.unity : r.json;
                if (k === 'copy') { (UI.copy ? UI.copy(text) : navigator.clipboard.writeText(text)); toast(T('In die Zwischenablage kopiert.')); } else download(text, fileName(b.dataset.k));
                if (b.dataset.k === 'unity') { const s = JSON.parse(r.unity).skipped || []; if (s.length) toast(T('18+-Parameter ohne Freischaltung weggelassen:') + ' ' + s.join(', ')); }
            }));
        }
        if (k === 'imp') {
            const t = box.querySelector('[data-cs="impt"]'); if (!t || !t.value.trim()) return toast(T('Kein Inhalt zum Importieren.'), true);
            if (dirty && !(await UI.confirmAsk(T('Ungespeicherte Änderungen verwerfen?')))) return;
            return run(api('cs_import', { json: t.value }).then(r => { setPlan(r.plan, r.check, true); toast(T(r.msg)); }));
        }
    }
    function render(_v, el) {
        box = el;
        if (!box.dataset.cs) {
            box.dataset.cs = '1';
            box.addEventListener('input', e => { if (!e.target.closest('.cs-grid')) return; if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') return; onInput(e); });
            box.addEventListener('change', e => { if (e.target.closest('.cs-grid')) onChange(e); });
            box.addEventListener('click', e => { if (e.target.closest('.cs-grid')) onClick(e); });
        }
        box.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        api('cs_list').then(r => {
            plans = r.plans;
            if (P) { view(); recheck(); return loadLive().then(() => { redraw('csLive'); redraw('csMenu'); }); }
            if (plans.length) return api('cs_get', { id: plans[0].id }).then(g => setPlan(g.plan, g.check));
            setPlan(blank(), null, false);
        }).catch(e => { box.innerHTML = '<div class="nc-empty">' + esc(e.message) + '</div>'; });
    }
    window.NexusCreator = { render };
})();
