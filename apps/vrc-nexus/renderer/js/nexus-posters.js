/* VRC Nexus – 9.9 🖼 Poster verwalten (Spiel & OSC → Poster): die VRChat-Poster des GhostNode-Kontos auflisten, Einstellungen und Bilder
 * ändern, Zeitplan setzen. Läuft über die Dashboard-Verbindung; die Webseite entscheidet nach den Rechten des Kontos, was erlaubt ist.
 * Eigene Umsetzung. Alles vom Server (Titel, Notizen, Adressen) ist Text: immer über esc() und mit data-no-i18n. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = (a, d) => UI.api(a, d), toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let box = null, list = null, cur = null, scope = 'mine', busy = false;

    const MODES = { fixed: '\uE04E Festes Bild', rotate: '\uE00D Rotation', schedule: '\uE04D Nach Zeitplan' };
    const LEVELS = { view: 'Ansehen', upload: 'Hochladen', edit: 'Bearbeiten', manage: 'Verwalten' };
    const canEdit = lv => lv === 'edit' || lv === 'manage';
    /** Unix-Sekunden → Wert für <input type="datetime-local"> in Ortszeit ('' = offen) */
    const local = ts => {
        if (!ts) return '';
        const d = new Date(ts * 1000), p = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
    };
    const fail = e => { busy = false; toast('\uE01E ' + (e && e.message || e), true); };

    function open(el) {
        box = el || document.getElementById('psBox');
        if (!box) return;
        if (!box.dataset.wired) { box.dataset.wired = '1'; box.addEventListener('click', onClick); box.addEventListener('submit', onSubmit); box.addEventListener('change', onChange); }
        cur = null;
        load();
    }
    function load() {
        box.innerHTML = '<p class="muted" role="status">' + esc(T('Lade Poster …')) + '</p>';
        return api('poster_list', { scope }).then(d => { list = d.slots; render(); }).catch(e => {
            box.innerHTML = '<div class="vx-error" role="alert">\uE01E ' + esc(e.message) + '</div>';
        });
    }
    function head() {
        return '<h2 class="ps-h">\uE045 <span>' + esc(T('Poster')) + '</span></h2><p class="muted small">' + esc(T('Deine VRChat-Poster auf ghostnode-labs.dev. Was du hier ändern darfst, bestimmen deine Rechte auf der Webseite – neue Poster anlegen, Freigaben und Bilder hochladen geht dort.')) + '</p>';
    }
    function render() { cur ? renderDetail() : renderList(); }

    function renderList() {
        let h = head() + '<div class="nc-row"><label class="check"><input type="checkbox" data-ps="scope"' + (scope === 'all' ? ' checked' : '') + '> ' + esc(T('Auch Poster anderer zeigen, die ich nur ansehen darf')) + '</label>'
            + '<button type="button" class="btn btn-sm" data-ps="reload">↻ ' + esc(T('Aktualisieren')) + '</button></div>';
        if (!list.length) h += '<p class="muted">' + esc(T('Keine Poster gefunden. Auf der Webseite unter „VRChat-Poster“ kannst du eins anlegen.')) + '</p>';
        else h += '<div class="ps-grid">' + list.map(s => '<article class="nc-card ps-card"><h3 data-no-i18n>' + esc(s.title) + '</h3>'
            + '<p class="small">' + esc(T(MODES[s.mode] || MODES.fixed)) + ' · ' + (s.enabled ? '\uE01F ' + esc(T('an')) : '\uE035 ' + esc(T('aus'))) + ' · <span>' + esc(T(LEVELS[s.level] || s.level)) + '</span></p>'
            + (s.note ? '<p class="muted small" data-no-i18n>' + esc(s.note) + '</p>' : '')
            + '<button type="button" class="btn btn-sm btn-gold" data-ps="open" data-id="' + s.id + '">' + esc(T(canEdit(s.level) ? 'Öffnen & bearbeiten' : 'Ansehen')) + '</button></article>').join('') + '</div>';
        box.innerHTML = h;
    }

    function renderDetail() {
        const s = cur.slot, ed = canEdit(s.level), dis = ed ? '' : ' disabled';
        let h = '<p><button type="button" class="btn btn-sm" data-ps="back">← ' + esc(T('Alle Poster')) + '</button></p><h2 class="ps-h">\uE045 <span data-no-i18n>' + esc(s.title) + '</span></h2>';
        if (s.url) h += '<p class="small"><span>' + esc(T('Poster-Adresse für VRChat')) + ':</span> <code data-no-i18n style="user-select:all">' + esc(s.url) + '</code></p>';
        if (!ed) h += '<p class="muted">' + esc(T('Du darfst dieses Poster nur ansehen.')) + '</p>';
        h += '<form class="nc-card" data-ps-form="slot"><h3>' + esc(T('Einstellungen')) + '</h3>'
            + '<label class="small">' + esc(T('Titel')) + '<input type="text" name="title" maxlength="80" value="' + esc(s.title) + '"' + dis + ' required></label>'
            + '<label class="small">' + esc(T('Notiz')) + '<textarea name="note" rows="2" maxlength="500"' + dis + '>' + esc(s.note) + '</textarea></label>'
            + '<label class="check"><input type="checkbox" name="enabled"' + (s.enabled ? ' checked' : '') + dis + '> ' + esc(T('Poster ist aktiv')) + '</label>'
            + '<div class="nc-row"><label class="small">' + esc(T('Modus')) + ' <select name="mode"' + dis + '>' + Object.keys(MODES).map(k => '<option value="' + k + '"' + (s.mode === k ? ' selected' : '') + '>' + esc(T(MODES[k])) + '</option>').join('') + '</select></label>'
            + '<label class="small">' + esc(T('Wechsel alle (Minuten)')) + ' <input type="number" name="interval_min" min="1" max="10080" value="' + (s.interval_min || 60) + '"' + dis + ' style="width:90px"></label></div>'
            + (ed ? '<button class="btn btn-sm btn-gold">\uE000 ' + esc(T('Speichern')) + '</button>' : '') + '</form>';
        h += '<h3>' + esc(T('Bilder')) + ' (' + cur.images.length + ')</h3>';
        if (!cur.images.length) h += '<p class="muted">' + esc(T('Noch keine Bilder – hochladen kannst du sie auf der Webseite.')) + '</p>';
        h += cur.images.map(i => {
            const e2 = canEdit(i.level), d2 = e2 ? '' : ' disabled', active = i.id === s.active_image;
            return '<form class="nc-card ps-img" data-ps-form="image" data-id="' + i.id + '"><h4>' + (active ? '\uE02E ' : '') + '<span data-no-i18n>' + esc(i.title || ('#' + i.id)) + '</span> <small class="muted">' + i.w + '×' + i.h
                + (i.live_now ? ' · <span>' + esc(T('läuft gerade')) + '</span>' : '') + '</small></h4>'
                + '<label class="small">' + esc(T('Titel')) + '<input type="text" name="title" maxlength="120" value="' + esc(i.title) + '"' + d2 + '></label>'
                + '<label class="check"><input type="checkbox" name="enabled"' + (i.enabled ? ' checked' : '') + d2 + '> ' + esc(T('Bild ist aktiv')) + '</label>'
                + '<div class="nc-row"><label class="small">' + esc(T('Zeigen ab')) + ' <input type="datetime-local" name="start" value="' + local(i.start_at) + '"' + d2 + '></label>'
                + '<label class="small">' + esc(T('Zeigen bis')) + ' <input type="datetime-local" name="end" value="' + local(i.end_at) + '"' + d2 + '></label></div>'
                + (e2 ? '<div class="nc-row"><button class="btn btn-sm btn-gold" name="do" value="save">\uE000 ' + esc(T('Speichern')) + '</button>'
                    + '<button class="btn btn-sm" name="do" value="plan">\uE04D ' + esc(T('Zeitplan speichern')) + '</button>'
                    + (active ? '' : '<button type="button" class="btn btn-sm" data-ps="activate" data-id="' + i.id + '">\uE02E ' + esc(T('Als aktives Bild')) + '</button>') + '</div>' : '') + '</form>';
        }).join('');
        box.innerHTML = h;
    }

    function openSlot(id) {
        return api('poster_get', { id }).then(d => { cur = d; renderDetail(); }).catch(fail);
    }
    function onClick(ev) {
        const b = ev.target.closest('[data-ps]');
        if (!b || busy) return;
        const op = b.dataset.ps;
        if (op === 'reload') return load();
        if (op === 'open') return openSlot(+b.dataset.id);
        if (op === 'back') { cur = null; return load(); }
        if (op === 'activate') { busy = true; return api('poster_activate', { slot: cur.slot.id, image: +b.dataset.id }).then(d => { busy = false; toast(d.msg); return openSlot(cur.slot.id); }).catch(fail); }
    }
    function onChange(ev) {
        if (ev.target.dataset && ev.target.dataset.ps === 'scope') { scope = ev.target.checked ? 'all' : 'mine'; load(); }
    }
    function onSubmit(ev) {
        const f = ev.target.closest('[data-ps-form]');
        if (!f) return;
        ev.preventDefault();
        if (busy) return;
        const fd = new FormData(f), kind = f.dataset.psForm;
        busy = true;
        let p;
        if (kind === 'slot') p = api('poster_save', { id: cur.slot.id, title: fd.get('title'), note: fd.get('note'), enabled: fd.get('enabled') ? '1' : '0', mode: fd.get('mode'), interval_min: fd.get('interval_min') });
        else {
            const id = +f.dataset.id, what = (ev.submitter && ev.submitter.value) || 'save';
            p = what === 'plan'
                ? api('poster_plan', { slot: cur.slot.id, image: id, start: fd.get('start'), end: fd.get('end'), set_mode: cur.slot.mode !== 'schedule' && (fd.get('start') || fd.get('end')) ? '1' : '' })
                : api('poster_image', { id, title: fd.get('title'), enabled: fd.get('enabled') ? '1' : '0' });
        }
        p.then(d => { busy = false; toast(d.msg || 'OK'); return openSlot(cur.slot.id); }).catch(fail);
    }
    window.NexusPosters = { open, _local: local };
})();
