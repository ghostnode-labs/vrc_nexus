/* VRC Nexus 9.9 – Erinnerungen & Treffen (alles lokal, backend/memories.js):
 *   - Startseiten-Widgets „📅 Heute vor einem Jahr“ und „🧭 Treffpunkte“ (Daten kommen mit home_data, siehe NexusMemories.home*),
 *   - Karten auf der Zeitleiste: „👥 Treffen-Zeitachse“ (wer, wo, wie lange – Tag/Woche, Personen filterbar) und „🧭 Treffpunkte“.
 * Kein Inline-Skript, Klicks über Delegation; Zeitachse auch als Text (Liste je Person) für Bildschirmleser und Tastatur. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const loc = () => (typeof window.nxLoc === 'function' ? window.nxLoc() : undefined);
    const hm = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? h + ' h ' + m + ' min' : Math.max(1, m) + ' min'; };
    const clock = s => new Date(s * 1000).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
    const dayName = s => new Date(s * 1000).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'numeric' });
    const empty = t => '<p class="muted small">' + esc(t) + '</p>';

    // ---------- Startseite ----------
    function homeToday(data, z) {
        const m = data && data.memories && data.memories.today;
        if (!m) return empty(T('Erinnerungen werden geladen …'));
        if (!m.on) return empty(T('Erinnerungen sind ausgeschaltet (Einstellungen → Sozial).'));
        if (!m.years.length) return empty(T('Heute vor einem Jahr war nichts im Spiel-Log – Erinnerungen entstehen, wenn VRC Nexus eine Weile mitläuft.'));
        const N = { s: 1, m: 2, l: 3, x: 4 }[z] || 1;
        return m.years.slice(0, N + 1).map(y => {
            const w = y.worlds.slice(0, N * 2);
            const photos = m.priv ? [] : y.photos.filter(p => p.rel).slice(0, N * 3);
            return '<div class="mem-year"><b>' + esc(y.ago === 1 ? T('Heute vor einem Jahr') : T('Heute vor') + ' ' + y.ago + ' ' + T('Jahren')) + '</b> <small class="muted">' + esc(new Date(y.day + 'T12:00').toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' })) + (y.playtime ? ' · ' + esc(hm(y.playtime)) : '') + '</small>'
                + (w.length ? '<ul class="mem-list">' + w.map(x => '<li>\uE03D ' + (x.wid ? '<a href="#" data-world="' + esc(x.wid) + '">' + esc(x.name) + '</a>' : esc(x.name)) + (x.friends.length ? ' <span class="muted small">' + esc(T('mit')) + ' ' + x.friends.slice(0, 4).map(f => '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a>').join(', ') + (x.friends.length > 4 ? ' +' + (x.friends.length - 4) : '') + '</span>' : '') + '</li>').join('') + '</ul>' : '')
                + (photos.length ? '<div class="mem-shots">' + photos.map(p => '<a href="nexus.php?shot=' + encodeURIComponent(p.rel) + '" target="_blank" rel="noopener" title="' + esc(p.world || p.title) + '"><img src="nexus.php?shot=' + encodeURIComponent(p.rel) + '&amp;t=1" alt="' + esc(T('Foto') + (p.world ? ' – ' + p.world : '')) + '" loading="lazy"></a>').join('') + '</div>'
                    : y.photo_count ? '<small class="muted">\uE046 ' + y.photo_count + ' ' + esc(T('Fotos')) + '</small>' : '')
                + (y.new_friends.length ? '<small class="mem-nf">\uE03A ' + esc(T('Neu befreundet:')) + ' ' + y.new_friends.map(f => '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a>').join(', ') + '</small>' : '')
                + (y.diary && !m.priv ? '<small class="mem-nf">\uE044 ' + esc((y.diary.star ? '\uE02E ' : '') + (y.diary.mood || '') + ' ' + y.diary.title) + '</small>' : '') + '</div>';
        }).join('') + '<button type="button" class="nc-link" data-h="tab" data-v="timeline">' + esc(T('Zeitleiste')) + ' →</button>';
    }
    function pointsHtml(p, n, home) {
        if (!p) return empty('…');
        if (!p.on) return empty(T('Treffpunkt-Vorschläge sind ausgeschaltet (Einstellungen → Sozial).'));
        if (!p.items.length) return empty(T('Noch keine Treffpunkte – sie entstehen aus deinen Begegnungen mit Freunden.')) + (p.hidden && !home ? '<button type="button" class="btn btn-sm" data-mpreset>' + esc(T('Ausgeblendete wieder zeigen')) + ' (' + p.hidden + ')</button>' : '');
        return p.items.slice(0, n).map(x => '<div class="sm-item"><b>\uE04E <a href="#" data-world="' + esc(x.wid) + '">' + esc(x.name) + '</a></b><small class="muted">' + esc(hm(x.secs)) + ' · ' + x.n + ' ' + esc(x.n === 1 ? T('Freund') : T('Freunde')) + '</small>'
            + '<details class="sm-why"><summary>' + esc(T('Warum?')) + '</summary><p class="small">' + esc(x.why) + '</p></details>'
            + (home ? '' : '<div class="nx-row"><button type="button" class="btn btn-sm" data-world="' + esc(x.wid) + '">' + esc(T('Welt öffnen')) + '</button><button type="button" class="btn btn-sm" data-mpdis="' + esc(x.wid) + '" aria-label="' + esc(T('Ausblenden') + ': ' + x.name) + '">' + esc(T('Ausblenden')) + '</button></div>') + '</div>').join('')
            + (home ? '' : '<div class="nx-row sm-foot">' + (p.hidden ? '<button type="button" class="btn btn-sm" data-mpreset>' + esc(T('Ausgeblendete wieder zeigen')) + ' (' + p.hidden + ')</button>' : '') + '<button type="button" class="btn btn-sm" data-mpoff>' + esc(T('Treffpunkte aus')) + '</button></div>');
    }
    function homePoints(data, z) { const m = data && data.memories; return pointsHtml(m && m.points, { s: 3, m: 5, l: 5, x: 5 }[z] || 3, true); }

    // ---------- Zeitleiste: Treffpunkte ----------
    function mountPoints(el) {
        if (!el) return;
        const paint = p => { el.innerHTML = '<h3>\uE04E ' + esc(T('Treffpunkte')) + '</h3><p class="muted small">' + esc(T('Welten, in denen deine Freunde gern sind – aus deinen eigenen Begegnungen der letzten 90 Tage, nur auf diesem Gerät.')) + '</p>' + pointsHtml(p, 5, false); };
        const load = () => UI.api('mem_points').then(paint).catch(e => { el.innerHTML = empty('\uE01E ' + e.message); });
        if (!el.dataset.mpBound) {
            el.dataset.mpBound = '1';
            el.addEventListener('click', e => {
                const d = e.target.closest('[data-mpdis]'); if (d) { UI.api('mem_points_dismiss', { wid: d.dataset.mpdis }).then(p => { paint(p); UI.toast(p.msg); }).catch(x => UI.toast(x.message, true)); return; }
                if (e.target.closest('[data-mpreset]')) { UI.api('mem_points_reset').then(paint).catch(x => UI.toast(x.message, true)); return; }
                if (e.target.closest('[data-mpoff]')) UI.api('mem_off', { kind: 'points' }).then(r => { UI.toast(r.msg); load(); }).catch(x => UI.toast(x.message, true));
            });
        }
        el.innerHTML = empty('…'); load();
    }

    // ---------- Zeitleiste: Treffen-Zeitachse ----------
    const S = { span: 'day', day: '', all: false, only: new Set(), data: null };
    function meetHtml(d) {
        const len = d.to - d.from, ticks = [];
        if (d.span === 'week') for (let i = 0; i < 7; i++) ticks.push([i / 7, dayName(d.from + i * 86400 + 43200)]);
        else for (let h = 0; h <= 24; h += 6) ticks.push([h / 24, String(h).padStart(2, '0') + ':00']);
        const head = '<div class="nx-row mt-bar"><span class="chips" role="group" aria-label="' + esc(T('Zeitraum')) + '">'
            + [['day', 'Tag'], ['week', 'Woche']].map(([k, l]) => '<button type="button" class="chip' + (d.span === k ? ' on' : '') + '" data-mtspan="' + k + '" aria-pressed="' + (d.span === k) + '">' + esc(T(l)) + '</button>').join('') + '</span>'
            + '<button type="button" class="btn btn-sm" data-mtgo="' + esc(d.prev) + '" aria-label="' + esc(T('Zurück')) + '">◀</button>'
            + '<label class="tl-jump"><span class="a11y-sr">' + esc(T('Datum')) + '</span><input type="date" data-mtday value="' + esc(d.day) + '"></label>'
            + '<button type="button" class="btn btn-sm" data-mtgo="' + esc(d.next) + '"' + (d.next ? '' : ' disabled') + ' aria-label="' + esc(T('Weiter')) + '">▶</button>'
            + '<label class="small mt-all"><input type="checkbox" data-mtall' + (S.all ? ' checked' : '') + '> ' + esc(T('auch Nicht-Freunde')) + '</label></div>';
        const pick = S.data && S.data.allPersons ? S.data.allPersons : d.persons;
        const filter = pick.length ? '<div class="chips mt-who" role="group" aria-label="' + esc(T('Personen filtern')) + '">' + pick.slice(0, 30).map(p => '<button type="button" class="chip' + (S.only.has(p.key) ? ' on' : '') + '" data-mtp="' + esc(p.key) + '" aria-pressed="' + S.only.has(p.key) + '">' + esc(p.name) + '</button>').join('')
            + (S.only.size ? '<button type="button" class="nc-link" data-mtclear>' + esc(T('alle zeigen')) + '</button>' : '') + '</div>' : '';
        if (!d.persons.length) return head + filter + empty(T('In diesem Zeitraum keine Begegnungen im Spiel-Log.'));
        const axis = '<div class="mt-row mt-axis" aria-hidden="true"><span></span><div class="mt-track">' + ticks.map(([x, l]) => '<i style="left:' + (x * 100).toFixed(2) + '%">' + esc(l) + '</i>').join('') + '</div></div>';
        const rows = d.persons.map(p => '<div class="mt-row" role="listitem"><span class="mt-name"><a href="#"' + (p.id ? ' data-user="' + esc(p.id) + '"' : '') + '>' + esc(p.name) + '</a><small>' + esc(hm(p.total)) + '</small></span>'
            + '<div class="mt-track">' + p.segs.map(s => '<span class="mt-seg" style="left:' + ((s.s - d.from) / len * 100).toFixed(3) + '%;width:' + Math.max(0.4, (s.e - s.s) / len * 100).toFixed(3) + '%" title="' + esc(s.world + ' · ' + (d.span === 'week' ? dayName(s.s) + ' ' : '') + clock(s.s) + '–' + clock(s.e)) + '"></span>').join('') + '</div>'
            + '<ul class="a11y-sr">' + p.segs.map(s => '<li>' + esc(s.world + ', ' + (d.span === 'week' ? dayName(s.s) + ' ' : '') + clock(s.s) + '–' + clock(s.e) + ' (' + hm(s.e - s.s) + ')') + '</li>').join('') + '</ul></div>').join('');
        return head + filter + '<p class="muted small" role="status">' + d.persons.length + ' ' + esc(d.persons.length === 1 ? T('Person') : T('Personen')) + ' · ' + esc(hm(d.total)) + ' ' + esc(T('gemeinsam')) + '</p>'
            + '<div class="mt-grid" role="list" aria-label="' + esc(T('Treffen-Zeitachse')) + '">' + axis + rows + '</div>';
    }
    function mountMeet(el) {
        if (!el) return;
        const paint = () => { el.innerHTML = '<h3>\uE03A ' + esc(T('Treffen-Zeitachse')) + '</h3><p class="muted small">' + esc(T('Wer, wo, wie lange – aus deinem Spiel-Log, nichts verlässt das Gerät.')) + '</p>' + (S.data ? meetHtml(S.data) : empty('…')); };
        const load = () => UI.api('mem_meet', { span: S.span, day: S.day, all: S.all ? '1' : '0', persons: [...S.only].join(',') }).then(d => {
            if (!S.only.size) d.allPersons = d.persons; else if (S.data && S.data.allPersons) d.allPersons = S.data.allPersons;
            S.data = d; S.day = d.day; paint();
        }).catch(e => { el.innerHTML = empty('\uE01E ' + e.message); });
        if (!el.dataset.mtBound) {
            el.dataset.mtBound = '1';
            el.addEventListener('click', e => {
                const sp = e.target.closest('[data-mtspan]'); if (sp) { S.span = sp.dataset.mtspan; load(); return; }
                const g = e.target.closest('[data-mtgo]'); if (g && g.dataset.mtgo) { S.day = g.dataset.mtgo; load(); return; }
                const p = e.target.closest('[data-mtp]'); if (p) { const k = p.dataset.mtp; if (S.only.has(k)) S.only.delete(k); else S.only.add(k); load(); return; }
                if (e.target.closest('[data-mtclear]')) { S.only.clear(); load(); }
            });
            el.addEventListener('change', e => {
                if (e.target.matches('[data-mtday]') && e.target.value) { S.day = e.target.value; load(); }
                if (e.target.matches('[data-mtall]')) { S.all = e.target.checked; S.only.clear(); if (S.data) S.data.allPersons = null; load(); }
            });
        }
        paint(); load();
    }
    window.NexusMemories = { homeToday, homePoints, mountPoints, mountMeet };
})();
