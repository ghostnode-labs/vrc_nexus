/* VRC Nexus – 👑 Admin → 🌐 Webseite (9.0, nur Besitzer): der Admin-Bereich der GhostNode-Webseite 1:1 eingebettet.
 * Läuft in einer Electron-<webview> mit eigener Partition; main.js (hardenAdminWeb) prüft Besitzer, Partition und Adresse
 * und härtet die Ansicht (kein Node, kein Preload, keine Berechtigungen, fremde Adressen → Browser).
 * Angemeldet wird auf der Webseite selbst – die App speichert oder füllt kein Passwort aus.
 * Ohne Electron (Test-Server, Android) oder wenn die Webseite nicht antwortet: Hinweis mit „Erneut versuchen“ / „Im Browser öffnen“. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let root = null, info = null, wv = null, title = '', failed = '', pending = '', bound = false;

    const tabOf = u => { try { return new URL(u).searchParams.get('tab') || ''; } catch (e) { return ''; } };
    const siteUrl = tab => (info && info.url ? info.url + (tab && /^[a-z][a-z0-9_]{0,31}$/.test(tab) ? '?tab=' + tab : '') : '');
    const canEmbed = () => !!(info && info.embed && info.url && document.createElement('webview').constructor !== HTMLUnknownElement);

    function bar() {
        const dis = wv ? '' : ' disabled';
        return '<div class="adw-bar" role="toolbar" aria-label="' + esc(T('Webseiten-Admin')) + '">'
            + '<button type="button" class="btn btn-sm" data-adw="back" aria-label="' + esc(T('Zurück')) + '" title="' + esc(T('Zurück')) + '"' + dis + '>◀</button>'
            + '<button type="button" class="btn btn-sm" data-adw="fwd" aria-label="' + esc(T('Vorwärts')) + '" title="' + esc(T('Vorwärts')) + '"' + dis + '>▶</button>'
            + '<button type="button" class="btn btn-sm" data-adw="reload" aria-label="' + esc(T('Neu laden')) + '" title="' + esc(T('Neu laden')) + '"' + dis + '>⟳</button>'
            + '<span class="adw-title" data-no-i18n id="adwTitle">' + esc(title || (info && info.origin ? info.origin.replace(/^https:\/\//, '') : '')) + '</span>'
            + '<button type="button" class="btn btn-sm" data-adw="ext"' + (info && info.url ? '' : ' disabled') + '>↗ ' + esc(T('Im Browser öffnen')) + '</button></div>';
    }
    function empty(why) {
        return '<div class="adw-empty" role="status"><div class="adw-empty-ic" aria-hidden="true">\uE03D</div>'
            + '<h3>' + esc(why === 'noembed' ? T('Eingebettete Ansicht nicht verfügbar') : T('Webseite nicht erreichbar')) + '</h3>'
            + '<p class="muted small">' + esc(why === 'noembed' ? T('Der Admin-Bereich der Webseite lässt sich nur in der Desktop-App einbetten. Im Browser geht es immer.')
                : T('Der Admin-Bereich der GhostNode-Webseite antwortet gerade nicht. Prüfe die Verbindung und versuche es noch einmal.')) + '</p>'
            + '<div class="nc-row adw-empty-act"><button type="button" class="btn btn-gold" data-adw="retry">⟳ ' + esc(T('Erneut versuchen')) + '</button>'
            + '<button type="button" class="btn" data-adw="ext"' + (info && info.url ? '' : ' disabled') + '>↗ ' + esc(T('Im Browser öffnen')) + '</button></div>'
            + '<p class="muted small">' + esc(T('Angemeldet wird auf der Webseite selbst (mit deren Zwei-Faktor-Anmeldung) – die App speichert kein Passwort.')) + '</p></div>';
    }
    function fit() {
        const f = root && root.querySelector('.adw-frame');
        if (!f || root.hidden) return;
        const top = f.getBoundingClientRect().top;
        f.style.height = Math.max(360, Math.floor(window.innerHeight - top - 16)) + 'px';
    }
    function syncBar() {
        if (!root || !wv) return;
        const b = root.querySelector('[data-adw=back]'), fw = root.querySelector('[data-adw=fwd]');
        try { if (b) b.disabled = !wv.canGoBack(); if (fw) fw.disabled = !wv.canGoForward(); } catch (e) { /* noch nicht bereit */ }
        const tt = root.querySelector('#adwTitle'); if (tt) tt.textContent = title;
    }
    function draw() {
        if (!root) return;
        if (!info) { root.innerHTML = '<div class="vx-loading">…</div>'; return; }
        if (!canEmbed()) { wv = null; root.innerHTML = bar() + empty('noembed'); return; }
        if (failed || info.reachable === false) { wv = null; root.innerHTML = bar() + empty('down'); return; }
        if (wv && root.contains(wv)) { syncBar(); return; }
        root.innerHTML = bar() + '<div class="adw-frame"></div>';
        wv = document.createElement('webview');
        // keine nodeintegration, kein preload; main.js erzwingt die sicheren Einstellungen ohnehin
        wv.setAttribute('partition', info.partition);
        wv.setAttribute('allowpopups', '');
        wv.setAttribute('webpreferences', 'contextIsolation=yes, sandbox=yes, javascript=yes');
        wv.setAttribute('src', siteUrl(pending));
        wv.setAttribute('aria-label', T('Webseiten-Admin'));
        pending = '';
        wv.addEventListener('page-title-updated', e => { title = String(e.title || '').slice(0, 120); syncBar(); });
        wv.addEventListener('did-navigate', () => syncBar());
        wv.addEventListener('did-navigate-in-page', () => syncBar());
        wv.addEventListener('did-fail-load', e => { if (e.isMainFrame && e.errorCode !== -3) { failed = String(e.errorDescription || e.errorCode); draw(); } });
        root.querySelector('.adw-frame').appendChild(wv);
        syncBar(); requestAnimationFrame(fit);
    }
    function load(check) {
        return api('admin_site', { check: check ? '1' : '0' }).then(d => { info = d; draw(); }).catch(x => { if (root) root.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; });
    }
    function onClick(e) {
        const b = e.target.closest('[data-adw]');
        if (!b || b.disabled) return;
        const a = b.dataset.adw;
        if (a === 'back' && wv) return wv.goBack();
        if (a === 'fwd' && wv) return wv.goForward();
        if (a === 'reload' && wv) return wv.reload();
        if (a === 'retry') { failed = ''; info = null; draw(); return load(true); }
        if (a === 'ext') { let u = ''; try { u = wv ? wv.getURL() : ''; } catch (x) { u = ''; } return api('admin_site_open', { url: u || siteUrl(pending) }).catch(x => toast(x.message, true)); }
    }
    /** Ansicht zeigen; optional gleich einen Bereich der Webseite öffnen (z. B. „nx_warn“) */
    function mount(el, tab) {
        root = el;
        if (!root) return;
        if (!bound) {
            bound = true;
            root.addEventListener('click', onClick);
            window.addEventListener('resize', () => requestAnimationFrame(fit));
            if ('ResizeObserver' in window) new ResizeObserver(() => requestAnimationFrame(fit)).observe(document.documentElement);
        }
        if (tab) {
            if (wv && info) { try { if (tabOf(wv.getURL()) !== tab) wv.loadURL(siteUrl(tab)); } catch (x) { pending = tab; } }
            else pending = tab;
        }
        if (!info) { draw(); load(true); } else { draw(); requestAnimationFrame(fit); }
    }
    window.NexusAdminWeb = { mount, fit };
})();
