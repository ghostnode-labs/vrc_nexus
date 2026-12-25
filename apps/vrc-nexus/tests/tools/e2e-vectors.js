// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * GhostCommunity E5-B1: Testvektoren für den 1:1-Chat „nexus-v1“ (X3DH + Double Ratchet, „nexus-ses2“, Sicherheitsnummer, Gruppe, Bild,
 * Sprache), damit die Webseite (Browser) dieselben Formate byte-genau nachbauen kann.
 * Aufruf:  node tests/tools/e2e-vectors.js <Zieldatei>   (App: tests/fixtures/chat-e2e-vectors.json,
 *          Webseiten-Repo: tools/tests/fixtures/chat-e2e/vectors.json – beide Dateien sind identisch)
 *
 * NUR TESTDATEN: alle Schlüssel, „Zufallswerte“ und Zeiten sind fest vorgegeben. Die Vektoren kommen aus den echten App-Modulen
 * (backend/e2ee.js, chatsess.js, chat.js, chatvoice.js). NUR DIESER Prozess ersetzt dafür crypto.randomBytes, die Schlüsselerzeugung und
 * Date.now – nie im Test- oder App-Prozess per require einbinden, immer als eigenen Prozess starten.
 *
 * Aufbau „scripts“: Schritte zweier Geräte. „keys“ = in diesem Schritt erzeugte X25519-Schlüssel (PKCS#8, Base64) in Erzeugungsreihenfolge,
 * damit die Gegenprobe dieselben Schlüssel verwendet und damit dieselben Bytes erzeugen muss. „reject“-Schritte müssen scheitern und
 * den Stand unverändert lassen; „heal“ = danach die Sitzung neu aufbauen (wie chat.js). „drop“ = alle Sitzungen verworfen (die Merkliste bleibt),
 * „prefer“ beim Empfang = es war ein „hello“, ab jetzt diese Sitzung benutzen.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const T0 = 1767225600000;   // 2026-01-01T00:00:00Z
let clock = T0, label = 'TEST', counter = 0, made = [];
// erstes Byte nie 0: WebKit (26.6) lehnt private X25519-Schlüssel im PKCS#8-Format ab, die mit 0x00 beginnen
const seed = () => { const s = crypto.createHash('sha256').update('TESTKEY|' + label + '|' + (++counter)).digest(); s[0] |= s[0] ? 0 : 1; return s; };
const PKCS8 = { x25519: '302e020100300506032b656e04220420', ed25519: '302e020100300506032b657004220420' };
const realHash = crypto.createHash;
crypto.randomBytes = n => { const out = []; while (Buffer.concat(out).length < n) out.push(seed()); return Buffer.concat(out).subarray(0, n); };
crypto.generateKeyPairSync = type => {
    const der = Buffer.concat([Buffer.from(PKCS8[type], 'hex'), seed()]);
    const privateKey = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
    if (type === 'x25519') made.push(der.toString('base64'));
    return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
};
Date.now = () => clock;
function section(l) { label = l; counter = 0; clock = T0; made = []; }
const takeKeys = () => made.splice(0);

const B = '../../backend/';
const E = require(B + 'e2ee');
const { Sessions, canon } = require(B + 'chatsess');
const { Chat, ghmac, gKeys } = require(B + 'chat');
const CV = require(B + 'chatvoice');

const b64 = b => Buffer.from(b).toString('base64');
const un = s => Buffer.from(s, 'base64');
const hex = b => Buffer.from(b).toString('hex');
const clone = o => JSON.parse(JSON.stringify(o));
const flip = (s, pos) => { const b = un(s); b[pos < 0 ? b.length + pos : pos] ^= 1; return b64(b); };
const pubOf = pkcs8 => b64(crypto.createPublicKey(crypto.createPrivateKey({ key: un(pkcs8), format: 'der', type: 'pkcs8' })).export({ type: 'spki', format: 'der' }).subarray(12));
const x25519 = (priv, pub) => crypto.diffieHellman({
    privateKey: crypto.createPrivateKey({ key: un(priv), format: 'der', type: 'pkcs8' }),
    publicKey: crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), un(pub)]), format: 'der', type: 'spki' }),
});
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from(info), len));
const hmac = (k, n) => crypto.createHmac('sha256', k).update(Buffer.from([n])).digest();

/** Gerät mit festem Stand; „made“ hält die Pre-Keys in Erzeugungsreihenfolge (spk, dann opks) */
function makeDevice(name, opks) {
    section('device-' + name);
    const dev = E.newDevice(opks);
    const keys = takeKeys();   // idDh, spk, opk…
    return { name, dev, id: E.deviceId(dev.idSig.pub), out: { name, device: E.deviceId(dev.idSig.pub), idDh: clone(dev.idDh), idSig: clone(dev.idSig), pre_keys: keys.slice(1), spk: { id: dev.spk.id, pub: dev.spk.pub, sig: dev.spk.sig }, opks: clone(dev.pendingOpks), at: T0 } };
}
const bundleOf = (d, opk) => { const b = E.bundle(d.dev); return { device: d.id, ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk, opk: opk ? clone(d.dev.pendingOpks.find(o => o.id === opk)) : null }; };

/** ein Gerätepaar, Ablauf wie backend/chat.js (seal/take) */
function world(label0, A, B_, steps) {
    const side = d => ({ d: { name: d.name, id: d.id, dev: clone(d.dev) }, box: new Sessions({}, {}, {}) });
    const sides = { [A.name]: side(A), [B_.name]: side(B_) };
    const other = n => (n === A.name ? B_ : A);
    const sent = [];
    const api = {
        steps, sent, sides,
        initiate(who, { opk = 0, prefer = false } = {}) {
            const s = sides[who], peer = sides[other(who).name].d, b = bundleOf(peer, opk);
            const st = E.initiate(s.d.dev, b);
            s.box.add('p', st, { own: true, ek: st.pre.ek, prefer });
            const keys = takeKeys();
            const dh = [x25519(s.d.dev.idDh.priv, b.spk.pub), x25519(keys[0], b.ik_dh), x25519(keys[0], b.spk.pub)].concat(b.opk ? [x25519(keys[0], b.opk.pub)] : []);
            const sk = hkdf(Buffer.concat([Buffer.alloc(32, 0xff)].concat(dh)), Buffer.alloc(32), 'NexusX3DH-v1', 32);
            const rk = hkdf(x25519(keys[1], b.spk.pub), sk, 'NexusRatchetRK-v1', 64);
            assert.strictEqual(b64(rk.subarray(0, 32)), st.rk);
            steps.push({ op: 'initiate', who, keys, bundle: b, prefer, expect: { dh_hex: dh.map(hex), sk_hex: hex(sk), ad_hex: hex(un(st.ad)), rk: st.rk, cks: st.cks, pre: clone(st.pre) } });
        },
        send(who, text, ses2 = true) {
            const s = sides[who], st = s.box.pick('p', ses2);
            const ck = un(st.cks), mk = hmac(ck, 1), okm = hkdf(mk, Buffer.alloc(32), 'NexusMessageKey-v1', 44);
            const env = E.encrypt(st, text);
            const aad = Buffer.concat([un(st.ad), Buffer.from(JSON.stringify([env.h.dh, env.h.pn, env.h.n]))]);
            const c = crypto.createCipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32)); c.setAAD(aad);
            assert.strictEqual(b64(Buffer.concat([c.update(Buffer.from(text, 'utf8')), c.final(), c.getAuthTag()])), env.c);
            sent.push({ from: who, env: clone(env), text });
            steps.push({ op: 'send', who, ses2, text, env: clone(env), body: JSON.stringify(env), expect: { mk_hex: hex(mk), next_ck_hex: hex(hmac(ck, 2)), key_hex: hex(okm.subarray(0, 32)), nonce_hex: hex(okm.subarray(32)), aad_hex: hex(aad) } });
            return sent.length - 1;
        },
        /** wie chat.js take(): wirft bei Fehler, Stand bleibt dann unverändert */
        deliver(who, env) {
            const s = sides[who], box = s.box, dev = s.d.dev, from = sides[other(who).name].d;
            if (env.pre) {
                const pre = env.pre;
                if (!canon(pre.ek) || !canon(pre.ik_dh) || E.deviceId(pre.ik_sig) !== from.id) throw new Error('Gerät passt nicht zum Schlüssel.');
                const was = box.byEk('p', pre.ek), keys = was ? was.remote : pre;
                if (keys.ik_sig !== from.dev.idSig.pub || keys.ik_dh !== from.dev.idDh.pub) throw new Error('Gerät passt nicht zum Schlüssel.');
                if (was) { const r = E.decrypt(was, env); box.replace('p', was, r.st); box.prune(dev); s.used = r.st; return r.text; }
                if (box.seen(pre.ek)) throw Object.assign(new Error('Nachricht wurde schon einmal zugestellt.'), { heal: true });
                let a, r;
                try { a = E.accept(dev, pre); r = E.decrypt(a.st, env); } catch (e) { throw Object.assign(e, { heal: true }); }
                if (a.opk) delete dev.opks[a.opk];
                box.remember(pre.ek, pre.spk);
                s.used = box.add('p', r.st, { own: false, ek: pre.ek }); box.prune(dev);
                return r.text;
            }
            const r = box.open('p', env); box.replace('p', r.was, r.st); box.prune(dev); s.used = r.st;
            return r.text;
        },
        /** change = Umschlag vor der Zustellung verändern (muss trotzdem ankommen) */
        receive(who, i, name, { prefer = false, change } = {}) {
            const m = { env: clone(sent[i].env), text: sent[i].text };
            if (change) change(m.env);
            const text = api.deliver(who, clone(m.env));
            if (prefer) sides[who].box.prefer('p', sides[who].used);
            const plain = Buffer.from(m.text, 'utf8').toString('utf8');
            assert.strictEqual(text, plain);
            steps.push(Object.assign({ op: 'receive', who, message: i, env: clone(m.env), keys: takeKeys(), expect: { text: plain } }, prefer ? { prefer } : {}, name ? { name } : {}));
        },
        reject(who, name, env, code) {
            const s = sides[who], before = JSON.stringify([s.d.dev, s.box.m, s.box.eks]);
            let heal = null;
            try { api.deliver(who, clone(env)); } catch (e) { heal = !!e.heal; }
            assert.ok(heal !== null, name + ': nicht abgelehnt');
            assert.strictEqual(JSON.stringify([s.d.dev, s.box.m, s.box.eks]), before, name + ': Stand verändert');
            steps.push({ op: 'reject', who, name, env: clone(env), keys: takeKeys(), code, heal });
        },
        rotate(who) {
            clock += 8 * 86400000;
            E.rotateSpk(sides[who].d.dev);
            const d = sides[who].d.dev;
            steps.push({ op: 'rotate', who, at: clock, keys: takeKeys(), expect: { spk: { id: d.spk.id, pub: d.spk.pub, sig: d.spk.sig } } });
        },
        drop(who) { sides[who].box = new Sessions({}, {}, sides[who].box.eks); steps.push({ op: 'drop', who }); },
        picked(who, ses2, name) {
            const st = sides[who].box.pick('p', ses2);
            steps.push({ op: 'picked', who, ses2, name, expect: { ek: st.ek, own: st.own, dh: st.dhs.pub } });
        },
    };
    section('script-' + label0);
    return api;
}

const fit = (s, n) => s.repeat(Math.ceil(n / s.length)).slice(0, n);

function build() {
    const A = makeDevice('A', 6), B2 = makeDevice('B', 6);
    const scripts = [];
    const script = (name, hinweis, fn) => { const w = world(name, A, B2, []); fn(w); scripts.push({ name, hinweis, steps: w.steps }); };

    script('gespraech-mit-opk', 'X3DH mit Einmal-Pre-Key, drei Ratchet-Schritte je Richtung, vertauschte Reihenfolge, Umlaute/Emoji/4000 Zeichen, Manipulation und Wiederholung.', w => {
        w.initiate('A', { opk: 1 });
        const m0 = w.send('A', 'Hallo B – erste Nachricht'), m1 = w.send('A', 'Umlaute äöüß ÄÖÜ und Emoji 🦊👨‍👩‍👧‍👦 ✓'), m2 = w.send('A', fit('lang ä🦊 ', 4000));
        const pre = w.sent[m0].env;
        w.reject('B', 'falscher-absender-ik_dh', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { ik_dh: B2.out.idDh.pub }) }), 'alien');
        w.reject('B', 'pre-ohne-ik_sig', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { ik_sig: undefined }) }), 'alien');
        w.reject('B', 'pre-spk-als-text', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { spk: String(pre.pre.spk) }) }), 'format');
        w.reject('B', 'pre-opk-bruchzahl', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { opk: 1.5 }) }), 'format');
        w.reject('B', 'pre-spk-unbekannt', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { spk: 99 }) }), 'spk');
        w.reject('B', 'pre-opk-unbekannt', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { opk: 4711 }) }), 'opk');
        w.reject('B', 'pre-ek-nullpunkt', Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { ek: b64(Buffer.alloc(32)) }) }), 'weak');
        w.reject('B', 'chiffretext-veraendert', Object.assign(clone(pre), { c: flip(pre.c, 0) }), 'crypto');
        w.reject('B', 'pruefsumme-veraendert', Object.assign(clone(pre), { c: flip(pre.c, -1) }), 'crypto');
        w.reject('B', 'zaehler-veraendert', Object.assign(clone(pre), { h: Object.assign({}, pre.h, { n: 1 }) }), 'crypto');
        w.reject('B', 'zaehler-negativ', Object.assign(clone(pre), { h: Object.assign({}, pre.h, { n: -1 }) }), 'format');
        w.receive('B', m0, 'erste');
        w.receive('B', m2, 'vor-der-zweiten');
        w.reject('B', 'wiederholung-mit-pre', w.sent[m0].env, 'crypto');
        const b0 = w.send('B', 'Antwort von B'), b1 = w.send('B', 'B noch einmal 🔒');
        w.receive('A', b1); w.receive('A', b0, 'uebersprungen');
        w.reject('A', 'wiederholung-ohne-pre', w.sent[b0].env, 'crypto');
        const a3 = w.send('A', 'ohne Kopf');
        assert.strictEqual(w.sent[a3].env.pre, undefined);
        w.reject('B', 'sprung-ueber-1000', Object.assign(clone(w.sent[a3].env), { h: Object.assign({}, w.sent[a3].env.h, { n: 5000 }) }), 'skip');
        w.receive('B', a3); w.receive('B', m1, 'alte-kette-spaet');
        const b2 = w.send('B', 'dritter Schritt B'); w.receive('A', b2);
        const a4 = w.send('A', ''), a5 = w.send('A', 'halbes Zeichen \ud83e'), a6 = w.send('A', '\ufeffmit BOM'); w.receive('B', a4); w.receive('B', a5); w.receive('B', a6);
        const b3 = w.send('B', 'Ende'); w.receive('A', b3);
    });

    script('ohne-opk', 'X3DH ohne Einmal-Pre-Key; dieselbe erste Nachricht ein zweites Mal wird trotzdem abgelehnt (Merkliste).', w => {
        w.initiate('A');
        const m0 = w.send('A', 'ohne Einmal-Schlüssel'), m1 = w.send('A', 'zweite');
        w.receive('B', m1); w.receive('B', m0);
        w.reject('B', 'wiederholung-opk0', w.sent[m0].env, 'crypto');
        const r = w.send('B', 'ok'); w.receive('A', r);
    });

    for (const ses2 of [true, false]) {
        script(ses2 ? 'gleichzeitig-ses2' : 'gleichzeitig-ohne-ses2', 'Beide beginnen gleichzeitig: zwei Sitzungen, ' + (ses2 ? 'der kleinere ek gewinnt auf beiden Seiten.' : 'jede Seite sendet in ihrer eigenen.'), w => {
            w.initiate('A', { opk: 2 }); w.initiate('B', { opk: 2 });
            const a = w.send('A', 'von A', ses2), b = w.send('B', 'von B', ses2);
            w.receive('B', a); w.receive('A', b);
            w.picked('A', ses2, 'wahl-A'); w.picked('B', ses2, 'wahl-B');
            const a2 = w.send('A', 'weiter A', ses2), b2 = w.send('B', 'weiter B', ses2);
            w.receive('B', a2); w.receive('A', b2);
            const a3 = w.send('A', 'danach A', ses2); w.receive('B', a3);
            const b3 = w.send('B', 'danach B', ses2); w.receive('A', b3);
        });
    }

    script('neuaufbau-und-spk-wechsel', 'Signierter Pre-Key wird erneuert, die Nachricht zum alten wird noch angenommen; „hello“ mit neuem Kopf wird sofort bevorzugt.', w => {
        w.initiate('A', { opk: 3 });
        const m0 = w.send('A', 'unterwegs, während B den Pre-Key wechselt');
        w.rotate('B');
        w.receive('B', m0);
        const r = w.send('B', 'angekommen'); w.receive('A', r);
        w.initiate('A', { opk: 4, prefer: true });
        const h = w.send('A', '{"t":"hello","v":2}');
        w.receive('B', h);
        w.picked('B', true, 'danach-neu-begonnen');   // auch ohne „hello“: die Gegenseite hat nach der letzten Bestätigung neu begonnen
        const x = w.send('A', 'in der neuen Sitzung'); w.receive('B', x);
    });

    script('nachzuegler', 'Eine Nachricht der alten Kette kommt erst nach dem nächsten Ratchet-Schritt (Lücke steht nur in pn); ein Nachzügler ohne Kopf bestätigt die ältere Sitzung wieder.', w => {
        w.initiate('A');
        const m0 = w.send('A', 'eins'), m1 = w.send('A', 'zwei'), m2 = w.send('A', 'drei');
        w.receive('B', m0);
        const r1 = w.send('B', 'Antwort'); w.receive('A', r1);
        const m3 = w.send('A', 'neue Kette'); w.receive('B', m3); w.receive('B', m2, 'nur-ueber-pn'); w.receive('B', m1, 'nur-ueber-pn');
        const r2 = w.send('B', 'Nachzügler');
        w.initiate('B', { prefer: true });
        const n0 = w.send('B', 'B hat neu begonnen');
        w.receive('A', n0); w.picked('A', true, 'nach-neubeginn');
        w.receive('A', r2); w.picked('A', true, 'nach-nachzuegler');
    });

    script('noch-ohne-antwort', 'Selbst begonnen, noch keine Antwort: es gibt keine Empfangskette. Eine Nachricht, die nur aus öffentlichen Werten und einem leeren Schlüssel gebaut ist, muss scheitern; ebenso schwache Punkte im Kopf.', w => {
        w.initiate('A', { opk: 5 });
        const m0 = w.send('A', 'eins'), pre = w.sent[m0].env;
        const h = { dh: B2.out.spk.pub, pn: 0, n: 0 }, okm = hkdf(hmac(Buffer.alloc(0), 1), Buffer.alloc(32), 'NexusMessageKey-v1', 44);
        const c = crypto.createCipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32));
        c.setAAD(Buffer.concat([A.out.idDh.pub, A.out.idSig.pub, B2.out.idDh.pub, B2.out.idSig.pub].map(un).concat([Buffer.from(JSON.stringify([h.dh, h.pn, h.n]))])));
        w.reject('A', 'leerer-kettenschluessel', { h, c: b64(Buffer.concat([c.update('{"t":"msg"}'), c.final(), c.getAuthTag()])) }, 'crypto');
        const low = ['01' + '00'.repeat(31), 'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800', '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157'].concat(['ec', 'ed', 'ee'].map(x => x + 'ff'.repeat(30) + '7f'));
        low.forEach((x, i) => { const p = Buffer.from(x, 'hex'); if (i % 2) p[31] |= 0x80; w.reject('B', 'pre-ek-schwach-' + (i + 1), Object.assign(clone(pre), { pre: Object.assign({}, pre.pre, { ek: b64(p) }) }), 'weak'); });
        w.receive('B', m0);
        const m1 = w.send('A', 'zwei'); w.receive('B', m1, 'ek-mit-oberstem-bit', { change: e => { const k = un(e.pre.ek); k[31] ^= 0x80; e.pre.ek = b64(k); } });
        const r = w.send('B', 'Antwort'); w.receive('A', r);
    });

    script('verdraengt-und-verworfen', 'Höchstens vier Sitzungen; die erste Nachricht einer verdrängten oder verworfenen Sitzung wird abgelehnt und meldet „neu aufbauen“; „hello“ entscheidet, welche Sitzung gilt.', w => {
        const first = [];
        for (let i = 0; i < 6; i++) {
            w.initiate('A', { prefer: i > 0 });
            first.push(w.send('A', '{"t":"hello","v":2,"nr":' + i + '}'));
            w.receive('B', first[i], 'hello-' + i, { prefer: i > 0 });
            if (i === 2) { const r = w.send('B', 'Antwort in der dritten'); w.receive('A', r); }
            w.picked('A', true, 'wahl-A-' + i); w.picked('B', true, 'wahl-B-' + i);
        }
        w.reject('B', 'verdraengt', w.sent[first[0]].env, 'replay');
        const late = w.send('A', 'schreibt weiter in der verworfenen');
        w.drop('B');
        w.reject('B', 'verworfen', w.sent[late].env, 'replay');
        w.initiate('B', { prefer: true });
        const h = w.send('B', '{"t":"hello","v":2}'); w.receive('A', h, 'hello-von-B', { prefer: true });
        w.picked('A', true, 'wahl-A'); w.picked('B', true, 'wahl-B');
        const x = w.send('A', 'wieder zusammen'); w.receive('B', x);
        const y = w.send('B', 'ja'); w.receive('A', y);
    });

    // ---------- Signierter Pre-Key ----------
    const good = { ik_dh: B2.out.idDh.pub, ik_sig: B2.out.idSig.pub, spk: B2.out.spk };
    const spk = [{ name: 'gueltig', valid: true, bundle: good }];
    const badSpk = (name, b) => spk.push({ name, valid: false, bundle: Object.assign({}, good, b) });
    badSpk('signatur-veraendert', { spk: Object.assign({}, good.spk, { sig: flip(good.spk.sig, 40) }) });
    badSpk('fremder-ik_dh', { ik_dh: A.out.idDh.pub });
    badSpk('fremder-pre-key', { spk: Object.assign({}, good.spk, { pub: A.out.spk.pub }) });
    badSpk('ik_sig-kleine-ordnung', { ik_sig: b64(Buffer.concat([Buffer.from([1]), Buffer.alloc(31)])) });
    badSpk('signatur-R-kleine-ordnung', { spk: Object.assign({}, good.spk, { sig: b64(Buffer.concat([Buffer.from([1]), Buffer.alloc(63)])) }) });
    badSpk('ik_dh-31-byte', { ik_dh: b64(un(good.ik_dh).subarray(1)) });
    for (const v of spk) assert.strictEqual(E.verifySpk(v.bundle), v.valid, v.name);

    // ---------- Sicherheitsnummer ----------
    section('safety');
    const ids = n => Array.from({ length: n }, () => b64(crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(12)));
    const safety = [[1, 1], [2, 3], [14, 4]].map(([m, t]) => { const mine = ids(m), theirs = ids(t), number = E.safetyNumber(mine, theirs); assert.strictEqual(E.safetyNumber(theirs, mine.slice().reverse()), number); return { name: m + 'x' + t, mine, theirs, number }; });

    return { scripts, spk, safety, devices: [A.out, B2.out] };
}

/** Gruppennachricht, Bild und Sprach-Nachricht über die echten App-Funktionen */
async function extras() {
    section('extras');
    const gid = 'ab'.repeat(8), me = 'usr_aaaaaaaa-1111-2222-3333-444444444444';
    const signer = crypto.generateKeyPairSync('ed25519');
    const session = { sid: 'cd'.repeat(8), ck: b64(seed()), idx: 3, count: 0, created: T0,
        sigPriv: b64(signer.privateKey.export({ type: 'pkcs8', format: 'der' })), sigPub: b64(signer.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)) };
    const ck0 = session.ck, out = [], groups = { [gid]: { id: gid, members: [me], my: session } };
    const fake = {
        me: () => ({ account: { vrc_id: me } }), device: async () => ({ id: '0'.repeat(16) }), groups: () => groups, saveGroups: () => {}, ensureSender: async () => {},
        box: () => ({ has: () => false }), gBad: () => ({}), gHeld: () => false, gSoonMap: () => new Map(), giveKey: async () => new Set(), names: () => ({}), gTell: () => {},   // keine Abstände nach Fehlschlägen
        trust: { assess: () => [{ device: '1'.repeat(16) }] },
        call: async (a, b) => { if (a === 'devices') return { devices: [] }; if (a === 'send') out.push(...b.msgs); return {}; },
    };
    const payload = { t: 'msg', id: '0011223344556677', text: 'Hallo Gruppe 🦊', at: T0 };
    await Chat.prototype.groupSend.call(fake, gid, payload);
    const env = JSON.parse(out[0].body), mk = ghmac(un(ck0), 1), [key, iv] = gKeys(mk);
    const group = { gid, sid: session.sid, ck: ck0, idx: env.i, sig_pub: session.sigPub, env, next_ck: session.ck, key_hex: hex(key), nonce_hex: hex(iv), aad: gid + '|' + session.sid + '|' + env.i, plaintext: JSON.stringify(Object.assign({}, payload, { conv: 'g:' + gid, by: me })) };

    const img = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('TESTBILD nur Daten')]);
    let blob, ref;
    await Chat.prototype.sendImage.call({ membersOf: () => [], call: async (a, b) => { blob = b.data; return { id: 'e'.repeat(32) }; }, send: async (u, t, x) => { ref = x.img; return { id: 'x' }; } }, me, { buffer: img }, '');
    const image = { plain: b64(img), ct: blob, key: ref.k, nonce: ref.n, mime: ref.m, size: ref.s };

    const audio = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('TESTTON nur Daten')]);
    const v = CV.seal(audio);
    assert.ok(CV.open(v.ct, v.meta).equals(audio));
    const voice = { plain: b64(audio), ct: b64(v.ct), meta: v.meta };
    return { group, image, voice };
}

async function main() {
    const file = process.argv[2];
    if (!file) { console.error('Aufruf: node tests/tools/e2e-vectors.js <Zieldatei>'); process.exit(2); }
    const core = build();
    const rest = await extras();
    const body = JSON.stringify(Object.assign({ _: 'NUR TESTDATEN – erzeugt von VRC Nexus tests/tools/e2e-vectors.js', format: 'nexus-v1' }, core, rest), null, 1) + '\n';
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, body);
    console.log(path.basename(file) + '  ' + body.length + ' Zeichen  sha256 ' + realHash('sha256').update(body).digest('hex'));
}
main().catch(e => { console.error(e); process.exit(1); });
