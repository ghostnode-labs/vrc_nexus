'use strict';
/*
 * 9.2 – Knopf-Rollen je Karte (Apple-HIG: ein Hauptknopf je Ansicht/Karte): listet Karten mit mehr als einem gefüllten Hauptknopf
 * (.btn-gold bzw. jeder .btn mit deckendem Hintergrund im Ruhezustand) über alle Seiten. Nur Mocks, kein echtes Konto.
 * Start wie in tests/ui/layout-sweep.js (Mock-Server mit MOCK_BIG=1 + Test-Server), dann:
 *   NEXUS_URL=http://127.0.0.1:8110/ node tests/ui/primary-buttons.js
 * Umgebung: NEXUS_URL, ONLY=<Regex auf Seiten-ID>, THEME=neon (Standard), NO_ASSERT=1 (nur auflisten).
 * Ausgenommen: Gefahren-/Sicherheitsknöpfe (.btn-danger, .ns-stop: Stopp/Panik bleiben immer sichtbar), Umschalter (aria-pressed/.on/.active), Reiter/Chips, deaktivierte oder unsichtbare Knöpfe.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const { listPages } = require('./pages');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const THEME = process.env.THEME || 'neon';

const FIND = () => {
    const res = [];
    document.querySelectorAll('.vx-tab:not([hidden]) details:not([open])').forEach(d => { d.open = true; });   // eingeklappte Bereiche mitprüfen
    const root = document.querySelector('.vx-tab:not([hidden])') || document.body;
    const modals = [...document.querySelectorAll('.vx-modal, dialog[open], [role=dialog]')].filter(m => m.getClientRects().length);
    const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const solid = el => { const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/); if (!m) return false; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return v.length < 4 || v[3] >= 0.9; };
    const CARD = '.nxm-on > *, .nc-card, .hm-w, .vx-card, .card, .panel, fieldset, section, article, details';
    const name = el => (el.dataset && (el.dataset.nxk || el.dataset.card)) || el.id || (typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') || el.tagName;
    for (const scope of [root, ...modals]) {
        const groups = new Map();
        scope.querySelectorAll('button, a.btn, .btn, [role=button]').forEach(b => {
            if (!vis(b) || b.disabled || b.getAttribute('aria-disabled') === 'true') return;
            if (b.matches('.chip, [role=tab], [aria-pressed], [aria-selected], .on, .active, .ns-stop, .btn-danger, .nxm-sz *, .nxm-editbar *, .nxm-cols *, .hm-ed *')) return;
            if (!b.classList.contains('btn-gold') && !(b.classList.contains('btn') && solid(b))) return;
            const card = b.closest(CARD) || scope;
            if (!groups.has(card)) groups.set(card, []);
            groups.get(card).push((b.textContent || b.getAttribute('aria-label') || b.title || '').trim().replace(/\s+/g, ' ').slice(0, 30) || b.className);
        });
        groups.forEach((l, card) => {
            if (l.length < 2) return;   // je Listeneintrag derselbe Knopf: bis 2 Einträge noch ok, ab 3 gefüllten Knöpfen in einer Karte zu viel
            if (l.every(x => x === l[0]) && l.length < 3) return;
            const h = card.querySelector('h1,h2,h3,h4,legend,summary');
            res.push({ card: (h ? h.textContent.trim().slice(0, 40) + ' ' : '') + '[' + name(card) + ']', buttons: l });
        });
    }
    return res;
};

(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ locale: 'de-DE', viewport: { width: 1440, height: 1000 } });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.NexusUI.api('pulse_enable', { on: '1' }).catch(() => {}));
    await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; h.dataset.scheme = ['snow', 'sakura', 'warm'].includes(t) ? 'light' : 'dark'; }, THEME);
    let pages = await listPages(p, ONLY);
    if (ONLY) pages = pages.filter(x => ONLY.test(x.id));
    const seen = new Set(); let bad = 0;
    for (const pg of pages) {
        await pg.open(p);
        await p.waitForFunction(() => !document.querySelector('.vx-tab:not([hidden]) .vx-loading'), null, { timeout: 5000 }).catch(() => {});
        await p.waitForTimeout(500);
        for (const r of await p.evaluate(FIND)) {
            const k = pg.id + '|' + r.card + '|' + r.buttons.join('|'); if (seen.has(k)) continue; seen.add(k); bad++;
            console.log('✖', pg.id, '–', r.card, '→', r.buttons.length + ' Hauptknöpfe:', r.buttons.join(' · '));
        }
    }
    console.log('\nSeiten:', pages.length, 'Karten mit mehr als einem Hauptknopf:', bad, 'JS-Fehler:', errs.length);
    await b.close();
    if (!process.env.NO_ASSERT) { assert.strictEqual(errs.length, 0, 'JS-Fehler'); assert.strictEqual(bad, 0, 'Karten mit mehreren Hauptknöpfen'); }
})().catch(e => { console.error(e); process.exit(1); });
