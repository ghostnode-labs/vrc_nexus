'use strict';
/* 9.5 Chaträume: 🔒 roomcrypt.js (Rundreise, Entfernte lesen nichts Neues, Server sieht nie Klartext, nachprüfbare Meldung, Manipulation),
 * rooms.js (Ungelesen, Benachrichtigung je Kanal, Privat-Modus, Live-Meldungen), Live-Dienst Raum-Kanal (Abo-Rechte, Push, kein Leck
 * zwischen Kanälen), Oberfläche (NexusChat.openWith beim Klick auf eine Person). Nur Attrappen – kein Netz, keine echten Konten. */
const assert = require('assert');
const crypto = require('crypto');

module.exports = test => {
    const E = require('../backend/e2ee');
    const { RoomCrypt, reportPayload, devVerify } = require('../backend/roomcrypt');
    const { ChatTrust } = require('../backend/chattrust');
    const ROOM = 7;
    /** Attrappe der Webseite für 🔒-Kanäle: Mitglieder, Epoche, Speicher nur mit Chiffretext, Meldung mit Signatur-Prüfung */
    function mockServer() {
        const S = { members: new Set(), devices: {}, rows: [], reports: [], joined: {} };
        const epoch = () => crypto.createHash('sha256').update([...S.members].sort().join(',')).digest('hex').slice(0, 32);
        S.call = who => async (a, b) => {
            if (!S.members.has(who)) throw new Error('Nur für Mitglieder dieses Servers.');
            if (a === 'enc_members') return { room: ROOM, epoch: epoch(), members: [...S.members].sort().map(v => ({ vrc_id: v, devices: S.devices[v] || [] })) };
            if (a === 'enc_post') {
                if (b.epoch !== epoch()) throw new Error('Mitglieder haben sich geändert – neue Schlüssel nötig (epoch).');
                const row = { id: S.rows.length + 1, author: who, device: b.dev, mid: b.mid, env: JSON.parse(JSON.stringify(b.env)), created: Math.floor(Date.now() / 1000), deleted: false };
                S.rows.push(row); return { id: row.id, created: row.created };
            }
            if (a === 'enc_history') return { items: S.rows.filter(r => r.created >= (S.joined[who] || 0)).map(r => Object.assign({}, r)) };
            if (a === 'enc_report') {
                const row = S.rows.find(r => r.id === b.id), d = (S.devices[row.author] || []).find(x => x.device === row.device);
                if (!d || !devVerify(d.ik_sig, reportPayload(ROOM, row.mid, b.ts, b.text), b.rsig)) throw new Error('Signatur ungültig');
                S.reports.push({ id: b.id, text: b.text }); return { ok: true, verified: true };
            }
            throw new Error('unbekannt ' + a);
        };
        return S;
    }
    /** Person mit Chat-Gerät (echte Schlüssel aus e2ee.js); 1:1-Versand der Sender-Schlüssel = direkte Zustellung (Attrappe der E2E-Sitzung) */
    function person(S, vrc, net) {
        const dev = E.newDevice(1); dev.id = E.deviceId(dev.idSig.pub);
        const store = {};
        S.devices[vrc] = [{ device: dev.id, ik_sig: dev.idSig.pub }];
        const chat = { me: () => ({ account: { vrc_id: vrc } }), key: k => k + ':' + vrc, get: (k, d) => k in store ? JSON.parse(store[k]) : d, put: (k, v) => { store[k] = JSON.stringify(v); }, device: async () => dev,
            sendPayload: async (u, p) => { if (!net[u]) throw new Error('kein Chat'); net[u].crypt.onKey(vrc, p); },
            learn: async u => new ChatTrust(chat).assess(u, S.devices[u] || []) };
        const p = { vrc, dev, store, crypt: new RoomCrypt(chat, S.call(vrc)) };
        net[vrc] = p;
        return p;
    }
    const A = 'usr_aaaaaaaa-1111-2222-3333-444444444444', C = 'usr_cccccccc-1111-2222-3333-444444444444', D = 'usr_dddddddd-1111-2222-3333-444444444444';

    test('9.5: 🔒 Kanal – Rundreise, Bearbeiten/Reaktion, Server speichert nur Chiffretext', async () => {
        const S = mockServer(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net);
        const r1 = await a.crypt.send(ROOM, { text: 'Hallo Club, geheim!' });
        await a.crypt.send(ROOM, { t: 'edit', ref: r1.mid, text: 'Hallo Club, sehr geheim!' });
        await c.crypt.send(ROOM, { t: 'react', ref: r1.mid, emoji: '🔥' });
        assert.ok(!JSON.stringify(S.rows).includes('geheim'), 'Server sieht keinen Klartext');
        const h = await c.crypt.history(ROOM);
        assert.strictEqual(h.items.length, 1);
        assert.strictEqual(h.items[0].text, 'Hallo Club, sehr geheim!'); assert.ok(h.items[0].edited); assert.deepStrictEqual(h.items[0].reacts['🔥'], [C]);
        assert.strictEqual(h.items[0].verified, true, 'Absender-Signatur geprüft');
        const own = await a.crypt.history(ROOM);
        assert.strictEqual(own.items[0].text, 'Hallo Club, sehr geheim!', 'eigene Nachrichten bleiben lesbar');
        // Bearbeiten nur durch dieselbe Person
        await c.crypt.send(ROOM, { t: 'edit', ref: r1.mid, text: 'gefälscht' });
        assert.strictEqual((await c.crypt.history(ROOM)).items[0].text, 'Hallo Club, sehr geheim!');
    });

    test('9.5: 🔒 Kanal – Entfernte lesen keine neuen Nachrichten (neue Sender-Sitzung bei Mitgliederwechsel), Neue sehen den Verlauf erst ab Beitritt', async () => {
        const S = mockServer(), net = {};
        [A, C, D].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net), d = person(S, D, net);
        await a.crypt.send(ROOM, { text: 'vorher' });
        assert.strictEqual((await d.crypt.history(ROOM)).items[0].text, 'vorher');
        const sidBefore = S.rows[0].env.s;
        S.members.delete(D);   // D wird entfernt (z. B. Rolle ohne Sicht-Recht) → neue Epoche
        await a.crypt.send(ROOM, { text: 'nachher – D darf das nicht lesen' });
        assert.notStrictEqual(S.rows[1].env.s, sidBefore, 'neue Sender-Sitzung');
        // selbst wenn D den Chiffretext bekäme: kein Schlüssel
        const st = d.crypt.state(); const out = d.crypt.decryptRow(ROOM, S.rows[1], {}, st);
        assert.ok(out.pending && !out.text, 'entferntes Mitglied kann nicht entschlüsseln');
        assert.strictEqual((await c.crypt.history(ROOM)).items[1].text, 'nachher – D darf das nicht lesen');
        // neues Mitglied E: Verlauf erst ab Beitritt (Server) und keine alten Ketten
        const Ev = 'usr_eeeeeeee-1111-2222-3333-444444444444';
        S.members.add(Ev); S.joined[Ev] = Math.floor(Date.now() / 1000) + 1;
        const e = person(S, Ev, net);
        assert.strictEqual((await e.crypt.history(ROOM)).items.length, 0);
        const old = e.crypt.decryptRow(ROOM, S.rows[0], {}, e.crypt.state());
        assert.ok(old.pending, 'alte Kette nie bekommen');
    });

    test('9.5: 🔒 Kanal – nachprüfbare Meldung (Signatur des Absenders), Manipulation am Chiffretext/Text wird erkannt, Rotation nach 100 Nachrichten', async () => {
        const S = mockServer(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net);
        const r = await a.crypt.send(ROOM, { text: 'beleidigender Text' });
        await c.crypt.history(ROOM);
        await c.crypt.report(ROOM, r.id, 'Beleidigung');
        assert.deepStrictEqual(S.reports, [{ id: r.id, text: 'beleidigender Text' }]);
        // gefälschter Text in der Meldung → Webseite lehnt ab
        const cache = c.crypt.state(); cache.rooms[ROOM].cache[r.id].text = 'etwas ganz anderes'; c.crypt.save(cache);
        await assert.rejects(() => c.crypt.report(ROOM, r.id, 'x'), /Signatur/);
        // Chiffretext verändert → Sitzungs-Signatur/GCM schlägt an
        const bad = JSON.parse(JSON.stringify(S.rows[0])); bad.id = 99; const ct = Buffer.from(bad.env.c, 'base64'); ct[3] ^= 1; bad.env.c = ct.toString('base64');
        const out = c.crypt.decryptRow(ROOM, bad, {}, c.crypt.state());
        assert.ok(out.broken && !out.text, 'Manipulation erkannt');
        // falsche mid (Server tauscht Metadaten) → erkannt
        const swap = Object.assign({}, S.rows[0], { id: 98, mid: '0'.repeat(16) });
        assert.ok(c.crypt.decryptRow(ROOM, swap, {}, c.crypt.state()).broken);
        // 100 Nachrichten → neue Kette
        for (let i = 0; i < 100; i++) await a.crypt.send(ROOM, { text: 'n' + i });
        assert.notStrictEqual(S.rows[S.rows.length - 1].env.s, S.rows[0].env.s, 'nach 100 Nachrichten neue Sender-Sitzung');
        assert.strictEqual((await c.crypt.history(ROOM)).items.filter(x => x.text && x.text.startsWith('n')).length >= 50, true);
    });

    test('9.5: Chaträume – Ungelesen je Kanal, Benachrichtigung (alle/Erwähnungen/aus), Privat-Modus ohne Vorschau, Live-Meldung markiert Kanal', async () => {
        const { Rooms } = require('../backend/rooms');
        const dbs = {};
        const sent = [];
        const app = { db: { setting: (k, d) => k in dbs ? dbs[k] : d, setSetting: (k, v) => { dbs[k] = v; } }, account: { current: () => ({ token: 'a'.repeat(64), account: { vrc_id: A } }) }, nsfw: { private: false, panicActive: () => false },
            chat: {}, comm: { call: async (a, b) => { sent.push([a, b]); return { servers: [{ id: 0, channels: [{ id: 1, last_id: 10, unread: 3, mention: false, topic: 'Thema' }, { id: 2, last_id: 5, unread: 2, mention: true, topic: 'x' }, { id: 3, last_id: 4, unread: 1, mention: false, topic: '' }] }], rooms: [{ id: 1 }, { id: 2 }, { id: 3 }] }; } } };
        const R = new Rooms(app, { timers: false });
        // erster Abruf: Kanäle ohne „gesehen“ werden auf den Stand gesetzt (nicht alles ungelesen)
        await R.action('rooms_list');
        assert.deepStrictEqual(JSON.parse(dbs['rooms_state:' + A]).seen, { 1: 10, 2: 5, 3: 4 });
        R.seen(1, 4); // älter → bleibt
        assert.strictEqual(JSON.parse(dbs['rooms_state:' + A]).seen[1], 10);
        await R.action('rooms_notify', { room: 1, mode: 'none' });
        await R.action('rooms_notify', { room: 3, mode: 'mentions' });
        await assert.rejects(() => R.action('rooms_notify', { room: 3, mode: 'laut' }));
        const L = await R.action('rooms_list');
        assert.deepStrictEqual(sent[sent.length - 1], ['rooms', { seen: { 1: 10, 2: 5, 3: 4 } }], 'Server bekommt die gesehenen IDs');
        const ch = Object.fromEntries(L.servers[0].channels.map(c => [c.id, c]));
        assert.strictEqual(ch[1].unread, 0, 'aus = keine Zählung'); assert.strictEqual(ch[2].unread, 2); assert.strictEqual(ch[3].unread, 0, 'nur Erwähnungen');
        assert.strictEqual(L.unread, 2); assert.strictEqual(L.mention, true);
        app.nsfw.private = true;
        const Q = await R.action('rooms_list');
        assert.ok(Q.quiet && Q.servers[0].channels.every(c => !c.topic), 'Privat-Modus: keine Vorschau');
        R.onLive({ t: 'room', room: 2, ev: 'new', id: 9 });
        assert.deepStrictEqual(R.tick(2), { live: false, dirty: [2], room: true });
        assert.strictEqual(R.tick(2).room, false, 'einmal gemeldet');
        await assert.rejects(() => R.action('rooms_srv', { op: 'hack' }), /Unbekannte/);
        await R.action('rooms_srv', { op: 'role', data: JSON.stringify({ server: 4, name: 'X', token: 'fremd' }) });
        assert.deepStrictEqual(sent[sent.length - 1], ['srv_role', { server: 4, name: 'X' }], 'Token aus der Oberfläche wird verworfen');
    });

    test('9.5: Live-Dienst – Raum-Abo nur mit Recht, Push nur an Abonnenten DIESES Kanals (nur IDs), Entzug wirft raus', async () => {
        const { createLive, boxOf } = require('../../nexus-live/live.js');
        const http = require('http');
        const SEC = 'z'.repeat(40);
        const toks = { ['1'.repeat(64)]: { box: boxOf(A), rooms: [1, 2] }, ['2'.repeat(64)]: { box: boxOf(C), rooms: [2] } };
        const L = createLive({ secret: SEC, auth: async () => { throw new Error('nein'); }, roomsAuth: async t => { const d = toks[t]; if (!d) throw new Error('abgelehnt'); return d; } });
        await new Promise(r => L.server.listen(0, '127.0.0.1', r));
        const port = L.server.address().port, url = 'ws://127.0.0.1:' + port + '/live/ws';
        const open = token => new Promise((ok, bad) => {
            const ws = new WebSocket(url), got = [];
            const c = { ws, got, next: (f, ms = 2000) => new Promise((y, n) => { const t0 = Date.now(); const iv = setInterval(() => { const h = got.find(f); if (h) { clearInterval(iv); y(h); } else if (Date.now() - t0 > ms) { clearInterval(iv); n(new Error('Zeit: ' + JSON.stringify(got))); } }, 10); }) };
            ws.onmessage = ev => got.push(JSON.parse(ev.data)); ws.onerror = () => {};
            ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', token, scope: 'rooms' })); ok(c); };
            setTimeout(() => bad(new Error('keine Verbindung')), 3000);
        });
        const push = body => new Promise(res => { const rq = http.request({ host: '127.0.0.1', port, path: '/live/room', method: 'POST', headers: { 'X-GhostNode-Live': SEC, 'Content-Type': 'application/json' } }, r => { let b = ''; r.on('data', d => { b += d; }); r.on('end', () => res([r.statusCode, b])); }); rq.end(JSON.stringify(body)); });
        const a = await open('1'.repeat(64)), c = await open('2'.repeat(64));
        try {
            await a.next(m => m.t === 'ready'); await c.next(m => m.t === 'ready');
            a.ws.send(JSON.stringify({ t: 'sub', room: 1 })); a.ws.send(JSON.stringify({ t: 'sub', room: 2 }));
            c.ws.send(JSON.stringify({ t: 'sub', room: 1 })); c.ws.send(JSON.stringify({ t: 'sub', room: 2 }));
            await a.next(m => m.t === 'subbed' && m.room === 2);
            assert.match((await c.next(m => m.t === 'error' && m.room === 1)).error, /Kein Zugriff/, 'kein Abo ohne Recht');
            await c.next(m => m.t === 'subbed' && m.room === 2);
            c.ws.send(JSON.stringify({ t: 'send', to: boxOf(A), msg: '{}' }));
            assert.match((await c.next(m => m.t === 'error' && /nur sub/.test(m.error))).error, /sub/, 'Raum-Verbindung sendet nichts');
            assert.strictEqual((await push({ room: 1, ev: 'new', id: 5 }))[0], 200);
            await a.next(m => m.t === 'room' && m.room === 1 && m.id === 5);
            await new Promise(r => setTimeout(r, 100));
            assert.ok(!c.got.some(m => m.t === 'room' && m.room === 1), 'kein Leck in einen fremden Kanal');
            assert.deepStrictEqual(Object.keys(a.got.find(m => m.t === 'room')).sort(), ['ev', 'id', 'room', 't'], 'nur IDs, kein Inhalt');
            await push({ room: 2, ev: 'revoked', id: 0, revoke: boxOf(C) });
            await c.next(m => m.t === 'room' && m.room === 2 && m.ev === 'revoked');
            await push({ room: 2, ev: 'new', id: 6 });
            await a.next(m => m.t === 'room' && m.room === 2 && m.id === 6);
            await new Promise(r => setTimeout(r, 100));
            assert.ok(!c.got.some(m => m.t === 'room' && m.id === 6), 'nach Entzug keine Meldungen mehr');
            const bad = await new Promise(res => { const rq = http.request({ host: '127.0.0.1', port, path: '/live/room', method: 'POST', headers: { 'X-GhostNode-Live': 'falsch' } }, r => res(r.statusCode)); rq.end('{}'); });
            assert.strictEqual(bad, 403, 'ohne Schlüssel keine Meldung');
        } finally { a.ws.close(); c.ws.close(); L.server.close(); }
    });

    test('9.5: Oberfläche – Klick auf eine Person im Kanal ruft NexusChat.openWith (sonst Profilfenster); Menüpunkt „Chaträume“, Tab-ID bleibt „feed“', () => {
        const fs = require('fs'), path = require('path'), vm = require('vm');
        const page = fs.readFileSync(path.join(__dirname, '../renderer/page.html'), 'utf8');
        assert.match(page, /data-tab="community" data-msub="feed"><span class="vx-pg"><img src="img\/pages\/gc-chatraeume\.svg" alt=""><\/span><em>Chaträume<\/em>/);
        assert.ok(page.indexOf('js/nexus-rooms.js') > 0 && page.indexOf('js/nexus-rooms.js') < page.indexOf('js/nexus-community.js'));
        const src = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-rooms.js'), 'utf8');
        assert.ok(!/\son[a-z]+=/.test(src.replace(/\/\/.*$/gm, '')), 'keine on…=-Handler (CSP)');
        const calls = [];
        const ctx = { window: { addEventListener() {} }, document: { addEventListener() {} }, console };
        ctx.window.NexusUI = { esc: s => String(s), api: async () => ({}), toast() {}, openUser: (id, tab) => calls.push(['openUser', id, tab]) };
        ctx.window.NexusChat = { openWith: id => calls.push(['openWith', id]) };
        vm.createContext(ctx); vm.runInContext(src, ctx);
        ctx.window.NexusRooms.person('usr_cccccccc-1111-2222-3333-444444444444');
        delete ctx.window.NexusChat;
        ctx.window.NexusRooms.person('usr_cccccccc-1111-2222-3333-444444444444');
        assert.deepStrictEqual(calls, [['openWith', 'usr_cccccccc-1111-2222-3333-444444444444'], ['openUser', 'usr_cccccccc-1111-2222-3333-444444444444', 'chat']]);
    });
};
