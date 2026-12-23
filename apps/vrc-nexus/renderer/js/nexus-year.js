/* VRC Nexus 9.4 – 🎉 Mein VRChat-Jahr: Jahresrückblick nur aus den lokalen Daten (Spiel-Log, Freundes-Verlauf).
 * Jahr wählen, Vergleich mit dem Vorjahr, Heatmap (Wochentag × Stunde) als Tabelle mit Textwerten, Teilen-Karte als PNG,
 * lokal im Fenster gezeichnet (kein Upload, nichts verlässt den PC) – auf Wunsch ohne Namen. Nie 18+-Daten. Kein Inline-Skript. */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('yearBox');
    if (!UI || !box) return;
    const { esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const loc = () => (window.nxLoc ? window.nxLoc() : 'de-DE');
    const num = n => Number(n || 0).toLocaleString(loc());
    const hm = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? num(h) + ' h ' + m + ' min' : m + ' min'; };
    const hours = s => num(Math.round(s / 360) / 10) + ' h';
    const cur = new Date().getFullYear();
    let year = cur, data = null, hide = !!UI.store.get('yearHide', false), busy = 0;
    const wd = i => new Date(2024, 0, 1 + i).toLocaleDateString(loc(), { weekday: 'short' });            // 1.1.2024 war ein Montag
    const wdLong = i => new Date(2024, 0, 1 + i).toLocaleDateString(loc(), { weekday: 'long' });
    const mon = i => new Date(2024, i, 1).toLocaleDateString(loc(), { month: 'short' });
    const dt = ts => new Date(ts * 1000).toLocaleString(loc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const dd = iso => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'long' }); };

    /** Vergleich zum Vorjahr als Text (mit Pfeil, nie nur Farbe) */
    function delta(now, before) {
        if (!data || !data.prev) return '';
        if (!before) return now ? '<small class="yr-d">' + esc(T('neu gegenüber') + ' ' + data.prev.year) + '</small>' : '';
        const p = Math.round((now - before) / before * 100);
        if (!p) return '<small class="yr-d">= ' + esc(String(data.prev.year)) + '</small>';
        return '<small class="yr-d">' + (p > 0 ? '▲ +' : '▼ ') + p + ' % ' + esc(T('gegenüber') + ' ' + data.prev.year) + '</small>';
    }
    function rows(list, fmt) {
        return list.length ? list.map((x, i) => '<div class="rc-row"><b>' + (i + 1) + '.</b> ' + fmt(x) + '</div>').join('') : '<p class="muted">–</p>';
    }
    function kpi(ic, val, label, d) { return '<div><span aria-hidden="true">' + ic + '</span><b>' + esc(String(val)) + '</b><small>' + esc(T(label)) + '</small>' + (d || '') + '</div>'; }

    /** Heatmap: echte Tabelle mit Zeilen-/Spaltenköpfen; jede Zelle trägt ihren Wert auch als Text (Screenreader) und als Tooltip */
    function heatmap(d) {
        const max = Math.max(1, ...d.heat.flat());
        const lvl = s => (s <= 0 ? 0 : Math.min(4, 1 + Math.floor(s / max * 3.999)));
        let h = '<div class="yr-heatwrap"><table class="yr-heat"><caption class="a11y-sr">' + esc(T('Wann du spielst: Minuten je Wochentag und Stunde')) + '</caption><thead><tr><td></td>'
            + [...Array(8)].map((_, i) => '<th scope="col" colspan="3">' + i * 3 + '</th>').join('') + '</tr></thead><tbody>';
        for (let r = 0; r < 7; r++) {
            h += '<tr><th scope="row">' + esc(wd(r)) + '</th>' + d.heat[r].map((s, c) => {
                const m = Math.round(s / 60);
                return '<td class="yr-h' + lvl(s) + '" title="' + esc(wdLong(r) + ', ' + c + ':00 – ' + m + ' min') + '"><span class="a11y-sr">' + m + ' min</span></td>';
            }).join('') + '</tr>';
        }
        h += '</tbody></table></div><div class="yr-legend" aria-hidden="true"><small>' + esc(T('weniger')) + '</small>' + [0, 1, 2, 3, 4].map(i => '<i class="yr-h' + i + '"></i>').join('') + '<small>' + esc(T('mehr')) + '</small></div>';
        const pc = d.peak_cell;
        h += '<p class="small">' + (pc ? esc(T('Meist spielst du')) + ' <b>' + esc(wdLong(pc.weekday)) + '</b> ' + esc(T('gegen')) + ' <b>' + pc.hour + ' ' + esc(T('Uhr')) + '</b>.' : '<span class="muted">' + esc(T('Noch keine Spielzeit in diesem Jahr.')) + '</span>') + '</p>';
        return h;
    }
    function months(d) {
        const max = Math.max(1, ...d.by_month);
        return '<div class="rc-bars" role="img" aria-label="' + esc(T('Spielzeit je Monat') + ': ' + d.by_month.map((s, i) => mon(i) + ' ' + hours(s)).join(', ')) + '">'
            + d.by_month.map((s, i) => '<div title="' + esc(mon(i) + ': ' + hm(s)) + '"><i style="height:' + Math.max(2, s / max * 100) + '%"></i><small>' + esc(mon(i)) + '</small></div>').join('') + '</div>';
    }
    function render() {
        const d = data, t = d.totals, p = d.prev ? d.prev.totals : null, pv = k => (p ? p[k] : 0);
        const toolbar = '<div class="nx-row rc-bar"><span class="chips" id="yrYears" role="group" aria-label="' + esc(T('Jahr wählen')) + '">'
            + d.years.map(y => '<button type="button" class="chip' + (y === d.year ? ' on' : '') + '" data-yr="' + y + '" aria-pressed="' + (y === d.year) + '">' + y + '</button>').join('') + '</span>'
            + '<span class="nx-row"><label class="yr-hide"><input type="checkbox" id="yrHide"' + (hide ? ' checked' : '') + '> ' + esc(T('Namen auf der Karte ausblenden')) + '</label>'
            + '<button type="button" class="btn btn-sm btn-gold" data-yr-png>\uE045 ' + esc(T('Karte als Bild speichern')) + '</button></span></div>';
        if (d.empty) {
            box.innerHTML = toolbar + '<div class="nc-empty">' + esc(T('Für ' + d.year + ' gibt es noch keine Daten. Der Jahresrückblick entsteht aus dem Spiel-Log – er füllt sich, sobald VRChat mit VRC Nexus läuft.')) + '</div>';
            return;
        }
        const hero = '<section class="panel sz-xl rc-hero" data-card="jahr-ueberblick"><h2>\uE071 ' + esc(T('Mein VRChat-Jahr')) + ' ' + d.year + '</h2><div class="rc-kpis">'
            + kpi('\uE02A', hm(t.playtime), 'Spielzeit', delta(t.playtime, pv('playtime'))) + kpi('\uE05C', num(t.sessions), 'Sitzungen', delta(t.sessions, pv('sessions')))
            + kpi('\uE04D', num(t.active_days), 'aktive Tage', delta(t.active_days, pv('active_days'))) + kpi('\uE03D', num(t.worlds), 'Welten', delta(t.worlds, pv('worlds')))
            + kpi('\uE039', num(t.people), 'Leute getroffen', delta(t.people, pv('people'))) + kpi('\uE02F', num(t.new_friends), 'neue Freunde', delta(t.new_friends, pv('new_friends')))
            + kpi('\uE046', num(t.photos), 'Fotos', delta(t.photos, pv('photos'))) + kpi('\uE06E', num(t.avatars), 'Avatare getragen', delta(t.avatars, pv('avatars'))) + '</div>'
            + (d.prev ? '' : '<p class="muted small">' + esc(T('Kein Vorjahr zum Vergleichen in den Daten.')) + '</p>') + '</section>';
        const hl = [];
        if (d.streak.days > 1) hl.push('\uE066 ' + esc(T('Längste Serie')) + ': <b>' + d.streak.days + ' ' + esc(T('Tage in Folge')) + '</b> (' + esc(dd(d.streak.from)) + ' – ' + esc(dd(d.streak.to)) + ')');
        if (d.longest_session) hl.push('\uE063 ' + esc(T('Längste Sitzung')) + ': <b>' + esc(hm(d.longest_session.seconds)) + '</b> (' + esc(dt(d.longest_session.start)) + ')');
        if (d.busiest_days.length) hl.push('\uE04D ' + esc(T('Meistgespielter Tag')) + ': <b>' + esc(dd(d.busiest_days[0].date)) + '</b> – ' + esc(hm(d.busiest_days[0].seconds)));
        if (d.first_session) hl.push('\uE045 ' + esc(T('Erste Sitzung')) + ': ' + esc(dt(d.first_session.start)) + ' · ' + esc(d.first_session.world || '–'));
        if (d.last_session) hl.push('\uE068 ' + esc(T('Letzte Sitzung')) + ': ' + esc(dt(d.last_session.start)) + ' · ' + esc(d.last_session.world || '–'));
        const cards = '<div class="rc-grid">' + hero
            + '<section class="panel sz-xl" data-card="jahr-heatmap"><h3>\uE066 ' + esc(T('Wann du spielst')) + '</h3>' + heatmap(d) + '</section>'
            + '<section class="panel sz-m" data-card="jahr-monate"><h3>\uE054 ' + esc(T('Spielzeit je Monat')) + '</h3>' + months(d) + '</section>'
            + '<section class="panel sz-m" data-card="jahr-highlights"><h3>\uE071 ' + esc(T('Highlights')) + '</h3>' + (hl.length ? hl.map(x => '<p class="yr-hl">' + x + '</p>').join('') : '<p class="muted">–</p>')
            + (d.busiest_days.length > 1 ? '<h4>' + esc(T('Meistgespielte Tage')) + '</h4>' + rows(d.busiest_days, x => esc(dd(x.date)) + '<span>' + esc(hm(x.seconds)) + '</span>') : '') + '</section>'
            + '<section class="panel sz-m" data-card="jahr-welten"><h3>\uE03D ' + esc(T('Top-Welten')) + '</h3>' + rows(d.top_worlds, w => '<span class="yr-nm">' + esc(w.name || '–') + '</span><span>' + esc(hm(w.seconds)) + ' · ' + w.visits + '×</span>') + '</section>'
            + '<section class="panel sz-m" data-card="jahr-leute"><h3>\uE03A ' + esc(T('Am meisten Zeit mit')) + '</h3>' + rows(d.top_people, x => (x.friend ? '\uE02F ' : '') + '<span class="yr-nm">' + esc(x.name) + '</span><span>' + esc(hm(x.seconds)) + ' · ' + x.meets + '×</span>') + '</section>'
            + '<section class="panel sz-m" data-card="jahr-freunde"><h3>\uE02F ' + esc(T('Freunde, die du oft getroffen hast')) + '</h3>' + rows(d.top_friends, x => '<span class="yr-nm">' + esc(x.name) + '</span><span>' + esc(hm(x.seconds)) + ' · ' + x.meets + '×</span>') + '</section>'
            + '<section class="panel sz-m" data-card="jahr-neue-freunde"><h3>\uE03A ' + esc(T('Neue Freunde')) + ' (' + num(t.new_friends) + ')</h3>' + (d.new_friends.length ? d.new_friends.map(f => '<div class="rc-row"><span class="yr-nm">' + esc(f.name) + '</span><span>' + esc(new Date(f.ts * 1000).toLocaleDateString(loc())) + '</span></div>').join('') : '<p class="muted">–</p>') + '</section>'
            + '<section class="panel sz-m" data-card="jahr-avatare"><h3>\uE06E ' + esc(T('Avatare')) + '</h3>' + rows(d.avatars, a => '<span class="yr-nm">' + esc(a.name) + '</span><span>' + a.n + '× ' + esc(T('gewechselt')) + '</span>') + '</section>'
            + '<section class="panel sz-xl" data-card="jahr-karte"><h3>\uE045 ' + esc(T('Teilen-Karte')) + '</h3><p class="muted small">' + esc(T('Wird nur hier im Fenster gezeichnet – nichts wird hochgeladen. Mit „Namen ausblenden“ stehen keine Namen von Leuten, Welten oder Avataren darauf.')) + '</p>'
            + '<canvas id="yrCard" class="yr-card" width="1080" height="1350" role="img" aria-label="' + esc(T('Vorschau der Teilen-Karte')) + '"></canvas></section></div>';
        box.innerHTML = toolbar + cards;
        drawCard(box.querySelector('#yrCard'), d, hide);
    }

    // ---------- Teilen-Karte (Canvas, lokal) ----------
    function fit(ctx, text, w) {
        if (ctx.measureText(text).width <= w) return text;
        let s = Array.from(text);
        while (s.length > 1 && ctx.measureText(s.join('') + '…').width > w) s.pop();
        return s.join('') + '…';
    }
    function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function drawCard(cv, d, hideNames) {
        if (!cv || !cv.getContext) return;
        const c = cv.getContext('2d'), W = 1080, H = 1350, F = '"GN Zeichen", system-ui, "Segoe UI", Roboto, Arial, sans-serif', t = d.totals;
        const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#06101c'); g.addColorStop(1, '#14233a');
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        c.fillStyle = 'rgba(56,213,230,0.10)'; c.beginPath(); c.arc(W - 120, 140, 260, 0, Math.PI * 2); c.fill();
        c.textBaseline = 'alphabetic'; c.textAlign = 'left';
        c.fillStyle = '#38d5e6'; c.font = '700 40px ' + F; c.fillText('VRC NEXUS', 72, 110);
        c.fillStyle = '#ffffff'; c.font = '800 84px ' + F; c.fillText(fit(c, T('Mein VRChat-Jahr'), W - 144), 72, 215);
        c.fillStyle = '#f3c262'; c.font = '800 150px ' + F; c.fillText(String(d.year), 72, 360);
        c.fillStyle = '#ffffff'; c.font = '700 96px ' + F; c.fillText(hm(t.playtime), 72, 500);
        c.fillStyle = '#b9c7da'; c.font = '500 36px ' + F; c.fillText(T('Spielzeit'), 72, 548);
        const stats = [[t.sessions, 'Sitzungen'], [t.active_days, 'aktive Tage'], [t.worlds, 'Welten'], [t.people, 'Leute getroffen'], [t.new_friends, 'neue Freunde'], [t.photos, 'Fotos']];
        stats.forEach((s, i) => {
            const x = 72 + (i % 3) * 320, y = 600 + Math.floor(i / 3) * 150;
            c.fillStyle = 'rgba(255,255,255,0.07)'; rr(c, x, y, 296, 126, 22); c.fill();
            c.fillStyle = '#ffffff'; c.font = '800 54px ' + F; c.fillText(fit(c, num(s[0]), 260), x + 22, y + 66);
            c.fillStyle = '#b9c7da'; c.font = '500 28px ' + F; c.fillText(fit(c, T(s[1]), 260), x + 22, y + 104);
        });
        // Wochentage
        const mx = Math.max(1, ...d.by_weekday);
        c.fillStyle = '#b9c7da'; c.font = '600 30px ' + F; c.fillText(T('Wann du spielst'), 72, 930);
        d.by_weekday.forEach((s, i) => {
            const x = 72 + i * 140, hh = Math.max(6, s / mx * 130);
            c.fillStyle = '#38d5e6'; rr(c, x, 1090 - hh, 112, hh, 10); c.fill();
            c.fillStyle = '#b9c7da'; c.font = '500 28px ' + F; c.textAlign = 'center'; c.fillText(wd(i), x + 56, 1128); c.textAlign = 'left';
        });
        // Top 3 (ohne Namen: nur Platzhalter)
        const lists = [['\uE03D ' + T('Top-Welten'), d.top_worlds.slice(0, 3).map(w => w.name || '–')], ['\uE03A ' + T('Am meisten Zeit mit'), d.top_people.slice(0, 3).map(p => p.name)]];
        lists.forEach(([title, items], k) => {
            const x = 72 + k * 480;
            c.fillStyle = '#f3c262'; c.font = '700 30px ' + F; c.fillText(fit(c, title, 440), x, 1190);
            c.fillStyle = '#ffffff'; c.font = '500 30px ' + F;
            items.forEach((n, i) => c.fillText(fit(c, (i + 1) + '. ' + (hideNames ? '••••••' : n), 440), x, 1232 + i * 40));
        });
        c.fillStyle = '#7f90a8'; c.font = '500 26px ' + F; c.textAlign = 'right'; c.fillText(T('lokal erstellt – nichts wurde hochgeladen'), W - 72, 1318); c.textAlign = 'left';
    }
    function savePng() {
        const cv = box.querySelector('#yrCard'); if (!cv) return;
        drawCard(cv, data, hide);
        cv.toBlob(b => {
            if (!b) { UI.toast(T('Das Bild konnte nicht erzeugt werden.'), true); return; }
            const name = 'vrc-nexus-jahr-' + data.year + (hide ? '-ohne-namen' : '') + '.png';
            try {
                const f = new File([b], name, { type: 'image/png' });
                if (window.NexusMobile && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f], title: name }).catch(() => {}); return; }
            } catch (e) { /* egal – normal speichern */ }
            const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            UI.toast(T('Bild gespeichert.'));
        }, 'image/png');
    }

    function load(y) {
        const my = ++busy;
        year = y || year;
        box.innerHTML = '<div class="vx-loading">…</div>';
        UI.api('ins_year', { year }).then(d => { if (my !== busy) return; data = d; year = d.year; render(); }).catch(e => { if (my === busy) box.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; });
    }
    box.addEventListener('click', e => {
        const y = e.target.closest('[data-yr]'); if (y) { load(+y.dataset.yr); return; }
        if (e.target.closest('[data-yr-png]')) savePng();
    });
    box.addEventListener('change', e => {
        if (e.target.id !== 'yrHide') return;
        hide = e.target.checked; UI.store.set('yearHide', hide);
        const cv = box.querySelector('#yrCard'); if (cv && data) drawCard(cv, data, hide);
    });
    window.NexusYear = { open: () => load(year), drawCard };
    const pane = document.querySelector('[data-pane=year]');
    if (pane && !pane.hidden) load(year);
})();
