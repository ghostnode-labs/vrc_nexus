'use strict';
/*
 * 9.1 – Oberflächen-Test Layout-Modus (nur Mocks): Ziehen & Ablegen, Tastatur-Verschieben mit Ansage, Größe → sofortiges Neu-Packen,
 * Spaltenwahl bei Listen (mit Begrenzung bei schmalem Fenster), Merken über Neuzeichnen hinweg und „Zurücksetzen“.
 * Server wie in layout-sweep.js (am besten MOCK_BIG=1). Aufruf: node tests/ui/layout-dnd.js
 */
const { chromium } = require('playwright');
const assert = require('assert');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';

const overlaps = () => {
    const o = [];
    document.querySelectorAll('.vx-tab:not([hidden]) .nxm-on').forEach(c => {
        const ks = [...c.children].filter(k => k.getClientRects().length && !/fixed|absolute/.test(getComputedStyle(k).position));
        const rs = ks.map(k => k.getBoundingClientRect());
        for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
            const a = rs[i], b = rs[j], hx = Math.min(a.right, b.right) - Math.max(a.left, b.left), vy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if ((hx > 1 && vy > -7.5) || (vy > 1 && hx > -7.5)) o.push((ks[i].dataset.nxk || ks[i].className) + '/' + (ks[j].dataset.nxk || ks[j].className));
        }
    });
    return o;
};
const order = sel => [...document.querySelector(sel).children].filter(k => k.classList.contains('nxm-card')).map(k => k.dataset.nxk);

(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 1920, height: 1100 }, locale: 'de-DE' });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(1500);
    const openSettings = async () => { await p.evaluate(() => window.NexusUI.tab('settings')); await p.waitForTimeout(1200); };
    await openSettings();
    const GRID = '.vx-tab:not([hidden]) .nxm-on';
    await p.evaluate(() => window.nxLayout.toggle(true)); await p.waitForTimeout(400);
    const before = await p.evaluate(order, GRID);
    assert.ok(before.length >= 4, 'genug Bereichskarten: ' + before.length);
    assert.ok(await p.evaluate(g => [...document.querySelector(g).children].every(k => !k.classList.contains('nxm-card') || k.querySelector(':scope > .nxm-sz .nxm-drag')), GRID), 'Griff an jeder Bereichskarte');

    // 1) Ziehen mit der Maus: erste Karte auf die dritte
    const h = await p.$(GRID + ' > [data-nxk="' + before[0] + '"] > .nxm-sz .nxm-drag');
    const tg = await p.$(GRID + ' > [data-nxk="' + before[2] + '"]');
    await h.scrollIntoViewIfNeeded();
    const hb = await h.boundingBox();
    await p.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await p.mouse.down();
    await p.mouse.move(hb.x + 30, hb.y + 30, { steps: 4 });
    assert.ok(await p.$(GRID + ' > .nxm-ph'), 'Platzhalter beim Ziehen');
    const tb = await tg.boundingBox();
    await p.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 }); await p.waitForTimeout(150);
    assert.deepStrictEqual(await p.evaluate(overlaps), [], 'keine Überlappung während des Ziehens');
    const phAt = await p.evaluate(g => [...document.querySelector(g).children].filter(k => k.classList.contains('nxm-ph') || (k.classList.contains('nxm-card') && !k.classList.contains('nxm-dragging'))).findIndex(k => k.classList.contains('nxm-ph')), GRID);
    assert.ok(phAt > 0, 'Platzhalter ist mitgewandert');
    await p.mouse.up(); await p.waitForTimeout(400);
    const afterDrag = await p.evaluate(order, GRID);
    assert.notDeepStrictEqual(afterDrag, before, 'Reihenfolge geändert');
    assert.strictEqual(afterDrag.indexOf(before[0]), phAt, 'Karte liegt dort, wo der Platzhalter war: ' + afterDrag.join(','));
    assert.ok(!(await p.$(GRID + ' > .nxm-ph')), 'Platzhalter weg');
    assert.deepStrictEqual(await p.evaluate(overlaps), [], 'keine Überlappung nach dem Ablegen');

    // 2) Tastatur: Griff fokussieren → Pfeil nach rechts = eins weiter hinten, Ansage für Screenreader
    await p.focus(GRID + ' > [data-nxk="' + before[1] + '"] > .nxm-sz .nxm-drag');
    const idx0 = (await p.evaluate(order, GRID)).indexOf(before[1]);
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250);
    const kb = await p.evaluate(order, GRID);
    assert.strictEqual(kb.indexOf(before[1]), idx0 + 1, 'Pfeiltaste verschiebt');
    assert.ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('nxm-drag')), 'Fokus bleibt am Griff');
    await p.waitForTimeout(100);
    assert.ok(/Position/.test(await p.evaluate(() => (document.querySelector('.nxm-live') || {}).textContent || '')), 'Ansage (aria-live)');
    await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(250);
    assert.strictEqual((await p.evaluate(order, GRID)).indexOf(before[1]), idx0, 'Pfeiltaste zurück');

    // 3) Größe ändern → sofort neu gepackt, keine Überlappung, keine leere Spalte neben einer L-Karte, wenn eine S-Karte folgt
    const keys = await p.evaluate(order, GRID);
    await p.click(GRID + ' > [data-nxk="' + keys[0] + '"] > .nxm-sz [data-nxsz="l"]');
    await p.click(GRID + ' > [data-nxk="' + keys[keys.length - 1] + '"] > .nxm-sz [data-nxsz="s"]');
    await p.waitForTimeout(80);
    assert.deepStrictEqual(await p.evaluate(overlaps), [], 'keine Überlappung direkt nach Größenwechsel');
    const filled = await p.evaluate(([g, a, s]) => { const L = document.querySelector(g + ' > [data-nxk="' + a + '"]').getBoundingClientRect(), S = document.querySelector(g + ' > [data-nxk="' + s + '"]').getBoundingClientRect(); return S.left > L.right && S.top < L.bottom; }, [GRID, keys[0], keys[keys.length - 1]]);
    if (!filled) console.log(await p.evaluate(g => { const c = document.querySelector(g); return c.className + ' ' + [...c.children].map(k => (k.dataset.nxk || k.tagName) + ':' + k.style.gridColumn + '|' + k.style.gridRow).join(' ; '); }, GRID));
    assert.ok(filled, 'freie Spalte neben der L-Karte wird mit der S-Karte gefüllt');

    // 4) gemerkt: Seite neu zeichnen → Reihenfolge + Größe bleiben
    const kept = await p.evaluate(order, GRID);
    await p.evaluate(() => window.NexusUI.tab('locations')); await p.waitForTimeout(600);
    await openSettings();
    assert.deepStrictEqual(await p.evaluate(order, GRID), kept, 'Reihenfolge gemerkt');
    assert.strictEqual(await p.evaluate(([g, k]) => document.querySelector(g + ' > [data-nxk="' + k + '"]').dataset.usz, [GRID, keys[0]]), 'l', 'Größe gemerkt');

    // 5) Zurücksetzen → ursprüngliche Reihenfolge und Größen
    await p.click('[data-nxl="reset"]'); await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(order, GRID), before, 'Zurücksetzen stellt die Reihenfolge wieder her');

    // 6) Listen: Freunde-Orte – Spaltenwahl statt Schalter je Eintrag, Begrenzung bei schmalem Fenster
    await p.evaluate(() => window.NexusUI.tab('locations')); await p.waitForTimeout(1200);
    assert.strictEqual(await p.evaluate(() => document.querySelectorAll('#locBox .loc-inst > .nxm-sz').length), 0, 'kein Größen-Schalter je Instanz');
    assert.ok(await p.$('#locBox > .nxm-cols'), 'Spaltenwahl an der Liste');
    assert.ok(await p.evaluate(() => document.getElementById('locBox').classList.contains('nxm-c1')), 'Standard: 1 Spalte');
    await p.click('#locBox > .nxm-cols [data-nxcol="3"]'); await p.waitForTimeout(250);
    assert.ok(await p.evaluate(() => document.getElementById('locBox').classList.contains('nxm-c3')), '3 Spalten');
    assert.ok(await p.evaluate(() => { const b = document.querySelector('#locBox .loc-big'), c = document.getElementById('locBox'); return !b || Math.abs(b.getBoundingClientRect().width - c.getBoundingClientRect().width) < 2; }), 'Private Welt über die ganze Breite');
    assert.deepStrictEqual(await p.evaluate(overlaps), [], 'keine Überlappung bei 3 Spalten');
    await p.setViewportSize({ width: 800, height: 1000 }); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => { const c = document.getElementById('locBox'); return c.classList.contains('nxm-c2') || c.classList.contains('nxm-c1'); }), 'schmal: höchstens 2 Spalten');
    await p.setViewportSize({ width: 1920, height: 1100 }); await p.waitForTimeout(500);
    await p.evaluate(() => window.NexusUI.load && window.NexusUI.load(true, true)); await p.waitForTimeout(1500);
    assert.ok(await p.evaluate(() => document.getElementById('locBox').classList.contains('nxm-c3')), 'Spaltenzahl gemerkt');
    await p.click('[data-nxl="reset"]'); await p.waitForTimeout(300);
    await p.evaluate(() => window.nxLayout.toggle(false));
    await b.close();
    assert.deepStrictEqual(errs, [], 'JS-Fehler');
    console.log('✔ Layout-Modus: Ziehen, Tastatur, Größe, Spalten, Merken, Zurücksetzen');
})().catch(e => { console.error(e); process.exit(1); });
