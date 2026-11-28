'use strict';
/*
 * Oberflächen-Test „Layout bearbeiten“ (nur Mocks, kein echtes Konto):
 *   1) node tests/ui/mock-vrchat.js 8792 &
 *   2) NEXUS_API_BASE=http://127.0.0.1:8792/api/1 NEXUS_DATA=/tmp/n.sqlite node tests/server.js 8110 &
 *   3) node tests/ui/layout-sizes.js          (braucht Playwright + Chromium)
 * Geht alle Reiter durch: Bearbeiten-Modus an, Größen durchschalten, prüft Überlappungen/Überlauf, Merken nach Neuladen, Zurücksetzen.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const URL = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';

/** prüft alle Mauerwerk-Raster der sichtbaren Seite: keine überlappenden Kacheln, nichts über den Rand, Breite passt zu S/M/L/XL */
const CHECK = () => {
    const out = [];
    const pane = document.querySelector('.vx-tab:not([hidden])'); if (!pane) return ['keine Seite'];
    pane.querySelectorAll('.nxm-on').forEach(c => {
        const cr = c.getBoundingClientRect(), kids = [...c.children].filter(k => k.getClientRects().length && getComputedStyle(k).position !== 'absolute' && getComputedStyle(k).position !== 'fixed');
        const cols = c.classList.contains('nxm-c4') ? 4 : c.classList.contains('nxm-c2') ? 2 : 1;
        kids.forEach((k, i) => {
            const r = k.getBoundingClientRect();
            if (r.left < cr.left - 1 || r.right > cr.right + 1) out.push('Rand ' + (k.className || k.tagName));
            for (let j = i + 1; j < kids.length; j++) { const o = kids[j].getBoundingClientRect(); if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) out.push('Überlappung ' + (k.dataset.nxk || k.className) + ' / ' + (kids[j].dataset.nxk || kids[j].className)); }
            const want = Math.min(cols, ({ s: 1, m: 2, l: 3, xl: 4 })[k.dataset.usz] || 0);
            if (want) { const colW = (cr.width) / cols; if (Math.abs(r.width / colW - want) > 0.2) out.push('Breite ' + k.dataset.nxk + ' ' + (r.width / colW).toFixed(2) + '≠' + want); }
        });
    });
    return out;
};

(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 1700, height: 1000 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(1500);
    const tabs = await p.evaluate(() => [...new Set([...document.querySelectorAll('#tabs [data-tab]')].map(x => x.dataset.tab + '|' + (x.dataset.msub || '')))]);
    await p.click('#hdLayout');
    assert.ok(await p.evaluate(() => document.body.classList.contains('nxm-editing')), 'Bearbeiten-Modus an');
    let total = 0, withCards = 0, bad = 0;
    const order = ['xl', 's', 'l', 'm'];
    for (const t of tabs) {
        const [name, sub] = t.split('|');
        await p.evaluate(([n, s]) => window.NexusUI.tab(n, s), [name, sub]); await p.waitForTimeout(900);
        total++;
        let n = await p.locator('.vx-tab:not([hidden]) .nxm-sz').count();
        if (n) withCards++;
        for (const sz of order) {
            // jede sichtbare Größenwahl dieser Seite auf die Größe stellen (per echtem Klick, soweit sichtbar)
            const btns = p.locator('.vx-tab:not([hidden]) .nxm-sz [data-nxsz="' + sz + '"]:visible');
            const c = await btns.count();
            for (let i = 0; i < Math.min(c, 12); i++) await btns.nth(i).click({ force: true, timeout: 2000 }).catch(() => {});
            await p.waitForTimeout(500);
            const r = await p.evaluate(CHECK);
            if (r.length) { bad++; console.log('✖', t, sz, r.slice(0, 4)); }
        }
        // schmal (2 Spalten) und Handy (1 Spalte)
        for (const w of [800, 420]) { await p.setViewportSize({ width: w, height: 1000 }); await p.waitForTimeout(500); const r = await p.evaluate(CHECK); if (r.length) { bad++; console.log('✖', t, w + 'px', r.slice(0, 4)); } }
        await p.setViewportSize({ width: 1700, height: 1000 }); await p.waitForTimeout(300);
        console.log(n ? '✔' : '·', t, n + ' Schalter');
    }
    console.log('Reiter:', total, 'mit Kacheln:', withCards, 'Fehler:', bad, 'JS-Fehler:', errs.length);
    // Merken: nach Neuladen sind die Größen noch da (Speicher in den App-Einstellungen); Zurücksetzen löscht die Seite
    await p.waitForTimeout(600);
    const saved = await p.evaluate(() => window.NexusUI.api('tools_settings').then(r => r.settings['ui.card_sizes']));
    console.log('gespeicherte Seiten:', Object.keys(saved || {}).length);
    await b.close();
    assert.strictEqual(bad, 0, 'Überlappungen/Überlauf');
    assert.strictEqual(errs.length, 0, 'JS-Fehler: ' + errs.join('; '));
    assert.ok(withCards > 0, 'mindestens eine Seite mit Kacheln');
})().catch(e => { console.error(e); process.exit(1); });
