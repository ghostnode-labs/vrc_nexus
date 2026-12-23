/* VRC Nexus 9.4 – Familien-/Gruppen-Freigaben für geteilte PCs (eigene Umsetzung).
 *   - Sperr-Bildschirm für Profile mit PIN (Fenster zwischen den Seitenleisten, .pm); Panik bleibt dort immer bedienbar.
 *   - ausgeblendete Werkzeug-Gruppen des Profils (Reiter weg; das Backend sperrt die Aktionen zusätzlich).
 *   - Werkzeug „👪 Familie & Profile“: eigene PIN, Profile anlegen/wechseln, Verwalter legt Rolle, Kinder/Jugend und Ausblendungen fest.
 * Prüfungen (Rollen, PIN, Einschränkungen) passieren alle im Backend (backend/profiles.js) – die Oberfläche zeigt nur an. */
(function () {
    'use strict';
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, b) => UI.toast(m, b), T = s => (window.t ? window.t(s) : s);
    const ROLE = { owner: ['\uE064', 'Verwalter'], member: ['\uE039', 'Mitglied'], guest: ['\uE05F', 'Gast'] };
    /** Werkzeug-Gruppe → Reiter, die ausgeblendet werden */
    const TABS = { chat: ['voice2', 'community:chat'], community: ['community', 'clubs', 'wiki', 'pulse', 'together', 'netgraph'], stream: ['stream', 'studio'], plugins: ['plugins'], remote: ['remote'] };
    const boot = window.VRCX || {};
    const nameOf = p => p.label || p.name || T('Neues Profil (noch nicht angemeldet)');
    const card = (sz, title, body) => '<section class="nc-card sz-' + sz + ' fam-card"><h4>' + title + '</h4>' + body + '</section>';
    const badges = p => '<span class="fam-badge">' + ROLE[p.role][0] + ' ' + esc(T(ROLE[p.role][1])) + '</span>' + (p.kids ? '<span class="fam-badge fam-kids">\uE039 ' + esc(T('Kinder/Jugend')) + '</span>' : '') + (p.pin ? '<span class="fam-badge">\uE026 PIN</span>' : '');

    // ---------- ausgeblendete Reiter ----------
    function applyHide(hide, kids) {
        const sel = [];
        for (const g of hide || []) for (const t of TABS[g] || []) { const [tab, sub] = t.split(':'); sel.push(sub ? '#tabs [data-tab="' + tab + '"][data-msub="' + sub + '"]' : '#tabs [data-tab="' + tab + '"]'); }
        let st = document.getElementById('famHideCss');
        if (!st) { st = document.createElement('style'); st.id = 'famHideCss'; document.head.appendChild(st); }
        st.textContent = sel.length ? sel.join(',\n') + ' { display: none !important; }' : '';
        document.body.classList.toggle('fam-kids', !!kids);
    }
    applyHide(boot.hide, boot.kids);

    // ---------- Sperr-Bildschirm ----------
    let lock = null;
    function showLock(d) {
        if (!lock) {
            lock = document.createElement('div');
            lock.className = 'pm fam-lock'; lock.id = 'famLock';
            lock.setAttribute('role', 'dialog'); lock.setAttribute('aria-modal', 'true'); lock.setAttribute('aria-labelledby', 'famLockTitle');
            document.body.appendChild(lock);
            lock.addEventListener('click', onLockClick);
            lock.addEventListener('submit', e => { e.preventDefault(); unlock(); });
            // Escape schließt den Sperr-Bildschirm NICHT
            lock.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } });
        }
        const me = d.items.find(p => p.current) || {};
        const others = d.items.filter(p => !p.current);
        lock.innerHTML = '<div class="pm-box fam-lockbox"><h3 id="famLockTitle">\uE026 ' + esc(T('Profil gesperrt')) + ' – ' + esc(nameOf(me)) + '</h3><div class="nc-grid">'
            + card('xl', '\uE01E ' + esc(T('Notfall')), '<div class="vh-row vh-sos"><button type="button" class="vh-b vh-panic" data-fam="panic">\uE01E ' + esc(T('PANIK')) + '<small>' + esc(T('Alles stoppen · Privat-Modus')) + '</small></button></div>')
            + card('m', '\uE06F ' + esc(T('PIN eingeben')), '<form class="fam-pinform" autocomplete="off"><label for="famPin">' + esc(T('PIN')) + '</label>'
                + '<input type="password" id="famPin" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" aria-describedby="famPinHint">'
                + '<div class="fam-pad" role="group" aria-label="' + esc(T('Ziffern')) + '">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '\uE00C'].map(k => '<button type="button" class="vh-b" data-fam="key" data-k="' + k + '"' + (k === '⌫' ? ' aria-label="' + esc(T('Löschen')) + '"' : k === '\uE00C' ? ' aria-label="' + esc(T('Entsperren')) + '"' : '') + '>' + k + '</button>').join('') + '</div>'
                + '<p class="small muted" id="famPinHint">' + (me.wait ? '\uE02B ' + esc(T('Zu viele falsche Versuche – bitte warten')) + ': ' + me.wait + ' s' : esc(T('Die PIN gilt nur auf diesem PC.'))) + '</p>'
                + '<button type="submit" class="btn btn-gold">\uE027 ' + esc(T('Entsperren')) + '</button></form>')
            + card('m', '⇄ ' + esc(T('Anderes Profil')), others.length ? '<div class="fam-list">' + others.map(p => '<button type="button" class="vh-b fam-sw" data-fam="switch" data-id="' + esc(p.id) + '">' + (p.kids ? '\uE039 ' : '\uE039 ') + esc(nameOf(p)) + (p.pin ? ' \uE026' : '') + '</button>').join('') + '</div>'
                : '<p class="small muted">' + esc(T('Keine weiteren Profile auf diesem PC.')) + '</p>')
            + '</div></div>';
        lock.hidden = false; document.body.style.overflow = 'hidden';
        setTimeout(() => { const i = document.getElementById('famPin'); if (i) i.focus(); }, 30);
    }
    function unlock() {
        const i = document.getElementById('famPin'); const pin = i ? i.value : '';
        api('prof_unlock', { pin }).then(() => { location.reload(); }).catch(e => { toast(e.message, true); if (i) { i.value = ''; i.focus(); } refreshLock(); });
    }
    function refreshLock() { api('prof_list').then(d => { if (d.locked) showLock(d); }).catch(() => {}); }
    function onLockClick(e) {
        const b = e.target.closest('[data-fam]'); if (!b) return;
        const a = b.dataset.fam, i = document.getElementById('famPin');
        if (a === 'panic') api('hm_run', { id: 'panic' }).then(r => toast(r.msg)).catch(x => toast(x.message, true));
        if (a === 'key' && i) { const k = b.dataset.k; if (k === '⌫') i.value = i.value.slice(0, -1); else if (k === '\uE00C') unlock(); else if (i.value.length < 12) i.value += k; i.focus(); }
        if (a === 'switch') switchTo(b.dataset.id);
    }
    function switchTo(id) {
        api('prof_switch', { id }).then(r => { if (r.msg) toast(r.msg); if (r.restart && !(window.VRCX && window.VRCX.app)) setTimeout(() => location.reload(), 700); }).catch(x => toast(x.message, true));
    }
    if (boot.locked) refreshLock();

    // ---------- Werkzeug „👪 Familie & Profile“ ----------
    let box = null, D = null, editId = '';
    async function render(el) {
        box = el || box; if (!box) return;
        if (!box.dataset.fam) { box.dataset.fam = '1'; box.addEventListener('click', onClick); }
        try { D = await api('prof_list'); } catch (e) { box.innerHTML = '<div class="nc-grid">' + card('m', '\uE01E', '<p class="small">' + esc(e.message) + '</p>') + '</div>'; return; }
        const me = D.items.find(p => p.current), owner = D.role === 'owner';
        const c = [];
        c.push(card('m', '\uE039 ' + esc(T('Dieses Profil')), '<p><b>' + esc(nameOf(me)) + '</b> ' + badges(me) + '</p>'
            + '<form class="fam-form" data-ff="pin" autocomplete="off">' + (me.pin ? '<label for="famOld">' + esc(T('Bisherige PIN')) + '</label><input type="password" id="famOld" inputmode="numeric" maxlength="12" autocomplete="off">' : '')
            + '<label for="famNew">' + esc(T(me.pin ? 'Neue PIN (4–12 Ziffern)' : 'PIN festlegen (4–12 Ziffern)')) + '</label><input type="password" id="famNew" inputmode="numeric" maxlength="12" autocomplete="new-password">'
            + '<label for="famNew2">' + esc(T('PIN wiederholen')) + '</label><input type="password" id="famNew2" inputmode="numeric" maxlength="12" autocomplete="new-password">'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-fam="pinset">\uE026 ' + esc(T(me.pin ? 'PIN ändern' : 'PIN speichern')) + '</button>'
            + (me.pin ? '<button type="button" class="btn" data-fam="pinclear">' + esc(T('PIN entfernen')) + '</button><button type="button" class="btn" data-fam="lock">\uE026 ' + esc(T('Jetzt sperren')) + '</button>' : '') + '</div></form>'
            + '<p class="small muted">' + esc(T('Die PIN wird nur als sicherer Hash (scrypt mit Salz) auf diesem PC gespeichert – nie im Klartext und nie hochgeladen.')) + '</p>'));
        c.push(card('l', '\uE03A ' + esc(T('Profile auf diesem PC')), '<div class="fam-plist">' + D.items.map(p => row(p, owner)).join('') + '</div>'
            + (owner ? '' : '<p class="small muted">' + esc(T('Rollen und Einschränkungen legt ein Verwalter-Profil fest.')) + '</p>')));
        if (D.role !== 'guest' && D.items.length < D.max) c.push(card('m', '＋ ' + esc(T('Neues Profil')), '<form class="fam-form" data-ff="add" autocomplete="off"><label for="famLabel">' + esc(T('Name auf diesem PC')) + '</label><input type="text" id="famLabel" maxlength="30">'
            + '<label for="famKind">' + esc(T('Art')) + '</label><select id="famKind"><option value="">' + esc(T('Erwachsene Person')) + '</option>' + (owner ? '<option value="kids">' + esc(T('Kinder/Jugend (ohne 18+)')) + '</option><option value="guest">' + esc(T('Gast')) + '</option>' : '') + '</select>'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-fam="add">＋ ' + esc(T('Profil anlegen')) + '</button></div>'
            + '<p class="small muted">' + esc(T('VRC Nexus startet danach neu und zeigt die VRChat-Anmeldung für das neue Profil.')) + '</p></form>'));
        c.push(card('m', '\uE021 ' + esc(T('So funktioniert es')), '<ul class="fam-ul"><li>' + esc(T('Jedes Profil hat eigene Daten und Einstellungen (eigene Datenbank).')) + '</li>'
            + '<li>' + esc(T('Verified 18+ und die 18+-Freischaltung gelten nur für die eigene Person – sie werden nie zwischen Profilen geteilt.')) + '</li>'
            + '<li>' + esc(T('Im Kinder-/Jugendprofil ist 18+ unmöglich, auch mit Verified 18+.')) + '</li>'
            + '<li>' + esc(T('Panik und Stopp funktionieren immer – auch im gesperrten Profil.')) + '</li>'
            + '<li>' + esc(T('Kinder- und Gast-Profile brauchen ein Verwalter-Profil mit PIN.')) + '</li></ul>'));
        box.innerHTML = '<div class="nc-grid">' + c.join('') + '</div>';
    }
    function row(p, owner) {
        const ed = owner && editId === p.id;
        let h = '<div class="fam-row"><div class="fam-who"><b>' + (p.current ? '\uE00C ' : '') + esc(nameOf(p)) + '</b>' + (p.name && p.label ? '<small class="muted">' + esc(p.name) + '</small>' : '') + '<span>' + badges(p) + '</span></div><div class="nc-row">'
            + (p.current ? '' : '<button type="button" class="btn btn-sm" data-fam="switch" data-id="' + esc(p.id) + '">⇄ ' + esc(T('Wechseln')) + '</button>')
            + (owner ? '<button type="button" class="btn btn-sm" data-fam="edit" data-id="' + esc(p.id) + '" aria-expanded="' + ed + '">\uE002 ' + esc(T('Bearbeiten')) + '</button>' : '')
            + (owner && !p.current && p.pin && (p.kids || p.role === 'guest') ? '<button type="button" class="btn btn-sm" data-fam="pinreset" data-id="' + esc(p.id) + '">' + esc(T('PIN zurücksetzen')) + '</button>' : '')
            + (owner && !p.current && p.id !== 'main' ? '<button type="button" class="btn btn-sm btn-danger" data-fam="remove" data-id="' + esc(p.id) + '">\uE001 ' + esc(T('Entfernen')) + '</button>' : '') + '</div></div>';
        if (ed) {
            h += '<form class="fam-form fam-edit" data-ff="set" autocomplete="off"><label for="famEL">' + esc(T('Name auf diesem PC')) + '</label><input type="text" id="famEL" maxlength="30" value="' + esc(p.label) + '">'
                + '<label for="famER">' + esc(T('Rolle')) + '</label><select id="famER">' + Object.keys(ROLE).map(r => '<option value="' + r + '"' + (p.role === r ? ' selected' : '') + '>' + ROLE[r][0] + ' ' + esc(T(ROLE[r][1])) + '</option>').join('') + '</select>'
                + '<label class="fam-chk"><input type="checkbox" id="famEK"' + (p.kids ? ' checked' : '') + '> \uE039 ' + esc(T('Kinder/Jugend (18+ immer aus)')) + '</label>'
                + '<fieldset class="fam-fs"><legend>' + esc(T('Ausgeblendete Werkzeuge')) + '</legend>' + D.groups.map(g => '<label class="fam-chk"><input type="checkbox" data-fg="' + g.id + '"' + (p.hide.includes(g.id) ? ' checked' : '') + '> ' + esc(T(g.label)) + '</label>').join('') + '</fieldset>'
                + '<div class="nc-row"><button type="button" class="btn btn-gold" data-fam="save" data-id="' + esc(p.id) + '">' + esc(T('Speichern')) + '</button><button type="button" class="btn" data-fam="edit" data-id="">' + esc(T('Abbrechen')) + '</button></div></form>';
        }
        return h;
    }
    const v = id => { const el = box && box.querySelector('#' + id); return el ? el.value : ''; };
    const done = r => { if (r && r.msg) toast(r.msg); render(); };
    async function onClick(e) {
        const b = e.target.closest('[data-fam]'); if (!b) return;
        const a = b.dataset.fam, fail = x => toast(x.message, true);
        if (a === 'pinset') { if (v('famNew') !== v('famNew2')) { toast(T('Die beiden PINs sind verschieden.'), true); return; } api('prof_pin_set', { pin: v('famNew'), old: v('famOld') }).then(done).catch(fail); }
        if (a === 'pinclear') api('prof_pin_clear', { old: v('famOld') }).then(done).catch(fail);
        if (a === 'lock') api('prof_lock').then(() => location.reload()).catch(fail);
        if (a === 'switch') switchTo(b.dataset.id);
        if (a === 'edit') { editId = b.dataset.id || ''; render(); }
        if (a === 'save') {
            const hide = [...box.querySelectorAll('[data-fg]')].filter(x => x.checked).map(x => x.dataset.fg).join(',');
            api('prof_set', { id: b.dataset.id, label: v('famEL'), role: v('famER'), kids: box.querySelector('#famEK').checked ? '1' : '0', hide }).then(r => { editId = ''; done(r); }).catch(fail);
        }
        if (a === 'pinreset' && (await UI.confirmAsk(T('PIN dieses Profils zurücksetzen?')))) api('prof_pin_reset', { id: b.dataset.id }).then(done).catch(fail);
        if (a === 'remove' && (await UI.confirmAsk(T('Profil und alle seine Daten auf diesem PC entfernen?')))) api('prof_remove', { id: b.dataset.id }).then(done).catch(fail);
        if (a === 'add' && (await UI.confirmAsk(T('Neues Profil anlegen? VRC Nexus startet dafür neu.')))) api('prof_add', { label: v('famLabel'), kind: v('famKind') }).then(r => { if (r.msg) toast(r.msg); if (r.restart && !(window.VRCX && window.VRCX.app)) setTimeout(() => location.reload(), 700); }).catch(fail);
    }
    window.NexusFamily = { render, applyHide };
})();
