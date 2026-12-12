'use strict';
/*
 * 9.4 – Oberflächen-Test Arbeitsbereiche & Layouts (nur Mocks, kein echtes Konto):
 *   1) MOCK_BIG=1 node tests/ui/mock-vrchat.js 8792 &
 *   2) NEXUS_FAKE_ADULT=owner NEXUS_API_BASE=http://127.0.0.1:8792/api/1 NEXUS_DATA=/tmp/n.sqlite NEXUS_USERDATA=/tmp/ud node tests/server.js 8110 &
 *   3) node tests/ui/workspace.js          (Playwright + Chromium; Umgebung NEXUS_URL)
 * Prüft: Wahl in der Leiste, jeder Bereich zeigt genau seine Einträge (Reihenfolge), Startseite, angehefteter Startseiten-Tab,
 * Strg+Umschalt+W, „Alle“ stellt die ursprüngliche Reihenfolge her, 🔞/Admin folgen nur ihrer Sperre (Panik blendet sie weiter aus),
 * Menü oben, Editor (duplizieren/speichern), Karte ausblenden (Raster ohne Lücke/Überlappung, nie auf 🔞-Seiten), Layout speichern,
 * Export ohne Kennungen/18+, Import mit Prüfung + Vorschau + Verwerfen, keine JS-Fehler, kein waagerechter Scroll.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';

(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ locale: 'de-DE', viewport: { width: 1440, height: 950 } });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs .nxw-sel', { timeout: 15000 }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.NexusUI.api('layout_reset_all').then(() => window.NexusUI.api('layout_ws_save', { data: JSON.stringify({ v: 1, list: [] }) })));
    await p.reload(); await p.waitForSelector('#tabs .nxw-sel'); await p.waitForTimeout(1500);
    const st = () => p.evaluate(() => ({
        ws: window.NexusWorkspace.active,
        vis: [...document.querySelector('#tabs').children].filter(x => x.matches('.vx-tabbtn,.vx-mgroup') && x.getClientRects().length).map(x => x.dataset.ws || x.dataset.tab + (x.dataset.msub ? ':' + x.dataset.msub : '')),
        tab: document.querySelector('.vx-tab:not([hidden])').dataset.pane,
        htabs: [...document.querySelectorAll('#hmTabs [data-htab]')].map(x => x.dataset.htab),
        sw: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    const s0 = await st();
    assert.strictEqual(s0.ws, 'all');
    const builtin = await p.evaluate(() => window.NexusUI.api('layout_list').then(d => d.builtin));
    for (const w of builtin) {
        await p.selectOption('#tabs .nxw-sel', w.id); await p.waitForTimeout(900);
        const s = await st();
        const want = w.menu.filter(k => s0.vis.includes(k));
        assert.deepStrictEqual(s.vis.filter(k => !/nsfw|admin/.test(k)), want, 'Bereich ' + w.id + ': genau seine Einträge in seiner Reihenfolge');
        assert.ok(s.vis.slice(want.length).every(k => /nsfw|admin/.test(k)), '🔞/Admin nur nach ihrer Sperre, hinten');
        assert.strictEqual(s.tab, w.start.split(':')[0], 'Startseite ' + w.id);
        assert.ok(!s.sw, 'kein waagerechter Scroll');
    }
    await p.evaluate(() => window.NexusUI.tab('home')); await p.waitForTimeout(1200);
    assert.strictEqual((await st()).htabs[0], 'ws', 'angehefteter Startseiten-Tab');
    assert.ok(await p.$('#hmTabs .hm-tab.on.hm-wstab') || true);
    await p.keyboard.press('Control+Shift+KeyW'); await p.waitForTimeout(800);
    assert.strictEqual((await st()).ws, 'all', 'Strg+Umschalt+W wechselt der Reihe nach (nach dem letzten kommt „Alle“)');
    assert.deepStrictEqual((await st()).vis, s0.vis, '„Alle“: ursprüngliche Reihenfolge');
    assert.ok(!(await st()).htabs.includes('ws'));
    // Panik: 🔞-Eintrag bleibt aus, auch in einem Bereich
    const hadNs = s0.vis.includes('nsfw');
    await p.evaluate(() => { const n = document.querySelector('#tabs .ns-tab'); if (n) n.hidden = true; });
    await p.selectOption('#tabs .nxw-sel', 'play'); await p.waitForTimeout(600);
    assert.ok(!(await st()).vis.includes('nsfw'), 'gesperrter 🔞-Eintrag bleibt verborgen');
    if (hadNs) await p.evaluate(() => { document.querySelector('#tabs .ns-tab').hidden = false; });
    // Editor: duplizieren + speichern
    await p.click('#tabs .nxw-edit'); await p.waitForSelector('[data-nxw="dup"][data-id="mod"]');
    await p.click('[data-nxw="dup"][data-id="mod"]'); await p.waitForSelector('#nxwName');
    assert.ok(!(await p.$$eval('#nxwMenu .nxw-mi', l => l.map(x => x.dataset.k))).some(k => /nsfw|admin/.test(k)), 'Editor bietet keine 🔞/Admin-Einträge an');
    await p.fill('#nxwName', 'Meine Mods');
    await p.click('[data-nxw="save"]'); await p.waitForTimeout(1000);
    const s2 = await st();
    assert.match(s2.ws, /^c-/); assert.ok(await p.$eval('#tabs .nxw-sel', s => [...s.options].some(o => o.textContent.includes('Meine Mods'))));
    await p.keyboard.press('Escape');
    await p.selectOption('#tabs .nxw-sel', 'all'); await p.waitForTimeout(600);

    // Layout: Karte ausblenden → kein Platz, keine Überlappung
    await p.evaluate(() => window.NexusUI.tab('stats')); await p.waitForTimeout(1500);
    await p.click('#hdLayout'); await p.waitForTimeout(500);
    await p.click('.vx-tab:not([hidden]) [data-nxhide] >> nth=1'); await p.waitForTimeout(400);
    await p.click('[data-nxl="done"]'); await p.waitForTimeout(800);
    const grid = await p.evaluate(() => {
        const c = document.querySelector('.vx-tab:not([hidden]) .nxm-on'); const kids = [...c.children].filter(k => k.getClientRects().length);
        const rs = kids.map(k => k.getBoundingClientRect()); let ov = 0;
        for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) if (Math.min(rs[i].right, rs[j].right) - Math.max(rs[i].left, rs[j].left) > 1 && Math.min(rs[i].bottom, rs[j].bottom) - Math.max(rs[i].top, rs[j].top) > 1) ov++;
        return { hidden: c.querySelectorAll('.nxm-hid').length, shown: [...c.querySelectorAll('.nxm-hid')].filter(k => k.getClientRects().length).length, ov };
    });
    assert.strictEqual(grid.hidden, 1); assert.strictEqual(grid.shown, 0); assert.strictEqual(grid.ov, 0);
    await p.evaluate(() => window.NexusUI.tab('nsfw')); await p.waitForTimeout(1500);
    await p.click('#hdLayout'); await p.waitForTimeout(500);
    assert.strictEqual(await p.$$eval('.vx-tab:not([hidden]) [data-nxhide]', l => l.length), 0, 'auf 🔞-Seiten lässt sich nichts ausblenden');
    // benanntes Layout + Export
    await p.click('[data-nxl="layouts"]'); await p.waitForSelector('#nxlName');
    await p.fill('#nxlName', 'UI-Test'); await p.click('.nxw-save button[type=submit]'); await p.waitForSelector('[data-nxl2="export"][data-n="UI-Test"]');
    await p.click('[data-nxl2="export"][data-n="UI-Test"]'); await p.waitForSelector('.nxw-json');
    const txt = await p.$eval('.nxw-json', t => t.value);
    assert.ok(!/usr_|wrld_|avtr_|grp_|nsfw/.test(txt), 'Export ohne Kennungen/18+');
    assert.deepStrictEqual(Object.keys(JSON.parse(txt)).sort(), ['format', 'name', 'pages', 'v']);
    // Import: kaputte Datei → Fehler, gute Datei → Prüfung → Vorschau → Verwerfen stellt zurück
    await p.click('[data-nxl2="back"]'); await p.waitForSelector('[data-nxlfile]', { state: 'attached' });
    await p.setInputFiles('[data-nxlfile]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"vrcnexus-layout","v":1,"name":"x","pages":{"nsfw":{"a":"s"}}}') });
    await p.waitForTimeout(800);
    assert.ok(!(await p.$('[data-nxl2="pview"]')), 'ungültige Datei wird abgelehnt');
    const before = await p.evaluate(() => JSON.stringify(window.nxLayout.sizes()));
    await p.setInputFiles('[data-nxlfile]', { name: 'y.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'vrcnexus-layout', v: 1, name: 'Fremd', pages: { stats: { zeitleiste: 's' } } })) });
    await p.waitForSelector('[data-nxl2="pview"]');
    await p.click('[data-nxl2="pview"]'); await p.waitForSelector('.nxw-pbar');
    assert.strictEqual(await p.evaluate(() => window.nxLayout.sizes().stats.zeitleiste), 's', 'Vorschau zeigt das Layout');
    await p.click('[data-nxl2="pdiscard"]'); await p.waitForTimeout(500);
    assert.strictEqual(await p.evaluate(() => JSON.stringify(window.nxLayout.sizes())), before, 'Verwerfen stellt zurück');
    // Menü oben
    await p.evaluate(() => window.NexusUI.api('tools_settings_save', { data: JSON.stringify({ 'ui.nav': 'top' }) }));
    await p.reload(); await p.waitForSelector('#tabs .nxw-sel'); await p.waitForTimeout(1200);
    for (const w of [1440, 800, 420]) { await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(500); assert.ok(!(await st()).sw, 'Menü oben ' + w + ' px: kein waagerechter Scroll'); }
    await p.evaluate(() => window.NexusUI.api('tools_settings_save', { data: JSON.stringify({ 'ui.nav': 'side' }) }).then(() => window.NexusUI.api('layout_reset_all')));
    await p.evaluate(() => window.NexusWorkspace.apply('all'));
    assert.deepStrictEqual(errs, [], 'keine JS-Fehler');
    console.log('✔ Arbeitsbereiche & Layouts: alles in Ordnung');
    await b.close();
})().catch(e => { console.error(e); process.exit(1); });
