/* VRC Nexus 9.4 – 🗓 Zeitleiste über alles: Treffen, Weltbesuche, Fotos, Chats, Events, Planer, neue Freunde, Tagebuch, Jahres-Highlights.
 * Daten nur lokal (backend/timeline.js, Aktion tl_list). Filter je Art, Suche, Zeitraum, Sprung zu einem Datum, nach Tagen gruppiert.
 * Virtuelle Liste: nur die sichtbaren Zeilen stehen im DOM (Zeilenhöhen werden gemessen – passt auch bei großer Schrift/Zoom).
 * Nie 18+ (das Backend liefert so etwas nicht), Privat-Modus/Panik: Chats, Foto-Namen, Tagebuch-Texte fehlen. Kein Inline-Skript. */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('tlBox');
    if (!UI || !box) return;
    const { esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const loc = () => (window.nxLoc ? window.nxLoc() : 'de-DE');
    const KIND = {
        meet: ['\uE03A', 'Treffen'], visit: ['\uE03D', 'Weltbesuche'], photo: ['\uE046', 'Fotos'], chat: ['\uE03F', 'Chats'], event: ['\uE04D', 'Events'],
        plan: ['\uE03D', 'Geplant'], friend: ['\uE03A', 'Neue Freunde'], diary: ['\uE044', 'Tagebuch'], highlight: ['\uE071', 'Highlights'],
    };
    const RANGES = [[30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr'], [0, 'Alles']];
    const st = UI.store;
    let days = +st.get('tlDays', 90), off = new Set(st.get('tlOff', []) || []), q = '', data = null, busy = 0, rows = [], pos = [], hH = 36, iH = 60, pendingJump = '', qTimer = null;
    if (!RANGES.some(r => r[0] === days)) days = 90;

    const pad = n => String(n).padStart(2, '0');
    const dayKey = s => { const d = new Date(s * 1000); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    const dayLabel = k => { const d = new Date(k + 'T12:00:00'); return d.toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
    const time = s => new Date(s * 1000).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
    const hm = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + ' h ' + m + ' min' : Math.max(1, m) + ' min'; };
    const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    function sub(it) {
        const p = [];
        switch (it.k) {
            case 'meet': case 'visit': {
                if (it.friends && it.friends.length) p.push(T('mit') + ' ' + it.friends.slice(0, 4).map(f => f.name).join(', ') + (it.friends.length > 4 ? ' +' + (it.friends.length - 4) : ''));
                if (it.others) p.push(it.others + ' ' + T('weitere Leute'));
                if (it.end > it.ts) p.push(hm(it.end - it.ts));
                if (it.photos) p.push('\uE046 ' + it.photos);
                break;
            }
            case 'photo': if (it.world) p.push(it.world); if (it.file) p.push(T('aus dem Bilder-Ordner')); break;
            case 'chat': p.push(it.n + ' ' + T(it.n === 1 ? 'Nachricht' : 'Nachrichten') + (it.group ? ' · ' + T('Gruppe') : '')); break;
            case 'event': if (it.sub) p.push(it.sub); if (it.end > it.ts) p.push(time(it.ts) + '–' + time(it.end)); if (it.mine) p.push('\uE02E ' + T('interessiert')); break;
            case 'plan': if (it.sub && it.sub !== it.title) p.push(it.sub); if (it.end > it.ts) p.push(hm(it.end - it.ts)); if (it.ts > Date.now() / 1000) p.push(T('geplant')); break;
            case 'friend': p.push(T('neu in deiner Freundesliste')); break;
            case 'diary': if (it.mood) p.push(it.mood); if (it.star) p.push('\uE02E'); break;
            case 'highlight': if (it.sub) p.push(it.sub); if (it.seconds) p.push(hm(it.seconds)); break;
        }
        return p.join(' · ');
    }
    function act(it, i) {
        const b = (a, label) => '<button type="button" class="btn btn-sm" data-tla="' + a + '" data-i="' + i + '">' + esc(T(label)) + '</button>';
        if ((it.k === 'meet' || it.k === 'visit' || it.k === 'plan') && /^wrld_/.test(it.wid || '')) return b('world', 'Welt');
        if (it.k === 'friend' && /^usr_/.test(it.uid || '')) return b('user', 'Profil');
        if (it.k === 'photo' && it.rel) return '<a class="btn btn-sm" href="nexus.php?shot=' + encodeURIComponent(it.rel) + '" target="_blank" rel="noopener">' + esc(T('Ansehen')) + '</a>';
        if (it.k === 'chat') return b('chat', 'Chat');
        if (it.k === 'event') return b('cal', 'Kalender');
        if (it.k === 'diary') return b('diary', 'Tagebuch');
        return '';
    }
    const hay = it => fold([it.title, it.sub, it.world, (it.friends || []).map(f => f.name).join(' '), T((KIND[it.k] || [])[1] || '')].join(' '));

    /** gefilterte, nach Tagen gruppierte Zeilen (neueste zuerst) */
    function build() {
        rows = [];
        if (!data) return;
        const needle = fold(q.trim()).split(/\s+/).filter(Boolean);
        let last = '', head = null;
        for (const it of data.items) {
            if (off.has(it.k)) continue;
            if (needle.length) { const h = it._h || (it._h = hay(it)); if (!needle.every(n => h.includes(n))) continue; }
            const k = dayKey(it.ts);
            if (k !== last) { head = { h: true, day: k, n: 0 }; rows.push(head); last = k; }
            head.n++;
            rows.push({ it });
        }
    }
    function layout() {
        pos = new Array(rows.length + 1);
        let y = 0;
        for (let i = 0; i < rows.length; i++) { pos[i] = y; y += rows[i].h ? hH : iH; }
        pos[rows.length] = y;
    }
    function rowHtml(r, i) {
        if (r.h) return '<div class="tl-day" role="heading" aria-level="3" style="top:' + pos[i] + 'px">' + esc(dayLabel(r.day)) + ' <small>· ' + r.n + ' ' + esc(T(r.n === 1 ? 'Eintrag' : 'Einträge')) + '</small></div>';
        const it = r.it, k = KIND[it.k] || ['•', ''];
        return '<div class="tl-row tl-k-' + it.k + '" role="listitem" style="top:' + pos[i] + 'px"><span class="tl-ic" aria-hidden="true">' + k[0] + '</span>'
            + '<span class="tl-time">' + esc(it.k === 'diary' || it.hl === 'busiest' || it.hl === 'streak' ? T('Tag') : time(it.ts)) + '</span>'
            + '<span class="tl-main"><b class="tl-t" title="' + esc(it.title) + '">' + '<span class="a11y-sr">' + esc(T(k[1])) + ': </span>' + esc(it.title) + '</b><small class="tl-s">' + esc(sub(it)) + '</small></span>'
            + '<span class="tl-act">' + act(it, it.i) + '</span></div>';
    }
    /** nur den sichtbaren Ausschnitt (+ Puffer) zeichnen */
    function paint() {
        const sc = box.querySelector('#tlScroll'), sp = box.querySelector('#tlSp');
        if (!sc || !sp) return;
        const top = sc.scrollTop, bottom = top + sc.clientHeight;
        let a = 0, b = rows.length;
        // binäre Suche nach der ersten sichtbaren Zeile
        let lo = 0, hi = rows.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (pos[m + 1] <= top) lo = m + 1; else hi = m; }
        a = Math.max(0, lo - 8);
        b = a; while (b < rows.length && pos[b] < bottom) b++;
        b = Math.min(rows.length, b + 8);
        // Tageskopf der ersten Zeile immer mitzeichnen (Kontext beim Springen)
        let h = '';
        for (let i = a; i < b; i++) h += rowHtml(rows[i], i);
        const keepFocus = document.activeElement && sp.contains(document.activeElement) ? document.activeElement.dataset.i + '|' + document.activeElement.dataset.tla : '';
        sp.innerHTML = h;
        if (keepFocus) { const [i, x] = keepFocus.split('|'); const el = sp.querySelector('[data-i="' + i + '"][data-tla="' + x + '"]'); if (el) el.focus({ preventScroll: true }); }
        const cur = box.querySelector('#tlCur'); if (cur) { let d = ''; for (let i = Math.min(lo, rows.length - 1); i >= 0; i--) if (rows[i] && rows[i].h) { d = rows[i].day; break; } cur.textContent = d ? dayLabel(d) : ''; }
    }
    /** Zeilenhöhen messen (Schriftgröße, Zoom, Dichte wirken sich aus) */
    function measure() {
        const sp = box.querySelector('#tlSp'); if (!sp) return;
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;left:0;right:0;top:0';
        probe.innerHTML = '<div class="tl-day" style="position:static">X</div><div class="tl-row" style="position:static"><span class="tl-ic">X</span><span class="tl-time">00:00</span><span class="tl-main"><b class="tl-t">X</b><small class="tl-s">X</small></span><span class="tl-act"><button type="button" class="btn btn-sm">X</button></span></div>';
        sp.appendChild(probe);
        const [d, r] = probe.children;
        hH = Math.max(28, Math.ceil(d.getBoundingClientRect().height)); iH = Math.max(44, Math.ceil(r.getBoundingClientRect().height));
        probe.remove();
    }
    function refreshList() {
        build(); measure(); layout();
        const sp = box.querySelector('#tlSp'), stat = box.querySelector('#tlStat');
        if (sp) sp.style.height = pos[rows.length] + 'px';
        const n = rows.filter(r => !r.h).length;
        if (stat) stat.textContent = n ? n + ' ' + T(n === 1 ? 'Eintrag' : 'Einträge') + (q.trim() ? ' · „' + q.trim() + '“' : '') + (data.truncated ? ' · ' + T('Liste gekürzt – Zeitraum verkleinern') : '') : T('Keine Einträge für diese Auswahl.');
        const sc = box.querySelector('#tlScroll'); if (sc) { sc.hidden = !n; if (pendingJump) { const j = pendingJump; pendingJump = ''; jump(j); } else paint(); }
    }
    function jump(day) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !data) return;
        const tgt = Math.floor(new Date(day + 'T23:59:59').getTime() / 1000);
        if (days && tgt < data.from) { days = 0; st.set('tlDays', 0); pendingJump = day; return load(); }   // älter als der Zeitraum → alles laden
        let i = rows.findIndex(r => r.h && r.day <= day);
        if (i < 0) i = Math.max(0, rows.length - 1);
        const sc = box.querySelector('#tlScroll'); if (!sc) return;
        sc.scrollTop = pos[i] || 0; paint();
        const found = rows[i] && rows[i].h && rows[i].day === day;
        UI.toast(found ? '\uE04D ' + dayLabel(day) : T('An diesem Tag gibt es nichts – nächster älterer Eintrag gezeigt.'));
    }

    function render() {
        const d = data, c = d.counts || {};
        const today = dayKey(Date.now() / 1000);
        box.innerHTML = '<div class="rc-grid">'
            + '<section class="panel sz-xl" data-card="zeitleiste-filter"><h2>\uE04D ' + esc(T('Zeitleiste')) + '</h2>'
            + '<p class="muted small">' + esc(T('Treffen, Fotos, Chats, Events und Highlights an einem Ort – nur aus deinen lokalen Daten, nichts verlässt den PC.')) + '</p>'
            + (d.priv ? '<p class="small tl-priv" role="note">\uE05D ' + esc(T('Privat-Modus: Chats, Foto-Namen und Tagebuch-Texte sind ausgeblendet.')) + '</p>' : '')
            + '<div class="nx-row tl-bar"><span class="chips" role="group" aria-label="' + esc(T('Zeitraum')) + '">'
            + RANGES.map(([n, l]) => '<button type="button" class="chip' + (n === days ? ' on' : '') + '" data-tlr="' + n + '" aria-pressed="' + (n === days) + '">' + esc(T(l)) + '</button>').join('') + '</span>'
            + '<label class="tl-jump"><span>' + esc(T('Springe zu')) + '</span><input type="date" id="tlDate" max="' + esc(dayKey(d.to)) + '" value="' + esc(today) + '"></label>'
            + '<button type="button" class="btn btn-sm btn-gold" data-tljump>' + esc(T('Springen')) + '</button></div>'
            + '<div class="chips tl-kinds" role="group" aria-label="' + esc(T('Was anzeigen')) + '">'
            + Object.entries(KIND).map(([k, [ic, l]]) => '<button type="button" class="chip' + (off.has(k) ? '' : ' on') + '" data-tlk="' + k + '" aria-pressed="' + !off.has(k) + '"><span aria-hidden="true">' + ic + '</span> ' + esc(T(l)) + ' <small>' + (c[k] || 0) + '</small></button>').join('') + '</div>'
            + '<input type="search" id="tlQ" class="tl-q" value="' + esc(q) + '" placeholder="' + esc(T('Suchen: Welt, Person, Event …')) + '" aria-label="' + esc(T('Zeitleiste durchsuchen')) + '" autocomplete="off" spellcheck="false">'
            + '</section>'
            + '<section class="panel sz-xl" data-card="zeitleiste-liste"><div class="nx-row tl-head"><b id="tlCur" aria-hidden="true"></b><small id="tlStat" class="muted" role="status" aria-live="polite"></small></div>'
            + (d.items.length ? '' : '<div class="nc-empty">' + esc(T('Noch keine Einträge. Die Zeitleiste füllt sich aus dem Spiel-Log, deinen Fotos, Chats, dem Kalender und dem Tagebuch – sobald VRChat mit VRC Nexus läuft.')) + '</div>')
            + '<div class="tl-scroll" id="tlScroll" tabindex="0" role="list" aria-label="' + esc(T('Einträge der Zeitleiste')) + '"><div class="tl-sp" id="tlSp"></div></div></section>'
            + '<section class="panel sz-m" id="tlSmart" data-card="vorschlaege"></section>'
            + '<section class="panel sz-m" id="tlPoints" data-card="treffpunkte"></section>'
            + '<section class="panel sz-xl" id="tlMeet" data-card="treffen-zeitachse"></section></div>';
        refreshList();
        if (window.NexusSmart) window.NexusSmart.mount(box.querySelector('#tlSmart'));
        if (window.NexusMemories) { window.NexusMemories.mountPoints(box.querySelector('#tlPoints')); window.NexusMemories.mountMeet(box.querySelector('#tlMeet')); }   // 9.9
    }
    function load() {
        const my = ++busy;
        if (!data) box.innerHTML = '<div class="vx-loading">…</div>';
        UI.api('tl_list', { days }).then(d => { if (my !== busy) return; data = d; render(); })
            .catch(e => { if (my === busy) box.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; });
    }

    let raf = 0;
    box.addEventListener('scroll', e => { if (e.target.id === 'tlScroll' && !raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }, true);
    window.addEventListener('resize', () => { if (data && box.querySelector('#tlScroll')) { const sc = box.querySelector('#tlScroll'); const ratio = sc.scrollTop / Math.max(1, pos[rows.length]); refreshList(); sc.scrollTop = ratio * pos[rows.length]; paint(); } });
    box.addEventListener('click', e => {
        const r = e.target.closest('[data-tlr]'); if (r) { days = +r.dataset.tlr; st.set('tlDays', days); load(); return; }
        const k = e.target.closest('[data-tlk]');
        if (k) { const x = k.dataset.tlk; if (off.has(x)) off.delete(x); else off.add(x); st.set('tlOff', [...off]); k.classList.toggle('on', !off.has(x)); k.setAttribute('aria-pressed', String(!off.has(x))); refreshList(); return; }
        if (e.target.closest('[data-tljump]')) { const v = (box.querySelector('#tlDate') || {}).value; if (v) jump(v); return; }
        const a = e.target.closest('[data-tla]');
        if (a && data) {
            const it = data.items[+a.dataset.i]; if (!it) return;
            if (a.dataset.tla === 'world') UI.openWorld(it.wid);
            else if (a.dataset.tla === 'user') UI.openUser(it.uid);
            else if (a.dataset.tla === 'chat') UI.tab('community', 'chat');
            else if (a.dataset.tla === 'cal') UI.tab('calendar');
            else if (a.dataset.tla === 'diary') UI.tab('diary');
        }
    });
    box.addEventListener('input', e => {
        if (e.target.id !== 'tlQ') return;
        q = e.target.value; clearTimeout(qTimer);
        qTimer = setTimeout(() => { const sc = box.querySelector('#tlScroll'); if (sc) sc.scrollTop = 0; refreshList(); }, 150);
    });
    box.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.id === 'tlDate') { e.preventDefault(); if (e.target.value) jump(e.target.value); }
        if (e.target.id === 'tlScroll' && (e.key === 'Home' || e.key === 'End')) { e.preventDefault(); e.target.scrollTop = e.key === 'Home' ? 0 : e.target.scrollHeight; paint(); }
    });

    window.NexusTimeline = {
        open(day) {
            const pane = document.querySelector('[data-pane=timeline]');
            if (day) pendingJump = day;
            if (pane && pane.hidden) { UI.tab('timeline'); return; }
            if (data && day) { pendingJump = ''; jump(day); return; }
            load();
        },
        _rows: () => rows.length,
    };
    const pane = document.querySelector('[data-pane=timeline]');
    if (pane && !pane.hidden) load();
})();
