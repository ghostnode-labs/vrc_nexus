/* VRC Nexus 9.3 – 🌍 Welt-Statistik & Welt-Planer (eigene Umsetzung).
 *   Statistik: Summen, Trend je Tag (Besuche/Favoriten), Spitzenzeiten (Wochentag × Stunde), Vergleich der eigenen Welten.
 *   Planer: Treffen in eigenen Welten (Zeit, Instanz-Art, Einladungsliste aus den Freunden, Erinnerung) + Auswertung danach aus dem Spiel-Log.
 * Alle Kacheln sitzen im 4er-Raster (Klassen sz-s|m|l|xl, .rc-grid wird vom Mauerwerk gepackt).
 */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('wsBox');
    if (!UI || !box) return;
    const esc = UI.esc, api = UI.api;
    const T = s => (window.t ? window.t(s) : s);
    const loc = () => (window.nxLoc ? window.nxLoc() : undefined);
    const num = n => Number(n || 0).toLocaleString(loc());
    const hm = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + ' h ' + m + ' min' : m + ' min'; };
    const dt = ts => new Date(ts * 1000).toLocaleString(loc(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const dIn = ts => { const d = new Date(ts * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const wd = i => new Date(2026, 10, 2 + i).toLocaleDateString(loc(), { weekday: 'short' });   // 2026-11-02 war ein Montag
    const ACCESS = [['friends+', 'Friends+'], ['friends', 'Friends'], ['invite+', 'Invite+'], ['invite', 'Invite'], ['public', 'Public']];
    const REGION = [['eu', 'Europa'], ['us', 'USA West'], ['use', 'USA Ost'], ['jp', 'Japan']];
    const sgn = n => (n > 0 ? '+' : '') + num(n);
    const card = (cls, title, inner, attrs) => '<section class="panel ' + cls + '" data-card="' + esc(attrs || title) + '"><h3>' + title + '</h3>' + inner + '</section>';
    let view = UI.store.get('wsView', 'stats'), days = UI.store.get('wsDays', 30), world = '';
    let inv = [], editing = 0, statsFor = 0, sampled = false;
    const err = e => '<div class="vx-error">\uE01E ' + esc(e.message || String(e)) + '</div>';

    // ---------- Statistik ----------
    function bars(list, key, unit) {
        const max = Math.max(1, ...list.map(d => Math.max(0, d[key])));
        const first = list[0] ? list[0].day : '', last = list.length ? list[list.length - 1].day : '';
        return '<div class="ws-bars" role="img" aria-label="' + esc(T(unit) + ' ' + first + ' – ' + last) + '">' + list.map(d => '<div title="' + esc(d.day + ': ' + (d.ok ? sgn(d[key]) : T('keine Messung'))) + '"><i' + (d.ok ? '' : ' class="off"') + ' style="height:' + (d.ok ? Math.max(3, Math.max(0, d[key]) / max * 100) : 3) + '%"></i></div>').join('') + '</div>'
            + '<div class="ws-axis"><span>' + esc(first) + '</span><span>' + esc(T('höchstens')) + ' ' + num(max) + '</span><span>' + esc(last) + '</span></div>';
    }
    function heat(d) {
        let mx = 0; d.heat.forEach(r => r.forEach(v => { if (v !== null && v > mx) mx = v; }));
        let h = '<div class="ws-heat" role="table" aria-label="' + esc(T('Durchschnittliche Spieler je Wochentag und Stunde')) + '"><div class="ws-hl"></div>';
        for (let k = 0; k < 24; k += 6) h += '<div class="ws-hh" style="grid-column:span 6">' + k + ':00</div>';
        d.heat.forEach((row, i) => {
            h += '<div class="ws-hl">' + esc(wd(i)) + '</div>';
            row.forEach((v, k) => { h += '<div class="ws-c" role="cell" style="--v:' + (v === null || !mx ? 0 : (v / mx).toFixed(2)) + '"' + (v === null ? ' data-none="1"' : '') + ' title="' + esc(wd(i) + ' ' + k + ':00 – ' + (v === null ? T('keine Messung') : 'Ø ' + String(v).replace('.', ',') + ' ' + T('Spieler') + ' (' + d.samples[i][k] + '×)')) + '"></div>'; });
        });
        return h + '</div><div class="ws-legend"><span>' + esc(T('wenig')) + '</span><i></i><span>' + esc(T('viel')) + '</span></div>';
    }
    function renderStats(d) {
        const t = d.totals, many = d.worlds.length > 1;
        const kp = [['\uE03D', num(t.worlds), 'Welten'], ['\uE04E', num(t.visits), 'Besuche'], ['\uE02E', num(t.favorites), 'Favoriten'], ['\uE03A', num(t.occupants), 'gerade drin'], ['\uE055', sgn(t.v7), 'Besuche in 7 Tagen'], ['\uE02F', sgn(t.f7), 'Favoriten in 7 Tagen']];
        let h = '<div class="rc-hero"><h2>\uE03D ' + esc(T('Meine Welten – Statistik')) + '</h2><div class="rc-kpis">' + kp.map(k => '<div><span>' + k[0] + '</span><b>' + esc(k[1]) + '</b><small>' + esc(T(k[2])) + '</small></div>').join('') + '</div>'
            + '<p class="ws-note">' + esc(T('Gemessen alle 30 Minuten, solange Nexus läuft')) + ' · ' + esc(T('letzte Messung')) + ': ' + (d.last ? esc(dt(d.last)) : '–') + ' · ' + esc(T('Messwerte')) + ': ' + num(d.sample_count) + '</p></div>';
        const sel = world ? d.worlds.find(w => w.id === world) : null;
        h += '<div class="rc-grid">';
        h += card('sz-m', '\uE04E ' + esc(T('Besuche pro Tag')) + (sel ? ' · ' + esc(sel.name) : ''), bars(d.trend, 'v', 'Besuche pro Tag'), 'ws-besuche');
        h += card('sz-m', '\uE02E ' + esc(T('Favoriten pro Tag')) + (sel ? ' · ' + esc(sel.name) : ''), bars(d.trend, 'f', 'Favoriten pro Tag'), 'ws-favoriten');
        const pk = d.peaks.length ? '<p class="ws-peaks">\uE066 ' + esc(T('Spitzenzeiten')) + ': ' + d.peaks.map(p => '<b>' + esc(wd(p.day)) + ' ' + p.hour + '–' + ((p.hour + 1) % 24) + ' ' + esc(T('Uhr')) + '</b> (Ø ' + String(p.avg).replace('.', ',') + ')').join(' · ') + '</p>'
            : '<p class="ws-note">' + esc(T('Noch keine Spitzenzeiten – dafür braucht es ein paar Messungen mit Spielern in der Welt.')) + '</p>';
        h += card('sz-xl', '\uE02A ' + esc(T('Spitzenzeiten')) + (sel ? ' · ' + esc(sel.name) : ''), pk + heat(d), 'ws-spitzen');
        const mv = Math.max(1, ...d.worlds.map(w => w.visits));
        h += card('sz-xl', '\uE051 ' + esc(T('Vergleich deiner Welten')) + (many ? '' : ''), (many || world ? '<p class="ws-note">' + esc(T('Auf eine Welt tippen, um Diagramme und Spitzenzeiten nur für sie zu zeigen.')) + (world ? ' <button type="button" class="btn btn-sm" data-ws-world="">' + esc(T('Alle Welten')) + '</button>' : '') + '</p>' : '')
            + d.worlds.map(w => '<div class="ws-w' + (w.id === world ? ' on' : '') + '"><div class="ws-wh"><button type="button" class="ws-wn" data-ws-world="' + esc(w.id) + '" aria-pressed="' + (w.id === world) + '">' + esc(w.name) + '</button><span class="vx-pill">' + esc(w.status) + '</span>'
                + '<a href="#" class="nc-link" data-world="' + esc(w.id) + '">↗</a></div><div class="ws-hb" aria-hidden="true"><i style="width:' + Math.max(2, w.visits / mv * 100) + '%"></i></div>'
                + '<div class="ws-m"><span>\uE04E <b>' + num(w.visits) + '</b></span><span>' + esc(T('7 Tage')) + ' ' + (w.d7 ? sgn(w.d7.v) : '–') + '</span><span>\uE02E <b>' + num(w.favorites) + '</b></span><span>' + esc(T('7 Tage')) + ' ' + (w.d7 ? sgn(w.d7.f) : '–') + '</span>'
                + '<span>\uE02F ' + String(w.fav_rate).replace('.', ',') + ' %</span><span>\uE03A ' + w.occupants + (w.capacity ? ' / ' + w.capacity : '') + '</span><span>' + esc(T('Höchststand')) + ' ' + w.peak_occupants + '</span><span>\uE066 ' + w.heat + ' · ' + esc(T('Beliebtheit')) + ' ' + w.popularity + '</span></div></div>').join('')
            + (d.worlds.length ? '' : '<p class="ws-note">' + esc(T('Keine eigenen Welten gefunden.')) + '</p>'), 'ws-vergleich');
        return h + '</div>';
    }
    function loadStats(body) {
        api('ws_overview', { days, world }).then(d => {
            if (!d.sample_count && !sampled) { sampled = true; return api('ws_sample').then(() => loadStats(body)); }
            body.innerHTML = d.worlds.length ? renderStats(d)
                : '<div class="nc-empty">' + esc(T('Noch keine Messwerte. Nexus misst deine Welten alle 30 Minuten, solange die App läuft – oder jetzt mit „Jetzt messen“.')) + '</div>';
        }).catch(e => { body.innerHTML = err(e); });
    }

    // ---------- Planer ----------
    function friendsAll() { const s = UI.state && UI.state(); return (s && s.friends) || []; }
    function invChips() { return inv.length ? inv.map(f => '<span class="chip on ws-inv">' + esc(f.name || f.id) + ' <button type="button" class="ws-x" data-ws-rm="' + esc(f.id) + '" aria-label="' + esc(T('Entfernen')) + '">✕</button></span>').join('') : '<span class="ws-note">' + esc(T('Noch niemand eingeladen.')) + '</span>'; }
    function friendHits(q) {
        q = String(q || '').trim().toLowerCase();
        const ids = new Set(inv.map(f => f.id));
        return friendsAll().filter(f => !ids.has(f.id) && (!q ? f.state === 'online' : String(f.name).toLowerCase().includes(q))).slice(0, 8)
            .map(f => '<button type="button" class="chip" data-ws-add="' + esc(f.id) + '" data-name="' + esc(f.name) + '">＋ ' + esc(f.name) + '</button>').join('') || '<span class="ws-note">' + esc(q ? T('Kein Freund gefunden.') : T('Gerade ist kein Freund online – Namen eintippen.')) + '</span>';
    }
    function planForm(d, p) {
        p = p || {};
        const starts = p.starts || Math.ceil((Date.now() / 1000 + 86400) / 3600) * 3600;
        const worlds = d.worlds || [];
        if (!worlds.length) return '<p class="ws-note">' + esc(T('Noch keine eigenen Welten bekannt – im Reiter „Statistik“ einmal „Jetzt messen“ drücken.')) + '</p>';
        return '<form id="wsForm" class="ws-form"><input type="hidden" name="id" value="' + (p.id || 0) + '">'
            + '<label class="ws-wide">' + esc(T('Welt')) + '<select name="world">' + worlds.map(w => '<option value="' + esc(w.id) + '"' + (w.id === (p.world_id || world) ? ' selected' : '') + '>' + esc(w.name) + '</option>').join('') + '</select></label>'
            + '<label class="ws-wide">' + esc(T('Titel')) + '<input name="title" maxlength="80" value="' + esc(p.title || '') + '" placeholder="' + esc(T('z. B. Spieleabend')) + '"></label>'
            + '<label>' + esc(T('Startzeit')) + '<input type="datetime-local" name="starts" required value="' + dIn(starts) + '"></label>'
            + '<label>' + esc(T('Dauer (Minuten)')) + '<input type="number" name="minutes" min="15" max="720" step="15" value="' + (p.minutes || 90) + '"></label>'
            + '<label>' + esc(T('Instanz-Art')) + '<select name="access">' + ACCESS.map(a => '<option value="' + a[0] + '"' + (a[0] === (p.access || 'friends+') ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select></label>'
            + '<label>' + esc(T('Region')) + '<select name="region">' + REGION.map(a => '<option value="' + a[0] + '"' + (a[0] === (p.region || 'eu') ? ' selected' : '') + '>' + esc(T(a[1])) + '</option>').join('') + '</select></label>'
            + '<label>' + esc(T('Erinnerung')) + '<select name="remind">' + [[0, 'keine'], [5, '5 Minuten vorher'], [15, '15 Minuten vorher'], [60, '1 Stunde vorher'], [1440, '1 Tag vorher']].map(a => '<option value="' + a[0] + '"' + (a[0] === (p.remind === undefined ? 15 : p.remind) ? ' selected' : '') + '>' + esc(T(a[1])) + '</option>').join('') + '</select></label>'
            + '<label class="ws-wide">' + esc(T('Notiz')) + '<textarea name="note" rows="2" maxlength="500">' + esc(p.note || '') + '</textarea></label>'
            + '<div class="ws-wide"><b class="ws-lbl">' + esc(T('Einladungsliste')) + ' (' + inv.length + ')</b><div class="ws-chips" id="wsInv">' + invChips() + '</div>'
            + '<input type="search" id="wsFq" placeholder="' + esc(T('Freund suchen …')) + '" aria-label="' + esc(T('Freund suchen')) + '"><div class="ws-chips" id="wsHits">' + friendHits('') + '</div></div>'
            + '<div class="ws-wide ws-row"><button class="btn btn-gold">' + esc(editing ? T('Änderungen speichern') : T('Treffen speichern')) + '</button>' + (editing ? '<button type="button" class="btn" data-ws-new="1">' + esc(T('Abbrechen')) + '</button>' : '') + '</div></form>';
    }
    function planRow(p, past) {
        return '<div class="ws-p"><div class="ws-ph"><b>' + esc(p.title) + '</b><span class="vx-pill">' + esc(p.state === 'running' ? T('läuft') : past ? T('vorbei') : T('geplant')) + '</span></div>'
            + '<div class="ws-note">' + esc(dt(p.starts)) + ' · ' + esc(hm(p.minutes * 60)) + ' · ' + esc(p.world_name) + ' · ' + esc((ACCESS.find(a => a[0] === p.access) || [0, p.access])[1]) + ' · ' + p.invites.length + ' ' + esc(T('eingeladen')) + '</div>'
            + '<div class="ws-row">' + (past ? '<button type="button" class="btn btn-sm" data-ws-stats="' + p.id + '">\uE054 ' + esc(T('Auswertung')) + '</button>' : '<button type="button" class="btn btn-sm" data-ws-start="' + p.id + '" title="' + esc(T('Instanz erstellen und die Liste einladen')) + '">▶ ' + esc(T('Starten & einladen')) + '</button>')
            + '<button type="button" class="btn btn-sm" data-ws-edit="' + p.id + '">✎ ' + esc(T('Ändern')) + '</button><button type="button" class="btn btn-sm btn-danger" data-ws-del="' + p.id + '" aria-label="' + esc(T('Löschen')) + '">\uE001</button></div></div>';
    }
    function renderStatsOfPlan(s) {
        const p = s.plan;
        if (!s.logged) return '<p class="ws-note">' + esc(T('Im Spiel-Log gibt es zu diesem Treffen keinen Besuch – die Auswertung braucht, dass du selbst dabei warst.')) + '</p>';
        return '<div class="rc-kpis ws-k">' + [['\uE03A', s.count, 'Gäste'], ['\uE01F', s.invited_came + ' / ' + p.invites.length, 'Eingeladene gekommen'], ['\uE02A', hm(s.avg_seconds), 'Ø Aufenthalt'], ['\uE055', s.peak, 'Höchststand'], ['\uE02A', hm(s.my_seconds), 'du warst da']]
            .map(k => '<div><span>' + k[0] + '</span><b>' + esc(String(k[1])) + '</b><small>' + esc(T(k[2])) + '</small></div>').join('') + '</div>'
            + (s.people.length ? '<div class="ws-list">' + s.people.map(x => '<div class="rc-row"' + (x.id ? ' data-user="' + esc(x.id) + '"' : '') + '>' + (x.invited ? '\uE040 ' : '') + (x.friend ? '\uE02F ' : '') + esc(x.name) + '<span>' + esc(hm(x.seconds)) + '</span></div>').join('') + '</div>' : '<p class="ws-note">' + esc(T('Niemand sonst war im Log.')) + '</p>')
            + (s.missing.length ? '<p class="ws-note">' + esc(T('Eingeladen, aber nicht gekommen')) + ': ' + s.missing.map(m => esc(m.name || m.id)).join(', ') + '</p>' : '');
    }
    let planData = null;
    function loadPlans(body, keepForm) {
        api('ws_plans').then(d => {
            planData = d;
            if (!d.worlds.length && !sampled) { sampled = true; return api('ws_sample').then(() => loadPlans(body)); }
            const ed = editing ? d.upcoming.concat(d.past).find(p => p.id === editing) : null;
            body.innerHTML = '<div class="rc-grid">'
                + card('sz-l', '\uE04D ' + esc(editing ? T('Treffen ändern') : T('Neues Treffen')), planForm(d, ed), 'ws-formular')
                + card('sz-m', '\uE04D ' + esc(T('Geplant')), d.upcoming.length ? d.upcoming.map(p => planRow(p, false)).join('') : '<p class="ws-note">' + esc(T('Keine geplanten Treffen.')) + '</p>', 'ws-geplant')
                + card('sz-m', '\uE04F ' + esc(T('Vergangene Treffen')), d.past.length ? d.past.map(p => planRow(p, true)).join('') : '<p class="ws-note">' + esc(T('Noch keine vergangenen Treffen.')) + '</p>', 'ws-vergangen')
                + (statsFor ? '<section class="panel sz-xl" data-card="ws-auswertung" id="wsPlanStats"><div class="vx-loading">…</div></section>' : '') + '</div>';
            if (statsFor) showPlanStats(statsFor);
        }).catch(e => { body.innerHTML = err(e); });
    }
    function showPlanStats(id) {
        statsFor = id;
        const el = box.querySelector('#wsPlanStats');
        if (!el) { load(); return; }
        api('ws_plan_stats', { id }).then(s => { el.innerHTML = '<h3>\uE054 ' + esc(s.plan.title) + ' · ' + esc(dt(s.plan.starts)) + '</h3>' + renderStatsOfPlan(s); el.scrollIntoView({ block: 'nearest' }); }).catch(e => { el.innerHTML = err(e); });
    }

    // ---------- Rahmen ----------
    function load() {
        box.innerHTML = '<div class="nx-row rc-bar"><span class="chips">' + [['stats', '\uE054 Statistik'], ['plan', '\uE04D Planer']].map(v => '<button type="button" class="chip' + (view === v[0] ? ' on' : '') + '" data-ws-view="' + v[0] + '">' + esc(T(v[1])) + '</button>').join('') + '</span>'
            + (view === 'stats' ? '<span class="chips">' + [14, 30, 90, 365].map(n => '<button type="button" class="chip' + (days === n ? ' on' : '') + '" data-ws-days="' + n + '">' + n + ' ' + esc(T('Tage')) + '</button>').join('') + '</span><button type="button" class="btn btn-gold" data-ws-sample="1">⟳ ' + esc(T('Jetzt messen')) + '</button>' : '') + '</div><div id="wsBody"><div class="vx-loading">…</div></div>';
        const body = box.querySelector('#wsBody');
        if (view === 'stats') loadStats(body); else loadPlans(body);
    }
    const fail = e => UI.toast(e.message || String(e), true);
    box.addEventListener('click', async e => {
        const c = e.target.closest('[data-ws-view],[data-ws-days],[data-ws-world],[data-ws-sample],[data-ws-add],[data-ws-rm],[data-ws-edit],[data-ws-del],[data-ws-start],[data-ws-stats],[data-ws-new]');
        if (!c) return;
        const D = c.dataset;
        if (D.wsView) { view = D.wsView; UI.store.set('wsView', view); load(); }
        else if (D.wsDays) { days = +D.wsDays; UI.store.set('wsDays', days); load(); }
        else if (D.wsWorld !== undefined) { world = D.wsWorld === world ? '' : D.wsWorld; load(); }
        else if (D.wsSample) { c.disabled = true; api('ws_sample').then(r => { UI.toast(r.skipped ? T('Zuletzt vor wenigen Minuten gemessen – bitte etwas warten.') : T('Gemessen') + ': ' + r.count + ' ' + T('Welten')); load(); }).catch(x => { fail(x); c.disabled = false; }); }
        else if (D.wsAdd) { if (inv.length < 50) inv.push({ id: D.wsAdd, name: c.dataset.name }); refreshInv(); }
        else if (D.wsRm) { inv = inv.filter(f => f.id !== D.wsRm); refreshInv(); }
        else if (D.wsNew) { editing = 0; inv = []; load(); }
        else if (D.wsEdit) { const p = planData && planData.upcoming.concat(planData.past).find(x => x.id === +D.wsEdit); if (p) { editing = p.id; inv = p.invites.slice(); load(); } }
        else if (D.wsDel) { if ((await UI.confirmAsk(T('Treffen löschen?')))) api('ws_plan_delete', { id: D.wsDel }).then(() => { if (editing === +D.wsDel) { editing = 0; inv = []; } if (statsFor === +D.wsDel) statsFor = 0; load(); }).catch(fail); }
        else if (D.wsStart) { if ((await UI.confirmAsk(T('Instanz jetzt erstellen und alle auf der Liste einladen?')))) { c.disabled = true; api('ws_plan_start', { id: D.wsStart }).then(r => { UI.toast(r.msg); c.disabled = false; }).catch(x => { fail(x); c.disabled = false; }); } }
        else if (D.wsStats) { statsFor = +D.wsStats; if (box.querySelector('#wsPlanStats')) showPlanStats(statsFor); else load(); }
    });
    function refreshInv() {
        const a = box.querySelector('#wsInv'), b = box.querySelector('#wsHits'), q = box.querySelector('#wsFq'), t = box.querySelector('.ws-lbl');
        if (a) a.innerHTML = invChips(); if (b) b.innerHTML = friendHits(q ? q.value : ''); if (t) t.textContent = T('Einladungsliste') + ' (' + inv.length + ')';
    }
    box.addEventListener('input', e => { if (e.target.id === 'wsFq') { const b = box.querySelector('#wsHits'); if (b) b.innerHTML = friendHits(e.target.value); } });
    box.addEventListener('change', e => { if (e.target.id === 'wsWorldSel') { world = e.target.value; load(); } });
    box.addEventListener('submit', e => {
        if (e.target.id !== 'wsForm') return;
        e.preventDefault();
        const f = e.target, v = n => f.elements[n].value;
        const starts = Math.floor(new Date(v('starts')).getTime() / 1000);
        api('ws_plan_save', { id: v('id'), world: v('world'), title: v('title'), starts, minutes: v('minutes'), access: v('access'), region: v('region'), remind: v('remind'), note: v('note'), invites: JSON.stringify(inv) })
            .then(r => { UI.toast(T(r.msg)); editing = 0; inv = []; load(); }).catch(fail);
    });
    window.NexusWorldStudio = { open: load };
    const pane = document.querySelector('[data-pane=worldstudio]');
    if (pane && !pane.hidden) load();
})();
