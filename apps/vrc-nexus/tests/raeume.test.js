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
    const { AlbumCrypt, stripImage, epochOf, kidOf, reportPayload: albumPayload } = require('../backend/albums');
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
        const list = () => ids().map(v => ({ vrc_id: v, name: v.slice(4, 8), devices: (S.devices[v] || []).filter(d => !d.hidden).map(d => Object.assign({}, d)) }));
        const epoch = () => sha(ids().join(',')).slice(0, 32);
        const key = (who, dev) => ((S.devices[who] || []).find(x => x.device === dev) || {}).ik_sig;
        /** Meldung prüfen wie die Webseite. S.unver = neue Fassung: Schlüssel notfalls aus ik_sig (passt zur Geräte-ID), Zeit und Länge entscheiden
         *  nicht, mit unverified wird auch Unprüfbares angenommen (Alben: ohne Bild). Sonst die bisherige Fassung. */
        const STAFF = ' Die gemeldete Person gehört selbst zum Team – sie sieht diese Meldung nicht. Wende dich in schweren Fällen bitte zusätzlich direkt an GhostNode.';
        const check = (b, row, text, payload) => {
            const own = key(row.author, row.device), k = own || (S.unver && b.ik_sig && E.deviceId(b.ik_sig) === row.device ? b.ik_sig : ''), late = Math.abs(b.ts - row.created * 1000) > 86400000;
            if (!S.unver && b.photo && !b.plain) throw new Error('Bild fehlt.');
            if (!S.unver && late) throw new Error('Zeitstempel passt nicht zur Nachricht.');
            const ok = (!b.photo || !!b.plain) && devVerify(k, payload(), b.rsig);
            if (!ok && !(S.unver && b.unverified)) throw new Error(late ? 'Zeitstempel passt nicht zur Nachricht.' : 'Signatur ungültig – die Meldung lässt sich nicht nachprüfen.');
            S.reports.push({ id: b.id || b.photo, text, reason: b.reason, verified: ok, plain: b.plain, category: b.category });
            return Object.assign({ ok: true, verified: ok, msg: (ok ? 'Gemeldet – die Signatur ist bestätigt.' : 'Gemeldet – als „nicht bestätigt“. Die Webseite konnte den Inhalt nicht prüfen; das Team sieht diesen Hinweis.') + (S.staff ? STAFF : '') }, S.unver ? { unverified: !ok } : {});
        };
        S.call = who => async (a, b) => {
            if (a === 'enc_members') return { room: ROOM, epoch: epoch(), members: list() };
            if (a === 'enc_post') { const row = { id: S.rows.length + 1, author: who, device: b.dev, mid: b.mid, env: b.env, created: Math.floor(realNow() / 1000), deleted: false }; S.rows.push(row); return { id: row.id, created: row.created }; }
            if (a === 'enc_history') return { items: S.rows.map(r => Object.assign({}, r)) };
            if (a === 'enc_report') {
                const row = S.rows.find(r => r.id === b.id);
                S.last = b;
                return check(b, row, b.text, () => reportPayload(ROOM, row.mid, b.ts, S.unver ? b.text : b.text.slice(0, 4000)));
            }
            if (a === 'report') { const row = S.photos.find(r => r.id === b.photo); S.last = b; return check(b, row, '', () => albumPayload(ALB, row.pid, b.ts, sha(Buffer.from(b.plain, 'base64')))); }
            if (a === 'photo') return { item: S.photos.find(r => r.id === b.photo) };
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
            sendPayload: async (to, p) => { if (chat.down && chat.down(to)) throw Object.assign(new Error('Zu viele Anfragen – kurz warten.'), { net: true }); log.push('send:' + p.t); chat.trust.assess(to, S.devices[to] || []); sent.push([to, JSON.parse(JSON.stringify(p))]); const n = net[to]; if (!n) return; if (p.t === 'rkey') n.room.onKey(vrc, p); else await n.album.onPayload(vrc, JSON.parse(JSON.stringify(p))); },
            learn: async u => { new ChatTrust(chat).assess(u, S.devices[u] || []); } };
        chat.trust = new ChatTrust(chat);
        const p = { vrc, dev, store, log, sent, chat, trust: chat.trust, room: new RoomCrypt(chat, S.call(vrc)), album: new AlbumCrypt(chat, S.call(vrc), async (a, b) => S.blobs[b.photo]) };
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
        const win = { Blob: class { constructor(p) { this.o = IO.orientation(p[0]); } }, createImageBitmap: async x => { calls.push(x.o); return { width: 3, height: 4 }; },
            document: { createElement: () => ({ getContext: () => ({ setTransform: (...m) => calls.push(m.join()), drawImage: () => calls.push('draw') }), toBlob(cb, type) { cb({ type, rotated: [this.width, this.height] }); } }) } };
        require('vm').runInNewContext(src, { window: win, Uint8Array, Promise, Error, String, Object, Math });
        const file = b => ({ type: 'image/jpeg', arrayBuffer: async () => new Uint8Array(b).buffer });
        assert.deepStrictEqual((await win.NexusImgOrient.upright(file(jpg))).rotated, [4, 3]);
        assert.deepStrictEqual(calls, [1, '0,1,-1,0,4,0', 'draw'], 'Angabe vor dem Dekodieren aufgehoben, genau einmal selbst gedreht (WebP dreht Chromium nicht)');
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

    // ---------- Prüfung vor der Veröffentlichung ----------
    const { ghmac, gKeys, gSign } = require('../backend/chat');
    /** verändertes Gerät eines Mitglieds: beliebiger Klartext in der eigenen Kette */
    async function rawRow(S, p, make) {
        await p.room.ensure(ROOM);
        const st = p.room.state(), my = st.rooms[ROOM].my, ck = Buffer.from(my.ck, 'base64'), aad = Buffer.from('nexus-room|' + ROOM + '|' + my.sid + '|' + my.idx), mid = crypto.randomBytes(8).toString('hex');
        const [key, iv] = gKeys(ghmac(ck, 1)), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad);
        const ct = Buffer.concat([c.update(JSON.stringify(make(mid))), c.final(), c.getAuthTag()]);
        const row = { id: S.rows.length + 1, author: p.vrc, device: p.dev.id, mid, env: { v: 1, s: my.sid, i: my.idx, c: ct.toString('base64'), sig: gSign(my.sigPriv, Buffer.concat([aad, ct])) }, created: Math.floor(Date.now() / 1000), deleted: false };
        my.ck = ghmac(ck, 2).toString('base64'); my.idx++; my.count++; p.room.save(st); S.rows.push(row);
        return row;
    }
    const body = (p, o) => mid => { const at = Date.now(), text = o.text || 'x'; return Object.assign({ t: 'msg', mid, at, text, dev: p.dev.id, rs: devSign(p.dev.idSig.priv, reportPayload(ROOM, mid, at, text)) }, o); };
    /** Bild mit beliebiger Geräte-Signatur */
    async function rawPhoto(S, p, rs) {
        await p.album.upload(ALB, png(), '');
        const row = S.photos[S.photos.length - 1], k = p.album.state().albums[ALB].keys[row.kid].k, meta = p.album.openMeta(p.album.state(), ALB, row).meta;
        const o = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(k, 'base64'), Buffer.from(row.pid, 'hex'), Buffer.from('nexus-album2-meta|' + ALB), 44)), c = crypto.createCipheriv('aes-256-gcm', o.subarray(0, 32), o.subarray(32));
        c.setAAD(Buffer.from('nexus-album2|' + ALB + '|' + row.kid + '|' + row.pid + '|meta'));
        row.meta = Buffer.concat([c.update(JSON.stringify(Object.assign({}, meta, { rs }))), c.final(), c.getAuthTag()]).toString('base64');
        return row;
    }
    const WRONG = Buffer.alloc(64, 7).toString('base64');

    test('Räume/Alben 12: unbrauchbarer Inhalt einer Nachricht stört die anderen nicht; Reaktionen sind kurz und werden als Text angezeigt', async () => {
        for (const e of [null, '__proto__', 'constructor', '<img src=x>'.repeat(9), { a: 1 }]) {
            const { S, a, c } = pair(), r = await a.room.send(ROOM, { text: 'hallo' });
            await rawRow(S, a, e === null ? () => null : body(a, { t: 'react', ref: r.mid, emoji: e }));
            const h = await c.room.history(ROOM);
            assert.strictEqual(h.items[0].text, 'hallo', String(e));
            assert.ok(Object.keys(h.items[0].reacts).every(k => k.length <= 8));
        }
        // auch unsinnige Angaben zur Autorin/zum Autor halten die Listen nicht auf
        const { S, a, c } = pair(); await a.room.send(ROOM, { text: 'hallo' }); await a.album.upload(ALB, png(), 'bild');
        S.rows.push(Object.assign({}, S.rows[0], { id: 2, author: '__proto__' })); S.photos.push(Object.assign({}, S.photos[0], { id: 2, pid: 'f'.repeat(32), author: '__proto__' }), Object.assign({}, S.photos[0], { id: 3, pid: 'e'.repeat(32), kid: 'a'.repeat(16), author: '__proto__' }));
        assert.strictEqual((await c.room.history(ROOM)).items[0].verified, true); assert.strictEqual((await c.album.photos(ALB)).items.find(x => x.id === 1).verified, true);
        const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-rooms.js'), 'utf8');
        assert.ok(!/'">' \+ e \+ '/.test(ui) && /'">' \+ esc\(e\) \+ ' <b>'/.test(ui), 'Reaktion wird maskiert');
    });
    test('Räume/Alben 13: Melden geht auch ohne gültige Signatur und nach dem Austritt – ehrlich als „nicht bestätigt“; bisherige Webseite bleibt verständlich', async () => {
        for (const unver of [true, false]) for (const rs of ['', WRONG]) for (const left of [false, true]) {
            const { S, a, c } = pair(); S.unver = unver;
            const row = await rawRow(S, a, body(a, { text: 'böse', rs })), ph = await rawPhoto(S, a, rs);
            assert.strictEqual((await c.room.history(ROOM)).items[0].verified, false);
            assert.strictEqual((await c.album.photos(ALB)).items[0].verified, false);
            if (left) { S.members.delete(A); S.gen++; S.devices[A] = []; }
            for (const go of [() => c.room.report(ROOM, row.id, 'Grund'), () => c.album.report(ALB, ph.id, 'Grund')]) {
                if (!unver) { await assert.rejects(go(), /Nicht bestätigt: Die Webseite/); continue; }
                const d = await go();
                assert.strictEqual(d.verified, false); assert.match(d.msg, /nicht bestätigt/);
            }
            assert.deepStrictEqual(S.reports.map(x => x.verified), unver ? [false, false] : []);
            if (unver) assert.strictEqual(S.reports[0].text, 'böse');
        }
        // gültig signiert: bestätigt, auch wenn die Person inzwischen weg ist – und ohne das Feld unverified
        const { S, a, c } = pair(), r = await a.room.send(ROOM, { text: 'echt' }), p = await a.album.upload(ALB, png(), '');
        await c.room.history(ROOM); S.members.delete(A); S.gen++;
        for (const d of [await c.room.report(ROOM, r.id, 'g'), await c.album.report(ALB, p.id, 'g')]) assert.ok(d.verified && /bestätigt\.$/.test(d.msg));
        assert.strictEqual(S.last.unverified, undefined);
        // Gerät beim Server abgemeldet: der gemerkte öffentliche Schlüssel geht mit – die Webseite kann trotzdem prüfen; die bisherige nimmt es nicht an
        S.devices[A] = [];
        for (const go of [() => c.room.report(ROOM, r.id, 'g'), () => c.album.report(ALB, p.id, 'g')]) {
            S.unver = false; await assert.rejects(go(), /Nicht bestätigt: Die Webseite/);
            S.unver = true; assert.strictEqual((await go()).verified, true);
            assert.strictEqual(S.last.ik_sig, a.dev.idSig.pub);
        }
    });
    test('Räume/Alben 13b: ganzer signierter Text und jede signierte Zeit gehen zur Prüfung; unbestätigte Album-Meldung ohne Bild; Kategorie; Zusatzsatz bleibt', async () => {
        const { S, a, c } = pair(); S.unver = true; S.staff = true;
        const long = await rawRow(S, a, body(a, { text: 'L'.repeat(4000) + '🦊 mehr als die Anzeige' })), late = await crafted(a, { at: Date.now() - 3 * 86400000, body: { text: 'alte Zeit' } });
        const h = await c.room.history(ROOM);
        assert.ok(h.items.every(x => x.verified === false) && h.items[0].text.length === 4000);
        for (const id of [long.id, late.id]) assert.strictEqual((await c.room.report(ROOM, id, 'g')).verified, true);
        assert.match(S.reports[0].text, /mehr als die Anzeige$/);
        const ph = await rawPhoto(S, a, WRONG), d = await c.album.report(ALB, ph.id, 'Möglicherweise minderjährig', 'minor');
        assert.deepStrictEqual([d.verified, S.last.plain, S.last.category, S.last.reason], [false, undefined, 'minor', 'Möglicherweise minderjährig']);
        assert.match(d.msg, /nicht bestätigt.*gehört selbst zum Team/);
        await c.room.report(ROOM, late.id, 'g', 'quatsch'); assert.ok(!('category' in S.last));
        // ältere prüfbare Fassung: eigener Text, Zusatz der Webseite bleibt
        const r = await a.room.send(ROOM, { text: 'harmlos' }); await rawRow(S, a, body(a, { t: 'edit', ref: r.mid, text: 'böse', rs: WRONG })); await c.room.history(ROOM);
        assert.match((await c.room.report(ROOM, r.id, 'g')).msg, /^Gemeldet: die letzte Fassung.*gehört selbst zum Team/);
        // Warteschlange: Kennzeichen anfordern, sonst nichts Neues mitschicken
        const { Rooms } = require('../backend/rooms'), sent = [], R = new Rooms({ comm: { call: async (x, b) => { sent.push([x, JSON.parse(JSON.stringify(b))]); return {}; } } }, { timers: false });
        await R.action('rooms_mod', { room: 7, do: 'queue' }); await R.action('rooms_mod', { room: 7, do: 'report_done', report: 3 });
        assert.strictEqual(sent[0][1].unverified, 1); assert.ok(!('unverified' in sent[1][1]));
    });
    test('Räume/Alben 13c: gemeldetes Bild – nur Bildformate, nie zwischengespeichert, bei Panik nichts, Ablehnung der Webseite als Text', async () => {
        const { Albums } = require('../backend/albums'); let panic = false, calls = 0, answer = async () => png();
        const A1 = new Albums({ nsfw: { panicActive: () => panic } }); A1.bin = async (x, b) => { calls++; assert.deepStrictEqual([x, b], ['report_image', { id: 5 }]); return answer(); };
        const ok = await A1.reportImage('5');
        assert.deepStrictEqual([ok.status, ok.headers['Content-Type'], ok.headers['Cache-Control']], [200, 'image/png', 'no-store']);
        answer = async () => Buffer.from('<html>'); assert.strictEqual((await A1.reportImage('5')).status, 403);
        answer = async () => { throw new Error('Gemeldete Bilder darf nur ansehen, wer …'); };
        assert.match(JSON.parse((await A1.reportImage('5')).body).error, /Gemeldete Bilder/);
        panic = true; const n = calls; assert.strictEqual((await A1.reportImage('5')).status, 404); assert.strictEqual((await A1.reportImage('../x')).status, 404); assert.strictEqual(calls, n);
    });
    test('Räume/Alben 13d: gemeldetes Bild kommt von der Webseite mit seinem Bildtyp, Chiffretext nur als octet-stream', async () => {
        const { Albums } = require('../backend/albums'), realFetch = globalThis.fetch; let type = 'image/png', status = 200, body = png();
        globalThis.fetch = async () => ({ ok: status === 200, status, headers: { get: () => type }, arrayBuffer: async () => body, json: async () => JSON.parse(body) });
        try {
            const A1 = new Albums({ comm: { auth: () => ({ token: 't' }) } }), r = await A1.reportImage('5');
            assert.deepStrictEqual([r.status, r.headers['Content-Type'], Buffer.compare(r.body, png())], [200, 'image/png', 0]);
            type = 'application/octet-stream'; assert.strictEqual((await A1.reportImage('5')).status, 200);
            type = 'text/html; charset=utf-8'; body = Buffer.from('{}'); assert.strictEqual((await A1.reportImage('5')).status, 403);
            type = 'image/png'; await assert.rejects(A1.bin('get', { album: 1, photo: 1 }));
            type = 'application/json'; status = 400; body = Buffer.from(JSON.stringify({ error: 'Beweisbild nicht mehr vorhanden.' })); assert.match(JSON.parse((await A1.reportImage('5')).body).error, /Beweisbild/);
        } finally { globalThis.fetch = realFetch; }
    });
    test('Räume/Alben 14: gemeldet wird eine ältere, prüfbare Fassung → die Rückmeldung sagt das', async () => {
        const { S, a, c } = pair(), r = await a.room.send(ROOM, { text: 'harmlos' });
        await rawRow(S, a, body(a, { t: 'edit', ref: r.mid, text: 'böse', rs: WRONG }));
        await c.room.history(ROOM);
        const d = await c.room.report(ROOM, r.id, 'Grund');
        assert.match(d.msg, /letzte Fassung.*nicht bestätigt/); assert.match(S.reports[0].reason, /böse/); assert.strictEqual(S.reports[0].text, 'harmlos');
    });
    test('Räume/Alben 15: Gerät nur in der Chat-Liste, nicht in der Mitgliederliste → trotzdem „neues Gerät“', async () => {
        const { S, a } = pair();
        await a.room.send(ROOM, { text: '1' }); await a.album.upload(ALB, png(), ''); await a.room.history(ROOM); await a.album.photos(ALB);
        const d = E.newDevice(1); S.devices[C].push({ device: E.deviceId(d.idSig.pub), ik_sig: d.idSig.pub, hidden: true });
        await a.room.ensure(ROOM, true); await a.album.ensure(ALB, true);
        assert.deepStrictEqual((await a.room.history(ROOM)).new_devices, [C]);
        assert.deepStrictEqual((await a.album.photos(ALB)).new_devices, [C.slice(4, 8)]);
    });
    test('Räume/Alben 16: vor dem Update gelesene Nachrichten lassen sich nicht unter neuer Nummer wiederholen', async () => {
        const { S, a, c } = pair();
        await a.room.send(ROOM, { text: 'alt' }); await c.room.history(ROOM);
        const s = c.room.state(); delete s.rooms[ROOM].seen; delete s.rooms[ROOM].sentBy; c.room.save(s);
        S.rows.push(Object.assign({}, S.rows[0], { id: 77 }));
        assert.deepStrictEqual(texts(await c.room.history(ROOM)), ['alt']);
    });
    test('Räume/Alben 17: Netzfehler beim Verteilen → Schlüssel kommt nach; Schlüsselwechsel während der Verteilung lässt niemanden aus', async () => {
        const { a, c } = pair(); let off = true;
        a.chat.down = () => off; a.room.pauseMs = a.album.pauseMs = 5;
        await a.room.send(ROOM, { text: '1' }); await a.album.upload(ALB, png(), '');
        assert.ok((await c.room.history(ROOM)).items[0].pending);
        off = false; await Promise.all([a.room.flushing.get(ROOM), a.album.flushing.get(ALB)]);
        assert.strictEqual((await c.room.history(ROOM)).items[0].text, '1'); assert.ok(!(await c.album.photos(ALB, { noRequest: true })).items[0].pending);
        // drei Fehler in Folge → nicht alle einzeln durchprobieren
        const many = Array.from({ length: 45 }, (_, i) => 'usr_' + String(i).padStart(8, '0') + '-0000-4000-8000-000000000001'), S = site([A].concat(many)), b = person(S, A, {});
        for (const v of many) { const d = E.newDevice(0); S.devices[v] = [{ device: E.deviceId(d.idSig.pub), ik_sig: d.idSig.pub }]; }
        let tries = 0; b.chat.down = () => { tries++; return true; }; b.room.pauseMs = b.album.pauseMs = 5;
        await b.room.ensure(ROOM); assert.strictEqual(tries, 3);
        b.chat.down = null; await b.room.flushing.get(ROOM);
        assert.strictEqual(new Set(b.sent.map(x => x[0])).size, 45);
        // Mitglied geht, während der Hintergrund noch verteilt
        await b.album.upload(ALB, png(), ''); S.members.delete(many[44]); S.gen++;
        await b.album.upload(ALB, png(), ''); await b.album.flushing.get(ALB);
        const kid = b.album.state().albums[ALB].mine.kid, got = new Set(b.sent.filter(x => x[1].t === 'akey' && x[1].keys[0].kid === kid).map(x => x[0]));
        assert.ok(got.size === 44 && !got.has(many[44]), 'erreicht: ' + got.size);
    });
    test('Räume/Alben 17b: Gerät eines Mitglieds hat neu begonnen (Sicherung eingespielt) → bekommt den laufenden Kanal-Schlüssel noch einmal, Ausgetretene nie', async () => {
        const { S, a, c } = pair(); a.room.pauseMs = 5;
        await a.room.send(ROOM, { text: '1' }); const st = c.room.state(); st.rooms = {}; c.room.save(st);
        assert.ok((await c.room.history(ROOM)).items[0].pending);
        await Promise.all([a.room.again(C), a.room.again(C), a.room.again(B)]);   // vorgemerkt wird unter der Sende-Sperre
        await a.room.flushing.get(ROOM);
        assert.strictEqual((await c.room.history(ROOM)).items[0].text, '1');
        assert.deepStrictEqual(a.sent.filter(x => x[1].t === 'rkey').map(x => x[0]), [C, C], 'einmal nachgeschickt, Fremde bekommen nichts');
        a.room.againMs = 0; const queued = a.room.again(C); S.members.delete(C); S.gen++; await queued; await a.room.flushing.get(ROOM);
        assert.strictEqual(a.sent.filter(x => x[1].t === 'rkey').length, 2, 'nach dem Austritt nichts mehr');
        assert.match(fs.readFileSync(path.join(__dirname, '../backend/chat.js'), 'utf8'), /pin\.st === 'ok' && .*rooms\.crypt\.again\(who\)/);
    });
    test('Räume/Alben 17c: kurz dabei gewesen → bekommt den Schlüssel der alten, nach dem Austritt wieder gültigen Kette nie', async () => {
        const S = site([A, B]), net = {}, a = person(S, A, net), b = person(S, B, net), c = person(S, C, net), rk1 = p => p.sent.filter(x => x[1].t === 'rkey').map(x => x[0]);
        a.room.againMs = 0; a.room.pauseMs = 1e6;
        await a.room.send(ROOM, { text: '1' });
        S.members.add(C); await a.room.history(ROOM); a.room.again(C); S.members.delete(C); await a.room.history(ROOM);
        await a.room.send(ROOM, { text: '2' });
        assert.strictEqual(S.rows[1].env.s, S.rows[0].env.s, 'gleiche Kette'); assert.deepStrictEqual(rk1(a), [B]);
        assert.ok(!Object.keys((c.room.state().rooms[ROOM] || { peers: {} }).peers).length);
        // steht jemand trotzdem auf der Merkliste: beim Verschicken gegen die gerade geholte Liste und die Empfänger der Kette geprüft und gestrichen
        let s = a.room.state(); s.rooms[ROOM].my.todo = [C]; a.room.save(s);
        await a.room.send(ROOM, { text: '3' }); assert.deepStrictEqual([rk1(a), a.room.state().rooms[ROOM].my.todo], [[B], []]);
        s = a.room.state(); s.rooms[ROOM].my.todo = [C]; s.rooms[ROOM].my.to.push(C); a.room.save(s);
        await a.room.send(ROOM, { text: '4' }); assert.deepStrictEqual([rk1(a), a.room.state().rooms[ROOM].my.todo], [[B], []]);
        // Kette einer älteren Fassung (ohne Empfänger-Liste): nichts nachreichen, neue Kette
        s = a.room.state(); delete s.rooms[ROOM].my.to; a.room.save(s); a.room.again(B); assert.deepStrictEqual(a.room.state().rooms[ROOM].my.todo, []);
        await a.room.send(ROOM, { text: '5' }); assert.notStrictEqual(S.rows[4].env.s, S.rows[3].env.s); assert.deepStrictEqual(a.room.state().rooms[ROOM].my.to, [B]);
        assert.deepStrictEqual(texts(await b.room.history(ROOM)), ['1', '2', '3', '4', '5']);
    });
    test('Räume/Alben 17d: fehlender oder zu kurzer Schlüssel wird in Gruppen, Kanälen und Alben nie als leerer Schlüssel benutzt', async () => {
        const { ghmac, gKeys } = require('../backend/chat'), { keyAt } = require('../backend/roomcrypt');
        for (const k of [Buffer.alloc(0), Buffer.alloc(31), '', undefined, null]) { assert.throws(() => ghmac(k, 1), /fehlt/); assert.throws(() => gKeys(k), /fehlt/); }
        for (const ck0 of ['', 'AAAA']) assert.throws(() => keyAt({ ck0, idx0: 0 }, 0), /fehlt/);
        const { S, a, c } = pair();
        await a.room.send(ROOM, { text: '1' }); await a.album.upload(ALB, png(), '');
        const s = c.room.state(); for (const p of Object.values(s.rooms[ROOM].peers)) p.ck0 = ''; c.room.save(s);
        assert.ok((await c.room.history(ROOM)).items[0].broken);
        assert.strictEqual(c.album.addKey(c.album.state(), ALB, kidOf(''), '', A), false);
        const t = c.album.state(); for (const k of Object.values(t.albums[ALB].keys)) k.k = ''; c.album.save(t);
        assert.ok((await c.album.photos(ALB)).items[0].broken); await assert.rejects(c.album.image(ALB, S.photos[0].id));
    });
    test('Räume/Alben 18: ältere IDs mit Großbuchstaben lesen eigene Nachrichten; halbe Zeichen älterer Fassungen erscheinen nicht', async () => {
        const X = 'Ab12Cd34Ef', S = site([A, X]), net = {}, x = person(S, X, net), a = person(S, A, net);
        await x.room.send(ROOM, { text: 'ich' });
        const s = x.room.state(); s.rooms[ROOM].cache = {}; x.room.save(s);
        assert.strictEqual((await x.room.history(ROOM)).items[0].text, 'ich');
        await rawRow(S, a, body(a, { text: 'T'.repeat(3999) + '\ud83e' }));
        const m = (await x.room.history(ROOM)).items[1];
        assert.deepStrictEqual([m.text.length, m.verified], [3999, true]);
    });
    test('Räume/Alben 19: Hinweise nennen den Grund (kein Privat-Chat / Entscheidung offen) und sind übersetzt', async () => {
        const { memberHints } = require('../backend/roomcrypt');
        const l = memberHints({ skipped: [A, B, C], held: [C] }, 'können noch nicht mitlesen').concat(memberHints({ skipped: [A, C], held: [C] }, 'sehen es erst später'));
        assert.strictEqual(l.length, 4); assert.deepStrictEqual(memberHints({ skipped: [], held: [] }, 'x'), []);
        const w = {}; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/js/i18n-dict.js'), 'utf8'), { window: w });
        for (const lang of ['en', 'fr', 'ja']) for (const t of l.map(x => x.replace(/\d+/g, '#')).concat(['Nicht bestätigt', 'Der Inhalt stammt von der meldenden Person und kann gefälscht sein.', 'Gemeldet: die letzte Fassung mit gültiger Signatur. Der angezeigte Text steht als „nicht bestätigt“ dabei.'])) assert.ok(w.NexusDict[lang][t], lang + ': ' + t);
    });
};
