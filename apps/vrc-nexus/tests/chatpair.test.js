// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/* GhostCommunity E5-B8: Browser koppeln (chatpair.js, devcert.js), Zertifikate in der Vertrauensliste, entferntes Gerät (410), eigene
 * Kanal-Schlüssel. Nur Attrappen: Schein-Briefkasten im Speicher (Kopplung wie inc/modules/gcchat.php), Browser-Seite aus den Protokoll-
 * Bausteinen, Schlüssel nur für den Test. Den echten Browser dazu prüft tools/tests/gchat_pair_browser.js im Webseiten-Repo. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const EXPECTED = 'a90b40dda5b84ef0ad0a7a01b676b615146fd696da0837ba183683a5f48bb7a5';
const DEVREV = '7d1111aa069dfd53c578c918c9b08eddd8908cd32ba3bc2536c10d8dfdd377c3';

module.exports = test => {
    const E = require('../backend/e2ee');
    const P = require('../backend/chatpair');
    const DevCert = require('../backend/devcert');
    const { Chat } = require('../backend/chat');
    const { RoomCrypt } = require('../backend/roomcrypt');
    const fixture = f => path.join(__dirname, 'fixtures', f);
    const U = c => 'usr_' + c.repeat(8) + '-0000-4000-8000-000000000001';
    const A = U('a'), B = U('b');
    const copy = x => JSON.parse(JSON.stringify(x));
    const err = (code, status) => Object.assign(new Error(code), { code, status }, code === 'removed' ? {} : { net: true });

    function mailbox() {
        const x = { devs: {}, inbox: [], nextId: 1, pairs: {}, gone: new Set(), log: [], fail: null };
        const of = u => Object.entries(x.devs).filter(([, d]) => d.uid === u);
        const mine = id => { if (!x.devs[id]) throw x.gone.has(id) ? err('removed', 410) : err('unreg', 404); return x.devs[id]; };
        x.api = (uid, web) => async (a, b0) => {
            const b = copy(b0 || {});
            x.log.push({ uid, a, b, web });
            if (x.fail) { const f = x.fail(a, b, web); if (f) throw f; }
            if (a === 'publish') {
                const id = E.deviceId(b.ik_sig);
                if (x.gone.has(id)) throw err('removed', 410);
                assert.ok(E.verifySpk(b));
                const d = x.devs[id] = x.devs[id] || { uid, created: 1700000000 + Object.keys(x.devs).length, opks: [] };
                Object.assign(d, { ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk, protos: b.protos || ['nexus-v1'], gone: b.gone });
                if (b.cert) d.cert = b.cert;
                d.opks.push(...b.opks);
                return { device: id, opks: d.opks.length, protos: d.protos };
            }
            if (a === 'devices') return { devices: of(b.uid).map(([device, d]) => Object.assign({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, protos: d.protos, created: d.created }, d.cert ? { cert: d.cert } : {})) };
            if (a === 'bundles') return { bundles: of(b.uid).filter(([id]) => !(b.skip || []).includes(id)).map(([device, d]) => ({ device, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: d.opks.shift() || null })) };
            if (a === 'send') { mine(b.device); for (const m of b.msgs) x.inbox.push({ id: x.nextId++, to: m.dev, from: uid, from_dev: b.device, body: m.body, at: Math.floor(Date.now() / 1000) }); return { ok: true }; }
            if (a === 'fetch') { const d = mine(b.device); return { msgs: copy(x.inbox.filter(m => m.to === b.device)), opks: d.opks.length }; }
            if (a === 'ack') { mine(b.device); x.inbox = x.inbox.filter(m => !(m.to === b.device && b.ids.includes(m.id))); return { ok: true }; }
            if (a === 'remove') { const d = x.devs[b.device]; delete x.devs[b.device]; if (d && d.gone === 1) x.gone.add(b.device); return { ok: true }; }
            if (a === 'blocks') return { items: (x.blocked && x.blocked[uid] || []).map(u => ({ uid: u })) };
            if (a === 'pair_open') { mine(b.device); x.pairs = { [b.pid]: { dev: b.device, state: 0, msgs: {} } }; return { ok: true }; }
            if (a === 'pair_cancel') { delete x.pairs[b.pid]; return { ok: true }; }
            const r = x.pairs[b.pid];
            if (a === 'pair_get') { if (!r) throw err('gone', 404); return { state: r.state, msgs: r.msgs }; }
            if (a === 'pair_put') {
                if (!r) throw err('gone', 404);
                if ((b.step === 2 || b.step === 4) === !!web) throw err('side', 403);
                if (r.state !== b.step - 1) { if (r.msgs[b.step] === b.msg) return { ok: true }; throw err('used', 409); }
                r.msgs[b.step] = b.msg; r.state = b.step;
                return { ok: true };
            }
            return { items: [] };
        };
        return x;
    }
    function client(x, uid) {
        const mem = {}, notes = [];
        const c = new Chat({ db: { setting: (k, d) => (k in mem ? mem[k] : d), setSetting: (k, v) => { mem[k] = String(v); } }, account: { current: () => ({ token: 't', account: { vrc_id: uid } }) }, vrc: { friendList: () => [] }, tools: { host: { notify: (...n) => notes.push(n) } } }, { encrypt: s => s, decrypt: s => s });
        c.sig.available = () => false; c.sig.device = async () => null;
        const api = x.api(uid);
        c.rawCall = (a, b) => api(a, b);   // call() selbst läuft wie in der App (410 „removed“, Netzfehler)
        c.mem = mem; c.notes = notes;
        c.sync = async () => { c.helloAt = 0; c.ownAt = Date.now(); await c.poll(); };
        c.txt = u => (c.convs()[u] || []).filter(m => !m.sys).map(m => m.text);
        return c;
    }
    /** die Browser-Seite der Kopplung, gerechnet mit den gemeinsamen Bausteinen */
    function browser(x, code, dev) {
        const d = dev || E.newDevice(5), k = P.keys(code), net = x.api(A, true), eph = crypto.generateKeyPairSync('x25519'), nb = crypto.randomBytes(32);
        const eb = Buffer.from(eph.publicKey.export({ type: 'spki', format: 'der' })).subarray(12), bundle = E.bundle(d), id = E.deviceId(bundle.ik_sig);
        const put = (step, obj) => net('pair_put', { pid: k.pid, step, msg: P.wrap(k.km, step, k.pid, obj) });
        const got = async step => P.unwrap(k.km, step, k.pid, (await net('pair_get', { pid: k.pid })).msgs[step]);
        const st = { d, id, bundle, k };
        st.m1 = async () => { await put(1, { v: 1, uid: A, ik_dh: bundle.ik_dh, ik_sig: bundle.ik_sig, spk: bundle.spk, name: 'Browser', cb: P.commit(eb, nb) }); st.b1 = JSON.parse(x.pairs[k.pid].msgs[1]).b; };
        st.m3 = async (nonce) => {
            const m2 = await got(2);
            await put(3, { v: 1, eb: eb.toString('base64'), nb: (nonce || nb).toString('base64') });
            const ea = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(m2.obj.ea, 'base64')]), format: 'der', type: 'spki' });
            st.app = m2.obj;
            st.key = P.derive(crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: ea }), k.km, st.b1, m2.b, JSON.parse(x.pairs[k.pid].msgs[3]).b);
        };
        st.m4 = async () => P.open(st.key.kab, 4, k.pid, (await got(4)).obj);
        st.m5 = () => put(5, P.seal(st.key.kba, 5, k.pid, { ok: 1 }));
        return st;
    }
    const codeOf = s => P.normalizeCode(s.code);
    const setup = async () => { const x = mailbox(), a = client(x, A), b = client(x, B); await a.device(); await b.device(); return { x, a, b }; };
    const toNumber = async (x, a, start) => {
        const s = await a.pair.start(start || {}), w = browser(x, codeOf(s));
        await w.m1(); assert.strictEqual((await a.pair.state()).step, 'connect');
        await w.m3(); const n = await a.pair.state();
        return { s, w, n };
    };

    test('E5-B8: Kopplungs-Vektoren wiederholbar erzeugbar und unverändert; Geräte-Zertifikat wie im Browser', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pairvec-'));
        try {
            const file = path.join(dir, 'pair.json');
            execFileSync(process.execPath, [path.join(__dirname, 'tools', 'pair-vectors.js'), file], { stdio: ['ignore', 'ignore', 'inherit'] });
            const made = fs.readFileSync(file), kept = fs.readFileSync(fixture('chat-e2e-pair.json'));
            assert.strictEqual(crypto.createHash('sha256').update(kept).digest('hex'), EXPECTED);
            assert.ok(made.equals(kept), 'neu erzeugt weicht von der abgelegten Datei ab');
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        const v = JSON.parse(fs.readFileSync(fixture('chat-e2e-devcert.json'), 'utf8'));
        assert.strictEqual(DevCert.certData(v.uid, v.issuer.ik_sig, v.device.ik_sig, v.device.ik_dh, v.at).toString('hex'), v.data);
        const c = DevCert.make(v.issuer.pkcs8, v.issuer.device, v.uid, v.issuer.ik_sig, v.device, v.at);
        assert.strictEqual(c.sig, v.sig);
        assert.ok(DevCert.verify(v.uid, v.issuer.ik_sig, v.device, c));
        assert.ok(!DevCert.verify(U('c'), v.issuer.ik_sig, v.device, c) && !DevCert.verify(v.uid, v.issuer.ik_sig, v.device, Object.assign({}, c, { at: c.at + 1 })));
        assert.strictEqual(P.normalizeCode(' 0o1il-23456-789ab-cdefg '), '00111234567 89ABCDEFG'.replace(' ', ''));
        assert.strictEqual(P.normalizeCode('UUUUUUUUUUUUUUUUUUUU'), '');
        const before = process.env.NEXUS_GCHAT_URL, live = 'https://dm.ghostnode-labs.dev/gchat.php';
        try {
            for (const [set, want] of [['', live], ['http://evil.example/x', live], ['javascript:alert(1)', live], ['ftp://localhost/x', live], ['https://u:p@dm.example/x', live], ['kein url', live],
                ['http://127.0.0.1:8/x', 'http://127.0.0.1:8/x'], ['http://localhost/x', 'http://localhost/x'], ['https://dm.example/gchat.php', 'https://dm.example/gchat.php']]) {
                process.env.NEXUS_GCHAT_URL = set; assert.strictEqual(P.chatUrl(), want, set);
            }
        } finally { if (before === undefined) delete process.env.NEXUS_GCHAT_URL; else process.env.NEXUS_GCHAT_URL = before; }
    });
    test('E5-B8: Glücksfall – Zahl erst eintippen, dann Zertifikat, Vertrauensliste und (nur mit Häkchen) Textverlauf; Browser ist bestätigt', async () => {
        for (const history of [false, true]) {
            const { x, a, b } = await setup();
            await b.send(A, 'von Bob'); await a.sync(); await a.send(B, 'von mir');
            const { s, w, n } = await toNumber(x, a, { history });
            assert.ok(s.url.endsWith('#k=' + codeOf(s)) && s.rows.length > 20 && s.expires_in === 180);
            assert.strictEqual(n.step, 'number');
            assert.ok(!JSON.stringify(n).includes(w.key.number), 'die App verrät die Zahl nicht');
            assert.strictEqual(x.pairs[w.k.pid].msgs[4], undefined, 'vor der Zahl gibt es nichts');
            assert.strictEqual(a.trust.pin(A, w.id), null);
            assert.strictEqual((await a.pair.number(w.key.number)).step, 'sending');
            const m4 = await w.m4(), dev = await a.device();
            assert.ok(DevCert.verify(A, dev.idSig.pub, w.bundle, m4.cert) && m4.cert.by === dev.id);
            assert.deepStrictEqual([m4.own.dev[dev.id].st, m4.own.dev[dev.id].how, Object.keys(m4.pins)], ['ok', 'pair', [B]]);
            assert.deepStrictEqual(m4.history ? m4.history[B].map(m => [m.me, m.text]) : null, history ? [[false, 'von Bob'], [true, 'von mir']] : null);
            assert.deepStrictEqual([a.trust.pin(A, w.id).st, a.trust.pin(A, w.id).how], ['ok', 'pair']);
            await w.m5();
            const done = await a.pair.state();
            assert.deepStrictEqual([done.step, done.confirmed], ['done', true]);
            assert.strictEqual(x.pairs[w.k.pid], undefined, 'pair_cancel nach m5');
        }
    });
    test('E5-B8: falsche Zahl dreimal, Abbruch, Ablauf, verfälschte oder vertauschte Nachrichten, fremdes Konto in m1 → nichts übergeben', async () => {
        const { x, a } = await setup();
        let r = await toNumber(x, a);
        const wrong = String((Number(r.w.key.number) + 1) % 1000000).padStart(6, '0');
        await assert.rejects(a.pair.number('12'), /sechs Ziffern/);
        assert.strictEqual((await a.pair.number(wrong)).tries_left, 2);
        await a.pair.number(wrong);
        assert.strictEqual((await a.pair.number(wrong)).step, 'failed');
        await assert.rejects(a.pair.number(r.w.key.number), /keine Zahl/);
        assert.strictEqual(a.trust.pin(A, r.w.id), null);
        assert.ok(!x.log.some(l => l.a === 'pair_put' && l.b.step === 4));
        r = await toNumber(x, a);
        assert.strictEqual((await a.pair.cancel()).step, 'none');
        assert.deepStrictEqual(x.pairs, {});
        r = await toNumber(x, a);
        a.pair.now = () => Date.now() + 181000;
        assert.strictEqual((await a.pair.number(r.w.key.number)).step, 'expired');
        a.pair.now = () => Date.now();
        // m1 mit verändertem Inhalt bzw. falschem Siegel, falschem Konto, fremdem Schlüssel im Pre-Key
        for (const change of [m => { m.mac = crypto.randomBytes(32).toString('base64'); }, m => { m.b = Buffer.from('{"v":1}').toString('base64'); }]) {
            const s = await a.pair.start({}), w = browser(x, codeOf(s));
            await w.m1();
            const pid = w.k.pid, m = JSON.parse(x.pairs[pid].msgs[1]); change(m); x.pairs[pid].msgs[1] = JSON.stringify(m);
            assert.strictEqual((await a.pair.state()).step, 'failed');
        }
        const s = await a.pair.start({}), k = P.keys(codeOf(s)), d = E.newDevice(1), bd = E.bundle(d);
        await x.api(A, true)('pair_put', { pid: k.pid, step: 1, msg: P.wrap(k.km, 1, k.pid, { v: 1, uid: B, ik_dh: bd.ik_dh, ik_sig: bd.ik_sig, spk: bd.spk, name: 'x', cb: crypto.randomBytes(32).toString('base64') }) });
        assert.strictEqual((await a.pair.state()).step, 'failed');
        // m3 deckt nicht auf, was m1 zugesagt hat (Server tauscht die flüchtigen Schlüssel)
        const s2 = await a.pair.start({}), w2 = browser(x, codeOf(s2));
        await w2.m1(); await a.pair.state(); await w2.m3(crypto.randomBytes(32));
        assert.strictEqual((await a.pair.state()).step, 'failed');
        // zweiter Browser mit demselben Code
        const s3 = await a.pair.start({}), w3 = browser(x, codeOf(s3)), w4 = browser(x, codeOf(s3));
        await w3.m1();
        await assert.rejects(w4.m1(), e => e.code === 'used');
    });
    test('E5-B8: verlorene Antworten beim Weiterreichen werden wiederholt; ohne m5 bleibt „nicht bestätigt“; Vertrauensliste und Verlauf im Größenmaß', async () => {
        const { x, a } = await setup();
        let lose = 2;
        x.fail = (act, body) => (act === 'pair_put' && body.step === 4 && lose-- > 0 ? err('net') : null);
        const r = await toNumber(x, a);
        assert.strictEqual((await a.pair.number(r.w.key.number)).step, 'sending');
        await a.pair.state(); await a.pair.state();
        assert.ok(x.pairs[r.w.k.pid].msgs[4]);
        a.pair.now = () => Date.now() + 181000;
        const end = await a.pair.state();
        assert.deepStrictEqual([end.step, end.confirmed], ['done', false]);
        const now = Date.now(), convs = { [B]: Array.from({ length: 5000 }, (_, i) => ({ id: 'm' + i, me: false, text: 'ä'.repeat(200), at: now - (5000 - i) })), ['g:0123456789abcdef']: [{ id: 'g', text: 'x', at: now }], [A]: [{ id: 's', text: 'x', at: now }] };
        convs[B].push({ id: 'alt', text: 'alt', at: now - 31 * 86400000 }, { id: 'weg', text: 'weg', at: now, deleted: true }, { id: 'sys', sys: true, text: 'x', at: now });
        const h = P.historyOf(convs, A, 100000, now);
        assert.deepStrictEqual(Object.keys(h), [B]);
        assert.ok(Buffer.byteLength(JSON.stringify(h)) <= 110000 && h[B][h[B].length - 1].id === 'm4999', 'die neuesten zuerst, ältere fallen weg');
    });
    test('E5-B8: Zertifikat in der Vertrauensliste – eigenes und fremdes neues Gerät angenommen (auch nachträglich), falsches nicht; Ablehnen des Ausstellers öffnet wieder', async () => {
        const { x, a, b } = await setup();
        const ad = await a.device();
        const join = async (uid, issuer) => {
            const d = E.newDevice(2), bd = E.bundle(d);
            await x.api(uid)('publish', Object.assign({}, bd, issuer ? { cert: DevCert.make(issuer.idSig.priv, E.deviceId(issuer.idSig.pub), uid, issuer.idSig.pub, bd, Date.now()) } : {}));
            return { d, id: E.deviceId(bd.ik_sig), bd };
        };
        await a.ownDevices(); await a.learn(B);
        a.trust.verify(B, true, [E.deviceId((await b.device()).idSig.pub)]);
        const good = await join(B, await b.device()), plain = await join(B), forged = await join(B, E.newDevice(1));
        await a.learn(B);
        assert.deepStrictEqual([good, plain, forged].map(g => a.trust.pin(B, g.id).st), ['ok', 'new', 'new']);
        assert.deepStrictEqual([a.trust.pin(B, good.id).how, a.known()[B].verified], ['cert', true]);
        const mineCert = await join(A, ad), late = await join(A);
        await a.ownDevices();
        assert.deepStrictEqual([a.trust.pin(A, mineCert.id).st, a.trust.pin(A, late.id).st], ['ok', 'new']);
        x.devs[late.id].cert = DevCert.make(ad.idSig.priv, ad.id, A, ad.idSig.pub, late.bd, Date.now());
        await a.ownDevices();
        assert.deepStrictEqual([a.trust.pin(A, late.id).st, a.trust.pin(A, late.id).how], ['ok', 'cert']);
        // Kette: das Bestätigte bestätigt weiter; Ablehnen des Ausstellers nimmt beides zurück
        const chain = await join(A, good.d);   // Zertifikat eines Geräts einer ANDEREN Person zählt nie
        await a.ownDevices();
        assert.strictEqual(a.trust.pin(A, chain.id).st, 'new');
        const bid = E.deviceId((await b.device()).idSig.pub);
        a.decide(B, bid, false);
        assert.strictEqual(a.trust.pin(B, good.id).st, 'new');
    });
    test('E5-B8 H1: m1 und m3 ohne freie Bytes – Zusatzfeld, Leerzeichen, Reihenfolge, Base64-Spielarten brechen ab (auch mit richtigem Siegel)', async () => {
        const { x, a } = await setup();
        /** dasselbe noch einmal mit anderem Wortlaut, richtig versiegelt: wer den Code kennt und der Server ist, kann das */
        const reseal = (k, i, text) => { const b = Buffer.from(text).toString('base64'); return JSON.stringify({ b, mac: crypto.createHmac('sha256', k.km).update('nexus-pair-v1|m' + i + '|' + k.pid + '|' + b).digest('base64') }); };
        /** base64 mit gesetzten Füllbits: andere Zeichen, dieselben Bytes */
        const loose = s => { const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', i = s.indexOf('=') - 1; return s.slice(0, i) + A64[A64.indexOf(s[i]) | 1] + s.slice(i + 1); };
        const variants = o => [JSON.stringify(Object.assign({}, o, { x: 1 })), JSON.stringify(o, null, 1), JSON.stringify(o).replace('{', '{ '), JSON.stringify(Object.fromEntries(Object.entries(o).reverse())), JSON.stringify(o) + ' ',
            JSON.stringify(o).replace('"v":1', '"v":1.0'), JSON.stringify(o).replace('"v":1', '"v":1,"v":1')];
        for (const step of [1, 3]) {
            const probe = step === 1 ? 'ik_dh' : 'eb';
            for (let n = 0; n < 8; n++) {
                const s = await a.pair.start({}), w = browser(x, codeOf(s));
                await w.m1();
                if (step === 3) { await a.pair.state(); await w.m3(); }
                const msgs = x.pairs[w.k.pid].msgs, o = P.unwrap(w.k.km, step, w.k.pid, msgs[step]).obj;
                const text = n < 7 ? variants(o)[n] : JSON.stringify(Object.assign({}, o, { [probe]: loose(o[probe]) }));
                if (n === 7) assert.deepStrictEqual(Buffer.from(loose(o[probe]), 'base64'), Buffer.from(o[probe], 'base64'));
                assert.notStrictEqual(text, JSON.stringify(o));
                msgs[step] = reseal(w.k, step, text);
                assert.strictEqual((await a.pair.state()).step, 'failed', 'm' + step + ' Spielart ' + n);
            }
        }
    });
    test('E5-B8 M2/N1: Abbruch, Fehler oder Kontowechsel nach richtiger Zahl → Browser abgelehnt; nur Fristablauf bleibt bestätigt', async () => {
        const run = async act => {
            const { x, a } = await setup(), r = await toNumber(x, a);
            await a.pair.number(r.w.key.number);
            assert.strictEqual(a.trust.pin(A, r.w.id).st, 'ok');
            await act(a, x, r.w);
            return [a.trust.pin(A, r.w.id).st, a.pair.view().step];
        };
        assert.deepStrictEqual(await run(a => a.pair.cancel()), ['no', 'none']);
        assert.deepStrictEqual(await run(a => a.pair.start({})), ['no', 'code']);
        assert.deepStrictEqual(await run(async (a, x, w) => { x.pairs[w.k.pid].msgs[5] = P.wrap(w.k.km, 5, w.k.pid, P.seal(w.key.kab, 5, w.k.pid, { ok: 1 })); await a.pair.state(); }), ['no', 'failed']);
        assert.deepStrictEqual(await run(async (a, x) => { x.pairs = {}; await a.pair.state(); }), ['no', 'failed']);
        assert.deepStrictEqual(await run(async a => { a.pair.now = () => Date.now() + 181000; await a.pair.state(); }), ['ok', 'done']);
        assert.deepStrictEqual(await run(async (a, x, w) => { await w.m5(); await a.pair.state(); await a.pair.cancel(); }), ['ok', 'none']);
        // nach einer neuen Kopplung mit demselben Gerät gilt es wieder (bewusst)
        const { x, a } = await setup(), r = await toNumber(x, a);
        await a.pair.number(r.w.key.number); await a.pair.cancel();
        const s = await a.pair.start({}), w = browser(x, codeOf(s), r.w.d);
        await w.m1(); await a.pair.state(); await w.m3(); await a.pair.state(); await a.pair.number(w.key.number);
        assert.strictEqual(a.trust.pin(A, w.id).st, 'ok');
        // Kontowechsel: nichts übergeben; nach m4 wird beim nächsten Öffnen dieses Kontos abgelehnt
        const one = await setup(), r1 = await toNumber(one.x, one.a), account = one.a.app.account.current;
        one.a.app.account.current = () => ({ token: 't', account: { vrc_id: B } });
        assert.strictEqual((await one.a.pair.number(r1.w.key.number)).step, 'failed');
        assert.ok(!one.x.log.some(l => l.a === 'pair_put' && l.b.step === 4));
        const two = await setup(), r2 = await toNumber(two.x, two.a), acc2 = two.a.app.account.current;
        await two.a.pair.number(r2.w.key.number);
        two.a.app.account.current = () => ({ token: 't', account: { vrc_id: B } });
        assert.strictEqual((await two.a.pair.state()).step, 'failed');
        two.a.app.account.current = acc2;
        assert.strictEqual(two.a.trust.pin(A, r2.w.id).st, 'ok');
        await two.a.device();
        assert.strictEqual(two.a.trust.pin(A, r2.w.id).st, 'no');
        one.a.app.account.current = account;
    });
    test('E5-B8 M1: per Zertifikat angenommene Geräte werden je Gerät einmal gemeldet (eigenes: Hinweis + Liste; Kontakt: Zeile)', async () => {
        const { x, a, b } = await setup();
        const ad = await a.device();
        await b.send(A, 'hallo'); await a.sync(); await a.ownDevices();
        const join = async (uid, issuer) => {
            const d = E.newDevice(2), bd = E.bundle(d);
            await x.api(uid)('publish', Object.assign({}, bd, { cert: DevCert.make(issuer.idSig.priv, E.deviceId(issuer.idSig.pub), uid, issuer.idSig.pub, bd, Date.now()) }));
            return E.deviceId(bd.ik_sig);
        };
        const mine = await join(A, ad), theirs = await join(B, await b.device()), n = a.notes.length;
        for (let i = 0; i < 3; i++) { await a.ownDevices(); await a.learn(B); }
        const got = a.notes.slice(n).filter(v => v[0] === 'Neues Gerät in deinem Chat');
        assert.strictEqual(got.length, 1);
        assert.ok(got[0][1].includes(mine.slice(0, 4) + ' ' + mine.slice(4, 8)) && got[0][1].includes('bestätigt durch Gerät ' + ad.id.slice(0, 4)));
        const lines = a.convs()[B].filter(m => m.sys && m.kind === 'cert');
        assert.deepStrictEqual(lines.map(m => [m.id, m.text]), [['cert' + theirs, 'Neue Sicherheitsnummer, weil ein bestätigtes Gerät dazukam.']]);
        const list = (await a.action('chat_devices', {})).items;
        assert.strictEqual(list.find(d => d.device === mine).by, ad.id);
        assert.strictEqual(list.find(d => d.device === ad.id).by, '');
        assert.ok(a.trust.pin(B, theirs).told);
    });
    test('E5-B8 devrev: gemeinsame Vektoren; nur von bestätigten Geräten, nur strenger, nie dieses Gerät; über den Chat vom Browser', async () => {
        const raw = fs.readFileSync(fixture('chat-e2e-devrev.json'));
        assert.strictEqual(crypto.createHash('sha256').update(raw).digest('hex'), DEVREV);
        const v = JSON.parse(raw), { a } = await setup(), B2 = v.person;
        const load = () => { const k = a.known(); k[B2] = Object.assign({ keys: [], changed: false, warn: {} }, copy(v.pins)); a.put(a.key('chat_known'), k); };
        const real = a.get(a.key('chat_dev'), null);
        a.put(a.key('chat_dev'), Object.assign({}, real, { idSig: { pub: v.self.ik_sig, priv: real.idSig.priv } }));
        const state = () => Object.fromEntries(Object.entries(a.known()[B2].dev).map(([id, p]) => [id, [p.st, p.how]]));
        for (const sender of ['ffffffffffffffff', Object.keys(v.pins.dev).find(id => v.pins.dev[id].st === 'new'), Object.keys(v.pins.dev).find(id => v.pins.dev[id].st === 'no')]) {
            load();
            assert.deepStrictEqual(a.trust.revoke(B2, v.payload.ik, sender), []);
            assert.strictEqual(Object.keys(state()).length, Object.keys(v.pins.dev).length);
        }
        load();
        const known = Object.keys(v.pins.dev).filter(id => v.expect[id][1] === 'rev').sort();
        assert.deepStrictEqual(a.trust.revoke(B2, v.payload.ik, v.sender).sort(), known);
        assert.deepStrictEqual(state(), v.expect);
        assert.deepStrictEqual([a.known()[B2].changed, a.known()[B2].renew, a.known()[B2].verified], [true, true, true], 'angezeigt als geändert, Schutz bleibt');
        assert.deepStrictEqual(a.trust.revoke(B2, v.payload.ik, v.sender), [], 'zweimal ändert nichts');
        a.put(a.key('chat_dev'), real);
        // ein widerrufener Eintrag ist kein Besitz-Anspruch, ein Zertifikat hebt ihn nie auf
        const two = await setup(), d = E.newDevice(2), bd = E.bundle(d), bid = E.deviceId(bd.ik_sig), bdev = await two.b.device(), bbid = bdev.id;
        await two.x.api(B)('publish', Object.assign({}, bd, { cert: DevCert.make(bdev.idSig.priv, bbid, B, bdev.idSig.pub, bd, Date.now()) }));
        await two.a.learn(B);
        assert.strictEqual(two.a.trust.pin(B, bid).st, 'ok');
        await two.b.sendPayload(A, { t: 'devrev', ik: [bd.ik_sig], id: '0123456789abcdef', at: Date.now() });
        await two.a.sync();
        assert.deepStrictEqual([two.a.trust.pin(B, bid).st, two.a.trust.pin(B, bid).how], ['no', 'rev']);
        await two.a.learn(B);
        assert.strictEqual(two.a.trust.pin(B, bid).st, 'no');
    });
    test('E5-B8 R1: Widerruf eines Kontakts ist sichtbar (Zeile, geändert, nicht mehr verifiziert angezeigt), eigener: Benachrichtigung', async () => {
        const { x, a, b } = await setup(), bdev = await b.device();
        const d = E.newDevice(2), bd = E.bundle(d), id = E.deviceId(bd.ik_sig);
        await x.api(B)('publish', Object.assign({}, bd, { cert: DevCert.make(bdev.idSig.priv, bdev.id, B, bdev.idSig.pub, bd, Date.now()) }));
        await b.send(A, 'hallo'); await a.sync();
        const open = await a.open(B);
        await a.action('chat_verify', { uid: B, safety: open.safety });
        assert.strictEqual(a.list()[0].verified, true);
        await b.sendPayload(A, { t: 'devrev', ik: [bd.ik_sig], id: '0123456789abcdef', at: Date.now() });
        delete x.devs[id];
        await a.sync();
        assert.deepStrictEqual(a.convs()[B].filter(m => m.kind === 'rev').map(m => [m.id, m.text]), [['rev' + id, 'Diese Person hat ein Gerät entfernt – neue Sicherheitsnummer.']]);
        let now = await a.open(B);
        assert.deepStrictEqual([now.verified, now.changed, a.list()[0].verified, a.list()[0].changed, a.known()[B].verified], [false, true, false, true, true]);
        await a.action('chat_verify', { uid: B, on: 'seen' });
        assert.strictEqual((await a.open(B)).verified, false, 'gelesen ist nicht verglichen');
        now = await a.open(B);
        now = await a.action('chat_verify', { uid: B, safety: now.safety });
        assert.deepStrictEqual([now.verified, now.changed], [true, false]);
        // eigenes Gerät, auf einem anderen entfernt
        const other = client(x, A), o = await other.device(), mine = E.newDevice(2), md = E.bundle(mine), mid = E.deviceId(md.ik_sig), ad = await a.device();
        await x.api(A)('publish', Object.assign({}, md, { cert: DevCert.make(ad.idSig.priv, ad.id, A, ad.idSig.pub, md, Date.now()) }));
        await a.ownDevices(); await other.ownDevices();
        other.decide(A, ad.id, true); a.decide(A, o.id, true);
        const n = a.notes.length;
        await other.sendPayload(A, { t: 'devrev', ik: [md.ik_sig], id: 'aabbccddeeff0011', at: Date.now(), conv: A }, { own: true });
        await a.sync();
        assert.strictEqual(a.trust.pin(A, mid).st, 'no');
        assert.deepStrictEqual(a.notes.slice(n).filter(v => v[0] === 'Gerät aus deinem Chat entfernt').length, 1);
    });
    test('E5-B8 R2: Entfernen in der App meldet „devrev“ an Kontakte und eigene Geräte; Abbruch nach der Zahl entfernt auch beim Server, mit Wiederholung', async () => {
        const { x, a, b } = await setup();
        await b.send(A, 'hallo'); await a.sync();
        const other = client(x, A), o = await other.device();
        await a.ownDevices(); a.decide(A, o.id, true); await other.ownDevices(); other.decide(A, (await a.device()).id, true);
        const third = client(x, A), t = await third.device(), tk = t.idSig.pub;
        await a.ownDevices(); a.decide(A, t.id, true);
        await b.learn(A); await other.ownDevices(); other.decide(A, t.id, true);
        assert.deepStrictEqual([b.trust.pin(A, t.id).st, other.trust.pin(A, t.id).st], ['ok', 'ok']);
        await a.action('chat_device_remove', { device: t.id });
        await a.revTick();
        await b.sync(); await other.sync();
        for (const c of [b, other]) assert.deepStrictEqual([c.trust.pin(A, t.id).st, c.trust.pin(A, t.id).how], ['no', 'rev']);
        assert.deepStrictEqual(a.get(a.key('chat_revq'), []), []);
        assert.ok(x.log.some(l => l.a === 'send'));
        // Abbruch nach richtiger Zahl: remove scheitert zuerst (Netz), bleibt „nein“ und wird später nachgeholt
        const r = await toNumber(x, a);
        await a.pair.number(r.w.key.number);
        await x.api(A, true)('publish', Object.assign({}, r.w.bundle, { cert: (await r.w.m4()).cert }));
        await b.learn(A);
        assert.strictEqual(b.trust.pin(A, r.w.id).st, 'ok');
        let down = true;
        x.fail = act => (act === 'remove' && down ? err('net') : null);
        await a.pair.cancel(); await a.revTick();
        assert.ok(x.devs[r.w.id], 'Server noch nicht erreicht');
        assert.strictEqual(a.trust.pin(A, r.w.id).st, 'no');
        assert.strictEqual(a.get(a.key('chat_revq'), []).filter(i => i.rm === r.w.id).length, 1);
        down = false;
        const q = a.get(a.key('chat_revq'), []); for (const i of q) delete i.next; a.put(a.key('chat_revq'), q);
        for (let i = 0; i < 4 && a.get(a.key('chat_revq'), []).length; i++) await a.revTick();
        assert.ok(!x.devs[r.w.id] && !a.get(a.key('chat_revq'), []).length);
        await b.sync();
        assert.strictEqual(b.trust.pin(A, r.w.id).st, 'no');
        // reiner Fristablauf meldet nichts
        const r2 = await toNumber(x, a);
        await a.pair.number(r2.w.key.number);
        a.pair.now = () => Date.now() + 181000; await a.pair.state();
        assert.deepStrictEqual(a.get(a.key('chat_revq'), []), []);
    });
    /** ein eigenes zweites App-Gerät, gegenseitig bestätigt */
    const second = async (x, a, uid) => { const o = client(x, uid), d = await o.device(); await a.ownDevices(); await o.ownDevices(); a.decide(uid, d.id, true); o.decide(uid, (await a.device()).id, true); return { c: o, d }; };
    test('E5-B8 S1: Kontowechsel während der Warteschlange – unter dem anderen Konto geht nichts hinaus, der Eintrag bleibt', async () => {
        const C2 = U('c');
        for (const when of ['devices', 'bundles', 'vorher', 'remove']) {
            const { x, a, b } = await setup();
            await b.send(A, 'hallo'); await a.sync();
            const id = 'aaaaaaaaaaaaaaaa', ik = E.newDevice(0).idSig.pub;
            const switched = () => { a.app.account.current = () => ({ token: 't', account: { vrc_id: C2 } }); };
            const back = a.app.account.current;
            a.announceRemoval(id, ik, when === 'remove');
            if (when === 'bundles') a.put(a.key('chat_sess'), {});   // noch keine Sitzung: das Paket wird erst geholt
            const sends = () => x.log.filter(l => l.a === 'send' && l.uid === A).length;
            const before = sends(), api = a.rawCall;
            if (when === 'vorher') a.keep = async () => {};
            a.rawCall = async (act, body) => { const r = await api(act, body); if (act === when || (when === 'vorher' && act === 'blocks') || (when === 'remove' && act === 'blocks')) switched(); return r; };
            await a.revTick();
            assert.ok(when !== 'bundles' || x.log.some(l => l.a === 'bundles' && l.uid === A), 'Paket wurde geholt');
            assert.strictEqual(sends(), before, when);
            assert.ok(!x.log.some(l => l.a === 'remove'), when);
            a.app.account.current = back;
            const rest = a.get(a.key('chat_revq'), []);
            assert.ok(rest.some(i => i.u === B) && (when !== 'remove' || rest.some(i => i.rm === id)), when + ': Einträge bleiben');
            a.rawCall = api;
            await a.revTick();
            assert.ok(sends() > before, when + ': danach unter dem richtigen Konto');
        }
    });
    test('E5-B8 S2: wieder angenommen oder neu gekoppelt → alte Vormerkungen zum Entfernen verfallen', async () => {
        const { x, a } = await setup();
        let down = true;
        x.fail = act => (act === 'remove' && down ? err('net') : null);
        const r = await toNumber(x, a);
        await a.pair.number(r.w.key.number);
        await x.api(A, true)('publish', Object.assign({}, r.w.bundle, { cert: (await r.w.m4()).cert }));
        await a.pair.cancel(); await a.revTick();
        assert.ok(a.get(a.key('chat_revq'), []).some(i => i.rm === r.w.id));
        a.app.db.setSetting('chat_pair_revoke:' + A, r.w.id + ' ' + r.w.bundle.ik_sig);
        const s = await a.pair.start({}), w = browser(x, codeOf(s), r.w.d);
        await w.m1(); await a.pair.state(); await w.m3(); await a.pair.state(); await a.pair.number(w.key.number);
        down = false;
        assert.deepStrictEqual(a.get(a.key('chat_revq'), []).filter(i => i.rm === w.id || i.ik === w.bundle.ik_sig), []);
        assert.strictEqual(a.app.db.setting('chat_pair_revoke:' + A, ''), '');
        await w.m5(); await a.pair.state(); await a.sync(); await a.revTick();
        assert.ok(x.devs[w.id] && a.trust.pin(A, w.id).st === 'ok', 'der neu gekoppelte Browser bleibt');
        // von Hand wieder angenommen
        a.announceRemoval(w.id, w.bundle.ik_sig, true);
        a.decide(A, w.id, true);
        assert.deepStrictEqual(a.get(a.key('chat_revq'), []), []);
    });
    test('E5-B8 S3: weitergemeldet wird nur ein Schlüssel, der zum entfernten Gerät passt', async () => {
        for (const pinned of [true, false]) {
            const { x, a } = await setup(), o = client(x, A), od = await o.device();
            if (pinned) await a.ownDevices();
            const real = x.devs[od.id].ik_sig;
            x.devs[od.id].ik_sig = E.newDevice(0).idSig.pub;   // der Server schiebt unter der ID einen anderen Schlüssel unter
            const out = await a.action('chat_device_remove', { device: od.id });
            assert.ok(!x.devs[od.id]);
            const q = x.log.filter(l => l.a === 'send');
            if (pinned) assert.ok(/keine Nachrichten mehr/.test(out.msg) && a.trust.pin(A, od.id).ik_sig === real);
            else assert.ok(/nicht benachrichtigt/.test(out.msg) && !q.length && !a.get(a.key('chat_revq'), []).length);
        }
    });
    test('E5-B8 S4: „renew“ geht mit in die Übergabe an den Browser; Blockierte bekommen kein „devrev“', async () => {
        const { x, a, b } = await setup();
        await b.send(A, 'hallo'); await a.sync();
        const k = a.known(); k[B].renew = true; k[B].verified = true; a.put(a.key('chat_known'), k);
        assert.deepStrictEqual([P.pinRecord(a.known()[B]).renew, P.pinRecord(a.known()[B]).verified], [true, true]);
        assert.strictEqual('renew' in P.pinRecord({ dev: {}, verified: false }), false);
        const r = await toNumber(x, a);
        await a.pair.number(r.w.key.number);
        assert.strictEqual((await r.w.m4()).pins[B].renew, true);
        await r.w.m5(); await a.pair.state();
        const { d } = await second(x, a, A);
        x.blocked = { [A]: [B] };
        const n = x.log.filter(l => l.a === 'send').length;
        await a.action('chat_device_remove', { device: d.id });
        for (let i = 0; i < 3; i++) await a.revTick();
        const sent = x.log.filter(l => l.a === 'send').slice(n).flatMap(l => l.b.msgs.map(m => m.to));
        assert.ok(!sent.includes(B), JSON.stringify(sent));
        assert.deepStrictEqual(a.get(a.key('chat_revq'), []), []);
        // ohne Blockierung kommt die Meldung an
        const again = await second(x, a, A);
        x.blocked = {};
        const m = x.log.filter(l => l.a === 'send').length;
        await a.action('chat_device_remove', { device: again.d.id });
        assert.ok(x.log.filter(l => l.a === 'send').slice(m).some(l => l.b.msgs.some(v => v.to === B)));
    });
    test('E5-B8 N4: beim Vergleichen zurückgestufte Geräte sind eine Entscheidung der Person – kein Zertifikat hebt sie auf', async () => {
        const { x, a, b } = await setup(), bdev = await b.device(), d = E.newDevice(2), bd = E.bundle(d), id = E.deviceId(bd.ik_sig);
        await x.api(B)('publish', Object.assign({}, bd, { cert: DevCert.make(bdev.idSig.priv, bdev.id, B, bdev.idSig.pub, bd, Date.now()) }));
        await a.learn(B);
        a.trust.verify(B, true, [bdev.id]);
        await a.learn(B);
        assert.deepStrictEqual([a.trust.pin(B, id).st, a.trust.pin(B, id).how], ['new', 'user']);
    });
    test('E5-B8: 410 „removed“ – Meldung, Schlüssel verworfen, Verlauf und Vertrauensliste bleiben, neu nur auf Klick; „gone“ in publish', async () => {
        for (const via of ['fetch', 'send', 'ack', 'publish']) {
            const { x, a, b } = await setup();
            await b.send(A, 'bleibt'); await a.sync(); await a.send(B, 'auch');
            const id = (await a.device()).id;
            assert.strictEqual(x.devs[id].gone, 1);
            if (via === 'ack') await b.send(A, 'noch eins');
            x.fail = act => (act === via ? err('removed', 410) : null);
            const run = via === 'send' ? () => a.send(B, 'x') : via === 'publish' ? () => a.device(true) : () => a.sync();
            await assert.rejects(run(), e => e.code === 'removed');
            x.fail = null;
            assert.strictEqual(a.removed(), true, via);
            for (const k of ['chat_dev', 'chat_sess', 'chat_sess_x']) assert.strictEqual(a.mem[k + ':' + A] || '', '', via + ' ' + k);
            assert.ok(a.txt(B).includes('bleibt') && a.known()[B], via);
            assert.strictEqual(a.notes.filter(n => /entfernt/.test(n[0])).length, 1);
            const before = x.log.filter(l => l.a === 'publish').length;
            await assert.rejects(a.device(), e => e.code === 'removed');
            assert.strictEqual((await a.action('chat_list', {})).removed, true);
            assert.strictEqual((await a.action('chat_open', { uid: B })).removed, true);
            assert.strictEqual((await a.action('chat_state', {})).removed, true);
            assert.strictEqual(x.log.filter(l => l.a === 'publish').length, before, 'nie von selbst');
            assert.ok(!(await a.action('chat_setup_again', {})).removed);
            assert.notStrictEqual((await a.device()).id, id);
        }
        // eine verspätete Antwort zu einem früheren Gerät verwirft nichts
        const { a } = await setup();
        a.onRemoved('fetch', { device: '0123456789abcdef' });
        assert.strictEqual(a.removed(), false);
        // ein Gerät von vor dieser Version meldet „gone“ einmal nach
        const { x, a: old } = await setup();
        const d = old.get(old.key('chat_dev')); delete d.goneV; old.put(old.key('chat_dev'), d);
        const n = x.log.filter(l => l.a === 'publish').length;
        await old.device(); await old.device();
        assert.deepStrictEqual(x.log.filter(l => l.a === 'publish').slice(n).map(l => l.b.gone), [1]);
    });
    test('E5-B8: eigenes wieder begonnenes Gerät bekommt den laufenden Kanal-Schlüssel; hello während des Verteilens geht nicht verloren', async () => {
        const alive = setInterval(() => {}, 20);   // die Nachreich-Pausen halten Node allein nicht wach
        const mem = {}, sent = [];
        let release, gate = new Promise(r => { release = r; }), hold = false;
        const info = { epoch: 'e'.repeat(32), members: [{ vrc_id: A, devices: [{ device: '1' }] }, { vrc_id: B, devices: [{ device: '2' }] }] };
        const chat = { me: () => ({ account: { vrc_id: A } }), key: k => k, get: (k, d) => (k in mem ? JSON.parse(mem[k]) : d), put: (k, v) => { mem[k] = JSON.stringify(v); }, keep: async () => {}, device: async () => ({ id: '0123456789abcdef' }), trust: { pin: () => null, all: () => ({}) },
            sendPayload: async (u, p, o) => { if (hold) await gate; sent.push([u, p.t, o]); } };
        const room = new RoomCrypt(chat, async () => info);
        room.pauseMs = 1; room.againMs = 0;
        await room.ensure(7);
        sent.length = 0;
        await room.again(A); await room.flushing.get(7);
        assert.deepStrictEqual(sent.map(x => [x[0], x[1], x[2]]), [[A, 'rkey', { own: true }]]);
        // hello kommt, während share() noch an B sendet: danach trotzdem noch einmal
        sent.length = 0; hold = true;
        const s = room.state(); s.rooms[7].my.todo = [B]; room.save(s);
        const running = room.lock(7, () => room.share(7, s.rooms[7].my.sid, [A, B]));
        const queued = room.again(B);
        hold = false; release(); await running; await queued; await room.flushing.get(7);
        assert.deepStrictEqual(sent.map(x => x[0]), [B, B]);
        // kein anderes Mitglied hat ein Gerät, aber ich habe ein zweites: der Schlüssel geht trotzdem an meine Geräte
        for (const [mine, want] of [[[{ device: '0123456789abcdef' }, { device: 'aaaaaaaaaaaaaaaa' }], [[A, { own: true }]]], [[{ device: '0123456789abcdef' }], []]]) {
            sent.length = 0;
            info.members = [{ vrc_id: A, devices: mine }, { vrc_id: B, devices: [] }];
            const out = await room.ensure(7, true);
            assert.deepStrictEqual([sent.map(x => [x[0], x[2]]), out.skipped], [want, [B]]);
        }
        clearInterval(alive);
    });
};
