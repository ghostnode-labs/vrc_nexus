'use strict';
/*
 * GhostCommunity E6-V: Testvektoren für die 🔒-Kanäle und Foto-Alben, damit die Webseite (Browser, E6-3) dieselben Formate nachbauen kann.
 * Aufruf:  node tests/tools/gc-vectors.js <Zielordner>   (Webseiten-Repo: tools/tests/fixtures/e2e)
 *
 * NUR TESTDATEN: alle Schlüssel, Kennungen, „Zufallswerte“ und Zeiten sind fest vorgegeben und als Test erkennbar („TEST…“ in Klartext/Hex).
 * Die Vektoren kommen aus den echten App-Modulen (backend/roomcrypt.js, backend/albums.js). Damit die Ausgabe bytegleich bleibt, ersetzt
 * NUR DIESER Prozess crypto.randomBytes, crypto.generateKeyPairSync('ed25519') und Date.now – am App-Code ändert sich nichts.
 * Zwischenwerte (Nachrichtenschlüssel, AES-Schlüssel, IV, zusätzliche Daten) werden hier nachgerechnet und gegen die Ausgabe der App geprüft.
 * Deshalb nie im Test- oder App-Prozess per require einbinden, immer als eigenen Prozess starten.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

// ---------------------------------------------------------------- fester „Zufall“ und feste Zeit
const T0 = 1767225600000;   // 2026-01-01T00:00:00Z
let clock = T0, counter = 0, label = 'TEST';
const PKCS8_ED = Buffer.from('302e020100300506032b657004220420', 'hex');
const fill = (text, n) => Buffer.from(text.repeat(Math.ceil(n / text.length))).subarray(0, n);
/** je Abschnitt neu beginnen: eine Änderung in einem Abschnitt verschiebt die Werte der anderen nicht */
function section(l) { label = l; counter = 0; clock = T0; }
const testRandom = n => fill('T' + String(++counter).padStart(4, '0') + label, n);   // Zähler vorn: auch 8-Byte-Kennungen bleiben verschieden
function edKey(seed) {
    const privateKey = crypto.createPrivateKey({ key: Buffer.concat([PKCS8_ED, seed]), format: 'der', type: 'pkcs8' });
    return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
}
const rawPub = k => Buffer.from(k.export({ type: 'spki', format: 'der' }).subarray(12));
crypto.randomBytes = testRandom;
crypto.generateKeyPairSync = type => { assert.strictEqual(type, 'ed25519', 'unerwarteter Schlüsseltyp'); return edKey(testRandom(32)); };
Date.now = () => clock;

const B = '../../backend/';
const { RoomCrypt, reportPayload: roomReportPayload, devVerify, devSign, keyAt } = require(B + 'roomcrypt');
const { AlbumCrypt, stripImage, reportPayload: albumReportPayload, kidOf, epochOf } = require(B + 'albums');
const { ghmac, gKeys } = require(B + 'chat');
const { deviceId } = require(B + 'e2ee');
const { crc32 } = require(B + 'tools');

const hex = b => Buffer.from(b).toString('hex');
const b64 = b => Buffer.from(b).toString('base64');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const clone = o => JSON.parse(JSON.stringify(o));
const flip = (b64s, pos) => { const b = Buffer.from(b64s, 'base64'); b[pos < 0 ? b.length + pos : pos] ^= 0x01; return b64(b); };
const gcm = (key, iv, aad, plain) => { const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad); return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]); };
const edSign = (privB64, data) => crypto.sign(null, data, crypto.createPrivateKey({ key: Buffer.from(privB64, 'base64'), format: 'der', type: 'pkcs8' }));

const A = 'usr_aaaaaaaa-1111-2222-3333-444444444444', C = 'usr_cccccccc-1111-2222-3333-444444444444', D = 'usr_dddddddd-1111-2222-3333-444444444444';
const ROOM = 7, ALB = 5;
const GN = 'gn_testtesttest';

/** Testgerät: nur der Signaturschlüssel (Ed25519) ist für Räume und Alben nötig */
function device(who) {
    const seed = fill('TESTKEY-device-' + who + '-', 32), k = edKey(seed), pub = b64(rawPub(k.publicKey));
    return { seed, id: deviceId(pub), idSig: { pub, priv: b64(Buffer.concat([PKCS8_ED, seed])) } };
}
const DEV = { [A]: device('A'), [C]: device('C'), [D]: device('D') };
const pubDevs = v => DEV[v] ? [{ device: DEV[v].id, ik_sig: DEV[v].idSig.pub }] : [];
const devsMap = () => Object.fromEntries(Object.keys(DEV).map(v => [v, pubDevs(v)]));
const devOut = v => ({ person: v, device: DEV[v].id, seed_hex: hex(DEV[v].seed), priv_pkcs8: DEV[v].idSig.priv, pub: DEV[v].idSig.pub });

const roomEpoch = (room, ids) => sha(Buffer.from('nexus-room-epoch|' + room + '|' + [...ids].sort().join(','))).slice(0, 32);   // wie rm_epoch (PHP)

/** Ein „Chat“ ohne Netz: Speicher im Speicher, 1:1-Versand direkt an die Empfänger; alle Steuernachrichten werden mitgeschrieben */
function fakeChat(who, net, sent) {
    const store = {};
    return {
        me: () => ({ account: { vrc_id: who } }), key: k => k + ':' + who, device: async () => DEV[who],
        get: (k, d) => k in store ? JSON.parse(store[k]) : d, put: (k, v) => { store[k] = JSON.stringify(v); },
        sendPayload: async (to, p) => { sent.push({ from: who, to, payload: clone(p) }); if (net[to]) await net[to](who, clone(p)); },
    };
}

/** Attrappe der Webseite für 🔒-Kanäle (nur Chiffretext) */
function roomWorld(members) {
    const W = { members: new Set(members), rows: [], sent: [], reports: [], p: {} }, net = {};
    const call = who => async (a, b) => {
        const ids = [...W.members].sort(), epoch = roomEpoch(ROOM, ids);
        if (a === 'enc_members') return { room: ROOM, epoch, members: ids.map(v => ({ vrc_id: v, devices: pubDevs(v) })) };
        if (a === 'enc_post') {
            assert.strictEqual(b.epoch, epoch);
            const row = { id: W.rows.length + 1, author: who, device: b.dev, mid: b.mid, env: clone(b.env), created: Math.floor(clock / 1000), deleted: false };
            W.rows.push(row); return { id: row.id, created: row.created };
        }
        if (a === 'enc_history') return { items: clone(W.rows) };
        if (a === 'enc_report') { W.reports.push(clone(b)); return { ok: true }; }
        throw new Error('unbekannt ' + a);
    };
    for (const v of Object.keys(DEV)) {
        W.p[v] = new RoomCrypt(fakeChat(v, net, W.sent), call(v));
        net[v] = async (from, p) => { if (p.t === 'rkey') assert.ok(W.p[v].onKey(from, p)); };
    }
    W.peer = (reader, author, sid) => W.p[reader].state().rooms[ROOM].peers[author + '|' + sid];
    return W;
}

/** Zwischenwerte einer Raumnachricht nachrechnen und gegen die App-Ausgabe prüfen */
function roomSteps(W, row) {
    const my = W.p[row.author].state().rooms[ROOM].my, peer = W.peer(row.author, row.author, row.env.s);
    const i = row.env.i, mk = keyAt(peer, i), [key, iv] = gKeys(mk);
    const aad = 'nexus-room|' + ROOM + '|' + row.env.s + '|' + i;
    const msg = W.p[row.author].state().rooms[ROOM].cache[row.id];
    const { id, author, created, verified, ...plainObj } = msg;
    const plain = JSON.stringify(plainObj);
    const ct = gcm(key, iv, Buffer.from(aad), Buffer.from(plain));
    assert.strictEqual(b64(ct), row.env.c, 'Raumnachricht: nachgerechneter Chiffretext = App');
    assert.strictEqual(b64(edSign(my.sigPriv, Buffer.concat([Buffer.from(aad), ct]))), row.env.sig);
    const rsData = roomReportPayload(ROOM, msg.mid, msg.at, msg.text);
    assert.strictEqual(msg.rs, devSign(DEV[row.author].idSig.priv, rsData));
    return { message_key_hex: hex(mk), aes_key_hex: hex(key), iv_hex: hex(iv), aad, plaintext_json: plain, device_signature_payload: rsData, device_signature: msg.rs };
}

const sessionOf = (W, who) => { const m = W.p[who].state().rooms[ROOM].my; return { sid: m.sid, ck0: W.peer(who, who, m.sid).ck0, sig_priv_pkcs8: m.sigPriv, sig_pub: m.sigPub, epoch: m.epoch, idx: m.idx, count: m.count, created: m.created }; };

// ---------------------------------------------------------------- 1. Raumschlüssel und Schlüsselwechsel
async function raumschluessel() {
    section('TESTRK');
    const W = roomWorld([A, C, D]);
    await W.p[A].ensure(ROOM);
    const s1 = sessionOf(W, A), rkey = W.sent.find(x => x.to === C).payload;
    const vectors = [];
    vectors.push({ name: 'neue-sitzung', op: 'rkey', hinweis: 'Steuernachricht an jedes andere Mitglied (und die eigenen anderen Geräte), nur über die 1:1-Sitzung. id und at sind Teil jeder Steuernachricht.',
        in: { room: ROOM, from: A, members: [A, C, D], epoch: s1.epoch }, session: s1, payload: rkey, recipients: W.sent.map(x => x.to) });

    // Kette: Index 0, 1, 99 und die Grenze 2000 Schritte
    const peer = W.peer(C, A, s1.sid);
    const chain = (p, i) => {
        let ck = Buffer.from(p.ck0, 'base64');
        for (let k = p.idx0; k < i; k++) ck = ghmac(ck, 2);
        const mk = keyAt(p, i), [key, iv] = gKeys(mk);
        assert.strictEqual(hex(ghmac(ck, 1)), hex(mk));
        return { index: i, chain_key_hex: hex(ck), message_key_hex: hex(mk), aes_key_hex: hex(key), iv_hex: hex(iv) };
    };
    vectors.push({ name: 'kette', op: 'chain', hinweis: 'message_key = HMAC-SHA256(ck, 0x01); ck weiter = HMAC-SHA256(ck, 0x02); (aes_key, iv) = HKDF-SHA256(ikm = message_key, salt = 32 Nullbytes, info = "NexusGroupMsg-v1", 44 Byte).',
        in: { ck0: s1.ck0, idx0: 0 }, steps: [0, 1, 2, 99, 2000].map(i => chain(peer, i)) });
    vectors.push({ name: 'kette-mit-anfangsindex', op: 'chain', hinweis: 'rkey mit idx > 0: die Kette beginnt dort; höchstens 2000 Schritte ab idx0.',
        in: { ck0: s1.ck0, idx0: 5 }, steps: [5, 6, 2005].map(i => chain({ ck0: s1.ck0, idx0: 5 }, i)) });

    // Schlüsselwechsel
    const rotate = async (name, hinweis, change, expectNew, force) => {
        const before = sessionOf(W, A);
        W.sent.length = 0;
        const at = change();
        await W.p[A].ensure(ROOM, force);
        const after = sessionOf(W, A);
        assert.strictEqual(after.sid !== before.sid, expectNew, name);
        vectors.push({ name, op: 'rotation', hinweis, in: { previous: before, now_ms: clock, members: [...W.members].sort(), epoch: roomEpoch(ROOM, [...W.members]), force: !!force },
            new_session: expectNew, session: after, recipients: W.sent.map(x => x.to), payload: W.sent.length ? W.sent[0].payload : null, ...(at || {}) });
    };
    await rotate('kein-wechsel-kurz-vor-7-tagen', 'Alter = 7 Tage minus 1 ms: Sitzung bleibt, nichts wird verschickt.', () => { clock = sessionOf(W, A).created + 7 * 86400000 - 1; }, false);
    await rotate('wechsel-nach-7-tagen', 'Alter >= 7 Tage: neue Sitzung.', () => { clock = sessionOf(W, A).created + 7 * 86400000; }, true);
    await rotate('wechsel-bei-neuer-epoche', 'Mitglied entfernt: neue Epoche, neue Sitzung; die entfernte Person bekommt nichts.', () => { W.members.delete(D); }, true);
    for (let n = 0; n < 99; n++) await W.p[A].send(ROOM, { text: 'TEST ' + n });
    await rotate('kein-wechsel-bei-99-nachrichten', 'count = 99: Sitzung bleibt.', () => {}, false);
    await W.p[A].send(ROOM, { text: 'TEST 99' });
    const hundredth = W.rows[W.rows.length - 1];
    vectors.push({ name: 'nachricht-index-99', op: 'message_index', hinweis: '100. Nachricht einer Sitzung (letzte vor dem Wechsel).', in: { room: ROOM, ck0: sessionOf(W, A).ck0, idx0: 0, sig_pub: sessionOf(W, A).sig_pub }, row: hundredth, steps: roomSteps(W, hundredth) });
    await rotate('wechsel-nach-100-nachrichten', 'count >= 100: neue Sitzung.', () => {}, true);
    await rotate('wechsel-erzwungen', 'force (nach Fehler „(epoch)“ beim Senden).', () => {}, true, true);

    const bad = (name, change) => ({ name, op: 'rkey', expect: 'abgelehnt', from: A, payload: Object.assign({}, rkey, change) });
    const invalid = [
        bad('rkey-schluessel-31-byte', { ck: b64(Buffer.from(rkey.ck, 'base64').subarray(1)) }),
        bad('rkey-signaturschluessel-33-byte', { sigPub: b64(Buffer.concat([Buffer.from(rkey.sigPub, 'base64'), Buffer.from([1])])) }),
        bad('rkey-sitzungskennung-ungueltig', { sid: rkey.sid.toUpperCase().replace(/[0-9]/g, 'X') }),
        bad('rkey-ohne-raum', { room: 0 }),
        { name: 'kette-index-vor-anfang', op: 'chain', expect: 'abgelehnt', ck0: s1.ck0, idx0: 5, index: 4 },
        { name: 'kette-mehr-als-2000-schritte', op: 'chain', expect: 'abgelehnt', ck0: s1.ck0, idx0: 0, index: 2001 },
    ];
    for (const v of invalid) {
        if (v.op === 'rkey') assert.strictEqual(W.p[C].onKey(v.from, v.payload), false, v.name);
        else assert.throws(() => keyAt(v, v.index), v.name);
    }
    return { format: 'raumschluessel', room: ROOM, constants: { rotate_messages: 100, rotate_ms: 7 * 86400000, max_steps: 2000 }, vectors, invalid };
}

// ---------------------------------------------------------------- 2. Raumnachricht
async function raumnachricht() {
    section('TESTRM');
    const W = roomWorld([A, C]);
    const vectors = [];
    const add = async (name, who, body, hinweis) => {
        clock += 1000;
        const r = await W.p[who].send(ROOM, body);
        const row = W.rows.find(x => x.id === r.id), s = sessionOf(W, who);
        const st = W.p[C].state(), out = W.p[C].decryptRow(ROOM, row, devsMap(), st);
        assert.strictEqual(out.verified, true, name);
        vectors.push({ name, op: 'message', ...(hinweis ? { hinweis } : {}), in: { room: ROOM, author: who, send: body, at: clock, session: { sid: s.sid, ck0: s.ck0, index: row.env.i, sig_priv_pkcs8: s.sig_priv_pkcs8, sig_pub: s.sig_pub } },
            steps: roomSteps(W, row), row });
        return r;
    };
    const first = await add('einfach', A, { text: 'TEST Hallo Raum' });
    await add('umlaute-emoji', A, { text: 'TEST äöüÄÖÜß € „Zitat“ 🦊👨‍👩‍👧 é ≠ é\n\t"Anführung" \\ \u0001\u2028' }, 'UTF-8; die Reihenfolge der JSON-Felder und die Schreibweise von JSON.stringify sind Teil des Vektors (gleich in Node und Browser).');
    await add('leerer-text', C, { text: '' }, 'Die Oberfläche der App lässt leere Nachrichten (t = msg) nicht zu, das Format schon.');
    await add('reaktion', C, { t: 'react', ref: first.mid, emoji: '🔥' }, 'Steuernachricht: text leer, ref + emoji.');
    await add('bearbeiten', A, { t: 'edit', ref: first.mid, text: 'TEST geändert' });
    await add('antwort', C, { reply: first.mid, text: 'TEST Antwort' });
    await add('laenge-4000', A, { text: 'ä€🦊x'.repeat(800) }, 'Größte Länge: 4000 UTF-16-Einheiten (String.length).');
    await add('laenge-4001-gekuerzt', A, { text: 'T'.repeat(4000) + 'Z' }, 'Alles über 4000 UTF-16-Einheiten schneidet der Sender ab.');
    await add('kuerzung-teilt-emoji', A, { text: 'T'.repeat(3999) + '🦊' }, 'Die Kürzung teilt nie ein Zeichen: 3999 UTF-16-Einheiten, das angeschnittene Emoji fällt ganz weg (wie GcE2ECore.cut).');
    assert.strictEqual(JSON.parse(vectors[vectors.length - 1].steps.plaintext_json).text.length, 3999);
    await add('halbes-zeichen-aeltere-app', A, { text: 'T'.repeat(3999) + '\ud83e' }, 'So senden App-Fassungen bis 9.9.9: im JSON steht \\ud83e, beim Hashen (UTF-8) wird daraus U+FFFD. Nur zum Empfangen – angezeigt wird ohne das halbe Zeichen.');
    assert.strictEqual(JSON.parse(vectors[vectors.length - 1].steps.plaintext_json).text.length, 4000);

    // Melden
    clock += 1000;
    const item = vectors[0].row;
    const st = W.p[C].state(); W.p[C].decryptRow(ROOM, item, devsMap(), st); W.p[C].save(st);
    await W.p[C].report(ROOM, item.id, 'TEST Grund');
    vectors.push({ name: 'melden', op: 'report', in: { room: ROOM, reporter: C, author: A, message_id: item.id, mid: item.mid, author_device: DEV[A].id, author_pub: DEV[A].idSig.pub },
        steps: { device_signature_payload: roomReportPayload(ROOM, item.mid, W.reports[0].ts, W.reports[0].text) }, body: W.reports[0] });

    // ungültige Fälle: alle gehen von „einfach“ aus
    const base = vectors[0], sess = base.in.session, st0 = base.steps;
    const resign = (room, sid, i, c) => b64(edSign(sess.sig_priv_pkcs8, Buffer.concat([Buffer.from('nexus-room|' + room + '|' + sid + '|' + i), Buffer.from(c, 'base64')])));
    const withAad = aad => b64(gcm(Buffer.from(st0.aes_key_hex, 'hex'), Buffer.from(st0.iv_hex, 'hex'), Buffer.from(aad), Buffer.from(st0.plaintext_json)));
    const good = { room: ROOM, ck0: sess.ck0, idx0: 0, sig_pub: sess.sig_pub, row: base.row };
    const bad = (name, change, hinweis) => Object.assign({ name, op: 'open', expect: 'abgelehnt' }, hinweis ? { hinweis } : {}, clone(good), change);
    const env = e => ({ row: Object.assign({}, base.row, { env: Object.assign({}, base.row.env, e) }) });
    const otherCk = b64(fill('TESTKEY-wrong-chain-', 32));
    const badCt = flip(base.row.env.c, 0), badTag = flip(base.row.env.c, -1), short = b64(Buffer.from(base.row.env.c, 'base64').subarray(0, 16));
    const aadRoom = withAad('nexus-room|8|' + sess.sid + '|0'), aadIdx = withAad('nexus-room|' + ROOM + '|' + sess.sid + '|1');
    const invalid = [
        bad('falscher-kettenschluessel', { ck0: otherCk }),
        bad('falscher-signaturschluessel', { sig_pub: DEV[A].idSig.pub }),
        bad('byte-geaendert-chiffretext', env({ c: badCt })),
        bad('byte-geaendert-signatur', env({ sig: flip(base.row.env.sig, 0) })),
        bad('byte-geaendert-neu-signiert', env({ c: badCt, sig: resign(ROOM, sess.sid, 0, badCt) }), 'Signatur passt, AES-GCM muss ablehnen.'),
        bad('pruefsumme-geaendert-neu-signiert', env({ c: badTag, sig: resign(ROOM, sess.sid, 0, badTag) })),
        bad('zu-kurz-neu-signiert', env({ c: short, sig: resign(ROOM, sess.sid, 0, short) })),
        bad('falscher-raum', { room: 8 }),
        bad('falsche-zusatzdaten-raum-neu-signiert', env({ c: aadRoom, sig: resign(ROOM, sess.sid, 0, aadRoom) }), 'Mit AAD für Raum 8 verschlüsselt, Signatur passt: AES-GCM muss ablehnen.'),
        bad('falsche-zusatzdaten-index-neu-signiert', env({ c: aadIdx, sig: resign(ROOM, sess.sid, 0, aadIdx) })),
        bad('falscher-index', env({ i: 1 })),
        bad('falsche-nachrichtenkennung', { row: Object.assign({}, base.row, { mid: '0000000000000000' }) }, 'mid in der Zeile passt nicht zur verschlüsselten mid.'),
    ];
    invalid.push(bad('unbekannte-sitzung', Object.assign(env({ s: '0000000000000000' }), { expect: 'fehlt' }), 'Kein Schlüssel: „noch nicht lesbar“, kein Klartext.'));
    for (const v of invalid) {
        const rc = new RoomCrypt(fakeChat(C, {}, []), null);
        assert.ok(rc.onKey(A, { room: v.room, sid: sess.sid, ck: v.ck0, idx: v.idx0, sigPub: v.sig_pub }));
        const out = rc.decryptRow(v.room, v.row, devsMap(), rc.state());
        assert.ok(out.text === undefined && (v.expect === 'fehlt' ? out.pending : out.broken), v.name);
    }
    // Geräte-Signatur: Nachricht lesbar, aber „nicht bestätigt“
    const unverified = (name, change) => {
        const v = Object.assign({ name, op: 'open', expect: 'nicht bestätigt' }, clone(good), { devices: devsMap() }, change);
        const rc = new RoomCrypt(fakeChat(C, {}, []), null);
        rc.onKey(A, { room: ROOM, sid: sess.sid, ck: v.ck0, idx: 0, sigPub: v.sig_pub });
        const out = rc.decryptRow(ROOM, v.row, v.devices, rc.state());
        assert.ok(out.text === 'TEST Hallo Raum' && out.verified === false, name);
        return v;
    };
    invalid.push(unverified('geraetesignatur-anderer-schluessel', { devices: { [A]: [{ device: DEV[A].id, ik_sig: DEV[C].idSig.pub }] } }));
    invalid.push(unverified('geraetesignatur-geraet-unbekannt', { devices: { [A]: [] } }));
    const forged = JSON.stringify(Object.assign(JSON.parse(st0.plaintext_json), { text: 'TEST Hallo Raum', at: JSON.parse(st0.plaintext_json).at + 1 }));
    const fct = b64(gcm(Buffer.from(st0.aes_key_hex, 'hex'), Buffer.from(st0.iv_hex, 'hex'), Buffer.from(st0.aad), Buffer.from(forged)));
    invalid.push(unverified('geraetesignatur-zeit-geaendert', env({ c: fct, sig: resign(ROOM, sess.sid, 0, fct) })));
    return { format: 'raumnachricht', room: ROOM, devices: [devOut(A), devOut(C)], envelope: '{v:1, s:sid, i:index, c:base64(AES-256-GCM(JSON) + 16 Byte Prüfsumme), sig:base64(Ed25519 der Sitzung über aad + c)}', vectors, invalid };
}

// ---------------------------------------------------------------- Foto-Alben
/** Attrappe von nexusalbum.php: gen steigt bei jeder Änderung der Mitgliederliste */
function albumWorld(members) {
    const W = { members: new Set(members), gen: 0, mh: '', rows: [], blobs: {}, sent: [], reports: [], p: {} }, net = {};
    W.info = () => {
        const ids = [...W.members].sort(), h = ids.join(',');
        if (h !== W.mh) { W.gen++; W.mh = h; }
        return { album: ALB, gen: W.gen, epoch: epochOf(ALB, W.gen, ids), members: ids.map(v => ({ vrc_id: v, name: 'TEST ' + v.slice(4, 5).toUpperCase(), devices: pubDevs(v) })) };
    };
    const call = who => async (a, b) => {
        if (a === 'members') return W.info();
        if (a === 'put') {
            assert.strictEqual(b.epoch, W.info().epoch);
            const id = W.rows.length + 1;
            W.blobs[id] = Buffer.from(b.ct, 'base64');
            W.rows.push({ id, pid: b.pid, kid: b.kid, author: who, device: b.dev, meta: b.meta, size: W.blobs[id].length, created: Math.floor(clock / 1000) });
            return { ok: true, id };
        }
        if (a === 'photo') return { item: clone(W.rows.find(r => r.id === b.photo)) };
        if (a === 'report') { W.reports.push(clone(b)); return { ok: true }; }
        throw new Error('unbekannt ' + a);
    };
    W.person = v => {
        const c = new AlbumCrypt(fakeChat(v, net, W.sent), call(v), async (a, b) => Buffer.from(W.blobs[b.photo]));
        net[v] = async (from, p) => { await c.onPayload(from, p); };
        return (W.p[v] = c);
    };
    for (const v of members) W.person(v);
    W.keys = v => (W.p[v].state().albums[ALB] || { keys: {} }).keys;
    return W;
}

const kidSteps = k => ({ key: k, kid: kidOf(k), kid_full_hmac_hex: hex(crypto.createHmac('sha256', Buffer.from(k, 'base64')).update('nexus-album-kid').digest()) });

// 3. Albumschlüssel
async function albumschluessel() {
    section('TESTAK');
    const W = albumWorld([A, C, D]);
    const vectors = [];
    const r1 = await W.p[A].ensure(ALB);
    vectors.push({ name: 'neuer-schluessel', op: 'akey', hinweis: 'kid = erste 16 Hex-Zeichen von HMAC-SHA256(Schlüssel, "nexus-album-kid").', in: { album: ALB, from: A, info: r1.info }, ...kidSteps(r1.k),
        payload: W.sent.find(x => x.to === C).payload, recipients: W.sent.map(x => x.to) });
    W.sent.length = 0; W.members.delete(D); clock += 1000;
    const r2 = await W.p[A].ensure(ALB);
    assert.notStrictEqual(r2.kid, r1.kid);
    vectors.push({ name: 'schluesselwechsel', op: 'akey', hinweis: 'Mitglied entfernt: gen steigt, neuer eigener Schlüssel. Ältere Schlüssel gehen nur zum Lesen mit, der neue steht zuerst.', in: { album: ALB, from: A, info: r2.info }, previous_kid: r1.kid, ...kidSteps(r2.k),
        payload: W.sent.find(x => x.to === C).payload, recipients: W.sent.map(x => x.to) });
    W.sent.length = 0;
    const r3 = await W.p[A].ensure(ALB);
    assert.strictEqual(r3.kid, r2.kid); assert.strictEqual(W.sent.length, 0);
    vectors.push({ name: 'kein-wechsel', op: 'akey_keep', hinweis: 'Gleiche gen, Liste und Epoche: nichts Neues, nichts verschickt.', in: { album: ALB, info: r3.info }, kid: r3.kid });

    // Schlüssel erfragen und beantworten
    W.sent.length = 0;
    W.members.add(D);
    const E = W.person(D);   // D neu ohne Schlüssel (leerer Speicher)
    clock += 11 * 60000;
    await E.request(ALB, { [A]: new Set([r1.kid, r2.kid]) });
    assert.deepStrictEqual(W.sent.map(x => x.payload.t), ['akreq', 'akey']);
    vectors.push({ name: 'schluessel-erfragen', op: 'akreq', hinweis: 'Antwort nur an aktuelle Mitglieder, nur die erfragten kids, je Person höchstens alle 10 Minuten.', in: { album: ALB, asker: D, holder: A, members: [...W.members].sort() },
        payload: W.sent[0].payload, answer: W.sent[1].payload });

    const reader = new AlbumCrypt(fakeChat(C, {}, []), async () => W.info(), null);
    const good = vectors[1].payload, k = good.keys[0];
    const invalid = [];
    const bad = async (name, from, keys, hinweis) => {
        const n = await reader.takeKeys(from, ALB, keys);
        assert.strictEqual(n, 0, name);
        invalid.push({ name, op: 'akey', expect: 'abgelehnt', ...(hinweis ? { hinweis } : {}), from, members: [...W.members].sort(), payload: Object.assign({}, good, { keys }) });
    };
    await bad('schluessel-passt-nicht-zur-kid', A, [{ kid: k.kid, k: b64(fill('TESTKEY-wrong-album-', 32)) }]);
    await bad('byte-geaendert-schluessel', A, [{ kid: k.kid, k: flip(k.k, 0) }]);
    await bad('byte-geaendert-kid', A, [{ kid: (k.kid[0] === '0' ? '1' : '0') + k.kid.slice(1), k: k.k }]);
    const k31 = b64(Buffer.from(k.k, 'base64').subarray(1));
    await bad('schluessel-31-byte', A, [{ kid: kidOf(k31), k: k31 }]);
    await bad('absender-kein-mitglied', 'usr_ffffffff-1111-2222-3333-444444444444', [k]);
    return { format: 'albumschluessel', album: ALB, constants: { max_keys: 2000, request_gap_ms: 600000 }, vectors, invalid };
}

// ---------------------------------------------------------------- Testbilder
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = () => { const b = Buffer.alloc(13); b.writeUInt32BE(2, 0); b.writeUInt32BE(2, 4); b[8] = 8; b[9] = 2; return b; };
const simplePng = () => Buffer.concat([PNG_SIG, chunk('IHDR', ihdr()), chunk('IDAT', idat()), chunk('IEND', Buffer.alloc(0))]);
function idat() {
    const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
    let a = 1, b = 0; for (const x of raw) { a = (a + x) % 65521; b = (b + a) % 65521; }
    const ad = Buffer.alloc(4); ad.writeUInt32BE(((b << 16) | a) >>> 0);
    return Buffer.concat([Buffer.from([0x78, 0x01, 0x01, raw.length, 0, 255 - raw.length, 255]), raw, ad]);
}

// 4. Albumbild
async function albumbild() {
    section('TESTAB');
    const W = albumWorld([A, C]);
    const vectors = [];
    const parts = (k, row, part) => {
        const o = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(k, 'base64'), Buffer.from(row.pid, 'hex'), Buffer.from('nexus-album2-' + part + '|' + ALB), 44));
        return { hkdf_info: 'nexus-album2-' + part + '|' + ALB, hkdf_salt_hex: row.pid, aes_key_hex: hex(o.subarray(0, 32)), iv_hex: hex(o.subarray(32)), aad: 'nexus-album2|' + ALB + '|' + row.kid + '|' + row.pid + '|' + part };
    };
    const enc = (p, plain) => gcm(Buffer.from(p.aes_key_hex, 'hex'), Buffer.from(p.iv_hex, 'hex'), Buffer.from(p.aad), plain);
    const add = async (name, image, caption, hinweis, recipe) => {
        clock += 1000;
        const r = await W.p[A].upload(ALB, image, caption);
        const row = W.rows.find(x => x.id === r.id), k = W.keys(A)[row.kid].k, clean = stripImage(image).buf;
        const opened = await W.p[C].image(ALB, row.id);
        assert.ok(opened.body.equals(clean), name);
        const metaJson = JSON.stringify(opened.meta), photo = parts(k, row, 'photo'), meta = parts(k, row, 'meta');
        assert.strictEqual(b64(enc(meta, Buffer.from(metaJson))), row.meta, name + ': Metadaten nachgerechnet');
        const ct = enc(photo, clean);
        assert.ok(ct.equals(W.blobs[row.id]), name + ': Bild nachgerechnet');
        const payload = albumReportPayload(ALB, row.pid, opened.meta.at, opened.meta.sha);
        assert.strictEqual(opened.meta.rs, devSign(DEV[A].idSig.priv, payload));
        const big = !!recipe;
        vectors.push({ name, op: 'photo', ...(hinweis ? { hinweis } : {}), in: { album: ALB, author: A, key: k, kid: row.kid, pid: row.pid, at: opened.meta.at, caption, ...(big ? { plain_recipe: recipe } : { image: b64(image), clean: b64(clean) }) },
            steps: { plain_sha256: sha(clean), plain_length: clean.length, photo, meta, meta_json: metaJson, device_signature_payload: payload, device_signature: opened.meta.rs, ct_sha256: sha(ct), ct_length: ct.length },
            ...(big ? {} : { ct: b64(ct) }), row });
        return row;
    };
    const png = simplePng();
    await add('einfach', png, 'TEST Bild');
    await add('umlaute-emoji', png, 'TEST Grüße aus „Köln“ 🦊📸\n2. Zeile');
    await add('leere-unterschrift', png, '');
    await add('unterschrift-500', png, 'ü'.repeat(498) + '🦊', 'Größte Länge: 500 UTF-16-Einheiten.');
    await add('unterschrift-zu-lang', png, 'T'.repeat(499) + '🦊', 'Die Kürzung teilt nie ein Zeichen: 499 UTF-16-Einheiten.');
    await add('unterschrift-halbes-zeichen-aeltere-app', png, 'T'.repeat(499) + '\ud83e', 'So senden App-Fassungen bis 9.9.9 (\\ud83e bleibt stehen). Nur zum Empfangen.');

    // größtes Bild, das die Webseite annimmt: Chiffretext = 12 MB
    const size = 12 * 1048576 - 16;
    const head = Buffer.concat([PNG_SIG, chunk('IHDR', ihdr())]), iend = chunk('IEND', Buffer.alloc(0));
    const n = size - head.length - iend.length - 12;
    const data = Buffer.alloc(n); for (let i = 0; i < n; i++) data[i] = (i * 31 + 7) & 0xff;
    const block = chunk('IDAT', data);
    const recipe = { beschreibung: 'head_hex, dann data_length Bytes mit data[i] = (i*31+7) & 0xff, dann tail_hex', head_hex: hex(Buffer.concat([head, block.subarray(0, 8)])), data_length: n, tail_hex: hex(Buffer.concat([block.subarray(block.length - 4), iend])) };
    const largeImg = Buffer.concat([head, block, iend]);
    assert.strictEqual(largeImg.length, size);
    await add('groesstes-bild', largeImg, 'TEST 12 MB', 'album_max_mb (Standard 12) gilt für den Chiffretext; ct und Bild stehen nur als Rezept + SHA-256 da.', recipe);

    // leeres Bild ist kein gültiges Format
    await assert.rejects(W.p[A].upload(ALB, Buffer.alloc(0), ''));

    // Melden
    clock += 1000;
    await W.p[C].report(ALB, 1, 'TEST Grund');
    vectors.push({ name: 'melden', op: 'report', in: { album: ALB, reporter: C, author: A, author_device: DEV[A].id, author_pub: DEV[A].idSig.pub, pid: W.rows[0].pid }, steps: { device_signature_payload: vectors[0].steps.device_signature_payload }, body: W.reports[0] });

    const base = vectors[0], row = base.row, key = base.in.key, st = base.steps, clean = Buffer.from(base.in.clean, 'base64');
    const good = { album: ALB, key, row, ct: base.ct };
    const bad = (name, change, hinweis) => Object.assign({ name, op: 'open', expect: 'abgelehnt' }, hinweis ? { hinweis } : {}, clone(good), change);
    const otherKey = b64(fill('TESTKEY-wrong-album-', 32));
    const rowWith = o => ({ row: Object.assign({}, row, o) });
    const otherAad = (p, aad) => Object.assign({}, p, { aad });
    const metaEnc = obj => ({ row: Object.assign({}, row, { meta: b64(enc(st.meta, Buffer.from(JSON.stringify(obj)))) }) });
    const meta = JSON.parse(st.meta_json);
    const invalid = [
        bad('falscher-schluessel', { key: otherKey }),
        bad('byte-geaendert-metadaten', rowWith({ meta: flip(row.meta, 0) })),
        bad('byte-geaendert-bild', { ct: flip(base.ct, 0) }),
        bad('byte-geaendert-pruefsumme', { ct: flip(base.ct, -1) }),
        bad('bild-abgeschnitten', { ct: b64(Buffer.from(base.ct, 'base64').subarray(0, 16)) }),
        bad('falsches-album', { album: 6 }),
        bad('falsche-bildkennung', rowWith({ pid: '00000000000000000000000000000000' })),
        bad('falsche-zusatzdaten-metadaten', rowWith({ meta: b64(enc(otherAad(st.meta, 'nexus-album2|6|' + row.kid + '|' + row.pid + '|meta'), Buffer.from(st.meta_json))) }), 'Schlüssel und IV richtig, nur die zusätzlichen Daten falsch.'),
        bad('falsche-zusatzdaten-bild', { ct: b64(enc(otherAad(st.photo, st.photo.aad.replace('|photo', '|meta')), clean)) }, 'Schlüssel und IV richtig, nur die zusätzlichen Daten falsch.'),
        bad('metadaten-als-bild', { ct: row.meta }),
        bad('anderes-geraet-in-zeile', rowWith({ device: DEV[C].id })),
        bad('unbekanntes-format', metaEnc(Object.assign({}, meta, { v: 3 }))),
        bad('pruefsumme-des-bildes-falsch', metaEnc(Object.assign({}, meta, { sha: sha(Buffer.from('TEST anderes Bild')) }))),
    ];
    for (const v of invalid) {
        const c = new AlbumCrypt(fakeChat(C, {}, []), async () => ({ item: v.row }), async () => Buffer.from(v.ct, 'base64'));
        const s = c.state(); c.album(s, v.album).keys[v.row.kid] = { k: v.key, from: A, at: 0, mine: false }; c.save(s);
        await assert.rejects(c.image(v.album, v.row.id), undefined, v.name);
    }
    // Geräte-Signatur: Bild lesbar, aber „nicht bestätigt“
    for (const [name, change, pub] of [['geraetesignatur-anderer-schluessel', {}, DEV[C].idSig.pub], ['geraetesignatur-zeit-geaendert', { at: meta.at + 1 }, DEV[A].idSig.pub], ['geraetesignatur-byte-geaendert', { rs: flip(meta.rs, 0) }, DEV[A].idSig.pub]]) {
        const m = Object.assign({}, meta, change);
        assert.strictEqual(devVerify(pub, albumReportPayload(ALB, row.pid, m.at, m.sha), m.rs), false, name);
        invalid.push(Object.assign({ name, op: 'open', expect: 'nicht bestätigt', author_pub: pub }, clone(good), metaEnc(m)));
    }
    return { format: 'albumbild', album: ALB, devices: [devOut(A), devOut(C)], layout: 'ct und meta = AES-256-GCM-Chiffretext + 16 Byte Prüfsumme; meta zusätzlich Base64', vectors, invalid };
}

// ---------------------------------------------------------------- 5. Mitgliederliste (Epochen)
async function mitglieder() {
    section('TESTMG');
    const vectors = [], invalid = [];
    const listHash = ids => sha(Buffer.from(ids.join(','))).slice(0, 32);
    for (const [name, ids, hinweis] of [['raum-zwei', [A, C]], ['raum-drei', [A, C, D]], ['raum-leer', []], ['raum-mit-gn', [GN, A, C].sort(), 'gn-Konto: öffentliche Kennung.'], ['raum-100', Array.from({ length: 100 }, (x, i) => 'usr_' + String(i).padStart(8, '0') + '-1111-2222-3333-444444444444'), 'Größte Liste (100).']]) {
        vectors.push({ name, op: 'room_epoch', ...(hinweis ? { hinweis } : {}), in: { room: ROOM, members: ids }, input_string: 'nexus-room-epoch|' + ROOM + '|' + ids.join(','), epoch: roomEpoch(ROOM, ids) });
    }
    const c = new AlbumCrypt(fakeChat(A, {}, []), null, null);
    const info = (gen, ids, extra) => Object.assign({ album: ALB, gen, epoch: epochOf(ALB, gen, ids), members: ids.map(v => ({ vrc_id: v })) }, extra);
    for (const [name, gen, ids, hinweis] of [['album-erste', 1, [A, C]], ['album-nach-wechsel', 2, [A]], ['album-alte-kurze-kennung', 3, ['abc123defg', A], 'Ältere VRChat-Kennungen haben 10 Zeichen.'], ['album-100', 4, Array.from({ length: 100 }, (x, i) => 'usr_' + String(i).padStart(8, '0') + '-1111-2222-3333-444444444444'), 'Größte Liste (100).']]) {
        const r = c.checkInfo(ALB, info(gen, ids));
        assert.strictEqual(r.lh, listHash(ids));
        vectors.push({ name, op: 'album_epoch', ...(hinweis ? { hinweis } : {}), in: { album: ALB, gen, members: ids, max_gen_known: name === 'album-erste' ? 0 : gen - 1 }, input_string: 'nexus-album-epoch|' + ALB + '|' + gen + '|' + ids.join(','), epoch: epochOf(ALB, gen, ids), list_hash: r.lh });
    }
    const gnIds = [GN, A].sort();
    vectors.push({ name: 'album-mv2-mit-gn', op: 'album_epoch', hinweis: 'Format mv = 2 (Plan 3.3): Epoche über die öffentlichen Kennungen. Die App 9.9.9 lehnt gn_ noch ab (E6-6); die Epoche selbst rechnet ihre epochOf.', in: { album: ALB, gen: 5, members: gnIds, max_gen_known: 4, mv: 2 },
        input_string: 'nexus-album-epoch|' + ALB + '|5|' + gnIds.join(','), epoch: epochOf(ALB, 5, gnIds), list_hash: listHash(gnIds) });

    const bad = (name, i, maxGen, hinweis) => {
        const st = { v: 2, albums: { [ALB]: { keys: {}, maxGen, mine: null, known: null } } };
        assert.throws(() => c.checkInfo(ALB, i, st), undefined, name);
        invalid.push({ name, op: 'check_members', expect: 'abgelehnt', ...(hinweis ? { hinweis } : {}), album: ALB, max_gen_known: maxGen, info: i });
    };
    const base = info(2, [A, C]);
    bad('epoche-byte-geaendert', Object.assign({}, base, { epoch: (base.epoch[0] === '0' ? '1' : '0') + base.epoch.slice(1) }), 0);
    bad('mitglied-hinzugefuegt', Object.assign({}, base, { members: [{ vrc_id: A }, { vrc_id: C }, { vrc_id: D }] }), 0, 'Liste passt nicht zur Epoche.');
    bad('mitglied-entfernt', Object.assign({}, base, { members: [{ vrc_id: A }] }), 0);
    bad('falsches-album-in-epoche', Object.assign({}, base, { epoch: epochOf(6, 2, [A, C]) }), 0);
    bad('nicht-sortiert', info(2, [C, A]), 0);
    bad('aeltere-generation', base, 3, 'gen darf je Album nie sinken.');
    bad('ungueltige-kennung', info(2, ['TEST-ungueltig']), 0);
    bad('generation-negativ', info(-1, [A]), 0);
    return { format: 'mitglieder', hinweis: 'Epoche = erste 32 Hex-Zeichen von SHA-256(input_string); Liste nach Zeichencodes sortiert. Raum-Epochen rechnet nur die Webseite (rm_epoch), die App gibt sie unverändert weiter.', vectors, invalid };
}

// ---------------------------------------------------------------- 6. Signaturen
async function signaturen() {
    section('TESTSG');
    const vectors = [], invalid = [];
    for (const [name, data] of [['raum-meldetext', roomReportPayload(ROOM, '0123456789abcdef', T0, 'TEST Grüße 🦊')], ['raum-meldetext-leer', roomReportPayload(ROOM, '0123456789abcdef', T0, '')], ['album-meldetext', albumReportPayload(ALB, '0123456789abcdef0123456789abcdef', T0, sha(Buffer.from('TEST Bild')))]]) {
        const sig = devSign(DEV[A].idSig.priv, data);
        assert.ok(devVerify(DEV[A].idSig.pub, data, sig));
        vectors.push({ name, op: 'sign', in: { priv_pkcs8: DEV[A].idSig.priv, pub: DEV[A].idSig.pub, payload: data }, payload_sha256: sha(Buffer.from(data)), signature: sig });
    }
    vectors.push({ name: 'geraetekennung', op: 'device_id', hinweis: 'device = erste 16 Hex-Zeichen von SHA-256(öffentlicher Ed25519-Schlüssel, 32 Byte).', in: { pub: DEV[A].idSig.pub }, device: DEV[A].id });
    const v = vectors[0];
    const bad = (name, pub, payload, signature) => { assert.strictEqual(devVerify(pub, payload, signature), false, name); invalid.push({ name, op: 'verify', expect: 'abgelehnt', pub, payload, signature }); };
    bad('falscher-schluessel', DEV[C].idSig.pub, v.in.payload, v.signature);
    bad('byte-geaendert-signatur', v.in.pub, v.in.payload, flip(v.signature, 0));
    bad('byte-geaendert-text', v.in.pub, v.in.payload.slice(0, -1) + (v.in.payload.endsWith('0') ? '1' : '0'), v.signature);
    bad('falscher-zusammenhang', v.in.pub, v.in.payload.replace('nexus-room-v1', 'nexus-album-v1'), v.signature);
    bad('falscher-raum', v.in.pub, v.in.payload.replace('\n' + ROOM + '\n', '\n8\n'), v.signature);
    bad('signatur-63-byte', v.in.pub, v.in.payload, b64(Buffer.from(v.signature, 'base64').subarray(1)));
    bad('schluessel-31-byte', b64(Buffer.from(v.in.pub, 'base64').subarray(1)), v.in.payload, v.signature);
    return { format: 'signaturen', devices: [devOut(A), devOut(C)], vectors, invalid };
}

// ---------------------------------------------------------------- 7. Bilder bereinigen (vor dem Verschlüsseln)
async function bildbereinigung() {
    const vectors = [], invalid = [];
    const seg = (m, data) => { const l = Buffer.alloc(2); l.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, data]); };
    const ch = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32LE(data.length); return Buffer.concat([Buffer.from(type, 'latin1'), l, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
    const riff = chunks => { const body = Buffer.concat(chunks), h = Buffer.alloc(12); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(4 + body.length, 4); h.write('WEBP', 8, 'latin1'); return Buffer.concat([h, body]); };
    const png = Buffer.concat([PNG_SIG, chunk('IHDR', ihdr()), chunk('tEXt', Buffer.from('Description\0GEHEIM Testwelt')), chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0GEHEIM')), chunk('eXIf', Buffer.from('MM\0*GEHEIM')), chunk('iCCP', Buffer.from('GEHEIM\0\0x')),
        chunk('pHYs', Buffer.alloc(9)), chunk('IDAT', idat()), chunk('tIME', Buffer.alloc(7)), chunk('IEND', Buffer.alloc(0)), Buffer.from('ANGEHAENGT-GEHEIM')]);
    const sof = seg(0xc0, Buffer.from([8, 0, 2, 0, 2, 1, 1, 0x11, 0]));
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), seg(0xe1, Buffer.from('Exif\0\0GEHEIM-GPS')), seg(0xfe, Buffer.from('GEHEIM Kommentar')), seg(0xed, Buffer.from('GEHEIM')),
        seg(0xdb, Buffer.alloc(65, 1)), sof, seg(0xc4, Buffer.alloc(20, 2)), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), Buffer.from([0xff, 0xd9]), Buffer.from('NACH-EOI-GEHEIM')]);
    const vp8x = Buffer.alloc(10); vp8x[0] = 0x2c | 0x10;
    const webp = riff([ch('VP8X', vp8x), ch('ICCP', Buffer.from('GEHEIM')), ch('VP8L', Buffer.from([0x2f, 1, 2, 3, 4])), ch('EXIF', Buffer.from('GEHEIM-EXIF')), ch('XMP ', Buffer.from('GEHEIM'))]);
    for (const [name, img, mime] of [['png', png, 'image/png'], ['jpeg', jpeg, 'image/jpeg'], ['webp', webp, 'image/webp']]) {
        const o = stripImage(img);
        assert.strictEqual(o.mime, mime); assert.ok(!o.buf.includes('GEHEIM'), name);
        assert.ok(stripImage(o.buf).buf.equals(o.buf), name + ': zweites Bereinigen ändert nichts');
        vectors.push({ name, op: 'strip', in: { image: b64(img) }, mime, out: b64(o.buf), out_sha256: sha(o.buf) });
    }
    const bad = (name, img) => { assert.throws(() => stripImage(img), undefined, name); invalid.push({ name, op: 'strip', expect: 'abgelehnt', image: b64(img) }); };
    bad('leer', Buffer.alloc(0));
    bad('gif', Buffer.from('GIF89a\x01\0\x01\0\0\0\0;', 'latin1'));
    bad('png-ohne-ende', png.subarray(0, 40));
    const longLen = Buffer.from(png); longLen.writeUInt32BE(0x7fffffff, 8);
    bad('png-blocklaenge-zu-gross', longLen);
    bad('jpeg-ohne-ende', jpeg.subarray(0, jpeg.indexOf(Buffer.from([0xff, 0xd9]))));
    bad('jpeg-segment-zu-lang', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0xff, 0xff]), Buffer.alloc(8)]));
    bad('webp-ohne-bildblock', riff([ch('EXIF', Buffer.from('GEHEIM'))]));
    bad('webp-blocklaenge-zu-gross', webp.subarray(0, 24));
    return { format: 'bildbereinigung', hinweis: 'Art nur an den ersten Bytes; Positivliste je Format (backend/albums.js stripImage). Unbekannter Aufbau bricht ab.', vectors, invalid };
}

async function build() {
    const out = {};
    for (const fn of [raumschluessel, raumnachricht, albumschluessel, albumbild, mitglieder, signaturen, bildbereinigung]) {
        const d = await fn();
        out[d.format + '.json'] = JSON.stringify(Object.assign({ testdaten: 'NUR TESTDATEN – feste Schlüssel, nie echt verwenden', erzeugt_von: 'vrc_nexus apps/vrc-nexus/tests/tools/gc-vectors.js' }, d), null, 1) + '\n';
    }
    return out;
}

if (require.main === module) {
    const dir = process.argv[2];
    if (!dir) { console.error('Aufruf: node tests/tools/gc-vectors.js <Zielordner>'); process.exit(2); }
    build().then(files => {
        fs.mkdirSync(dir, { recursive: true });
        for (const [name, body] of Object.entries(files)) { fs.writeFileSync(path.join(dir, name), body); console.log(name + '  ' + body.length + ' Zeichen  sha256 ' + sha(Buffer.from(body))); }
    }).catch(e => { console.error(e); process.exit(1); });
}
