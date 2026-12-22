// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/* Nexus-Chat: Geräteprüfung (chattrust.js), mehrere Sitzungen je Gerätepaar (chatsess.js), Neuaufbau nach einer eingespielten Sicherung.
 * Nur Mocks: Schein-Briefkasten wie nexuschat.php im Speicher, Schlüssel nur für den Test erzeugt, keine Konten, kein Netz. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../backend/e2ee');
const Sg = require('../backend/signal');
const { Chat } = require('../backend/chat');
const { openDatabase } = require('../backend/db');

const copy = x => JSON.parse(JSON.stringify(x));
const U = c => 'usr_' + c.repeat(8) + '-0000-4000-8000-000000000001';
const A = U('a'), B = U('b'), C = U('c');
const now = () => Math.floor(Date.now() / 1000);

/** spk = true: Server liefert den signierten Pre-Key in der Geräteliste mit (sonst Stand davor). hook.<aktion> verändert Antworten. */
function mailbox(spk = true) {
    const x = { devs: {}, inbox: [], id: 1, hook: {}, log: [], down: false };
    x.api = uid => async (a, b = {}) => {
        b = copy(b); x.log.push({ uid, a, b });
        if (x.down) throw Object.assign(new Error('GhostNode-Webseite nicht erreichbar.'), { net: true });
        const of = u => Object.entries(x.devs).filter(([, d]) => d.uid === u), hook = l => (x.hook[a] ? x.hook[a](b.uid, copy(l), uid) : l);
        const prot = d => (d.protos || ['nexus-v1']).filter(p => (spk || p !== 'nexus-ses2') && (d.sig || p !== 'signal-v1'));
        if (a === 'publish') {
            const id = E.deviceId(b.ik_sig), d = x.devs[id] = x.devs[id] || { uid, created: 1700000000 + Object.keys(x.devs).length, opks: [], so: [], ky: [] };
            assert.ok(E.verifySpk(b), 'Server prüft die Signatur des Pre-Keys');
            Object.assign(d, { ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk });
            if (b.reset && spk) Object.assign(d, { opks: [], so: [], ky: [] });
            for (const o of b.opks) if (!d.opks.some(y => y.id === o.id)) d.opks.push(o);
            if (b.protos) d.protos = b.protos;
            if (b.sig) { const s = copy(b.sig); d.so.push(...s.opks); d.ky.push(...s.kybers); delete s.opks; delete s.kybers; d.sig = s; }
            return { device: id, opks: d.opks.length, protos: prot(d), sig_opks: d.so.length, sig_kybers: d.ky.length };
        }
        if (a === 'devices') return { devices: hook(of(b.uid).map(([id, d]) => Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, created: d.created, protos: prot(d) }, spk ? { spk: d.spk } : {}, d.sig ? { sig_ik: d.sig.ik, sig_bind: d.sig.bind, reg: d.sig.reg } : {}))) };
        if (a === 'bundles') return { bundles: hook(of(b.uid).filter(([id]) => !(b.skip || []).includes(id)).map(([id, d]) => { const s = b.sig && d.sig; return Object.assign({ device: id, ik_dh: d.ik_dh, ik_sig: d.ik_sig, spk: d.spk, opk: s ? null : d.opks.shift() || null }, s ? { sig: Object.assign({}, d.sig, { opk: d.so.shift() || null, kyber: d.ky.shift() || d.sig.kyber }) } : {}); })) };
        if (a === 'send') { for (const m of b.msgs) x.put(m.dev, uid, b.device, m.body); return { ok: b.msgs.length }; }
        if (a === 'fetch') { const d = x.devs[b.device]; return { msgs: copy(x.inbox.filter(m => m.to === b.device)), opks: d.opks.length, sig_opks: d.so.length, sig_kybers: d.ky.length }; }
        if (a === 'ack') { x.inbox = x.inbox.filter(m => !(m.to === b.device && b.ids.includes(m.id))); return { ok: true }; }
        if (a === 'remove') { delete x.devs[b.device]; return { ok: true }; }
        return { items: [] };
    };
    x.put = (to, from, dev, body) => x.inbox.push({ id: x.id++, to, from, from_dev: dev, body: typeof body === 'string' ? body : JSON.stringify(body), at: now() });
    x.to = id => x.inbox.filter(m => m.to === id);
    return x;
}
/** Chat-Gerät; db = Speicher (Map-Objekt oder echte Database), signal = libsignal benutzen */
function client(x, uid, { db, signal } = {}) {
    const mem = db && db.setting ? null : db || {}, notes = [];
    const app = { db: mem ? { setting: (k, d) => (k in mem ? mem[k] : d), setSetting: (k, v) => { mem[k] = String(v); } } : db, account: { current: () => ({ token: 't', account: { vrc_id: uid } }) }, vrc: { friendList: () => [] }, tools: { host: { notify: (...n) => notes.push(n) } } };
    const c = new Chat(app, { encrypt: s => s, decrypt: s => s });
    c.noSignal = !signal; c.call = x.api(uid); c.mem = mem; c.notes = notes;
    c.dev = async () => (await c.device()).id;
    c.sync = async () => { c.helloAt = 0; c.ownAt = Date.now(); await c.poll(); };
    c.txt = u => (c.convs()[u] || []).filter(m => !m.sys).map(m => m.text);
    c.err = u => ['system', u].flatMap(k => (c.convs()[k] || []).filter(m => m.sys).map(m => m.text));
    c.act = (act, input) => c.action(act, input || {});
    return c;
}
/** fremdes Gerät, das nicht zum Konto gehört: Eintrag für die Geräteliste + eigene Schlüssel */
function stranger() { const d = E.newDevice(3), b = E.bundle(d); return { d, id: E.deviceId(b.ik_sig), entry: { device: E.deviceId(b.ik_sig), ik_dh: b.ik_dh, ik_sig: b.ik_sig, spk: b.spk, created: 5, protos: ['nexus-v1'] } }; }
const bundleOf = (x, id) => ({ ik_dh: x.devs[id].ik_dh, ik_sig: x.devs[id].ik_sig, spk: x.devs[id].spk, opk: x.devs[id].opks.shift() || null });
const msg = text => JSON.stringify({ t: 'msg', id: require('crypto').randomBytes(8).toString('hex'), text, at: Date.now() });
/** benutzt ein Gerät denselben Nachrichtenschlüssel zweimal? */
const twice = x => { const s = new Set(); let n = 0; for (const l of x.log) if (l.a === 'send') for (const m of l.b.msgs) { const h = JSON.parse(m.body).h; if (!h) continue; const k = l.b.device + m.dev + h.dh + h.n; if (s.has(k)) n++; s.add(k); } return n; };
const pins = (c, u) => c.known()[u].dev;

module.exports = test => {
    test('Chat-Geräteprüfung: Pre-Key-Kopf muss vollständig sein und zum Absender-Gerät gehören (Geräte-ID, ik_dh ↔ ik_sig)', async () => {
        for (const spk of [true, false]) {
            const x = mailbox(spk), a = client(x, A), b = client(x, B), ia = await a.dev(), ib = await b.dev(), s = stranger();
            // ik_sig vom echten Gerät, ik_dh von einem anderen
            const mixed = Object.assign(copy(s.d), { idSig: { pub: x.devs[ia].ik_sig, priv: s.d.idSig.priv } });
            x.put(ib, A, ia, E.encrypt(E.initiate(mixed, bundleOf(x, ib)), msg('eins')));
            // ohne ik_sig
            const bb = bundleOf(x, ib), st = E.initiate(s.d, bb), pre = Object.assign({}, st.pre), u = k => Buffer.from(k, 'base64');
            delete pre.ik_sig; st.ad = Buffer.concat([u(s.d.idDh.pub), u(bb.ik_dh), u(bb.ik_sig)]).toString('base64'); delete st.pre;
            x.put(ib, A, ia, Object.assign(E.encrypt(st, msg('zwei')), { pre }));
            // Schlüssel eines anderen Geräts unter der Geräte-ID des Kontakts
            x.put(ib, A, ia, E.encrypt(E.initiate(s.d, bundleOf(x, ib)), msg('drei')));
            // Gerät, das in keiner Liste steht
            x.put(ib, A, s.id, E.encrypt(E.initiate(s.d, bundleOf(x, ib)), msg('vier')));
            await b.sync();
            assert.deepStrictEqual(b.txt(A), []); assert.strictEqual(b.err(A).length, 4, 'jede abgelehnte Nachricht ist sichtbar'); assert.strictEqual(x.to(ib).length, 0);
            await a.send(B, 'echt'); await b.sync();
            assert.deepStrictEqual(b.txt(A), ['echt'], 'echte Nachrichten kommen weiter an'); assert.ok(!b.known()[A].changed);
        }
    });
    test('Chat-Geräteprüfung: Schlüssel-Paket und Geräteliste müssen zusammenpassen – sonst wird sichtbar nichts gesendet', async () => {
        for (const how of ['paket', 'liste', 'spk', 'ik_dh']) {
            const x = mailbox(), a = client(x, A), b = client(x, B), s = stranger(); await a.dev(); const ib = await b.dev();
            if (how === 'paket') x.hook.bundles = (u, l) => (u === B ? l.map(y => Object.assign(y, { ik_dh: s.entry.ik_dh, ik_sig: s.entry.ik_sig, spk: s.entry.spk, opk: null })) : l);
            if (how === 'liste') x.hook.devices = x.hook.bundles = (u, l) => (u === B ? l.map(y => Object.assign(y, { ik_dh: s.entry.ik_dh, ik_sig: s.entry.ik_sig, spk: s.entry.spk, opk: null })) : l);
            if (how === 'spk') x.hook.devices = (u, l) => (u === B ? l.map(y => Object.assign(y, { spk: s.entry.spk })) : l);
            if (how === 'ik_dh') { await a.open(B); x.hook.devices = (u, l) => (u === B ? l.map(y => { delete y.spk; return Object.assign(y, { ik_dh: s.entry.ik_dh }); }) : l); }
            await assert.rejects(a.send(B, 'geheim'), e => e.code === 'TRUST' && /passen nicht zusammen/.test(e.message), how);
            assert.strictEqual(x.to(ib).length, 0, how); assert.deepStrictEqual(a.txt(B), [], 'nicht als gesendet im Verlauf');
            const o = await a.act('chat_open', { uid: B });
            if (how !== 'paket') { assert.strictEqual(o.safety, '', 'keine Sicherheitsnummer aus unpassenden Schlüsseln'); await assert.rejects(a.act('chat_verify', { uid: B }), /geändert/); }
            assert.deepStrictEqual(o.trust.items.map(i => i.why), ['bad'], how + ': Hinweis in der Unterhaltung');
            x.hook = {}; await a.send(B, 'jetzt'); await b.sync();
            assert.deepStrictEqual(b.txt(A), ['jetzt'], how + ': danach geht es weiter'); assert.deepStrictEqual((await a.act('chat_open', { uid: B })).trust.items, []);
        }
    });
    test('Chat-Geräteprüfung: Geräteliste ohne spk (Webseite noch nicht aktualisiert) – Senden geht, geprüft wird über das Paket, einmal je Gerät', async () => {
        const x = mailbox(false), a = client(x, A), b = client(x, B); await a.dev(); await b.dev();
        await a.send(B, '1'); await b.sync(); await b.send(A, '2'); await a.sync(); await a.send(B, '3'); await b.sync(); await b.send(A, '4'); await a.sync();
        assert.deepStrictEqual(b.txt(A), ['1', '2', '3', '4']); assert.deepStrictEqual(a.err(B).concat(b.err(A)), []);
        assert.strictEqual(x.log.filter(l => l.a === 'bundles').length, 2, 'je Seite ein Paket');
        for (const [c, u] of [[a, B], [b, A]]) assert.ok(Object.values(pins(c, u)).every(p => p.ik_dh && p.st === 'ok'));
        // Paket fehlt ganz → klare Meldung
        const y = mailbox(false), c = client(y, A), d = client(y, B); await c.dev(); await d.dev(); y.hook.bundles = () => [];
        await assert.rejects(c.send(B, 'x'), /keine prüfbaren Geräte-Schlüssel/);
        // laufende Sitzung, deren Schlüssel sich gerade nicht prüfen lassen: nichts senden, aber die Sitzung behalten
        a.trust.patch(B, await b.dev(), p => { p.ik_dh = ''; }); const sk = B + '|' + await b.dev(), s = a.get(a.key('chat_sess')); s[sk].own = false; a.put(a.key('chat_sess'), s); x.hook.bundles = () => [];
        await assert.rejects(a.send(B, '5'), /keine prüfbaren Geräte-Schlüssel/); assert.ok(a.box().has(sk));
        x.hook = {}; await a.send(B, '6'); await b.sync(); assert.ok(b.txt(A).includes('6')); assert.deepStrictEqual(b.err(A), []);
    });
    test('Chat-Geräteprüfung: neues eigenes Gerät bekommt nichts, bis „Das bin ich“ – Zurückgehaltenes kommt danach, entfernte bleiben draußen', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); await b.dev();
        const s = stranger(); x.devs[s.id] = Object.assign({ uid: A, opks: [] }, s.entry);
        const a2 = client(x, A), i2 = await a2.dev();
        await a.send(B, 'Hallo');
        assert.strictEqual(x.to(s.id).length + x.to(i2).length, 0, 'keine Kopie an unbestätigte Geräte');
        assert.strictEqual(a.notes.length, 1, 'ein Hinweis, nicht je Gerät'); assert.strictEqual((await a.act('chat_state')).own_new, 2);
        let o = await a.act('chat_open', { uid: B });
        assert.deepStrictEqual(o.own.map(i => i.why), ['new', 'new']); assert.deepStrictEqual(o.own.map(i => i.device).sort(), [s.id, i2].sort());
        // Nachricht des anderen eigenen Geräts wartet, bis bestätigt ist
        await a2.act('chat_devices'); await a2.act('chat_device_own', { device: await a.dev() });
        await a2.send(B, 'vom Handy'); await a.sync();
        assert.ok(!a.txt(B).includes('vom Handy')); assert.strictEqual(a.trust.heldCount(A), 1);
        const d = await a.act('chat_device_own', { device: i2 });
        assert.strictEqual(d.items.find(i => i.device === i2).st, 'ok'); assert.strictEqual(d.items.find(i => i.device === s.id).st, 'new');
        assert.ok(a.txt(B).includes('vom Handy')); assert.strictEqual(a.trust.heldCount(A), 0);
        await a.send(B, 'an beide'); await a2.sync();
        assert.ok(a2.txt(B).includes('an beide')); assert.strictEqual(x.to(s.id).length, 0);
        // Entfernen: auch wenn es sich wieder anmeldet, bekommt es nichts
        await a.act('chat_device_remove', { device: s.id }); assert.ok(!x.devs[s.id]);
        x.devs[s.id] = Object.assign({ uid: A, opks: [] }, s.entry);
        await a.send(B, 'nach dem Entfernen'); assert.strictEqual(x.to(s.id).length, 0);
        o = await a.act('chat_open', { uid: B }); assert.deepStrictEqual(o.own.map(i => i.why), ['back']);
        // fremde eigene Steuer-Nachricht (Abgleich) von einem abgelehnten Gerät wirkt nicht
        x.put(await a.dev(), A, s.id, E.encrypt(E.initiate(s.d, bundleOf(x, await a.dev())), JSON.stringify({ t: 'msg', id: 'f'.repeat(16), text: 'abgelehnt', conv: B, sync: 1, at: Date.now() })));
        await a.sync(); assert.ok(!a.txt(B).includes('abgelehnt')); assert.strictEqual(a.trust.heldCount(A), 0);
    });
    test('Chat-Geräteprüfung: neues Gerät eines Kontakts – unverifiziert wie bisher mit Hinweis, verifiziert erst nach Entscheidung', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev();
        await a.send(B, '1'); await b.sync(); await b.send(A, '2'); await a.sync();
        const b2 = client(x, B), i2 = await b2.dev();
        await a.send(B, 'an beide'); assert.strictEqual(x.to(i2).length, 1, 'nicht verifiziert: senden wie bisher'); assert.strictEqual(a.known()[B].changed, true, 'mit Hinweis');
        let o = await a.act('chat_open', { uid: B });
        await assert.rejects(a.act('chat_verify', { uid: B, safety: '00000' }), /geändert/, 'nur die angezeigte Nummer zählt');
        o = await a.act('chat_verify', { uid: B, safety: o.safety }); assert.ok(o.verified && !o.changed);
        // jetzt verifiziert: drittes Gerät wartet, die anderen bekommen weiter alles
        const b3 = client(x, B), i3 = await b3.dev(); x.inbox = [];
        await a.send(B, 'nur Bestätigte'); assert.deepStrictEqual([ib, i2, i3].map(i => x.to(i).length), [1, 1, 0]);
        await b3.send(A, 'vom neuen Gerät'); await a.sync();
        o = await a.act('chat_open', { uid: B }); assert.ok(o.verified); assert.deepStrictEqual(o.trust, { items: [{ device: i3, why: 'new', created: x.devs[i3].created }], held: 1 });
        assert.ok(!a.txt(B).includes('vom neuen Gerät')); assert.ok((await a.act('chat_list')).items.find(i => i.uid === B).changed);
        // nur noch das neue Gerät übrig → Senden gesperrt, mit Erklärung; Entwurf/Verlauf unverändert
        const keep = { [ib]: x.devs[ib], [i2]: x.devs[i2] }; delete x.devs[ib]; delete x.devs[i2];
        await assert.rejects(a.send(B, 'x'), e => e.code === 'TRUST' && /noch nicht angenommen/.test(e.message));
        o = await a.act('chat_trust', { uid: B, device: i3, on: '1' });
        assert.ok(o.messages.some(m => m.text === 'vom neuen Gerät') && !o.trust.items.length, 'Zurückgehaltenes erscheint'); assert.ok(!o.verified && o.changed, 'angenommen ohne Vergleich → nicht mehr als verifiziert angezeigt');
        x.inbox = []; await a.send(B, 'jetzt doch'); assert.strictEqual(x.to(i3).length, 1);
        // ablehnen: nichts senden, nichts annehmen, kein Dauer-Hinweis
        Object.assign(x.devs, keep); await a.act('chat_trust', { uid: B, device: i3, on: '0' }); x.inbox = x.inbox.filter(m => m.to !== i3);
        await a.send(B, 'ohne drittes'); assert.strictEqual(x.to(i3).length, 0); await b3.send(A, 'nochmal'); await a.sync(); assert.ok(!a.txt(B).includes('nochmal'));
        // ein Gerät gehört nie zu zwei Personen
        x.hook.devices = (u, l) => (u === C ? [Object.assign({ device: ib }, copy(x.devs[ib]), { protos: ['nexus-v1'] })] : l);
        await assert.rejects(a.send(C, 'x'), /passen nicht zusammen/);
    });
    test('Chat-Geräteprüfung: signal-v1 fällt nie unbemerkt auf nexus-v1 zurück; Zustimmung möglich, kommt es wieder, gilt es wieder', async () => {
        assert.ok(await Sg.load());
        const plain = (u, l) => (u === B ? l.map(d => { const o = Object.assign({}, d, { protos: ['nexus-v1'] }); delete o.sig_ik; delete o.sig_bind; return o; }) : l);
        const x = mailbox(), a = client(x, A, { signal: true }), b = client(x, B, { signal: true }); await a.dev(); const ib = await b.dev();
        await a.open(B); x.hook.devices = plain;
        await assert.rejects(a.send(B, 'x'), e => e.code === 'TRUST' && /Signal-Protokoll/.test(e.message)); assert.strictEqual(x.to(ib).length, 0);
        let o = await a.act('chat_open', { uid: B }); assert.deepStrictEqual(o.trust.items.map(i => i.why), ['down']);
        o = await a.act('chat_trust', { uid: B, device: ib, weak: '1' }); assert.deepStrictEqual(o.trust.items, []);
        await a.send(B, 'zugestimmt'); assert.ok(!JSON.parse(x.to(ib)[0].body).p); await b.sync(); assert.ok(b.txt(A).includes('zugestimmt'));
        // laufende signal-v1-Sitzung läuft trotz fehlender Angabe weiter
        const y = mailbox(), c = client(y, A, { signal: true }), d = client(y, B, { signal: true }); await c.dev(); const id = await d.dev();
        await c.send(B, '1'); await d.sync(); await d.send(A, '2'); await c.sync(); y.hook.devices = plain; await c.send(B, '3');
        assert.strictEqual(JSON.parse(y.to(id)[0].body).p, 'signal-v1'); await d.sync(); assert.deepStrictEqual(d.txt(A), ['1', '2', '3']);
        // unbrauchbares signal-Paket: Hinweis statt Rückfall
        const z = mailbox(), e = client(z, A, { signal: true }), f = client(z, B, { signal: true }); await e.dev(); await f.dev(); z.hook.bundles = (u, l) => l.map(q => Object.assign(q, { sig: Object.assign({}, q.sig, { bind: 'AAAA' }) }));
        await assert.rejects(e.send(B, 'x'), /passen nicht zusammen/); assert.strictEqual(z.inbox.length, 0);
        // fremde Schlüssel unter der Geräte-ID des Kontakts, auch mit gültiger Bindung untereinander
        const w = mailbox(), g = client(w, A, { signal: true }), h = client(w, B, { signal: true }), other = client(w, C, { signal: true }); await g.dev(); await h.dev(); const od = w.devs[await other.dev()];
        w.hook.devices = (u, l) => (u === B ? l.map(q => Object.assign(q, { ik_dh: od.ik_dh, ik_sig: od.ik_sig, spk: od.spk, sig_ik: od.sig.ik, sig_bind: od.sig.bind })) : l);
        await assert.rejects(g.send(B, 'x'), /passen nicht zusammen/); assert.strictEqual(w.inbox.length, 0);
    });
    test('Chat-Sitzungen: beide schreiben gleichzeitig zum ersten Mal – nichts geht verloren, danach eine gemeinsame Sitzung', async () => {
        for (const spk of [true, false]) {
            const x = mailbox(spk), a = client(x, A), b = client(x, B), ia = await a.dev(), ib = await b.dev();
            await a.send(B, 'A1'); await b.send(A, 'B1'); await a.send(B, 'A2');
            const want = ['A1', 'A2', 'B1'];
            for (let i = 0; i < 6; i++) { await a.sync(); await b.sync(); await a.send(B, 'a' + i); await b.send(A, 'b' + i); want.push('a' + i, 'b' + i); }
            await a.sync(); await b.sync();
            assert.deepStrictEqual(a.txt(B).sort(), want.slice().sort()); assert.deepStrictEqual(b.txt(A).sort(), want.slice().sort()); assert.deepStrictEqual(a.err(B).concat(b.err(A)), []); assert.strictEqual(twice(x), 0);
            if (spk) {
                await a.send(B, 'x'); await b.send(A, 'y'); assert.ok(![ia, ib].some(i => x.to(i).some(m => JSON.parse(m.body).pre)), 'Pre-Key-Kopf fällt weg: beide sind auf derselben Sitzung');
                assert.strictEqual(a.box().pick(B + '|' + ib, true).ek || b.box().pick(A + '|' + ia, true).ek, [...a.box().list(B + '|' + ib)].map(s => s.ek).filter(Boolean).sort((p, q) => Buffer.compare(Buffer.from(p, 'base64'), Buffer.from(q, 'base64')))[0], 'kleinerer ek gewinnt');
            }
            assert.ok(a.box().list(B + '|' + ib).length <= 4);
        }
    });
    test('Chat-Sitzungen: gegen eine ältere App (eine Sitzung je Gerät, neue ersetzt alte) – gleichzeitiger Beginn bleibt lesbar', async () => {
        const x = mailbox(false), a = client(x, A), ia = await a.dev();
        // ältere App als kleines Gegenstück: ersetzt ihre Sitzung bei jedem neuen Kopf, kennt „hello“ nicht
        const dev = E.newDevice(20), pub = E.bundle(dev), api = x.api(B), ib = (await api('publish', pub)).device; let st = null; const got = [], errs = [];
        const old = {
            send: async t => { if (!st) st = E.initiate(dev, (await api('bundles', { uid: A })).bundles[0]); await api('send', { device: ib, msgs: [{ to: A, dev: ia, body: JSON.stringify(E.encrypt(st, msg(t))) }] }); },
            sync: async () => { const l = (await api('fetch', { device: ib })).msgs; for (const m of l) try { const env = JSON.parse(m.body); let s = st; if (env.pre && (!s || s.preEk !== env.pre.ek)) { const r = E.accept(dev, env.pre); if (r.opk) delete dev.opks[r.opk]; s = r.st; s.preEk = env.pre.ek; } const r = E.decrypt(s, env); st = r.st; const p = JSON.parse(r.text); if (p.t === 'msg') got.push(p.text); } catch (e) { errs.push(e.message); } await api('ack', { device: ib, ids: l.map(m => m.id) }); },
        };
        await a.send(B, 'A1'); await old.send('B1'); const wa = ['A1'], wb = ['B1'];
        for (let i = 0; i < 5; i++) { await a.sync(); await old.sync(); await a.send(B, 'a' + i); await old.send('b' + i); wa.push('a' + i); wb.push('b' + i); }
        await a.sync(); await old.sync();
        assert.deepStrictEqual(got, wa); assert.deepStrictEqual(errs, []); assert.deepStrictEqual(a.txt(B).filter(t => /b/i.test(t)).sort(), wb.sort()); assert.deepStrictEqual(a.err(B), []);
    });
    test('Chat-Sitzungen: laufende Sitzung und Schlüssel-Liste der bisherigen Ablage werden übernommen – kein Neuaufbau, keine Warnung', async () => {
        const x = mailbox(false), a = client(x, A), b = client(x, B), ia = await a.dev(), ib = await b.dev();
        await a.send(B, '1'); await b.sync(); await b.send(A, '2'); await a.sync(); await a.send(B, '3 unterwegs');
        // auf die Ablage vor dieser Version zurücksetzen
        for (const [c, u] of [[a, B], [b, A]]) {
            const s = c.get(c.key('chat_sess'), {}); for (const st of Object.values(s)) for (const f of ['own', 'ek', 'rx', 'born']) delete st[f];
            c.put(c.key('chat_sess'), s); for (const k of ['chat_sess_x', 'chat_eks', 'chat_held']) delete c.mem[c.key(k)];
            c.put(c.key('chat_known'), { [u]: { keys: [x.devs[u === B ? ib : ia].ik_sig], verified: c === a, changed: false } });
        }
        x.log.length = 0;
        const a2 = client(x, A, { db: a.mem }), b2 = client(x, B, { db: b.mem });
        await b2.sync(); await b2.send(A, '4'); await a2.sync(); await a2.send(B, '5'); await b2.sync();
        assert.deepStrictEqual(b2.txt(A), ['1', '2', '3 unterwegs', '4', '5']); assert.deepStrictEqual(a2.err(B).concat(b2.err(A)), []);
        assert.ok(!x.log.some(l => l.a === 'send' && l.b.msgs.some(m => JSON.parse(m.body).pre)), 'kein Neuaufbau');
        assert.ok(a2.known()[B].verified && !a2.known()[B].changed, 'Verifizierung bleibt'); assert.strictEqual(pins(a2, B)[ib].st, 'ok');
        // eine gespeicherte Sitzung mit anderen Schlüsseln als in der Liste wird verworfen und neu aufgebaut
        const s = a2.get(a2.key('chat_sess')); s[B + '|' + ib].remote.ik_dh = E.newDevice(0).idDh.pub; a2.put(a2.key('chat_sess'), s);
        await a2.send(B, '6'); assert.ok(JSON.parse(x.to(ib)[0].body).pre); await b2.sync(); assert.ok(b2.txt(A).includes('6'));
    });
    test('Chat-Sitzungen: Einmal-Schlüssel erst nach Erfolg verbraucht, jeder Sitzungsbeginn gilt genau einmal', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B), ia = await a.dev(), ib = await b.dev(), n = () => Object.keys(b.get(b.key('chat_dev')).opks).length, n0 = n();
        await a.send(B, 'x'); const good = x.to(ib)[0].body, env = JSON.parse(good); env.c = 'AAAA' + env.c.slice(4); x.to(ib)[0].body = JSON.stringify(env);
        await b.sync(); assert.strictEqual(n(), n0, 'beschädigte Nachricht verbraucht nichts');
        x.put(ib, A, ia, good); await b.sync(); assert.deepStrictEqual(b.txt(A), ['x']); assert.strictEqual(n(), n0 - 1);
        // ohne Einmal-Schlüssel begonnen, danach Neuaufbau, dann dieselbe Nachricht noch einmal (auch anders geschrieben)
        const c = client(x, C), ic = await c.dev(); x.devs[ib].opks = []; await c.send(B, 'nur einmal'); const first = x.to(ib)[0].body; await b.sync();
        for (let i = 0; i < 5; i++) { c.put(c.key('chat_sess'), {}); delete c.mem[c.key('chat_sess_x')]; x.devs[ib].opks = []; await c.send(B, 'neu ' + i); await b.sync(); }
        assert.strictEqual(b.box().list(C + '|' + ic).length, 4, 'höchstens vier Sitzungen'); b.put(b.key('chat_msgs'), {});
        x.put(ib, C, ic, first);
        for (const f of [ek => { const k = Buffer.from(ek, 'base64'); k[31] ^= 0x80; return k.toString('base64'); }, ek => ek.replace(/=+$/, ''), ek => ' ' + ek]) { const e = JSON.parse(first); e.pre.ek = f(e.pre.ek); x.put(ib, C, ic, e); }
        await b.sync(); assert.deepStrictEqual(b.txt(C), []); assert.strictEqual(b.err(C).length, 4);
        // die Merkliste lebt so lange wie der signierte Pre-Key, nicht nach Kalender
        const dev = b.get(b.key('chat_dev')), box = b.box(); for (const v of Object.values(box.eks)) v[0] = 1; box.prune(dev); assert.ok(Object.keys(box.eks).length > 0);
        dev.spk.id += 5; box.prune(dev); assert.strictEqual(Object.keys(box.eks).length, 0);
    });
    test('Chat-Sitzungen: gleichzeitiges Senden und Abholen benutzt nie denselben Schlüssel zweimal; Netzfehler verliert keine Nachricht', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev(); await a.send(B, 'start'); await b.sync(); await b.send(A, 'ok');
        const texts = Array.from({ length: 12 }, (_, i) => 'p' + i);
        await Promise.all(texts.map(t => a.send(B, t)).concat([a.sync(), a.control(B, { t: 'read', upto: Date.now() })]));
        assert.strictEqual(twice(x), 0); await b.sync(); assert.deepStrictEqual(texts.filter(t => !b.txt(A).includes(t)), []);
        // Prüfung des Absenders gerade nicht möglich → Nachricht bleibt im Briefkasten
        const c = client(x, C); await c.dev(); await c.send(B, 'von C'); const call = b.call; b.call = async (q, y) => { if (q === 'devices') throw Object.assign(new Error('Netz'), { net: true }); return call(q, y); };
        await b.sync(); assert.deepStrictEqual(b.txt(C), []); assert.strictEqual(x.to(ib).length, 1); assert.deepStrictEqual(b.err(C), []);
        b.call = call; await b.sync(); assert.deepStrictEqual(b.txt(C), ['von C']);
    });
    test('Chat nach eingespielter Sicherung: Sitzungen, Pre-Keys und Sender-Schlüssel neu, Verlauf + Vertrauensliste bleiben, Gegenseite findet zurück', async () => {
        for (const signal of [false, true]) {
            const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-rst-')), 'nexus.sqlite'), x = mailbox(), b = client(x, B, { signal }); const ib = await b.dev();
            let db = await openDatabase(file), a = client(x, A, { db, signal }); const ia = await a.dev();
            await a.send(B, '1'); await b.sync(); await b.send(A, '2'); await a.sync(); let o = await a.act('chat_open', { uid: B }); await a.act('chat_verify', { uid: B, safety: o.safety }); await b.sync();
            const g = await a.act('chat_group_create', { name: 'G', members: B }); await a.send(g.uid, 'g1'); await b.sync(); const sid = a.groups()[g.uid.slice(2)].my.sid;
            const bak = Buffer.from(db.raw.export());
            await a.send(B, '3 nach der Sicherung'); await b.sync(); await b.send(A, '4 nach der Sicherung'); await a.sync(); await b.send(A, '5 wartet');
            const opksThen = x.devs[ia].opks.map(y => y.id); clearTimeout(db.timer); db.save(); db.raw.close();
            fs.writeFileSync(file + '.restore', bak); db = await openDatabase(file);
            assert.ok(db.restored && !db.setting('chat_sess:' + A) && !db.setting('chat_sigsess:' + A) && db.setting('chat_restored:' + A) === '1', 'Sitzungen gelten nicht mehr'); assert.ok(fs.existsSync(file + '.vor-wiederherstellung'));
            const again = await openDatabase(file); assert.ok(!again.setting('chat_sess:' + A) && again.setting('chat_restored:' + A) === '1', 'steht schon in der Datei – auch nach einem Absturz direkt danach'); clearTimeout(again.timer);
            a = client(x, A, { db, signal });
            assert.strictEqual(await a.dev(), ia, 'dasselbe Gerät'); assert.ok(a.known()[B].verified && pins(a, B)[ib].st === 'ok', 'Vertrauensliste bleibt'); assert.ok(a.txt(B).includes('1'), 'Verlauf bleibt');
            assert.ok(x.devs[ia].opks.length === 50 && !x.devs[ia].opks.some(y => opksThen.includes(y.id)), 'nur neue Einmal-Schlüssel beim Server'); assert.strictEqual(db.setting('chat_restored:' + A), '');
            await a.sync(); assert.ok(a.err(B).some(t => /1 Nachricht\(en\) aus der Zeit vor der Wiederherstellung/.test(t)), 'unlesbare Reste: eine verständliche Zeile');
            // die Gegenseite schreibt zuerst: das „hello“ hat ihre Sitzung schon erneuert, ohne etwas anzuzeigen
            const seen = b.txt(A).length; await b.sync(); assert.strictEqual(b.txt(A).length, seen); await b.send(A, '6 wieder da'); await a.sync(); assert.ok(a.txt(B).includes('6 wieder da'));
            await a.send(B, '7'); await b.sync(); assert.ok(b.txt(A).includes('7')); assert.deepStrictEqual(b.err(A), []); assert.strictEqual(twice(x), 0);
            await a.send(g.uid, 'g2'); await b.sync(); assert.ok(b.txt(g.uid).includes('g2')); assert.notStrictEqual(a.groups()[g.uid.slice(2)].my.sid, sid, 'neuer Sender-Schlüssel in der Gruppe');
            clearTimeout(db.timer);
        }
    });
    test('Chat-Gruppen: nur bestätigte Geräte; wartet jemand auf eine Entscheidung, steht das in der Gruppe und wird danach nachgeholt', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B), c = client(x, C); for (const y of [a, b, c]) await y.dev();
        const g = await a.act('chat_group_create', { name: 'Team', members: B + ',' + C }); await a.send(g.uid, 'eins'); await b.sync(); await c.sync(); assert.deepStrictEqual([b.txt(g.uid), c.txt(g.uid)], [['eins'], ['eins']]);
        const o = await a.act('chat_open', { uid: B }); await a.act('chat_verify', { uid: B, safety: o.safety });
        // B richtet neu ein: altes Gerät weg, neues da
        delete x.devs[await b.dev()]; const b2 = client(x, B), i2 = await b2.dev(); x.inbox = [];
        a.regroup(B); await a.send(g.uid, 'zwei'); assert.strictEqual(x.to(i2).length, 0); await c.sync(); assert.ok(c.txt(g.uid).includes('zwei'), 'die anderen lesen weiter');
        assert.ok(a.convs()[g.uid].some(m => m.sys && /Nicht erreicht/.test(m.text)), 'sichtbar in der Gruppe');
        await a.act('chat_trust', { uid: B, device: i2, on: '1' }); assert.ok(a.groups()[g.uid.slice(2)].rotate); await a.send(g.uid, 'drei'); assert.ok(x.to(i2).length >= 2, 'Schlüssel + Nachricht');
    });
    test('Chat-Geräteprüfung: „Stimmt überein“ gilt nur für angezeigte Geräte – beim Vergleich fehlende warten danach auf eine Entscheidung', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev(), b2 = client(x, B), i2 = await b2.dev(); await a.send(B, '1');
        await assert.rejects(client(x, A, { db: a.mem }).act('chat_verify', { uid: B }), /noch einmal vergleichen/, 'ohne angezeigte Nummer kein „verifiziert“');
        x.hook.devices = (u, l) => (u === B ? l.filter(d => d.device !== i2) : l);
        let o = await a.act('chat_open', { uid: B }); o = await a.act('chat_verify', { uid: B, safety: o.safety }); assert.ok(o.verified);
        x.hook = {}; x.inbox = []; await a.send(B, 'nur ans verglichene'); assert.deepStrictEqual([ib, i2].map(i => x.to(i).length), [1, 0]);
        o = await a.act('chat_open', { uid: B }); assert.ok(o.verified); assert.deepStrictEqual(o.trust.items.map(i => [i.device, i.why]), [[i2, 'new']]);
        // „Verstanden“ blendet nur den Hinweis aus
        const c = client(x, A, { db: {} }); await c.dev(); await c.send(B, 'x'); await client(x, B).dev(); await c.send(B, 'y'); assert.ok(c.known()[B].changed);
        o = await c.act('chat_verify', { uid: B, on: 'seen' }); assert.ok(!o.changed && !o.verified);
    });
    test('Chat-Geräteprüfung: Sicherheitsnummer zählt eigene Geräte erst nach der Bestätigung; schon vorhandene heißen nicht „neu“', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B), a2 = client(x, A), i2 = await a2.dev(); await a.dev(); await b.dev();
        a.put(a.key('chat_known'), { [A]: { keys: [x.devs[i2].ik_sig], verified: false, changed: false } });   // Eintrag aus der Zeit, als ein Chat mit sich selbst möglich war
        let oa = await a.act('chat_open', { uid: B }); assert.deepStrictEqual([oa.safety, oa.safety_wait], ['', true]); assert.deepStrictEqual(oa.own.map(i => [i.why, i.old]), [['new', true]]); assert.match(a.notes[0][0], /bestätigen/);
        await a.act('chat_device_own', { device: i2 }); oa = await a.act('chat_open', { uid: B }); assert.strictEqual(oa.safety, (await b.act('chat_open', { uid: A })).safety); assert.ok(oa.safety && !oa.safety_wait);
        const s = stranger(); x.devs[s.id] = Object.assign({ uid: A, opks: [] }, s.entry); a.notes.length = 0; oa = await a.act('chat_open', { uid: B }); assert.deepStrictEqual(oa.own.map(i => [i.device, i.old]), [[s.id, undefined]]); assert.match(a.notes[0][0], /Neues Gerät/);
        a.trust.decide(A, s.id, false); oa = await a.act('chat_open', { uid: B });
        assert.ok(oa.safety && oa.safety !== (await b.act('chat_open', { uid: A })).safety, 'abgelehntes Gerät, das beim Gegenüber noch steht: Nummern weichen ab');
    });
    test('Chat-Geräteprüfung: Ablehnen wirkt sofort – auch mitten im Senden, in Gruppen und 🔒-Kanälen', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev(), b2 = client(x, B), i2 = await b2.dev(); await a.act('chat_open', { uid: B });
        let go; const wait = new Promise(r => { go = r; }), call = a.call; a.call = async (q, y) => { const r = await call(q, y); if (q === 'devices' && y.uid === A) await wait; return r; };
        const p = a.send(B, 'unterwegs'); await new Promise(r => setTimeout(r, 20)); a.decide(B, i2, false); go(); await p; a.call = call; assert.deepStrictEqual([ib, i2].map(i => x.to(i).length), [1, 0]);
        const g = await a.act('chat_group_create', { name: 'G', members: B }); await b.sync(); await b.send(g.uid, 'eins'); await a.sync(); assert.deepStrictEqual(a.txt(g.uid), ['eins']);
        a.put(a.key('rc_state'), { rooms: { 5: { my: { sid: 'x' }, peers: {}, cache: {} } } }); a.decide(B, ib, false); assert.strictEqual(a.get(a.key('rc_state')).rooms[5].my, null);
        await b.send(g.uid, 'zwei'); await a.sync(); assert.deepStrictEqual(a.txt(g.uid), ['eins']);
    });
    test('Chat-Geräteprüfung: abgelehntes Gerät wieder angenommen → „hello“, damit laufende Kanal-Schlüssel noch einmal kommen; sonst keins', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev(), seen = [], old = [];
        b.app.rooms = { crypt: { again: w => seen.push(w), onKey: () => {} } };
        await a.send(B, '1'); await b.sync(); await b.send(A, '2'); await a.sync();
        a.decide(B, ib, true); await a.sync(); await b.sync(); assert.deepStrictEqual(seen, [], 'war nicht abgelehnt');
        a.decide(B, ib, false); a.app.rooms = { crypt: { onKey: (f, p) => old.push(p.sid), again: () => {} } };
        await b.sendPayload(A, { t: 'rkey', sid: 'k1' }); await a.sync(); assert.deepStrictEqual(old, [], 'abgelehnt: Schlüssel verworfen');
        await a.sync(); await b.sync(); assert.deepStrictEqual(seen, []);
        a.decide(B, ib, true); await a.sync(); await b.sync(); assert.deepStrictEqual(seen, [A]);
        await b.sendPayload(A, { t: 'rkey', sid: 'k2' }); await b.send(A, '3'); await a.sync(); assert.deepStrictEqual([old, a.txt(B)], [['k2'], ['1', '2', '3']]);
        await a.send(B, '4'); await b.sync(); assert.deepStrictEqual([b.txt(A), b.err(A), a.err(B)], [['1', '2', '3', '4'], [], []]);
    });
    test('Alben: ein eigenes bestätigtes zweites Gerät bekommt fehlende Schlüssel, ein unbestätigtes, abgelehntes oder fremdes nicht', async () => {
        const { AlbumCrypt, epochOf, kidOf } = require('../backend/albums'), ALB = 5;
        const x = mailbox(), a = client(x, A), a2 = client(x, A), a3 = client(x, A), c = client(x, C); const i1 = await a.dev(), i2 = await a2.dev(), i3 = await a3.dev(); await c.dev();
        let ids = [A, B].sort();
        const call = async q => { assert.strictEqual(q, 'members'); return { album: ALB, gen: 1, epoch: epochOf(ALB, 1, ids), members: ids.map(v => ({ vrc_id: v, devices: [] })) }; };
        for (const p of [a, a2, a3, c]) p.app.albums = { crypt: new AlbumCrypt(p, call, null) };
        const al = p => p.app.albums.crypt, keys = p => Object.keys((al(p).state().albums[ALB] || { keys: {} }).keys), done = () => new Promise(r => setTimeout(r, 20));
        const k = require('crypto').randomBytes(32).toString('base64'), kid = kidOf(k), s = al(a).state(); al(a).addKey(s, ALB, kid, k, A, true); al(a).save(s);
        const ask = async p => { al(p).asked.clear(); await al(p).request(ALB, { [A]: new Set([kid]) }); await a.sync(); await done(); for (const y of [a2, a3, c]) await y.sync(); await done(); };
        // noch nicht bestätigt: wartet
        await a2.act('chat_devices'); a2.decide(A, i1, true); await ask(a2); assert.deepStrictEqual(keys(a2), []);
        // bestätigt → genau dieses Gerät bekommt genau diesen Schlüssel; das dritte (abgelehnt) nichts
        await a.act('chat_devices'); a.decide(A, i3, false); await a3.act('chat_devices'); a3.decide(A, i1, true); x.inbox = x.inbox.filter(m => m.to !== i3);
        a.decide(A, i2, true); await done(); for (const y of [a2, a3]) await y.sync(); await done();
        assert.deepStrictEqual([keys(a2), keys(a3)], [[kid], []]); assert.strictEqual(al(a2).state().albums[ALB].keys[kid].mine, false, 'nur zum Lesen');
        await ask(a3); assert.deepStrictEqual(keys(a3), [], 'abgelehntes eigenes Gerät');
        assert.strictEqual(await al(a).answer(A, ALB, [kid], i3), 0); assert.strictEqual(await al(a).answer(A, ALB, [kid], ''), 0); assert.strictEqual(await al(a).answer(A, ALB, [kid], i1), 0);
        await c.sendPayload(A, { t: 'akreq', album: ALB, kids: [kid] }).catch(() => {}); await a.sync(); await done(); await c.sync(); assert.deepStrictEqual(keys(c), [], 'kein Mitglied');
        // selbst kein Mitglied mehr → auch an eigene Geräte nichts
        ids = [B]; al(a).answered.clear(); assert.strictEqual(await al(a).answer(A, ALB, [kid], i2), 0);
    });
    test('Chat: nichts geht still verloren – lange offline, Bestätigung verloren, Gerät weg vor der Entscheidung; Zurückgehaltenes hat Grenzen', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B), c = client(x, C); await a.dev(); const ib = await b.dev(); await c.dev();
        const fail = (cl, act) => { const call = cl.call; cl.call = async (q, y) => { if (q === act) throw Object.assign(new Error('Netz'), { net: true }); return call(q, y); }; return () => { cl.call = call; }; };
        await c.send(B, 'von vor drei Tagen'); x.to(ib)[0].at -= 3 * 86400; let ok = fail(b, 'devices'); await b.sync(); ok(); assert.deepStrictEqual(b.err(C), []); await b.sync(); assert.deepStrictEqual(b.txt(C), ['von vor drei Tagen']);
        await a.send(B, '1'); await a.send(B, '2'); ok = fail(b, 'ack'); await assert.rejects(b.sync()); ok(); await b.sync(); assert.deepStrictEqual([b.txt(A), b.err(A), x.to(ib).length], [['1', '2'], [], 0], 'zweite Zustellung ohne Fehlerzeile');
        let o = await a.act('chat_open', { uid: B }); await a.act('chat_verify', { uid: B, safety: o.safety }); const b2 = client(x, B), i2 = await b2.dev(); await b2.send(A, 'vom neuen Gerät'); await a.sync(); delete x.devs[i2];
        o = await a.act('chat_open', { uid: B }); assert.deepStrictEqual(o.trust.items.map(i => i.why), ['new']); o = await a.act('chat_trust', { uid: B, device: i2, on: '1' }); assert.ok(o.messages.some(m => m.text === 'vom neuen Gerät') && !o.trust.items.length);
        const t = a.trust, id = i => i.toString(16).padStart(16, '0'); for (let i = 0; i < 60; i++) t.hold(B, id(i), { id: i }, {}); assert.strictEqual(Object.keys(t.held()).length, 50); assert.ok(t.held()[B + '|' + id(59)]);
        const h = t.held(); for (const l of Object.values(h)) l[0].t = Date.now() - 31 * 86400000; a.put(a.key('chat_held'), h); t.hold(B, id(1), { id: 1 }, {}); assert.strictEqual(t.heldCount(B), 1);
    });
    test('Chat-Sitzungen: Nummern im Pre-Key-Kopf müssen Zahlen sein (sonst fehlte der Eintrag in der Merkliste)', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); const ib = await b.dev(); x.devs[ib].opks = []; await a.send(B, 'x');
        const dev = b.get(b.key('chat_dev')); E.rotateSpk(dev); b.put(b.key('chat_dev'), dev); const m = x.to(ib)[0], good = m.body;
        for (const f of [p => { p.spk = String(p.spk); }, p => { p.spk = [p.spk]; }, p => { p.opk = '0'; }]) { const e = JSON.parse(good); f(e.pre); m.body = JSON.stringify(e); x.inbox = [copy(m)]; await b.sync(); assert.deepStrictEqual(b.txt(A), []); }
        x.inbox = [Object.assign(m, { body: good })]; await b.sync(); assert.deepStrictEqual(b.txt(A), ['x']); assert.strictEqual(Object.keys(b.box().eks).length, 1);
    });
    test('Chat-Sitzungen: ohne Empfangskette wird nichts angenommen – auch nichts, das nur aus öffentlichen Werten gebaut ist', async () => {
        const crypto = require('crypto'), un = v => Buffer.from(v, 'base64');
        const x = mailbox(), a = client(x, A), b = client(x, B); const ia = await a.dev(), ib = await b.dev(); await a.send(B, 'x');
        const da = x.devs[ia], db = x.devs[ib], h = { dh: db.spk.pub, pn: 0, n: 0 };
        const mk = crypto.createHmac('sha256', Buffer.alloc(0)).update(Buffer.from([1])).digest(), o = Buffer.from(crypto.hkdfSync('sha256', mk, Buffer.alloc(32), Buffer.from('NexusMessageKey-v1'), 44));
        const c = crypto.createCipheriv('aes-256-gcm', o.subarray(0, 32), o.subarray(32));
        c.setAAD(Buffer.concat([un(da.ik_dh), un(da.ik_sig), un(db.ik_dh), un(db.ik_sig), Buffer.from(JSON.stringify([h.dh, h.pn, h.n]))]));
        x.put(ia, B, ib, { h, c: Buffer.concat([c.update(msg('nicht von B')), c.final(), c.getAuthTag()]).toString('base64') });
        await a.sync(); assert.deepStrictEqual(a.txt(B), ['x']); assert.strictEqual(a.err(B).length, 1);
        await b.sync(); await b.send(A, 'von B'); await a.sync(); assert.ok(a.txt(B).includes('von B'), 'die echte Sitzung läuft weiter');
    });
    test('Chat-Sitzungen: Sitzung verworfen und „hello“ verloren – wer noch mit altem Kopf schreibt, wird durch den Neuaufbau wieder lesbar', async () => {
        const x = mailbox(), a = client(x, A), b = client(x, B); await a.dev(); await b.dev();
        await a.send(B, '1'); await b.sync();
        for (const k of ['chat_sess', 'chat_sess_x']) b.put(b.key(k), {});
        await a.send(B, '2'); await b.sync(); assert.strictEqual(b.err(A).length, 1);
        await b.sync(); await a.sync(); await a.send(B, '3'); await b.sync();
        assert.deepStrictEqual(b.txt(A), ['1', '3']); assert.strictEqual(b.err(A).length, 1);
    });
    test('Chat: Sitzungsstand liegt auf der Platte, bevor etwas das Gerät verlässt – Absturz direkt nach dem Senden oder Empfangen', async () => {
        for (const signal of [false, true]) {
            const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-crash-')), 'nexus.sqlite'), x = mailbox(), b = client(x, B, { signal }); await b.dev();
            const start = async () => { const db = await openDatabase(file), a = client(x, A, { db, signal }); delete a.call; a.rawCall = x.api(A); a.db = db; return a; };
            let a = await start(); await a.dev(); await a.send(B, '1'); const g = await a.act('chat_group_create', { name: 'G', members: B }); await a.send(g.uid, 'g1'); await b.sync(); a.db.save(); assert.ok(!fs.existsSync(file + '.chat'));
            await a.send(B, '2'); await a.send(g.uid, 'g2'); clearTimeout(a.db.timer);   // Absturz: die Datenbank selbst wurde nicht mehr geschrieben
            fs.appendFileSync(file + '.chat', '\n{"n":99,"kv":{"chat_se');               // letzte Zeile nur halb geschrieben
            a = await start(); assert.ok(!fs.existsSync(file + '.chat'), 'nachgetragen und in der Datenbank'); await a.send(B, '3'); await a.send(g.uid, 'g3'); await b.sync();
            assert.deepStrictEqual([b.txt(A), b.txt(g.uid), b.err(A)], [['1', '2', '3'], ['g1', 'g2', 'g3'], []]); assert.strictEqual(twice(x), 0);
            const gi = x.log.flatMap(l => (l.a === 'send' ? l.b.msgs : [])).map(m => JSON.parse(m.body)).filter(e => e.g).map(e => e.s + e.i); assert.strictEqual(new Set(gi).size, gi.length);
            // Empfangenes ist gesichert, bevor es beim Server gelöscht wird; eine ältere Zwischen-Datei zählt nicht
            a.db.save(); await b.send(A, 'Antwort'); await a.sync(); const old = fs.readFileSync(file + '.chat'); clearTimeout(a.db.timer); a = await start(); assert.ok(a.txt(B).includes('Antwort'));
            await a.send(B, '4'); a.db.save(); fs.writeFileSync(file + '.chat', old); clearTimeout(a.db.timer); a = await start(); await a.send(B, '5'); await b.sync(); assert.strictEqual(twice(x), 0); assert.deepStrictEqual(b.err(A), []); assert.ok(b.txt(A).includes('5'));
            // Speichern geht nicht → es wird nichts verschickt
            const n = x.inbox.length; a.db.keep = async () => { throw new Error('ENOSPC'); }; await assert.rejects(a.send(B, '6'), /nicht speichern/); assert.strictEqual(x.inbox.length, n); clearTimeout(a.db.timer);
        }
    });
};
