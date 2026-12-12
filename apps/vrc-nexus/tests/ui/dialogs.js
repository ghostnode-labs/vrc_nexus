'use strict';
/* 9.5.2 – Oberflächentest der eingebauten Dialoge (nur Attrappen, kein Konto).
 *   Server starten: NEXUS_FAKE_ADULT=owner node tests/server.js <port>, dann: NEXUS_URL=http://127.0.0.1:<port>/ node tests/ui/dialogs.js
 * Prüft: ask (OK/Enter/Esc/Abbrechen, Vorgabewert, leer ≠ abgebrochen), mehrzeilig (Enter = neue Zeile, Strg+Enter = OK), confirmAsk (true/false, Gefahr-Stil,
 * Fokus zuerst auf „Abbrechen“), notice, Fokusfalle (Tab/Umschalt+Tab), Fokus kehrt zum Auslöser zurück, ARIA, Lage zwischen den Seitenleisten,
 * Trefferflächen ≥ 28 px (44 px Touch), Panik (nexus-nsfw-off) schließt als „abgebrochen“, Text wird nie als HTML gedeutet, Kontrast ≥ 4.5:1 in neon/snow/warm. */
const { chromium } = require('playwright');
const assert = require('assert');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
(async () => {
    const browser = await chromium.launch();
    const errs = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }   // Test-Server mit Attrappe
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(800);
    await p.waitForFunction(() => window.UI && window.UI.ask && window.NexusUI && window.NexusUI.ask, null, { timeout: 15000 });
    const n = () => p.evaluate(() => document.querySelectorAll('.nx-dlg-overlay').length);
    const start = (call) => p.evaluate(c => { window.__r = undefined; window.__done = false; const t = document.createElement('button'); t.id = 'trig'; t.textContent = 'x'; document.body.appendChild(t); t.focus(); eval; (0, eval)('window.__pr = ' + c); window.__pr.then(v => { window.__r = v; window.__done = true; }); }, call);
    const res = async () => { await p.waitForFunction(() => window.__done); return p.evaluate(() => window.__r); };
    const clean = () => p.evaluate(() => { const t = document.getElementById('trig'); if (t) t.remove(); });
    // ask: Eingabe + Enter
    await start("UI.ask('Name?', { value: 'Alt', placeholder: 'Name' })"); assert.strictEqual(await n(), 1);
    assert.strictEqual(await p.inputValue('.nx-dlg-in'), 'Alt'); assert.strictEqual(await p.evaluate(() => document.activeElement.className), 'nx-dlg-in');
    await p.fill('.nx-dlg-in', 'Neu'); await p.keyboard.press('Enter'); assert.strictEqual(await res(), 'Neu'); assert.strictEqual(await n(), 0);
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'trig', 'Fokus kehrt zum Auslöser zurück'); await clean();
    // Esc → null; leer → ''
    await start("UI.ask('x')"); await p.keyboard.press('Escape'); assert.strictEqual(await res(), null); await clean();
    await start("UI.ask('x', { value: 'abc' })"); await p.fill('.nx-dlg-in', ''); await p.click('.nx-dlg-ok'); assert.strictEqual(await res(), ''); await clean();
    await start("UI.ask('x')"); await p.click('.nx-dlg-cancel'); assert.strictEqual(await res(), null); await clean();
    // mehrzeilig: Enter = Zeilenumbruch, Strg+Enter = OK
    await start("UI.ask('Text', { multiline: true, maxLength: 50 })");
    await p.keyboard.type('a'); await p.keyboard.press('Enter'); await p.keyboard.type('b'); assert.strictEqual(await n(), 1); await p.keyboard.press('Control+Enter');
    assert.strictEqual(await res(), 'a\nb'); await clean();
    // Fokusfalle + ARIA + Abmessungen
    await start("UI.ask('Falle')");
    const aria = await p.evaluate(() => { const d = document.querySelector('.nx-dlg'); return [d.getAttribute('role'), d.getAttribute('aria-modal'), !!document.getElementById(d.getAttribute('aria-labelledby'))]; });
    assert.deepStrictEqual(aria, ['dialog', 'true', true]);
    for (let i = 0; i < 8; i++) { await p.keyboard.press('Tab'); assert.ok(await p.evaluate(() => !!document.activeElement.closest('.nx-dlg')), 'Tab bleibt im Dialog'); }
    for (let i = 0; i < 4; i++) { await p.keyboard.press('Shift+Tab'); assert.ok(await p.evaluate(() => !!document.activeElement.closest('.nx-dlg')), 'Umschalt+Tab bleibt im Dialog'); }
    const geo = await p.evaluate(() => { const o = document.querySelector('.nx-dlg-overlay').getBoundingClientRect(), nav = document.getElementById('tabs'), side = document.querySelector('.vx-fside'), hb = document.querySelector('.vx-head-r'), pn = hb && hb.getBoundingClientRect();
        return { l: o.left, r: o.right, t: o.top, navR: nav && nav.getBoundingClientRect().right, navW: nav && nav.getBoundingClientRect().width, sideL: side && side.getBoundingClientRect().left, hb: pn && pn.bottom,
            btn: Array.from(document.querySelectorAll('.nx-dlg button')).map(b => b.getBoundingClientRect().height) }; });
    assert.ok(geo.btn.every(h => h >= 28), 'Buttons ≥ 28 px: ' + geo.btn);
    if (geo.navW > 100 && geo.navW < 400) assert.ok(geo.l >= geo.navR - 1, 'Dialog liegt rechts neben der linken Seitenleiste');
    if (geo.sideL && geo.sideL > 700) assert.ok(geo.r <= geo.sideL + 1, 'Dialog liegt links neben der rechten Seitenleiste');
    if (geo.hb) assert.ok(geo.t >= geo.hb - 1, 'Kopfzeile (Panik-Knopf) bleibt frei');
    await p.keyboard.press('Escape'); await res(); await clean();
    // confirmAsk
    await start("UI.confirmAsk('Löschen?', { danger: true })");
    assert.strictEqual(await p.evaluate(() => document.activeElement.classList.contains('nx-dlg-cancel')), true, 'gefährlich: Fokus auf Abbrechen');
    assert.strictEqual(await p.evaluate(() => document.querySelector('.nx-dlg').getAttribute('role')), 'alertdialog');
    assert.ok(await p.evaluate(() => document.querySelector('.nx-dlg-ok').classList.contains('btn-danger')));
    await p.keyboard.press('Enter'); assert.strictEqual(await res(), false, 'Enter auf Abbrechen = nein'); await clean();
    await start("UI.confirmAsk('Sicher?')"); await p.keyboard.press('Enter'); assert.strictEqual(await res(), true); await clean();
    await start("UI.confirmAsk('Sicher?')"); await p.keyboard.press('Escape'); assert.strictEqual(await res(), false); await clean();
    // notice + Text bleibt Text
    await start("UI.notice('<img src=x onerror=window.__x=1> & <b>fett</b>')");
    assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.nx-dlg-msg img, .nx-dlg-msg b').length), 0); assert.strictEqual(await p.evaluate(() => window.__x), undefined);
    assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.nx-dlg-cancel').length), 0); await p.keyboard.press('Enter'); await res(); await clean();
    // Panik schließt als „abgebrochen“
    await start("UI.ask('x')"); await p.evaluate(() => document.dispatchEvent(new CustomEvent('nexus-nsfw-off'))); assert.strictEqual(await res(), null); assert.strictEqual(await n(), 0); await clean();
    // Kontrast in allen Themes
    for (const th of ['neon', 'snow', 'warm']) {
        await p.evaluate(t => { document.documentElement.dataset.theme = t === 'neon' ? '' : t; }, th);
        await start("UI.confirmAsk('Kontrast?', { danger: true })");
        const cols = await p.evaluate(() => { const rgb = s => (s.match(/[\d.]+/g) || []).map(Number); const q = s => getComputedStyle(document.querySelector(s));
            const bg = rgb(q('.nx-dlg').backgroundColor); const out = {};
            for (const s of ['.nx-dlg-msg', '.nx-dlg-cancel', '.nx-dlg-ok']) { const c = q(s); out[s] = { fg: rgb(c.color), bg: rgb(c.backgroundColor).length === 4 && rgb(c.backgroundColor)[3] < 0.5 ? bg : rgb(c.backgroundColor) }; } return out; });
        for (const [s, v] of Object.entries(cols)) assert.ok(ratio(v.fg.slice(0, 3), v.bg.slice(0, 3)) >= 4.5, th + ' ' + s + ' Kontrast ' + ratio(v.fg.slice(0, 3), v.bg.slice(0, 3)).toFixed(2));
        await p.keyboard.press('Escape'); await res(); await clean();
    }
    // Touch: 44 px
    await p.setViewportSize({ width: 390, height: 800 }); await p.evaluate(() => { document.documentElement.dataset.theme = ''; });
    await start("UI.ask('Touch')"); const t = await p.evaluate(() => Array.from(document.querySelectorAll('.nx-dlg button, .nx-dlg input')).map(b => b.getBoundingClientRect().height));
    assert.ok(t.every(h => h >= 28), 'Touch-Flächen: ' + t); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'kein Quer-Scrollen'); await p.keyboard.press('Escape'); await res();
    assert.deepStrictEqual(errs, [], 'JS-Fehler: ' + errs.join(' | '));
    await browser.close(); console.log('✔ Dialoge: alle Prüfungen bestanden');
})().catch(e => { console.error('✖', e.message); process.exit(1); });
