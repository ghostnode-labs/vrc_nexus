'use strict';
/*
 * Oberflächen-Test „Layout bearbeiten“ (nur Mocks, kein echtes Konto):
 *   1) node tests/ui/mock-vrchat.js 8792 &
 *   2) NEXUS_API_BASE=http://127.0.0.1:8792/api/1 NEXUS_DATA=/tmp/n.sqlite NEXUS_USERDATA=/tmp/ud node tests/server.js 8110 &
 *      (zusätzlich NEXUS_FAKE_ADULT=owner → 18+-Seiten und Admin sind erreichbar; nur der Test-Server, nie die App)
 *   3) node tests/ui/layout-sizes.js          (braucht Playwright + Chromium)
 * Umgebung: NEXUS_URL, WIDTHS=1700,1100,800,420, SHARD=i/n (Seiten aufteilen), ONLY=<Regex auf die Seiten-ID>, LIST=1 (nur auflisten).
 * Geht jede Seite durch (Reiter, Unterreiter, Werkzeug-Ansichten; siehe pages.js): Bearbeiten-Modus an, bei jeder Breite
 * Standard + XL/S/L/M durchschalten und prüfen: keine überlappenden Kacheln, nichts über Kachel-/Seitenrand, kein waagerechter
 * Seiten-Scroll, keine JS-Fehler, an jeder Kachel ein Größen-Schalter.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const { listPages } = require('./pages');
const URL = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const WIDTHS = (process.env.WIDTHS || '1700,1100,800,420').split(',').map(Number);
const [SH_I, SH_N] = (process.env.SHARD || '0/1').split('/').map(Number);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

/** prüft die sichtbare Seite */
const CHECK = () => {
    const out = [], info = {};
    const pane = document.querySelector('.vx-tab:not([hidden])'); if (!pane) return { out: ['keine Seite'], info };
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 1) {
        const culprits = [];
        document.querySelectorAll('body *').forEach(e => { if (culprits.length >= 3) return; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if (r.width && r.right > innerWidth + 1 && cs.position !== 'fixed') { let a = e.parentElement, clip = false; while (a && a !== document.body) { const o = getComputedStyle(a); if (o.overflowX !== 'visible') { clip = true; break; } a = a.parentElement; } if (!clip) culprits.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + (typeof e.className === 'string' ? e.className.trim().split(/\s+/)[0] : '') + ' →' + Math.round(r.right)); } });
        out.push('Seite scrollt waagerecht ' + de.scrollWidth + '>' + innerWidth + ' [' + culprits.join(', ') + ']');
    }
    const name = el => (el.dataset && el.dataset.nxk) || (typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') || el.tagName;
    const vis = el => el.getClientRects().length > 0;
    const M = window.nxMasonry;
    info.sw = pane.querySelectorAll('.nxm-sz').length; info.cards = 0; info.xs = 0; info.hm = pane.querySelectorAll('.hm-w').length; info.hmsz = pane.querySelectorAll('.hm-w .hm-sz').length;
    pane.querySelectorAll('.nxm-on').forEach(c => {
        if (!vis(c)) return;
        const cr = c.getBoundingClientRect();
        const kids = [...c.children].filter(k => vis(k) && !/^(fixed|absolute)$/.test(getComputedStyle(k).position));
        const cols = c.classList.contains('nxm-c4') ? 4 : c.classList.contains('nxm-c2') ? 2 : 1;
        kids.forEach((k, i) => {
            const r = k.getBoundingClientRect(), card = !M.isCard || M.isCard(k);
            if (card) { info.cards++; if (document.body.classList.contains('nxm-editing') && !k.querySelector(':scope > .nxm-sz')) out.push('kein Schalter: ' + name(k)); }
            if (r.left < cr.left - 1 || r.right > cr.right + 1) out.push('Rand ' + name(k));
            for (let j = i + 1; j < kids.length; j++) { const o = kids[j].getBoundingClientRect(); if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) out.push('Überlappung ' + name(k) + ' / ' + name(kids[j])); }
            const want = Math.min(cols, ({ s: 1, m: 2, l: 3, xl: 4 })[k.dataset.usz] || 0);
            if (want) { const colW = cr.width / cols; if (Math.abs(r.width / colW - want) > 0.25) out.push('Breite ' + name(k) + ' ' + (r.width / colW).toFixed(2) + '≠' + want); }
            // Inhalt über den Kachelrand? (scrollt die Kachel selbst – Sicherheitsnetz nxm-xs –, ist nichts abgeschnitten)
            if (k.classList.contains('nxm-xs')) { info.xs++; return; }
            let bad = '';
            const ds = k.querySelectorAll('*');
            for (let n = 0; n < ds.length && !bad; n++) {
                const d = ds[n]; if (d.closest('.nxm-sz')) continue;
                const cl = d.closest('details:not([open])'); if (cl && cl !== d && d.tagName !== 'SUMMARY' && !d.closest('summary')) continue;   // zugeklappter Inhalt wird nicht gezeigt
                const dr = d.getBoundingClientRect(); if (!dr.width || !dr.height) continue;
                const over = dr.right > r.right + 1.5 || dr.left < r.left - 1.5 || dr.bottom > r.bottom + 1.5;
                const side = dr.right > r.right + 1.5 ? 'R+' + Math.round(dr.right - r.right) : dr.left < r.left - 1.5 ? 'L-' + Math.round(r.left - dr.left) : 'U+' + Math.round(dr.bottom - r.bottom);
                if (!over) continue;
                const pos = getComputedStyle(d).position; if (pos === 'fixed' || pos === 'absolute') continue;
                let a = d.parentElement, clipped = false;
                while (a && a !== k) { const o = getComputedStyle(a); if (o.overflowX !== 'visible' || o.overflowY !== 'visible' || o.position === 'absolute' || o.position === 'fixed') { clipped = true; break; } a = a.parentElement; }
                if (!clipped) bad = d.tagName.toLowerCase() + '.' + (typeof d.className === 'string' ? d.className.trim().split(/\s+/)[0] : '') + ' ' + side + 'px';
            }
            if (bad) out.push('Inhalt über Rand in ' + name(k) + ': ' + bad);
        });
    });
    // Startseite: eigenes Mauerwerk (nexus-home.js)
    pane.querySelectorAll('.hm-grid').forEach(g => {
        const ws = [...g.querySelectorAll(':scope > .hm-w')].filter(vis);
        ws.forEach((a, i) => { const r = a.getBoundingClientRect(); for (let j = i + 1; j < ws.length; j++) { const o = ws[j].getBoundingClientRect(); if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) out.push('Überlappung Start ' + a.dataset.w + ' / ' + ws[j].dataset.w); } if (g.classList.contains('editing') && !a.querySelector('.hm-sz')) out.push('kein Schalter Start ' + a.dataset.w); });
    });
    // Karten außerhalb eines Mauerwerks (zur Durchsicht, kein Fehler)
    const SEL = '.nc-card, .nx-panel, .panel, .vx-sec, .nw-card, .set-sec, .loc-inst, .nx-sec, [data-card]';
    info.loose = [...pane.querySelectorAll(SEL)].filter(el => vis(el) && !el.closest('.nxm-on > *') && !(el.parentElement && el.parentElement.closest(SEL))).map(el => name(el)).slice(0, 6);
    return { out: [...new Set(out)], info };
};

(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 1700, height: 1000 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(1500);
    let pages = await listPages(p, ONLY);
    if (ONLY) pages = pages.filter(x => ONLY.test(x.id));
    pages = pages.filter((x, i) => i % SH_N === SH_I);
    if (process.env.LIST) { console.log(pages.map(x => x.id).join('\n')); await b.close(); return; }
    await p.click('#hdLayout');
    assert.ok(await p.evaluate(() => document.body.classList.contains('nxm-editing')), 'Bearbeiten-Modus an');
    let total = 0, withSw = 0, bad = 0, xsPages = 0; const without = [];
    const states = [null, 'xl', 's', 'l', 'm'];
    for (const pg of pages) {
        await p.setViewportSize({ width: 1700, height: 1000 });
        await pg.open(p); total++;
        await p.waitForFunction(() => !document.querySelector('.vx-tab:not([hidden]) .vx-loading'), null, { timeout: 5000 }).catch(() => {});   // Daten fertig geladen
        let sw = 0, hmsz = 0, loose = [], cards = 0, xs = 0;
        for (const w of WIDTHS) {
            await p.setViewportSize({ width: w, height: 1000 }); await p.waitForTimeout(400);
            for (const st of states) {
                if (st) { await p.evaluate(s => document.querySelectorAll('.vx-tab:not([hidden]) .nxm-sz [data-nxsz="' + s + '"]').forEach(x => x.click()), st); await p.waitForTimeout(260); }
                const r = await p.evaluate(CHECK);
                if (w === WIDTHS[0]) { sw = Math.max(sw, r.info.sw); hmsz = Math.max(hmsz, r.info.hmsz); cards = Math.max(cards, r.info.cards); if (!st) loose = r.info.loose; }
                xs = Math.max(xs, r.info.xs);
                if (r.out.length) { bad++; console.log('✖', pg.id, w + 'px', st || 'Standard', r.out.slice(0, 5)); }
            }
            await p.evaluate(() => { const b = document.querySelector('[data-nxl="reset"]'); if (b) b.click(); });
        }
        await p.setViewportSize({ width: 1700, height: 1000 });
        const has = sw > 0 || hmsz > 0;
        if (has) withSw++; else without.push(pg.id + (loose.length ? '  (Karten ohne Mauerwerk: ' + loose.join(', ') + ')' : ''));
        if (xs) xsPages++;
        console.log(has ? '✔' : '·', pg.id, (sw || hmsz) + ' Schalter,', cards + ' Kacheln' + (xs ? ', ' + xs + ' scrollende Kachel(n) in kleiner Größe' : ''));
    }
    console.log('\nSeiten:', total, 'mit Schaltern:', withSw, 'Fehler:', bad, 'JS-Fehler:', errs.length, 'Seiten mit scrollender Kachel:', xsPages);
    if (without.length) console.log('Ohne Schalter:\n  ' + without.join('\n  '));
    await b.close();
    assert.strictEqual(errs.length, 0, 'JS-Fehler: ' + errs.join('; '));
    assert.strictEqual(bad, 0, 'Überlappungen/Überlauf/fehlende Schalter');
    assert.ok(withSw > 0, 'mindestens eine Seite mit Kacheln');
})().catch(e => { console.error(e); process.exit(1); });
