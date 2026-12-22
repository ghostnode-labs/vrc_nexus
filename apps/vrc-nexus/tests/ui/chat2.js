'use strict';
/* 9.5.2 – Oberflächentest Chat-System neu (nur Mocks: nexus.php-Aufrufe chat_* werden im Browser beantwortet, kein Konto, kein Netz).
 *   Server wie beim Layout-Durchlauf starten (siehe layout-sweep.js), dann: NEXUS_URL=http://127.0.0.1:8110/ node tests/ui/chat2.js
 * Prüft: Reiter „Zuletzt im Chat“ mit Zähler, Vorschau (Privat-Modus, nie 🔞), Klick öffnet Profilfenster auf „Chat“, Senden, Gruppen-Fenster,
 * Werkzeuge, alte Seite „Chat“ + Links, Freunde-Liste springt in den Chat, schmal: Liste auf der Seite. */
const { chromium } = require('playwright');
const assert = require('assert');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const G = 'g:0123456789abcdef';
(async () => {
    const browser = await chromium.launch();
    const errs = [], calls = [];
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, locale: 'de-DE' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    let fid = '';
    const now = Date.now(), sent = [];
    // Geräteprüfung: ein eigenes neues Gerät und drei Geräte des Gegenübers mit Hinweis
    const D = { own: [{ device: 'aaaa1111bbbb2222', why: 'new', created: 1766000000 }, { device: 'aaaa1111bbbb3333', why: 'back', created: 1766000000 },
        { device: 'aaaa1111bbbb4444', why: 'new', old: true, created: 1766000000 }, { device: 'aaaa1111bbbb5555', why: 'down', created: 1766000000 }],
        trust: { items: [{ device: 'cccc1111dddd2222', why: 'new', created: 1766000000 }, { device: 'cccc1111dddd3333', why: 'down', created: 1766000000 }, { device: 'cccc1111dddd4444', why: 'bad', created: 0 }], held: 2 } };
    const open = uid => uid === G ? { uid: G, group: { id: G.slice(2), name: 'Crew', admin: 'me', is_admin: true, left: false, members: [{ uid: 'usr_x', name: 'Ich', me: true, admin: true }, { uid: fid, name: 'Mira', me: false }] },
        messages: [{ id: 'm1', at: now - 5000, from: fid, text: 'Hi Crew' }], pins: [], favs: [], emoji: ['❤️'], names: { [fid]: 'Mira' }, ready: true, safety: '', devices: [], verified: false, changed: false }
        : { uid, messages: [{ id: 'm1', at: now - 9000, text: 'Hallo!', me: false }].concat(sent), pins: [], favs: [], emoji: ['❤️', '👍'], names: {}, ready: true, safety: '12345 67890', devices: [{ device: 'cccc1111dddd5555', created: 1, st: 'no', proto: 'nexus-v1' }], signal: [], verified: false, changed: !D.seen, own: D.own, trust: D.trust, safety_wait: true };
    await p.route('**/nexus.php', async route => {
        const req = route.request();
        const body = req.postData() || '';
        const m = /(?:^|&)act=([a-z_0-9]+)/.exec(body);
        const act = m ? m[1] : '';
        if (act === 'comm_me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Test', nsfw: false, mod: false }) });
        if (!/^chat_/.test(act)) return route.continue();
        const q = new URLSearchParams(body); calls.push(act);
        const j = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (act === 'chat_state') return j({ setup: true, unread: 2, own_new: D.own.length });
        if (act === 'chat_list') return j({ items: [
            { uid: fid, group: false, members: 0, name: 'Mira', last: { me: false, text: 'Hallo!', at: now - 9000 }, unread: 2, changed: false, verified: true },
            { uid: G, group: true, members: 2, name: 'Crew', last: { me: false, text: 'Hi Crew', at: now - 5000 }, unread: 0 },
            { uid: 'usr_00000000-0000-4000-8000-0000000000aa', group: false, members: 0, name: 'Heimlich', last: { me: true, text: '🔞 geheim', at: now - 99000 }, unread: 0 }], own: D.own, error: '' });
        const devs = () => ({ device: 'eeee1111ffff2222', own: D.own, msg: 'Gerät bestätigt – es bekommt ab jetzt Kopien deiner Nachrichten.', items: [{ device: 'eeee1111ffff2222', created: 1766000000, last_seen: 1766000000, current: true, st: 'ok' }].concat(D.own.map(x => ({ device: x.device, created: x.created, last_seen: x.created, current: false, st: x.why === 'new' ? 'new' : 'no' }))) });
        if (act === 'chat_devices') return j(devs());
        if (act === 'chat_prefs') return j({ prefs: { receipts: true } });
        if (act === 'chat_device_own') { D.own = D.own.filter(x => x.device !== q.get('device')); return j(devs()); }
        if (act === 'chat_trust') { D.trust = { items: D.trust.items.filter(x => x.device !== q.get('device')), held: 0 }; return j(open(q.get('uid'))); }
        if (act === 'chat_verify') { D.seen = q.get('on') === 'seen'; return j(open(q.get('uid'))); }
        if (act === 'chat_open') return j(open(q.get('uid')));
        if (act === 'chat_send') { sent.push({ id: 'm' + (sent.length + 2), at: Date.now(), text: q.get('text'), me: true }); return j(open(q.get('uid'))); }
        if (act === 'chat_favs') return j({ items: [] });
        return j({});
    });
    await p.goto(URL0, { waitUntil: 'load' });
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 15000 });
    await p.waitForFunction(() => window.NexusUI && window.NexusUI.state && window.NexusUI.state() && (window.NexusUI.state().friends || []).length && window.NexusChat, null, { timeout: 20000 });
    fid = await p.evaluate(() => window.NexusUI.state().friends[0].id);
    const shot = n => process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }) : null;
    const ok = (c, m) => { assert.ok(c, m); console.log('✔', m); };
    // 1 Reiter + Zähler
    await p.waitForSelector('.fs-chattab', { timeout: 8000 });
    await p.click('.fs-chattab'); await p.waitForSelector('.ch-row', { timeout: 8000 });
    ok((await p.textContent('.fs-chattab')).includes('Zuletzt im Chat'), 'Reiter „Zuletzt im Chat“ vorhanden');
    ok(await p.$('.fs-chattab .fs-chatn'), 'Zähler (ungelesen) am Reiter');
    ok((await p.$$('.ch-row')).length === 3, 'drei Unterhaltungen (Person, Gruppe, weitere)');
    const prev = await p.$$eval('.ch-row .fs-txt > small', xs => xs.map(x => x.textContent));
    ok(prev.some(x => /Hallo!/.test(x)) && !prev.some(x => /geheim|🔞/.test(x)), 'Vorschau da, 🔞-Nachricht nie in der Vorschau');
    await p.click('[data-chprev]'); ok(await p.$$eval('.ch-row .fs-txt > small', xs => xs.every(x => /Vorschau aus/.test(x.textContent))), 'Vorschau ausschaltbar');
    await p.click('[data-chprev]');
    await p.fill('#fsQ', 'cre'); ok((await p.$$('.ch-row')).length === 1, 'Suche filtert'); await p.fill('#fsQ', '');
    await shot('side');
    // 2 Klick → Profilfenster auf Chat
    await p.click('.ch-row[data-chopen="' + fid + '"]');
    await p.waitForSelector('#userModal:not([hidden]) .u-tabs [data-ut="chat"].on', { timeout: 10000 });
    await p.waitForSelector('.u-pane[data-up="chat"] .ch-comp textarea', { timeout: 8000 });
    ok(true, 'Klick auf Unterhaltung öffnet das Profilfenster auf dem Reiter „Chat“');
    ok((await p.textContent('.u-pane[data-up="chat"] .ch-msgs')).includes('Hallo!'), 'Verlauf sichtbar');
    ok(await p.$('.u-pane[data-up="chat"] [data-chsafety]'), 'Sicherheitsnummer-Knopf');
    const box = await p.evaluate(() => { const m = document.getElementById('userModal').getBoundingClientRect(), s = document.getElementById('friendSide').getBoundingClientRect(), n = document.getElementById('tabs').getBoundingClientRect(); return { r: m.right <= s.left + 1, l: m.left >= n.right - 1 }; });
    ok(box.r && box.l, 'Fenster liegt zwischen den Leisten');
    await shot('profile-chat');
    // Geräteprüfung: Hinweise mit Entscheidung
    const pane = '.u-pane[data-up="chat"] ';
    ok(/Neues eigenes Gerät/.test(await p.textContent(pane)) && /aaaa 1111 bbbb 2222/.test(await p.textContent(pane)) && await p.$(pane + '[data-chdevme="aaaa1111bbbb2222"]') && await p.$(pane + '[data-chdevrm="aaaa1111bbbb2222"]'), 'eigenes neues Gerät: Hinweis mit Kennung, „Das bin ich“ und „Entfernen“');
    ok(await p.$(pane + '[data-chtry="cccc1111dddd2222"]') && await p.$(pane + '[data-chtrw="cccc1111dddd3333"]') && !(await p.$(pane + '[data-chtry="cccc1111dddd4444"]')), 'Gerät des Gegenübers: Annehmen / Trotzdem senden, bei unpassenden Schlüsseln kein Annehmen');
    ok(/nutzt deinen Chat schon/.test(await p.textContent(pane)) && await p.$(pane + '[data-chdevwk="aaaa1111bbbb5555"]') && !(await p.$(pane + '[data-chdevme="aaaa1111bbbb5555"]')), 'eigenes Gerät: schon vorhandenes heißt nicht „neu“, ohne Signal-Protokoll mit eigener Entscheidung');
    await p.click(pane + '[data-chseen]'); await p.waitForFunction(() => !document.querySelector('.u-pane[data-up="chat"] [data-chseen]'), null, { timeout: 5000 }); ok(D.seen, 'Hinweis „Schlüssel geändert“ lässt sich ausblenden');
    ok(await p.$('#friendSide .ch-reqs [data-chtool="devices"]'), 'Hinweis auch über der Chat-Liste');
    if (process.env.DBG) console.log(await p.evaluate(() => ['.u-right', '.u-pane[data-up="chat"]', '.ch-conv-card', '.ch-msgs'].map(q => { const e = document.querySelector(q); const c = getComputedStyle(e); return q + ' ' + c.display + ' h=' + Math.round(e.getBoundingClientRect().height) + ' ov=' + c.overflowY + ' flex=' + c.flexGrow; })));
    // 3 Senden
    await p.fill('.u-pane[data-up="chat"] .ch-comp textarea', 'Test 123'); await p.click('.u-pane[data-up="chat"] .ch-comp .btn-gold');
    await p.waitForFunction(() => /Test 123/.test(document.querySelector('.u-pane[data-up="chat"] .ch-msgs').textContent), null, { timeout: 8000 });
    ok(calls.includes('chat_send'), 'Senden über chat_send, Nachricht erscheint');
    await p.click('#userModal .u-tabs [data-ut="info"]'); await p.click('#userModal .u-tabs [data-ut="chat"]');
    ok(await p.isVisible('.u-pane[data-up="chat"] .ch-comp'), 'Reiter wechseln und zurück');
    await p.keyboard.press('Escape');
    // 4 Gruppe
    await p.click('.ch-row[data-chopen="' + G + '"]'); await p.waitForSelector('#userModal:not([hidden]) .ch-win .ch-comp', { timeout: 8000 });
    ok((await p.textContent('.ch-win')).includes('Crew'), 'Gruppen-Chat im Fenster');
    await shot('group');
    await p.click('.ch-win [data-chgmem]'); ok(await p.isVisible('.ch-win .ch-gadd'), 'Mitgliederverwaltung (Admin)');
    await p.keyboard.press('Escape');
    // 5 Werkzeuge
    await p.click('#friendSide .ch-reqs [data-chtool="devices"]'); await p.waitForSelector('.ch-win [data-chdevme]', { timeout: 5000 }); await shot('devices');
    ok(/eeee 1111 ffff 2222/.test(await p.textContent('.ch-win')), 'Geräte: Kennung des eigenen Geräts zum Vergleichen');
    await p.click('.ch-win [data-chdevme="aaaa1111bbbb2222"]'); await p.click('.nx-dlg-ok');
    await p.waitForFunction(() => !document.querySelector('.ch-win [data-chdevme="aaaa1111bbbb2222"]'), null, { timeout: 5000 }); ok(calls.includes('chat_device_own'), '„Das bin ich“ nach Rückfrage');
    D.own.push({ device: 'aaaa1111bbbb2222', why: 'new', created: 1766000000 });
    await p.keyboard.press('Escape');
    await p.click('[data-chtool="favs"]'); await p.waitForSelector('#userModal:not([hidden]) .ch-win', { timeout: 5000 }); ok((await p.textContent('.ch-win')).includes('Gemerkte'), 'Werkzeug „Gemerkt“ im Fenster');
    await p.keyboard.press('Escape');
    // 6 alte Seite + Links
    await p.evaluate(() => window.NexusUI.tab('community', 'chat')); await p.waitForSelector('.ch-page', { timeout: 8000 });
    ok(await p.$('.ch-page [data-chtool="devices"]') && (await p.textContent('.ch-page')).includes('Zuletzt im Chat'), 'Seite „Chat“: Hinweis + Werkzeuge');
    await p.evaluate(id => window.NexusCommunity.openTo('chat', id), fid); await p.waitForSelector('#userModal:not([hidden]) .u-tabs [data-ut="chat"].on', { timeout: 10000 });
    ok(true, 'alter Link (openTo chat) öffnet Profil auf Chat'); await p.keyboard.press('Escape');
    // 7 Freunde-Liste
    await p.click('[data-fstab="friends"]'); await p.waitForSelector('.fs-row[data-user]');
    await p.click('.fs-row[data-user="' + fid + '"]'); await p.waitForSelector('#userModal:not([hidden]) .u-tabs [data-ut="chat"].on', { timeout: 10000 });
    ok(true, 'Klick in „Freunde“ springt in den Chat'); await p.keyboard.press('Escape');
    // 9 Layout: Profil-Reiter „Chat“, Gruppen-Fenster und Leisten-Reiter in allen Themes und Breiten (kein waagerechtes Scrollen, nichts über dem Rand, Fenster zwischen den Leisten)
    const bad = [];
    for (const th of (process.env.THEMES || 'neon,snow,warm').split(',')) for (const w of (process.env.WIDTHS || '1920,1440,1100,800,420').split(',').map(Number)) {
        await p.setViewportSize({ width: w, height: 900 });
        await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; h.dataset.scheme = ['snow', 'sakura', 'warm'].includes(t) ? 'light' : 'dark'; }, th);
        for (const kind of ['profile', 'group', 'page']) {
            await p.evaluate(([k, id, g]) => { if (k === 'profile') window.NexusChat.openWith(id); else if (k === 'group') window.NexusChat.openWith(g); else { window.NexusUI.closeModal(); window.NexusUI.tab('community', 'chat'); } }, [kind, fid, G]);
            await p.waitForTimeout(kind === 'profile' ? 1500 : 700);
            const r = await p.evaluate(() => {
                const out = [], de = document.documentElement, m = document.getElementById('userModal');
                if (de.scrollWidth > innerWidth + 1) out.push('waagerechtes Scrollen ' + de.scrollWidth + '>' + innerWidth);
                const host = (!m.hidden && m.querySelector('.ch-host')) || document.querySelector('.ch-page');
                if (!host) { out.push('kein Chat-Bereich'); return out; }
                host.querySelectorAll('button, input, textarea, .ch-msg').forEach(e => { if (!e.getClientRects().length) return; const b = e.getBoundingClientRect(); if (b.right > innerWidth + 1 || b.left < -1) out.push('außerhalb ' + (e.className || e.tagName)); });
                host.querySelectorAll('button:not([hidden]), .btn').forEach(e => { if (!e.getClientRects().length) return; const b = e.getBoundingClientRect(); if (b.height && b.height < 27) out.push('Trefferfläche <28px ' + (e.dataset.chact || e.className)); });
                if (!m.hidden && innerWidth >= 900) { const mr = m.getBoundingClientRect(), s = document.getElementById('friendSide'); if (s && s.getClientRects().length && mr.right > s.getBoundingClientRect().left + 1) out.push('Fenster über der rechten Leiste'); }
                return out;
            });
            if (r.length) bad.push(th + ' ' + w + ' ' + kind + ': ' + [...new Set(r)].join(', '));
            await p.evaluate(() => window.NexusUI.closeModal());
        }
    }
    ok(!bad.length, 'Layout in neon/snow/warm bei allen Breiten ' + bad.join(' | '));
    // 8 schmal
    await p.setViewportSize({ width: 420, height: 800 }); await p.evaluate(() => window.NexusUI.tab('community', 'chat')); await p.waitForTimeout(800);
    ok(await p.$('.ch-page .ch-row'), 'schmal: Liste auf der Seite „Chat“');
    await p.click('.ch-page .ch-row[data-chopen="' + fid + '"]'); await p.waitForSelector('#userModal:not([hidden]) .u-pane[data-up="chat"] .ch-comp', { timeout: 10000 });
    ok(true, 'schmal: Unterhaltung im Profilfenster');
    ok(!errs.length, 'keine JS-Fehler ' + errs.join('|'));
    await browser.close();
})().catch(e => { console.error('✘', e.message); process.exit(1); });
