/* VRC Nexus 9.9.4 – Instanzen, Welten, Gruppen (VRChat 2026.4.2): erweiterte Instanz-Optionen, Welt bewerten + KI-Angaben, Instanz-Infos,
 * Gruppen-Ankündigung, Gruppen-Galerien, Audit-Filter mit mehreren Typen, Mitglieder-Suche, Instanz-Moderation.
 * Eigene Umsetzung (Aufbau der Instanz-Optionen nach VRChat-Spezifikation; Orientierung: VRCX NewInstanceDialog).
 * Aufbau studiert, angelehnt: Adapted from VRCX (src/components/dialogs/NewInstanceDialog.vue, f61760d), MIT, (c) 2019-2026 pypy and individual contributors
 * Jede Funktion hat einen Rückfall: fehlt ein Endpunkt, bleibt der Bereich einfach weg. Keine Inline-Skripte, Texte nur über esc().
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const dateOf = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString(); };
    const LANGNAME = { eng: 'English', deu: 'Deutsch', fra: 'Français', jpn: '日本語', kor: '한국어', rus: 'Русский', spa: 'Español', por: 'Português', zho: '中文', swe: 'Svenska', nld: 'Nederlands', pol: 'Polski',
        dan: 'Dansk', nor: 'Norsk', ita: 'Italiano', tha: 'ไทย', fin: 'Suomi', hun: 'Magyar', ces: 'Čeština', tur: 'Türkçe', ara: 'العربية', ron: 'Română', vie: 'Tiếng Việt' };
    const langName = c => LANGNAME[c] || String(c || '').toUpperCase();
    let optsP = null;
    const getOpts = () => optsP || (optsP = api('instance_options').catch(() => ({ available: false })));

    /* ---------- Welt: Bewertung, KI-Angaben, Plattformen, Autor-Symbol, großes Update ---------- */
    function worldInfoHtml(info) {
        if (!info) return '';
        let h = '';
        const ai = info.ai || {};
        if (ai.none) h += '<span class="vx-pill ix-ai" title="' + esc(T('Laut Autor ohne KI-Inhalte')) + '">\uE06E ' + esc(T('KI-Inhalte')) + ': ' + esc(T('keine')) + '</span>';
        else if (ai.kinds && ai.kinds.length) h += '<span class="vx-pill ix-ai">\uE06E ' + esc(T('KI-Inhalte')) + ': ' + ai.kinds.map(k => esc(T(k.label))).join(', ') + '</span>';
        else if (ai.text) h += '<span class="vx-pill ix-ai">\uE06E ' + esc(T('KI-Inhalte')) + ': ' + esc(ai.text) + '</span>';
        else if (ai.known) h += '<span class="vx-pill ix-ai">\uE06E ' + esc(T('KI-Inhalte')) + ': ' + esc(T('angegeben')) + '</span>';
        if (info.supported && info.supported.length) h += info.supported.map(p => '<span class="vx-pill" title="' + esc(T('Unterstützte Plattform')) + '">' + esc(p) + '</span>').join('');
        if (info.major_updated && dateOf(info.major_updated)) h += '<span class="vx-pill" title="' + esc(T('Letztes großes Update')) + '">\uE007 ' + esc(T('großes Update am')) + ' ' + esc(dateOf(info.major_updated)) + '</span>';
        return h ? '<div class="vx-u-tags ix-info">' + h + '</div>' : '';
    }
    function rateHtml(r) {
        const on = v => (r === v ? ' aria-pressed="true"' : ' aria-pressed="false"');
        return '<span class="ix-rate-btns"><button type="button" class="btn btn-sm' + (r === 'like' ? ' btn-gold' : '') + '" data-ix="rate" data-v="like"' + on('like') + ' title="' + esc(T('Gefällt mir')) + '">\uE00C</button>'
            + '<button type="button" class="btn btn-sm' + (r === 'dislike' ? ' btn-gold' : '') + '" data-ix="rate" data-v="dislike"' + on('dislike') + ' title="' + esc(T('Gefällt mir nicht')) + '">\uE00B</button></span>'
            + '<small class="muted">' + esc(T('Dislikes sind privat – nur du siehst deine Bewertung.')) + '</small>';
    }
    function world(w, f) {
        const head = $('#userBody .vx-w-head');
        if (head && w.info) {
            const sub = $('.vx-u-sub', head);
            if (sub && w.info.author_icon) sub.insertAdjacentHTML('afterbegin', UI.img(w.info.author_icon, 'vx-av xs', '') + ' ');
            const tags = $('.vx-u-tags', head);
            const html = worldInfoHtml(w.info);
            if (tags && html) tags.insertAdjacentHTML('afterend', html);
        }
        if (head) {
            head.insertAdjacentHTML('afterend', '<div class="ix-rate" id="ixRate" hidden></div>');
            const box = $('#ixRate');
            api('world_rating', { id: w.id, op: 'get' }).then(d => {
                if (!d.supported || !box.isConnected) return;   // Rückfall: Endpunkt fehlt → keine Knöpfe
                box.hidden = false; box.dataset.r = d.rating; box.innerHTML = rateHtml(d.rating);
            }).catch(() => {});
            box.addEventListener('click', e => {
                const b = e.target.closest('[data-ix=rate]');
                if (!b) return;
                const cur = box.dataset.r || '', v = b.dataset.v;
                const op = cur === v ? 'clear' : v;
                $$('button', box).forEach(x => { x.disabled = true; });
                api('world_rating', { id: w.id, op }).then(d => { box.dataset.r = d.rating; box.innerHTML = rateHtml(d.rating); toast(d.msg); })
                    .catch(x => { toast(x.message, true); box.innerHTML = rateHtml(cur); });
            });
        }
        if (f) extendForm(f);
    }

    /* ---------- Instanz erstellen: weitere Optionen ---------- */
    function chipBox(name, items, max, labelOf) {
        return '<div class="ix-chips" data-max="' + max + '">' + items.map(it => '<label class="chip ix-chip"><input type="checkbox" name="' + name + '" value="' + esc(it.id) + '"> ' + esc(labelOf(it)) + '</label>').join('') + '</div>';
    }
    async function extendForm(f) {
        const o = await getOpts();
        if (!f.isConnected) return;
        let h = '<label class="field">' + esc(T('Name (optional)')) + '</label><input type="text" name="ix_name" maxlength="128" placeholder="' + esc(T('leer = kein eigener Name')) + '">'
            + '<label class="field">' + esc(T('Beschreibung (optional)')) + '</label><textarea name="ix_desc" rows="2" maxlength="256"></textarea>';
        if (o.available && o.categories && o.categories.length) h += '<label class="field">' + esc(T('Kategorie')) + '</label><select name="ix_cat"><option value="">–</option>' + o.categories.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('') + '</select>';
        if (o.available && o.vibes && o.vibes.length) h += '<label class="field">' + esc(T('Stimmung (bis zu 3)')) + '</label>' + chipBox('ix_vibe', o.vibes, 3, v => v.title);
        h += '<label class="field">' + esc(T('Sprachen (bis zu 3)')) + '</label>' + chipBox('ix_lang', (o.languages || Object.keys(LANGNAME)).map(l => ({ id: l })), 3, l => langName(l.id));
        h += '<div class="ix-grp" hidden><label class="field">' + esc(T('Mindest-Avatar-Leistung')) + '</label><select name="ix_perf"><option value="">–</option>'
            + (o.perf || ['Good', 'Medium', 'Poor', 'None']).map(p => '<option value="' + esc(p) + '">' + esc(T(p === 'Good' ? 'Gut' : p === 'Medium' ? 'Mittel' : p === 'Poor' ? 'Schlecht' : 'Keine')) + '</option>').join('') + '</select>'
            + '<label class="vx-auto"><input type="checkbox" name="ix_queue"> ' + esc(T('Warteschlange aktivieren')) + '</label></div>';
        const det = document.createElement('details');
        det.className = 'ix-adv';
        det.innerHTML = '<summary>' + esc(T('Weitere Optionen')) + '</summary>' + h;
        const btn = f.querySelector('button.btn-gold, button:not([type])');
        f.insertBefore(det, f.querySelector('.vx-auto') || btn);
        const sync = () => { const g = $('.ix-grp', det); if (g) g.hidden = f.type.value !== 'group'; };
        f.type.addEventListener('change', sync); sync();
        det.addEventListener('change', e => {   // Höchstzahl je Chip-Gruppe
            const box = e.target.closest('.ix-chips');
            if (!box) return;
            const max = +box.dataset.max, on = $$('input:checked', box);
            $$('input:not(:checked)', box).forEach(i => { i.disabled = on.length >= max; });
        });
    }
    /** Von nexus.js beim Absenden gelesen: Zusatzfelder des Formulars (leer = nicht senden) */
    function formExtras(f) {
        const g = n => (f.elements[n] ? f.elements[n].value : '');
        const all = n => $$('input[name=' + n + ']:checked', f).map(i => i.value).join(',');
        if (!f.elements.ix_name) return {};
        return { display_name: g('ix_name'), description: g('ix_desc'), category: g('ix_cat'), vibes: all('ix_vibe'), languages: all('ix_lang'), min_perf: g('ix_perf'), queue: f.elements.ix_queue && f.elements.ix_queue.checked ? 1 : '' };
    }

    /* ---------- Instanz-Fenster: Infos, Ankündigung, Moderation ---------- */
    function frName(state, f) { if (f.name) return f.name; const x = state && state.friends ? state.friends.find(y => y.id === f.id) : null; return x ? x.name : T('Freund'); }
    function instance(i) {
        const body = $('#userBody');
        if (!body || !i || !i.x) return;
        const x = i.x, state = UI.state ? UI.state() : null;
        let facts = '';
        if (x.owner_name) facts += '<dt>' + esc(T('Besitzer')) + '</dt><dd>' + esc(x.owner_name) + '</dd>';
        if (x.language) facts += '<dt>' + esc(T('Hauptsprache')) + '</dt><dd>' + esc(langName(x.language)) + '</dd>';
        if (x.has_capacity === true) facts += '<dt>' + esc(T('Platz')) + '</dt><dd>\uE00C ' + esc(T('Platz für dich')) + '</dd>';
        else if (x.has_capacity === false) facts += '<dt>' + esc(T('Platz')) + '</dt><dd>\uE00B ' + esc(T('Kein Platz für dich')) + '</dd>';
        if (x.hype && x.hype.active) facts += '<dt>' + esc(T('Hype Train')) + '</dt><dd>\uE065 ' + esc(T('läuft gerade')) + '</dd>';
        if (x.event) facts += '<dt>' + esc(T('Event')) + '</dt><dd>' + esc(T('gehört zu Event')) + (x.event.title ? ' „' + esc(x.event.title) + '“' : '') + '</dd>';
        if (x.min_perf) facts += '<dt>' + esc(T('Mindest-Leistung')) + '</dt><dd>' + esc(x.min_perf) + '</dd>';
        if (x.description) facts += '<dt>' + esc(T('Beschreibung')) + '</dt><dd>' + esc(x.description) + '</dd>';
        let h = facts ? '<dl class="vx-u-facts ix-facts">' + facts + '</dl>' : '';
        if (x.friend_occupants && x.friend_occupants.length) h += '<h4>' + esc(T('Freunde hier')) + ' · ' + x.friend_occupants.length + '</h4><div class="vx-members">'
            + x.friend_occupants.map(f => '<div class="vx-member">' + UI.img(f.image, 'vx-av sm', '') + '<a href="#" data-user="' + esc(f.id) + '">' + esc(frName(state, f)) + '</a></div>').join('') + '</div>';
        const here = state && state.me && state.me.location === i.location;
        if (i.group_id && here) {
            h += '<div class="vx-u-actions ix-acts"><button type="button" class="btn btn-sm" data-ix="announce" data-loc="' + esc(i.location) + '">\uE030 ' + esc(T('Ankündigung senden')) + '</button></div>';
            const ppl = ((i.seen && i.seen.players) || []).filter(p => p.id && (!state.me || p.id !== state.me.id)).slice(0, 40);
            if (ppl.length) h += '<details class="vx-seen ix-mod"><summary><h4>\uE029 ' + esc(T('Instanz moderieren')) + '</h4><small>' + esc(T('Verwarnen oder Kicken – nur mit Gruppen-Recht „Instanz moderieren“')) + '</small></summary><div class="vx-seen-list">'
                + ppl.map(p => '<div class="vx-seen-p"><span>' + esc(p.name) + '</span><button type="button" class="btn btn-sm" data-ix="warn" data-loc="' + esc(i.location) + '" data-user="' + esc(p.id) + '" data-name="' + esc(p.name) + '">\uE01E ' + esc(T('Verwarnen')) + '</button>'
                    + '<button type="button" class="btn btn-sm btn-danger" data-ix="kick" data-loc="' + esc(i.location) + '" data-user="' + esc(p.id) + '" data-name="' + esc(p.name) + '">\uE01C ' + esc(T('Kicken')) + '</button></div>').join('') + '</div></details>';
        }
        if (!h) return;
        const acts = $('.vx-u-actions', body);
        const wrap = document.createElement('div');
        wrap.className = 'ix-inst'; wrap.innerHTML = h;
        if (acts) body.insertBefore(wrap, acts); else body.append(wrap);
    }
    async function doAnnounce(loc, btn) {
        const text = await UI.ask('Text der Ankündigung (höchstens 500 Zeichen). Sie geht einmalig an alle Personen in dieser Gruppen-Instanz.', { multiline: true, maxLength: 500, okLabel: T('Weiter') });
        if (text === null || !text.trim()) return;
        if (!(await UI.confirmAsk(T('Diese Ankündigung jetzt an alle in der Instanz senden?') + '\n\n„' + text.trim() + '“', { okLabel: T('Jetzt senden') }))) return;
        btn.disabled = true;
        api('instance_announce', { location: loc, message: text.trim(), confirm: 1 }).then(d => toast(d.msg)).catch(x => toast(x.message, true));
        setTimeout(() => { btn.disabled = false; }, 30000);   // keine Wiederholung im Schnelltakt
    }
    async function doMod(kind, b) {
        const name = b.dataset.name || '';
        const reason = await UI.ask(T(kind === 'kick' ? 'Grund für das Kicken von' : 'Grund für die Verwarnung von') + ' ' + name + ':', { maxLength: 200 });
        if (reason === null || !reason.trim()) return;
        const q = T(kind === 'kick' ? 'Diese Person aus der Instanz kicken? Sie kann auch per Einladung nicht wieder beitreten.' : 'Diese Person verwarnen?');
        if (!(await UI.confirmAsk(q + '\n\n' + name + '\n' + T('Grund') + ': ' + reason.trim(), { danger: kind === 'kick', okLabel: T(kind === 'kick' ? 'Kicken' : 'Verwarnen') }))) return;
        api('instance_mod', { location: b.dataset.loc, user: b.dataset.user, kind, reason: reason.trim(), confirm: 1 }).then(d => toast(d.msg)).catch(x => toast(x.message, true));
    }
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-ix=announce], [data-ix=warn], [data-ix=kick]');
        if (!b) return;
        e.preventDefault();
        if (b.dataset.ix === 'announce') doAnnounce(b.dataset.loc, b);
        else doMod(b.dataset.ix, b);
    });

    /* ---------- Gruppen: Galerien, Audit-Filter, Mitglieder-Suche ---------- */
    let auditSel = new Set(), auditTypes = null, auditFor = '';
    function loadingBox(pane) { pane.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>'; }
    function fail(pane) { return x => { pane.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; }; }
    function galleries(g, pane) {
        loadingBox(pane);
        api('group_galleries', { id: g.id }).then(d => {
            if (!d.galleries.length) { pane.innerHTML = '<div class="vx-empty">' + esc(T('Diese Gruppe hat keine Galerien.')) + '</div>'; return; }
            pane.innerHTML = '<p class="vx-small">' + esc(T('Bilder werden erst nach Klick geladen. Galerien, die als 18+ markiert sind, bleiben ausgeblendet.')) + '</p>'
                + '<div class="vx-members ix-gals">' + d.galleries.map(x => '<div class="vx-member ix-gal" data-gal="' + esc(x.id) + '"><b>' + esc(x.name) + '</b>' + (x.members_only ? ' <span class="vx-pill">' + esc(T('nur Mitglieder')) + '</span>' : '')
                    + '<small>' + esc(x.desc) + '</small>' + (x.locked ? '<span class="vx-pill">\uE026 ' + esc(T('18+ – ausgeblendet')) + '</span>' : '<button type="button" class="btn btn-sm" data-ix="gal" data-gid="' + esc(x.id) + '">\uE045 ' + esc(T('Bilder laden')) + '</button>')
                    + '<div class="ix-grid" hidden></div></div>').join('') + '</div>';
        }).catch(fail(pane));
    }
    function galleryPage(g, box, galId, offset) {
        const grid = $('.ix-grid', box), btn = $('[data-ix=gal]', box);
        if (btn) btn.disabled = true;
        api('group_gallery', { id: g.id, gallery: galId, offset }).then(d => {
            grid.hidden = false;
            grid.insertAdjacentHTML('beforeend', d.items.map(p => '<a href="' + esc(UI.pic(p.image)) + '" target="_blank" rel="noopener noreferrer">' + UI.img(p.image, 'ix-img', '') + '</a>').join(''));
            const shown = $$('.ix-img', grid).length;
            if (btn) { btn.disabled = false; btn.dataset.off = shown; btn.hidden = shown >= d.total || !d.items.length; btn.textContent = '\uE045 ' + T('Mehr laden'); }
            if (!shown) grid.insertAdjacentHTML('beforeend', '<div class="vx-empty">' + esc(T('Keine Bilder.')) + '</div>');
        }).catch(x => { if (btn) btn.disabled = false; toast(x.message, true); });
    }
    function audit(g, pane) {
        if (auditFor !== g.id) { auditSel = new Set(); auditTypes = null; auditFor = g.id; }
        loadingBox(pane);
        const run = () => api('group_audit', { id: g.id, types: [...auditSel].join(',') }).then(d => {
            const chips = auditTypes && auditTypes.length ? '<div class="ix-audit-f" role="group" aria-label="' + esc(T('Ereignis-Typen filtern')) + '">' + auditTypes.map(t => '<button type="button" class="chip' + (auditSel.has(t) ? ' on' : '') + '" data-ix="atype" data-t="' + esc(t) + '" aria-pressed="' + (auditSel.has(t) ? 'true' : 'false') + '">' + esc(t.replace(/^group\./, '')) + '</button>').join('')
                + (auditSel.size ? '<button type="button" class="btn btn-sm" data-ix="aclear">✕ ' + esc(T('Filter löschen')) + '</button>' : '') + '</div>' : '';
            pane.innerHTML = chips + (d.items.length ? '<div class="vx-feed">' + d.items.map(l => '<div class="vx-feed-row"><time>' + esc(new Date(l.ts).toLocaleString(undefined, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '</time><span class="vx-feed-ic">\uE005</span><span class="vx-feed-txt"><b>' + esc(l.actor) + '</b> ' + esc(l.desc || l.type) + ' <small class="muted">' + esc(l.type) + '</small></span></div>').join('') + '</div>'
                : '<div class="vx-empty">' + esc(T('Keine Einträge.')) + '</div>');
        }).catch(fail(pane));
        pane._ixRun = run;
        if (auditTypes === null) api('group_audit_types', { id: g.id }).then(d => { auditTypes = d.types || []; }).catch(() => { auditTypes = []; }).then(run);
        else run();
    }
    /** Von nexus.js zuerst gefragt: true = diesen Reiter habe ich gezeichnet */
    function pane(name, g, el) {
        if (name === 'galleries') { galleries(g, el); return true; }
        if (name === 'audit') { audit(g, el); return true; }
        return false;
    }
    let wired = false;
    function group(g) {
        window.NexusInstX.cur = g;
        if (wired) return;
        const gd = $('#groupDetail');
        if (!gd) return;
        wired = true;
        gd.addEventListener('click', e => {
            const pn = $('#gPane');
            const gal = e.target.closest('[data-ix=gal]');
            if (gal) { const box = gal.closest('.ix-gal'); return galleryPage(window.NexusInstX.cur, box, gal.dataset.gid, +gal.dataset.off || 0); }
            const t = e.target.closest('[data-ix=atype]');
            if (t) { if (auditSel.has(t.dataset.t)) auditSel.delete(t.dataset.t); else if (auditSel.size < 12) auditSel.add(t.dataset.t); if (pn && pn._ixRun) { pn._ixRun(); } return; }
            if (e.target.closest('[data-ix=aclear]')) { auditSel.clear(); if (pn && pn._ixRun) pn._ixRun(); }
        });
        let timer = null;
        gd.addEventListener('input', e => {   // Mitglieder-Suche über den Server (ab 3 Zeichen); sonst bleibt der lokale Filter der Seite
            const inp = e.target.closest('.vx-msearch');
            if (!inp) return;
            clearTimeout(timer);
            const q = inp.value.trim();
            let box = $('.ix-msr', inp.parentNode);
            if (Array.from(q).length < 3) { if (box) box.remove(); return; }
            timer = setTimeout(() => {
                const cur = window.NexusInstX.cur;
                if (!cur) return;
                api('group_member_search', { id: cur.id, q }).then(d => {
                    if (d.fallback || inp.value.trim() !== q) return;
                    box = $('.ix-msr', inp.parentNode);
                    if (!box) { box = document.createElement('div'); box.className = 'ix-msr'; inp.insertAdjacentElement('afterend', box); }
                    box.innerHTML = '<h4>' + esc(T('Treffer in der ganzen Gruppe')) + ' · ' + d.items.length + '</h4>' + (d.items.length ? '<div class="vx-members">' + d.items.map(m => '<div class="vx-member">' + UI.img(m.image, 'vx-av sm', '') + '<a href="#" data-user="' + esc(m.id) + '">' + esc(m.name) + '</a><small>' + esc(dateOf(m.joined)) + '</small></div>').join('') + '</div>' : '<div class="vx-empty">' + esc(T('Keine Treffer.')) + '</div>');
                }).catch(() => {});
            }, 450);
        });
    }
    window.NexusInstX = { world, formExtras, instance, pane, group, cur: null, worldInfoHtml };
})();
