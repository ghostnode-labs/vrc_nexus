'use strict';
/* 9.9 – 📸 Foto-Alben (backend/albums.js: Ende-zu-Ende, EXIF entfernen, Schlüsselwechsel, Melden) und Erinnerungen & Treffen (backend/memories.js).
 * Nur Attrappen: Webseite = Mock im Speicher (Mitglieder, Epoche, nur Chiffretext), Chat-Zustellung = direkte Übergabe der Steuernachricht,
 * Geräteschlüssel echt aus e2ee.js. Keine echten Konten, kein Netz. */
const assert = require('assert');
const crypto = require('crypto');
const os = require('os');

const A = 'usr_aaaaaaaa-1111-2222-3333-444444444444', C = 'usr_cccccccc-1111-2222-3333-444444444444', D = 'usr_dddddddd-1111-2222-3333-444444444444';
const E2 = 'usr_eeeeeeee-1111-2222-3333-444444444444', X = 'usr_ffffffff-1111-2222-3333-444444444444';
const ALB = 5;

/** PNG mit VRChat-typischen Text-Blöcken (Welt/Spieler), eXIf, tIME und angehängten Daten */
function pngWithMeta() {
    const zlib = require('zlib');
    const { crc32 } = require('../backend/tools');
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('tEXt', Buffer.from('Description\0GEHEIM Welt Lofi mit Mira GPS 52.5,13.4')),
        chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<vrc:Author>GEHEIM</vrc:Author>')), chunk('eXIf', Buffer.from('MM\0*GEHEIMGPS')), chunk('pHYs', Buffer.alloc(9)),
        chunk('IDAT', zlib.deflateSync(raw)), chunk('tIME', Buffer.alloc(7)), chunk('IEND', Buffer.alloc(0)), Buffer.from('ANGEHAENGT-GEHEIM')]);
}
/** JPEG-Gerüst mit APP0 (JFIF), APP1 (Exif+GPS), COM, APP13, Bildsegmenten, Scan-Daten mit FF00 + RST und Daten nach EOI */
function jpegWithMeta() {
    const seg = (m, data) => { const l = Buffer.alloc(2); l.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, data]); };
    return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), seg(0xe1, Buffer.from('Exif\0\0GEHEIM-GPS-52.5', 'latin1')),
        seg(0xfe, Buffer.from('GEHEIM Kommentar')), seg(0xed, Buffer.from('Photoshop 3.0\0GEHEIM')), seg(0xdb, Buffer.alloc(65, 1)), seg(0xc0, Buffer.from([8, 0, 2, 0, 2, 1, 1, 0x11, 0])),
        seg(0xc4, Buffer.alloc(20, 2)), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), Buffer.from([0xff, 0xd9]), Buffer.from('NACH-EOI-GEHEIM')]);
}
function webpWithMeta() {
    const ch = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32LE(data.length); return Buffer.concat([Buffer.from(type, 'latin1'), l, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
    const vp8x = Buffer.alloc(10); vp8x[0] = 0x0c | 0x10;   // EXIF + XMP + Alpha
    const body = Buffer.concat([ch('VP8X', vp8x), ch('VP8L', Buffer.from([0x2f, 1, 2, 3, 4])), ch('EXIF', Buffer.from('GEHEIM-EXIF')), ch('XMP ', Buffer.from('<x>GEHEIM</x>'))]);
    const h = Buffer.alloc(12); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(4 + body.length, 4); h.write('WEBP', 8, 'latin1');
    return Buffer.concat([h, body]);
}

module.exports = test => {
    const E = require('../backend/e2ee');
    const { AlbumCrypt, stripImage, reportPayload } = require('../backend/albums');
    const { devVerify } = require('../backend/roomcrypt');

    /** Attrappe von nexusalbum.php: Mitglieder + Epoche (inkl. Zähler), nur Chiffretext, Melden mit Signaturprüfung */
    function mockSite() {
        const S = { members: new Set(), gen: 0, devices: {}, rows: [], blobs: {}, reports: [] };
        const ids = () => [...S.members].sort();
        const epoch = () => crypto.createHash('sha256').update(S.gen + '|' + ids().join(',')).digest('hex').slice(0, 32);
        S.remove = v => { S.members.delete(v); S.gen++; };
        S.call = who => async (a, b) => {
            if (!S.members.has(who)) throw new Error('Nur für Mitglieder dieses Albums.');
            if (a === 'members') return { album: ALB, epoch: epoch(), members: ids().map(v => ({ vrc_id: v, name: v.slice(4, 8), devices: S.devices[v] || [] })) };
            if (a === 'put') {
                if (b.epoch !== epoch()) throw new Error('Mitglieder haben sich geändert – neue Schlüssel nötig (epoch).');
                const id = S.rows.length + 1;
                S.rows.push({ id, pid: b.pid, kid: b.kid, author: who, device: b.dev, meta: b.meta, size: Buffer.from(b.ct, 'base64').length, created: Math.floor(Date.now() / 1000) });
                S.blobs[id] = Buffer.from(b.ct, 'base64');
                return { ok: true, id };
            }
            if (a === 'photos') return { album: { id: ALB }, items: S.rows.slice().reverse().map(r => Object.assign({}, r)) };
            if (a === 'report') {
                const row = S.rows.find(r => r.id === b.photo), d = (S.devices[row.author] || []).find(x => x.device === row.device);
                const h = crypto.createHash('sha256').update(Buffer.from(b.plain, 'base64')).digest('hex');
                if (!d || !devVerify(d.ik_sig, reportPayload(ALB, row.pid, b.ts, h), b.rsig)) throw new Error('Signatur ungültig');
                S.reports.push({ photo: b.photo, sha: h }); return { ok: true, verified: true };
            }
            throw new Error('unbekannt ' + a);
        };
        S.bin = who => async (a, b) => { if (!S.members.has(who)) throw new Error('Nur für Mitglieder dieses Albums.'); return Buffer.from(S.blobs[b.photo]); };
        return S;
    }
    /** Person mit Chat-Gerät; 1:1-Zustellung der Steuernachrichten = direkte Übergabe (Attrappe der E2E-Sitzung) */
    function person(S, vrc, net, withChat = true) {
        const dev = E.newDevice(1); dev.id = E.deviceId(dev.idSig.pub);
        const store = {};
        if (withChat) S.devices[vrc] = [{ device: dev.id, ik_sig: dev.idSig.pub }];
        const sent = [];
        const chat = { me: () => ({ account: { vrc_id: vrc } }), key: k => k + ':' + vrc, get: (k, d) => k in store ? JSON.parse(store[k]) : d, put: (k, v) => { store[k] = JSON.stringify(v); }, device: async () => dev,
            sendPayload: async (u, p) => { sent.push([u, p]); if (!net[u] || !net[u].chat) throw new Error('kein Chat'); await net[u].crypt.onPayload(vrc, JSON.parse(JSON.stringify(p))); } };
        const p = { vrc, dev, store, sent, chat: withChat, crypt: new AlbumCrypt(chat, S.call(vrc), S.bin(vrc)) };
        net[vrc] = p;
        return p;
    }
    const settle = () => new Promise(r => setTimeout(r, 20));

    test('9.9 📸 EXIF/GPS/Text entfernen vor dem Verschlüsseln (PNG, JPEG, WebP), andere Formate abgelehnt', () => {
        const p = stripImage(pngWithMeta());
        assert.strictEqual(p.mime, 'image/png');
        assert.ok(!p.buf.includes('GEHEIM'), 'PNG: tEXt/iTXt/eXIf und angehängte Daten weg');
        assert.ok(p.buf.includes('IDAT') && p.buf.includes('pHYs') && p.buf.includes('IEND') && !p.buf.includes('tIME'), 'PNG: Bilddaten bleiben');
        const zlib = require('zlib'); const i = p.buf.indexOf('IDAT'); const len = p.buf.readUInt32BE(i - 4);
        assert.strictEqual(zlib.inflateSync(p.buf.subarray(i + 4, i + 4 + len)).length, 14, 'PNG: Pixel unverändert');
        const j = stripImage(jpegWithMeta());
        assert.strictEqual(j.mime, 'image/jpeg');
        assert.ok(!j.buf.includes('GEHEIM') && !j.buf.includes('Exif'), 'JPEG: APP1/COM/APP13 und Daten nach EOI weg');
        assert.ok(j.buf.includes('JFIF') && j.buf.includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd9])), 'JPEG: JFIF + Scan-Daten (FF00, RST) unverändert');
        const w = stripImage(webpWithMeta());
        assert.ok(!w.buf.includes('GEHEIM') && !w.buf.includes('EXIF') && w.buf.includes('VP8L'), 'WebP: EXIF/XMP weg');
        assert.strictEqual(w.buf[20] & 0x0c, 0, 'WebP: Kennzeichen im VP8X gelöscht'); assert.strictEqual(w.buf[20] & 0x10, 0x10, 'Alpha bleibt');
        assert.strictEqual(w.buf.readUInt32LE(4), w.buf.length - 8, 'WebP: RIFF-Größe stimmt');
        assert.throws(() => stripImage(Buffer.from('GIF89a........')), /Nur PNG, JPEG oder WebP/);
        assert.throws(() => stripImage(Buffer.from('<svg></svg>')), /Nur PNG/);
    });

    test('9.9 📸 Album – Rundreise: Mitglied liest, Server und Nicht-Mitglied nicht, Signatur geprüft', async () => {
        const S = mockSite(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net), d = person(S, D, net);
        const img = pngWithMeta();
        const up = await a.crypt.upload(ALB, img, 'Sommerfest 🎉');
        const stripped = stripImage(img).buf;
        assert.strictEqual(S.blobs[up.id].length, stripped.length + 16, 'nur Chiffretext (+ GCM-Tag) beim Server');
        assert.ok(!S.blobs[up.id].includes('IHDR') && !JSON.stringify(S.rows).includes('Sommerfest') && !JSON.stringify(S.rows).includes('image/png'), 'Server sieht weder Bild noch Bildunterschrift noch Art');
        assert.ok(a.sent.some(([u, p]) => u === C && p.t === 'akey'), 'Album-Schlüssel ging per 1:1-E2E an das Mitglied');
        assert.ok(!a.sent.some(([u]) => u === D), 'nie an Nicht-Mitglieder');
        const l = await c.crypt.photos(ALB);
        assert.deepStrictEqual([l.items[0].cap, l.items[0].mime, l.items[0].verified], ['Sommerfest 🎉', 'image/png', true]);
        const r = await c.crypt.image(ALB, up.id);
        assert.ok(r.body.equals(stripped), 'Mitglied erhält genau das bereinigte Bild');
        assert.ok(!r.body.includes('GEHEIM'), 'ohne Metadaten');
        // Nicht-Mitglied: kein Schlüssel, selbst mit dem Chiffretext nichts
        const row = S.rows[0];
        assert.strictEqual(d.crypt.tryOpen(d.crypt.state(), ALB, row, 'photo', S.blobs[up.id]), null, 'Nicht-Mitglied kann nicht entschlüsseln');
        await assert.rejects(() => d.crypt.photos(ALB), /Nur für Mitglieder/);
        // Server vertauscht Bilder → GCM/AAD schlägt fehl
        const up2 = await a.crypt.upload(ALB, jpegWithMeta(), '');
        [S.blobs[up.id], S.blobs[up2.id]] = [S.blobs[up2.id], S.blobs[up.id]];
        await assert.rejects(() => c.crypt.image(ALB, up.id), /nicht entschlüsseln/, 'vertauschter Chiffretext wird erkannt');
    });

    test('9.9 📸 Album – Mitglied entfernt → neuer Schlüssel, liest keine neuen Bilder; untergeschobene Schlüssel werden nicht benutzt', async () => {
        const S = mockSite(), net = {};
        [A, C, D].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net), d = person(S, D, net);
        const old = await a.crypt.upload(ALB, pngWithMeta(), 'vorher');
        assert.strictEqual((await d.crypt.photos(ALB)).items[0].cap, 'vorher');
        const kidBefore = S.rows[0].kid;
        S.remove(D);
        const sentBefore = a.sent.length;
        const neu = await a.crypt.upload(ALB, pngWithMeta(), 'nachher – D darf das nicht sehen');
        assert.notStrictEqual(S.rows[1].kid, kidBefore, 'neuer Album-Schlüssel nach dem Entfernen');
        assert.ok(!a.sent.slice(sentBefore).some(([u]) => u === D), 'neuer Schlüssel nicht an die entfernte Person');
        const row = S.rows.find(x => x.id === neu.id);
        assert.strictEqual(d.crypt.tryOpen(d.crypt.state(), ALB, row, 'meta', Buffer.from(row.meta, 'base64')), null, 'entferntes Mitglied kann neue Bilder nicht entschlüsseln');
        assert.strictEqual(d.crypt.tryOpen(d.crypt.state(), ALB, row, 'photo', S.blobs[neu.id]), null);
        assert.strictEqual((await c.crypt.photos(ALB)).items[0].cap, 'nachher – D darf das nicht sehen', 'verbliebenes Mitglied liest weiter');
        assert.ok((await c.crypt.image(ALB, old.id)).body.length > 0, 'ältere Bilder bleiben für Mitglieder lesbar');
        // D (nicht mehr Mitglied) schiebt A einen Schlüssel für die aktuelle Epoche unter → A benutzt ihn nicht zum Hochladen
        const ep = (await a.crypt.call('members', { album: ALB })).epoch;
        assert.strictEqual(await a.crypt.onPayload(D, { t: 'akey', album: ALB, keys: [{ kid: '00112233aabbccdd', k: crypto.randomBytes(32).toString('base64'), epoch: ep }] }), 0, 'Schlüssel von Nicht-Mitgliedern werden gar nicht gespeichert');
        assert.ok(!a.crypt.state().albums[ALB].keys['00112233aabbccdd']);
        // selbst wenn ein solcher Schlüssel im Speicher läge (z. B. von einem früheren Mitglied), wird er nicht zum Hochladen benutzt
        { const st = a.crypt.state(); a.crypt.addKey(st, ALB, '00112233aabbccdd', crypto.randomBytes(32).toString('base64'), D, ep, false); a.crypt.save(st); }
        await a.crypt.upload(ALB, pngWithMeta(), 'nach dem Unterschieben');
        assert.notStrictEqual(S.rows[2].kid, '00112233aabbccdd', 'untergeschobener Schlüssel eines Nicht-Mitglieds wird nie zum Verschlüsseln benutzt');
        // ein falscher Kandidat für ein echtes kid verdrängt den echten nicht
        { const st = c.crypt.state(); c.crypt.addKey(st, ALB, S.rows[1].kid, crypto.randomBytes(32).toString('base64'), D, ep, false); c.crypt.save(st); }
        assert.strictEqual((await c.crypt.photos(ALB)).items[1].cap, 'nachher – D darf das nicht sehen');
    });

    test('9.9 📸 Album – neues Mitglied erfragt fehlende Schlüssel; Nicht-Mitglieder bekommen keine Antwort', async () => {
        const S = mockSite(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net); person(S, C, net);
        await a.crypt.upload(ALB, pngWithMeta(), 'Gruppenfoto');
        S.members.add(E2);
        const e = person(S, E2, net);
        const l1 = await e.crypt.photos(ALB);
        assert.ok(l1.items[0].pending && l1.asked.includes(A), 'Schlüssel fehlt → Anfrage an die Autorin');
        await settle();
        const l2 = await e.crypt.photos(ALB);
        assert.strictEqual(l2.items[0].cap, 'Gruppenfoto', 'nach der Antwort lesbar');
        // Nicht-Mitglied X fragt direkt → keine Antwort (Mitgliedschaft wird bei der Webseite geprüft)
        const x = person(S, X, net);
        S.members.add(X); const xKnowsRow = S.rows[0]; S.members.delete(X);
        assert.strictEqual(await a.crypt.onPayload(X, { t: 'akreq', album: ALB, kids: [xKnowsRow.kid] }), 0);
        assert.strictEqual(x.crypt.tryOpen(x.crypt.state(), ALB, xKnowsRow, 'meta', Buffer.from(xKnowsRow.meta, 'base64')), null, 'Nicht-Mitglied bekommt keinen Schlüssel');
        assert.ok(!a.sent.some(([u, p]) => u === X && p.t === 'akey'));
    });

    test('9.9 📸 Album – Melden ohne Bruch der Verschlüsselung (nur dieses Bild + Signatur), Manipulation fällt auf', async () => {
        const S = mockSite(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net);
        const up = await a.crypt.upload(ALB, pngWithMeta(), 'Störendes Bild');
        await c.crypt.report(ALB, up.id, 'unangemessen');
        assert.strictEqual(S.reports.length, 1);
        assert.strictEqual(S.reports[0].sha, crypto.createHash('sha256').update(stripImage(pngWithMeta()).buf).digest('hex'), 'Webseite prüft die Signatur über genau dieses Bild');
        await assert.rejects(() => a.crypt.report(ALB, up.id, 'x'), /Eigene Bilder/);
        // Autorin verfälscht nachträglich nichts: Signatur hängt am Geräte-Schlüssel – fremdes Gerät → ungeprüft
        S.devices[A] = [{ device: S.rows[0].device, ik_sig: E.newDevice(1).idSig.pub }];
        assert.strictEqual((await c.crypt.photos(ALB)).items[0].verified, false, 'falscher Geräte-Schlüssel → nicht bestätigt');
        await assert.rejects(() => c.crypt.report(ALB, up.id, 'x'), /Signatur ungültig/);
    });

    test('9.9 📸 Album – Mitglieder ohne Privat-Chat werden übersprungen und gemeldet; Epoche-Wechsel beim Hochladen → neuer Versuch', async () => {
        const S = mockSite(), net = {};
        [A, C, D].forEach(v => S.members.add(v));
        const a = person(S, A, net); person(S, C, net); person(S, D, net, false);
        const up = await a.crypt.upload(ALB, pngWithMeta(), '');
        assert.deepStrictEqual(up.skipped, [D]);
        // Epoche ändert sich zwischen ensure und put → automatisch neuer Schlüssel
        const orig = S.call(A); let first = true;
        a.crypt.call = async (x, b) => { if (x === 'put' && first) { first = false; S.gen++; } return orig(x, b); };
        const up2 = await a.crypt.upload(ALB, pngWithMeta(), 'zweiter Versuch');
        assert.ok(up2.id > up.id && S.rows[1].kid !== S.rows[0].kid);
    });

    test('9.9 📸 Albums in der App: Aktionen, Bild-Adresse alimg, Chat leitet akey/akreq weiter', async () => {
        const { openDatabase } = require('../backend/db');
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: os.tmpdir() } });
        assert.ok(app.albums && app.albums.crypt);
        let got = null; app.albums.crypt.onPayload = (from, p) => { got = [from, p.t]; return Promise.resolve(0); };
        app.chat.handle({ from: C, at: 1 }, { t: 'akey', album: 3, keys: [] }, A);
        assert.deepStrictEqual(got, [C, 'akey'], 'chat.handle reicht Album-Schlüssel weiter (nicht in den Verlauf)');
        const img = await app.handle({ method: 'GET', query: new URLSearchParams('alimg=../../etc') });
        assert.strictEqual(img.status, 404, 'ungültige Bild-Adresse');
        await assert.rejects(() => app.albums.action('al_gibtsnicht', {}), /Unbekannte Aktion/);
        await assert.rejects(() => app.albums.action('al_upload', { album: 1 }, {}), /Kein Bild|Nexus-Konto/);
    });

    // ================= Erinnerungen & Treffen (lokal) =================
    const MEM = require('../backend/memories');
    const F1 = 'usr_00000000-0000-4000-8000-00000000000a', F2 = 'usr_00000000-0000-4000-8000-00000000000b', S1 = 'usr_00000000-0000-4000-8000-00000000000c';
    const W1 = 'wrld_00000000-0000-4000-8000-000000000001', W2 = 'wrld_00000000-0000-4000-8000-000000000002', WX = 'wrld_00000000-0000-4000-8000-000000000009';
    const at = (y, m, d, h, mi = 0) => Math.floor(new Date(y, m - 1, d, h, mi, 0).getTime() / 1000);
    function seed(db) {
        const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)');
        let h = 0; const ev = (ts, kind, o = {}) => ins.run(ts, kind, o.w || '', o.wn || '', o.p || '', o.pn || '', o.d || '', 'm' + (h++));
        // vor einem Jahr (12.12.2025): Lofi mit Mira 20:00–21:00, Kai 20:30–20:50, Foto
        ev(at(2025, 12, 12, 20), 'world_join', { w: W1, wn: 'Lofi Café' }); ev(at(2025, 12, 12, 20), 'player_join', { p: F1, pn: 'Mira' }); ev(at(2025, 12, 12, 20, 0), 'player_join', { pn: 'Ich' });
        ev(at(2025, 12, 12, 20, 30), 'player_join', { p: F2, pn: 'Kai' }); ev(at(2025, 12, 12, 20, 40), 'screenshot', { d: '/pics/VRChat_2025-12-12.png' });
        ev(at(2025, 12, 12, 20, 50), 'player_leave', { p: F2, pn: 'Kai' }); ev(at(2025, 12, 12, 21), 'world_leave');
        // vor zwei Jahren: 18+-Welt (nie in Erinnerungen)
        ev(at(2024, 12, 12, 21), 'world_join', { w: WX, wn: 'Lounge 18+ ERP' }); ev(at(2024, 12, 12, 21, 5), 'player_join', { p: F2, pn: 'Kai' }); ev(at(2024, 12, 12, 22), 'vrc_quit');
        // letzte Wochen: Lofi 3× mit Mira (je 1 h), Club 1× mit Kai + Fremder (2 h), 18+-Welt mit beiden (darf nie Treffpunkt sein)
        for (const d of [1, 3, 5]) { ev(at(2026, 12, d, 19), 'world_join', { w: W1, wn: 'Lofi Café' }); ev(at(2026, 12, d, 19, 5), 'player_join', { p: F1, pn: 'Mira' }); ev(at(2026, 12, d, 20, 5), 'player_leave', { p: F1, pn: 'Mira' }); ev(at(2026, 12, d, 20, 10), 'world_leave'); }
        ev(at(2026, 12, 8, 22), 'world_join', { w: W2, wn: 'Club Nacht' }); ev(at(2026, 12, 8, 22), 'player_join', { p: F2, pn: 'Kai' }); ev(at(2026, 12, 8, 22, 10), 'player_join', { p: F1, pn: 'Mira' });
        ev(at(2026, 12, 8, 22, 15), 'player_join', { p: S1, pn: 'Fremd' }); ev(at(2026, 12, 9, 0), 'vrc_quit');
        ev(at(2026, 12, 10, 21), 'world_join', { w: WX, wn: 'Lounge 18+ ERP' }); ev(at(2026, 12, 10, 21), 'player_join', { p: F1, pn: 'Mira' }); ev(at(2026, 12, 10, 21, 1), 'player_join', { p: F2, pn: 'Kai' }); ev(at(2026, 12, 10, 23), 'vrc_quit');
        db.prepare("INSERT INTO friends (user_id, vrc_id, display_name) VALUES (1, ?, 'Mira'), (1, ?, 'Kai')").run(F1, F2);
    }
    const friends = new Map([[F1, 'Mira'], [F2, 'Kai']]), me = new Set(['Ich']);

    test('9.9 Treffen-Zeitachse: wer, wo, wie lange (Tag/Woche), Personen filterbar, Fremde nur auf Wunsch, nie 18+', async () => {
        const { openDatabase } = require('../backend/db');
        const db = await openDatabase(null); seed(db);
        const rows = db.prepare('SELECT ts, kind, world_id, world_name, player_id, player_name FROM game_log WHERE user_id = 1 ORDER BY ts, id').all();
        const day = MEM.meetline(rows, { from: at(2025, 12, 12, 0), to: at(2025, 12, 13, 0), friends, me, now: at(2026, 12, 12, 12) });
        assert.deepStrictEqual(day.map(p => [p.name, p.total, p.segs.map(s => s.world)]), [['Mira', 3600, ['Lofi Café']], ['Kai', 1200, ['Lofi Café']]], 'je Person gemeinsame Zeit, ich selbst nicht');
        const wk = MEM.meetline(rows, { from: at(2026, 12, 7, 0), to: at(2026, 12, 14, 0), friends, me, now: at(2026, 12, 12, 12) });
        assert.deepStrictEqual(wk.map(p => [p.name, p.total]), [['Kai', 7200], ['Mira', 6600]], 'Woche: 18+-Welt zählt nicht');
        assert.ok(!JSON.stringify(wk).includes('18+'));
        const all = MEM.meetline(rows, { from: at(2026, 12, 7, 0), to: at(2026, 12, 14, 0), friends, me, all: true, now: at(2026, 12, 12, 12) });
        assert.ok(all.some(p => p.name === 'Fremd' && !p.friend), 'Fremde nur mit „alle“');
        const only = MEM.meetline(rows, { from: at(2026, 12, 7, 0), to: at(2026, 12, 14, 0), friends, me, only: new Set([F1]), now: at(2026, 12, 12, 12) });
        assert.deepStrictEqual(only.map(p => p.name), ['Mira'], 'Filter auf Personen');
        const segs = MEM.segmentsFrom(rows, { me, now: at(2026, 12, 12, 12) });
        assert.ok(segs.every(s => s.e - s.s <= 12 * 3600), 'offene Abschnitte höchstens 12 h');
    });

    test('9.9 Treffpunkt-Vorschläge mit „Warum?“, Erinnerungen „Heute vor einem Jahr“ – lokal, abschaltbar, nie 18+', async () => {
        const { openDatabase } = require('../backend/db');
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: os.tmpdir() } });
        seed(app.db);
        const t = at(2026, 12, 12, 12);
        const rows = app.db.prepare('SELECT ts, kind, world_id, world_name, player_id, player_name FROM game_log WHERE user_id = 1 ORDER BY ts, id').all();
        const pts = MEM.meetpoints(rows.filter(r => r.ts >= t - 90 * 86400), { friends, me, now: t });
        assert.deepStrictEqual(pts.map(p => p.name), ['Club Nacht', 'Lofi Café'], 'nach gemeinsamer Zeit × Zahl der Freunde; 18+-Welt nie');
        assert.match(pts[0].why, /mit Kai und Mira/);
        assert.match(pts[1].why, /3 Std\. mit Mira/);
        // über die App (Netz-Aufrufe verboten)
        const realFetch = global.fetch; global.fetch = () => { throw new Error('kein Netz erlaubt'); };
        try {
            app.memories.tl.files = () => [];
            const p = app.memories.points(t);
            assert.ok(p.on && p.items.length === 2);
            await app.memories.action('mem_points_dismiss', { wid: W1 });
            assert.deepStrictEqual(app.memories.points(t).items.map(x => x.wid), [W2], 'ausgeblendet');
            const td = app.memories.today({ day: '2026-12-12', files: '0' }, t);
            assert.strictEqual(td.years.length, 1, 'nur das Jahr mit jugendfreien Einträgen (18+-Welt vor 2 Jahren fällt raus)');
            const y = td.years[0];
            assert.deepStrictEqual([y.ago, y.day, y.worlds[0].name, y.friends.map(f => f.name).sort(), y.photo_count], [1, '2025-12-12', 'Lofi Café', ['Kai', 'Mira'], 1]);
            const m = app.memories.meet({ day: '2025-12-12' }, t);
            assert.strictEqual(m.persons.length, 2); assert.strictEqual(m.prev, '2025-12-11');
            const w = app.memories.meet({ day: '2026-12-10', span: 'week' }, t);
            assert.strictEqual(w.day, '2026-12-07', 'Woche beginnt Montag');
            await app.memories.action('mem_off', { kind: 'today' });
            assert.deepStrictEqual(app.memories.today({ day: '2026-12-12' }, t), { on: false, years: [] }, 'abschaltbar');
            await app.memories.action('mem_off', { kind: 'points' });
            assert.strictEqual(app.memories.points(t).on, false);
        } finally { global.fetch = realFetch; }
        const { FIELDS } = require('../backend/settings');
        assert.ok(['memories.on', 'memories.points'].every(k => FIELDS.some(f => f[0] === k)), 'Schalter in Einstellungen → Sozial');
    });
};
