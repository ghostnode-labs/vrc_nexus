'use strict';
/*
 * 9.1 – Layout-Durchsicht aller Seiten (nur Mocks, kein echtes Konto), am besten mit großen Testdaten:
 *   1) MOCK_BIG=1 node tests/ui/mock-vrchat.js 8792 &
 *   2) NEXUS_FAKE_ADULT=owner NEXUS_STEAMNEWS_BASE=http://127.0.0.1:8792 NEXUS_REDDIT_BASE=http://127.0.0.1:8792 NEXUS_PULSE_BASE=http://127.0.0.1:8792 \
 *      NEXUS_API_BASE=http://127.0.0.1:8792/api/1 NEXUS_DATA=/tmp/n.sqlite NEXUS_USERDATA=/tmp/ud node tests/server.js 8110 &
 *   3) node tests/ui/layout-sweep.js        (Playwright + Chromium)
 * Umgebung: NEXUS_URL, MOCK_URL (Bilder), WIDTHS=1920,1440,1100,800,420, THEMES=neon,warm, SHARD=i/n, ONLY=<Regex>, SHOTS=<Ordner> (Screenshots je Seite).
 * Prüft je Seite, Breite und Theme (normal und im Layout-Modus): keine Überlappung und mind. 8 px Abstand zwischen Geschwister-Kacheln
 * eines Rasters, kein Inhalt über den Kachelrand, kein abgeschnittener Text (scrollHeight > clientHeight ohne Scroll-Absicht),
 * kein waagerechter Seiten-Scroll, keine JS-Fehler. Bilder (Nexus Pulse) kommen verzögert, damit späte Höhen auffallen.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const { listPages } = require('./pages');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:8792';
const WIDTHS = (process.env.WIDTHS || '1920,1440,1100,800,420').split(',').map(Number);
const THEMES = (process.env.THEMES || 'neon,warm').split(',');
const [SH_I, SH_N] = (process.env.SHARD || '0/1').split('/').map(Number);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const GAP = 8;

const CHECK = (opt) => {
    const GAP = typeof opt === 'object' ? opt.gap : opt, READ = typeof opt === 'object' && opt.read;
    const out = [];
    const pane = document.querySelector('.vx-tab:not([hidden])'); if (!pane) return ['keine Seite'];
    const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const name = el => (el.dataset && (el.dataset.nxk || el.dataset.tool)) || el.id || (typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') || el.tagName;
    const de = document.documentElement;
    // abgefangene Programmfehler, die als Meldung im Fenster landen (zählen wie JS-Fehler)
    document.querySelectorAll('#globalErr, .vx-error, .vx-err, .vx-toast.bad').forEach(e => { const m = vis(e) && (e.textContent || '').match(/Cannot (read|set) propert|is not a function|is not defined|is not iterable/); if (m) out.push('Fehlermeldung im Fenster: ' + e.textContent.trim().slice(0, 80)); });   // nur echte Fehler-Anzeigen (nicht z. B. Changelog-Text)
    if (de.scrollWidth > innerWidth + 1) out.push('Seite scrollt waagerecht ' + de.scrollWidth + '>' + innerWidth);
    // 9.9.4: Karten überall auf der Seite (auch Enkel in display:contents-Behältern, die das Mauerwerk nicht sieht) dürfen sich nie überdecken
    { const cards = [...pane.querySelectorAll('.nc-card')].filter(k => vis(k) && !k.parentElement.closest('.nc-card')).map(k => [k, k.getBoundingClientRect()]).filter(x => x[1].width && x[1].height);
      for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) { const a = cards[i][1], b = cards[j][1];
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push('Überlappung Karten ' + name(cards[i][0]) + ' / ' + name(cards[j][0])); } }
    // Raster: Mauerwerk (nxm-on) und Listen mit Spaltenwahl (nxm-list)
    pane.querySelectorAll('.nxm-on, .nxm-list').forEach(c => {
        if (!vis(c)) return;
        const kids = [...c.children].filter(k => vis(k) && !/^(fixed|absolute)$/.test(getComputedStyle(k).position) && !k.classList.contains('nxm-ph'));
        const rs = kids.map(k => k.getBoundingClientRect());
        for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
            const a = rs[i], b = rs[j];
            const hx = Math.min(a.right, b.right) - Math.max(a.left, b.left), vy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (hx > 1 && vy > 1) out.push('Überlappung ' + name(kids[i]) + ' / ' + name(kids[j]));
            else if (hx > 1 && vy > -(GAP - 0.5)) out.push('Abstand<' + GAP + ' (senkrecht ' + Math.round(-vy) + ') ' + name(kids[i]) + ' / ' + name(kids[j]));
            else if (vy > 1 && hx > -(GAP - 0.5)) out.push('Abstand<' + GAP + ' (waagerecht ' + Math.round(-hx) + ') ' + name(kids[i]) + ' / ' + name(kids[j]));
        }
        kids.forEach((k, i) => {
            const r = rs[i]; if (k.classList.contains('nxm-xs')) return;
            const ds = k.querySelectorAll('*');
            for (let n = 0; n < ds.length; n++) {
                const d = ds[n];
                const cl = d.closest('details:not([open])'); if (cl && cl !== d && d.tagName !== 'SUMMARY' && !d.closest('summary')) continue;
                const dr = d.getBoundingClientRect(); if (!dr.width || !dr.height) continue;
                if (!(dr.right > r.right + 1.5 || dr.bottom > r.bottom + 1.5 || dr.left < r.left - 1.5)) continue;
                const pos = getComputedStyle(d).position; if (pos === 'fixed' || pos === 'absolute') continue;
                let a = d.parentElement, clipped = false;
                while (a && a !== k) { const o = getComputedStyle(a); if (o.overflowX !== 'visible' || o.overflowY !== 'visible' || o.position === 'absolute' || o.position === 'fixed') { clipped = true; break; } a = a.parentElement; }
                if (!clipped) { out.push('Inhalt über Rand in ' + name(k) + ': ' + d.tagName.toLowerCase() + '.' + (typeof d.className === 'string' ? d.className.trim().split(/\s+/)[0] : '')); break; }
            }
        });
    });
    // abgeschnittener Text: Element mit eigenem Text, overflow-y hidden/clip und mehr Inhalt als Platz (ohne Scroll-Absicht)
    const all = pane.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
        const e = all[i];
        if (e.clientHeight < 8 || /^(IMG|SVG|CANVAS|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT|svg|path)$/.test(e.tagName)) continue;
        const cs = getComputedStyle(e);
        if (!(cs.overflowY === 'hidden' || cs.overflowY === 'clip')) continue;
        if (e.scrollHeight <= e.clientHeight + 2) continue;
        if (!vis(e) || e.closest('details:not([open]) > :not(summary)') || e.closest('[aria-hidden="true"]')) continue;
        if (!(e.innerText || '').trim()) continue;
        // nur Text zählt: ragt nur eine absolut positionierte Verzierung (z. B. Avatar-Rahmen) hinaus, ist kein Text abgeschnitten
        const er = e.getBoundingClientRect(), lim = er.top + e.clientTop + e.clientHeight + 2;
        let textOut = false;
        const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(), c = 0; n && !textOut && c < 400; n = tw.nextNode(), c++) {
            if (!n.textContent.trim()) continue;
            let a = n.parentElement, abs = false;
            while (a && a !== e) { const p0 = getComputedStyle(a).position; if (p0 === 'absolute' || p0 === 'fixed') { abs = true; break; } a = a.parentElement; }
            if (abs) continue;
            const rg = document.createRange(); rg.selectNodeContents(n);
            const rr = rg.getBoundingClientRect(); if (rr.height && rr.bottom > lim) textOut = true;
        }
        if (!textOut) continue;
        if (cs.webkitLineClamp && cs.webkitLineClamp !== 'none') { window.__nxClamp = (window.__nxClamp || 0) + 1; continue; }   // gewollte Vorschau mit „…“ (z. B. News-Text) – wird nur gezählt
        out.push('Text abgeschnitten: ' + name(e) + ' (' + e.scrollHeight + '>' + e.clientHeight + ') „' + (e.innerText || '').trim().slice(0, 30).replace(/\s+/g, ' ') + '“');
    }
    // Lesbarkeit: Schrift ≥ 12 px und Kontrast ≥ 4,5:1 (Text auf dem tatsächlich darunter liegenden, einfarbigen Hintergrund)
    const rgb = c => { const m = (c || '').match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
    const lum = c => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const bgOf = el => { const st = []; for (let a = el; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.backgroundImage && s.backgroundImage !== 'none') return null; if (s.filter !== 'none' || parseFloat(s.opacity) < 1) return null; const c = rgb(s.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 0.99) break; } }
        let base = [0, 0, 0]; const root = rgb(getComputedStyle(document.body).backgroundColor); if (root && root[3] > 0.99) base = root.slice(0, 3);
        for (let i = st.length - 1; i >= 0; i--) { const c = st[i]; if (c[3] >= 0.99) { base = c.slice(0, 3); continue; } base = base.map((b, k) => b * (1 - c[3]) + c[k] * c[3]); }
        return base; };
    if (!READ) return [...new Set(out)];
    const seenTx = new Set(); let nTx = 0;
    const tw2 = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    for (let n = tw2.nextNode(); n && nTx < 4000; n = tw2.nextNode()) {
        const t = n.textContent.trim(); if (t.length < 2 || !/[\p{L}\p{N}]/u.test(t)) continue;
        const el = n.parentElement; if (!el || seenTx.has(el)) continue; seenTx.add(el); nTx++;
        if (!vis(el) || el.closest('details:not([open]) > :not(summary), [aria-hidden="true"], option, .nxm-editbar, svg')) continue;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el); const fs = parseFloat(cs.fontSize);
        if (fs < 11.95) out.push('Schrift<12px (' + fs.toFixed(1) + ') ' + name(el) + ' „' + t.slice(0, 24) + '“');
        if (el.closest('button:disabled, input:disabled, [disabled], .disabled')) continue;
        const fg = rgb(cs.color); if (!fg || fg[3] < 0.99 && parseFloat(cs.opacity) < 1) continue;
        const bg = bgOf(el); if (!bg) continue;
        const f = fg[3] < 1 ? bg.map((b, k) => b * (1 - fg[3]) + fg[k] * fg[3]) : fg;
        const L1 = lum(f), L2 = lum(bg), cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        if (cr < 4.45) out.push('Kontrast ' + cr.toFixed(2) + ' ' + name(el) + ' „' + t.slice(0, 24) + '“');
    }
    return [...new Set(out)];
};
/** Layout-Modus: Leiste zwischen den Seitenleisten und am Seitenende nichts verdeckt */
const BAR = () => {
    const out = [], bar = document.querySelector('.nxm-editbar'); if (!bar) return out;
    const br = bar.getBoundingClientRect(), vis = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const nav = document.getElementById('tabs'), side = document.querySelector('.vx-fside');
    if (vis(nav)) { const r = nav.getBoundingClientRect(); if (r.left < 40 && r.height > innerHeight * 0.5 && br.left < r.right - 1 && br.top < r.bottom) out.push('Leiste über linker Seitenleiste'); }
    if (vis(side)) { const r = side.getBoundingClientRect(); if (r.right > innerWidth - 40 && br.right > r.left + 1 && br.top < r.bottom) out.push('Leiste über rechter Seitenleiste'); }
    scrollTo(0, document.documentElement.scrollHeight);
    const pane = document.querySelector('.vx-tab:not([hidden])'); let low = 0;
    if (pane) pane.querySelectorAll('.nxm-on > *, .nx-panel, .nc-card').forEach(k => { if (vis(k)) low = Math.max(low, k.getBoundingClientRect().bottom); });
    if (low > br.top + 1) out.push('Leiste verdeckt letzte Zeile (' + Math.round(low - br.top) + ' px)');
    scrollTo(0, 0);
    return out;
};

/** Layout-Modus: gemischte Kachel-Größen (zwei Muster) und jede Spaltenzahl der Listen durchprobieren, danach zurücksetzen */
async function mixed(p) {
    const out = [], L = ['s', 'm', 'l', 'xl'];
    for (let r = 0; r < 2; r++) {
        const n = await p.evaluate(([r, L]) => { const ks = [...document.querySelectorAll('.vx-tab:not([hidden]) .nxm-sz')]; ks.forEach((sw, i) => { const b = sw.querySelector('[data-nxsz="' + L[(i * (r + 1) + r) % 4] + '"]'); if (b) b.click(); }); return ks.length; }, [r, L]);
        if (!n) break;
        await p.waitForTimeout(450);
        (await p.evaluate(CHECK, GAP)).forEach(x => out.push('gemischt ' + (r + 1) + ': ' + x));
    }
    const lists = await p.evaluate(() => document.querySelectorAll('.vx-tab:not([hidden]) .nxm-cols').length);
    for (let c = 1; c <= 4 && lists; c++) {
        await p.evaluate(c => document.querySelectorAll('.vx-tab:not([hidden]) .nxm-cols [data-nxcol="' + c + '"]').forEach(b => b.click()), c);
        await p.waitForTimeout(400);
        (await p.evaluate(CHECK, GAP)).forEach(x => out.push(c + ' Spalten: ' + x));
    }
    await p.evaluate(() => { const b = document.querySelector('[data-nxl="reset"]'); if (b) b.click(); });
    await p.waitForTimeout(350);
    return out;
}

if (require.main === module) (async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ locale: process.env.LOCALE || 'de-DE', viewport: { width: 1440, height: 1000 } });
    // Pulse-Bilder: https://img.mock.test/<n>.svg → Mock, mit Verzögerung (späte Bild-Höhen)
    await ctx.route('https://img.mock.test/**', async r => {
        const u = new URL(r.request().url());
        await new Promise(z => setTimeout(z, 200 + Math.random() * 900));
        try { const res = await fetch(MOCK + '/img' + u.pathname); r.fulfill({ status: 200, contentType: 'image/svg+xml', body: await res.text() }); } catch (e) { r.abort(); }
    });
    if (process.env.LS) await ctx.addInitScript(kv => { for (const [k, v] of Object.entries(JSON.parse(kv))) localStorage.setItem(k, v); }, process.env.LS);   // z. B. LS='{"vrcx-avGal":"true"}'
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.NexusUI.api('pulse_enable', { on: '1' }).catch(() => {}));
    if (process.env.SEED) await p.evaluate(process.env.SEED);   // Testdaten über die App-Schnittstelle (nur Mocks)
    let pages = await listPages(p, ONLY);
    if (ONLY) pages = pages.filter(x => ONLY.test(x.id));
    pages = pages.filter((x, i) => i % SH_N === SH_I);
    let checks = 0, bad = 0; const kinds = {};
    for (const pg of pages) {
        await p.setViewportSize({ width: 1440, height: 1000 });
        await pg.open(p);
        await p.waitForFunction(() => !document.querySelector('.vx-tab:not([hidden]) .vx-loading'), null, { timeout: 5000 }).catch(() => {});
        await p.waitForTimeout(600);
        for (const th of THEMES) {
            await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; h.dataset.scheme = ['snow', 'sakura', 'warm'].includes(t) ? 'light' : 'dark'; }, th);
            for (const w of WIDTHS) {
                await p.setViewportSize({ width: w, height: 1000 }); await p.waitForTimeout(450);
                for (const edit of [false, true]) {
                    if (edit && w !== 1440 && w !== 420) continue;
                    if (edit) { await p.evaluate(() => window.nxLayout && window.nxLayout.toggle(true)); await p.waitForTimeout(400); }
                    const r = await p.evaluate(CHECK, { gap: GAP, read: !edit && w === WIDTHS[1] }); checks++;   // Schrift/Kontrast hängen nicht von der Breite ab: einmal je Theme
                    if (edit) { r.push(...await p.evaluate(BAR)); await p.waitForTimeout(150); }
                    if (edit && th === THEMES[0] && (w === 1440 || w === 420)) r.push(...await mixed(p));
                    if (edit) await p.evaluate(() => window.nxLayout && window.nxLayout.toggle(false));
                    if (r.length) {
                        bad++; console.log('✖', pg.id, th, w + 'px', edit ? 'Layout-Modus' : '', r.slice(0, 4).join(' | '));
                        r.forEach(x => { const k = (x.match(/Überlappung|Abstand<8|Inhalt über Rand|Text abgeschnitten|Seite scrollt|Leiste|Schrift<12px|Kontrast|Fehlermeldung/) || ['?'])[0]; kinds[k] = (kinds[k] || 0) + 1; });
                        if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, (pg.id + '-' + th + '-' + w + (edit ? '-edit' : '')).replace(/[^\w.-]+/g, '_') + '.png'), fullPage: false });
                    }
                }
            }
        }
        await p.evaluate(() => { document.documentElement.dataset.theme = 'neon'; document.documentElement.dataset.scheme = 'dark'; });
    }
    const clamp = await p.evaluate(() => window.__nxClamp || 0);
    console.log('\nSeiten:', pages.length, 'Prüfungen:', checks, 'mit Befund:', bad, 'Arten:', JSON.stringify(kinds), 'JS-Fehler:', errs.length, '(gewollt gekürzte Vorschau-Texte mit „…“: ' + clamp + ')');
    if (errs.length) console.log('JS-Fehler:\n  ' + [...new Set(errs)].join('\n  '));
    await b.close();
    if (!process.env.NO_ASSERT) { assert.strictEqual(errs.length, 0, 'JS-Fehler'); assert.strictEqual(bad, 0, 'Layout-Befunde'); }
})().catch(e => { console.error(e); process.exit(1); });
module.exports = { CHECK };   // 9.5: auch für eigene Oberflächen-Tests mit Attrappen (tests/ui/rooms.js)
