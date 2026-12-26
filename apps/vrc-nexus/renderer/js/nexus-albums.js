/* VRC Nexus 9.9 – 📸 Foto-Alben (Ende-zu-Ende verschlüsselt, backend/albums.js + Webseite nexusalbum.php).
 * Liste der Alben, Anlegen (Freunde / Club / Event-Foto-Wand), Album-Ansicht mit Hochladen (Metadaten werden in der App entfernt), Mitglieder,
 * Melden (nur dieses Bild + Signatur gehen an die Webseite), Moderation durch die Leitung. Bilder kommen entschlüsselt über nexus.php?alimg=…
 * 4-Spalten-Raster (sz-s|m|l|xl), kein Inline-Skript, Klicks und Formulare über Delegation. Nie 18+. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const box = document.getElementById('alBox');
    if (!box) return;
    const esc = UI.esc;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const loc = () => (typeof window.nxLoc === 'function' ? window.nxLoc() : undefined);
    const KIND = { friends: ['\uE03A', 'Freunde'], club: ['\uE03E', 'Club'], event: ['\uE071', 'Event-Foto-Wand'] };
    const mb = b => (b / 1048576).toLocaleString(loc(), { maximumFractionDigits: 1 }) + ' MB';
    const date = s => new Date(s * 1000).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' });
    const S = { list: null, cur: 0, view: null, targets: null, busy: false };
    const E2E = '\uE026 ' + T('Ende-zu-Ende verschlüsselt: Bilder werden in der App verschlüsselt, die Webseite speichert nur Chiffretext, Größe und Zeit. Ort und Kamera-Daten (EXIF/GPS) entfernt die App vor dem Hochladen.');

    function listHtml() {
        const d = S.list, q = d.quota, pct = Math.min(100, Math.round(q.used / Math.max(1, q.limit) * 100));
        const t = S.targets || { clubs: [], events: [] };
        return '<div class="rc-grid">'
            + '<section class="panel sz-xl" data-card="alben-kopf"><h2>\uE046 ' + esc(T('Foto-Alben')) + '</h2><p class="muted small">' + esc(E2E) + '</p>'
            + '<div class="al-quota"><span>' + esc(T('Speicher')) + ': ' + esc(mb(q.used)) + ' / ' + esc(mb(q.limit)) + '</span><progress max="100" value="' + pct + '" aria-label="' + esc(T('Speicher belegt')) + '">' + pct + ' %</progress></div>'
            + '<details class="al-new"><summary class="btn btn-gold">＋ ' + esc(T('Neues Album')) + '</summary><form id="alNew" class="al-form">'
            + '<label>' + esc(T('Name')) + '<input name="name" maxlength="80" placeholder="' + esc(T('z. B. Sommer-Treffen')) + '"></label>'
            + '<label>' + esc(T('Art')) + '<select name="kind"><option value="friends">\uE03A ' + esc(T('Freunde (du lädst ein)')) + '</option>'
            + (t.clubs.length ? '<option value="club">\uE03E ' + esc(T('Club (alle Club-Mitglieder)')) + '</option>' : '') + (t.events.length ? '<option value="event">\uE071 ' + esc(T('Event-Foto-Wand (Zusagen, 30 Tage nach dem Event offen)')) + '</option>' : '') + '</select></label>'
            + (t.clubs.length ? '<label data-alfor="club">' + esc(T('Club')) + '<select name="club">' + t.clubs.map(c => '<option value="' + c.id + '">' + esc(c.name) + '</option>').join('') + '</select></label>' : '')
            + (t.events.length ? '<label data-alfor="event">' + esc(T('Event')) + '<select name="event">' + t.events.map(e => '<option value="' + e.id + '">' + esc(e.title + ' · ' + e.club + ' · ' + date(e.starts)) + '</option>').join('') + '</select></label>' : '')
            + '<label data-alfor="friends">' + esc(T('Mitglieder (VRChat-IDs, mit Komma oder Zeile getrennt)')) + '<textarea name="members" rows="2" placeholder="usr_…"></textarea></label>'
            + '<button class="btn btn-gold">' + esc(T('Anlegen')) + '</button></form></details></section>'
            + ((d.invites || []).length ? '<section class="panel sz-xl" data-card="alben-einladungen"><h3>\uE040 ' + esc(T('Einladungen')) + '</h3><p class="small muted">' + esc(T('Erst wenn du annimmst, bekommst du die Schlüssel und siehst die Bilder.')) + '</p><ul class="al-mem">'
                + d.invites.map(x => '<li><b>' + esc(x.name) + '</b> <small class="muted">' + esc(T('von')) + ' ' + esc(x.owner_name || x.owner) + '</small> <button type="button" class="btn btn-sm btn-gold" data-alacc="' + x.id + '">' + esc(T('Annehmen')) + '</button><button type="button" class="btn btn-sm" data-aldec="' + x.id + '">' + esc(T('Ablehnen')) + '</button></li>').join('') + '</ul></section>' : '')
            + (d.albums.length ? d.albums.map(a => '<section class="panel sz-m al-card" data-card="album-' + a.id + '"><h3>' + esc(KIND[a.kind][0] + ' ' + a.name) + '</h3>'
                + '<p class="small muted">' + esc(T(KIND[a.kind][1])) + (a.club ? ' · ' + esc(a.club.name) : '') + ' · ' + a.members + ' ' + esc(T('Mitglieder')) + ' · ' + a.photos + ' ' + esc(T('Bilder')) + (a.mine ? ' · ' + esc(T('dein Album')) : a.lead ? ' · ' + esc(T('Leitung')) : '') + '</p>'
                + (a.kind === 'event' && a.open_until ? '<p class="small">' + esc(a.upload ? T('Offen zum Hochladen bis') + ' ' + date(a.open_until) : a.why) + '</p>' : '')
                + '<button type="button" class="btn" data-alopen="' + a.id + '">' + esc(T('Öffnen')) + '</button></section>').join('')
                : '<section class="panel sz-xl"><p class="nc-empty">' + esc(T('Noch keine Alben. Lege eins an und lade Freunde ein – oder öffne die Foto-Wand eines Club-Events.')) + '</p></section>')
            + (S.mod ? '<section class="panel sz-m" data-card="alben-moderation"><h3>\uE029 ' + esc(T('Gemeldete Album-Bilder')) + '</h3><p class="small muted">' + esc(T('Für die Community-Moderation: offene Meldungen aus allen Alben. Bilder siehst du erst nach einem Klick und nur mit gültigem Verified 18+.')) + '</p><button type="button" class="btn btn-sm" data-almod>' + esc(T('Meldungen ansehen')) + '</button><div id="alModReps"></div></section>' : '')
            + '</div>';
    }
    function photoHtml(p, v) {
        const a = v.album, mine = p.author === v.me, name = (v.members.find(m => m.vrc_id === p.author) || {}).name || p.author.slice(0, 12);
        if (p.pending) return '<figure class="al-ph al-pending"><div class="al-img" aria-hidden="true">\uE028</div><figcaption class="small">' + esc(T('Schlüssel wird bei der Autorin/dem Autor angefragt …')) + '<br><span class="muted">' + esc(name) + ' · ' + esc(date(p.created)) + '</span></figcaption></figure>';
        if (p.broken) return '<figure class="al-ph"><div class="al-img" aria-hidden="true">\uE01E</div><figcaption class="small">' + esc(p.broken) + '</figcaption></figure>';
        const src = 'nexus.php?alimg=' + a.id + ':' + p.id;
        return '<figure class="al-ph"><a class="al-img" href="' + src + '" target="_blank" rel="noopener"><img src="' + src + '" alt="' + esc(p.cap || T('Album-Bild')) + '" loading="lazy"></a>'
            + '<figcaption class="small">' + (p.cap ? '<b>' + esc(p.cap) + '</b><br>' : '') + '<span class="muted">' + esc(name) + ' · ' + esc(date(p.created)) + '</span> '
            + (p.verified ? '<span title="' + esc(T('Signatur des Geräts bestätigt')) + '">\uE00C</span>' : '<span title="' + esc(T('Signatur nicht prüfbar')) + '">\uE01E ' + esc(T('nicht bestätigt')) + '</span>') + '</figcaption>'
            + '<div class="nx-row">' + (mine || a.lead ? '<button type="button" class="btn btn-sm" data-aldel="' + p.id + '">' + esc(T('Löschen')) + '</button>' : '')
            + (!mine ? '<button type="button" class="btn btn-sm" data-alrep="' + p.id + '">' + esc(T('Melden')) + '</button>' : '') + '</div></figure>';
    }
    function viewHtml() {
        const v = S.view, a = v.album;
        return '<div class="rc-grid">'
            + '<section class="panel sz-xl" data-card="album-kopf"><div class="nx-row al-head"><button type="button" class="btn btn-sm" data-alback>◀ ' + esc(T('Alle Alben')) + '</button>'
            + '<h2>' + esc(KIND[a.kind][0] + ' ' + a.name) + '</h2></div><p class="muted small">' + esc(E2E) + '</p>'
            + (a.kind === 'event' ? '<p class="small">' + esc(a.upload ? T('Foto-Wand offen bis') + ' ' + date(a.open_until) + ' – ' + T('die Event-Leitung moderiert.') : a.why) + '</p><p class="small muted">\uE021 ' + esc(T('Bei öffentlichen Events bekommt jede Person mit Zusage Zugriff auf die Foto-Wand.')) + '</p>' : '')
            + (v.new_members && v.new_members.length ? '<p class="small al-new-mem" role="status">\uE039 ' + esc(T('Neu im Album:')) + ' ' + esc(v.new_members.join(', ')) + '</p>' : '')
            + (v.new_devices && v.new_devices.length ? '<p class="small al-new-mem" role="status">\uE05B ' + esc(T('Neues Gerät bei:')) + ' ' + esc(v.new_devices.join(', ')) + '</p>' : '')
            + (a.upload ? '<form id="alUp" class="al-form al-up"><label>' + esc(T('Bild (PNG, JPEG oder WebP)')) + '<input type="file" name="file" accept="image/png,image/jpeg,image/webp" required></label>'
                + '<label>' + esc(T('Bildunterschrift (optional, wird mitverschlüsselt)')) + '<input name="caption" maxlength="500"></label><button class="btn btn-gold"' + (S.busy ? ' disabled' : '') + '>\uE026 ' + esc(T('Verschlüsseln & hochladen')) + '</button></form>' : '')
            + (v.asked && v.asked.length ? '<p class="small" role="status">\uE028 ' + esc(T('Fehlende Schlüssel angefragt – Bilder erscheinen, sobald die Autor:innen online waren.')) + '</p>' : '')
            + '</section>'
            + '<section class="panel sz-xl" data-card="album-bilder"><h3>' + esc(T('Bilder')) + ' <small class="muted">' + v.items.length + '</small></h3>'
            + (v.items.length ? '<div class="al-grid">' + v.items.map(p => photoHtml(p, v)).join('') + '</div>' : '<p class="nc-empty">' + esc(T('Noch keine Bilder.')) + '</p>')
            + (v.more ? '<button type="button" class="btn btn-sm" data-almore>' + esc(T('Ältere laden')) + '</button>' : '') + '</section>'
            + '<section class="panel sz-m" data-card="album-mitglieder"><h3>' + esc(T('Mitglieder')) + ' <small class="muted">' + v.members.length + '</small></h3><ul class="al-mem">'
            + v.members.map(m => '<li><a href="#" data-user="' + esc(m.vrc_id) + '">' + esc(m.name || m.vrc_id) + '</a>' + (m.vrc_id === a.owner ? ' <small>\uE064</small>' : '') + (m.devices ? '' : ' <small class="muted">' + esc(T('(ohne Privat-Chat – sieht Bilder erst später)')) + '</small>')
                + (a.kind === 'friends' && a.mine && m.vrc_id !== a.owner ? ' <button type="button" class="btn btn-sm" data-alrm="' + esc(m.vrc_id) + '">' + esc(T('Entfernen')) + '</button>' : '') + '</li>').join('') + '</ul>'
            + ((v.pending || []).length ? '<p class="small muted">\uE040 ' + esc(T('Eingeladen, noch nicht angenommen:')) + ' ' + esc(v.pending.join(', ')) + '</p>' : '')
            + (a.kind === 'friends' && a.mine ? '<form id="alInv" class="nx-row"><input name="vrc_id" placeholder="usr_…" aria-label="' + esc(T('VRChat-ID einladen')) + '"><button class="btn btn-sm">' + esc(T('Einladen')) + '</button></form>' : '')
            + '<p class="small muted">' + esc(T('Wer entfernt wird, kann neue Bilder nicht mehr entschlüsseln – das nächste Bild bekommt automatisch einen neuen Schlüssel.')) + '</p></section>'
            + '<section class="panel sz-m" data-card="album-verwalten"><h3>' + esc(T('Verwalten')) + '</h3><div class="nx-row">'
            + (a.mine ? '<button type="button" class="btn btn-sm btn-danger" data-aldelall>' + esc(T('Album löschen (alle Bilder)')) + '</button>' : a.kind === 'friends' ? '<button type="button" class="btn btn-sm" data-alleave>' + esc(T('Album verlassen')) + '</button>' : '')
            + (a.lead ? '<button type="button" class="btn btn-sm" data-alreps>' + esc(T('Meldungen ansehen')) + '</button>' : '') + '</div><div id="alReps"></div></section></div>';
    }
    function render() { box.innerHTML = S.cur && S.view ? viewHtml() : S.list ? listHtml() : '<div class="vx-loading">…</div>'; syncKind(); }
    function syncKind() { const f = box.querySelector('#alNew'); if (!f) return; const k = f.kind.value; f.querySelectorAll('[data-alfor]').forEach(x => { x.hidden = x.dataset.alfor !== k; }); }
    function loadList() {
        S.cur = 0; S.view = null;
        if (S.mod === undefined) { S.mod = false; UI.api('comm_me').then(m => { S.mod = !!m.mod; if (S.mod && !S.cur && S.list) render(); }).catch(() => {}); }
        return Promise.all([UI.api('al_list'), UI.api('al_targets').catch(() => ({ clubs: [], events: [] }))]).then(([l, t]) => { S.list = l; S.targets = t; render(); })
            .catch(e => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; });
    }
    /** Neues bleibt sichtbar, solange das Album offen ist (die App meldet es nur einmal) */
    const keepNews = (v, id) => { if (S.view && S.view.album.id === id) for (const k of ['new_members', 'new_devices']) v[k] = [...new Set([...(S.view[k] || []), ...(v[k] || [])])]; };
    const REP = window.NexusReport;
    /** Liste offener Meldungen (id 0 = Community-Moderation, alle Alben). Ein geprüftes Bild wird erst nach Klick geladen; ob die Person es
     *  sehen darf (Leitung bzw. gültiges Verified 18+), entscheidet die Webseite. */
    function reportsHtml(r, id) {
        return r.items.length ? '<ul class="al-mem">' + r.items.map(x => '<li data-alrepid="' + x.id + '">#' + x.photo + (id ? '' : ' · ' + esc(T('Album')) + ' ' + x.album) + ' ' + REP.pill(x, true)
            + (x.gone ? ' <span class="small">' + esc(T('Das Bild ist im Album schon gelöscht.')) + '</span>' : '') + ' <small class="muted">' + esc(date(x.created)) + '</small>' + REP.reason(x, x.reason)
            + (x.image === true && !REP.unproven(x) ? '<button type="button" class="btn btn-sm" data-alrepimg="' + x.id + '">' + esc(T(id ? 'Gemeldetes Bild ansehen' : 'Gemeldetes Bild ansehen (kann 18+ sein)')) + '</button>' : '')
            + '<button type="button" class="btn btn-sm" data-alres="' + x.id + '" data-alid="' + id + '" data-do="keep">' + esc(T(x.gone ? 'Erledigt' : 'Bleibt')) + '</button>'
            + (x.gone ? '' : '<button type="button" class="btn btn-sm btn-danger" data-alres="' + x.id + '" data-alid="' + id + '" data-do="delete">' + esc(T('Bild löschen')) + '</button>') + '</li>').join('') + '</ul>' : '<p class="small muted">' + esc(T('Keine offenen Meldungen.')) + '</p>';
    }
    function loadReports(id) {
        return UI.api('al_reports', { album: id }).then(r => { const el = box.querySelector(id ? '#alReps' : '#alModReps'); dropImages(); if (el) el.innerHTML = reportsHtml(r, id); }).catch(x => UI.toast(x.message, true));
    }
    const dropImages = () => box.querySelectorAll('img[data-alproof]').forEach(i => { URL.revokeObjectURL(i.src); i.remove(); });
    function showProof(btn) {
        btn.disabled = true;
        return fetch('nexus.php?alrep=' + btn.dataset.alrepimg).then(async r => { if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error) || T('Bild nicht gefunden.')); return r.blob(); })
            .then(b => { if (!btn.isConnected) return; const i = document.createElement('img'); i.dataset.alproof = '1'; i.className = 'al-proof'; i.alt = T('Gemeldetes Bild'); i.src = URL.createObjectURL(b); btn.replaceWith(i); })
            .catch(x => { btn.disabled = false; UI.toast(T(x.message), true); });
    }
    document.addEventListener('nexus-nsfw-off', dropImages);   // Panik: gemeldete Bilder sofort weg
    function openAlbum(id) {
        S.cur = id;
        return UI.api('al_photos', { album: id }).then(v => { keepNews(v, id); S.view = v; render(); }).catch(e => { UI.toast(e.message, true); loadList(); });
    }
    const act = (a, d, after) => UI.api(a, d).then(r => { if (r.msg) UI.toast(REP.msg(r.msg)); return after ? after(r) : null; }).catch(e => UI.toast(e.message, true));
    box.addEventListener('change', e => { if (e.target.name === 'kind') syncKind(); });
    box.addEventListener('click', async e => {
        const o = e.target.closest('[data-alopen]'); if (o) return openAlbum(+o.dataset.alopen);
        if (e.target.closest('[data-alback]')) return loadList();
        const acc = e.target.closest('[data-alacc]'); if (acc) return act('al_accept', { album: acc.dataset.alacc }, () => openAlbum(+acc.dataset.alacc));
        const dec = e.target.closest('[data-aldec]'); if (dec) return act('al_decline', { album: dec.dataset.aldec }, loadList);
        if (e.target.closest('[data-almore]') && S.view && S.view.next) {
            const v = S.view; return UI.api('al_photos', { album: S.cur, before: v.next }).then(n => { keepNews(n, v.album.id); v.new_members = n.new_members; v.new_devices = n.new_devices; v.items = v.items.concat(n.items); v.more = n.more; v.next = n.next; render(); }).catch(x => UI.toast(x.message, true));
        }
        const id = S.cur;
        const del = e.target.closest('[data-aldel]'); if (del) { if (await UI.confirmAsk(T('Dieses Bild löschen?'), { danger: true })) act('al_photo_delete', { album: id, photo: del.dataset.aldel }, () => openAlbum(id)); return; }
        const rep = e.target.closest('[data-alrep]');
        if (rep) {
            const why = await REP.ask(T('Warum meldest du dieses Bild? Nur dieses eine Bild und die Signatur der Autorin/des Autors gehen an die Leitung des Albums.'));
            if (why) act('al_report', { album: id, photo: rep.dataset.alrep, reason: why.reason, category: why.category }, () => REP.done(why.category));
            return;
        }
        const rm = e.target.closest('[data-alrm]'); if (rm) { if (await UI.confirmAsk(T('Aus dem Album entfernen? Neue Bilder sieht diese Person dann nicht mehr.'))) act('al_remove', { album: id, vrc_id: rm.dataset.alrm }, () => openAlbum(id)); return; }
        if (e.target.closest('[data-alleave]')) { if (await UI.confirmAsk(T('Album verlassen?'))) act('al_leave', { album: id }, loadList); return; }
        if (e.target.closest('[data-aldelall]')) { if (await UI.confirmAsk(T('Album mit allen Bildern endgültig löschen?'), { danger: true })) act('al_delete', { album: id }, loadList); return; }
        if (e.target.closest('[data-alreps]')) {
            await loadReports(id);
            return;
        }
        if (e.target.closest('[data-almod]')) return loadReports(0);
        const pr = e.target.closest('[data-alrepimg]'); if (pr) return showProof(pr);
        const res = e.target.closest('[data-alres]');
        if (res) {
            const rid = +res.dataset.alid;
            return UI.api('al_report_resolve', { id: res.dataset.alres, do: res.dataset.do }).then(r => { UI.toast(T(r.msg)); return rid ? openAlbum(rid) : loadReports(0); })
                .catch(x => { const gone = REP.gone(x); UI.toast(T(x.message), !gone); if (gone) loadReports(rid); });
        }
    });
    box.addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target;
        if (f.id === 'alNew') return act('al_create', { name: f.name.value, kind: f.kind.value, club: f.club ? f.club.value : '', event: f.event ? f.event.value : '', members: f.members.value }, r => openAlbum(r.id));
        if (f.id === 'alInv') return act('al_invite', { album: S.cur, vrc_id: f.vrc_id.value }, () => openAlbum(S.cur));
        if (f.id === 'alUp') {
            const file = f.file.files && f.file.files[0]; if (!file || S.busy) return;
            const id = S.cur, caption = f.caption.value;
            S.busy = true; UI.toast('\uE026 ' + T('Bild wird bereinigt, verschlüsselt und hochgeladen …'));
            // zuerst richtig herum drehen – die Angabe dazu steckt in den Metadaten, die gleich entfernt werden
            window.NexusImgOrient.upright(file).catch(() => { throw new Error(T('Das Bild ließ sich nicht richtig herum drehen – nichts hochgeladen.')); })
                .then(img => { const body = new FormData(); body.append('act', 'al_upload'); body.append('album', String(id)); body.append('caption', caption); body.append('file', img, file.name); return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body }); })
                .then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); UI.toast([d.msg].concat(d.hints || []).map(x => T(x)).join(' ')); })
                .catch(x => UI.toast(x.message, true)).finally(() => { S.busy = false; openAlbum(S.cur); });
        }
    });
    window.NexusAlbums = {
        open() { if (S.cur) openAlbum(S.cur); else loadList(); },
    };
    const pane = document.querySelector('[data-pane=albums]');
    if (pane && !pane.hidden) window.NexusAlbums.open();
})();
