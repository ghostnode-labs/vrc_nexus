/* VRC Nexus 9.9.4 – ⓘ Herkunft & Lizenzen: genau ein ⓘ oben rechts auf jeder Seite/jedem Fenster, das Teile aus Fremdprojekten enthält
 * (Liste: credits-map.js). Klick/Enter öffnet ein Popover mit allen Einträgen, Copyright-Zeile und „Lizenzen anzeigen“ (Über → Danke).
 * Tastatur: Enter/Leertaste öffnet, Esc schließt und gibt den Fokus zurück. Kein Inline-Skript/-Handler. */
(function () {
    const UI = window.NexusUI, M = window.NexusCreditsMap;
    if (!UI || !M) return;
    const { esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    let open = null;   // { btn, pop }

    function popHtml(key) {
        const items = M.forPage(key), seen = {};
        let h = '<h4>' + esc(T('Herkunft & Lizenzen')) + '</h4><p class="small muted">' + esc(T('Diese Seite enthält Teile aus offenen Projekten (MIT-Lizenz).')) + '</p><ul>';
        items.forEach(it => {
            const p = M.PROJECTS[it.projekt] || {};
            h += '<li><b>' + esc(T(it.funktion)) + '</b><br><span class="small">' + esc(T(it.art)) + ' · ' + esc(p.name || '') + ' · <code>' + esc(it.quelle) + '</code> · ' + esc(it.lizenz) + '</span></li>';
        });
        h += '</ul>';
        items.forEach(it => { const p = M.PROJECTS[it.projekt]; if (p && !seen[it.projekt]) { seen[it.projekt] = 1; h += '<p class="small">' + esc(p.name) + ': ' + esc(p.copyright) + ', ' + esc(p.lizenz) + '</p>'; } });
        return h + '<button type="button" class="btn btn-sm" data-cr="lic">' + esc(T('Lizenzen anzeigen')) + '</button>';
    }
    function close(focus) {
        if (!open) return;
        const b = open.btn; open.pop.remove(); b.setAttribute('aria-expanded', 'false'); open = null;
        if (focus) b.focus();
    }
    function toggle(btn) {
        if (open && open.btn === btn) return close(true);
        close(false);
        const pop = document.createElement('div');
        pop.className = 'nx-cr-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', T('Herkunft & Lizenzen'));
        pop.innerHTML = popHtml(btn.dataset.crKey);
        btn.parentNode.appendChild(pop); btn.setAttribute('aria-expanded', 'true'); open = { btn, pop };
        const f = pop.querySelector('button'); if (f) f.focus();
    }
    function mount(host, key) {
        if (!host || !M.forPage(key).length) return;
        const cur = host.querySelector(':scope > .nx-cr-wrap');
        if (cur) { const b = cur.querySelector('.nx-cr'); if (b && b.dataset.crKey !== key) { b.dataset.crKey = key; close(false); } return; }
        const w = document.createElement('div'); w.className = 'nx-cr-wrap';
        const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-cr'; b.dataset.crKey = key; b.textContent = 'ⓘ';
        b.setAttribute('aria-label', T('Herkunft & Lizenzen dieser Seite')); b.setAttribute('title', T('Herkunft & Lizenzen dieser Seite'));
        b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
        w.appendChild(b); host.insertBefore(w, host.firstChild);
    }
    function showLicenses() {
        close(false);
        fetch('help/THIRD_PARTY_NOTICES.md', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
            .then(t => UI.openModal('<h2>' + esc(T('Fremdcode & Lizenzen')) + '</h2><pre class="nx-lic" tabindex="0" data-no-i18n>' + esc(t) + '</pre>'))
            .catch(() => UI.toast(T('Lizenztext konnte nicht geladen werden.'), true));
    }

    // Seiten
    document.querySelectorAll('.vx-tab[data-pane]').forEach(p => mount(p, p.dataset.pane));
    mount(document.querySelector('.vx-login'), 'login');
    // Fenster: Inhalt wird beim Öffnen ersetzt → nach jedem Wechsel neu einsetzen
    const modal = document.getElementById('userModal'), body = document.getElementById('userBody'), grp = document.getElementById('groupDetail');
    const sync = () => { if (modal && body && modal.dataset.kind) mount(body, 'modal:' + modal.dataset.kind); };
    if (body) new MutationObserver(sync).observe(body, { childList: true });
    if (grp) new MutationObserver(() => mount(grp, 'modal:group')).observe(grp, { childList: true });

    document.addEventListener('click', e => {
        const b = e.target.closest('.nx-cr');
        if (b) return toggle(b);
        const a = e.target.closest('[data-cr="lic"]');
        if (a) { close(false); if (window.NexusAbout && window.NexusAbout.thanks) { UI.tab('about'); setTimeout(() => window.NexusAbout.thanks(), 350); } else showLicenses(); return; }
        if (open && !e.target.closest('.nx-cr-pop')) close(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(true); } }, true);
    window.NexusCredits = { showLicenses, mount };
})();
