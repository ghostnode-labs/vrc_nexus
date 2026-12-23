/* VRC Nexus 9.9.4 (P4) – Abzeichen-Block im Profil, Boop-Knopf (nur Klick), Konto-Status, Impostor, Avatar-Größe und OSCQuery-Infos im Debugger.
 * Platzhalter mit data-p4="…" werden von einem Beobachter gefüllt (wie nexus-deco.js) – kein Inline-Skript, alle Klicks über data-p4a. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad), T = x => (window.t ? window.t(x) : x);
    const BOOP_MS = 60000;
    const boopAt = {};   // nur Anzeige – die verbindliche Abklingzeit prüft das Backend

    const dateOf = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString((document.documentElement.lang || undefined)); };
    function badgeImg(b) { return '<img src="' + esc(UI.pic ? (UI.pic(b.img) || b.img) : b.img) + '" alt="' + esc(b.name) + '" loading="lazy" referrerpolicy="no-referrer">'; }
    /** „ABZEICHEN“ unter den Gruppen: showcased zuerst (Backend sortiert), Tooltip, „Alle sehen“ klappt die ganze Liste auf */
    function badgeBlock(u) {
        const l = u.badge_list || [];
        if (!l.length) return '';
        const tip = b => b.name + (b.desc ? ' – ' + b.desc : '') + (b.at ? ' (' + dateOf(b.at) + ')' : '');
        const top = l.filter(b => b.showcased).concat(l.filter(b => !b.showcased)).slice(0, 8);
        return '<div class="u-sub p4-badges"><div class="p4-bh"><h5>' + esc(T('Abzeichen')) + '</h5>'
            + (l.length > top.length || l.some(b => b.desc) ? '<button type="button" class="nc-link" data-p4a="allbadges" aria-expanded="false">' + esc(T('Alle sehen')) + ' (' + l.length + ')</button>' : '') + '</div>'
            + '<div class="p4-brow">' + top.map(b => '<span class="p4-b' + (b.showcased ? ' on' : '') + '" tabindex="0" title="' + esc(tip(b)) + '">' + badgeImg(b) + '</span>').join('') + '</div>'
            + '<ul class="p4-ball" hidden>' + l.map(b => '<li>' + badgeImg(b) + '<span><b>' + esc(b.name) + '</b>' + (b.showcased ? ' <small>' + esc(T('angezeigt')) + '</small>' : '')
                + (b.desc ? '<small>' + esc(b.desc) + '</small>' : '') + (b.at ? '<small>' + esc(dateOf(b.at)) + '</small>' : '') + '</span></li>').join('') + '</ul></div>';
    }
    /** Boop-Knopf: nur im Profil einer befreundeten Person, nur per Klick */
    function boopButton(u) {
        return '<span class="p4-boop"><button type="button" class="btn btn-sm" data-p4a="boop" data-id="' + esc(u.id) + '" title="' + esc(T('Einen Boop senden (nur per Klick, mit Pause)')) + '">\uE00F ' + esc(T('Boop')) + '</button>'
            + '<select class="p4-emo" data-p4="emojis" aria-label="' + esc(T('Emoji für den Boop')) + '" hidden></select></span>';
    }

    function standing(el) {
        el.innerHTML = '<h5>' + esc(T('Kontostatus (VRChat)')) + '</h5><span class="vx-small">…</span>';
        api('p4_standing').then(d => {
            const s = d.standing;
            el.innerHTML = '<h5>' + esc(T('Kontostatus (VRChat)')) + '</h5>' + (s ? '<span class="vx-pill p4-st-' + esc(s.standing === 'good' ? 'ok' : 'warn') + '">' + esc(s.label) + '</span>'
                + (s.clear_days ? ' <span class="vx-small">' + esc(T('Bereinigung in')) + ' ' + s.clear_days + ' ' + esc(T('Tagen')) + '</span>' : '')
                + (s.sanctions.length ? '<ul class="vx-small">' + s.sanctions.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '')
                : '<span class="vx-small">' + esc(d.msg || '') + '</span>');
        }).catch(() => { el.remove(); });
    }

    function impostor(el) {
        const id = el.dataset.id;
        el.innerHTML = '<h5>Impostor</h5><span class="vx-small">…</span>';
        api('p4_impostor_stats').then(d => {
            const s = d.stats;
            el.innerHTML = '<h5>Impostor</h5><div class="nx-row"><button type="button" class="btn btn-sm" data-p4a="imp" data-op="enqueue" data-id="' + esc(id) + '">\uE03B ' + esc(T('Impostor erzeugen')) + '</button>'
                + '<button type="button" class="btn btn-sm btn-danger" data-p4a="imp" data-op="delete" data-id="' + esc(id) + '">\uE001 ' + esc(T('Impostor löschen')) + '</button></div>'
                + '<span class="vx-small">' + (s ? esc(T('Warteschlange')) + ': ' + (s.state ? esc(s.state) + ' · ' : '') + '~' + s.eta_s + ' s' : esc(T('Warteschlange: keine Angabe von VRChat'))) + '</span>';
        }).catch(() => { el.remove(); });
    }

    function oscq(el) {
        const draw = () => api('p4_oscq').then(d => {
            if (!el.isConnected) return;
            const keys = Object.keys(d.face || {});
            el.innerHTML = '<div class="p4-row"><b>' + esc(T('Avatar')) + ':</b> ' + (d.name ? esc(d.name) : '<span class="vx-small">' + esc(d.known ? T('kein Name im OSCQuery') : T('OSCQuery nicht verbunden')) + '</span>') + '</div>'
                + (keys.length ? '<details class="p4-face"><summary>' + esc(T('Gesichts-Tracking')) + ' (' + keys.length + ')</summary><div class="p4-facegrid">' + keys.map(k => '<span title="' + esc(k) + '">' + esc(k.replace(/^.*\//, '')) + '=<b>' + esc(typeof d.face[k] === 'number' ? Math.round(d.face[k] * 1000) / 1000 : d.face[k]) + '</b></span>').join('') + '</div></details>' : '');
        }).catch(() => {}).finally(() => { if (el.isConnected) setTimeout(draw, 2500); });
        draw();
    }

    function eye(el) {
        let st = null;
        const view = () => {
            const e = st.eye, c = st.cfg, lim = e.known ? (e.min !== null ? e.min : '?') + ' – ' + (e.max !== null ? e.max : '?') + ' m' : T('Grenzen unbekannt (OSCQuery nicht verbunden)');
            const wc = c.worlds[st.world];
            el.innerHTML = '<details class="p4-eye"' + (el.dataset.open ? ' open' : '') + '><summary>\uE002 ' + esc(T('Avatar-Größe (OSC)')) + '</summary>'
                + (e.allowed === false ? '<p class="vx-small">' + esc(T('Dieser Avatar oder diese Welt erlaubt keine Größenänderung.')) + '</p>' : '')
                + '<div class="nx-row"><input type="number" step="0.01" min="0.1" max="100" class="p4-eyev" value="' + esc(e.current || '') + '" aria-label="' + esc(T('Augenhöhe in Metern')) + '"> m '
                + '<input type="range" class="p4-eyer" min="' + esc(e.min !== null ? e.min : 0.1) + '" max="' + esc(e.max !== null ? e.max : 5) + '" step="0.01" value="' + esc(e.current || 1.2) + '" aria-label="' + esc(T('Größe')) + '">'
                + '<button type="button" class="btn btn-sm btn-gold" data-p4a="eyeset">' + esc(T('Senden')) + '</button></div><span class="vx-small">' + esc(T('Erlaubt')) + ': ' + esc(lim) + '</span>'
                + '<div class="nx-row p4-profs">' + c.profiles.map(p => '<span class="p4-prof"><button type="button" class="btn btn-sm" data-p4a="eyeprof" data-v="' + esc(p.value) + '">' + esc(p.name) + ' · ' + p.value + ' m</button><button type="button" class="vx-copy" data-p4a="eyedel" data-n="' + esc(p.name) + '" aria-label="' + esc(T('Profil löschen')) + '">✕</button></span>').join('')
                + '<input type="text" class="p4-eyen" maxlength="30" placeholder="' + esc(T('Name')) + '" aria-label="' + esc(T('Name des Profils')) + '"><button type="button" class="btn btn-sm" data-p4a="eyesave">＋ ' + esc(T('Profil speichern')) + '</button></div>'
                + '<label class="vx-auto"><input type="checkbox" class="p4-eyew"' + (c.perWorld ? ' checked' : '') + '> ' + esc(T('Größe je Welt automatisch setzen')) + '</label>'
                + (st.world ? '<div class="nx-row"><button type="button" class="btn btn-sm" data-p4a="eyeworld">' + esc(wc !== undefined ? T('Größe dieser Welt ändern') + ' (' + wc + ' m)' : T('Aktuelle Größe für diese Welt merken')) + '</button>'
                    + (wc !== undefined ? '<button type="button" class="btn btn-sm" data-p4a="eyeworlddel">' + esc(T('Entfernen')) + '</button>' : '') + '</div>' : '')
                + '</details>';
            const d = el.querySelector('details'); d.addEventListener('toggle', () => { el.dataset.open = d.open ? '1' : ''; });
            const r = el.querySelector('.p4-eyer'), n = el.querySelector('.p4-eyev');
            if (r) r.addEventListener('input', () => { n.value = r.value; });
        };
        const load = () => api('p4_eye_state').then(d => { st = d; view(); }).catch(() => {});
        el._p4reload = load;
        load();
    }

    function bind(el) {
        if (el.dataset.p4on) return;
        el.dataset.p4on = '1';
        const k = el.dataset.p4;
        if (k === 'standing') standing(el);
        else if (k === 'impostor') impostor(el);
        else if (k === 'oscq') oscq(el);
        else if (k === 'eye') eye(el);
        else if (k === 'emojis') api('p4_emojis').then(d => { if (d.emojis && d.emojis.length) { el.innerHTML = '<option value="">' + esc(T('ohne Emoji')) + '</option>' + d.emojis.map(e => '<option value="' + esc(e.id) + '" data-v="' + e.version + '">' + esc(e.name || e.id) + '</option>').join(''); el.hidden = false; } }).catch(() => {});
    }
    function scan(root) { (root || document).querySelectorAll('[data-p4]:not([data-p4on])').forEach(bind); }
    new MutationObserver(ms => { if (ms.some(m => m.addedNodes.length)) scan(); }).observe(document.body, { childList: true, subtree: true });

    const reloadEye = () => document.querySelectorAll('[data-p4="eye"]').forEach(x => x._p4reload && x._p4reload());
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-p4a]');
        if (!b) return;
        const a = b.dataset.p4a, root = b.closest('[data-p4="eye"]');
        const fail = x => toast(x.message, true);
        if (a === 'allbadges') { const box = b.closest('.p4-badges'), l = box.querySelector('.p4-ball'); l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); return; }
        if (a === 'boop') {
            const id = b.dataset.id;
            if (boopAt[id] && Date.now() - boopAt[id] < BOOP_MS) return toast(T('Diese Person hast du gerade gebooped – bitte kurz warten.'), true);
            const sel = b.parentNode.querySelector('.p4-emo'), opt = sel && !sel.hidden && sel.value ? sel.selectedOptions[0] : null;
            b.disabled = true;
            api('p4_boop', { id, emojiId: opt ? opt.value : '', emojiVersion: opt ? opt.dataset.v : '' }).then(d => { boopAt[id] = Date.now(); toast(d.msg); setTimeout(() => { b.disabled = false; }, BOOP_MS); })
                .catch(x => { toast(x.message, true); b.disabled = false; });
            return;
        }
        if (a === 'imp') {
            const go = () => { b.disabled = true; api('p4_impostor', { id: b.dataset.id, op: b.dataset.op }).then(d => toast(d.msg)).catch(fail).finally(() => { b.disabled = false; }); };
            if (b.dataset.op === 'delete') UI.confirmAsk(T('Impostor dieses Avatars löschen?')).then(ok => { if (ok) go(); }); else go();
            return;
        }
        if (!root) return;
        const val = () => root.querySelector('.p4-eyev').value;
        if (a === 'eyeset') api('p4_eye_set', { value: val() }).then(d => toast(d.msg)).catch(fail);
        if (a === 'eyeprof') { root.querySelector('.p4-eyev').value = b.dataset.v; api('p4_eye_set', { value: b.dataset.v }).then(d => toast(d.msg)).catch(fail); }
        if (a === 'eyesave') api('p4_eye_profile', { name: root.querySelector('.p4-eyen').value, value: val() }).then(reloadEye).catch(fail);
        if (a === 'eyedel') api('p4_eye_profile', { name: b.dataset.n, op: 'delete' }).then(reloadEye).catch(fail);
        if (a === 'eyeworld' || a === 'eyeworlddel') api('p4_eye_state').then(s => api('p4_eye_world', { world: s.world, value: val(), op: a === 'eyeworlddel' ? 'delete' : '' })).then(reloadEye).catch(fail);
    });
    document.addEventListener('change', e => { const c = e.target.closest('.p4-eyew'); if (c) api('p4_eye_world', { on: c.checked ? '1' : '0' }).catch(x => toast(x.message, true)); });

    window.NexusP4 = { badgeBlock, boopButton };
    scan();
})();
