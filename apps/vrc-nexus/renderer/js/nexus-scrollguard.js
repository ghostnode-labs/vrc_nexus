/* VRC Nexus 8.6 / 9.0 – Scroll-Schutz: Listen und Seiten werden im Hintergrund neu gezeichnet (Freunde, Feed, 18+-Bereich, Masonry …).
 * Dabei wird der Inhalt kurz kürzer und der Browser setzt die Scroll-Position nach oben – die Seite „hüpft“.
 * Springt eine Seite oder Liste OHNE eigene Eingabe (Mausrad, Tasten, Ziehen, Klick) plötzlich weit nach oben,
 * wird die vorige Position wiederhergestellt – auch dann, wenn der Inhalt erst einen Moment später wieder lang genug ist
 * (9.0: die alte Stelle wird bis zu 2 s lang gemerkt und nicht mehr vom Sprung überschrieben).
 * Absichtliches Scrollen (auch per Klick, z. B. Reiterwechsel) bleibt unberührt.
 * 9.0: außerdem die Höhe der festen Kopfzeile als CSS-Variable --hd-h (für die festen Menüs darunter). */
(function () {
    const last = new WeakMap();
    let userAt = 0, pend = null;
    const user = () => { userAt = Date.now(); pend = null; };
    ['wheel', 'touchstart', 'touchmove', 'keydown', 'pointerdown', 'mousedown'].forEach(ev => window.addEventListener(ev, user, { capture: true, passive: true }));
    const root = () => document.scrollingElement || document.documentElement;
    const elOf = t => (t === document || t === window ? root() : t);
    const intendedNow = el => Date.now() - userAt < 900 || (el && el.dataset && el.dataset.scrollFree !== undefined);
    const fits = (el, y) => el.scrollHeight - el.clientHeight >= y;
    function retry() {
        if (!pend) return;
        if (Date.now() > pend.until || intendedNow(pend.el)) { pend = null; return; }
        if (fits(pend.el, pend.y)) { const p = pend; pend = null; p.el.scrollTop = p.y; last.set(p.el, p.y); }
    }
    document.addEventListener('scroll', e => {
        const el = elOf(e.target);
        if (!el || el.nodeType !== 1) return;
        const y = el.scrollTop, prev = last.get(el);
        if (!intendedNow(el) && prev !== undefined && prev - y > 120) {
            // ungewollter Sprung nach oben (Inhalt neu gezeichnet) → zurück an die alte Stelle, sonst gleich nachfassen
            if (fits(el, prev)) { el.scrollTop = prev; return; }
            if (!pend || pend.el !== el) pend = { el, y: prev, until: Date.now() + 2000 };
            return;   // alte Stelle NICHT überschreiben
        }
        if (pend && pend.el === el) return;
        last.set(el, y);
    }, true);
    // nach dem Neuzeichnen ist der Inhalt oft erst einen Moment später wieder lang genug – nachfassen bei DOM- und Größenänderungen
    new MutationObserver(() => {
        if (pend) { retry(); return; }
        if (intendedNow()) return;
        const el = root(), prev = last.get(el);
        if (prev !== undefined && prev - el.scrollTop > 120) { if (fits(el, prev)) el.scrollTop = prev; else pend = { el, y: prev, until: Date.now() + 2000 }; }
    }).observe(document.documentElement, { childList: true, subtree: true });
    const ro = window.ResizeObserver ? new ResizeObserver(() => { retry(); hdH(); }) : null;
    function hdH() {
        const h = document.querySelector('.vx-head');
        if (h) document.documentElement.style.setProperty('--hd-h', Math.round(h.getBoundingClientRect().height) + 'px');
    }
    function start() { if (ro) { ro.observe(document.body); const h = document.querySelector('.vx-head'); if (h) ro.observe(h); } hdH(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    window.NexusScrollGuard = { free: el => { if (el) el.dataset.scrollFree = ''; } };
})();
