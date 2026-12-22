'use strict';
/* 9.9 – 📸 Foto-Alben (backend/albums.js: Ende-zu-Ende, EXIF entfernen, Schlüsselwechsel, Melden) und Erinnerungen & Treffen (backend/memories.js).
 * Nur Attrappen: Webseite = Mock im Speicher (Mitglieder, Epoche, nur Chiffretext), Chat-Zustellung = direkte Übergabe der Steuernachricht,
 * Geräteschlüssel echt aus e2ee.js. Keine echten Konten, kein Netz. */
const assert = require('assert');
const crypto = require('crypto');
const os = require('os');

const A = 'usr_aaaaaaaa-1111-2222-3333-444444444444', C = 'usr_cccccccc-1111-2222-3333-444444444444', D = 'usr_dddddddd-1111-2222-3333-444444444444';
const E2 = 'usr_eeeeeeee-1111-2222-3333-444444444444', X = 'usr_ffffffff-1111-2222-3333-444444444444';
const B = 'usr_bbbbbbbb-1111-2222-3333-444444444444', M = 'usr_99999999-1111-2222-3333-444444444444';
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
    const { ChatTrust } = require('../backend/chattrust');

    const { kidOf, epochOf } = require('../backend/albums');
    /** Attrappe von nexusalbum.php wie inc/modules/albums.php: gen steigt bei JEDER Änderung der Mitgliederliste (außer im „kaputten“ Modus
     *  noBump, der einen fehlerhaften Server nachstellt), Epoche = epochOf(Album, gen, Liste), nur Chiffretext, Melden mit Signaturprüfung */
    function mockSite() {
        const S = { members: new Set(), gen: 0, mh: '', noBump: false, devices: {}, rows: [], blobs: {}, reports: [] };
        const ids = () => [...S.members].sort();
        const sync = () => { const h = ids().join(','); if (h !== S.mh) { if (!S.noBump) S.gen++; S.mh = h; } };
        S.epoch = () => { sync(); return epochOf(ALB, S.gen, ids()); };
        S.remove = v => { S.members.delete(v); };
        S.call = who => async (a, b) => {
            if (!S.members.has(who)) throw new Error('Nur für Mitglieder dieses Albums.');
            if (a === 'members') { const ep = S.epoch(); return { album: ALB, gen: S.gen, epoch: ep, members: ids().map(v => ({ vrc_id: v, name: v.slice(4, 8), devices: S.devices[v] || [] })) }; }
            if (a === 'put') {
                if (b.epoch !== S.epoch()) throw new Error('Mitglieder haben sich geändert – neue Schlüssel nötig (epoch).');
                const id = S.rows.length + 1;
                S.rows.push({ id, pid: b.pid, kid: b.kid, author: who, device: b.dev, meta: b.meta, size: Buffer.from(b.ct, 'base64').length, created: Math.floor(Date.now() / 1000) });
                S.blobs[id] = Buffer.from(b.ct, 'base64');
                return { ok: true, id };
            }
            if (a === 'photos') return { album: { id: ALB }, items: S.rows.slice().reverse().map(r => Object.assign({}, r)), more: false, next: 0 };
            if (a === 'photo') { const r = S.rows.find(x => x.id === b.photo); if (!r) throw new Error('Bild nicht gefunden.'); return { item: Object.assign({}, r) }; }
            if (a === 'report') {
                if (!b.plain) throw new Error('Bild fehlt.');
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
            sendPayload: async (u, p) => { sent.push([u, p]); if (!net[u] || !net[u].chat) throw new Error('kein Chat'); await net[u].crypt.onPayload(vrc, JSON.parse(JSON.stringify(p))); },
            learn: async u => new ChatTrust(chat).assess(u, S.devices[u] || []) };
        const p = { vrc, dev, store, sent, chat: withChat, crypt: new AlbumCrypt(chat, S.call(vrc), S.bin(vrc)) };
        p.keys = () => (p.crypt.state().albums[ALB] || { keys: {} }).keys;
        p.canRead = row => !!p.keys()[row.kid] && !p.crypt.openMeta(p.crypt.state(), ALB, row).pending && !p.crypt.openMeta(p.crypt.state(), ALB, row).broken;
        net[vrc] = p;
        return p;
    }
    const settle = () => new Promise(r => setTimeout(r, 20));
    const rk = () => crypto.randomBytes(32).toString('base64');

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
        assert.strictEqual(w.buf[20] & 0x2c, 0, 'WebP: Kennzeichen im VP8X gelöscht'); assert.strictEqual(w.buf[20] & 0x10, 0x10, 'Alpha bleibt');
        assert.strictEqual(w.buf.readUInt32LE(4), w.buf.length - 8, 'WebP: RIFF-Größe stimmt');
        assert.throws(() => stripImage(Buffer.from('GIF89a........')), /Nur PNG, JPEG oder WebP/);
        assert.throws(() => stripImage(Buffer.from('<svg></svg>')), /Nur PNG/);
    });

    test('9.9 📸 Prüfbefunde M2/M3: JPEG endet direkt mit FFD9, nur Positivliste (kein JFXX-Vorschaubild, kein ICC, kein JPGn), echtes JPEG aus dem Repo, Zufallsdaten', () => {
        const seg = (mk, d) => { const l = Buffer.alloc(2); l.writeUInt16BE(d.length + 2); return Buffer.concat([Buffer.from([0xff, mk]), l, d]); };
        const j = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xdb, Buffer.alloc(65, 1)), seg(0xc0, Buffer.from([8, 0, 2, 0, 2, 1, 1, 0x11, 0])), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0x34]), Buffer.from([0xff, 0xd9])]);
        assert.ok(stripImage(j).buf.equals(j), 'PoC 4: JPEG, das direkt nach dem Scan mit FFD9 endet, bleibt unverändert');
        const j2 = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFXX\0\x13GEHEIM-THUMB', 'latin1')), seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01desc GEHEIM-Kamera', 'latin1')), seg(0xf1, Buffer.from('GEHEIM-JPG1')),
            seg(0xee, Buffer.from('Adobe GEHEIM')), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02' + 'GEHEIM-PIXELS', 'latin1')), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0x34, 0xff, 0xd9, 0, 0])]);
        const o = stripImage(j2).buf;
        assert.deepStrictEqual(o.toString('latin1').match(/GEHEIM[-\w]*/g), null, 'PoC 4b: keine Geheimnisse aus JFXX, ICC, JPG1, APP14 oder JFIF mit Vorschaubild');
        assert.ok(!o.includes('JFIF'), 'JFIF mit Vorschaubild wird verworfen');
        const jf = stripImage(Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0XYZ', 'latin1')), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([1, 0xff, 0xd9])])).buf;
        assert.ok(jf.includes('JFIF') && !jf.includes('XYZ') && jf.readUInt16BE(4) === 16, 'JFIF ohne Vorschaubild bleibt, auf 14 Byte gekürzt');
        // echtes JPEG aus dem Repo: bereinigt, gleiche Scan-Daten, idempotent, endet mit EOI
        const realFile = require('path').join(__dirname, '..', '..', '..', 'docs', 'screenshots', '04-chatbox-modules.jpg');
        if (require('fs').existsSync(realFile)) {   // nur im vollen Checkout (der Windows-Build hat nur den App-Ordner; der Test-Job prüft es)
            const real = require('fs').readFileSync(realFile);
            const r1 = stripImage(real).buf, r2 = stripImage(r1).buf;
            assert.ok(r1.length > 1000 && r1.subarray(-2).equals(Buffer.from([0xff, 0xd9])) && r2.equals(r1), 'echtes JPEG: bereinigt, stabil, mit EOI');
            const sos = b => b.indexOf(Buffer.from([0xff, 0xda]));
            assert.ok(real.subarray(sos(real), real.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2).equals(r1.subarray(sos(r1))), 'echtes JPEG: Bilddaten ab SOS unverändert');
        }
        // PoC 5: Zufallsdaten werfen nur UserError (nie Absturz)
        const { UserError } = require('../backend/util');
        for (let i = 0; i < 20000; i++) {
            const pre = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('RIFF\0\0\0\0WEBP')][i % 3];
            try { stripImage(Buffer.concat([pre, crypto.randomBytes(1 + (i % 200))])); } catch (e) { assert.ok(e instanceof UserError, 'unerwartete Ausnahme: ' + e.message); }
        }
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
        assert.strictEqual(S.rows[0].kid, kidOf(a.keys()[S.rows[0].kid].k), 'kid ist an den Schlüssel gebunden (HMAC)');
        const l = await c.crypt.photos(ALB);
        assert.deepStrictEqual([l.items[0].cap, l.items[0].mime, l.items[0].verified], ['Sommerfest 🎉', 'image/png', true]);
        const r = await c.crypt.image(ALB, up.id);
        assert.ok(r.body.equals(stripped), 'Mitglied erhält genau das bereinigte Bild');
        assert.ok(!r.body.includes('GEHEIM'), 'ohne Metadaten');
        assert.ok(!d.canRead(S.rows[0]), 'Nicht-Mitglied hat keinen Schlüssel');
        await assert.rejects(() => d.crypt.photos(ALB), /Nur für Mitglieder/);
        // Server vertauscht Bilder → GCM/AAD schlägt fehl
        const up2 = await a.crypt.upload(ALB, jpegWithMeta(), '');
        [S.blobs[up.id], S.blobs[up2.id]] = [S.blobs[up2.id], S.blobs[up.id]];
        await assert.rejects(() => c.crypt.image(ALB, up.id), /nicht entschlüsseln/, 'vertauschter Chiffretext wird erkannt');
        // L9: Zeile mit fremdem Gerät → nicht angezeigt
        S.rows[0].device = '0123456789abcdef';
        assert.match((await c.crypt.photos(ALB)).items.find(x => x.id === S.rows[0].id).broken, /Gerät passt nicht/);
        // L8: ungültige kid vom Server wird nicht benutzt
        S.rows[1].kid = '../../x';
        assert.match((await c.crypt.photos(ALB)).items.find(x => x.id === S.rows[1].id).broken, /Kennung/);
    });

    test('9.9 📸 Prüfbefund H1: Epoche springt zurück (Club-Austritt) – entferntes Mitglied bekommt den Schlüssel neuer Bilder nicht; kleinere gen wird abgelehnt', async () => {
        for (const noBump of [false, true]) {   // ehrlicher Server (gen steigt) und fehlerhafter Server (gen bleibt) – die App schützt sich in beiden Fällen
            const S = mockSite(), net = {}; S.noBump = noBump;
            [A, D].forEach(x => S.members.add(x));
            const a = person(S, A, net); person(S, D, net); const m = person(S, C, net);
            await a.crypt.upload(ALB, pngWithMeta(), 'vorher'); const e0 = S.epoch();
            S.members.add(C); await a.crypt.upload(ALB, pngWithMeta(), 'mit M');
            S.members.delete(C);
            if (!noBump) assert.notStrictEqual(S.epoch(), e0, 'Server: Epoche kehrt nach dem Austritt nicht zurück');
            const up = await a.crypt.upload(ALB, pngWithMeta(), 'nach Austritt'); const row = S.rows.find(r => r.id === up.id);
            assert.ok(!m.keys()[row.kid], 'PoC 1 (' + (noBump ? 'Server ohne gen' : 'Server mit gen') + '): entferntes Mitglied hat den Schlüssel des neuen Bildes nicht');
        }
        // Server meldet eine kleinere Generation als schon gesehen → nichts hochladen
        const S = mockSite(), net = {}; [A, D].forEach(x => S.members.add(x));
        const a = person(S, A, net); person(S, D, net);
        await a.crypt.upload(ALB, pngWithMeta(), 'x');
        const orig = S.call(A);
        a.crypt.call = async (x, b) => { const r = await orig(x, b); if (x === 'members') { r.gen = 0; r.epoch = epochOf(ALB, 0, r.members.map(q => q.vrc_id)); } return r; };
        await assert.rejects(() => a.crypt.upload(ALB, pngWithMeta(), 'y'), /ältere Mitgliederliste/);
        a.crypt.call = async (x, b) => { const r = await orig(x, b); if (x === 'members') r.epoch = '0'.repeat(32); return r; };
        await assert.rejects(() => a.crypt.upload(ALB, pngWithMeta(), 'y'), /Epoche passt nicht/);
    });

    test('9.9 📸 Prüfbefund H2: vorab vergiftete Schlüssel über ein ehrliches Mitglied weitergereicht – hochgeladen wird nur mit eigenem Schlüssel', async () => {
        const S = mockSite(), net = {}; [A, B, M].forEach(x => S.members.add(x));
        const a = person(S, A, net), b = person(S, B, net); person(S, M, net);
        await a.crypt.upload(ALB, pngWithMeta(), 'start');
        const future = epochOf(ALB, S.gen + 1, [A, B].sort());
        const evil = []; for (let i = 0; i < 300; i++) { const k = rk(); evil.push({ kid: kidOf(k), k, epoch: future }); }
        assert.strictEqual(await a.crypt.onPayload(M, { t: 'akey', album: ALB, keys: evil }), 300, 'M ist noch Mitglied – A speichert die Schlüssel (nur zum Lesen)');
        S.members.delete(M);
        await a.crypt.upload(ALB, pngWithMeta(), 'A nach Entfernen');   // A reicht die Schlüssel (nur zum Lesen) an B weiter
        await settle();
        const up = await b.crypt.upload(ALB, pngWithMeta(), 'B geheim'); const row = S.rows.find(r => r.id === up.id);
        assert.ok(!evil.some(x => x.kid === row.kid), 'PoC 2: B lädt nie unter einem Schlüssel des entfernten M hoch');
        assert.strictEqual(b.crypt.state().albums[ALB].mine.kid, row.kid, 'B benutzt seinen eigenen Sender-Schlüssel');
        assert.ok(b.keys()[row.kid].mine && !b.keys()[evil[0].kid].mine, 'fremde Schlüssel nur zum Lesen');
    });

    test('9.9 📸 Prüfbefund M1: kid ist an den Schlüssel gebunden – falsche Schlüssel werden verworfen und blockieren nichts', async () => {
        const S = mockSite(), net = {}; [A, M].forEach(x => S.members.add(x));
        const a = person(S, A, net); person(S, M, net);
        const up = await a.crypt.upload(ALB, pngWithMeta(), 'x'); const kid = S.rows[0].kid;
        S.members.add(B); const b = person(S, B, net);
        for (let i = 0; i < 3; i++) assert.strictEqual(await b.crypt.onPayload(M, { t: 'akey', album: ALB, keys: [{ kid, k: rk(), epoch: '' }] }), 0, 'Schlüssel mit fremder kid sofort verworfen');
        await b.crypt.photos(ALB); await settle();
        assert.ok((await b.crypt.image(ALB, up.id)).body.length > 0, 'PoC 3: B liest das Bild trotz vorab gesendeter Fälschungen');
        const st = b.crypt.state();
        assert.strictEqual(b.crypt.addKey(st, ALB, kid, rk(), M, false), false, 'auch direkt: falscher Schlüssel für eine kid wird nicht angenommen');
    });

    test('9.9 📸 Prüfbefund N1: Schlüssel-Flut eines Mitglieds verdrängt keine Schlüssel anderer Absender', async () => {
        const { kidOf } = require('../backend/albums');
        const S = mockSite(), net = {}; [A, B].forEach(x => S.members.add(x));
        const b = person(S, B, net), st = b.crypt.state();
        const honest = rk(), hk = kidOf(honest);
        assert.strictEqual(b.crypt.addKey(st, ALB, hk, honest, A, false), true);
        for (let i = 0; i < 2600; i++) { const k = rk(); b.crypt.addKey(st, ALB, kidOf(k), k, M, false); }
        const keys = st.albums[ALB].keys, fromM = Object.values(keys).filter(x => x.from === M.toLowerCase()).length;
        assert.ok(keys[hk], 'Schlüssel des ehrlichen Absenders bleibt erhalten');
        assert.ok(Object.keys(keys).length <= 2000 && fromM < 2000, 'Gesamtgrenze gilt, gekürzt wurde beim Flutenden: ' + fromM);
    });

    test('9.9 📸 Prüfbefund N1 (Nachprüfung): benutzte und eigene Geräte-Schlüssel bleiben, Stapel wird einmal gekürzt', async () => {
        const { kidOf } = require('../backend/albums');
        const S = mockSite(), net = {}; [A, B, C].forEach(x => S.members.add(x));
        const b = person(S, B, net), st = b.crypt.state(), a = b.crypt.album(st, ALB);
        const fill = (from, n, used) => { const out = []; for (let i = 0; i < n; i++) { const k = rk(), kid = kidOf(k); b.crypt.addKey(st, ALB, kid, k, from, false, true); if (used) a.keys[kid].used = 1; out.push(kid); } b.crypt.trimKeys(a); return out; };
        const fwd = fill(A, 1200, true), own = fill(B, 500, false), few = fill(C, 200, true);
        const t0 = Date.now(); fill(M, 2000, false); const ms = Date.now() - t0;
        assert.ok(Object.keys(a.keys).length <= 2000, 'Gesamtgrenze');
        assert.ok(fwd.every(x => a.keys[x]), 'benutzte Schlüssel eines Weiterleiters bleiben, obwohl sein Topf der größte war');
        assert.ok(own.every(x => a.keys[x]), 'Schlüssel von eigenen Geräten bleiben');
        assert.ok(few.every(x => a.keys[x]), 'benutzte Schlüssel anderer bleiben');
        assert.ok(ms < 1000, '2000er-Stapel bei vollem Speicher dauert nur ' + ms + ' ms');
    });

    test('9.9 📸 Album – Mitglied entfernt → neuer Schlüssel, Entfernte lesen nichts Neues; Nicht-Mitglieder können keine Schlüssel einschleusen', async () => {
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
        assert.ok(!d.canRead(S.rows.find(x => x.id === neu.id)), 'entferntes Mitglied kann neue Bilder nicht entschlüsseln');
        assert.strictEqual((await c.crypt.photos(ALB)).items[0].cap, 'nachher – D darf das nicht sehen', 'verbliebenes Mitglied liest weiter');
        assert.ok((await c.crypt.image(ALB, old.id)).body.length > 0, 'ältere Bilder bleiben für Mitglieder lesbar');
        const k = rk();
        assert.strictEqual(await a.crypt.onPayload(D, { t: 'akey', album: ALB, keys: [{ kid: kidOf(k), k }] }), 0, 'Schlüssel von Nicht-Mitgliedern werden gar nicht gespeichert');
        // auch ein gespeicherter fremder Schlüssel wird nie zum Hochladen benutzt
        { const st = a.crypt.state(); a.crypt.addKey(st, ALB, kidOf(k), k, D, false); a.crypt.save(st); }
        await a.crypt.upload(ALB, pngWithMeta(), 'nach dem Unterschieben');
        assert.notStrictEqual(S.rows[2].kid, kidOf(k));
    });

    test('9.9 📸 Album – neues Mitglied erfragt fehlende Schlüssel, Neue werden gemeldet; Nicht-Mitglieder bekommen keine Antwort', async () => {
        const S = mockSite(), net = {};
        [A, C].forEach(v => S.members.add(v));
        const a = person(S, A, net), c = person(S, C, net);
        await a.crypt.upload(ALB, pngWithMeta(), 'Gruppenfoto');
        assert.deepStrictEqual((await c.crypt.photos(ALB)).new_members, [], 'erstes Öffnen: nichts gemeldet');
        S.members.add(E2);
        const e = person(S, E2, net);
        assert.deepStrictEqual((await c.crypt.photos(ALB)).new_members, [E2.slice(4, 8)], 'M5: neues Mitglied wird sichtbar gemeldet');
        const l1 = await e.crypt.photos(ALB);
        assert.ok(l1.items[0].pending && l1.asked.includes(A), 'Schlüssel fehlt → Anfrage an die Autorin');
        await settle();
        const l2 = await e.crypt.photos(ALB);
        assert.strictEqual(l2.items[0].cap, 'Gruppenfoto', 'nach der Antwort lesbar');
        const x = person(S, X, net);
        assert.strictEqual(await a.crypt.onPayload(X, { t: 'akreq', album: ALB, kids: [S.rows[0].kid] }), 0);
        assert.ok(!x.keys()[S.rows[0].kid], 'Nicht-Mitglied bekommt keinen Schlüssel');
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
        S.devices[A] = [{ device: S.rows[0].device, ik_sig: E.newDevice(1).idSig.pub }];
        assert.strictEqual((await c.crypt.photos(ALB)).items[0].verified, false, 'falscher Geräte-Schlüssel → nicht bestätigt');
        await assert.rejects(() => c.crypt.report(ALB, up.id, 'x'), /Nicht bestätigt: Die Webseite/);
    });

    test('9.9 📸 Album – Mitglieder ohne Privat-Chat werden übersprungen und gemeldet; Epoche-Wechsel beim Hochladen → neuer Versuch', async () => {
        const S = mockSite(), net = {};
        [A, C, D].forEach(v => S.members.add(v));
        const a = person(S, A, net); person(S, C, net); person(S, D, net, false);
        const up = await a.crypt.upload(ALB, pngWithMeta(), '');
        assert.deepStrictEqual(up.skipped, [D]);
        const orig = S.call(A); let first = true;
        a.crypt.call = async (x, b) => { if (x === 'put' && first) { first = false; S.gen++; } return orig(x, b); };
        const up2 = await a.crypt.upload(ALB, pngWithMeta(), 'zweiter Versuch');
        assert.ok(up2.id > up.id && S.rows[1].kid !== S.rows[0].kid);
    });

    test('9.9 📸 Albums in der App: Aktionen, Bild-Adresse alimg, Chat leitet akey/akreq weiter, Zwischenspeicher je Konto und bei Panik leer', async () => {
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
        // L6: Zwischenspeicher – Bild kommt nur einmal, bei Panik leer und nicht ausgeliefert, Austritt leert das Album
        let calls = 0; app.albums.crypt.image = async () => { calls++; return { mime: 'image/png', body: Buffer.from('x') }; };
        assert.strictEqual((await app.albums.image('4:9')).status, 200); await app.albums.image('4:9');
        assert.strictEqual(calls, 1, 'zweiter Abruf aus dem Zwischenspeicher');
        app.albums.drop(4); await app.albums.image('4:9'); assert.strictEqual(calls, 2, 'Album verlassen/gelöscht → Zwischenspeicher des Albums leer');
        app.albums.quiet = () => true;
        assert.strictEqual((await app.albums.image('4:9')).status, 404, 'Panik: keine Auslieferung'); assert.strictEqual(app.albums.cache.size, 0, 'Panik: Zwischenspeicher leer');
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
