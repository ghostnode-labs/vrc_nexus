'use strict';
/* 9.4: Heimnetz-Verbindung „NXL1“ (backend/lanlink.js) – feste Testvektoren, Kopplung, Prüfer; dieselben Vektoren gegen die Uhr (LanCrypto.java),
 * wenn javac vorhanden ist. Nur lokal, ohne Netzwerk nach außen. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const LL = require('../backend/lanlink');

const KEY = crypto.createHash('sha256').update('nxl1-test').digest();
const V = {   // feste Werte – ändern sich nur, wenn sich das Protokoll ändert (dann Uhr-App mitziehen!)
    key: 'cU9CbDJd+onjRjLnx2RZ0wAw+oshZLCPRyywXEyVlv8=', enc: 'kxzMWd82oMFH6vLkKs+I1NdnmcZMSnZixNEPXLvgzSc=',
    post: { id: 'w0123abcd', method: 'POST', path: '/watch/action', body: '{"a":"toys_stop"}', ts: '1764400000000', nonce: '00112233445566778899aabbccddeeff', iv: '0102030405060708090a0b0c',
        sig: '361624ef5d75f85be59749772782c90990469caa1c2a6ce78dc0e1fd58dc2375', raw: 'AQIDBAUGBwgJCgsMmUrBNnqfco8IaBQZU3Tv1x87FPlRQmPTLocMBxvJUtRo' },
    get: { id: 'w0123abcd', method: 'GET', path: '/watch/state', ts: '1764400000000', nonce: 'ffeeddccbbaa99887766554433221100', sig: 'd9f2aad544c5e36686fbd7d9b85c2319ad9f378fbf535ba34e0b02008f4a329a' },
};

/** Uhr-Krypto (Java) am PC übersetzen – null, wenn kein JDK da ist */
function javaCheck() {
    const javac = spawnSync('javac', ['-version'], { encoding: 'utf8' });
    if (javac.status !== 0) return null;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-lanjava-'));
    const w = path.join(__dirname, '..', '..', 'vrc-nexus-watch');
    if (!fs.existsSync(path.join(w, 'app/src/main/java/dev/ghostnode/nexuswatch/LanCrypto.java'))) return null;   // Windows-Build hat nur den App-Ordner
    const r = spawnSync('javac', ['-d', dir, path.join(w, 'app/src/main/java/dev/ghostnode/nexuswatch/LanCrypto.java'), path.join(w, 'tools/LanCryptoCheck.java')], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('LanCrypto.java übersetzt nicht: ' + r.stderr);
    const parse = out => Object.fromEntries(String(out).trim().split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
    return {
        run: args => { const x = spawnSync('java', ['-cp', dir, 'dev.ghostnode.nexuswatch.LanCryptoCheck', ...args], { encoding: 'utf8' }); if (x.status !== 0) throw new Error(x.stderr); return parse(x.stdout); },
        pair: (code, answer) => new Promise((ok, bad) => {
            const p = spawn('java', ['-cp', dir, 'dev.ghostnode.nexuswatch.LanCryptoCheck', 'pair', code]);
            let out = '', err = '', sent = false;
            p.stdout.on('data', d => { out += d; const o = parse(out); if (!sent && o.epub && o.proof) { sent = true; try { p.stdin.write(answer(o) + '\n'); } catch (e) { bad(e); } } });
            p.stderr.on('data', d => { err += d; });
            p.on('close', c => c === 0 ? ok(parse(out)) : bad(new Error(err || 'java ' + c)));
        }),
    };
}

module.exports = test => {
    test('9.4: Heimnetz NXL1 – feste Testvektoren, Kopplung per ECDH (Code nie im Klartext), Prüfer (falsch/alt/doppelt), Uhr-Java gleiche Werte', async () => {
        assert.strictEqual(KEY.toString('base64'), V.key);
        assert.strictEqual(LL.subKeys(KEY).enc.toString('base64'), V.enc);
        const p = V.post, s = LL.signRequest(KEY, p.id, p.method, p.path, JSON.parse(p.body), { ts: p.ts, nonce: p.nonce, iv: Buffer.from(p.iv, 'hex') });
        assert.strictEqual(s.headers['X-Nexus-Sig'], p.sig); assert.strictEqual(s.raw, p.raw);
        const g = V.get, sg = LL.signRequest(KEY, g.id, g.method, g.path, null, { ts: g.ts, nonce: g.nonce });
        assert.strictEqual(sg.headers['X-Nexus-Sig'], g.sig); assert.strictEqual(sg.raw, '');
        // Kopplung: richtiger Code → gleicher Schlüssel auf beiden Seiten; Code und Schlüssel stehen nirgends im Verkehr
        const code = '482915', dev = LL.pairStart(code, { name: 'Uhr', kind: 'watch' });
        assert.ok(LL.pairProofOk(code, dev.body)); assert.ok(!LL.pairProofOk('482916', dev.body), 'falscher Code');
        const acc = LL.pairAccept(code, dev.body, 'wabc', { id: 'wabc', name: 'PC', adult: false });
        const done = dev.finish(acc.resp);
        assert.ok(done.key.equals(acc.key) && done.info.name === 'PC' && done.id === 'wabc');
        const wire = JSON.stringify(dev.body) + JSON.stringify(acc.resp);
        assert.ok(!wire.includes(code) && !wire.includes(acc.key.toString('base64')) && !wire.includes(acc.key.toString('hex')), 'Code/Schlüssel nicht im Verkehr');
        assert.throws(() => LL.pairStart('000000').finish(acc.resp), /nicht bestätigt/, 'anderer Code → keine Kopplung');
        assert.throws(() => dev.finish({ ok: true, token: 'x' }), /zu alt/, 'alte Gegenstelle klar gemeldet');
        // Prüfer: echt, falscher Schlüssel, manipuliert, doppelt, zu alt
        const verify = LL.verifier(), keyOf = id => (id === 'wabc' ? acc.key : null);
        const lower = h => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
        const r1 = LL.signRequest(done.key, 'wabc', 'POST', '/watch/heart', { bpm: 77 });
        const ok = verify(lower(r1.headers), 'POST', '/watch/heart', r1.raw, keyOf);
        assert.strictEqual(ok.body.bpm, 77);
        assert.strictEqual(JSON.parse(r1.open(ok.sealRes({ ok: 1 })).toString()).ok, 1, 'Antwort an diese Anfrage gebunden');
        const sealed = ok.sealRes({ x: 1 }), bad = Buffer.from(sealed, 'base64'); bad[bad.length - 1] ^= 1;
        assert.throws(() => r1.open(bad.toString('base64')), /./, 'veränderte Antwort fällt auf');
        assert.throws(() => LL.signRequest(done.key, 'wabc', 'GET', '/x', null).open(sealed), /./, 'Antwort einer anderen Anfrage passt nicht');
        assert.throws(() => verify(lower(r1.headers), 'POST', '/watch/heart', r1.raw, keyOf), /doppelt/);
        const r2 = LL.signRequest(done.key, 'wabc', 'POST', '/watch/heart', { bpm: 77 });
        assert.throws(() => verify(lower(r2.headers), 'POST', '/watch/action', r2.raw, keyOf), /nicht echt/, 'anderer Pfad');
        assert.throws(() => verify(lower(LL.signRequest(crypto.randomBytes(32), 'wabc', 'GET', '/watch/state', null).headers), 'GET', '/watch/state', '', keyOf), /nicht echt/);
        const old = LL.signRequest(done.key, 'wabc', 'GET', '/watch/state', null, { ts: String(Date.now() - 10 * 60000) });
        assert.throws(() => verify(lower(old.headers), 'GET', '/watch/state', '', keyOf), /Uhrzeit/);
        assert.throws(() => verify({ 'x-nexus-watch': 'a'.repeat(64) }, 'GET', '/watch/state', '', keyOf), /Nicht gekoppelt/);
        // Handy-Krypto (Shim) kann dasselbe
        const shimPath = path.join(__dirname, '..', '..', 'vrc-nexus-android', 'src', 'shims', 'crypto.js');
        if (fs.existsSync(shimPath)) {
            let sc; try { sc = require(shimPath); } catch (e) { sc = null; }
            if (sc) {
                const a = sc.createECDH('prime256v1'); a.generateKeys(); const b = crypto.createECDH('prime256v1'); b.generateKeys();
                assert.ok(a.computeSecret(b.getPublicKey()).equals(b.computeSecret(a.getPublicKey())), 'Shim-ECDH = Node-ECDH');
            }
        }
        // Uhr (Java): gleiche Vektoren und echte Kopplung gegen Node
        const J = javaCheck();
        if (!J) { console.log('   (javac fehlt – Java-Vergleich übersprungen)'); return; }
        const js = J.run(['sign', V.key, p.id, p.method, p.path, p.body, p.ts, p.nonce, p.iv]);
        assert.strictEqual(js.sig, p.sig, 'Java-Signatur = Node'); assert.strictEqual(js.raw, p.raw, 'Java-Versiegelung = Node'); assert.strictEqual(js.enc, V.enc);
        assert.strictEqual(J.run(['sign', V.key, g.id, g.method, g.path, '-', g.ts, g.nonce, p.iv]).sig, g.sig);
        assert.strictEqual(J.run(['open', V.key, 'res|' + p.nonce, LL.seal(LL.subKeys(KEY).enc, 'res|' + p.nonce, '{"ok":true}')]).plain, '{"ok":true}', 'Java öffnet Node-Antwort');
        let srvKey = null;
        const jp = await J.pair('135790', o => {
            assert.ok(LL.pairProofOk('135790', { epub: o.epub, proof: o.proof }), 'Node prüft Java-Code-Nachweis');
            const a2 = LL.pairAccept('135790', { epub: o.epub }, 'w42', { id: 'w42', name: 'Mein PC', adult: true });
            srvKey = a2.key;
            return a2.resp.epub + ' ' + a2.resp.id + ' ' + a2.resp.box;
        });
        assert.strictEqual(jp.key, srvKey.toString('base64'), 'Java und Node kommen auf denselben Schlüssel');
        assert.strictEqual(JSON.parse(jp.info).name, 'Mein PC');
    });
};
