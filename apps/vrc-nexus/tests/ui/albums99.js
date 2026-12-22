'use strict';
/* 9.9 – Oberflächentest 📸 Foto-Alben, Erinnerungen, Treffen-Zeitachse, Treffpunkte (nur Attrappen: al_* und mem_* werden im Browser beantwortet,
 * Album-Bilder kommen als kleines PNG, kein Konto, kein Netz). Server wie beim Layout-Durchlauf starten (siehe layout-sweep.js), dann:
 *   NEXUS_URL=http://127.0.0.1:8110/ node tests/ui/albums99.js
 * Prüft je Ansicht (Albenliste, Album, Zeitleiste mit Treffen-Zeitachse + Treffpunkten, Startseite mit „Heute vor einem Jahr“) den Layout-Check
 * aus layout-sweep.js (Themes neon/snow/warm, alle Breiten), Trefferflächen ≥ 28 px und 0 JS-Fehler. */
const { chromium } = require('playwright');
const assert = require('assert');
const { CHECK } = require('./layout-sweep');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const WIDTHS = (process.env.WIDTHS || '1920,1440,1100,800,390').split(',').map(Number);
const THEMES = (process.env.THEMES || 'neon,snow,warm').split(',');
const ME = 'usr_00000000-0000-4000-8000-000000000001', MIRA = 'usr_11111111-2222-4333-8444-555555555555', KAI = 'usr_22222222-2222-4333-8444-555555555555';
const W1 = 'wrld_00000000-0000-4000-8000-000000000001', W2 = 'wrld_00000000-0000-4000-8000-000000000002';
const now = Math.floor(Date.now() / 1000), day0 = Math.floor(new Date(new Date().toDateString()).getTime() / 1000);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DwHwyBNIQBEf8BAN0xG+V8l2MvAAAAAElFTkSuQmCC', 'base64');
const ALBUM = (id, kind, name, o) => Object.assign({ id, name, kind, owner: ME, mine: true, lead: true, members: 3, photos: 4, bytes: 4e6, last: now - 3600, created: now - 86400 * 9, open_from: 0, open_until: 0, upload: true, why: '' }, o || {});
const LIST = { albums: [ALBUM(1, 'friends', 'Sommer-Treffen am See mit einem recht langen Namen'), ALBUM(2, 'club', '📸 Fotoclub', { mine: false, club: { id: 4, slug: 'fc', name: 'Fotoclub' } }),
    ALBUM(3, 'event', '📸 Sommerfest', { mine: false, lead: false, open_until: now + 20 * 86400, event: { id: 9, title: 'Sommerfest', starts: now - 86400, ends: now - 80000 } })], invites: [{ id: 7, name: 'Geburtstag von Kai mit einem längeren Namen', owner: KAI, owner_name: 'Kai' }], quota: { used: 123e6, limit: 500 * 1048576, max_file: 12 * 1048576 } };
const TARGETS = { clubs: [{ id: 4, name: 'Fotoclub' }], events: [{ id: 9, title: 'Sommerfest', club: 'Fotoclub', starts: now + 86400, ends: now + 90000 }] };
const PHOTOS = { album: ALBUM(1, 'friends', 'Sommer-Treffen am See mit einem recht langen Namen'), me: ME, epoch: 'e', asked: [MIRA], more: true, next: 11, new_members: ['Kai'], pending: ['usr_33333333-2222-4333-8444-555555555555'],
    members: [{ vrc_id: ME, name: 'Ich', devices: 1 }, { vrc_id: MIRA, name: 'Mira', devices: 2 }, { vrc_id: KAI, name: 'Kai mit sehr langem Anzeigenamen', devices: 0 }],
    items: [{ id: 11, author: ME, created: now - 100, size: 2e5, mime: 'image/png', at: now * 1000, cap: 'Sonnenuntergang', verified: true }, { id: 12, author: MIRA, created: now - 200, size: 3e5, mime: 'image/png', cap: '', verified: false },
        { id: 13, author: MIRA, created: now - 300, size: 1e5, pending: true }, { id: 14, author: KAI, created: now - 400, size: 1e5, mime: 'image/jpeg', cap: 'Eine sehr lange Bildunterschrift, die umbrechen muss, ohne aus der Kachel zu laufen – auch auf dem Handy', verified: true }] };
const NOTICE = '⚠ Nicht bestätigt – der Text stammt von der meldenden Person und kann gefälscht sein';
const REPORTS = [{ id: 1, photo: 12, reason: 'Beleidigend', created: now - 50, verified: true, unverified: false, notice: '', image: true, gone: true }, { id: 2, photo: 14, image: false, gone: false, reason: NOTICE + ' · Drohung im Bild', created: now - 40, verified: false, unverified: true, notice: NOTICE }];
const seg = (h, m, len, w) => ({ s: day0 + h * 3600 + m * 60, e: day0 + h * 3600 + m * 60 + len * 60, world: w, wid: W1 });
const MEET = { span: 'day', from: day0, to: day0 + 86400, day: new Date(day0 * 1000).toISOString().slice(0, 10), prev: '2000-01-01', next: '', total: 12000,
    persons: [{ key: MIRA, id: MIRA, name: 'Mira', friend: true, total: 7200, segs: [seg(18, 0, 60, 'Lofi Café'), seg(20, 30, 60, 'Club Nacht')] }, { key: KAI, id: KAI, name: 'Kai mit sehr langem Anzeigenamen', friend: true, total: 4800, segs: [seg(9, 0, 80, 'The Great Pug')] }] };
const POINTS = { on: true, hidden: 1, items: [{ wid: W1, name: 'Lofi Café', secs: 10800, friends: ['Mira'], n: 1, last: now - 86400, why: 'Hier warst du in den letzten 90 Tagen 3 Std. mit Mira – zuletzt vor 1 Tagen.' },
    { wid: W2, name: 'Club Nacht', secs: 13800, friends: ['Kai', 'Mira'], n: 2, last: now - 4 * 86400, why: 'Hier warst du in den letzten 90 Tagen 3,8 Std. mit Kai und Mira – zuletzt vor 4 Tagen.' }] };
const TODAY = { on: true, day: MEET.day, priv: false, years: [{ ago: 1, day: '2025-12-12', playtime: 5400, photo_count: 3, photos: [], new_friends: [{ id: KAI, name: 'Kai' }], diary: { title: 'Schöner Abend', mood: '😊', star: true },
    worlds: [{ name: 'Lofi Café', wid: W1, from: now, secs: 3600, friends: [{ id: MIRA, name: 'Mira' }, { id: KAI, name: 'Kai' }] }, { name: 'Club Nacht', wid: W2, from: now, secs: 1800, friends: [] }], friends: [] }] };

(async () => {
    const browser = await chromium.launch();
    const errs = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    await p.route('**/nexus.php?alimg=*', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    let proofs = 0;
    await p.route('**/nexus.php?alrep=*', route => { proofs++; return route.fulfill(proofs === 1 ? { status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Gemeldete Bilder darf nur ansehen, wer ein gültiges Verified 18+ hat und 18+ eingeschaltet hat.' }) } : { status: 200, contentType: 'image/png', body: PNG }); });
    await p.route('**/nexus.php', async route => {
        const q = new URLSearchParams(route.request().postData() || ''), act = q.get('act') || '';
        const j = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (act === 'home_data') { const r = await route.fetch(); const d = await r.json(); d.memories = { today: TODAY, points: POINTS }; return j(d); }
        if (act === 'comm_me') return j({ vrc_id: ME, name: 'Ich', mod: true, nsfw: true, reactions: [], sanction: { banned: 0, mute_until: 0 } });
        if (act === 'al_list') return j(LIST);
        if (act === 'al_targets') return j(TARGETS);
        if (act === 'al_photos') return j(PHOTOS);
        if (act === 'al_reports') return j({ items: REPORTS.map(r => Object.assign({ album: 1 }, r)) });
        if (act === 'mem_meet') return j(MEET);
        if (act === 'mem_points') return j(POINTS);
        if (/^(al_|mem_)/.test(act)) return j({ ok: true });
        return route.continue();
    });
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 20000 });
    assert.strictEqual(await p.$eval('#tabs [data-tab="albums"] em', e => e.textContent), 'Foto-Alben', 'Menüpunkt unter Community');
    const views = [
        ['Albenliste', async () => { await p.evaluate(() => window.NexusUI.tab('albums')); await p.waitForSelector('#alBox [data-alopen]'); await p.evaluate(() => { const d = document.querySelector('#alBox .al-new'); if (d) d.open = true; }); }, '#alBox'],
        ['Album', async () => { await p.evaluate(() => window.NexusUI.tab('albums')); await p.waitForSelector('#alBox [data-alopen]'); await p.click('#alBox [data-alopen="1"]'); await p.waitForSelector('#alBox .al-grid'); }, '#alBox'],
        ['Zeitleiste', async () => { await p.evaluate(() => window.NexusUI.tab('timeline')); await p.waitForSelector('#tlMeet .mt-grid'); await p.waitForSelector('#tlPoints .sm-item'); }, '#tlBox'],
        ['Startseite', async () => { await p.evaluate(() => { window.NexusUI.tab('home'); }); await p.waitForTimeout(800); await p.evaluate(() => { const b = document.querySelector('#hmTabs [data-htab="overview"]'); if (b) b.click(); }); await p.waitForTimeout(800); }, '#homeBox [data-w="memories"] .hm-body, #homeBox [data-w="meetpoints"] .hm-body'],
    ];
    let checks = 0, bad = 0;
    for (const [name, go, root] of views) {
        await p.setViewportSize({ width: 1440, height: 1000 });
        await go();
        if (name === 'Album') {
            assert.strictEqual(await p.$$eval('#alBox .al-ph', x => x.length), 4);
            assert.ok(await p.$('#alBox .al-pending'), 'fehlender Schlüssel sichtbar');
            assert.ok(!(await p.$('#alBox .al-ph:first-child [data-alrep]')), 'eigenes Bild nicht meldbar');
            assert.ok(await p.$('#alBox [data-alrm]') && await p.$('#alBox #alInv') && await p.$('#alBox #alUp'), 'Besitzerin: einladen, entfernen, hochladen');
        }
        if (name === 'Albenliste') {
            await p.click('#alBox [data-almod]'); await p.waitForSelector('#alModReps li');
            assert.strictEqual(proofs, 0, 'Bild erst nach Klick'); assert.strictEqual(await p.$$eval('#alModReps [data-alrepimg]', l => l.length), 1, 'nur geprüfte Meldung hat ein Bild');
            await p.click('#alModReps [data-alrepimg]'); await p.waitForSelector('.vx-toast.bad'); assert.match(await p.$eval('.vx-toast', e => e.textContent), /Verified 18\+/);
            await p.click('#alModReps [data-alrepimg]'); await p.waitForSelector('#alModReps img[data-alproof]');
            await p.evaluate(() => document.dispatchEvent(new CustomEvent('nexus-nsfw-off'))); assert.ok(!(await p.$('#alModReps img')), 'Panik: Bild sofort weg');
            await p.evaluate(() => document.querySelectorAll('.vx-toast').forEach(x => x.remove()));
        }
        if (name === 'Album') {
            await p.click('#alBox [data-alreps]'); await p.waitForSelector('#alReps li');
            const reps = await p.$$eval('#alReps li', l => l.map(e => e.textContent));
            assert.ok(/✔ Signatur bestätigt/.test(reps[0]) && !/⚠/.test(reps[0]), 'bestätigte Meldung');
            assert.ok(/⚠ Nicht bestätigt/.test(reps[1]) && !/✔/.test(reps[1]) && /Drohung im Bild/.test(reps[1]) && reps[1].split('icht bestätigt').length === 2 && /schon gelöscht/.test(reps[0]) && reps.every(r => /Begründung der meldenden Person:/.test(r)), 'nicht bestätigte Meldung, Hinweis einmal: ' + reps[1]);
        }
        if (name === 'Zeitleiste') assert.strictEqual(await p.$$eval('#tlMeet .mt-seg', x => x.length), 3, 'Abschnitte je Person');
        for (const th of THEMES) {
            await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; h.dataset.scheme = ['snow', 'sakura', 'warm'].includes(t) ? 'light' : 'dark'; }, th);
            for (const w of WIDTHS) {
                await p.setViewportSize({ width: w, height: 1000 }); await p.waitForTimeout(300);
                const r = await p.evaluate(CHECK, { gap: 8, read: w === 1440 }); checks++;
                const hit = await p.evaluate(sel0 => { const out = [], q = suf => sel0.split(', ').map(x => x + ' ' + suf).join(', '); document.querySelectorAll(q('button') + ', ' + q('.al-img') + ', ' + q('.mem-shots a') + ', ' + q('input') + ', ' + q('select')).forEach(b => { const rc = b.getBoundingClientRect(); const lab = b.type === 'checkbox' && b.closest('label'); if (lab && lab.getBoundingClientRect().height >= 27.5) return; if (rc.width && rc.height && rc.height < 27.5) out.push('Trefferfläche<28 ' + (b.dataset && Object.keys(b.dataset)[0] || b.className || b.tagName) + ' ' + Math.round(rc.height)); });
                    const fs = []; document.querySelectorAll(q('.al-ph *') + ', ' + q('.mt-grid *') + ', ' + q('.mem-year *') + ', ' + q('.al-quota *')).forEach(e => { if (e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.9) fs.push('Text<12px ' + e.tagName + '.' + e.className); });
                    return [...new Set(out.concat(fs))]; }, root);
                if (process.env.SHOTS && (w === 1440 || w === 390)) await p.screenshot({ path: require('path').join(process.env.SHOTS, (name + '-' + th + '-' + w).replace(/[^\w.-]+/g, '_') + '.png'), fullPage: true });
                const f = r.concat(hit);
                if (f.length) { bad++; console.log('✖', name, th, w + 'px', f.slice(0, 6).join(' | ')); }
            }
        }
        await p.evaluate(() => { document.documentElement.dataset.theme = 'neon'; document.documentElement.dataset.scheme = 'dark'; });
    }
    console.log('Foto-Alben & Erinnerungen: Ansichten', views.length, 'Prüfungen', checks, 'mit Befund', bad, 'JS-Fehler', errs.length);
    if (errs.length) console.log([...new Set(errs)].join('\n'));
    await browser.close();
    assert.strictEqual(errs.length, 0, 'JS-Fehler'); assert.strictEqual(bad, 0, 'Layout-Befunde');
    console.log('✔ Foto-Alben-Oberfläche ok');
})().catch(e => { console.error(e); process.exit(1); });
