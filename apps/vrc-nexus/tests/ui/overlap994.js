'use strict';
/*
 * 9.9.4 – Seitenleisten ohne Überlappung (nur Mocks, kein echtes Konto).
 *   Server starten wie in layout-sweep.js (MOCK_BIG=1 mock-vrchat.js 8792, tests/server.js 8110), dann:
 *   node tests/ui/overlap994.js        (Umgebung: NEXUS_URL, WIDTHS=1920,1600,1280,1024, SHOTS=<Ordner>, ONLY=<Regex auf Reiter>)
 * Prüft je Breite, Leistenzustand (links breit / eingeklappt / schmal gezogen / breit gezogen, rechts offen / eingeklappt) und Seite –
 * ohne und mit geöffnetem Profil-Fenster:
 *   - Inhalt und Profil-Fenster liegen zwischen den Seitenleisten (keine Überlappung der Rechtecke, Seitenleisten bleiben sichtbar),
 *   - Menüeinträge der Leisten laufen nicht über die Leiste und sind nicht abgeschnitten (scrollWidth ≤ clientWidth, Rechteck in der Leiste),
 *   - das breite Untermenü (body.side-sub) steht nur in einer breiten linken Leiste.
 */
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const WIDTHS = (process.env.WIDTHS || '1920,1600,1280,1024').split(',').map(Number);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const SHOTS = process.env.SHOTS || '';
const TABS = ['home', 'client', 'settings', 'notifs', 'friends', 'worlds', 'tools'];
const STATES = [
    { id: 'voll', nav: false, fs: false },
    { id: 'links-mini', nav: true, fs: false },
    { id: 'links-200', navW: 200, fs: false },
    { id: 'links-380', navW: 380, fs: false },
    { id: 'rechts-mini', nav: false, fs: true },
    { id: 'beide-mini', nav: true, fs: true },
];

const CHECK = () => {
    const out = [];
    const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const b = document.body;
    const nav = document.getElementById('tabs'), fs = document.querySelector('.vx-fside');
    const navOn = b.classList.contains('nav-side') && vis(nav) && nav.getBoundingClientRect().left < 40 && nav.getBoundingClientRect().height > innerHeight * 0.5;
    const fsOn = vis(fs) && fs.getBoundingClientRect().right > innerWidth - 40;
    const nr = navOn ? nav.getBoundingClientRect() : null, fr = fsOn ? fs.getBoundingClientRect() : null;
    const L = nr ? nr.right : 0, R = fr ? fr.left : innerWidth;
    if (b.classList.contains('side-sub') && navOn && nr.width <= 120) out.push('Untermenü (side-sub) in schmaler Leiste ' + Math.round(nr.width) + ' px');
    const inBand = (el, what) => {
        const r = el.getBoundingClientRect();
        if (!r.width) return;
        if (r.left < L - 1.5) out.push(what + ' ragt in die linke Leiste (' + Math.round(r.left) + ' < ' + Math.round(L) + ')');
        if (r.right > R + 1.5) out.push(what + ' ragt in die rechte Leiste (' + Math.round(r.right) + ' > ' + Math.round(R) + ')');
    };
    const pane = document.querySelector('.vx-tab:not([hidden])');
    const modal = document.getElementById('userModal');
    if (modal && !modal.hidden) { const bx = modal.querySelector('.pm-box'); if (bx) inBand(bx, 'Profil-Fenster'); inBand(modal, 'Profil-Hintergrund'); }
    else if (pane) inBand(pane, 'Seiteninhalt');
    // Seitenleisten: nichts läuft über die Leiste, nichts abgeschnitten
    const bars = [[nav, nr, 'linke Leiste'], [fs, fr, 'rechte Leiste']];
    for (const [bar, r, name] of bars) {
        if (!r) continue;
        if (b.classList.contains('nav-side') && getComputedStyle(bar).overflowX === 'visible') { /* ok */ }
        let n = 0;
        bar.querySelectorAll('button, a, em, b, label, select, input, .vx-tabbtn, .vx-mtop, .vx-sideback, .vx-sidesub-t, .vx-msec').forEach(e => {
            if (!vis(e) || n > 6) return;
            const er = e.getBoundingClientRect(); if (!er.width || !er.height) return;
            if (e.closest('.vx-navtoggle')) return;
            const lbl = (e.textContent || '').trim().slice(0, 24) || e.className;
            if (er.top > innerHeight || er.bottom < 0) return;   // nur Sichtbares (Leiste scrollt senkrecht)
            if (er.left < r.left - 1.5 || er.right > r.right + 1.5) { out.push(name + ': „' + lbl + '“ außerhalb der Leiste (' + Math.round(er.left) + '–' + Math.round(er.right) + ' / Leiste ' + Math.round(r.left) + '–' + Math.round(r.right) + ')'); n++; return; }
            const cs = getComputedStyle(e);
            if (/^(BUTTON|A|EM|B|LABEL)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && cs.display !== 'inline' && !/ellipsis/.test(cs.textOverflow)) { out.push(name + ': „' + lbl + '“ abgeschnitten (scrollWidth ' + e.scrollWidth + ' > ' + e.clientWidth + ')'); n++; }
        });
        if (bar.scrollWidth > bar.clientWidth + 2 && getComputedStyle(bar).overflowX !== 'visible') out.push(name + ' scrollt waagerecht (' + bar.scrollWidth + ' > ' + bar.clientWidth + ')');
    }
    // linke Leiste und rechte Leiste überlappen sich nie
    if (nr && fr && nr.right > fr.left + 1) out.push('linke und rechte Leiste überlappen');
    return out;
};

(async () => {
    const browser = await chromium.launch();
    const errs = [], bad = [];
    let checks = 0;
    for (const w of WIDTHS) for (const st of STATES) {
        const ctx = await browser.newContext({ viewport: { width: w, height: Math.round(w * 0.5625) > 700 ? Math.round(w * 0.5625) : 760 }, locale: 'de-DE' });
        const p = await ctx.newPage();
        p.on('pageerror', e => errs.push(String(e)));
        await p.goto(URL0);
        if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
        await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 }); await p.waitForTimeout(900);
        // Zustand herstellen wie ein Mensch: Knopf bzw. Breite ziehen (Skript-Umschaltung muss darauf reagieren)
        if (st.nav) await p.click('.vx-navtoggle');
        if (st.navW) await p.evaluate(x => { document.body.style.setProperty('--nav-w', x + 'px'); window.dispatchEvent(new Event('resize')); }, st.navW);
        if (st.fs) { await p.evaluate(() => { const t = document.querySelector('.vx-fstoggle'); if (t) t.click(); }); }
        await p.waitForTimeout(300);
        for (const tab of TABS) {
            if (ONLY && !ONLY.test(tab)) continue;
            await p.evaluate(t => window.NexusUI.tab(t), tab); await p.waitForTimeout(700);
            for (const prof of [false, true]) {
                if (prof) { await p.evaluate(() => window.NexusUI.openUser('usr_00000000-0000-0000-0000-000000000001')); await p.waitForTimeout(700); }
                const res = await p.evaluate(CHECK);
                checks++;
                const id = w + ' ' + st.id + ' ' + tab + (prof ? ' +Profil' : '');
                res.forEach(r => bad.push(id + ': ' + r));
                if (SHOTS && (res.length || process.env.SHOT_ALL)) await p.screenshot({ path: path.join(SHOTS, (w + '-' + st.id + '-' + tab + (prof ? '-profil' : '')) + '.png') });
                if (prof) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); }
            }
        }
        await ctx.close();
    }
    await browser.close();
    console.log(checks + ' Prüfungen, ' + bad.length + ' Funde, ' + errs.length + ' JS-Fehler');
    bad.slice(0, 60).forEach(x => console.log(' - ' + x));
    errs.slice(0, 10).forEach(x => console.log(' JS: ' + x));
    assert.strictEqual(bad.length, 0, 'Überlappungen/Abschneidungen in den Seitenleisten');
    assert.strictEqual(errs.length, 0, 'JS-Fehler');
    console.log('ok');
})().catch(e => { console.error(e.message || e); process.exit(1); });
