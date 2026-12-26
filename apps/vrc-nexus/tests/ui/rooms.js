'use strict';
/* 9.5 – Oberflächentest Chaträume (nur Attrappen: rooms_* und comm_* werden im Browser beantwortet, kein Konto, kein Netz).
 *   Server wie beim Layout-Durchlauf starten (siehe layout-sweep.js), dann: NEXUS_URL=http://127.0.0.1:8110/ node tests/ui/rooms.js
 * Prüft: Menüpunkt „Chaträume“ (Tab-ID feed), Server/Kategorien/Kanäle mit Zählern, 🌐/🔒-Kennzeichnung, Klick auf Person → NexusChat.openWith,
 * 🔒-Nachrichten (bestätigt/unbestätigt/Schlüssel fehlt/gelöscht), Mitglieder nach Rollen, Server-Einstellungen, Moderation – und je Ansicht den
 * Layout-Check aus layout-sweep.js (Themes neon/snow/warm, alle Breiten): 0 Befunde, 0 JS-Fehler. */
const { chromium } = require('playwright');
const assert = require('assert');
const { CHECK } = require('./layout-sweep');
const URL0 = process.env.NEXUS_URL || 'http://127.0.0.1:8110/';
const WIDTHS = (process.env.WIDTHS || '1920,1440,1100,800,390').split(',').map(Number);
const THEMES = (process.env.THEMES || 'neon,snow,warm').split(',');
const ME = 'usr_00000000-0000-4000-8000-000000000001', MIRA = 'usr_11111111-2222-4333-8444-555555555555', NOAH = 'usr_22222222-2222-4333-8444-555555555555';
const all = ['view', 'send', 'links', 'react', 'encrypted', 'pin', 'manage_messages', 'timeout', 'kick', 'ban', 'manage_channels', 'manage_roles', 'manage_server', 'audit'];
const ch = (id, server, name, o) => Object.assign({ id, server, slug: 'c' + id, name, topic: '', type: 'text', enc: false, category: 0, legacy: false, slow: 0, pins: 0, last_id: 10, unread: 0, mention: false, perms: ['view', 'send', 'links', 'react'], can_write: true, mod: false, position: id, notify: 'all' }, o || {});
const LIST = () => {
    const gn = { id: 0, name: 'GhostNode', slug: 'ghostnode', builtin: true, owner: false, perms: ['view', 'send', 'links', 'react'], categories: [{ id: 1, name: 'Info', position: 0 }, { id: 2, name: 'Community', position: 10 }],
        channels: [ch(1, 0, '#ankündigungen', { type: 'announce', category: 1, can_write: false, topic: 'Neuigkeiten von GhostNode' }), ch(2, 0, '#allgemein', { legacy: true, category: 2, unread: 4, topic: 'Alles rund um VRChat – der bisherige Feed', pins: 1 }),
            ch(3, 0, '#hilfe', { category: 2, mention: true, unread: 1 }), ch(4, 0, '#welten', { category: 2 }), ch(5, 0, '#events', { category: 2, notify: 'none' }), ch(6, 0, '#suche-gruppe-mit-einem-sehr-langen-namen', { category: 2, slow: 30 })] };
    const club = { id: 9, name: 'Testclub Nachtschicht', slug: 'nacht', builtin: false, owner: true, perms: all, categories: [{ id: 11, name: 'Text', position: 0 }],
        channels: [ch(20, 9, '#allgemein', { enc: true, category: 11, perms: all, mod: true, unread: 2, topic: 'Ende-zu-Ende-verschlüsselt' }), ch(21, 9, '#team', { enc: true, category: 11, perms: all, mod: true }), ch(22, 9, '#news', { type: 'announce', category: 11, perms: all, mod: true })] };
    const servers = [gn, club];
    return { servers, rooms: servers.flatMap(s => s.channels), permissions: {}, quiet: false, unread: 7, mention: true, live: false, me: ME };
};
const now = Math.floor(Date.now() / 1000);
const POSTS = Array.from({ length: 14 }, (_, i) => ({ id: 100 - i, author: i % 3 ? MIRA : ME, name: i % 3 ? 'Mira' : 'Ich', rating: 'sfw', text: i === 2 ? 'Hey @Ich, schau mal: **fett** und ein langer Satz, der sich über mehrere Zeilen zieht, damit der Umbruch geprüft wird – https://ghostnode-labs.dev' : 'Beitrag Nummer ' + i + ' #vrchat',
    media: [], parent: 0, created: now - i * 600, edited: 0, status: 'visible', replies: i % 4, reactions: i % 2 ? { '❤️': 2 } : {}, mine: [], own: !(i % 3), saved: false, tags: [] }));
const ENC = { items: [
    { id: 1, author: MIRA, created: now - 900, t: 'msg', mid: 'aaaaaaaaaaaaaaaa', text: 'Willkommen im verschlüsselten Kanal!', verified: true, reacts: { '🔥': [ME], '<i>x</i>': [NOAH] } },
    { id: 2, author: NOAH, created: now - 800, pending: true },
    { id: 3, author: ME, created: now - 700, t: 'msg', mid: 'bbbbbbbbbbbbbbbb', text: 'Danke – ein **längerer** Text, der umbrechen muss, weil er sehr viele Wörter enthält und die Blase füllt.', verified: true, reply: 'aaaaaaaaaaaaaaaa', reacts: {} },
    { id: 4, author: NOAH, created: now - 600, deleted: true },
    { id: 5, author: NOAH, created: now - 500, t: 'msg', mid: 'cccccccccccccccc', text: 'Diese Nachricht hat keine passende Signatur.', verified: false, reacts: {} },
], members: [], epoch: 'x' };
const MEMBERS = { room: 2, groups: [{ name: 'Besitzer:in', color: '', members: [{ vrc_id: ME, name: 'Ich', online: true, me: true, roles: [] }] }, { name: 'Helfer', color: '#33ccff', members: [{ vrc_id: MIRA, name: 'Mira', online: true, me: false, roles: [5] }] },
    { name: 'Mitglieder', color: '', members: [{ vrc_id: NOAH, name: 'Noah mit einem langen Anzeigenamen', online: false, me: false, roles: [] }] }] };
const INFO = { id: 9, name: 'Testclub Nachtschicht', perms: all, top: 1000000, owner: true, labels: { view: 'Kanal sehen', send: 'Nachrichten senden', links: 'Links und Bilder', manage_messages: 'Nachrichten verwalten', ban: 'Mitglieder sperren', encrypted: '🔒 verschlüsselte Kanäle nutzen' },
    roles: [{ id: 5, name: 'Helfer', color: '#33ccff', position: 100, perms: 7, everyone: false, perm_names: ['view', 'send', 'links'] }, { id: 4, name: '@everyone', color: '', position: 0, perms: 8215, everyone: true, perm_names: ['view', 'send', 'links', 'encrypted'] }], overwrites: [] };
const AUDIT = { items: [{ id: 1, actor: ME, actor_name: 'Ich', action: 'Kanal angelegt', target: '', target_name: '', detail: '🔒 #team', at: now - 3000 }, { id: 2, actor: ME, actor_name: 'Ich', action: 'Rolle vergeben', target: MIRA, target_name: 'Mira', detail: 'Helfer', at: now - 2000 }] };
const NOTICE = '⚠ Nicht bestätigt – der Text stammt von der meldenden Person und kann gefälscht sein';
const QUEUE = { held: [], reports: [{ id: 1, enc_id: 5, author: NOAH, reason: 'Beleidigung', plaintext: 'gemeldeter Text', verdict: 'none', created: now - 100, verified: true, unverified: false, notice: '' },
    { id: 2, enc_id: 6, author: NOAH, reason: 'Drohung', plaintext: NOTICE + '\n\nText aus einer nicht bestätigten Meldung', verdict: '', created: now - 90, verified: false, unverified: true, notice: NOTICE },
    { id: 3, enc_id: 7, author: MIRA, reason: 'Webseite ohne das Feld', plaintext: 'ältere Meldung', verdict: 'none', created: now - 80 }], sanctions: [{ vrc_id: NOAH, mute_until: now + 600, banned: 0, note: '', name: 'Noah' }], encrypted: true, hidden: 2 };
const STAFF = 'Die gemeldete Person gehört selbst zum Team – sie sieht diese Meldung nicht. Wende dich in schweren Fällen bitte zusätzlich direkt an GhostNode.';

(async () => {
    const browser = await chromium.launch();
    const errs = [], calls = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    await p.route('**/nexus.php', async route => {
        const body = route.request().postData() || '';
        const q = new URLSearchParams(body), act = q.get('act') || '';
        const j = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (act === 'comm_me') return j({ vrc_id: ME, name: 'Ich', nsfw: false, mod: false, reactions: ['❤️', '😂', '👍'], sanction: { banned: 0, mute_until: 0 } });
        if (act === 'comm_feed') { calls.push(['comm_feed', q.get('room')]); return j({ items: POSTS }); }
        if (!/^rooms_/.test(act)) return route.continue();
        calls.push([act, q.get('room') || q.get('op') || '']);
        if (act === 'rooms_list') return j(LIST());
        if (act === 'rooms_members') return j(MEMBERS);
        if (act === 'rooms_tick') return j({ live: false, dirty: [], room: false });
        if (act === 'rooms_enc_history') return j(ENC);
        if (act === 'rooms_pins') return j({ encrypted: false, items: POSTS.slice(0, 1) });
        if (act === 'rooms_mod' && q.get('do') === 'report_done') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Meldung nicht gefunden.' }) });
        if (act === 'rooms_enc_report') { calls[calls.length - 1] = [act, q.get('reason'), q.get('category')]; return j({ ok: true, verified: false, unverified: true, msg: 'Gemeldet – als „nicht bestätigt“. Die Webseite konnte den Inhalt nicht prüfen; das Team sieht diesen Hinweis. ' + STAFF }); }
        if (act === 'rooms_mod') return j(QUEUE);
        if (act === 'rooms_srv') return j(q.get('op') === 'audit' ? AUDIT : INFO);
        return j({ ok: true });
    });
    await p.goto(URL0);
    if (await p.$('#vxU')) { await p.fill('#vxU', 'test'); await p.fill('#vxP', 'test'); await p.click('#loginForm button[type=submit]'); }
    await p.waitForSelector('#tabs [data-tab]', { timeout: 20000 });
    const label = await p.$eval('#tabs [data-tab="community"][data-msub="feed"] em', e => e.textContent);
    assert.strictEqual(label, 'Chaträume', 'Menüpunkt umbenannt, Tab-ID bleibt');
    await p.evaluate(() => window.NexusUI.tab('community', 'feed'));
    await p.waitForSelector('#cmtBox .rm-wrap .cm-post', { timeout: 15000 });
    await p.waitForSelector('#cmtBox .rm-members .rm-mem', { timeout: 5000 });
    assert.ok(calls.some(c => c[0] === 'comm_feed' && c[1] === '2'), '🌐-Kanal lädt den Feed mit Kanal-ID');
    const head = await p.$eval('#cmtBox .rm-head', e => e.textContent);
    assert.match(head, /Öffentlich/); assert.match(await p.$eval('#cmtBox .rm-note', e => e.textContent), /nicht Ende-zu-Ende/);
    assert.strictEqual(await p.$$eval('#cmtBox .rm-srv', b => b.length), 3, '2 Server + Beitreten');
    assert.ok(await p.$('#cmtBox .rm-ch .rm-badge.at'), 'Erwähnung als @-Zähler');
    assert.ok(await p.$('#tabs [data-msub="feed"].rm-dot'), 'Punkt am Menüpunkt');
    // Person anklicken → NexusChat.openWith
    await p.evaluate(() => { window.__opened = []; if (window.NexusChat) window.NexusChat.openWith = id => window.__opened.push(id); });
    await p.click('#cmtBox .cm-post:not(.mine) header [data-rmuser]');
    await p.click('#cmtBox .rm-members [data-rmuser="' + NOAH + '"]');
    assert.deepStrictEqual(await p.evaluate(() => window.__opened), [MIRA, NOAH], 'Klick auf Name/Mitglied öffnet den Privat-Chat');
    const views = [['🌐 #allgemein', async () => {}]];
    views.push(['🔒 #allgemein Club', async () => { await p.click('#cmtBox [data-rmsrv="9"]'); await p.waitForSelector('#cmtBox .rm-msg', { timeout: 5000 }); }]);
    views.push(['⚙ Einstellungen', async () => { await p.click('#cmtBox [data-rmview="settings"]'); await p.waitForSelector('#cmtBox .rm-set', { timeout: 5000 }); await p.click('#cmtBox [data-rmact="audit"]'); await p.waitForSelector('#cmtBox .rm-audit'); }]);
    views.push(['🛡 Moderation', async () => { await p.click('#cmtBox [data-rmview=""]'); await p.waitForSelector('#cmtBox .rm-msg'); await p.click('#cmtBox .rm-head [data-rmview="mod"]'); await p.waitForSelector('#rmModBox .nc-card', { timeout: 5000 }); }]);
    let checks = 0, bad = 0;
    for (const [name, go] of views) {
        await p.setViewportSize({ width: 1440, height: 1000 });
        await go();
        if (name.startsWith('🔒')) {
            assert.match(await p.$eval('#cmtBox .rm-head', e => e.textContent), /Verschlüsselt/);
            assert.strictEqual(await p.$$eval('#cmtBox .rm-msg', m => m.length), 5);
            assert.ok(await p.$('#cmtBox .rm-msg .vx-pill'), 'unbestätigte Signatur sichtbar markiert');
            assert.ok(!(await p.$('#cmtBox .rm-comp [data-cup]')), 'kein Bild-Knopf im 🔒-Kanal');
            assert.ok(!(await p.$('#cmtBox .cm-reacts i')) && (await p.$eval('#cmtBox .cm-reacts', e => e.textContent)).includes('<i>x</i>'), 'Reaktion ist Text, nie HTML');
            // Melden: Grund auswählen, Rückmeldung vollständig
            await p.click('#cmtBox .rm-msg[data-rmid="5"] [data-rmact="report"]'); await p.waitForSelector('.nx-dlg-sel');
            await p.selectOption('.nx-dlg-sel', 'minor'); await p.fill('.nx-dlg-in', 'sagt es selbst'); await p.click('.nx-dlg-ok');
            await p.waitForSelector('.vx-toast'); assert.deepStrictEqual(calls.filter(c => c[0] === 'rooms_enc_report'), [['rooms_enc_report', 'Verdacht auf Minderjährige: sagt es selbst', 'minor']]);
            const toast = await p.$eval('.vx-toast', e => e.textContent); assert.ok(/nicht bestätigt/.test(toast) && toast.endsWith(STAFF), toast);
            await p.evaluate(() => document.querySelectorAll('.vx-toast').forEach(x => x.remove()));
            await p.waitForSelector('.nx-dlg-ok'); assert.match(await p.$eval('.nx-dlg-msg', e => e.textContent), /nichts herunterladen oder weiterschicken/);
            await p.click('.nx-dlg-ok');
        }
        if (name.startsWith('🛡')) {
            const reps = await p.$$eval('#rmModBox .rm-rep', l => l.slice(0, 3).map(e => e.textContent));
            assert.ok(/Signatur bestätigt/.test(reps[0]) && !/Nicht bestätigt/.test(reps[0]), 'bestätigte Meldung');
            assert.ok(/Nicht bestätigt/.test(reps[1]) && !/Signatur bestätigt/.test(reps[1]), 'nicht bestätigte Meldung ohne Häkchen');
            assert.strictEqual(reps[1].split('icht bestätigt').length - 1, 2, 'Hinweis nur einmal (dazu das Wort in der Meldung)');
            assert.ok(/Signatur bestätigt/.test(reps[2]), 'Webseite ohne das Feld: wie bisher');
            assert.ok(reps.every(r => /Begründung der meldenden Person:/.test(r)), 'Begründung eigens beschriftet');
            assert.match(await p.$eval('#rmModBox .nc-card', e => e.textContent), /2 nicht bestätigte Meldung\(en\)/);
            await p.click('#rmModBox [data-rmmod="report_done"]'); await p.waitForSelector('.vx-toast');
            assert.deepStrictEqual(await p.$eval('.vx-toast', e => [e.textContent, e.classList.contains('bad')]), ['Meldung nicht gefunden.', false], 'ruhig angezeigt');
            await p.evaluate(() => document.querySelectorAll('.vx-toast').forEach(x => x.remove())); await p.waitForTimeout(300);
        }
        for (const th of THEMES) {
            await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; h.dataset.scheme = ['snow', 'sakura', 'warm'].includes(t) ? 'light' : 'dark'; }, th);
            for (const w of WIDTHS) {
                await p.setViewportSize({ width: w, height: 1000 }); await p.waitForTimeout(300);
                await p.evaluate(() => window.NexusRooms && window.NexusRooms.fit());
                const r = await p.evaluate(CHECK, { gap: 8, read: w === 1440 }); checks++;
                const ov = await p.evaluate(() => { const out = [], w = document.querySelector('#cmtBox .rm-wrap'); if (!w) return ['keine Chaträume']; const k = [...w.children].filter(x => x.getClientRects().length).map(x => [x.className, x.getBoundingClientRect()]);
                    for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) { const a = k[i][1], b = k[j][1]; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push('Überlappung ' + k[i][0] + ' / ' + k[j][0]); }
                    document.querySelectorAll('#cmtBox .rm-ch, #cmtBox .rm-mem, #cmtBox .rm-srv, #cmtBox .rm-msg footer .nc-link').forEach(b => { const r = b.getBoundingClientRect(); if (r.width && r.height < 27.5) out.push('Trefferfläche<28 ' + b.className + ' ' + Math.round(r.height)); });
                    return [...new Set(out)]; });
                if (process.env.SHOTS && (w === 1440 || w === 390)) await p.screenshot({ path: require('path').join(process.env.SHOTS, (name + '-' + th + '-' + w).replace(/[^\w.-]+/g, '_') + '.png') });
                const f = r.concat(ov);
                if (f.length) { bad++; console.log('✖', name, th, w + 'px', f.slice(0, 5).join(' | ')); }
            }
        }
        await p.evaluate(() => { document.documentElement.dataset.theme = 'neon'; document.documentElement.dataset.scheme = 'dark'; });
    }
    console.log('Chaträume: Ansichten', views.length, 'Prüfungen', checks, 'mit Befund', bad, 'JS-Fehler', errs.length);
    if (errs.length) console.log([...new Set(errs)].join('\n'));
    await browser.close();
    assert.strictEqual(errs.length, 0, 'JS-Fehler'); assert.strictEqual(bad, 0, 'Layout-Befunde');
    console.log('✔ Chaträume-Oberfläche ok');
})().catch(e => { console.error(e); process.exit(1); });
