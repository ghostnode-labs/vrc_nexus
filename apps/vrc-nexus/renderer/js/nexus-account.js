/* VRC Nexus – 🪪 Nexus-Konto & 🔞 NSFW-Freigabe (Einstellungen → Erweitert und im gesperrten NSFW-Bereich).
 * Verbinden nur über das GhostNode-Konto („Mit GhostNode verbinden“, Besitzerin 2026-12-11 – keine Bio-Prüfung mehr; nicht angemeldet →
 * erst GhostNode-Anmeldung im Browser, danach automatisch verbinden), Status „Verified 18+“ (nur vom Server, bestätigt auf dem eigenen
 * GhostNode-Profil), NSFW-Schalter, Geräte. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const day = ts => ts ? new Date(ts * 1000).toLocaleDateString(window.nxLoc ? nxLoc() : 'de-DE') : '–';
    let st = null;
    const boxes = new Set();

    function html() {
        if (!st) return '<div class="vx-loading">…</div>';
        if (!st.connected) {
            const gn = st.gn || {};
            return (st.expired ? '<p class="vx-expired">\uE02A ' + esc(T('Deine Nexus-Anmeldung ist abgelaufen oder wurde beendet – du wurdest automatisch abgemeldet. Bitte neu verbinden.')) + '</p>' : '') + '<p class="nx-hint">' + esc(T('Ein Konto für Community, Warnliste und NSFW – an deiner VRChat-ID, ohne eigenes Passwort. Online-Dienste sind freiwillig; ohne Konto funktioniert die App wie bisher.')) + '</p>'
                + (gn.available === false
                    ? '<p class="nx-hint">' + esc(T('Auf dem Handy geht „Mit GhostNode verbinden“ noch nicht (die GhostNode-Anmeldung braucht den PC). Verbinde die GhostID in VRC Nexus am PC – oder nutze Nexus Web im Browser.')) + '</p>'
                    : '<p class="nx-hint">' + esc(T('Du meldest dich mit deinem GhostNode-Konto an – dein VRChat-Konto muss auf der Webseite mit diesem GhostNode-Konto verbunden sein. Pro VRChat-Konto geht nur ein GhostNode-Konto.')) + '</p>'
                        + (gn.connected && gn.name ? '<p class="nx-hint small">' + esc(T('Angemeldet bei GhostNode als')) + ' <b>' + esc(gn.name) + '</b></p>' : '')
                        + '<div class="nx-row"><button type="button" class="btn btn-sm btn-gold" data-acct="gn">\uE039 ' + esc(T('Mit GhostNode verbinden')) + '</button>'
                        + '<a class="btn btn-sm" href="' + esc(st.link_url || '#') + '" target="_blank" rel="noopener">' + esc(T('VRChat auf der Webseite verbinden')) + ' ↗</a></div>')
                + (st.error ? '<p class="nx-hint bad">\uE01E ' + esc(T(st.error)) + '</p>' : '');
        }
        const a = st.account, g = st.age;
        const agePage = '<a class="btn btn-sm" href="' + esc(st.age_page || '#') + '" target="_blank" rel="noopener">\uE039 ' + esc(T('18+ auf GhostNode bestätigen')) + ' ↗</a>';
        return (st.lost && !g.verified ? '<div class="tts-help">\uE01E ' + esc(T(st.lost.title)) + '<br>' + esc(T('GhostNode meldet für dein Konto keine bestätigte Altersprüfung (18+) mehr. NSFW ist gesperrt – auf deinem GhostNode-Profil neu bestätigen.')) + '</div>' : '')
            + '<div class="vx-kpis sm"><div><b>' + esc(a.name || '–') + '</b><span>' + esc(T('GhostID')) + '</span></div>'
            + '<div><b class="' + (g.verified ? 'acct-ok' : 'bad') + '">' + (g.verified ? '\uE00C Verified 18+' : '\uE00B ' + esc(T('nicht verifiziert'))) + '</b><span>' + (g.verified ? esc(T('gültig bis')) + ' ' + day(g.age_until) : esc(T('VRChat-Altersstatus'))) + '</span></div>'
            + '<div><b>' + (g.nsfw_on ? '18+ ' + esc(T('an')) : esc(T('aus'))) + '</b><span>NSFW</span></div></div>'
            + (!g.verified ? '<p class="nx-hint">' + esc(T('18+ wird nur auf deinem GhostNode-Profil bestätigt')) + '</p><div class="nx-row">' + agePage + '</div>' : '')
            + '<label class="check"><input type="checkbox" data-acct="nsfw"' + (g.nsfw_on ? ' checked' : '') + (g.verified ? '' : ' disabled') + '> 18+ ' + esc(T('NSFW-Inhalte und -Werkzeuge anzeigen (freiwillig, jederzeit abschaltbar)')) + '</label>'
            + '<div class="nx-row"><button type="button" class="btn btn-sm" data-acct="recheck">⟳ ' + esc(T('Stand neu laden')) + '</button><button type="button" class="btn btn-sm" data-acct="logout">' + esc(T('Auf diesem Gerät abmelden')) + '</button></div>'
            + (st.devices && st.devices.length > 1 ? '<details><summary class="small">' + esc(T('Angemeldete Geräte')) + ' (' + st.devices.length + ')</summary>' + st.devices.map(d => '<div class="nx-row"><span class="small">' + esc(d.name) + ' · ' + day(d.last_seen) + '</span><button type="button" class="nc-x" data-acct="dev" data-id="' + esc(d.id) + '" title="' + esc(T('abmelden')) + '">✕</button></div>').join('') + '</details>' : '')
            + (st.error ? '<p class="nx-hint bad">\uE01E ' + esc(T(st.error)) + '</p>' : '');
    }
    function paint() { for (const b of [...boxes]) { if (!document.body.contains(b)) { boxes.delete(b); continue; } b.innerHTML = html(); } }
    function load(refresh) { return api('acct_get', refresh ? { refresh: '1' } : {}).then(d => { st = d; paint(); }).catch(e => { st = { connected: false, error: e.message }; paint(); }); }
    const run = (act, data, busyEl) => { if (busyEl) busyEl.disabled = true; return api(act, data || {}).then(d => { st = d; paint(); if (d.msg) toast(d.msg); if (window.NexusNsfw) window.NexusNsfw.refresh(); }).catch(e => { toast('\uE01E ' + e.message, true); if (busyEl) busyEl.disabled = false; load(); }); };

    document.addEventListener('click', async e => {
        const b = e.target.closest('[data-acct]');
        if (!b || b.type === 'checkbox') return;
        const k = b.dataset.acct;
        if (k === 'gn') { b.textContent = '\uE02B ' + T((st && st.gn && st.gn.connected) ? 'Verbinde …' : 'Anmeldung im Browser …'); return run('acct_gn_connect', {}, b); }
        if (k === 'recheck') return run('acct_recheck', {}, b);
        if (k === 'logout' && (await UI.confirmAsk(T('GhostID auf diesem Gerät abmelden? NSFW wird dabei gesperrt.')))) return run('acct_logout', {}, b);
        if (k === 'dev') return run('acct_logout', { device: b.dataset.id }, b);
    });
    document.addEventListener('change', async e => {
        const c = e.target.closest('[data-acct="nsfw"]');
        if (!c) return;
        if (c.checked && !(await UI.confirmAsk(T('NSFW einschalten? Damit bestätigst du, volljährig zu sein. Inhalte bleiben getrennt und lassen sich jederzeit wieder ausschalten.')))) { c.checked = false; return; }
        run('acct_nsfw', { on: c.checked ? '1' : '0' }, c);
    });

    window.NexusAccount = {
        render(el) { if (!el) return; boxes.add(el); el.innerHTML = html(); load(false); },
        refresh: () => load(true),
    };
})();
