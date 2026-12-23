/* VRC Nexus – Seitenkopf: jede Seite zeigt ihr eigenes Bild mit Namen. Quelle ist der Eintrag in der Seitenleiste (ein Ort für die Zuordnung). */
(function () {
    'use strict';
    const OHNE_EINTRAG = { account: ['img/pages/konto.svg', 'Konto'] };   // Seiten ohne eigenen Eintrag in der Leiste
    const menu = () => document.getElementById('tabs');
    function eintrag(pane) {
        const m = menu();
        const b = m && (m.querySelector('.vx-tabbtn.active[data-tab="' + pane + '"]') || m.querySelector('.vx-tabbtn[data-tab="' + pane + '"]:not([data-msub])') || m.querySelector('.vx-tabbtn[data-tab="' + pane + '"]'));
        const img = b && b.querySelector('.vx-pg img');
        if (img) return [img.getAttribute('src'), (b.querySelector('em') || b).textContent.trim()];
        return OHNE_EINTRAG[pane] || null;
    }
    const schlicht = s => (window.GN_Z ? window.GN_Z.klar(s) : s).replace(/\s+/g, ' ').trim().toLowerCase();
    function setze() {
        document.querySelectorAll('section.vx-tab[data-pane]:not([hidden])').forEach(sec => {
            const e = eintrag(sec.dataset.pane);
            if (!e) return;
            let kopf = sec.querySelector(':scope > .vx-seitenkopf');
            if (!kopf) {
                kopf = document.createElement('div');
                kopf.className = 'vx-seitenkopf';
                const img = document.createElement('img'); img.className = 'vx-h-img'; img.alt = '';
                kopf.append(img, document.createElement('h2'));
                sec.prepend(kopf);
            }
            const img = kopf.querySelector('img'), h = kopf.querySelector('h2');
            if (img.getAttribute('src') !== e[0]) img.setAttribute('src', e[0]);
            if (h.textContent !== e[1]) h.textContent = e[1];
            // Beginnt die Seite selbst mit derselben Überschrift, zeigt nur der Seitenkopf sie
            const h2 = [...sec.querySelectorAll('h2')].find(x => !kopf.contains(x));
            if (h2) h2.classList.toggle('vx-dop', schlicht(h2.textContent) === schlicht(e[1]));
        });
    }
    let offen = false;
    const bald = () => { if (offen) return; offen = true; requestAnimationFrame(() => { offen = false; setze(); }); };
    function start() {
        const m = menu();
        if (!m) return;
        new MutationObserver(bald).observe(m, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
        document.querySelectorAll('section.vx-tab').forEach(s => new MutationObserver(bald).observe(s, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] }));
        bald();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
