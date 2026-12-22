// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/* Härtung 🔒-Kanäle und Foto-Alben: Vertrauensliste, Meldungen, Doppelte, Schlüsselwechsel und -grenzen, Kürzen, Bild-Drehung, Sichern.
 * Nur Attrappen (Webseite im Speicher, 1:1-Versand = direkte Übergabe), Schlüssel nur für den Test, kein Netz. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = test => {
    const realNow = Date.now;
    const E = require('../backend/e2ee');
    const { RoomCrypt, reportPayload, devVerify, devSign } = require('../backend/roomcrypt');
    const { AlbumCrypt, stripImage, epochOf, kidOf } = require('../backend/albums');
    const { ChatTrust } = require('../backend/chattrust');
    const { Chat } = require('../backend/chat');
    const U = c => 'usr_' + c.repeat(8) + '-0000-4000-8000-000000000001';
    const A = U('a'), B = U('b'), C = U('c'), ROOM = 7, ALB = 5;
    const rk = () => crypto.randomBytes(32).toString('base64');
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const png = () => {
        const { crc32 } = require('../backend/tools');
        const ch = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([l, td, c]); };
        const h = Buffer.alloc(13); h.writeUInt32BE(1, 0); h.writeUInt32BE(1, 4); h[8] = 8; h[9] = 2;
        return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ch('IHDR', h), ch('IDAT', require('zlib').deflateSync(Buffer.from([0, 1, 2, 3]))), ch('IEND', Buffer.alloc(0))]);
    };

    /** Webseite im Speicher: 🔒-Kanal (wie rooms.php, Meldung mit Zeit-/Längen-/Signaturprüfung) und Album (wie albums.php) */
    function site(members) {
        const S = { members: new Set(members), devices: {}, rows: [], photos: [], blobs: {}, reports: [], gen: 1 };
        const ids = () => [...S.members].sort();
        const list = () => ids().map(v => ({ vrc_id: v, name: v.slice(4, 8), devices: (S.devices[v] || []).map(d => Object.assign({}, d)) }));
        const epoch = () => sha(ids().join(',')).slice(0, 32);
        const key = (who, dev) => ((S.devices[who] || []).find(x => x.device === dev) || {}).ik_sig;
        S.call = who => async (a, b) => {
            if (a === 'enc_members') return { room: ROOM, epoch: epoch(), members: list() };
            if (a === 'enc_post') { const row = { id: S.rows.length + 1, author: who, device: b.dev, mid: b.mid, env: b.env, created: Math.floor(realNow() / 1000), deleted: false }; S.rows.push(row); return { id: row.id, created: row.created }; }
            if (a === 'enc_history') return { items: S.rows.map(r => Object.assign({}, r)) };
            if (a === 'enc_report') {
                const row = S.rows.find(r => r.id === b.id);
                S.last = b;
                if (Math.abs(b.ts - row.created * 1000) > 86400000) throw new Error('Zeitstempel passt nicht zur Nachricht.');
                if (!devVerify(key(row.author, row.device), reportPayload(ROOM, row.mid, b.ts, b.text.slice(0, 4000)), b.rsig)) throw new Error('Signatur ungültig – die Meldung lässt sich nicht nachprüfen.');
                S.reports.push({ id: b.id, text: b.text, reason: b.reason }); return { ok: true, verified: true };
            }
            if (a === 'members') return { album: ALB, gen: S.gen, epoch: epochOf(ALB, S.gen, ids()), members: list() };
            if (a === 'put') { const id = S.photos.length + 1; S.photos.push({ id, pid: b.pid, kid: b.kid, author: who, device: b.dev, meta: b.meta, size: 1, created: Math.floor(Date.now() / 1000) }); S.blobs[id] = Buffer.from(b.ct, 'base64'); return { id }; }
            if (a === 'photos') return { album: { id: ALB }, items: S.photos.slice().reverse().map(r => Object.assign({}, r)), more: false, next: 0 };
            throw new Error('unbekannt ' + a);
        };
        return S;
    }
    /** Person mit Chat-Gerät; net = Zustellung der Steuernachrichten */
    function person(S, vrc, net) {
        const dev = E.newDevice(1); dev.id = E.deviceId(dev.idSig.pub);
        const store = {}, log = [], sent = [];
        S.devices[vrc] = (S.devices[vrc] || []).concat([{ device: dev.id, ik_sig: dev.idSig.pub }]);
        const chat = { me: () => ({ account: { vrc_id: vrc } }), key: k => k + ':' + vrc, get: (k, d) => k in store ? JSON.parse(store[k]) : d, put: (k, v) => { store[k] = JSON.stringify(v); }, device: async () => dev,
            keep: async () => { log.push('keep'); },
            sendPayload: async (to, p) => { log.push('send:' + p.t); sent.push([to, JSON.parse(JSON.stringify(p))]); const n = net[to]; if (!n) return; if (p.t === 'rkey') n.room.onKey(vrc, p); else await n.album.onPayload(vrc, JSON.parse(JSON.stringify(p))); },
            learn: async u => { new ChatTrust(chat).assess(u, S.devices[u] || []); } };
        const p = { vrc, dev, store, log, sent, chat, trust: new ChatTrust(chat), room: new RoomCrypt(chat, S.call(vrc)), album: new AlbumCrypt(chat, S.call(vrc), async (a, b) => S.blobs[b.photo]) };
        net[vrc] = p;
        return p;
    }
    const pair = () => { const S = site([A, C]), net = {}; return { S, net, a: person(S, A, net), c: person(S, C, net) }; };
    const texts = h => h.items.map(x => x.text);
    /** Nachricht von p mit beliebigem Zeitstempel / beliebiger Signatur bauen (verändertes Gerät der Gegenseite) */
    async function crafted(p, fn) {
        const now = Date.now;
        try { if (fn.at) Date.now = () => fn.at; return await p.room.send(ROOM, fn.body); } finally { Date.now = now; }
    }

    test('Räume/Alben 1: Signaturen zählen nur von Geräten der Vertrauensliste – abgelehnt/unbestätigt nicht, Pins Ehemaliger bleiben bis zum Widerruf', async () => {
        const { S, a, c } = pair();
        await a.room.send(ROOM, { text: 'hallo' }); await a.album.upload(ALB, png(), 'Bild');
        const verified = async () => [(await c.room.history(ROOM)).items[0].verified, (await c.album.photos(ALB)).items[0].verified];
        assert.deepStrictEqual(await verified(), [true, true]);
        S.members.delete(A); S.gen++;
        assert.deepStrictEqual(await verified(), [true, true], 'ehemaliges Mitglied: Pin gilt weiter');
        c.trust.decide(A, a.dev.id, false);
        assert.deepStrictEqual(await verified(), [false, false], 'widerrufen/abgelehnt');
        S.members.add(A); S.gen++;
        assert.deepStrictEqual(await verified(), [false, false], 'auch wenn der Server das Gerät führt');
        c.trust.patch(A, a.dev.id, p => { p.st = 'new'; });
        assert.deepStrictEqual(await verified(), [false, false], 'wartet auf Entscheidung');
    });
    test('Räume/Alben 2: schwache Ed25519-Punkte werden abgelehnt (Signatur und Sender-Schlüssel)', () => {
        const one = Buffer.alloc(32); one[0] = 1;
        const sig = Buffer.concat([one, Buffer.alloc(32)]).toString('base64');
        assert.strictEqual(devVerify(one.toString('base64'), 'irgendwas', sig), false);
        const { a } = pair();
        assert.strictEqual(a.room.onKey(C, { room: ROOM, sid: '0123456789abcdef', ck: rk(), sigPub: one.toString('base64') }), false);
    });
    test('Räume/Alben 3: Melden lässt sich nicht verhindern – Bearbeitung zählt, außerhalb der Regeln „nicht bestätigt“', async () => {
        const { S, a, c } = pair();
        const r = await a.room.send(ROOM, { text: 'harmlos' });
        await a.room.send(ROOM, { t: 'edit', ref: r.mid, text: 'beleidigend' });
        await c.room.history(ROOM);
        await c.room.report(ROOM, r.id, 'Grund');
        assert.strictEqual(S.reports[0].text, 'beleidigend');
        // Bearbeitung mit unbrauchbarer Zeit: die letzte prüfbare Fassung geht hinaus, der angezeigte Text steht beim Grund
        await crafted(a, { at: Date.now() - 3 * 86400000, body: { t: 'edit', ref: r.mid, text: 'noch schlimmer' } });
        const h = await c.room.history(ROOM);
        assert.deepStrictEqual([h.items[0].text, h.items[0].verified], ['noch schlimmer', false]);
        await c.room.report(ROOM, r.id, 'Grund');
        assert.strictEqual(S.reports[1].text, 'beleidigend');
        assert.match(S.reports[1].reason, /Nicht bestätigt.*noch schlimmer/);
        // nur eine Fassung, außerhalb der Regeln: trotzdem gesendet, als „nicht bestätigt“ gekennzeichnet
        const bad = await crafted(a, { at: Date.now() - 3 * 86400000, body: { text: 'alte Zeit' } });
        assert.strictEqual((await c.room.history(ROOM)).items.find(x => x.id === bad.id).verified, false);
        await assert.rejects(c.room.report(ROOM, bad.id, 'x'), /Nicht bestätigt/);
        assert.strictEqual(S.last.unverified, 1); assert.strictEqual(S.last.text, 'alte Zeit');
    });
    test('Räume/Alben 4: doppelte Zeilen und wiederholte Index-Werte werden verworfen', async () => {
        const { S, a, c } = pair();
        await a.room.send(ROOM, { text: 'einmal' }); await a.album.upload(ALB, png(), 'einmal');
        await c.room.history(ROOM); await c.album.photos(ALB);
        S.rows.push(Object.assign({}, S.rows[0]), Object.assign({}, S.rows[0], { id: 50 }));
        S.photos.push(Object.assign({}, S.photos[0]), Object.assign({}, S.photos[0], { id: 50 }));
        S.blobs[50] = S.blobs[1];
        assert.deepStrictEqual(texts(await c.room.history(ROOM)), ['einmal']);
        assert.deepStrictEqual((await c.album.photos(ALB)).items.map(x => x.id), [1]);
    });
    test('Räume/Alben 5: neue Geräte werden gemeldet und wechseln die Sendekette; abgelehntes Gerät ebenso', async () => {
        const { S, net, a, c } = pair();
        await a.room.send(ROOM, { text: '1' }); await a.album.upload(ALB, png(), '1'); await c.room.history(ROOM); await c.album.photos(ALB);
        const second = E.newDevice(1); S.devices[C].push({ device: E.deviceId(second.idSig.pub), ik_sig: second.idSig.pub });
        await a.room.send(ROOM, { text: '2' }); await a.album.upload(ALB, png(), '2');
        assert.notStrictEqual(S.rows[1].env.s, S.rows[0].env.s, 'neue Kette im Kanal');
        assert.notStrictEqual(S.photos[1].kid, S.photos[0].kid, 'neuer Album-Schlüssel');
        assert.deepStrictEqual((await a.room.history(ROOM)).new_devices, [C]);
        assert.deepStrictEqual((await a.album.photos(ALB)).new_devices, [C.slice(4, 8)]);
        S.members.add(B); S.gen++; person(S, B, net);
        assert.deepStrictEqual((await c.room.history(ROOM)).new_members, [B]);
        // Gerät abgelehnt: die Chat-Schicht verwirft alle eigenen Sende-Schlüssel
        const store = {}, chat = new Chat({ db: { setting: (k, d) => k in store ? store[k] : d, setSetting: (k, v) => { store[k] = String(v); } }, account: { current: () => ({ account: { vrc_id: A } }) } }, { encrypt: s => s, decrypt: s => s });
        chat.put(chat.key('rc_state'), { rooms: { 7: { my: { sid: 'x' }, peers: {}, cache: {} } } });
        chat.put(chat.key('al_state2'), { v: 2, albums: { 5: { keys: {}, mine: { kid: 'x' } } } });
        chat.regroup(C);
        assert.strictEqual(chat.get(chat.key('rc_state'), {}).rooms[7].my, null);
        assert.strictEqual(chat.get(chat.key('al_state2'), {}).albums[5].mine, null);
    });
    test('Räume/Alben 6: Schlüsselflut je Person ist begrenzt, fremde Schlüssel bleiben', () => {
        const { a } = pair(), sid = () => crypto.randomBytes(8).toString('hex');
        const key = room => ({ room, sid: sid(), ck: rk(), sigPub: E.newDevice(0).idSig.pub });
        const honest = key(ROOM); a.room.onKey(B, honest);
        for (let i = 0; i < 150; i++) a.room.onKey(C, key(ROOM));
        for (let i = 0; i < 700; i++) a.room.onKey(C, key(100 + i));
        const s = a.room.state(), from = Object.values(s.rooms).flatMap(r => Object.keys(r.peers)).filter(k => k.startsWith(C + '|'));
        assert.ok(from.length <= 600, 'insgesamt: ' + from.length);
        assert.ok(Object.keys(s.rooms[ROOM].peers).filter(k => k.startsWith(C + '|')).length <= 100);
        assert.ok(s.rooms[ROOM].peers[B + '|' + honest.sid]);
        assert.ok(Object.keys(s.rooms).length <= 610, 'keine leeren Kanäle ohne Ende');
        const al = { keys: {} };
        for (let i = 0; i < 900; i++) { const k = rk(); al.keys[kidOf(k)] = { k, from: C, at: i }; }
        a.album.trimKeys(al);
        assert.ok(Object.keys(al.keys).length <= 600);
    });
    test('Räume/Alben 7: akey in Stücken – höchstens 200 Schlüssel je Nachricht, viele Empfänger in Schüben, niemand fehlt', async () => {
        const many = Array.from({ length: 45 }, (_, i) => 'usr_' + String(i).padStart(8, '0') + '-0000-4000-8000-000000000001');
        const S = site([A].concat(many)), net = {}, a = person(S, A, net);
        for (const v of many) S.devices[v] = [{ device: 'f'.repeat(16), ik_sig: rk() }];
        a.album.pauseMs = 0;
        await a.album.upload(ALB, png(), '');
        const first = a.sent.length;
        assert.ok(first <= 20, 'erster Schub: ' + first);
        await a.album.flushing.get(ALB);
        assert.strictEqual(new Set(a.sent.map(x => x[0])).size, 45);
        const st = a.album.state();
        for (let i = 0; i < 450; i++) { const k = rk(); a.album.addKey(st, ALB, kidOf(k), k, A, true); }
        a.album.save(st); a.sent.length = 0;
        await a.album.ensure(ALB, true); await a.album.flushing.get(ALB);
        assert.ok(a.sent.every(x => x[1].keys.length <= 200), 'Stücke');
        assert.strictEqual(a.sent.filter(x => x[0] === many[0]).reduce((n, x) => n + x[1].keys.length, 0), 452);
        assert.strictEqual(new Set(a.sent.map(x => x[0])).size, 45);
    });
    test('Räume/Alben 8: beim Kürzen keine Emoji/Ersatzpaare zerschneiden', async () => {
        const { a, c } = pair();
        await a.room.send(ROOM, { text: 'T'.repeat(3999) + '🦊' });
        await a.room.send(ROOM, { text: 'T'.repeat(3996) + '👨‍👩‍👧' });
        const h = await c.room.history(ROOM);
        assert.deepStrictEqual(texts(h), ['T'.repeat(3999), 'T'.repeat(3996)]);
        await a.album.upload(ALB, png(), 'c'.repeat(499) + '🎉');
        assert.strictEqual((await c.album.photos(ALB)).items[0].cap, 'c'.repeat(499));
    });
    test('Räume/Alben 9: WebP-Unterblöcke der Animation werden bereinigt; gedrehte Bilder werden vor dem Hochladen aufgerichtet', async () => {
        const chunk = (t, d) => { const h = Buffer.alloc(8); h.write(t); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d, Buffer.alloc(d.length & 1)]); };
        const body = Buffer.concat([chunk('VP8X', Buffer.alloc(10)), chunk('ANMF', Buffer.concat([Buffer.alloc(16), chunk('VP8L', Buffer.from('bild')), chunk('EXIF', Buffer.from('GEHEIM'))]))]);
        const head = Buffer.alloc(12); head.write('RIFF'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8);
        const w = stripImage(Buffer.concat([head, body])).buf;
        assert.ok(!w.includes('GEHEIM') && w.includes('bild'));
        const IO = require('../renderer/js/nexus-imgorient');
        const tiff = Buffer.from('4d4d002a0000000800010112000300000001000600000000', 'hex'), app1 = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
        const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2]), app1, Buffer.from([0xff, 0xd9])]);
        assert.strictEqual(IO.orientation(new Uint8Array(jpg)), 6);
        assert.strictEqual(IO.orientation(new Uint8Array(png())), 1);
        const src = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-imgorient.js'), 'utf8'), calls = [];
        const win = { createImageBitmap: async (f, o) => { calls.push(o.imageOrientation); return { width: 3, height: 4 }; },
            document: { createElement: () => ({ getContext: () => ({ drawImage: () => calls.push('draw') }), toBlob(cb, type) { cb({ type, rotated: [this.width, this.height] }); } }) } };
        require('vm').runInNewContext(src, { window: win, Uint8Array, Promise, Error, String });
        const file = b => ({ type: 'image/jpeg', arrayBuffer: async () => new Uint8Array(b).buffer });
        assert.deepStrictEqual((await win.NexusImgOrient.upright(file(jpg))).rotated, [3, 4]);
        assert.deepStrictEqual(calls, ['from-image', 'draw']);
        const straight = file(png());
        assert.strictEqual(await win.NexusImgOrient.upright(straight), straight, 'ohne Drehung unverändert');
        assert.match(fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-albums.js'), 'utf8'), /NexusImgOrient\.upright\(file\)/);
    });
    test('Räume/Alben 10: nach einer eingespielten Sicherung neue Sendeschlüssel in Kanälen und Alben', async () => {
        const store = {}, chat = new Chat({ db: { setting: (k, d) => k in store ? store[k] : d, setSetting: (k, v) => { store[k] = String(v); } }, account: { current: () => ({ account: { vrc_id: A } }) } }, { encrypt: s => s, decrypt: s => s });
        chat.call = async () => ({ protos: [] }); chat.noSignal = true;
        await chat.device();
        chat.put(chat.key('rc_state'), { rooms: { 7: { my: { sid: 'x' }, peers: {}, cache: {} } } });
        chat.put(chat.key('al_state2'), { v: 2, albums: { 5: { keys: { k: 1 }, mine: { kid: 'x' } } } });
        store[chat.key('chat_restored')] = '1';
        await chat.device();
        assert.strictEqual(chat.get(chat.key('rc_state'), {}).rooms[7].my, null);
        assert.deepStrictEqual(chat.get(chat.key('al_state2'), {}).albums[5], { keys: { k: 1 }, mine: null });
    });
    test('Räume/Alben 11: Sendestände werden gesichert, bevor etwas das Gerät verlässt (keep erfasst auch Alben)', async () => {
        const { openDatabase } = require('../backend/db');
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'raeume-')), 'n.sqlite');
        const db = await openDatabase(file);
        db.save();
        db.setSetting('al_state2:' + A, 'stand-album'); db.setSetting('rc_state:' + A, 'stand-raum');
        await db.keep();
        const kept = fs.readFileSync(file + '.chat', 'utf8');
        assert.ok(kept.includes('stand-album') && kept.includes('stand-raum'));
        db.close();
        const { a } = pair();
        await a.room.send(ROOM, { text: 'x' });
        assert.ok(a.log.indexOf('keep') >= 0 && a.log.indexOf('keep') < a.log.indexOf('send:rkey'), a.log.join());
        a.log.length = 0;
        await a.album.upload(ALB, png(), '');
        assert.ok(a.log.indexOf('keep') >= 0 && a.log.indexOf('keep') < a.log.indexOf('send:akey'), a.log.join());
    });
};
