'use strict';
/* GhostCommunity E6-V: Testvektoren für 🔒-Kanäle und Foto-Alben (tests/tools/gc-vectors.js). Der Erzeuger läuft als eigener Prozess
 * (er ersetzt Zufall und Zeit), zweimal mit bytegleichem Ergebnis; danach öffnen die App-Module die Vektoren und lehnen die ungültigen ab.
 * Die Prüfsummen unten halten das Format fest: ändern sie sich, die Dateien neu erzeugen und im Webseiten-Repo (tools/tests/fixtures/e2e)
 * ersetzen. Mit E2E_VECTOR_DIR=<Ordner> werden zusätzlich die dort liegenden Dateien verglichen. Nur Testdaten, kein Netz. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const EXPECTED = {
    'albumbild.json': 'b77cda75bcd32abcd6cfcd49170acd6d6ea46eddc499e497a68dec69606bab17',
    'albumschluessel.json': '5335ffd39323bf191e6bfa6ddc6e54f0ff6bebe22d072c9b15376cebcce3d47a',
    'bildbereinigung.json': '9fa2b303a7a86c74108ecb138d752beee77ba3e7b88bc06af8c14696de67b3e5',
    'mitglieder.json': '5239874d666eb4ac391a35677c2825207d96eb93fef3a48fce92afc3f2f29d8d',
    'raumnachricht.json': '92b220b1d78fc5a6fc9b198e2e95401c30dd0e3dd49f8b5cbd538cf3da11e1b7',
    'raumschluessel.json': 'a7a9ce43dae7d09a5dcb095bb2a71f47710aed43da94b85969a851c1fc31b674',
    'signaturen.json': 'c2c9ea19467f0f4968d959013eebd61a3798c3ee4f3e13ef8402a9a633134939',
};

module.exports = test => {
    const { RoomCrypt, devVerify, devSign, keyAt } = require('../backend/roomcrypt');
    const { AlbumCrypt, stripImage, epochOf, kidOf } = require('../backend/albums');
    const { deviceId } = require('../backend/e2ee');
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');
    let files = null;
    const load = () => {
        if (files) return files;
        const run = () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcvec-'));
            try {
                execFileSync(process.execPath, [path.join(__dirname, 'tools', 'gc-vectors.js'), dir], { stdio: ['ignore', 'ignore', 'inherit'] });
                return Object.fromEntries(fs.readdirSync(dir).sort().map(f => [f, fs.readFileSync(path.join(dir, f))]));
            } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        };
        const a = run(), b = run();
        assert.deepStrictEqual(Object.keys(a), Object.keys(b));
        for (const f of Object.keys(a)) assert.ok(a[f].equals(b[f]), f + ': zweiter Lauf nicht bytegleich');
        return (files = a);
    };
    const vec = name => JSON.parse(load()[name + '.json'].toString('utf8'));
    const chat = who => { const store = {}; return { me: () => ({ account: { vrc_id: who } }), key: k => k, get: (k, d) => k in store ? JSON.parse(store[k]) : d, put: (k, v) => { store[k] = JSON.stringify(v); } }; };
    const reader = 'usr_cccccccc-1111-2222-3333-444444444444';
    const roomOpen = (room, from, sid, ck, idx, sigPub, row, devices) => {
        const rc = new RoomCrypt(chat(reader), null);
        assert.ok(rc.onKey(from, { room, sid, ck, idx, sigPub }));
        return rc.decryptRow(room, row, devices, rc.state());
    };
    const albumOpen = (album, v) => {
        const c = new AlbumCrypt(chat(reader), async () => ({ item: v.row }), async () => Buffer.from(v.ct, 'base64'));
        const s = c.state(); c.album(s, album).keys[v.row.kid] = { k: v.key, from: v.row.author, at: 0, mine: false }; c.save(s);
        return c.image(album, v.row.id);
    };
    const plainOf = v => v.in.image !== undefined ? Buffer.from(v.in.clean, 'base64') : (() => {
        const r = v.in.plain_recipe, data = Buffer.alloc(r.data_length);
        for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) & 0xff;
        return Buffer.concat([Buffer.from(r.head_hex, 'hex'), data, Buffer.from(r.tail_hex, 'hex')]);
    })();

    test('E6-V: Vektoren sind wiederholbar erzeugbar und unverändert', () => {
        const f = load();
        assert.deepStrictEqual(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, sha(v)])), EXPECTED);
        const dir = process.env.E2E_VECTOR_DIR;
        if (dir) for (const [k, v] of Object.entries(f)) assert.ok(fs.readFileSync(path.join(dir, k)).equals(v), k + ' weicht vom Ordner ab');
        for (const k of Object.keys(f)) assert.ok(vec(k.slice(0, -5)).invalid.length >= 3, k + ': mindestens drei ungültige Fälle');
    });

    test('E6-V: Raumschlüssel und Raumnachrichten öffnen, ungültige ablehnen', () => {
        const K = vec('raumschluessel'), M = vec('raumnachricht');
        for (const v of K.vectors.filter(x => x.op === 'chain')) for (const s of v.steps) assert.strictEqual(keyAt({ ck0: v.in.ck0, idx0: v.in.idx0 }, s.index).toString('hex'), s.message_key_hex, v.name + ' ' + s.index);
        for (const v of K.invalid) {
            if (v.op === 'chain') assert.throws(() => keyAt(v, v.index), v.name);
            else assert.strictEqual(new RoomCrypt(chat(reader), null).onKey(v.from, v.payload), false, v.name);
        }
        const devs = Object.fromEntries(M.devices.map(d => [d.person, [{ device: d.device, ik_sig: d.pub }]]));
        for (const v of M.vectors.filter(x => x.op === 'message')) {
            const s = v.in.session, out = roomOpen(M.room, v.in.author, s.sid, s.ck0, 0, s.sig_pub, v.row, devs);
            const want = JSON.parse(v.steps.plaintext_json);
            assert.strictEqual(out.verified, true, v.name);
            assert.deepStrictEqual([out.text, out.mid, out.t], [want.text.replace(/[\ud800-\udbff]$/, ''), want.mid, want.t], v.name);   // ältere Fassungen: halbes Zeichen am Ende wird nicht gezeigt
            assert.strictEqual(devSign(M.devices.find(d => d.person === v.in.author).priv_pkcs8, v.steps.device_signature_payload), v.steps.device_signature);
        }
        const r = M.vectors.find(x => x.op === 'report');
        assert.ok(devVerify(r.in.author_pub, r.steps.device_signature_payload, r.body.rsig));
        const sid = M.vectors[0].in.session.sid;
        for (const v of M.invalid) {
            const out = roomOpen(v.room, M.vectors[0].in.author, sid, v.ck0, v.idx0, v.sig_pub, v.row, v.devices || devs);
            if (v.expect === 'nicht bestätigt') assert.strictEqual(out.verified, false, v.name);
            else { assert.strictEqual(out.text, undefined, v.name); assert.ok(v.expect === 'fehlt' ? out.pending : out.broken, v.name); }
        }
    });

    test('E6-V: Albumschlüssel und Albumbilder öffnen, ungültige ablehnen', async () => {
        const K = vec('albumschluessel'), P = vec('albumbild');
        for (const v of K.vectors) if (v.key) assert.strictEqual(kidOf(v.key), v.kid, v.name);
        for (const v of K.invalid) {
            const c = new AlbumCrypt(chat(reader), async () => ({ album: K.album, gen: 1, epoch: epochOf(K.album, 1, v.members), members: v.members.map(x => ({ vrc_id: x })) }), null);
            assert.strictEqual(await c.takeKeys(v.from, K.album, v.payload.keys), 0, v.name);
        }
        const devs = Object.fromEntries(P.devices.map(d => [d.person, d.pub]));
        for (const v of P.vectors.filter(x => x.op === 'photo')) {
            // großes Bild: Chiffretext liegt nicht in der Datei – hier mit den festgehaltenen Zwischenwerten nachgebaut
            const p = v.steps.photo;
            let ct = v.ct;
            if (!ct) { const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(p.aes_key_hex, 'hex'), Buffer.from(p.iv_hex, 'hex')); c.setAAD(Buffer.from(p.aad)); ct = Buffer.concat([c.update(plainOf(v)), c.final(), c.getAuthTag()]).toString('base64'); }
            assert.strictEqual(sha(Buffer.from(ct, 'base64')), v.steps.ct_sha256, v.name);
            const out = await albumOpen(P.album, { key: v.in.key, row: v.row, ct });
            assert.ok(out.body.equals(plainOf(v)), v.name);
            assert.ok(devVerify(devs[v.in.author], v.steps.device_signature_payload, out.meta.rs), v.name);
        }
        const r = P.vectors.find(x => x.op === 'report');
        assert.ok(devVerify(r.in.author_pub, r.steps.device_signature_payload, r.body.rsig));
        for (const v of P.invalid) {
            if (v.expect === 'nicht bestätigt') {
                const out = await albumOpen(v.album, v);
                assert.strictEqual(devVerify(v.author_pub, 'nexus-album-v1\n' + v.album + '\n' + v.row.pid + '\n' + out.meta.at + '\n' + out.meta.sha, out.meta.rs), false, v.name);
            } else await assert.rejects(albumOpen(v.album, v), undefined, v.name);
        }
    });

    test('E6-V: Mitgliederlisten, Signaturen und Bildbereinigung', () => {
        const G = vec('mitglieder'), S = vec('signaturen'), B = vec('bildbereinigung');
        const c = new AlbumCrypt(chat(reader), null, null);
        const state = (album, maxGen) => ({ v: 2, albums: { [album]: { keys: {}, maxGen, mine: null, known: null } } });
        for (const v of G.vectors) {
            if (v.op === 'room_epoch') { assert.strictEqual(sha(Buffer.from(v.input_string)).slice(0, 32), v.epoch, v.name); continue; }
            assert.strictEqual(epochOf(v.in.album, v.in.gen, v.in.members), v.epoch, v.name);
            const info = { gen: v.in.gen, epoch: v.epoch, members: v.in.members.map(x => ({ vrc_id: x })) };
            if (v.in.mv === 2) assert.throws(() => c.checkInfo(v.in.album, info, state(v.in.album, v.in.max_gen_known)), 'mv = 2 kennt diese App noch nicht');
            else assert.strictEqual(c.checkInfo(v.in.album, info, state(v.in.album, v.in.max_gen_known)).lh, v.list_hash, v.name);
        }
        for (const v of G.invalid) assert.throws(() => c.checkInfo(v.album, v.info, state(v.album, v.max_gen_known)), v.name);
        for (const v of S.vectors) {
            if (v.op === 'device_id') { assert.strictEqual(deviceId(v.in.pub), v.device); continue; }
            assert.strictEqual(devSign(v.in.priv_pkcs8, v.in.payload), v.signature, v.name);
            assert.ok(devVerify(v.in.pub, v.in.payload, v.signature), v.name);
        }
        for (const v of S.invalid) assert.strictEqual(devVerify(v.pub, v.payload, v.signature), false, v.name);
        for (const v of B.vectors) { const o = stripImage(Buffer.from(v.in.image, 'base64')); assert.strictEqual(o.buf.toString('base64'), v.out, v.name); assert.strictEqual(o.mime, v.mime); }
        for (const v of B.invalid) assert.throws(() => stripImage(Buffer.from(v.image, 'base64')), v.name);
    });
};
