// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * GhostCommunity E5-B8: feste Vektoren der Kopplung „nexus-pair-v1“ (pid, Km, m1–m5, th, Schlüssel, Zahl, Zertifikat), damit Browser
 * (assets/js/gchat-pair.js) und App (backend/chatpair.js) byte-genau dasselbe rechnen.
 * Aufruf:  node tests/tools/pair-vectors.js <Zieldatei>   (App: tests/fixtures/chat-e2e-pair.json, Webseiten-Repo:
 *          tools/tests/fixtures/chat-e2e/pair.json – beide Dateien sind identisch)
 * NUR TESTDATEN: Code, alle Schlüssel, Zufallswerte und Zeiten sind fest.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const P = require('../../backend/chatpair');
const E = require('../../backend/e2ee');
const DevCert = require('../../backend/devcert');

const b64 = b => Buffer.from(b).toString('base64');
const seed = label => { const s = crypto.createHash('sha256').update('TESTKEY|pair|' + label).digest(); s[0] |= s[0] ? 0 : 1; return s; };
const PKCS8 = { x25519: '302e020100300506032b656e04220420', ed25519: '302e020100300506032b657004220420' };
function pair(type, label) {
    const der = Buffer.concat([Buffer.from(PKCS8[type], 'hex'), seed(label)]), key = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
    return { key, pkcs8: b64(der), pub: b64(crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(12)) };
}
function device(name) {
    const dh = pair('x25519', name + '|dh'), sig = pair('ed25519', name + '|sig'), spk = pair('x25519', name + '|spk');
    const data = Buffer.concat([Buffer.from('spk'), Buffer.from(spk.pub, 'base64'), Buffer.from(dh.pub, 'base64')]);
    return { id: E.deviceId(sig.pub), ik_dh: dh.pub, ik_sig: sig.pub, sigPkcs8: sig.pkcs8, spk: { id: 7, pub: spk.pub, sig: b64(crypto.sign(null, data, sig.key)) } };
}

const uid = 'usr_aaaaaaaa-0000-4000-8000-000000000001', at = 1767225600000, code = '0123456789ABCDEFGHJK';
const app = device('app'), web = device('browser'), eA = pair('x25519', 'eA'), eB = pair('x25519', 'eB');
const nb = seed('nb'), na = seed('na'), k = P.keys(code);
const m1 = P.wrap(k.km, 1, k.pid, { v: 1, uid, ik_dh: web.ik_dh, ik_sig: web.ik_sig, spk: web.spk, name: 'Browser', cb: P.commit(Buffer.from(eB.pub, 'base64'), nb) });
const m2 = P.wrap(k.km, 2, k.pid, { v: 1, uid, ik_dh: app.ik_dh, ik_sig: app.ik_sig, spk: app.spk, name: 'VRC Nexus', ea: eA.pub, na: b64(na) });
const m3 = P.wrap(k.km, 3, k.pid, { v: 1, eb: eB.pub, nb: b64(nb) });
const shared = crypto.diffieHellman({ privateKey: eA.key, publicKey: crypto.createPublicKey(eB.key) });
const d = P.derive(shared, k.km, JSON.parse(m1).b, JSON.parse(m2).b, JSON.parse(m3).b);
const cert = DevCert.make(app.sigPkcs8, app.id, uid, app.ik_sig, web, at);
const plain = { v: 1, cert, own: { v: 1, verified: false, dev: { [app.id]: { ik_sig: app.ik_sig, ik_dh: app.ik_dh, st: 'ok', how: 'pair', at } } }, pins: {}, groups: [] };
const m4 = P.wrap(k.km, 4, k.pid, P.seal(d.kab, 4, k.pid, plain, seed('iv4').subarray(0, 12)));
const m5 = P.wrap(k.km, 5, k.pid, P.seal(d.kba, 5, k.pid, { ok: 1 }, seed('iv5').subarray(0, 12)));

const out = {
    about: 'Kopplung nexus-pair-v1 (Plan E5 5.2); feste Testwerte, keine echten Daten', uid, at, code, pid: k.pid, km: k.km.toString('hex'),
    app, browser: web, eA: { pkcs8: eA.pkcs8, pub: eA.pub }, eB: { pkcs8: eB.pkcs8, pub: eB.pub }, nb: b64(nb), na: b64(na),
    m1, m2, m3, th: d.th.toString('hex'), kab: d.kab.toString('hex'), kba: d.kba.toString('hex'), ks: d.ks.toString('hex'), number: d.number,
    iv4: b64(seed('iv4').subarray(0, 12)), iv5: b64(seed('iv5').subarray(0, 12)), cert, m4plain: plain, m4, m5,
};
fs.mkdirSync(path.dirname(path.resolve(process.argv[2])), { recursive: true });
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1) + '\n');
