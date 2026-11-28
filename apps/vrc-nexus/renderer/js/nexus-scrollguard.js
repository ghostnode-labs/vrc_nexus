/* VRC Nexus 8.6 – Scroll-Schutz: Listen und Seiten werden im Hintergrund neu gezeichnet (Freunde, Feed, Masonry …).
 * Dabei wird der Inhalt kurz kürzer und der Browser setzt die Scroll-Position nach oben – die Seite „hüpft“.
 * Springt eine Seite oder Liste OHNE eigene Eingabe (Mausrad, Tasten, Ziehen, Klick) plötzlich weit nach oben,
 * wird die vorige Position wiederhergestellt. Absichtliches Scrollen (auch per Klick, z. B. Reiterwechsel) bleibt unberührt. */
(function () {
    const last = new WeakMap();
    let userAt = 0;
    const user = () => { userAt = Date.now(); };
    ['wheel', 'touchstart', 'touchmove', 'keydown', 'pointerdown', 'mousedown'].forEach(ev => window.addEventListener(ev, user, { capture: true, passive: true }));
    const root = () => document.scrollingElement || document.documentElement;
    const elOf = t => (t === document || t === window ? root() : t);
    document.addEventListener('scroll', e => {
        const el = elOf(e.target);
        if (!el || el.nodeType !== 1) return;
        const y = el.scrollTop, prev = last.get(el);
        const intended = Date.now() - userAt < 900 || el.dataset.scrollFree !== undefined;
        if (!intended && prev !== undefined && prev - y > 120 && el.scrollHeight - el.clientHeight >= prev) {
            // ungewollter Sprung nach oben (Inhalt neu gezeichnet) → zurück an die alte Stelle
            el.scrollTop = prev;
            return;
        }
        last.set(el, y);
    }, true);
    // nach dem Neuzeichnen ist der Inhalt oft erst einen Moment später wieder lang genug – kurz nachfassen
    new MutationObserver(() => {
        if (Date.now() - userAt < 900) return;
        const el = root(), prev = last.get(el);
        if (prev !== undefined && prev - el.scrollTop > 120 && el.scrollHeight - el.clientHeight >= prev) el.scrollTop = prev;
    }).observe(document.documentElement, { childList: true, subtree: true });
    window.NexusScrollGuard = { free: el => { if (el) el.dataset.scrollFree = ''; } };
})();
