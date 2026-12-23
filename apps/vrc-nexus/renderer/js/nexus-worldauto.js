/* VRC Nexus 9.0 – 🎭 Avatar je Welt und 🔔 Merkliste für Welten (mit Hinweis bei Updates). Sitzt im Reiter „Sammlung“ (Karten im 4er-Raster). */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('waBox');
    if (!UI || !box) return;
    const esc = UI.esc, api = UI.api, toast = (m, b) => UI.toast(m, b), T = s => (window.t ? window.t(s) : s);
    let d = null, avs = [];
    const fail = e => toast('\uE01E ' + e.message, true);
    const short = id => String(id || '').slice(0, 13) + '…';
    const avName = id => { const a = avs.find(x => x.id === id); return a ? a.name : ''; };
    const when = ts => { if (!ts) return '–'; try { return new Date(ts * 1000).toLocaleString(); } catch (e) { return '–'; } };

    function render() {
        if (!d) return;
        if (box.contains(document.activeElement) && document.activeElement.matches('input[type=text]')) return;
        const c = d.cfg, rules = c.rules || [];
        const avOpts = '<option value="">' + esc(T('– Avatar wählen –')) + '</option>' + avs.map(a => '<option value="' + esc(a.id) + '">' + esc(a.name) + (a.fav ? ' ★' : '') + '</option>').join('');
        box.innerHTML = '<div class="nc-card sz-l"><h4>\uE06E ' + esc(T('Avatar je Welt')) + '</h4>'
            + '<p class="small muted">' + esc(T('Beim Betreten einer Welt wird automatisch der passende Avatar gewählt (höchstens alle 20 Sekunden). Bei Panik, im Privat-Modus oder bei gesperrtem 18+ wird nie gewechselt.')) + '</p>'
            + '<label class="check"><input type="checkbox" data-wa="on"' + (c.on ? ' checked' : '') + '> ' + esc(T('Avatar je Welt automatisch wechseln')) + '</label>'
            + (d.blocked ? '<p class="small bad">\uE035 ' + esc(T(d.blocked)) + '</p>' : '')
            + (d.last && d.last.msg ? '<p class="small muted">' + esc(T('Zuletzt')) + ': ' + esc(T(d.last.msg.split(':')[0])) + '</p>' : '')
            + '<table class="ob-rules">' + (rules.length ? rules.map(r => '<tr><td><b>' + esc(r.wname || short(r.world)) + '</b><div class="small muted">' + esc(short(r.world)) + '</div></td>'
                + '<td>→ ' + esc(r.aname || avName(r.avatar) || short(r.avatar)) + '</td>'
                + '<td><label class="check small"><input type="checkbox" data-wback="' + esc(r.world) + '"' + (r.back ? ' checked' : '') + '> ' + esc(T('beim Verlassen zurück')) + '</label></td>'
                + '<td><button type="button" class="btn btn-sm" data-wdel="' + esc(r.world) + '" title="' + esc(T('Entfernen')) + '">✕</button></td></tr>').join('')
                : '<tr><td class="muted">' + esc(T('Noch keine Regeln.')) + '</td></tr>') + '</table>'
            + '<div class="cf-grid"><label class="small cf-txt"><span>' + esc(T('Welt')) + '</span><input type="text" data-wa-world value="' + esc(d.world ? d.world.id : '') + '" placeholder="wrld_…"></label>'
            + '<label class="small cf-txt"><span>' + esc(T('Avatar')) + '</span><select data-wa-av>' + avOpts + '</select></label></div>'
            + '<p><button type="button" class="btn btn-sm btn-gold" data-wa-add>＋ ' + esc(T('Regel speichern')) + '</button> '
            + '<button type="button" class="btn btn-sm" data-wa-cur' + (d.world && d.wearing ? '' : ' disabled') + ' title="' + esc(T('Aktuelle Welt und aktuellen Avatar als Regel')) + '">\uE04E ' + esc(T('Aktuelle Welt + Avatar')) + '</button></p>'
            + (d.world ? '<p class="small muted">' + esc(T('Aktuelle Welt')) + ': ' + esc(d.world.name || short(d.world.id)) + '</p>' : '') + '</div>'
            + '<div class="nc-card sz-xl"><h4>\uE030 ' + esc(T('Merkliste')) + (d.new_count ? ' <span class="vx-pill rep">' + d.new_count + ' ' + esc(T('aktualisiert')) + '</span>' : '') + '</h4>'
            + '<p class="small muted">' + esc(T('Gemerkte Welten werden alle 6 Stunden auf Updates geprüft. Neu aktualisierte Welten tragen ein Kennzeichen, bis du sie als gesehen markierst.')) + '</p>'
            + (d.watch.length ? '<div class="cl-grid">' + d.watch.map(x => '<div class="cl-item"><div class="cl-img"' + (UI.pic(x.thumb) && !x.adult ? ' style="background-image:url(\'' + esc(UI.pic(x.thumb).replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"' : '') + ' data-wa-open="' + esc(x.id) + '"></div>'
                + '<b>' + esc(x.name) + '</b>' + (x.wnew ? ' <span class="vx-pill rep">\uE071 ' + esc(T('aktualisiert')) + '</span>' : '')
                + '<span class="muted small">' + esc(x.author) + '</span><span class="muted small">' + esc(T('geprüft')) + ': ' + esc(when(x.wchk)) + '</span>'
                + '<div class="nx-row">' + (x.wnew ? '<button type="button" class="nc-link" data-wa-seen="' + esc(x.id) + '">✓ ' + esc(T('Gesehen')) + '</button>' : '')
                + '<button type="button" class="nc-x" data-wa-unwatch="' + esc(x.id) + '" title="' + esc(T('Von der Merkliste entfernen')) + '">✕</button></div></div>').join('') + '</div>'
                : '<div class="nc-empty">' + esc(T('Noch keine Welt gemerkt. Im Welt-Fenster gibt es den Knopf „\uE030 Merken“.')) + '</div>')
            + '<p><button type="button" class="btn btn-sm" data-wa-check>↻ ' + esc(T('Jetzt prüfen')) + '</button></p></div>';
        const cur = d.wearing && box.querySelector('[data-wa-av]'); if (cur && avs.some(a => a.id === d.wearing)) cur.value = d.wearing;
    }
    const apply = r => { d = r; render(); };
    const load = () => api('wauto_get').then(apply).catch(fail);
    const loadAvatars = () => {
        const add = (l, fav) => { for (const a of l) { const o = avs.find(x => x.id === a.id); if (o) { o.fav = o.fav || fav; } else avs.push({ id: a.id, name: a.name, fav }); } };
        return api('avatars', { kind: 'mine' }).then(r => add(r.avatars || [], false)).catch(() => {})
            .then(() => api('avatars', { kind: 'favorites' })).then(r => add(r.avatars || [], true)).catch(() => {});
    };
    const rule = (world, avatar, extra) => api('wauto_rule', Object.assign({ world, avatar }, extra || {})).then(r => { apply(r); toast(T(r.msg)); }).catch(fail);

    box.addEventListener('change', e => {
        const el = e.target;
        if (el.dataset.wa === 'on') return api('wauto_on', { on: el.checked ? '1' : '0' }).then(apply).catch(fail);
        if (el.dataset.wback) { const r = d.cfg.rules.find(x => x.world === el.dataset.wback); if (r) rule(r.world, r.avatar, { back: el.checked ? '1' : '0' }); }
    });
    box.addEventListener('click', e => {
        const b = e.target.closest('button,[data-wa-open]'); if (!b) return;
        if (b.dataset.waOpen) return UI.openWorld(b.dataset.waOpen);
        if (b.dataset.wdel) return api('wauto_rule_del', { world: b.dataset.wdel }).then(r => { apply(r); toast(T(r.msg)); }).catch(fail);
        if (b.dataset.waSeen) return api('wauto_seen', { id: b.dataset.waSeen }).then(apply).catch(fail);
        if (b.dataset.waUnwatch) return api('wauto_watch', { id: b.dataset.waUnwatch, on: '0' }).then(r => { apply(r); toast(T(r.msg)); }).catch(fail);
        if ('waAdd' in b.dataset) {
            const w = box.querySelector('[data-wa-world]').value.trim(), a = box.querySelector('[data-wa-av]').value;
            if (!w || !a) return toast(T('Bitte Welt und Avatar angeben.'), true);
            const wn = d.world && d.world.id === w ? d.world.name : '';
            return rule(w, a, { wname: wn, aname: avName(a) });
        }
        if ('waCur' in b.dataset) { if (d.world && d.wearing) rule(d.world.id, d.wearing, { wname: d.world.name, aname: avName(d.wearing) }); return; }
        if ('waCheck' in b.dataset) { b.disabled = true; return api('wauto_check').then(r => { apply(r); toast(T(r.msg)); }).catch(fail); }
    });

    /** Knopf „🔔 Merken“ im Welt-Fenster (neben „📚 Sammlung“) */
    function decorate(id) {
        const btns = document.querySelector('#userBody .vx-u-btns') || document.querySelector('#userBody .vx-w-head');
        if (!btns || document.getElementById('waBtn')) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn-sm'; b.id = 'waBtn'; b.textContent = '\uE030 ' + T('Merken');
        let on = false;
        api('wauto_get').then(r => { on = r.watch.some(x => x.id === id); if (on) b.textContent = '\uE030 ' + T('Gemerkt'); }).catch(() => {});
        b.onclick = () => { b.disabled = true; api('wauto_watch', { id, on: on ? '0' : '1' }).then(r => { on = !on; b.textContent = '\uE030 ' + T(on ? 'Gemerkt' : 'Merken'); toast(T(r.msg)); if (r.new_count !== undefined) { d = r; render(); } }).catch(fail).then(() => { b.disabled = false; }); };
        btns.appendChild(b);
    }
    function open() { load(); loadAvatars().then(() => render()); }
    window.NexusWorldAuto = { open, decorate };
    const p = document.querySelector('[data-pane=coll]');
    if (p) new MutationObserver(() => { if (!p.hidden) open(); }).observe(p, { attributes: true, attributeFilter: ['hidden'] });
    if (p && !p.hidden) open();
})();
