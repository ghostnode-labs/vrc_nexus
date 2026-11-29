'use strict';
/*
 * Seiten-Entdeckung für die Oberflächen-Tests (nur Mocks): liefert jede Seite der App – Reiter, Menü-Unterseiten,
 * Unterreiter innerhalb eines Reiters (Spiel & OSC, Einstellungen, Benachrichtigungen …) und jede Werkzeug-Ansicht.
 * Jede Seite: { id, open(page) }. open() wechselt dorthin (Klick auf den jeweiligen Knopf) und wartet kurz.
 */
/** Unterreiter je Reiter: Selektor der Knöpfe → je Treffer eine eigene Seite */
const SUBNAVS = {
    client: '#ncSub [data-sub]',
    notifs: '#nfView [data-view]',
    gallery: '#galKinds [data-gk]',
    search: '#searchKinds [data-kind]',
    worlds: '#worldKinds [data-kind]',
    avatars: '#avatarKinds [data-kind]',
    settings: '#setTabs [data-st]',
    home: '#hmTabs [data-htab]',
    together: '.tg-sub [data-sub]',
    plugins: '[data-pltab]',
    stream: '.rc-bar > .chips:first-child button',
    recap: '.rc-bar > .chips:first-child button',
    year: '#yrYears [data-yr]',
    help: '#hlCats [data-hcat]',
    timeline: '.tl-bar [data-tlr]',
    worldstudio: '.rc-bar > .chips:first-child button',
    nsfw: '#nsfwBox .ns-sub [data-nsub]',
    admin: '#adSub [data-adsub]',
};
/** Werkzeuge, die nur zu einem anderen Reiter springen oder etwas herunterladen (keine eigene Ansicht in „Werkzeuge“) */
const JUMPERS = /^(f:|x:|inventory$|calendar$|shop$|purchases$|news$|reports$)/;

async function listPages(p, only) {
    const tabs = await p.evaluate(() => [...new Set([...document.querySelectorAll('#tabs [data-tab]')].map(x => x.dataset.tab + '|' + (x.dataset.msub || '')))]);
    for (const extra of ['settings|', 'account|', 'admin|', 'nsfw|']) if (!tabs.includes(extra)) tabs.push(extra);
    const pages = [];
    for (const t of tabs) {
        const [name, sub] = t.split('|');
        if (only && ![t, name + '|>x', name + ':x'].some(x => only.test(x))) continue;   // Filter vor der Entdeckung (spart Zeit)
        const open = async (pg) => { await pg.evaluate(([n, s]) => window.NexusUI.tab(n, s), [name, sub]); await pg.waitForTimeout(900); };
        pages.push({ id: t, open });
        await open(p);
        const vis = await p.evaluate(() => { const v = document.querySelector('.vx-tab:not([hidden])'); return v ? v.dataset.pane : ''; });
        if (vis !== name && !(name === 'account' && vis === 'community')) { pages.pop(); continue; }   // Reiter nicht erreichbar (z. B. Admin ohne Besitzerrechte)
        if (name === 'tools') {
            const ids = await p.evaluate(() => [...document.querySelectorAll('#toolsBox [data-tool]')].map(b => b.dataset.tool));
            for (const id of ids.filter(i => !JUMPERS.test(i) && i !== 'back')) {
                pages.push({ id: 'tools:' + id, open: async (pg) => {
                    await pg.evaluate(() => window.NexusUI.tab('tools')); await pg.waitForTimeout(300);
                    await pg.evaluate(() => { const b = document.querySelector('#toolsBox [data-tool="back"]'); if (b) b.click(); });
                    await pg.waitForTimeout(250);
                    await pg.evaluate(i => { const b = document.querySelector('#toolsBox [data-tool="' + i + '"]'); if (b) b.click(); }, id);
                    await pg.waitForTimeout(1300);
                } });
            }
            continue;
        }
        let sel = SUBNAVS[name];
        if (!sel || sub) continue;
        if (!/^#(setTabs|ncSub|nfView|adSub)/.test(sel)) sel = sel.split(',').map(x => '.vx-tab:not([hidden]) ' + x.trim()).join(', ');   // nur die Knöpfe der sichtbaren Seite (Unterreiter von Spiel, Benachrichtigungen, Einstellungen liegen im Menü oben)
        await p.waitForSelector(sel.split(',')[0], { state: 'attached', timeout: 6000 }).catch(() => {});   // Unterreiter werden teils erst nach dem Laden aufgebaut
        await p.waitForTimeout(300);
        const n = await p.evaluate(s => document.querySelectorAll(s).length, sel);
        for (let i = 0; i < n; i++) {
            const label = await p.evaluate(([s, k]) => { const b = document.querySelectorAll(s)[k]; return b ? (b.dataset.sub || b.dataset.view || b.dataset.gk || b.dataset.kind || b.dataset.st || b.dataset.nsub || b.dataset.adsub || b.dataset.htab || b.dataset.pltab || b.textContent.trim().slice(0, 18)) : ''; }, [sel, i]);
            if (!label) continue;
            pages.push({ id: t + '>' + label, open: async (pg) => {
                await open(pg);
                await pg.evaluate(([s, k]) => { const b = document.querySelectorAll(s)[k]; if (b) b.click(); }, [sel, i]);
                await pg.waitForTimeout(1000);
            } });
        }
    }
    return pages;
}
module.exports = { listPages };
