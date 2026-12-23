/* VRC Nexus 9.4 – 🎨 Design-System (Entwickler-Seite, erreichbar über Einstellungen → Über → „Design-System“).
 * Lebende Übersicht der gemeinsamen Bausteine von App und GhostNode-Webseite (dort design.php): gleiche Klassen (css/components.css),
 * gleiche Tokens (css/tokens.css aus renderer/design/tokens.json). Farben und Kontrast werden live aus dem aktuellen Thema gelesen. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc;
    const T = s => (window.t ? window.t(s) : s);
    const COLORS = ['bg', 'surface', 'surface-2', 'line-solid', 'text', 'text-strong', 'muted', 'accent', 'accent-2', 'success', 'danger', 'info', 'primary', 'on-primary', 'focus'];
    const PAIRS = [['text', 'bg'], ['text', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'], ['accent', 'bg'], ['accent', 'surface'], ['accent-2', 'bg'], ['success', 'bg'], ['danger', 'bg'], ['danger', 'surface'], ['on-primary', 'primary']];
    const TEXT = ['xs', 'sm', 'md', 'lg', 'xl', '2xl'];
    const v = n => getComputedStyle(document.documentElement).getPropertyValue('--gn-' + n).trim();
    const hex = c => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c); if (!m) return null; let h = m[1]; if (h.length === 3) h = h.replace(/./g, x => x + x); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
    const lum = c => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = hex(a), y = hex(b); if (!x || !y) return 0; const p = lum(x), q = lum(y); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };

    function render() {
        const box = document.getElementById('designBox');
        if (!box) return;
        const theme = document.documentElement.dataset.theme || 'neon';
        const tokTheme = theme === 'snow' ? 'light' : theme === 'warm' ? 'warm' : (theme === 'neon' || !theme) ? 'ghostnode' : '';
        const rows = PAIRS.map(([f, b]) => { const r = ratio(v(f), v(b)); return '<tr><td>' + esc(f) + '</td><td>' + esc(b) + '</td><td class="' + (r >= 4.5 ? 'ok' : 'bad') + '">' + (r ? r.toFixed(2).replace('.', ',') + ':1 ' + (r >= 4.5 ? '✓' : '✗') : '–') + '</td></tr>'; }).join('');
        box.innerHTML = '<div class="nx-masonry dsx">'
            + '<section class="gn-card sz-xl" data-card="design-intro"><h2 class="gn-card-h">\uE06A ' + esc(T('Design-System')) + '</h2>'
            + '<p class="muted">' + esc(T('App und GhostNode-Webseite teilen dieselben Design-Tokens (Farben je Thema, Schrift, Abstände, Ecken, Fokus, Bewegung) und dieselben Bausteine. Alles hier nutzt die echten Klassen – ein Thema-Wechsel in den Einstellungen ändert diese Seite mit.')) + '</p>'
            + '<div class="dsx-row"><span class="gn-badge gn-badge-accent">' + esc(T('Thema')) + ': ' + esc(theme) + '</span><span class="gn-badge">' + esc(tokTheme ? 'Tokens: ' + tokTheme : T('eigenes App-Thema (nutzt Standard-Tokens)')) + '</span><span class="gn-badge">4er-Raster · S / M / L / XL</span></div></section>'
            + '<section class="gn-card sz-m" data-card="design-knoepfe"><h3 class="gn-card-h">' + esc(T('Knöpfe')) + '</h3>'
            + '<p class="muted">' + esc(T('Eine Hauptaktion je Ansicht (gefüllt). Sonst gerahmt; zerstörerische Aktionen rot und nie hervorgehoben.')) + '</p>'
            + '<div class="dsx-row"><button type="button" class="gn-btn gn-btn-primary" data-dsx-toast="ok">' + esc(T('Speichern')) + '</button><button type="button" class="gn-btn">' + esc(T('Normal')) + '</button><button type="button" class="gn-btn gn-btn-secondary">' + esc(T('Zweitrangig')) + '</button><button type="button" class="gn-btn gn-btn-danger" data-dsx-toast="bad">' + esc(T('Löschen')) + '</button><button type="button" class="gn-btn" disabled>' + esc(T('Gesperrt')) + '</button></div>'
            + '<p class="muted"><code>.gn-btn</code> · <code>.gn-btn-primary</code> · <code>.gn-btn-secondary</code> · <code>.gn-btn-danger</code></p></section>'
            + '<section class="gn-card sz-m" data-card="design-chips"><h3 class="gn-card-h">' + esc(T('Chips, Abzeichen, Schalter')) + '</h3>'
            + '<div class="dsx-row" role="group" aria-label="' + esc(T('Filter')) + '"><button type="button" class="gn-chip" aria-pressed="true">' + esc(T('Alle')) + '</button><button type="button" class="gn-chip" aria-pressed="false">' + esc(T('Freunde')) + '</button><button type="button" class="gn-chip" aria-pressed="false">' + esc(T('Welten')) + '</button></div>'
            + '<div class="dsx-row"><span class="gn-badge">neutral</span><span class="gn-badge gn-badge-accent">neu</span><span class="gn-badge gn-badge-success">online</span><span class="gn-badge gn-badge-danger">' + esc(T('Fehler')) + '</span></div>'
            + '<div class="dsx-row"><label class="gn-toggle"><input type="checkbox" role="switch" checked> ' + esc(T('Benachrichtigungen')) + '</label><label class="gn-toggle"><input type="checkbox" role="switch"> ' + esc(T('Töne')) + '</label></div></section>'
            + '<section class="gn-card sz-m" data-card="design-eingabe"><h3 class="gn-card-h">' + esc(T('Eingabe & Reiter')) + '</h3>'
            + '<div class="gn-field"><label for="dsxName">' + esc(T('Anzeigename')) + '</label><input class="gn-input" id="dsxName" type="text" placeholder="z. B. Geistling"></div>'
            + '<div class="gn-tabs dsx-tabs" role="tablist" aria-label="' + esc(T('Beispiel-Reiter')) + '"><button type="button" class="gn-tab" role="tab" aria-selected="true">' + esc(T('Übersicht')) + '</button><button type="button" class="gn-tab" role="tab" aria-selected="false" tabindex="-1">' + esc(T('Medien')) + '</button><button type="button" class="gn-tab" role="tab" aria-selected="false" tabindex="-1">System</button></div></section>'
            + '<section class="gn-card sz-m" data-card="design-leer"><h3 class="gn-card-h">' + esc(T('Leerer Zustand & Hinweis')) + '</h3>'
            + '<div class="gn-empty"><span class="gn-empty-i" aria-hidden="true">\uE043</span><b>' + esc(T('Noch nichts hier')) + '</b><span>' + esc(T('Sobald du etwas speicherst, erscheint es an dieser Stelle.')) + '</span><button type="button" class="gn-btn gn-btn-sm" data-dsx-toast="info">' + esc(T('Hinweis zeigen')) + '</button></div></section>'
            + '<section class="gn-card sz-m" data-card="design-farben"><h3 class="gn-card-h">' + esc(T('Farben (aktuelles Thema)')) + '</h3><div class="dsx-sw">'
            + COLORS.map(c => '<div><i style="background:var(--gn-' + c + ')"></i><span>' + esc(c) + '<br><code>' + esc(v(c)) + '</code></span></div>').join('') + '</div></section>'
            + '<section class="gn-card sz-m" data-card="design-kontrast"><h3 class="gn-card-h">' + esc(T('Kontrast (mindestens 4,5:1)')) + '</h3><table class="dsx-tbl"><thead><tr><th>' + esc(T('Schrift')) + '</th><th>' + esc(T('auf')) + '</th><th>' + esc(T('Verhältnis')) + '</th></tr></thead><tbody>' + rows + '</tbody></table></section>'
            + '<section class="gn-card sz-m" data-card="design-schrift"><h3 class="gn-card-h">' + esc(T('Schrift, Abstände, Ecken, Bewegung')) + '</h3>'
            + TEXT.map(k => '<p class="dsx-ts" style="font-size:var(--gn-text-' + k + ')">' + k + ' · ' + esc(v('text-' + k)) + '</p>').join('')
            + '<p class="muted">' + esc(T('Ecken')) + ': ' + ['s', 'm', 'l'].map(k => k + ' ' + esc(v('radius-' + k))).join(' · ') + ' · ' + esc(T('Klickfläche')) + ' ' + esc(v('hit')) + ' · ' + esc(T('Bewegung')) + ' ' + esc(v('dur-fast')) + ' / ' + esc(v('dur-base')) + '</p></section>'
            + '<section class="gn-card sz-xl" data-card="design-layout"><h3 class="gn-card-h">' + esc(T('Widget-Layout teilen (App ⇄ Webseite)')) + '</h3>'
            + '<p class="muted">' + esc(T('Start → \uE002 Anpassen → „⇄ Layout exportieren / importieren“. Die Datei enthält nur Widget-Kennung, Größe und „ausgeblendet“ – nie Inhalte. Auf der Webseite: Dashboard → \uE03B Anpassen → Importieren.')) + '</p>'
            + '<div class="nx-masonry dsx-demo"><div class="gn-card sz-s">S</div><div class="gn-card sz-l">L</div><div class="gn-card sz-m">M</div><div class="gn-card sz-m">M</div><div class="gn-card sz-xl">XL</div></div></section>'
            + '</div><div class="gn-toast-host" id="dsxToasts" role="status" aria-live="polite"></div>';
    }
    function toast(kind) {
        const host = document.getElementById('dsxToasts'); if (!host) return;
        const t = document.createElement('div');
        t.className = 'gn-toast' + (kind === 'bad' ? ' bad' : kind === 'ok' ? ' ok' : '');
        t.textContent = kind === 'bad' ? T('Gelöscht (nur Vorschau).') : kind === 'ok' ? T('Gespeichert.') : T('Das ist ein Hinweis (Toast).');
        host.appendChild(t); setTimeout(() => t.remove(), 3200);
    }
    function selTab(tb) { tb.parentNode.querySelectorAll('.gn-tab').forEach(x => { const on = x === tb; x.setAttribute('aria-selected', on ? 'true' : 'false'); x.tabIndex = on ? 0 : -1; }); tb.focus(); }
    document.addEventListener('click', e => {
        const box = e.target.closest && e.target.closest('#designBox'); if (!box) return;
        const b = e.target.closest('[data-dsx-toast]'); if (b) return toast(b.dataset.dsxToast);
        const c = e.target.closest('.gn-chip[aria-pressed]'); if (c) { c.parentNode.querySelectorAll('.gn-chip[aria-pressed]').forEach(x => x.setAttribute('aria-pressed', x === c ? 'true' : 'false')); return; }
        const tb = e.target.closest('.dsx-tabs .gn-tab'); if (tb) selTab(tb);
    });
    document.addEventListener('keydown', e => {
        const tb = e.target.closest && e.target.closest('#designBox .dsx-tabs .gn-tab');
        if (!tb || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
        const all = [...tb.parentNode.querySelectorAll('.gn-tab')], i = all.indexOf(tb);
        selTab(all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]); e.preventDefault();
    });
    // Thema gewechselt → Farben/Kontrast neu lesen
    new MutationObserver(() => { const p = document.querySelector('[data-pane=design]'); if (p && !p.hidden) render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.NexusDesign = { open: render };
})();
