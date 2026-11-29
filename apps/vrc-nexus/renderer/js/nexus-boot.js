'use strict';
/* 9.4: Start-Daten der Seite (window.VRCX) – früher ein Inline-Skript in page.html, jetzt ein JSON-Block (strenge CSP: nur Skript-Dateien). */
(function () {
    const el = document.getElementById('vrcxBoot');
    try { window.VRCX = el ? JSON.parse(el.textContent || '{}') : (window.VRCX || {}); } catch (e) { window.VRCX = window.VRCX || {}; }
}());

/* 9.4: Schlüssel der App-Seite (main.js setzt <meta name="nexus-key">) bei jeder Anfrage an nexus.php mitschicken.
 * Ohne Meta-Tag (Handy-App, Test-Server) bleibt fetch unverändert. */
(function () {
    const m = document.querySelector('meta[name="nexus-key"]');
    const key = m ? m.getAttribute('content') : '';
    if (!key || !window.fetch || window.fetch.nexusKeyed) return;
    const orig = window.fetch.bind(window);
    const ours = u => { try { const x = new URL(u instanceof Request ? u.url : String(u), location.href); return x.origin === location.origin && x.pathname === '/nexus.php'; } catch (e) { return false; } };
    const keyed = (input, init) => {
        if (!ours(input)) return orig(input, init);
        const o = Object.assign({}, init || {});
        const h = new Headers(o.headers || (input instanceof Request ? input.headers : undefined));
        h.set('X-Nexus-Key', key);
        o.headers = h;
        return orig(input, o);
    };
    keyed.nexusKeyed = true;
    window.fetch = keyed;
}());

/* 9.4: kleine Helfer, die früher als on…=-Attribute im HTML standen (die CSP lässt keine Inline-Handler zu) */
document.addEventListener('input', e => {
    const r = e.target && e.target.closest ? e.target.closest('input[data-rangeout]') : null;
    if (!r || !r.nextElementSibling) return;
    r.nextElementSibling.textContent = r.dataset.rangeout === 'x2' ? Number(r.value).toFixed(2) + '×' : r.value + ' %';
});
document.addEventListener('click', e => {
    const i = e.target && e.target.closest ? e.target.closest('input[data-selectall]') : null;
    if (i) i.select();
});
